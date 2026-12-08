#!/usr/bin/env python3
"""Independently compare two Prism+ archives and graph PCFF records.

Uses GraphSheet UUIDs (not titles) and nested record paths. Supported inputs:
.prism ZIP projects. Read-only. Returns evidence, not guessed field meanings.
"""
import argparse,collections,hashlib,json,pathlib,struct,zipfile,zlib

def pcff_records(raw):
    if not raw.startswith(b'PCFFGRA4'):raise ValueError('Not a PCFFGRA4 graph binary')
    p=8; stack=[]; sibling_counts=collections.Counter();result=[]
    while p<len(raw):
        if p+2>len(raw):raise ValueError('Truncated record type')
        t=struct.unpack_from('<H',raw,p)[0]; kind=t&0xC000
        if kind==0x4000:
            if len(stack)==2 and stack[0][0]==(t&0x3FFF) and stack[1][0]==3:stack.pop()
            if not stack or stack[-1][0]!=(t&0x3FFF):raise ValueError(f'Unbalanced close {t:04X}')
            stack.pop();p+=2;continue
        if p+6>len(raw):raise ValueError('Truncated record length')
        size=struct.unpack_from('<I',raw,p+2)[0];start=p+6;end=start+size
        if end>len(raw):raise ValueError('Record runs past EOF')
        parent=stack[-1][1] if stack else ''
        key=(parent,t);sibling_counts[key]+=1
        path=f'{parent}/{t:04X}[{sibling_counts[key]-1}]'
        result.append({'path':path,'type':f'{t:04X}','offset':p,'size':size,'payload':raw[start:end]})
        p=end
        if kind==0x8000:stack.append((t&0x3FFF,path))
    if stack:raise ValueError('Unclosed structure')
    return result

def tree_leaves(data):
    if data is None:return {}
    p=0
    def need(n):
        nonlocal p
        if n<0 or p+n>len(data):raise ValueError('Truncated Zval tree')
        b=data[p:p+n];p+=n;return b
    def mark(b):
        if need(len(b))!=b:raise ValueError('Unexpected marker '+str(b))
    def u32():return struct.unpack('<I',need(4))[0]
    def read(path):
        nonlocal p
        mark(b'Mval');kind=u32();length=u32();end=p+length
        if end>len(data):raise ValueError('Leaf length too large')
        if kind==5:
            child={}
            while p<end and data[p:p+4]!=b'Dfin':
                mark(b'Dkey');size=u32();k=need(size).decode('utf8');mark(b'Dval')
                if k in child:raise ValueError('Duplicate property key')
                child[k]=read(path+'/'+k)
            mark(b'Dfin');value=child
        elif kind==6:
            mark(b'Asiz');length_items=u32();value=[]
            for i in range(length_items):mark(b'Aval');value.append(read(path+f'/{i}'))
            mark(b'Afin')
        else:
            b=need(length);value={'type':kind,'size':length,'value':b.hex(),'rgba':('#'+b.hex()) if kind==1 and length==4 else None}
        if p!=end:raise ValueError('Zval mismatched value length')
        mark(b'Mend');return value
    obj=read('')
    if p!=len(data):raise ValueError('Zval extra bytes')
    out={}
    def visit(v,path):
        if isinstance(v,dict) and 'type' in v:out[path]=v
        elif isinstance(v,dict):
            for k,c in v.items():visit(c,path+'/'+k)
        elif isinstance(v,list):
            for i,c in enumerate(v):visit(c,path+'/'+str(i))
    visit(obj,'')
    return out

def get_tree(records):
    arr=[r for r in records if r['type']=='0852']
    if not arr:return None
    if len(arr)!=1:raise ValueError('Multiple Zval frames')
    b=arr[0]['payload']
    if b[:4]!=b'Zval' or b[-4:]!=b'Zend':raise ValueError('Malformed Zval frame')
    n,m=struct.unpack_from('<II',b,4)
    if len(b)!=n+16:raise ValueError('Malformed compressed Zval length')
    data=zlib.decompress(b[12:12+n])
    if len(data)!=m:raise ValueError('Expanded Zval size mismatch')
    return tree_leaves(data)

def differing_bytes(a,b,limit=100):
    n=min(len(a),len(b));items=[i for i in range(n) if a[i]!=b[i]]
    return {'count':len(items)+abs(len(a)-len(b)), 'offsets':items[:limit], 'lengthA':len(a),'lengthB':len(b)}

def analyze(a,b,chosen='',limit=60):
    with zipfile.ZipFile(a) as aa,zipfile.ZipFile(b) as bb:
        ns1={x for x in aa.namelist() if not x.endswith('/')};ns2={x for x in bb.namelist() if not x.endswith('/')}
        shared=ns1&ns2
        changed=[x for x in shared if hashlib.sha256(aa.read(x)).digest()!=hashlib.sha256(bb.read(x)).digest()]
        ids=sorted(n for n in shared if n.startswith('graphs/') and n.endswith('/data.bin') and (not chosen or f'graphs/{chosen}/' in n))
        graphs=[]
        for n in ids:
            one=pcff_records(aa.read(n));two=pcff_records(bb.read(n));d1={r['path']:r for r in one};d2={r['path']:r for r in two}
            same_paths=d1.keys()&d2.keys();differences=[]
            for p in same_paths:
                x,y=d1[p],d2[p]
                if x['payload']!=y['payload']:
                    differences.append({'record':p,'type':x['type'],**differing_bytes(x['payload'],y['payload'])})
            leavesA=get_tree(one);leavesB=get_tree(two)
            changedLeaves=[{'path':q,'before':leavesA.get(q),'after':leavesB.get(q)} for q in sorted(set((leavesA or {}))|set((leavesB or {}))) if (leavesA or {}).get(q)!=(leavesB or {}).get(q)]
            cnt=collections.Counter(item['type'] for item in differences)
            graphs.append({'name':n,'recordsA':len(one),'recordsB':len(two), 'onlyA':sorted(d1.keys()-d2.keys())[:limit], 'onlyB':sorted(d2.keys()-d1.keys())[:limit], 'changedRecords':len(differences),'changedRecordTypes':dict(cnt), 'recordDeltas':differences[:limit], 'zvalPathsChanged':changedLeaves[:limit], 'zvalPathChangesTotal':len(changedLeaves)})
        return {'fileA':str(a),'fileB':str(b),'membersShared':len(shared),'membersOnlyA':sorted(ns1-ns2),'membersOnlyB':sorted(ns2-ns1), 'changedMembers':changed,'graphs':graphs}

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('before',type=pathlib.Path);ap.add_argument('after',type=pathlib.Path);ap.add_argument('--graph-id',default='');ap.add_argument('--out',type=pathlib.Path,default=pathlib.Path('prism-graph-delta.json'))
    args=ap.parse_args();result=analyze(args.before,args.after,args.graph_id);args.out.write_text(json.dumps(result,indent=2),encoding='utf8');
    print('Changed members:',len(result['changedMembers']),result['changedMembers']);
    for g in result['graphs']:
        print('Graph',g['name'],'record changes',g['changedRecords'], 'types:',g['changedRecordTypes'],'Zval leaves:',g['zvalPathChangesTotal'])
