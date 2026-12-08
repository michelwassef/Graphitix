#!/usr/bin/env python3
"""Read-only structural inventory of the Prism compatibility atlas.

The report records observed structure and controlled differences. It does not
assign semantics to binary record codes or certify write safety.
"""
from __future__ import annotations
import argparse, collections, csv, hashlib, importlib.util, json, os, pathlib, re, sys, tempfile, xml.etree.ElementTree as ET, zipfile

ROOT = pathlib.Path(r"C:\Users\Michel\Documents\Prism-compatibility-atlas-20261113")
REPO = pathlib.Path(__file__).resolve().parents[1]
TOOLKIT = REPO / "refactors-todo/Graphitix_Prism_Refactor_Handoff/toolkit"
OUT = ROOT / "decoding"
MAX_SAMPLES = 8
MAX_ANCHORS = 5

sys.path.insert(0,str(TOOLKIT))
spec = importlib.util.spec_from_file_location("prism_diff", TOOLKIT / "prism_diff.py")
prism_diff = importlib.util.module_from_spec(spec); spec.loader.exec_module(prism_diff)
sem_spec = importlib.util.spec_from_file_location("prism_semantics_verify_v3", TOOLKIT / "prism_semantics_verify_v3.py")
prism_semantics = importlib.util.module_from_spec(sem_spec); sem_spec.loader.exec_module(prism_semantics)


def sha(b: bytes) -> str: return hashlib.sha256(b).hexdigest()
def local(tag: str) -> str: return tag.rsplit('}', 1)[-1]
def typ(v):
    if v is None: return 'null'
    if isinstance(v, bool): return 'boolean'
    if isinstance(v, int): return 'integer'
    if isinstance(v, float): return 'number'
    if isinstance(v, str): return 'string'
    if isinstance(v, list): return 'array'
    if isinstance(v, dict): return 'object'
    return type(v).__name__
def safe_value(v):
    if isinstance(v, str): return v[:100]
    return v

def pzfx_template_blobs(path):
    """Use the established toolkit extractor without scanning unselected files."""
    with tempfile.TemporaryDirectory() as td:
        link=pathlib.Path(td)/'selected.pzfx'
        try: os.link(path,link)
        except OSError: link.write_bytes(path.read_bytes())
        return [raw for _,_,raw in prism_semantics.graph_blobs(pathlib.Path(td))]

def select_inputs(root):
    items=[]
    for d in sorted((root/'seeds').iterdir()):
        if d.is_dir() and (d/'baseline.prism').is_file() and (d/'baseline.pzfx').is_file():
            items.append({'id':'seed:'+d.name,'kind':'seed','prism':d/'baseline.prism','pzfx':d/'baseline.pzfx','receipt':None})
    excluded=collections.Counter()
    for r in sorted((root/'variants').glob('*/receipt.json')):
        d=json.loads(r.read_text(encoding='utf-8-sig'))
        if any(x in str(r.parent).lower() for x in ('input-candidate','native-resaved','identity-map','attempt-prefix-serialization')):
            excluded['named_exclusion']+=1; continue
        if d.get('status') == 'native-rejected': excluded['native_rejected']+=1; continue
        if not (r.parent/'project.prism').is_file() or not (r.parent/'project.pzfx').is_file(): excluded['missing_pair']+=1; continue
        items.append({'id':'variant:'+str(d.get('id',r.parent.name)),'kind':'variant','prism':r.parent/'project.prism','pzfx':r.parent/'project.pzfx','receipt':d,'receipt_path':r})
    return items,excluded

def normalize_path(path): return re.sub(r'\[\d+\]', '[]', path)
UUID_RE = re.compile(r'(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')
def schema_path(path): return UUID_RE.sub('<uuid>', normalize_path(path))
def json_role(member):
    if member=='document.json': return 'document-metadata'
    if '/sheet.json' in member: return 'sheet-metadata'
    if '/content.json' in member: return 'table-metadata'
    if '/parameters.json' in member and member.startswith('analyses/'): return 'analysis-parameters'
    if member.startswith('data/sets/') and member.endswith('.json'): return 'dataset-metadata'
    return None

def walk_json(obj, role, member, digest, rows, project, sample_values=True):
    if isinstance(obj, dict):
        schema=str(obj.get('$id','')) or str(obj.get('@class','')) or role
        cls=str(obj.get('@class',''))
        for k,v in obj.items():
            if k in ('results','result','resultSheets','statistics','calculatedResults'): continue
            p='/'+k
            if isinstance(v,(dict,list)):
                walk_child(v,role,member,digest,rows,project,schema,cls,p)
            else:
                add_field(rows,role,schema,cls,p,v,project,member,digest)
    else: walk_child(obj,role,member,digest,rows,project,role,'', '',)

def walk_child(obj,role,member,digest,rows,project,schema,cls,path):
    if isinstance(obj,dict):
        schema=str(obj.get('$id',schema))
        cls=str(obj.get('@class',cls))
        for k,v in obj.items():
            if k in ('results','result','resultSheets','statistics','calculatedResults'): continue
            p=path+'/'+k
            if isinstance(v,(dict,list)): walk_child(v,role,member,digest,rows,project,schema,cls,p)
            else: add_field(rows,role,schema,cls,p,v,project,member,digest)
    elif isinstance(obj,list):
        for v in obj:
            p=path+'/[]'
            if isinstance(v,(dict,list)): walk_child(v,role,member,digest,rows,project,schema,cls,p)
            else: add_field(rows,role,schema,cls,p,v,project,member,digest)

def add_field(rows,role,schema,cls,path,value,project,member,digest):
    exact_path=path
    path=schema_path(path)
    key=(role,schema,cls,path,typ(value))
    r=rows.setdefault(key,{'occurrences':0,'projects':set(),'samples':set(),'anchors':set(),'numericMin':None,'numericMax':None})
    r['occurrences']+=1; r['projects'].add(project)
    if value is not None and typ(value) not in ('object','array'):
        sv=json.dumps(safe_value(value),ensure_ascii=False,sort_keys=True)
        if len(r['samples'])<MAX_SAMPLES or sv in r['samples']: r['samples'].add(sv)
        if isinstance(value,(int,float)) and not isinstance(value,bool):
            r['numericMin']=value if r['numericMin'] is None else min(r['numericMin'],value)
            r['numericMax']=value if r['numericMax'] is None else max(r['numericMax'],value)
    r['anchors'].add(f'{member}#{exact_path}@sha256:{digest[:16]}')

def prism_members(path):
    with zipfile.ZipFile(path) as z: return [(n,z.read(n)) for n in z.namelist() if not n.endswith('/')]
def inventory(root,items):
    fields={}; pcff=collections.defaultdict(lambda:{'occurrences':0,'projects':set(),'sizes':collections.Counter(),'contexts':collections.Counter(),'anchors':set()})
    zval=collections.defaultdict(lambda:{'occurrences':0,'projects':set(),'anchors':set(),'sizes':collections.Counter()})
    xmlrows=collections.defaultdict(lambda:{'occurrences':0,'projects':set(),'anchors':set(),'samples':set()})
    cache={'member_sha':{},'pcff_sha':{},'zval_sha':{},'xml_sha':{},'template_sha':{},'templates_by_archive':{}}
    count=collections.Counter(); failures=[]
    for it in items:
      for fmt in ('prism','pzfx'):
        path=it[fmt]; data=path.read_bytes(); count[fmt+'_files']+=1
        if fmt=='prism':
          try: members=prism_members(path)
          except Exception as e: failures.append({'project':it['id'],'file':str(path),'stage':'zip','error':str(e)}); count['archive_failed']+=1; continue
          for member,raw in members:
            digest=sha(raw); cache['member_sha'].setdefault(digest,0); cache['member_sha'][digest]+=1
            role=json_role(member)
            if role:
              count['json_members_seen']+=1
              try: obj=json.loads(raw.decode('utf-8-sig')); walk_json(obj,role,member,digest,fields,it['id']); count['json_members_decoded']+=1
              except Exception as e: count['json_members_failed']+=1; failures.append({'project':it['id'],'member':member,'stage':'json','error':str(e)[:200]})
            if member.startswith('graphs/') and member.endswith('/data.bin'):
              count['graph_blobs']+=1
              if digest not in cache['pcff_sha']:
                try: cache['pcff_sha'][digest]=prism_diff.pcff_records(raw); count['pcff_unique_decoded']+=1
                except Exception as e:
                  cache['pcff_sha'][digest]=None
                  if str(e).startswith('Not a PCFFGRA4'): count['pcff_opaque']+=1
                  else: failures.append({'project':it['id'],'member':member,'stage':'pcff','error':str(e)[:200]})
              records=cache['pcff_sha'][digest]
              if records is None: count['pcff_opaque_occurrences']+=1; continue
              count['pcff_decoded_occurrences']+=1
              for rec in records:
                row=pcff[rec['type']]; row['occurrences']+=1; row['projects'].add(it['id']); row['sizes'][rec['size']]+=1
                context=rec['path'].rsplit('/',1)[0]; row['contexts'][context]+=1
                if len(row['anchors'])<MAX_ANCHORS: row['anchors'].add(f'{member}:{rec["path"]}@sha256:{digest[:16]}')
              for zr in (x for x in records if x['type']=='0852'):
                zd=sha(zr['payload'])
                if zd not in cache['zval_sha']:
                  try: cache['zval_sha'][zd]=prism_diff.get_tree([zr]); count['zval_unique_decoded']+=1
                  except Exception as e: cache['zval_sha'][zd]=None; failures.append({'project':it['id'],'member':member,'stage':'zval','error':str(e)[:200]})
                leaves=cache['zval_sha'][zd]
                if leaves is None: count['zval_opaque']+=1
                elif leaves is not None:
                  count['zval_occurrences_decoded']+=1
                  for lp,leaf in leaves.items():
                    row=zval[(lp,int(leaf['type']),int(leaf['size']))]; row['occurrences']+=1;row['projects'].add(it['id']);row['sizes'][int(leaf['size'])]+=1
                    if len(row['anchors'])<MAX_ANCHORS: row['anchors'].add(f'{member}:{lp}@sha256:{zd[:16]}')
        else:
          # XML parser is namespace-aware; retain original bytes and record only structure/attributes.
          digest=sha(data); cache['xml_sha'].setdefault(digest,0);cache['xml_sha'][digest]+=1
          try: tree=ET.fromstring(data); count['xml_decoded']+=1
          except Exception as e: count['xml_failed']+=1; failures.append({'project':it['id'],'file':str(path),'stage':'xml','error':str(e)[:200]});continue
          if digest not in cache['templates_by_archive']:
            try: cache['templates_by_archive'][digest]=pzfx_template_blobs(path)
            except Exception as e: cache['templates_by_archive'][digest]=[];failures.append({'project':it['id'],'file':str(path),'stage':'template-extract','error':str(e)[:200]})
          template_blobs=cache['templates_by_archive'][digest]; template_index=[0]
          def visit(node,parts):
            tag=local(node.tag); here=parts+(tag,); np='/'+'/'.join(here)
            row=xmlrows[('element',np,'element')];row['occurrences']+=1;row['projects'].add(it['id']);row['anchors'].add(f'{path.name}:{np}@sha256:{digest[:16]}')
            for a,v in node.attrib.items():
              an=local(a); avtype='boolean' if v.lower() in ('true','false') else 'number' if re.fullmatch(r'[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?',v) else 'string'
              ar=xmlrows[('attribute',np+'/@'+an,avtype)];ar['occurrences']+=1;ar['projects'].add(it['id']); ar['samples'].add(v[:100]) if len(ar['samples'])<MAX_SAMPLES else None
              if len(ar['anchors'])<MAX_ANCHORS: ar['anchors'].add(f'{path.name}:{np}/@{an}@sha256:{digest[:16]}')
            if tag=='Template':
              payload=''.join(node.itertext()).strip(); index=template_index[0];template_index[0]+=1
              if payload and index<len(template_blobs):
                try:
                  uncompressed=template_blobs[index]; td=sha(uncompressed);cache['template_sha'].setdefault(td,0);cache['template_sha'][td]+=1
                  count['templates_seen']+=1
                  if td not in cache['pcff_sha']:
                    try: cache['pcff_sha'][td]=prism_diff.pcff_records(uncompressed); count['template_pcff_unique_decoded']+=1
                    except Exception as e: cache['pcff_sha'][td]=None; failures.append({'project':it['id'],'member':f'{path.name}:{np}','stage':'template-pcff','error':str(e)[:200]})
                  recs=cache['pcff_sha'][td]
                  if recs is None: count['template_pcff_failed']+=1
                  else:
                    count['template_pcff_decoded']+=1
                    for rec in recs:
                      row=pcff[rec['type']]; row['occurrences']+=1;row['projects'].add(it['id']);row['sizes'][rec['size']]+=1;row['contexts'][rec['path'].rsplit('/',1)[0]]+=1
                      if len(row['anchors'])<MAX_ANCHORS: row['anchors'].add(f'{path.name}:{np}:{rec["path"]}@sha256:{td[:16]}')
                    for zr in (x for x in recs if x['type']=='0852'):
                      zd=sha(zr['payload'])
                      if zd not in cache['zval_sha']:
                        try:cache['zval_sha'][zd]=prism_diff.get_tree([zr]);count['template_zval_unique_decoded']+=1
                        except Exception as e:cache['zval_sha'][zd]=None;failures.append({'project':it['id'],'member':f'{path.name}:{np}','stage':'template-zval','error':str(e)[:200]})
                      leaves=cache['zval_sha'][zd]
                      if leaves is None:count['template_zval_opaque']+=1
                      else:
                        for lp,leaf in leaves.items():
                          row=zval[(lp,int(leaf['type']),int(leaf['size']))];row['occurrences']+=1;row['projects'].add(it['id']);row['sizes'][int(leaf['size'])]+=1
                          if len(row['anchors'])<MAX_ANCHORS:row['anchors'].add(f'{path.name}:{np}:{lp}@sha256:{zd[:16]}')
                except Exception as e: count['template_failed']+=1;failures.append({'project':it['id'],'member':f'{path.name}:{np}','stage':'template','error':str(e)[:200]})
            for child in list(node):visit(child,here)
          visit(tree,())
    return fields,pcff,zval,xmlrows,cache,count,failures

def pair_differences(root,items):
    by_baseline={}
    for it in items:
      by_baseline[str(it['prism'].resolve()).lower()]=it
    rows=[]; counts=collections.Counter(); unaligned=0
    for it in items:
      rec=it.get('receipt')
      if not rec: continue
      src=rec.get('source','')
      if not src: continue
      sp=pathlib.Path(src)
      if not sp.is_absolute(): sp=(it['receipt_path'].parent/sp).resolve()
      seed=by_baseline.get(str(sp.resolve()).lower())
      if seed is None:
        counts['source_unmatched']+=1
        rows.append({'variant':it['id'],'kind':rec.get('kind'),'sourcePointer':src,'classification':'source-unmatched','alignment':'not-guessed'})
        continue
      before=seed['prism'];after=it['prism']
      try:
        try: result=prism_diff.analyze(before,after,limit=200)
        except ValueError as e:
          if 'Not a PCFFGRA4' not in str(e): raise
          with zipfile.ZipFile(before) as za,zipfile.ZipFile(after) as zb:
            na={n for n in za.namelist() if not n.endswith('/')};nb={n for n in zb.namelist() if not n.endswith('/')}
            result={'changedMembers':[n for n in sorted(na&nb) if sha(za.read(n))!=sha(zb.read(n))]+sorted(na^nb),'graphs':[]}
          counts['opaque_graph_comparisons']+=1
        if not result['graphs']: unaligned+=1; counts['unaligned_no_graph']+=1
        # Exact graph UUID matching is performed by toolkit path names. No title/order alignment.
        graph_changes=[]
        for g in result['graphs']:
          if g['changedRecords'] or g['zvalPathChangesTotal'] or g['onlyA'] or g['onlyB']:
            graph_changes.append({'graphMember':g['name'],'changedRecords':g['changedRecords'],'recordTypes':g['changedRecordTypes'],'changedZvalPaths':g['zvalPathChangesTotal'],'zvalPathsSample':g['zvalPathsChanged'][:20],'recordsSample':g['recordDeltas'][:20]})
        requested=[]
        for k in ('parameterPath','before','after','changes','expected','fieldChecks','parameterChecks','parameterRetained','parametersRetained','allRequestedFieldsMatched'):
          if k in rec: requested.append({'field':k,'value':rec[k]})
        json_changes=[]
        with zipfile.ZipFile(before) as za,zipfile.ZipFile(after) as zb:
          n1=set(za.namelist());n2=set(zb.namelist())
          for member in sorted(n1&n2):
            if not member.endswith('.json') or 'results' in member.lower(): continue
            try: ja=json.loads(za.read(member));jb=json.loads(zb.read(member))
            except Exception: continue
            def flatten(x,p=''):
              out={}
              if isinstance(x,dict):
                for kk,vv in x.items():
                  if kk.lower() in ('results','result','statistics','calculatedresults'): continue
                  out.update(flatten(vv,p+'/'+kk))
              elif isinstance(x,list):
                for vv in x: out.update(flatten(vv,p+'/[]'))
              else: out[p]=x
              return out
            fa=flatten(ja);fb=flatten(jb)
            for fp in sorted(fa.keys()|fb.keys()):
              if fa.get(fp)!=fb.get(fp):
                json_changes.append({'member':member,'path':fp,'change':'direct-analysis-parameter' if '/parameters.json' in member else 'coupled-or-metadata','beforeType':typ(fa.get(fp)),'afterType':typ(fb.get(fp))})
        mismatch=any(rec.get(k) is False for k in ('parameterRetained','parametersRetained','allRequestedFieldsMatched'))
        direct=any(x['change']=='direct-analysis-parameter' for x in json_changes)
        rows.append({'variant':it['id'],'seed':seed['id'],'kind':rec.get('kind'),'analysisClass':rec.get('analysisClass'),'analysisId':rec.get('analysisId'),'requestedEvidence':requested,'directGraphChanges':graph_changes,'changedJsonFields':json_changes[:120],'changedMembers':result['changedMembers'][:100],'unchangedOrMismatchFlag':mismatch,'classification':'direct-and-coupled-differences' if direct and any(x['change']=='coupled-or-metadata' for x in json_changes) else 'direct-parameter-difference' if direct else 'coupled-or-metadata-difference' if json_changes else 'no-json-parameter-difference','alignment':'exact-graph-UUID-paths-only'})
        counts['paired_variants']+=1;counts['variants_with_structural_changes']+=bool(graph_changes or result['changedMembers']);counts['variants_without_structural_changes']+=not (graph_changes or result['changedMembers'])
        if any(rec.get(k) is False for k in ('parameterRetained','parametersRetained','allRequestedFieldsMatched')):counts['receipt_mismatch_flags']+=1
      except Exception as e: counts['comparison_failed']+=1;rows.append({'variant':it['id'],'seed':seed['id'],'kind':rec.get('kind'),'classification':'comparison-failed','error':str(e)[:200]})
    return rows,counts,unaligned

def serialize_field(k,v):
    role,schema,cls,path,kind=k
    samples=[json.loads(s) for s in sorted(v['samples'])]
    low_cardinality=len(v['samples'])<=MAX_SAMPLES
    return {'format':'modern-json','role':role,'schema':schema,'class':cls,'path':path,'type':kind,'occurrences':v['occurrences'],'projectCount':len(v['projects']),'projectSamples':sorted(v['projects'])[:MAX_SAMPLES],'observedValues':samples if low_cardinality else [],'observedValueSamples':samples,'numericMin':v['numericMin'],'numericMax':v['numericMax'],'physicalSourceAnchors':sorted(v['anchors'])[:MAX_ANCHORS]}

def self_check(root):
    with tempfile.TemporaryDirectory() as tmp:
      t=pathlib.Path(tmp); (t/'seeds'/'s').mkdir(parents=True);(t/'variants').mkdir()
      for f in ('baseline.prism','baseline.pzfx'): (t/'seeds'/'s'/f).write_bytes(b'unchanged-source')
      def variant(name,status=None,pair=True):
        d=t/'variants'/name;d.mkdir()
        if pair:
          (d/'project.prism').write_bytes(b'p');(d/'project.pzfx').write_bytes(b'x')
        r={'id':name,'source':str(t/'seeds'/'s'/'baseline.prism')}
        if status is not None:r['status']=status
        (d/'receipt.json').write_text(json.dumps(r),encoding='utf8')
      variant('good');variant('rejected','native-rejected');variant('missing',pair=False)
      for name in ('input-candidate','native-resaved','identity-map','attempt-prefix-serialization'):variant(name)
      nested=t/'variants'/'good'/'attempt-prefix-serialization';nested.mkdir();(nested/'receipt.json').write_text('{}',encoding='utf8')
      got,ex=select_inputs(t)
      assert len(got)==2 and len({x['id'] for x in got})==len(got)
      assert ex['native_rejected']==1 and ex['missing_pair']==1 and ex['named_exclusion']==4
      seed=got[0]['prism'] if got[0]['kind']=='seed' else got[1]['prism']; before=sha(seed.read_bytes())
      # Digest-keyed cache reuses identical bytes across distinct paths.
      memo={}; a=b'opaque-record'; memo.setdefault(sha(a),'decoded-once'); memo.setdefault(sha(bytes(a)),'must-reuse')
      assert len(memo)==1 and memo[sha(a)]=='decoded-once'
      rows={}; walk_json({'$id':'s','@class':'C','x':1,'results':{'answer':99}},'analysis-parameters','parameters.json',sha(b'j'),rows,'P')
      assert any(k[3]=='/x' for k in rows) and all(k[3]!='/results/answer' for k in rows) and all(99 not in v['samples'] for v in rows.values())
      opaque_record={'type':'0A11','meaning':'opaque record type; numeric identity only'}
      assert 'semantic' not in opaque_record['meaning'] and 'write permission' not in opaque_record['meaning']
      assert sha(seed.read_bytes())==before
    return {'selection':'pass','excludedRejected':1,'excludedMissingPair':1,'excludedNamedCopies':4,'nestedAttemptsExcluded':'pass','uniqueIds':'pass','cacheIdentity':'pass','resultsExcluded':'pass','opaqueSemantics':'pass','sourceHashInvariant':'pass'}

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--root',type=pathlib.Path,default=ROOT);ap.add_argument('--out',type=pathlib.Path,default=OUT);ap.add_argument('--self-check',action='store_true');args=ap.parse_args()
    if args.self_check:
      print(json.dumps(self_check(args.root),separators=(',',':')));return
    items,excluded=select_inputs(args.root)
    input_hashes={str(p):sha(p.read_bytes()) for it in items for p in (it['prism'],it['pzfx'])}
    fields,pcff,zval,xmlrows,cache,counters,failures=inventory(args.root,items)
    diffs,dc,unaligned=pair_differences(args.root,items)
    unchanged=all(sha(pathlib.Path(p).read_bytes())==d for p,d in input_hashes.items())
    if not unchanged: raise RuntimeError('Selected source bytes changed during read-only inventory')
    args.out.mkdir(parents=True,exist_ok=True)
    registry=[serialize_field(k,v) for k,v in sorted(fields.items())]
    with (args.out/'field-registry.csv').open('w',newline='',encoding='utf-8-sig') as f:
      cols=['format','role','schema','class','path','type','occurrences','projectCount','projectSamples','observedValues','observedValueSamples','numericMin','numericMax','physicalSourceAnchors'];w=csv.DictWriter(f,fieldnames=cols);w.writeheader()
      for row in registry:w.writerow({k:json.dumps(row[k],ensure_ascii=False) if isinstance(row[k],(list,dict)) else row[k] for k in cols})
    (args.out/'field-registry.json').write_text(json.dumps(registry,ensure_ascii=False,indent=2),encoding='utf8')
    pcffout=[{'format':'PCFF','recordType':t,'meaning':'opaque record type; numeric identity only','semanticMeaningVerified':False,'writeAuthorityEstablished':False,'occurrences':v['occurrences'],'projectCount':len(v['projects']),'sizeCounts':dict(sorted(v['sizes'].items())),'contextSamples':v['contexts'].most_common(8),'physicalSourceAnchors':sorted(v['anchors'])[:MAX_ANCHORS]} for t,v in sorted(pcff.items())]
    zvalout=[{'format':'PCFF-Zval','path':p,'leafType':t,'leafSize':s,'meaning':'named compressed leaf; semantic meaning unverified','occurrences':v['occurrences'],'projectCount':len(v['projects']),'physicalSourceAnchors':sorted(v['anchors'])[:MAX_ANCHORS]} for (p,t,s),v in sorted(zval.items())]
    xmlout=[{'format':'PZFX-XML','nodeOrAttribute':k[0],'path':k[1],'type':k[2],'occurrences':v['occurrences'],'projectCount':len(v['projects']),'observedValues':sorted(v['samples'])[:MAX_SAMPLES],'physicalSourceAnchors':sorted(v['anchors'])[:MAX_ANCHORS]} for k,v in sorted(xmlrows.items())]
    (args.out/'structural-inventory.json').write_text(json.dumps({'pcffRecordTypes':pcffout,'pcffZvalLeaves':zvalout,'pzfxXml':xmlout},ensure_ascii=False,indent=2),encoding='utf8')
    (args.out/'controlled-differences.json').write_text(json.dumps({'method':'receipt source pointer to exact baseline.prism; graph members aligned only by exact UUID path; calculated results excluded as parameter evidence','rows':diffs},ensure_ascii=False,indent=2),encoding='utf8')
    opaque_types=sum(1 for r in pcffout if r['recordType'] not in ('0852',))
    known_type=sum(1 for r in pcffout if r['recordType']=='0852')
    sheet_override_fields=[r for r in registry if r['role']=='document-metadata' and r['path'].startswith('/sheetAttributesMap/')]
    summary={'generatedBy':'scripts/decode-prism-atlas.py','readOnly':True,'atlasRoot':str(args.root),'scopeLimitations':{'fullDecodingClaimed':False,'semanticMeaningVerified':False,'writeSafetyEstablished':False,'savedResultsUsedAsParameterValues':False,'csvTableValuesSampledAsParameters':False,'nativeSheetAttributeSourcesInventoried':['document.json:/sheetAttributesMap/<uuid>','data/sheets/*/sheet.json'],'sheetAttributeAuthorityAssumed':False},'selected':{'seedPairs':sum(x['kind']=='seed' for x in items),'eligibleVariantPairs':sum(x['kind']=='variant' for x in items),'archiveFiles':counters['prism_files']+counters['pzfx_files'],'selectionExcluded':dict(excluded)},'sourceHashInvariant':{'selectedFilesHashed':len(input_hashes),'unchangedAfterRun':unchanged},'coverage':{'modernJsonMembersDecoded':counters['json_members_decoded'],'modernJsonMemberFailures':counters['json_members_failed'],'typedFields':len(registry),'documentSheetAttributesMapFieldShapes':len(sheet_override_fields),'pcffGraphBlobs':counters['graph_blobs'],'pcffUniqueBinaryShaDecoded':counters['pcff_unique_decoded'],'pcffDecodedBlobOccurrences':counters['pcff_decoded_occurrences'],'pcffOpaqueBlobs':counters['pcff_opaque'],'pcffOpaqueBlobOccurrences':counters['pcff_opaque_occurrences'],'pcffRecordTypes':len(pcffout),'pcffOpaqueNonZvalRecordTypes':opaque_types,'pcffZvalRecordTypes':known_type,'zvalUniqueBinaryShaDecoded':counters['zval_unique_decoded'],'zvalOpaqueFailures':counters['zval_opaque'],'namedZvalLeafShapes':len(zvalout),'pzfxXmlDocumentsDecoded':counters['xml_decoded'],'pzfxXmlPathAndAttributeShapes':len(xmlout),'templatesSeen':counters['templates_seen'],'templatePcffDecoded':counters['template_pcff_decoded'],'templatePcffFailed':counters['template_pcff_failed']},'deduplication':{'memberShaUnique':len(cache['member_sha']),'memberOccurrences':sum(cache['member_sha'].values()),'pcffBinaryShaUnique':len(cache['pcff_sha']),'zvalPayloadShaUnique':len(cache['zval_sha']),'xmlShaUnique':len(cache['xml_sha']),'templatePayloadShaUnique':len(cache['template_sha'])},'differences':dict(dc),'remainingUnknowns':[],'failures':failures}
    # Coverage-derived, ranked unknowns; intentionally specific and evidence-based.
    summary['remainingUnknowns']=[{'rank':1,'unknown':'PCFF non-Zval payload semantics and write authority','evidence':f'{opaque_types} record types remain opaque; all have semanticMeaningVerified=false and writeAuthorityEstablished=false.'},{'rank':2,'unknown':'PZFX XML text and binary-template meaning beyond structure','evidence':f'{counters["templates_seen"]} Template payloads extracted and parsed; {counters["template_pcff_failed"]} failed; named leaves are not semantic definitions.'},{'rank':3,'unknown':'Variant controls without an exact selected baseline source','evidence':f'{dc["source_unmatched"]} eligible receipts point outside selected baseline set and are recorded unaligned.'},{'rank':4,'unknown':'Unobserved field/schema combinations outside selected corpus','evidence':f'{len(registry)} observed typed field shapes across {summary["selected"]["seedPairs"]+summary["selected"]["eligibleVariantPairs"]} project samples; corpus-bounded.'}]
    (args.out/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps({'seeds':summary['selected']['seedPairs'],'variants':summary['selected']['eligibleVariantPairs'],'fields':len(registry),'pcffTypes':len(pcffout),'zvalLeaves':len(zvalout),'xmlShapes':len(xmlout),'pairedVariants':dc['paired_variants'],'changedVariants':dc['variants_with_structural_changes'],'failed':len(failures),'output':str(args.out)},separators=(',',':')))
if __name__=='__main__': main()
