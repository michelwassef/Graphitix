"""Verify and index an existing Prism compatibility atlas without running Prism."""
import hashlib
import html
import json
import pathlib
import zipfile
import xml.etree.ElementTree as ET

from PIL import Image


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def safe_rel(path, root):
    return path.relative_to(root).as_posix()


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def inspect_prism(path):
    with zipfile.ZipFile(path) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError('bad ZIP member: ' + bad)
        document = json.loads(archive.read('document.json'))
        groups = document.get('sheets', {})
        counts = {name: len(groups.get(name, [])) for name in ('graphs', 'layouts', 'analyses', 'data')}
        for group, count in counts.items():
            for uid in groups.get(group, []):
                prefix = 'data/sheets/' if group == 'data' else group + '/'
                member = prefix + uid + '/sheet.json'
                if member not in archive.namelist():
                    raise ValueError('missing ' + member)
                json.loads(archive.read(member))
                if group == 'analyses':
                    json.loads(archive.read(prefix + uid + '/parameters.json'))
        return counts


def prism_inventory(path):
    with zipfile.ZipFile(path) as archive:
        document = json.loads(archive.read('document.json'))
        result = {}
        for group in ('graphs','layouts','analyses','data'):
            prefix = 'data/sheets/' if group == 'data' else group + '/'
            result[group] = []
            for uid in document.get('sheets', {}).get(group, []):
                member = prefix + uid + '/sheet.json'
                if member in archive.namelist():
                    result[group].append({'id': uid, 'title': json.loads(archive.read(member)).get('title','')})
        return result


def inspect_pzfx(path):
    ET.parse(path)
    return True


def inspect_png(path):
    with Image.open(path) as image:
        image.verify()
    with Image.open(path) as image:
        return list(image.size)


def field_mismatches(record):
    found = []
    if record.get('allRequestedFieldsMatched') is False:
        found.append('requested fields did not all match')
    for name, check in record.get('fieldChecks', {}).items():
        if isinstance(check, dict) and check.get('matched') is False:
            found.append(name)
    for key in ('parameterRetained', 'parametersRetained'):
        if record.get(key) is False:
            found.append(key + ' is false')
    for check in record.get('parameterChecks', []):
        if isinstance(check, dict) and check.get('matched') is False:
            found.append(check.get('path', 'parameter check') + ' did not match')
    return sorted(set(found))


def resolve_identity(directory, capture, prefix, ordinal, group, inventory, identity_map):
    ident = directory / f'{capture}-{prefix}{ordinal:02}.identity.txt'
    observed = ident.read_text(encoding='utf-8', errors='replace').strip() if ident.exists() else ''
    mapped = identity_map.get(group, {}).get(str(ordinal))
    known_ids = {item.get('id') for item in inventory.get(group, [])}
    if mapped in known_ids:
        item = next(item for item in inventory[group] if item.get('id') == mapped)
        return {'title': item.get('title', ''), 'observedTitle': observed, 'nativeId': mapped,
                'identity': 'native-tag-save-uid'}
    matches = [item for item in inventory.get(group, []) if item.get('title') == observed]
    if len(matches) == 1:
        return {'title': observed, 'observedTitle': observed, 'nativeId': matches[0].get('id'),
                'identity': 'unique-native-title'}
    return {'title': observed, 'observedTitle': observed, 'nativeId': None,
            'identity': 'unresolved' if observed else 'identity-file-missing'}


def capture_coverage(directory, groups, captures):
    expected = []
    for group, prefix in (('graphs', 'g'), ('layouts', 'l')):
        for ordinal in range(1, groups.get(group, 0) + 1):
            expected.append((group, prefix, ordinal))
    coverage = {}
    for capture in captures:
        missing_png, missing_identity = [], []
        for _, prefix, ordinal in expected:
            base = f'{capture}-{prefix}{ordinal:02}.png'
            ident = f'{capture}-{prefix}{ordinal:02}.identity.txt'
            if not (directory / base).is_file():
                missing_png.append(base)
            if not (directory / ident).is_file():
                missing_identity.append(ident)
        actual = sorted(p.name for p in directory.glob(capture + '-*.png'))
        expected_names = {f'{capture}-{prefix}{ordinal:02}.png' for _, prefix, ordinal in expected}
        coverage[capture] = {'expectedImages': len(expected), 'actualImages': len(actual),
                             'missingPngFiles': missing_png, 'missingIdentityFiles': missing_identity,
                             'unexpectedPngFiles': sorted(set(actual) - expected_names)}
    return coverage


def finalize(root):
    root = root.resolve()
    issues, seeds, variants = [], [], []
    image_total, seed_image_unresolved = 0, 0
    unresolved_seed_images, referenced_pngs = [], set()
    seed_reopen_differences, seed_pzfx_differences = [], []
    variant_reopen_differences = []

    for inv_path in sorted((root / 'seeds').glob('*/inventory.json')):
        directory = inv_path.parent
        inventory = read_json(inv_path)
        provenance_path = directory / 'provenance.json'
        provenance = read_json(provenance_path) if provenance_path.exists() else {}
        case = {'id': directory.name, 'source': provenance.get('source'), 'origin': provenance.get('origin'),
                'counts': {}, 'pair': {}, 'images': [], 'sourceHashMatches': None}
        for filename, check in [('baseline.prism', inspect_prism), ('baseline.pzfx', inspect_pzfx)]:
            path = directory / filename
            try:
                check(path)
                case['pair'][filename] = 'valid'
            except Exception as error:
                case['pair'][filename] = 'invalid: ' + str(error)
                issues.append({'case': case['id'], 'file': filename, 'error': str(error)})
        try:
            case['counts'] = inspect_prism(directory / 'baseline.prism')
            expected = {group: len(inventory.get(group, [])) for group in case['counts']}
            if case['counts'] != expected:
                issues.append({'case': case['id'], 'error': 'inventory counts disagree with project'})
        except Exception:
            pass
        source = pathlib.Path(provenance['source']) if provenance.get('source') else None
        if source and source.exists() and provenance.get('sourceSha256'):
            case['sourceHashMatches'] = sha(source) == provenance['sourceSha256']
            if not case['sourceHashMatches']:
                issues.append({'case': case['id'], 'error': 'original source hash changed'})
        elif provenance.get('sourceSha256'):
            case['sourceHashMatches'] = 'source unavailable for live hash check'
        mapping = read_json(directory / 'identity-map.json') if (directory / 'identity-map.json').exists() else {}
        if mapping.get('sourceSha256') != sha(directory / 'baseline.prism'):
            mapping = {}
        case['captureCoverage'] = capture_coverage(directory, case['counts'], ('prism','reopened','pzfx'))
        for stage, coverage in case['captureCoverage'].items():
            if coverage['missingPngFiles'] or coverage['missingIdentityFiles'] or coverage['unexpectedPngFiles']:
                issues.append({'case': case['id'], 'capture': stage, 'coverage': coverage})
        for group, prefix in [('graphs', 'g'), ('layouts', 'l')]:
            for index in range(1, case['counts'].get(group, 0) + 1):
                base = f'{prefix}{index:02}'
                resolved = resolve_identity(directory, 'prism', prefix, index, group, inventory, mapping)
                image_row = {'group': group, **resolved, 'captures': {}}
                for capture in ('prism', 'reopened', 'pzfx'):
                    png = directory / f'{capture}-{base}.png'
                    ident = directory / f'{capture}-{base}.identity.txt'
                    try:
                        size = inspect_png(png)
                        image_row['captures'][capture] = {'file': safe_rel(png, root), 'size': size}
                        referenced_pngs.add(png.resolve())
                        image_total += 1
                    except Exception as error:
                        image_row['captures'][capture] = {'file': safe_rel(png, root), 'error': str(error)}
                        issues.append({'case': case['id'], 'file': png.name, 'error': str(error)})
                    capture_identity = resolve_identity(directory, capture, prefix, index, group, inventory, mapping)
                    image_row['captures'][capture]['identity'] = capture_identity['identity']
                    image_row['captures'][capture]['observedTitle'] = capture_identity['observedTitle']
                    if capture_identity['identity'] in ('unresolved','identity-file-missing'):
                        if capture == 'prism':
                            seed_image_unresolved += 1
                            unresolved_seed_images.append({'case': case['id'], 'image': safe_rel(png, root),
                                                           'observedTitle': capture_identity['observedTitle'],
                                                           'identity': capture_identity['identity']})
                if all(c in image_row['captures'] and 'size' in image_row['captures'][c] for c in ('prism','reopened','pzfx')):
                    pixels = {}
                    for capture in ('reopened','pzfx'):
                        left = Image.open(directory / f'prism-{base}.png').convert('RGBA')
                        right = Image.open(directory / f'{capture}-{base}.png').convert('RGBA')
                        pixels[capture] = left.size == right.size and left.tobytes() == right.tobytes()
                    image_row['pixelMatch'] = pixels
                    if not pixels['reopened']:
                        seed_reopen_differences.append(case['id'] + ':' + base)
                    if not pixels['pzfx']:
                        seed_pzfx_differences.append(case['id'] + ':' + base)
                case['images'].append(image_row)
        seeds.append(case)

    for receipt_path in sorted((root / 'variants').glob('*/receipt.json')):
        record = read_json(receipt_path)
        directory = receipt_path.parent
        rejected = record.get('status') == 'native-rejected'
        mismatches = field_mismatches(record)
        hypothesis = record.get('kind') in ('parameter-hypothesis-native-recalculation','native-recipe-probe')
        category = ('native-rejected' if rejected else 'saved-request-mismatch' if mismatches else
                    'accepted-parameter-hypothesis' if hypothesis else
                    'accepted-reference')
        case = {'id': record.get('id', directory.name), 'kind': record.get('kind'), 'category': category,
                'source': record.get('source'), 'mismatches': mismatches, 'images': [], 'pair': {}}
        if not rejected:
            project_path = directory / 'project.prism'
            variant_inventory = {}
            for filename, check in [('project.prism', inspect_prism), ('project.pzfx', inspect_pzfx)]:
                path = directory / filename
                try:
                    result = check(path)
                    if filename == 'project.prism':
                        variant_inventory = prism_inventory(path)
                        case['counts'] = result
                    case['pair'][filename] = 'valid'
                except Exception as error:
                    case['pair'][filename] = 'invalid: ' + str(error)
                    issues.append({'case': case['id'], 'file': filename, 'error': str(error)})
            if len(case['pair']) != 2 or any(value != 'valid' for value in case['pair'].values()):
                case['category'] = 'incomplete-or-invalid'
            mapping_path = directory / 'identity-map.json'
            mapping = read_json(mapping_path) if mapping_path.exists() else {}
            if mapping.get('sourceSha256') != sha(directory / 'project.prism'):
                mapping = {}
            case['captureCoverage'] = capture_coverage(directory, case.get('counts', {}), ('native','reopened'))
            for stage, coverage in case['captureCoverage'].items():
                if coverage['missingPngFiles'] or coverage['missingIdentityFiles'] or coverage['unexpectedPngFiles']:
                    issues.append({'case': case['id'], 'capture': stage, 'coverage': coverage})
            for group, prefix in [('graphs','g'),('layouts','l')]:
                for ordinal in range(1, case.get('counts', {}).get(group, 0) + 1):
                    resolved = resolve_identity(directory, 'native', prefix, ordinal, group, variant_inventory, mapping)
                    filename = f'native-{prefix}{ordinal:02}.png'
                    row = {'image': filename, 'group': group, **resolved, 'captures': {}}
                    original = directory / filename
                    reopened = directory / filename.replace('native-', 'reopened-', 1)
                    for label, path in [('native', original), ('reopened', reopened)]:
                        ident = path.with_suffix('.identity.txt')
                        try:
                            size = inspect_png(path)
                            row['captures'][label] = {'file': safe_rel(path, root), 'size': size}
                            referenced_pngs.add(path.resolve())
                            image_total += 1
                        except Exception as error:
                            row['captures'][label] = {'file': safe_rel(path, root), 'error': str(error)}
                            issues.append({'case': case['id'], 'file': path.name, 'error': str(error)})
                        if ident.exists():
                            row['captures'][label]['identity'] = resolve_identity(directory, label, prefix, ordinal, group, variant_inventory, mapping)['identity']
                        else:
                            row['captures'][label]['identity'] = 'identity-file-missing'
                    if all('size' in row['captures'].get(label, {}) for label in ('native','reopened')):
                        a, b = Image.open(original).convert('RGBA'), Image.open(reopened).convert('RGBA')
                        row['exactReopenPixels'] = a.size == b.size and a.tobytes() == b.tobytes()
                        if not row['exactReopenPixels']:
                            variant_reopen_differences.append(case['id'] + ':' + filename)
                    if resolved['identity'] in ('unresolved','identity-file-missing'):
                        case.setdefault('unresolvedImageIdentities', []).append({'image': filename, 'observedTitle': resolved['observedTitle']})
                    case['images'].append(row)
        variants.append(case)

    categories = ('accepted-reference','accepted-parameter-hypothesis','saved-request-mismatch','native-rejected','incomplete-or-invalid')
    counts = {key: sum(x['category'] == key for x in variants) for key in categories}
    unreferenced_pngs = sorted(safe_rel(path, root) for path in root.rglob('*.png') if path.resolve() not in referenced_pngs)
    for relative in unreferenced_pngs:
        path = root / pathlib.PurePosixPath(relative)
        try:
            inspect_png(path)
            image_total += 1
        except Exception as error:
            issues.append({'file': relative, 'error': str(error)})
    verification = {
        'scope': 'Existing corpus integrity, provenance, PNG readability and available native Save-As/reopen comparisons. No new Prism runs or Graphitix compatibility certification.',
        'seedCases': len(seeds), 'seedProjectPairs': sum(all(x['pair'].get(f) == 'valid' for f in ('baseline.prism','baseline.pzfx')) for x in seeds),
        'variantReceipts': len(variants), 'variantCases': counts,
        'successfulVariantProjectPairs': sum(x['category'] in ('accepted-reference','accepted-parameter-hypothesis','saved-request-mismatch') and all(x['pair'].get(f) == 'valid' for f in ('project.prism','project.pzfx')) for x in variants),
        'nativeRecipeProbes': sum(x.get('kind') == 'native-recipe-probe' for x in variants),
        'nativeRecipeProbeOutcomes': [{'id': x['id'], 'category': x['category'], 'mismatches': x.get('mismatches', [])}
                                      for x in variants if x.get('kind') == 'native-recipe-probe'],
        'pngFiles': len(list(root.rglob('*.png'))), 'pngFilesVerified': image_total,
        'indexedPngFiles': len(referenced_pngs),
        'seedSourceHashesMatched': sum(x['sourceHashMatches'] is True for x in seeds),
        'seedSourcesUnavailable': sum(x['sourceHashMatches'] == 'source unavailable for live hash check' for x in seeds),
        'unresolvedSeedImageIdentities': seed_image_unresolved,
        'unresolvedSeedImageReferences': unresolved_seed_images,
        'unreferencedPngFiles': unreferenced_pngs,
        'seedReopenPixelDifferences': seed_reopen_differences,
        'seedPzfxPixelDifferences': seed_pzfx_differences,
        'variantReopenPixelDifferences': variant_reopen_differences,
        'captureCoverageOmissions': [
            {'case': item['id'], 'stage': stage, 'missingPngFiles': coverage['missingPngFiles'],
             'missingIdentityFiles': coverage['missingIdentityFiles'], 'unexpectedPngFiles': coverage['unexpectedPngFiles']}
            for item in seeds + variants for stage, coverage in item.get('captureCoverage', {}).items()
            if coverage['missingPngFiles'] or coverage['missingIdentityFiles'] or coverage['unexpectedPngFiles']],
        'variantSourceViewIdentityUncertainties': [
            {'case': item['id'], **uncertain} for item in variants for uncertain in item.get('unresolvedImageIdentities', [])],
        'integrityIssues': issues,
    }
    (root / 'atlas-verification.json').write_text(json.dumps(verification, indent=2) + '\n', encoding='utf-8')

    def case_links(case, seed=False):
        directory = root / ('seeds' if seed else 'variants') / case['id']
        candidates = ([('Prism project', directory / 'baseline.prism'), ('PZFX export', directory / 'baseline.pzfx'),
                       ('Inventory', directory / 'inventory.json'), ('Provenance', directory / 'provenance.json'),
                       ('Semantic graph metadata', directory / 'semantics.json'), ('Save/reopen delta', directory / 'control-delta.json')]
                      if seed else
                      [('Prism project', directory / 'project.prism'), ('PZFX export', directory / 'project.pzfx'),
                       ('Receipt', directory / 'receipt.json'), ('Analysis parameters and results', directory / 'analysis.json'),
                       ('Inventory', directory / 'inventory.json'), ('Native delta', directory / 'delta.json')])
        links = []
        for label, path in candidates:
            if path.is_file():
                href = html.escape(safe_rel(path, root), quote=True)
                links.append(f'<a href="{href}">{html.escape(label)}</a>')
        source = case.get('source')
        if source:
            try:
                path = pathlib.Path(source).resolve()
                href = html.escape(path.relative_to(root).as_posix(), quote=True)
                links.append(f'<a href="{href}">Source project</a>')
            except ValueError:
                pass
        return '<nav>' + ' · '.join(links) + '</nav>'

    def card(case, seed=False):
        title = html.escape(case['id'])
        searchable = html.escape((case['id'] + ' ' + str(case.get('kind','')) + ' ' + str(case.get('source',''))).lower(), quote=True)
        body = [f'<article class="case" data-search="{searchable}"><h3>{title}</h3>', f'<p><b>{html.escape(case.get("category", "seed"))}</b> · {html.escape(case.get("kind", "source project"))}</p>', case_links(case, seed)]
        if case.get('mismatches'):
            body.append('<p>Requested fields not matched: ' + html.escape(', '.join(case['mismatches'])) + '</p>')
        elif case.get('category') == 'native-rejected':
            body.append('<p>Rejected by native Prism automation; preserved as negative evidence.</p>')
        elif seed:
            body.append('<p>' + html.escape(str(case.get('origin'))) + ' · ' + html.escape(str(case.get('source'))) + '</p>')
        for image in case.get('images', []):
            label = html.escape(str(image.get('observedTitle', image.get('title', image.get('image', 'image')))))
            native_capture = image.get('captures', {}).get('prism') or image.get('captures', {}).get('native')
            if native_capture and native_capture.get('file'):
                link = html.escape(native_capture['file'], quote=True)
                identity = image.get('identity', native_capture.get('identity', 'unresolved'))
                identity_line = (f'<strong class="uncertain">Identity unresolved; observed native title: {label}; no source graph assigned.</strong>'
                                 if identity in ('unresolved','identity-file-missing') or image.get('nativeId') is None else
                                 f'Identity: {html.escape(str(identity))}; native ID {html.escape(str(image.get("nativeId")))}')
                body.append(f'<details><summary>{label or "(untitled native view)"}</summary><p>{identity_line}</p><a href="{link}"><img loading="lazy" src="{link}"></a><p>{html.escape(str(image.get("pixelMatch", image.get("exactReopenPixels", ""))))}</p></details>')
                captures = ' · '.join(f'<a href="{html.escape(capture["file"], quote=True)}">{html.escape(name)}</a>'
                                      for name, capture in image.get('captures', {}).items() if capture.get('file'))
                body.append('<nav>' + captures + '</nav>')
        body.append('</article>')
        return ''.join(body)

    summary = html.escape(json.dumps({k:v for k,v in verification.items() if k not in ('unresolvedSeedImageReferences','variantSourceViewIdentityUncertainties','nativeRecipeProbeOutcomes','seedReopenPixelDifferences','seedPzfxPixelDifferences','variantReopenPixelDifferences','integrityIssues','captureCoverageOmissions')}, indent=2))
    sections = [('<h2>Reference seed projects</h2><main>' + ''.join(card(c, True) for c in seeds) + '</main>'),
                ('<h2>Accepted references</h2><main>' + ''.join(card(c) for c in variants if c['category'] == 'accepted-reference') + '</main>'),
                ('<h2>Accepted parameter and recipe hypotheses</h2><p>These probes were produced programmatically; they are not independently UI-authored references.</p><main>' + ''.join(card(c) for c in variants if c['category'] == 'accepted-parameter-hypothesis') + '</main>'),
                ('<h2>Saved probes with requested-field mismatches</h2><main>' + ''.join(card(c) for c in variants if c['category'] == 'saved-request-mismatch') + '</main>'),
                ('<h2>Native-rejected probes</h2><main>' + ''.join(card(c) for c in variants if c['category'] == 'native-rejected') + '</main>'),
                ('<h2>Incomplete or invalid cases</h2><main>' + ''.join(card(c) for c in variants if c['category'] == 'incomplete-or-invalid') + '</main>')]
    page = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Prism compatibility atlas</title><style>body{font:15px system-ui;margin:24px;background:#f4f5f7;color:#182431}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:12px}.case{background:white;padding:14px;border:1px solid #d6dce2;border-radius:8px;overflow-wrap:anywhere}details{margin:8px 0}summary{cursor:pointer}img{display:block;width:100%;max-height:360px;object-fit:contain;background:#fff}nav{font-size:13px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#fff;padding:16px;border-radius:8px}.uncertain{color:#9b1c1c}h2{margin-top:32px}</style></head><body><h1>Prism compatibility atlas</h1><p>Local native evidence, with negative and mismatched probes shown separately. Statistical results are offline references. This atlas does not certify general Graphitix compatibility.</p><p>Search cases: <input id="filter" type="search" placeholder="Filter by case, type or source"></p><h2>Verification</h2><p><a href="atlas-verification.json">Full verification report</a> · <a href="summary.json">Summary JSON</a> · <a href="independent-numerical-checks.json">Independent numerical checks</a> · <a href="native-enum-inventory.json">Native enum inventory</a> · <a href="parameter-coverage.csv">Parameter coverage</a></p><details><summary>Compact verification counts</summary><pre>' + summary + '</pre></details>' + ''.join(sections) + '<script>const filter=document.getElementById("filter");filter.addEventListener("input",()=>{const q=filter.value.toLowerCase();document.querySelectorAll("article.case").forEach(c=>c.hidden=!c.dataset.search.includes(q)&&!c.textContent.toLowerCase().includes(q));});</script></body></html>'
    (root / 'review.html').write_text(page, encoding='utf-8')
    # Compact corpus summary; prior exploratory summaries are retained separately.
    (root / 'summary.json').write_text(json.dumps(verification, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: verification[k] for k in ('seedCases','seedProjectPairs','variantCases','successfulVariantProjectPairs','pngFiles','pngFilesVerified','unresolvedSeedImageIdentities','integrityIssues')}))


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--atlas', type=pathlib.Path, required=True)
    finalize(parser.parse_args().atlas)
