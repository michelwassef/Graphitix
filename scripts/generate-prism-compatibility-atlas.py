"""Build a local, reproducible Prism corpus through the installed native engine.

Never overwrites source projects. Native scripts, provenance, PNGs, parameters,
results, structural deltas and a browsable index stay in the output directory.
No Graphitix production importer or statistics code is modified.
"""
import argparse
import collections
import csv
import hashlib
import html
import importlib.util
import io
import json
import math
import os
import pathlib
import re
import shutil
import subprocess
import time
import zipfile
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
DOCS = pathlib.Path.home() / 'Documents'


def installation():
    return pathlib.Path(os.environ['PRISM_EXE']).resolve().parent


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=True, indent=2) + '\n', encoding='utf-8')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def slug(value):
    return re.sub(r'[^a-z0-9]+', '-', value.lower()).strip('-')


def quote(path):
    value = str(path.resolve())
    if any(c in value for c in '"\r\n%'):
        raise ValueError('Unsupported character in native script path')
    return '"' + value + '"'


def native(output, name, commands, timeout, encoding='utf-8'):
    directory = output / 'scripts'
    directory.mkdir(parents=True, exist_ok=True)
    script = directory / (name + '.pzc')
    marker = directory / (name + '.complete')
    if marker.exists():
        return {'status': 'complete', 'script': str(script), 'resumed': True}
    active = subprocess.check_output(['tasklist','/FI','IMAGENAME eq prism.exe','/FO','CSV','/NH'],encoding='oem')
    if any(row and row[0].lower()=='prism.exe' for row in csv.reader(active.splitlines())):
        raise RuntimeError('A Prism process is already open; leave that session untouched.')
    lines = ['CreateLog'] + commands + ['OpenOutput ' + quote(marker) + ', Clear', 'WText %S',
                        'CloseOutput', 'Exit']
    script.write_text('\n'.join(lines) + '\n', encoding=encoding)
    log = script.with_suffix('.log')
    if log.exists():
        log.rename(log.with_suffix('.previous-' + str(time.time_ns()) + '.log'))
    started = time.monotonic()
    process = subprocess.Popen([str(installation() / 'prism.exe'), '@' + str(script)],
                               creationflags=subprocess.CREATE_NO_WINDOW)
    while not marker.exists():
        contents = log.read_text(errors='replace') if log.exists() else ''
        if 'PROBLEM!' in contents:
            process.terminate()
            process.wait(timeout=10)
            raise RuntimeError('Native batch rejected; inspect ' + str(log))
        if time.monotonic() - started > timeout:
            process.terminate()
            process.wait(timeout=10)
            raise RuntimeError('Native batch stopped; inspect ' + str(script.with_suffix('.log')))
        time.sleep(0.25)
    process.wait(timeout=30)
    contents = log.read_text(errors='replace') if log.exists() else ''
    if re.search(r'\bERROR\b', contents, re.I) and 'No Errors' not in contents:
        raise RuntimeError('Native script error; inspect ' + str(log))
    return {'status': 'complete', 'script': str(script),
            'seconds': round(time.monotonic() - started, 3),
            'version': marker.read_text(errors='replace').strip(), 'launcherPid': process.pid}


def project(path):
    with zipfile.ZipFile(path) as archive:
        doc = json.loads(archive.read('document.json'))
        sheets = doc.get('sheets', {})
        groups = {}
        for group in ['graphs', 'layouts', 'analyses', 'data']:
            entries = []
            for uid in sheets.get(group, []):
                member = ('data/sheets/' if group == 'data' else group + '/') + uid + '/sheet.json'
                if member not in archive.namelist():
                    continue
                sheet = json.loads(archive.read(member))
                entry = {'id': uid, 'title': sheet.get('title', ''), 'sheet': sheet}
                if group == 'analyses':
                    entry['parameters'] = json.loads(archive.read(f'analyses/{uid}/parameters.json'))
                    result = f'analyses/{uid}/results.json'
                    entry['results'] = json.loads(archive.read(result)) if result in archive.namelist() else None
                entries.append(entry)
            groups[group] = entries
        return {'version': doc.get('modifiedBy'), **groups}


def output_index(path):
    """Follow logical sheets to their current storage, including derived tables."""
    tables, owners, summaries = {}, collections.defaultdict(list), {}
    with zipfile.ZipFile(path) as archive:
        names = set(archive.namelist())
        document = json.loads(archive.read('document.json'))['sheets']
        for uid in document.get('analyses', []):
            member = f'analyses/{uid}/results.json'
            summaries[uid] = json.loads(archive.read(member)) if member in names else None
        for name in sorted(names):
            if re.fullmatch(r'analyses/[^/]+/result_sheets/[^/]+\.json', name):
                sheet = json.loads(archive.read(name)).get('dataSheet')
                if sheet:
                    owners[sheet].append(name.split('/')[1])
            if not re.fullmatch(r'data/sheets/[^/]+/sheet\.json', name):
                continue
            sheet = json.loads(archive.read(name))
            uid = sheet['uid']
            if uid != name.split('/')[2]:
                raise ValueError(f'Inconsistent sheet identity in {name}')
            table = sheet['table']
            member = f"data/tables/{table['uid']}/data.csv"
            digest = None
            if member in names:
                # Preserve blank cells, labels, row boundaries and numeric precision.
                with archive.open(member) as raw, io.TextIOWrapper(raw, encoding='utf-8-sig', newline='') as stream:
                    rows = csv.reader(stream, strict=True)
                    content = hashlib.sha256()
                    for row in rows:
                        content.update(json.dumps(row).encode('ascii') + b'\n')
                    digest = content.hexdigest()
            tables[uid] = {'storage': table['uid'], 'content': digest,
                           'bindings': [table.get(k) for k in ('dataSets', 'xDataSet', 'rowTitlesDataSet')]}
    missing = (set(document.get('data', [])) | owners.keys()) - tables.keys()
    missing.update(uid for uid, table in tables.items() if table['content'] is None)
    return {'tables': tables, 'owners': dict(owners), 'summaries': summaries,
            'missing': missing, 'sha256': sha(path)}


def output_delta(before, after):
    a, b = before['tables'], after['tables']
    left, right = before['summaries'], after['summaries']
    common = sorted(a.keys() & b.keys())
    missing = before['missing'] | after['missing']
    changed = [uid for uid in common if uid not in missing and a[uid]['content'] != b[uid]['content']]
    unresolved = {uid for uid in left.keys() | right.keys()
                  if left.get(uid) is None or right.get(uid) is None}
    membership = sorted(a.keys() ^ b.keys())
    bindings = [uid for uid in common if a[uid]['bindings'] != b[uid]['bindings']]
    owners = before['owners'].keys() | after['owners'].keys()
    relinked = [uid for uid in sorted(owners) if before['owners'].get(uid) != after['owners'].get(uid)]
    affected = set(changed + membership + bindings + relinked)
    return {
        'summaries': sorted(uid for uid in left.keys() & right.keys()
                            if uid not in unresolved and left[uid] != right[uid]),
        'content': changed, 'membership': membership, 'bindings': bindings, 'relinked': relinked,
        'storage': {uid: [a[uid]['storage'], b[uid]['storage']] for uid in common
                    if a[uid]['storage'] != b[uid]['storage']},
        'sheetOwners': {uid: [before['owners'].get(uid, []), after['owners'].get(uid, [])]
                        for uid in sorted(affected)},
        'unresolvedSheets': sorted(missing), 'unresolvedSummaries': sorted(unresolved)
    }


def analysis_effects(root, records):
    """Replay existing native edits against paired no-edit saves, without launching Prism."""
    controls, seeds, edits = {}, {}, {}
    for record in records:
        if record.get('status') == 'native-rejected':
            continue
        if not (record['kind'].startswith('parameter-') or record['kind'] == 'native-script-source-edit'):
            continue
        seed, key = record['seed'], record['id']
        if seed not in controls:
            directory = root / 'seeds' / seed
            baseline = output_index(directory / 'baseline.prism')
            control = controls[seed] = output_index(directory / 'control-resaved.prism')
            seeds[seed] = {'original': baseline['sha256'], 'control': control['sha256'],
                           'resave': output_delta(baseline, control)}
        result = output_index(root / 'variants' / key / 'project.prism')
        edits[key] = {'seed': seed, 'analysis': record['analysisId'], 'sha256': result['sha256'],
                      'delta': output_delta(controls[seed], result)}
    deltas = [edit['delta'] for edit in edits.values()]
    summary = {'seeds': len(seeds), 'edits': len(edits),
               'controlsToReview': [seed for seed, item in seeds.items() if any(item['resave'].values())],
               'tablesChanged': sum(bool(d['content']) for d in deltas),
               'tablesChangedWithEqualSummaries': sum(bool(d['content']) and not d['summaries']
                                                      and not d['unresolvedSummaries'] for d in deltas),
               'incomplete': sum(bool(d['unresolvedSheets'] or d['unresolvedSummaries']) for d in deltas)}
    return {'summary': summary, 'seeds': seeds, 'edits': edits}


def sources():
    result = []
    for f in sorted((installation() / 'Portfolio').rglob('*.pzt')):
        result.append(('portfolio-' + slug(f.stem), f, 'installed-prism-template'))
    for folder in ['area-fills', 'Box and whiskers graph', 'column-animals',
                   'confidence-bands', 'drug-response', 'Logarithmic axis',
                   'mitotic-index', 'multiple-graph-types-merged', 'odds-ratio',
                   'rainbow-individual-values', 'shading']:
        for f in sorted((DOCS / folder).glob('*.prism')):
            result.append(('user-' + slug(f.stem), f, 'user-native-project'))
    for name in ['density-vs-upregulation-day5', '500bp-bin-95CI',
                 'correlation-graph-simple', 'ORC6-roc-analysis', 'e-distances - Copie',
                 'rescue-analysis', 'survival-baseline-20261026', 'frequency-distribution']:
        f = DOCS / 'testfiles' / (name + '.prism')
        if not f.exists():
            f = DOCS / (name + '.prism')
        if f.exists():
            result.append(('user-' + slug(name), f, 'user-native-project'))
    for name in ['DNA-methylation-fractions','testnew2','example-prism-file-rich',
                 'figure-PNAS','axis-A-auto','axis-B-manual','axis-C-manual-alt','axis-D-restored-auto']:
        f=DOCS/(name+'.prism')
        if f.exists():
            result.append(('user-'+slug(name),f,'user-native-controlled-project'))
    # Additional native multiple-variable data models, retained even without graphs.
    for f in sorted((installation() / 'SampleData').rglob('*.pzfx')):
        result.append(('sample-' + slug(f.stem), f, 'installed-prism-sample'))
    return result


def identity_commands(path):
    return ['OpenOutput ' + quote(path) + ', Clear', 'WText %S', 'CloseOutput']


def native_batch(args, jobs, label):
    """Amortize application startup; retain per-project completion for resume."""
    pending = [(name, lines) for name, lines in jobs
               if not (args.output / 'scripts' / (name + '.complete')).exists()
               and not (args.output / 'scripts' / (name + '.rejected.json')).exists()]
    for offset in range(0, len(pending), 8):
        selected = pending[offset:offset + 8]
        lines = []
        for name, commands in selected:
            lines += commands + ['OpenOutput ' + quote(args.output / 'scripts' / (name + '.complete')) + ', Clear',
                                 'WText %S', 'CloseOutput']
        digest = hashlib.sha256('|'.join(name for name, _ in selected).encode()).hexdigest()[:12]
        try:
            native(args.output, label + '-' + digest, lines, args.timeout)
        except RuntimeError as error:
            if not label.startswith('variant-') or not str(error).startswith('Native batch rejected'):
                raise
            failed=next(name for name,_ in selected if not (args.output/'scripts'/(name+'.complete')).exists())
            dump(args.output/'scripts'/(failed+'.rejected.json'),
                 {'status':'native-rejected','case':failed,'batch':label+'-'+digest,
                  'log':str(args.output/'scripts'/(label+'-'+digest+'.log'))})
            print('native rejected',failed,flush=True)
            native_batch(args,jobs,label)
            return
        print(label, min(offset + 8, len(pending)), '/', len(pending), flush=True)


def captures(directory, meta, prefix):
    lines = []
    for group, section in [('graphs', 'G'), ('layouts', 'L')]:
        for i, entry in enumerate(meta[group], 1):
            base = f'{prefix}-{section.lower()}{i:02}'
            lines += [f'GoTo {section}, {i}'] + identity_commands(directory / (base + '.identity.txt'))
            lines += ['ExportPNG ' + quote(directory / (base + '.png')) + ' 100']
    return lines


def bootstrap(args):
    catalogue = []
    conversions, selected = [], []
    for key, source, origin in sources():
        if args.filter and args.filter not in key:
            continue
        directory = args.output / 'seeds' / key
        directory.mkdir(parents=True, exist_ok=True)
        preserved = directory / ('source' + source.suffix)
        if not preserved.exists():
            shutil.copy2(source, preserved)
        if sha(preserved) != sha(source):
            raise RuntimeError('Source changed since atlas creation: ' + str(source))
        baseline = directory / 'baseline.prism'
        provenance = {'id': key, 'origin': origin, 'source': str(source), 'sourceSha256': sha(source)}
        dump(directory / 'provenance.json', provenance)
        conversions.append(('seed-' + key,
                            ['Open ' + quote(preserved), 'RecalcAll', 'Save ' + quote(baseline),
                             'Save ' + quote(directory / 'baseline.pzfx'), 'Close']))
        selected.append((key, directory, baseline, provenance))
    native_batch(args, conversions, 'seed-batch')
    capture_jobs = []
    for key, directory, baseline, provenance in selected:
        meta = project(baseline)
        dump(directory / 'inventory.json', meta)
        # Separate native Save-As/reopen observations; originals are never saved.
        commands = ['Open ' + quote(baseline)] + captures(directory, meta, 'prism')
        commands += ['Save ' + quote(directory / 'control-resaved.prism'), 'Close',
                     'Open ' + quote(directory / 'control-resaved.prism')]
        commands += captures(directory, meta, 'reopened')
        commands += ['Close', 'Open ' + quote(directory / 'baseline.pzfx')]
        commands += captures(directory, meta, 'pzfx') + ['Close']
        capture_jobs.append(('capture-' + key, commands))
        catalogue.append({**provenance, 'graphs': len(meta['graphs']), 'layouts': len(meta['layouts']),
                          'analyses': [a['sheet'].get('analysisClass') for a in meta['analyses']]})
    native_batch(args, capture_jobs, 'capture-batch')
    dump(args.output / 'seeds.json', catalogue)


def leaves(value, path=()):
    if isinstance(value, dict):
        for key, child in value.items():
            yield from leaves(child, path + (key,))
    else:
        yield path, value


def assign(value, path, replacement):
    for key in path[:-1]:
        value = value[key]
    value[path[-1]] = replacement


def write_parameter_candidate(source, target, analysis_id, path, value, mutations=None):
    member = f'analyses/{analysis_id}/parameters.json'
    sheet_member = f'analyses/{analysis_id}/sheet.json'
    with zipfile.ZipFile(source) as before, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as after:
        for info in before.infolist():
            content = before.read(info.filename)
            if info.filename == member:
                data = json.loads(content)
                for pointer,replacement in mutations or [(path,value)]:
                    assign(data,pointer,replacement)
                content = json.dumps(data, ensure_ascii=True).encode()
            elif info.filename == sheet_member:
                data = json.loads(content)
                data['isCalculated'] = False
                content = json.dumps(data, ensure_ascii=True).encode()
            after.writestr(info, content)


def image_identity(directory, prefix, meta):
    result = []
    mapping_file = directory / 'identity-map.json'
    mapping = json.loads(mapping_file.read_text()) if mapping_file.exists() else {}
    for group, section in [('graphs', 'g'), ('layouts', 'l')]:
        for file in sorted(directory.glob(prefix + '-' + section + '*.identity.txt')):
            title = file.read_text(errors='replace').strip()
            matches = [x for x in meta[group] if x['title'] == title]
            ordinal = int(re.search(r'-' + section + r'(\d+)\.identity\.txt$',file.name).group(1))
            tagged_id = mapping.get(group, {}).get(str(ordinal))
            known = next((x for x in meta[group] if x['id'] == tagged_id),None)
            result.append({'image': file.with_suffix('').with_suffix('.png').name,
                           'title': known['title'] if known else title, 'scriptSheetVariable': title,
                           'nativeId': tagged_id if known else matches[0]['id'] if len(matches) == 1 else None,
                           'identity': 'native-tag-save-uid' if known else 'unique-native-title' if len(matches) == 1 else 'unresolved',
                           'group': group})
    return result


def establish_identities(args):
    """Observe graph UUIDs in tagged disposable copies; %S sanitizes sheet names."""
    projects = []
    for inv in sorted((args.output/'seeds').glob('*/inventory.json')):
        projects.append((inv.parent, inv.parent/'baseline.prism', json.loads(inv.read_text())))
    for receipt in sorted((args.output/'variants').glob('*/receipt.json')):
        if json.loads(receipt.read_text()).get('status')!='native-rejected':
            projects.append((receipt.parent, receipt.parent/'project.prism', project(receipt.parent/'project.prism')))
    jobs = []
    for directory, source, meta in projects:
        commands = ['Open '+quote(source)]
        for group, section in [('graphs','G'),('layouts','L'),('data','D')]:
            for ordinal, entry in enumerate(meta[group],1):
                commands += [f'GoTo {section}, {ordinal}', f'SetSheetTitle "ATLAS_{section}_{ordinal:04}"']
        commands += ['Save '+quote(directory/'identity-map.prism'),'Close']
        jobs.append(('identity-'+directory.name,commands))
    native_batch(args,jobs,'identity-batch')
    for directory, source, meta in projects:
        tagged = project(directory/'identity-map.prism')
        mapping = {'sourceSha256':sha(source)}
        for group, section in [('graphs','G'),('layouts','L'),('data','D')]:
            native_ids = {x['id'] for x in meta[group]}
            if native_ids != {x['id'] for x in tagged[group]}:
                raise RuntimeError('Native identity changed while tagging '+str(source))
            mapping[group] = {}
            for entry in tagged[group]:
                match = re.fullmatch('ATLAS_'+section+r'_(\d+)',entry['title'])
                if not match:
                    raise RuntimeError('Native tag did not survive Save As '+str(source))
                mapping[group][str(int(match.group(1)))] = entry['id']
        dump(directory/'identity-map.json',mapping)
        receipt = directory/'receipt.json'
        if receipt.exists():
            record = json.loads(receipt.read_text())
            record['images'] = image_identity(directory,'native',meta)
            dump(receipt,record)
    print('Verified native graph/layout/data UUID maps:',len(projects),flush=True)


def semantic_graphs(baseline):
    """Use the production decoder; do not duplicate its axis/text interpretation."""
    cached = baseline.parent / 'semantics.json'
    if cached.exists():
        data = json.loads(cached.read_text())
        if data.get('sourceSha256') == sha(baseline) and data.get('decoderOutputEncoding')=='utf-8':
            return data['graphs']
    code = r'''
const fs=require('node:fs'), path=require('node:path');
const root=process.argv[2], Z=require(path.join(root,'libs/jszip.min.js'));
const b=require(path.join(root,'js/shared/prismBinary.js'));
(async()=>{const z=await Z.loadAsync(fs.readFileSync(process.argv[1]));
const d=JSON.parse(await z.file('document.json').async('string')); const graphs={};
for(const id of d.sheets.graphs||[]){try{const f=z.file('graphs/'+id+'/data.bin');
if(!f){graphs[id]={status:'no-pcff-member'};continue;}
const o=b.parseOuter(await f.async('uint8array'));
graphs[id]={status:'decoded',axes:b.extractAxisSemantics(o),texts:b.extractTexts(o),family:b.extractGraphFamilyEvidence(o)};
}catch(e){graphs[id]={status:'unparsed',reason:e.message};}}
process.stdout.write(JSON.stringify(graphs));})().catch(e=>{process.stderr.write(e.message);process.exitCode=1;});
'''
    graphs = json.loads(subprocess.check_output(['node', '-e', code, str(baseline), str(ROOT)], text=True,encoding='utf-8'))
    dump(cached, {'sourceSha256': sha(baseline), 'decoderOutputEncoding':'utf-8','graphs': graphs})
    return graphs


def variants(args):
    planned = []
    used_parameters = set()
    used_source_edits = set()
    # Reuse common field encodings; do not repeat identical probes on all examples.
    graph_probe_seeds = {'portfolio-area-fills', 'portfolio-column-scatter',
                         'portfolio-left-and-right-y-axes', 'portfolio-pie-chart',
                         'portfolio-donut-plot', 'portfolio-layout-with-4-graphs',
                         'portfolio-confidence-bands', 'portfolio-rainbow-scatter',
                         'user-column-animals', 'user-multiple-graph-types-merged'}
    for inv in sorted((args.output / 'seeds').glob('*/inventory.json')):
        key, directory = inv.parent.name, inv.parent
        if args.filter and args.filter not in key:
            continue
        meta = json.loads(inv.read_text())
        baseline = directory / 'baseline.prism'
        semantics = semantic_graphs(baseline)
        # Title lengths stress native text records, flags, length mirrors and layout.
        if meta['graphs'] and key in graph_probe_seeds:
            for label, text in [('title-short', 'Atlas A'),
                                ('title-long', 'Atlas long title: independently controlled geometry and text length 0123456789'),
                                ('title-unicode', 'Atlas micro \u00b5 alpha \u03b1 beta \u03b2 degree \u00b0')]:
                planned.append({'id': key + '--' + label, 'seed': key, 'kind': 'native-script-title',
                                'commands': ['GoTo G, 1', 'SetGraphTitle "' + text + '"'],
                                'expected': {'title': text}, 'source': str(baseline), 'meta': meta})
        first_title_file = directory / 'prism-g01.identity.txt'
        first_title = first_title_file.read_text(errors='replace').strip() if first_title_file.exists() else ''
        first_matches = [g for g in meta['graphs'] if g['title'] == first_title]
        if key in graph_probe_seeds and len(first_matches) == 1 and not any(s in key for s in ['pie', 'donut', 'forest', 'odds-ratio']):
            owner = first_matches[0]['id']
            axes = semantics.get(owner, {}).get('axes', {})
            axis = axes.get('primaryY', {})
            domain = axis.get('drawnAxisExtent', {})
            lo, hi = domain.get('min'), domain.get('max')
            if axis.get('scale', {}).get('type') == 'linear' and all(isinstance(n, (int,float)) and math.isfinite(n) for n in [lo,hi]) and hi > lo:
                span = hi - lo
                options = [('y-bottom', 'bottom', lo - span * 0.2),
                           ('y-top', 'top', hi + span * 0.4),
                           ('y-interval', 'interval', span / 4)]
                for label, option, value in options:
                    planned.append({'id': key + '--' + label, 'seed': key, 'kind': 'native-script-axis',
                                    'commands': ['GoTo G, 1', f'SetAxisLimits Y {option} {value:.12g}'],
                                    'expected': {'graphId': owner, 'axis': 'primaryY', 'setting': option, 'value': value},
                                    'source': str(baseline), 'meta': meta})
                planned.append({'id': key + '--combined', 'seed': key, 'kind': 'native-script-combined',
                                'commands': ['GoTo G, 1', 'SetGraphTitle "Atlas combined"',
                                             'SetAxisTitle X "Atlas X"', 'SetAxisTitle Y "Atlas Y"',
                                             f'SetAxisLimits Y bottom {lo-span*0.2:.12g}',
                                             f'SetAxisLimits Y top {hi+span*0.4:.12g}',
                                             f'SetAxisLimits Y interval {span/4:.12g}'],
                                'expected': {'graphId': owner, 'title': 'Atlas combined', 'xLabel': 'Atlas X',
                                             'yLabel': 'Atlas Y', 'bottom': lo-span*0.2,
                                             'top': hi+span*0.4, 'interval': span/4},
                                'source': str(baseline), 'meta': meta})
        # Deduplicate option probes by exact native schema + parameter path + value.
        for analysis in meta['analyses']:
            params = analysis['parameters']
            analysis_class = analysis['sheet'].get('analysisClass')
            if analysis_class in {'BLAND_ALTMAN','ONE_WAY_ANOVA','NONLINEAR_REGRESSION',
                                  'SIMPLE_LINEAR_REGRESSION','ROC_CURVE','T_TESTS_AND_NONPARAMETRIC'} and analysis_class not in used_source_edits:
                inputs = analysis['sheet'].get('inputSheets', [])
                raw = next(((i,t) for i,t in enumerate(meta['data'],1)
                            if inputs and t['id'] == inputs[0]['uid']), None)
                if raw:
                    ordinal, table_entry = raw
                    table = table_entry['sheet']['table']
                    if table['format'] in ['column','xy'] and table['dataSets'][0] in [x['uid'] for x in analysis['sheet'].get('inputDataSets',[])]:
                        member = f'data/tables/{table["uid"]}/data.csv'
                        with zipfile.ZipFile(baseline) as archive:
                            rows = list(csv.reader(archive.read(member).decode('utf-8-sig').splitlines()))
                        column = 1 if table['format'] == 'xy' or table.get('rowTitlesDataSet') else 0
                        try:
                            previous = float(rows[0][column])
                        except (ValueError,IndexError):
                            previous = float('nan')
                        if math.isfinite(previous):
                            changed = previous * 1.125 + 0.125
                            variant_id = key + '--source-edit-' + slug(analysis_class)
                            destination = args.output / 'variants' / variant_id
                            destination.mkdir(parents=True,exist_ok=True)
                            import_file = destination / 'value.csv'
                            import_file.write_text(f'{changed:.15g}\n',encoding='ascii')
                            planned.append({'id': variant_id, 'seed': key, 'kind':'native-script-source-edit',
                                            'analysisId':analysis['id'], 'analysisClass':analysis_class,
                                            'source':str(baseline),'meta':meta,
                                            'commands':[f'GoTo D, {ordinal}'] + identity_commands(destination/'table.identity.txt') +
                                                       ['Import '+quote(import_file)+', 1, 1'],
                                            'expected':{'tableId':table_entry['id'],'tableTitle':table_entry['title'],
                                                        'member':member,'row':0,'column':column,'before':previous,'value':changed}})
                            used_source_edits.add(analysis_class)
            for pointer, previous in leaves(params.get('content', {}), ('content',)):
                if len(pointer) < 3 or pointer[1] not in ['confidence', 'diagnostics', 'options', 'report', 'calc']:
                    continue
                if any(token in pointer for token in ['initialValues', 'pValueStyle', 'fixedPoint']):
                    continue
                replacements = []
                if isinstance(previous, bool):
                    replacements = [not previous]
                elif pointer[-1] == 'confidenceLevel' and isinstance(previous, (int, float)):
                    replacements = [90.0, 99.0]
                elif pointer[-1] in ['significanceLevel', 'alpha'] and isinstance(previous, (int, float)):
                    replacements = [0.01, 0.1]
                for replacement in replacements:
                    signature = (params.get('$id'), pointer, str(replacement))
                    if signature in used_parameters or previous == replacement:
                        continue
                    used_parameters.add(signature)
                    label = 'parameter-' + slug('-'.join(pointer[1:]) + '-' + str(replacement))
                    planned.append({'id': key + '--' + label, 'seed': key,
                                    'kind': 'parameter-hypothesis-native-recalculation',
                                    'analysisId': analysis['id'], 'analysisClass': analysis['sheet'].get('analysisClass'),
                                    'parameterPath': list(pointer), 'before': previous, 'after': replacement,
                                    'source': str(baseline), 'meta': meta})
    if args.limit:
        planned = planned[:args.limit]
    dump(args.output / 'variant-plan.json', [{k: v for k, v in p.items() if k != 'meta'} for p in planned])
    if args.plan_only:
        print(json.dumps({'planned': len(planned), 'kinds': dict(collections.Counter(p['kind'] for p in planned))}))
        return
    results, jobs = [], []
    for entry in planned:
        dest = args.output / 'variants' / entry['id']
        dest.mkdir(parents=True, exist_ok=True)
        input_path = pathlib.Path(entry['source'])
        if entry['kind'].startswith('parameter-'):
            input_path = dest / 'input-candidate.prism'
            if not input_path.exists():
                write_parameter_candidate(pathlib.Path(entry['source']), input_path, entry['analysisId'],
                                          entry['parameterPath'], entry['after'])
        if not (dest/'project.prism').exists() or not (dest/'project.pzfx').exists():
            commands = ['Open ' + quote(input_path)] + entry.get('commands', []) + ['RecalcAll']
            commands += ['Save ' + quote(dest / 'project.prism'), 'Save ' + quote(dest / 'project.pzfx'), 'Close']
            jobs.append(('generate-'+entry['id'], commands))
    native_batch(args, jobs, 'variant-generation')
    # Analyses can add/remove graphs. Count only the actual recalculated project.
    jobs=[]
    for entry in planned:
        dest=args.output/'variants'/entry['id']
        if (args.output/'scripts'/('generate-'+entry['id']+'.rejected.json')).exists():
            continue
        after=project(dest/'project.prism')
        commands=['Open '+quote(dest/'project.prism')]+captures(dest,after,'native')+['Close']
        commands+=['Open '+quote(dest/'project.prism')]+captures(dest,after,'reopened')+['Close']
        jobs.append((entry['id'],commands))
    native_batch(args, jobs, 'variant-capture')
    for entry in planned:
        dest = args.output / 'variants' / entry['id']
        rejected=next((p for p in [args.output/'scripts'/('generate-'+entry['id']+'.rejected.json'),
                                   args.output/'scripts'/(entry['id']+'.rejected.json')] if p.exists()),None)
        if rejected:
            record={k:v for k,v in entry.items() if k!='meta'}
            record.update(json.loads(rejected.read_text()))
            record['images']=[]
            dump(dest/'receipt.json',record)
            results.append(record)
            continue
        after = project(dest / 'project.prism')
        record = {k: v for k, v in entry.items() if k != 'meta'}
        record['nativeRun'] = {'status': 'complete', 'marker': str(args.output / 'scripts' / (entry['id'] + '.complete'))}
        record['parameterRetained'] = None
        record['graphCountBefore']=len(entry['meta']['graphs'])
        record['graphCountAfter']=len(after['graphs'])
        if entry['kind'] == 'native-script-source-edit':
            expected = entry['expected']
            with zipfile.ZipFile(dest/'project.prism') as archive:
                rows = list(csv.reader(archive.read(expected['member']).decode('utf-8-sig').splitlines()))
            observed = float(rows[expected['row']][expected['column']])
            identity = (dest/'table.identity.txt').read_text(errors='replace').strip()
            record['sourceEditMatched'] = math.isclose(observed,expected['value'],rel_tol=1e-10,abs_tol=1e-10) and identity == expected['tableTitle']
            original = next(a for a in entry['meta']['analyses'] if a['id']==entry['analysisId'])
            computed = next(a for a in after['analyses'] if a['id']==entry['analysisId'])
            record['resultsChanged'] = original['results'] != computed['results']
            record['calculated'] = computed['sheet'].get('isCalculated')
            dump(dest/'analysis.json',computed)
        elif entry['kind'].startswith('native-script-'):
            decoded = semantic_graphs(dest / 'project.prism')
            expected = entry['expected']
            target = expected.get('graphId')
            if not target:
                source_title = (args.output / 'seeds' / entry['seed'] / 'prism-g01.identity.txt').read_text(errors='replace').strip()
                matches = [g for g in entry['meta']['graphs'] if g['title'] == source_title]
                target = matches[0]['id'] if len(matches) == 1 else None
            actual = decoded.get(target, {})
            checks = {}
            for role in ['title', 'xLabel', 'yLabel']:
                if role in expected:
                    observed = actual.get('texts', {}).get('labels', {}).get(role)
                    checks[role] = {'expected': expected[role], 'observed': observed, 'matched': observed == expected[role]}
            axis = actual.get('axes', {}).get('primaryY', {})
            values = {**axis.get('drawnAxisExtent', {}), 'interval': axis.get('tickInterval')}
            for setting, field in [('bottom', 'min'), ('top', 'max'), ('interval', 'interval')]:
                wanted = expected.get(setting, expected.get('value') if expected.get('setting') == setting else None)
                if wanted is not None:
                    observed = values.get(field)
                    checks[setting] = {'expected': wanted, 'observed': observed,
                                       'matched': isinstance(observed, (int,float)) and math.isclose(observed,wanted,rel_tol=1e-8,abs_tol=1e-8)}
            record['fieldChecks'] = checks
            record['allRequestedFieldsMatched'] = bool(checks) and all(c['matched'] for c in checks.values())
        if entry['kind'].startswith('parameter-'):
            actual = next(a for a in after['analyses'] if a['id'] == entry['analysisId'])
            value = actual['parameters']
            for token in entry['parameterPath']:
                value = value[token]
            record['parameterRetained'] = value == entry['after']
            record['calculated'] = actual['sheet'].get('isCalculated')
            original = next(a for a in entry['meta']['analyses'] if a['id'] == entry['analysisId'])
            record['resultsChanged'] = original['results'] != actual['results']
            record['evidence'] = 'native-accepted-probe; independent option UI confirmation not performed'
            dump(dest / 'analysis.json', actual)
        record['images'] = image_identity(dest, 'native', after)
        dump(dest / 'receipt.json', record)
        results.append(record)
        if len(results)%25==0 or len(results)==len(planned):
            print('verified variant receipts',len(results),'/',len(planned),flush=True)
    dump(args.output / 'variants.json', results)


def numerical_receipts(args):
    """Independent SciPy OLS/profile checks; native values are comparison only."""
    import numpy as np
    from scipy.optimize import least_squares, brentq
    from scipy.stats import f as f_distribution
    reference = args.output/'seeds/portfolio-confidence-bands/baseline.prism'
    files = [reference]
    files += sorted((args.output/'variants').glob('portfolio-confidence-bands--parameter-confidence-confidencelevel-*/project.prism'))
    edited = args.output/'variants/portfolio-confidence-bands--source-edit-nonlinear-regression/project.prism'
    if edited.exists():
        files.append(edited)
    receipts = []
    for file in files:
        meta = project(file)
        analysis = next(a for a in meta['analyses'] if a['sheet']['analysisClass']=='NONLINEAR_REGRESSION')
        table = meta['data'][0]['sheet']['table']
        with zipfile.ZipFile(file) as archive:
            rows = list(csv.reader(archive.read(f'data/tables/{table["uid"]}/data.csv').decode('utf-8-sig').splitlines()))
        points = [(float(row[0]),float(y)) for row in rows if row and row[0] for y in row[1:] if y]
        x,y = np.array(points).T
        def residual(p):
            return (p[0]-p[1])*np.exp(-p[2]*x)+p[1]-y
        fit = least_squares(residual,[max(y),min(y),1/np.median(x)],
                            bounds=([-np.inf,-np.inf,1e-12],[np.inf,np.inf,np.inf]),
                            x_scale='jac',ftol=1e-12,xtol=1e-12,gtol=1e-12,max_nfev=10000)
        sse = float(fit.fun@fit.fun)
        native_model = next(iter(analysis['results']['content']['models'].values()))['value']
        native_parameters = native_model['parameters']
        level = analysis['parameters']['content']['confidence']['confidenceLevel']
        covariance = np.linalg.inv(fit.jac.T@fit.jac)*(sse/(len(y)-3))
        threshold = sse*(1+f_distribution.ppf(level/100,1,len(y)-3)/(len(y)-3))
        parameters = []
        for index,name in enumerate(['Y0','Plateau','K']):
            native_value = next(iter(native_parameters[name].values()))['value']
            free = [i for i in range(3) if i!=index]
            def profiled(fixed):
                def objective(values):
                    p=fit.x.copy();p[index]=fixed;p[free]=values
                    return residual(p)
                lower = [1e-12 if i==2 else -np.inf for i in free]
                fitted=least_squares(objective,fit.x[free],bounds=(lower,[np.inf]*2),
                                     x_scale='jac',ftol=1e-11,xtol=1e-11,gtol=1e-11,max_nfev=10000)
                if not fitted.success:
                    raise RuntimeError('Independent profile refit did not converge')
                return float(fitted.fun@fitted.fun)-threshold
            intervals=[]
            for direction in [-1,1]:
                step=float(math.sqrt(covariance[index,index]))
                edge=float(fit.x[index])
                for _ in range(35):
                    edge=float(fit.x[index]+direction*step)
                    if index==2:
                        edge=max(1e-12,edge)
                    if profiled(edge)>=0:
                        break
                    step*=1.8
                else:
                    raise RuntimeError('Independent profile interval was not bracketed')
                bracket=sorted([edge,float(fit.x[index])])
                intervals.append(float(brentq(profiled,*bracket,xtol=1e-10)))
            tolerance=3e-5 if name=='K' else 0.04
            target=native_value['ci']
            parameters.append({'name':name,'estimate':float(fit.x[index]),'nativeEstimate':native_value['estimate'],
                               'profile':intervals,'nativeProfile':[target['lower'],target['upper']],
                               'matched':abs(fit.x[index]-native_value['estimate'])<=tolerance and
                                         abs(intervals[0]-target['lower'])<=tolerance and
                                         abs(intervals[1]-target['upper'])<=tolerance})
        record={'project':str(file.relative_to(args.output)),'method':'independent SciPy OLS and extra-SS F profile refits',
                'observations':len(y),'confidenceLevel':level,'parameters':parameters,
                'matched':all(p['matched'] for p in parameters)}
        receipts.append(record)
    dump(args.output/'independent-numerical-checks.json',receipts)
    return receipts


def data_cases(args):
    """Change only documented PZFX data cells; keep native graphs/analyses intact."""
    # Prism's opaque Template reader requires the vendor's namespace prefixes.
    ET.register_namespace('', 'http://graphpad.com/prism/Prism.htm')
    ET.register_namespace('dt', 'urn:schemas-microsoft-com:datatypes')
    suites=[
        ('user-density-vs-upregulation-day5','T_TESTS_AND_NONPARAMETRIC',None,[
            ('small-no-ties',None,[[1,3,5,7,9],[2,4,6,8,10,12,14]]),
            ('small-ties',None,[[1,1,2,2,3],[1,2,2,3,3,4]]),
            ('paired-varying',None,[[10,20,30,40,50,60],[12,19,35,39,56,64]]),
            ('unequal-large',None,[[i*i/10 for i in range(1,31)],[(i+2)**2/10 for i in range(1,36)]]),
            ('missing',None,[[1,None,3,5,None,7],[2,4,None,6,8,10]])]),
        ('portfolio-box-and-whiskers-with-asterisks','ONE_WAY_ANOVA',None,[
            ('balanced',None,[[10*j+i+(-1)**i*.2 for i in range(6)] for j in range(4)]),
            ('balanced-interaction',None,[[10*j+i+((i*(j+1))%5-2)*.4 for i in range(6)] for j in range(4)]),
            ('unequal-n-variance',None,[[5*j+i*(j+1) for i in range(3+j*2)] for j in range(4)])]),
        ('user-dna-methylation-fractions','ONE_WAY_ANOVA','KRUSKAL_WALLIS_TEST',[
            ('tied-ranks',None,[[j,j+1,j+1,j+2,j+3,j+3] for j in range(4)])]),
        ('user-orc6-roc-analysis','ROC_CURVE',None,[
            ('separated',None,[list(range(1,9)),list(range(11,19))]),
            ('reversed',None,[list(range(11,19)),list(range(1,9))]),
            ('overlap-ties',None,[[1,2,2,3,4,5,5],[2,2,3,4,5,5,6,7,8]])]),
        ('user-e-distances-copie','SIMPLE_LINEAR_REGRESSION',None,[
            ('known-line',list(range(1,13)),[[2*x+3+(-1)**x*.2 for x in range(1,13)]]),
            ('negative-x',list(range(-6,7)),[[-1.5*x+7+(-1)**x*.1 for x in range(-6,7)]]),
            ('heterogeneous-noise',list(range(1,13)),[[2*x+3+(-1)**x*x*.2 for x in range(1,13)]])]),
        ('portfolio-bland-altman-plot','BLAND_ALTMAN',None,[
            ('paired-bias',None,[[10*i for i in range(1,9)],[10*i+2+(-1)**i*.5 for i in range(1,9)]]),
            ('paired-missing',None,[[10,20,None,40,50,60],[12,None,33,44,52,63]])])]
    planned=[]
    local=lambda tag:tag.split('}')[-1]
    for seed,analysis_class,design,cases in suites:
        directory=args.output/'seeds'/seed
        meta=json.loads((directory/'inventory.json').read_text())
        analysis=next((a for a in meta['analyses'] if a['sheet']['analysisClass']==analysis_class and
                       (not design or a['parameters']['content'].get('experimentalDesign')==design)),None)
        if not analysis:
            continue
        input_id=analysis['sheet']['inputSheets'][0]['uid']
        table=next(t for t in meta['data'] if t['id']==input_id)
        for name,x,ys in cases:
            variant_id=seed+'--data-'+name
            dest=args.output/'variants'/variant_id
            dest.mkdir(parents=True,exist_ok=True)
            tree=ET.parse(directory/'baseline.pzfx')
            matches=[n for n in tree.getroot() if local(n.tag) in ['Table','Table1024'] and
                     next((v.text for v in n if local(v.tag)=='Title'),None)==table['title']]
            if len(matches)!=1:
                raise RuntimeError('PZFX source table identity is ambiguous')
            node=matches[0]
            columns=[n for n in node if local(n.tag)=='YColumn']
            if len(ys)>len(columns):
                raise RuntimeError('Data fixture exceeds native column schema')
            # Fill every existing data column; preserve dataset identities and titles.
            for i,col in enumerate(columns):
                subcolumns=[n for n in col if local(n.tag)=='Subcolumn']
                if len(subcolumns)!=1:
                    raise RuntimeError('This fixture requires single-value columns')
                sub=subcolumns[0]
                for old in list(sub):
                    if local(old.tag)=='d':sub.remove(old)
                for value in ys[i] if i<len(ys) else []:
                    cell=ET.SubElement(sub,sub.tag.replace('Subcolumn','d'))
                    cell.text=None if value is None else format(value,'.15g')
            if x is not None:
                for col in node:
                    if local(col.tag) in ['XColumn','XAdvancedColumn']:
                        sub=next(n for n in col if local(n.tag)=='Subcolumn')
                        for old in list(sub):
                            if local(old.tag)=='d':sub.remove(old)
                        for value in x:
                            ET.SubElement(sub,sub.tag.replace('Subcolumn','d')).text=format(value,'.15g')
            input_file=dest/'input-data.pzfx'
            tree.write(input_file,encoding='utf-8',xml_declaration=True)
            planned.append({'id':variant_id,'seed':seed,'kind':'native-template-data',
                            'source':str(directory/'baseline.prism'),'analysisClass':analysis_class,
                            'tableTitle':table['title'],'x':x,'columns':ys,'input':str(input_file)})
    jobs=[]
    for row in planned:
        dest=args.output/'variants'/row['id']
        jobs.append(('data-generate-'+row['id'],['Open '+quote(pathlib.Path(row['input'])),'RecalcAll',
                    'Save '+quote(dest/'project.prism'),'Save '+quote(dest/'project.pzfx'),'Close']))
    native_batch(args,jobs,'data-generation')
    jobs=[]
    for row in planned:
        dest=args.output/'variants'/row['id'];meta=project(dest/'project.prism')
        if not any(a['sheet']['analysisClass']==row['analysisClass'] for a in meta['analyses']):
            raise RuntimeError('Native XML template lost its configured analysis: '+row['id'])
        jobs.append(('data-capture-'+row['id'],['Open '+quote(dest/'project.prism')]+captures(dest,meta,'native')+
                    ['Close','Open '+quote(dest/'project.prism')]+captures(dest,meta,'reopened')+['Close']))
    native_batch(args,jobs,'data-capture')
    for row in planned:
        dest=args.output/'variants'/row['id'];meta=project(dest/'project.prism')
        row['images']=image_identity(dest,'native',meta)
        row['evidence']='native recomputation from template parameters and explicitly generated observations'
        dump(dest/'receipt.json',row)
        dump(dest/'inventory.json',meta)
    print('Native data-profile cases:',len(planned),flush=True)


def encoding_cases(args):
    source=args.output/'seeds/portfolio-before-after/baseline.prism'
    for label,encoding,text in [('utf8-bom','utf-8-sig','Atlas micro \u00b5 alpha \u03b1 beta \u03b2 degree \u00b0'),
                                ('utf16','utf-16','Atlas micro \u00b5 alpha \u03b1 beta \u03b2 degree \u00b0'),
                                ('windows1252','cp1252','Atlas micro \u00b5 degree \u00b0')]:
        key='encoding-'+label;dest=args.output/'variants'/key;dest.mkdir(parents=True,exist_ok=True)
        meta=project(source)
        record={'id':key,'seed':'portfolio-before-after','kind':'native-script-encoding','source':str(source),
                'encoding':encoding,'expectedText':text,'images':[]}
        commands=['Open '+quote(source),'GoTo G, 1','SetGraphTitle "'+text+'"',
                  'Save '+quote(dest/'project.prism'),'Save '+quote(dest/'project.pzfx')]
        commands+=captures(dest,meta,'native')+['Close','Open '+quote(dest/'project.prism')]
        commands+=captures(dest,meta,'reopened')+['Close']
        try:
            native(args.output,key,commands,args.timeout,encoding=encoding)
        except RuntimeError as error:
            if not str(error).startswith('Native batch rejected'):raise
            record['status']='native-rejected';record['reason']=str(error)
        else:
            after=project(dest/'project.prism')
            decoded=semantic_graphs(dest/'project.prism')
            record['decodedTexts']=[v.get('texts',{}).get('labels',{}).get('title') for v in decoded.values()]
            record['decodedTextMatched']=text in record['decodedTexts']
            record['images']=image_identity(dest,'native',after)
        dump(dest/'receipt.json',record)
    print('Native script encoding probes complete',flush=True)


def recipe_cases(args):
    """Version-bounded native enum probes; validate retained settings, not names alone."""
    entries=[]
    def add(key,source,analysis_class,changes):
        entries.append({'id':'recipe-'+key,'kind':'native-recipe-probe','source':str(source),
                        'analysisClass':analysis_class,'changes':changes,'images':[]})
    paired=args.output/'variants/user-density-vs-upregulation-day5--data-paired-varying/project.prism'
    for design in ['UNPAIRED_T_TEST','WELCH_T_TEST','PAIRED_T_TEST','RATIO_PAIRED_T_TEST',
                   'MANN_WHITNEY_TEST','WILCOXON_TEST','KOLMOGOROV_SMIRNOV_TEST']:
        add('two-sample-'+slug(design),paired,'T_TESTS_AND_NONPARAMETRIC',{'content/experimentalDesign':design})
        if design in ['UNPAIRED_T_TEST','WELCH_T_TEST','PAIRED_T_TEST','MANN_WHITNEY_TEST','WILCOXON_TEST']:
            add('one-tailed-'+slug(design),paired,'T_TESTS_AND_NONPARAMETRIC',
                {'content/experimentalDesign':design,'content/options/pValueTailType':'P_VALUE_ONE_TAILED'})
    balanced=args.output/'variants/portfolio-box-and-whiskers-with-asterisks--data-balanced-interaction/project.prism'
    for design,method in [('ORDINARY_ANOVA',None),('BROWN_FORSYTHE_ANOVA',None),
                          ('KRUSKAL_WALLIS_TEST',None),('FRIEDMAN_TEST',None),
                          ('REPEATED_MEASURES_ANOVA','GLM'),('REPEATED_MEASURES_ANOVA','REML')]:
        changes={'content/experimentalDesign':design}
        if method:changes['content/repeatedMeasures/method']=method
        if design in ['KRUSKAL_WALLIS_TEST','FRIEDMAN_TEST']:
            changes['content/postTests/pairwiseTests/multipleComparisons/statistical/test']='DUNN'
        add('one-way-'+slug(design+'-'+str(method)),balanced,'ONE_WAY_ANOVA',changes)
    for test in ['TUKEY','DUNNET','BONFERRONI_DUNN','BONFERRONI_SIDAK','HOLM_SIDAK']:
        changes={'content/postTests/pairwiseTests/multipleComparisons/statistical/test':test}
        if test=='DUNNET':changes['content/postTests/pairwiseTests/pairwiseDesign/type']='CONTROL_VS_ALL'
        add('posttest-'+slug(test),balanced,'ONE_WAY_ANOVA',changes)
    add('posttest-tukey-all-pairs',balanced,'ONE_WAY_ANOVA',
        {'content/postTests/pairwiseTests/pairwiseDesign/type':'ALL_VS_ALL',
         'content/postTests/pairwiseTests/multipleComparisons/statistical/test':'TUKEY'})
    add('one-way-greenhouse-geisser',balanced,'ONE_WAY_ANOVA',
        {'content/experimentalDesign':'REPEATED_MEASURES_ANOVA','content/repeatedMeasures/method':'GLM',
         'content/repeatedMeasures/assumeSphericity':False})
    for test in ['BENJAMINI_HOCHBERG','BENJAMINI_YEKUTIELI','BENJAMINI_KRIEGER_YEKUTIELI']:
        add('fdr-'+slug(test),balanced,'ONE_WAY_ANOVA',
            {'content/postTests/pairwiseTests/multipleComparisons/type':'FDR',
             'content/postTests/pairwiseTests/multipleComparisons/fdr/test':test})
    add('posttest-no-correction',balanced,'ONE_WAY_ANOVA',
        {'content/postTests/pairwiseTests/multipleComparisons/type':'NO_CORRECTION'})
    for test in ['GAMES_HOWELL','DUNNET_T3','TAMHANE_T2']:
        add('unequal-variance-'+slug(test),balanced,'ONE_WAY_ANOVA',
            {'content/experimentalDesign':'BROWN_FORSYTHE_ANOVA',
             'content/postTests/pairwiseTests/multipleComparisons/statistical/test':test})
    nonlinear=args.output/'seeds/portfolio-confidence-bands/baseline.prism'
    for label,changes in [
        ('wald',{'content/confidence/ciMethod':'WALD'}),
        ('prediction-band',{'content/graph/curveBands/type':'PREDICTION'}),
        ('no-band',{'content/graph/curveBands/type':'NONE'}),
        ('replicate-means',{'content/data/handleReplicatesAs':'AVERAGE'}),
        ('weight-x2',{'content/method/weighting/type':'1/X^2'}),
        ('weight-y2',{'content/method/weighting/type':'1/Y^K','content/method/weighting/k':2.0}),
        ('weight-sd2',{'content/method/weighting/type':'1/SD^2'}),
        ('fixed-plateau',{'content/model/constraints/Plateau':{'type':'CONST','value':0.0}}),
        ('robust',{'content/method/fittingMethod':'ROBUST','content/confidence/calcCI':False}),
        ('rout-report',{'content/method/outliers/method':'REPORT'}),
        ('rout-eliminate',{'content/method/outliers/method':'ELIMINATE'})]:
        add('nonlinear-'+label,nonlinear,'NONLINEAR_REGRESSION',changes)
    add('nonlinear-global-slope',args.output/'seeds/user-drug-response/baseline.prism','NONLINEAR_REGRESSION',
        {'content/model/constraints/HillSlope':{'type':'SHARE','value':0.0}})
    add('correlation-pearson',args.output/'seeds/user-correlation-graph-simple/baseline.prism','CORRELATION',
        {'content/experimentalDesign':'PARAMETRIC'})
    for method in ['WILSON_BROWN','WILSON','ASYMPTOTIC']:
        add('roc-'+slug(method),args.output/'variants/user-orc6-roc-analysis--data-overlap-ties/project.prism','ROC_CURVE',
            {'content/options/confidenceMethod':method})
    jobs=[]
    for row in entries:
        dest=args.output/'variants'/row['id'];dest.mkdir(parents=True,exist_ok=True)
        source=pathlib.Path(row['source']);meta=project(source)
        analysis=next(a for a in meta['analyses'] if a['sheet']['analysisClass']==row['analysisClass'])
        row['analysisId']=analysis['id'];row['schema']=analysis['parameters']['$id']
        candidate=dest/'input-candidate.prism'
        mutations=[(pointer.split('/'),value) for pointer,value in row['changes'].items()]
        write_parameter_candidate(source,candidate,analysis['id'],None,None,mutations=mutations)
        jobs.append(('recipe-generate-'+row['id'],['Open '+quote(candidate),'RecalcAll',
                     'Save '+quote(dest/'project.prism'),'Save '+quote(dest/'project.pzfx'),'Close']))
    native_batch(args,jobs,'variant-recipes-generation')
    jobs=[]
    for row in entries:
        dest=args.output/'variants'/row['id']
        if (args.output/'scripts'/('recipe-generate-'+row['id']+'.rejected.json')).exists():continue
        meta=project(dest/'project.prism')
        jobs.append(('recipe-capture-'+row['id'],['Open '+quote(dest/'project.prism')]+captures(dest,meta,'native')+
                    ['Close','Open '+quote(dest/'project.prism')]+captures(dest,meta,'reopened')+['Close']))
    native_batch(args,jobs,'variant-recipes-capture')
    for row in entries:
        dest=args.output/'variants'/row['id']
        rejection=args.output/'scripts'/('recipe-generate-'+row['id']+'.rejected.json')
        if rejection.exists():
            row['status']='native-rejected';row['rejection']=json.loads(rejection.read_text())
        else:
            meta=project(dest/'project.prism');a=next(a for a in meta['analyses'] if a['id']==row['analysisId'])
            checks=[]
            for pointer,value in row['changes'].items():
                observed=a['parameters']
                for token in pointer.split('/'):observed=observed.get(token) if isinstance(observed,dict) else None
                checks.append({'path':pointer,'requested':value,'observed':observed,'matched':observed==value})
            row['parameterChecks']=checks;row['parametersRetained']=all(c['matched'] for c in checks)
            row['calculated']=a['sheet'].get('isCalculated')
            row['resultStatus']=(a['results'] or {}).get('content',{}).get('status')
            row['images']=image_identity(dest,'native',meta)
            row['evidence']='programmatic native recipe; retained settings and native calculation checked; numerical certification is separate'
            dump(dest/'analysis.json',a)
            dump(dest/'inventory.json',meta)
        dump(dest/'receipt.json',row)
    print('Native analysis recipe probes:',len(entries),flush=True)


def parameter_catalogue(args, variant_records):
    fields={}
    schemas = {}
    for inv in sorted((args.output/'seeds').glob('*/inventory.json')):
        meta=json.loads(inv.read_text())
        for analysis in meta['analyses']:
            schema=analysis['parameters'].get('$id','')
            schemas[inv.parent.name, analysis['id']] = schema
            for pointer,value in leaves(analysis['parameters'].get('content',{}),('content',)):
                key=(schema,'/'.join(pointer))
                row=fields.setdefault(key,{'class':analysis['sheet']['analysisClass'],'schema':schema,
                                           'path':key[1],'nativeValues':set(),'seeds':set(),'acceptedProbeValues':set()})
                row['nativeValues'].add(json.dumps(value,ensure_ascii=True))
                row['seeds'].add(inv.parent.name)
    for record in variant_records:
        if record['kind'].startswith('parameter-'):
            key=(schemas[record['seed'], record['analysisId']], '/'.join(record['parameterPath']))
            if record.get('parameterRetained') and record.get('calculated'):
                fields[key]['acceptedProbeValues'].add(json.dumps(record['after']))
        elif record['kind']=='native-recipe-probe' and record.get('parametersRetained') and record.get('calculated'):
            for check in record['parameterChecks']:
                key=(record['schema'],check['path'])
                row=fields.setdefault(key,{'class':record['analysisClass'],'schema':record['schema'],
                                           'path':check['path'],'nativeValues':set(),'seeds':set(),'acceptedProbeValues':set()})
                row['acceptedProbeValues'].add(json.dumps(check['observed'],ensure_ascii=True))
    with (args.output/'parameter-coverage.csv').open('w',newline='',encoding='utf-8-sig') as stream:
        writer=csv.writer(stream)
        writer.writerow(['analysis_class','schema','parameter_path','native_reference_values','native_accepted_probe_values','seed_projects'])
        for row in fields.values():
            writer.writerow([row['class'],row['schema'],row['path'],' | '.join(sorted(row['nativeValues'])),
                             ' | '.join(sorted(row['acceptedProbeValues'])),' | '.join(sorted(row['seeds']))])
    return len(fields)


def report(args):
    from PIL import Image
    toolkit = ROOT / 'refactors-todo/Graphitix_Prism_Refactor_Handoff/toolkit/prism_diff.py'
    spec = importlib.util.spec_from_file_location('atlas_prism_diff', toolkit)
    differ = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(differ)
    cards, receipts, parameter_counts = [], [], collections.Counter()
    for inv in sorted((args.output / 'seeds').glob('*/inventory.json')):
        directory = inv.parent
        meta = json.loads(inv.read_text())
        for a in meta['analyses']:
            parameter_counts[a['sheet'].get('analysisClass', 'unknown')] += 1
        identities = image_identity(directory, 'prism', meta)
        for entry in identities:
            base = entry['image'].removeprefix('prism-')
            images = [directory / (p + '-' + base) for p in ['prism', 'reopened', 'pzfx']]
            comparisons = {}
            first = Image.open(images[0]).convert('RGBA')
            for label, path in zip(['reopened', 'pzfx'], images[1:]):
                second = Image.open(path).convert('RGBA')
                # RGB also detects differences when both alpha channels are opaque.
                equal = first.size == second.size and first.tobytes() == second.tobytes()
                comparisons[label] = {'exactPixels': equal, 'size': list(second.size)}
            receipts.append({'seed': directory.name, **entry, 'comparisons': comparisons})
            relative = images[0].relative_to(args.output).as_posix()
            cards.append(f'<article><h3>{html.escape(directory.name)}</h3><p>{html.escape(entry["title"])}</p><a href="{relative}"><img loading="lazy" src="{relative}"></a><p>{html.escape(str(comparisons))}</p></article>')
        try:
            dump(directory / 'control-delta.json', differ.analyze(directory / 'baseline.prism', directory / 'control-resaved.prism'))
        except (ValueError, KeyError) as error:
            dump(directory / 'control-delta.json', {'status': 'unparsed', 'reason': str(error)})
    variants_list = []
    for receipt in sorted((args.output / 'variants').glob('*/receipt.json')):
        record = json.loads(receipt.read_text())
        directory = receipt.parent
        if record.get('status')=='native-rejected':
            record['reopenChecks']=[]
            variants_list.append(record)
            cards.append('<article><h3>'+html.escape(record['id'])+'</h3><p>Native rejected this probe. See receipt and script log.</p></article>')
            continue
        try:
            delta = differ.analyze(pathlib.Path(record['source']), directory / 'project.prism')
            dump(directory / 'delta.json', delta)
            record['deltaSummary'] = {'members': len(delta['changedMembers']), 'graphsChanged': sum(g['changedRecords'] > 0 for g in delta['graphs'])}
        except (ValueError, KeyError) as error:
            record['deltaSummary'] = {'status': 'unparsed', 'reason': str(error)}
        checks = []
        for image in record['images']:
            first_path = directory / image['image']
            other = directory / image['image'].replace('native-', 'reopened-', 1)
            a, b = Image.open(first_path).convert('RGBA'), Image.open(other).convert('RGBA')
            checks.append({'image': image['image'], 'exactReopenPixels': a.size == b.size and a.tobytes() == b.tobytes()})
            relative = first_path.relative_to(args.output).as_posix()
            cards.append(f'<article><h3>{html.escape(record["id"])}</h3><p>{html.escape(image["title"])}</p><a href="{relative}"><img loading="lazy" src="{relative}"></a><p>{html.escape(record.get("evidence", "native-script authored"))}</p></article>')
        record['reopenChecks'] = checks
        variants_list.append(record)
    numerical = numerical_receipts(args)
    field_count = parameter_catalogue(args,variants_list)
    summary = {'seeds': len(list((args.output / 'seeds').glob('*/inventory.json'))),
               'nativeGraphAndLayoutReferences': len(receipts),
               'nativeAnalysisInstances': dict(parameter_counts), 'variants': len(variants_list),
               'prismFiles': len(list(args.output.rglob('*.prism'))),
               'pzfxFiles': len(list(args.output.rglob('*.pzfx'))),
               'pngFiles': len(list(args.output.rglob('*.png'))),
               'identityUnresolved': sum(r['nativeId'] is None for r in receipts),
               'baselineReopenPixelMismatches': sum(not r['comparisons']['reopened']['exactPixels'] for r in receipts),
               'baselinePzfxPixelMismatches': sum(not r['comparisons']['pzfx']['exactPixels'] for r in receipts),
               'variantReopenPixelMismatches': sum(not c['exactReopenPixels'] for r in variants_list for c in r['reopenChecks']),
               'parameterProbes': sum(r['kind'].startswith('parameter-') for r in variants_list),
               'parameterProbesRetained': sum(r.get('parameterRetained') is True for r in variants_list),
               'parameterProbesCalculated': sum(r['kind'].startswith('parameter-') and r.get('calculated') is True for r in variants_list),
               'parameterProbeResultsChanged': sum(r['kind'].startswith('parameter-') and r.get('resultsChanged') is True for r in variants_list),
               'graphFieldProbeMismatches': [r['id'] for r in variants_list if r.get('allRequestedFieldsMatched') is False],
               'sourceEditChecks': [{'id':r['id'],'sourceEditMatched':r['sourceEditMatched'],
                                     'resultsChanged':r['resultsChanged'],'calculated':r['calculated']}
                                    for r in variants_list if r['kind']=='native-script-source-edit'],
               'cataloguedStatisticalFields':field_count,
               'nativeProjectPairs':len(list((args.output/'seeds').glob('*/baseline.prism')))+sum(r.get('status')!='native-rejected' for r in variants_list),
               'nativeRejectedCases':[r['id'] for r in variants_list if r.get('status')=='native-rejected'],
               'nativeRecipeProbes':sum(r['kind']=='native-recipe-probe' for r in variants_list),
               'nativeRecipesParametersRetained':sum(r.get('parametersRetained') is True for r in variants_list),
               'nativeRecipesCalculated':sum(r['kind']=='native-recipe-probe' and r.get('calculated') is True for r in variants_list),
               'nativeRecipeStatuses':{r['id']:r.get('resultStatus') for r in variants_list if r['kind']=='native-recipe-probe'},
               'independentNumericalChecks':len(numerical),
               'independentNumericalMismatches':sum(not r['matched'] for r in numerical),
               'boundary': 'Native corpus generation and reopen evidence only; no general Graphitix compatibility certification. Parameter-edited candidates are hypotheses, not independently UI-authored fixtures.'}
    effects = analysis_effects(args.output, variants_list)
    dump(args.output / 'analysis-effects.json', effects)
    summary['analysisEffects'] = effects['summary']
    dump(args.output / 'summary.json', summary)
    dump(args.output / 'image-receipts.json', receipts)
    dump(args.output / 'variant-receipts.json', variants_list)
    page = '<!doctype html><meta charset="utf-8"><title>Prism compatibility atlas</title><style>body{font:15px system-ui;margin:24px;background:#f4f5f7;color:#182431}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(350px,1fr));gap:16px}article{background:white;padding:16px;border:1px solid #ddd;border-radius:8px;overflow-wrap:anywhere}img{width:100%;height:250px;object-fit:contain}pre{white-space:pre-wrap}</style><h1>Prism compatibility atlas</h1><p>Local native evidence. Original sources preserved. Statistical results are offline references only.</p><pre>' + html.escape(json.dumps(summary,indent=2)) + '</pre><main>' + ''.join(cards) + '</main>'
    (args.output / 'review.html').write_text(page, encoding='utf-8')
    print(json.dumps(summary), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=pathlib.Path, required=True)
    parser.add_argument('--phase', choices=['seeds', 'variants', 'data', 'recipes', 'encoding', 'identity', 'effects', 'report', 'all'], default='all')
    parser.add_argument('--filter', default='')
    parser.add_argument('--limit', type=int)
    parser.add_argument('--timeout', type=int, default=180)
    parser.add_argument('--plan-only', action='store_true')
    args = parser.parse_args()
    args.output = args.output.resolve()
    if args.phase == 'effects':
        receipts = sorted((args.output / 'variants').glob('*/receipt.json'))
        if not receipts:
            parser.error('Expected an existing Atlas with variant receipts')
        effects = analysis_effects(args.output, (json.loads(p.read_text()) for p in receipts))
        print(json.dumps(effects))
        return
    args.output.mkdir(parents=True, exist_ok=True)
    if args.phase in ['seeds', 'all']:
        bootstrap(args)
    if args.phase in ['variants', 'all']:
        variants(args)
    if args.phase in ['data','all']:
        data_cases(args)
    if args.phase in ['recipes','all']:
        recipe_cases(args)
    if args.phase in ['encoding','all']:
        encoding_cases(args)
    if args.phase in ['identity', 'all']:
        establish_identities(args)
    if args.phase in ['report', 'all']:
        report(args)


if __name__ == '__main__':
    main()
