#!/usr/bin/env python3
"""Infer evidence-tiered Prism leaf mappings from native atlas interventions."""
from __future__ import annotations
import argparse, hashlib, importlib.util, json, math, os, pathlib, re, struct, sys, zipfile

REPO=pathlib.Path(__file__).resolve().parents[1]
ATLAS=pathlib.Path(os.environ.get('PRISM_ATLAS_ROOT',r"C:\Users\Michel\Documents\Prism-compatibility-atlas-20261113"))
TOOLKIT=REPO/"refactors-todo/Graphitix_Prism_Refactor_Handoff/toolkit"
sys.path.insert(0,str(TOOLKIT))
def import_file(name,path):
    s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
decoder=import_file("decode_atlas",REPO/"scripts/decode-prism-atlas.py")
prism_diff=import_file("prism_diff",TOOLKIT/"prism_diff.py")

def graph_trees(path):
    trees={}
    with zipfile.ZipFile(path) as z:
        for member in z.namelist():
            if member.startswith("graphs/") and member.endswith("/data.bin"):
                try:records=prism_diff.pcff_records(z.read(member))
                except ValueError as e:
                    if str(e).startswith("Not a PCFFGRA4"):continue
                    raise
                leaves=prism_diff.get_tree(records)
                if leaves is not None: trees[member]=leaves
    return trees

def changed_leaves(before_path,after_path):
    before,after=graph_trees(before_path),graph_trees(after_path); out=[]
    for member in before.keys() & after.keys():
        a,b=before[member],after[member]
        for p in a.keys() | b.keys():
            x,y=a.get(p),b.get(p)
            if x!=y: out.append({"graphMember":member,"leafPath":p,"before":x,"after":y})
    return out

def changed_record_scalars(before_path,after_path):
    """Enumerate bounded numeric interpretations of changed fixed-record windows."""
    out=[]
    with zipfile.ZipFile(before_path) as za,zipfile.ZipFile(after_path) as zb:
        for member in set(za.namelist()) & set(zb.namelist()):
            if not (member.startswith("graphs/") and member.endswith("/data.bin")):continue
            try: ra=prism_diff.pcff_records(za.read(member));rb=prism_diff.pcff_records(zb.read(member))
            except ValueError as e:
                if str(e).startswith("Not a PCFFGRA4"):continue
                raise
            aa={r["path"]:r for r in ra};bb={r["path"]:r for r in rb}
            for path in aa.keys() & bb.keys():
                a,b=aa[path]["payload"],bb[path]["payload"]
                if len(a)!=len(b):continue
                changed=[i for i,(x,y) in enumerate(zip(a,b)) if x!=y]
                if not changed:continue
                for width in (2,4,8):
                    for start in range(max(0,min(changed)-width+1),min(max(changed)+1,len(a)-width+1)):
                        if not any(start<=i<start+width for i in changed):continue
                        x,y=a[start:start+width],b[start:start+width]
                        vals=[(f"uint{width*8}-le",int.from_bytes(y,"little",signed=False)),
                              (f"int{width*8}-le",int.from_bytes(y,"little",signed=True))]
                        if width in (4,8):
                            try:
                                fv=struct.unpack("<f" if width==4 else "<d",y)[0]
                                if math.isfinite(fv) and abs(fv)<1e12:vals.append((f"float{width*8}-le",fv))
                            except (OverflowError,struct.error):pass
                        dedup=[]
                        for enc,v in vals:
                            if abs(v)<1e12 and not any(q==v for _,q in dedup):dedup.append((enc,float(v)))
                        for enc,v in dedup:
                            out.append({"graphMember":member,"recordPath":path,"offset":start,"width":width,
                                        "encoding":enc,"beforeRaw":x.hex(),"afterRaw":y.hex(),"afterValue":v})
    return out

def scalar(item):
    """Decode only conventional fixed-width numeric candidates; preserve raw evidence otherwise."""
    if not isinstance(item,dict) or not isinstance(item.get("value"),str): return []
    try:b=bytes.fromhex(item["value"])
    except ValueError:return []
    n=len(b); candidates=[]
    if n in (1,2,4,8):
        candidates += [(f"uint{n*8}-le",float(int.from_bytes(b,"little",signed=False))),
                       (f"int{n*8}-le",float(int.from_bytes(b,"little",signed=True)))]
    if n in (4,8):
        try:
            v=struct.unpack("<f" if n==4 else "<d",b)[0]
            if math.isfinite(v):candidates.append((f"float{n*8}-le",v))
        except (OverflowError,struct.error):pass
    # Identical signed/unsigned interpretations are redundant.
    out=[]
    for enc,val in candidates:
        if not any(v==val for _,v in out):out.append((enc,val))
    return out

def controls(receipt):
    out=[]
    for label,check in receipt.get("fieldChecks",{}).items():
        if isinstance(check,dict) and check.get("matched") is True and check.get("expected") is not None:
            out.append((str(label),check["expected"]))
    for check in (receipt.get("parameterChecks",[]) if isinstance(receipt.get("parameterChecks",[]),list) else []):
        if isinstance(check,dict) and check.get("matched") is True and check.get("requested") is not None:
            out.append((str(check.get("path","parameter")),check["requested"]))
    if (receipt.get("parameterRetained") is True or receipt.get("parametersRetained") is True) and isinstance(receipt.get("parameterPath"),list) and receipt.get("after") is not None:
        out.append(("/"+"/".join(map(str,receipt["parameterPath"])),receipt["after"]))
    return out

def canonical_label(s):
    return "/".join(part for part in str(s).replace("\\","/").split("/") if part and not _uuid(part))
def _uuid(s):
    return len(s)==36 and s.count("-")==4 and all(c in "0123456789abcdefABCDEF-" for c in s)

def schema_path(path):
    return re.sub(r"(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}","<uuid>",str(path))

def fit_numeric(points):
    """Fit affine model on training inputs; hold out the largest distinct input."""
    by_x={}
    for p in points: by_x.setdefault(float(p["input"]),[]).append(float(p["output"]))
    xs=sorted(by_x)
    if len(xs)<4:return {"status":"insufficient-distinct-inputs","distinctInputs":len(xs)}
    if any(not math.isfinite(y) for ys in by_x.values() for y in ys) or any(not math.isfinite(x) for x in xs):
        return {"status":"invalid-nonfinite-values","distinctInputs":len(xs)}
    if len({y for ys in by_x.values() for y in ys})<2:
        return {"status":"uninformative-constant-output","distinctInputs":len(xs)}
    held=xs[-1]; train_x=xs[:-1]
    train=[(x,y) for x in train_x for y in by_x[x]]
    xm=sum(x for x,_ in train)/len(train);ym=sum(y for _,y in train)/len(train)
    denom=sum((x-xm)**2 for x,_ in train)
    if denom==0:return {"status":"insufficient-zero-variance","distinctInputs":len(xs)}
    slope=sum((x-xm)*(y-ym) for x,y in train)/denom; intercept=ym-slope*xm
    # Absolute floors promote arbitrary subnormal reinterpretations to rules.
    # Measure error in the output's own scale, including genuinely tiny units.
    outputs=[y for ys in by_x.values() for y in ys]
    span=max(outputs)-min(outputs)
    if span<=max(math.ulp(y) for y in outputs)*64 or slope==0:
        return {"status":"uninformative-near-constant-output","distinctInputs":len(xs)}
    tol=lambda y:max(math.ulp(y)*16,span*1e-8)
    train_ok=all(abs((slope*x+intercept)-y)<=tol(y) for x,y in train)
    held_values=by_x[held]; held_ok=all(abs((slope*held+intercept)-y)<=tol(y) for y in held_values)
    return {"status":"held-out-validated" if train_ok and held_ok else "training-fit-failed" if not train_ok else "holdout-failed",
            "distinctInputs":len(xs),"heldOutInput":held,"trainPoints":len(train),"heldOutPoints":len(held_values),
            "mapping":{"form":"affine","slope":slope,"intercept":intercept},"trainingResidualsPassed":train_ok,
            "heldOutResidualsPassed":held_ok}

def fit_enum(points):
    by_value={}
    for p in points:by_value.setdefault(json.dumps(p["input"],sort_keys=True),[]).append(p)
    if len(by_value)<3:return {"status":"insufficient-distinct-enum-values","distinctValues":len(by_value)}
    mapping={};held=[]
    for value,rows in by_value.items():
        independent={}
        for row in rows:
            prior=independent.get(row['variant'])
            if prior is not None and prior['output']!=row['output']:
                return {"status":"conflicting-same-intervention"}
            independent[row['variant']]=row
        rows=list(independent.values())
        rows=sorted(rows,key=lambda p:p["variant"])
        if len(rows)<2:return {"status":"insufficient-enum-replicates","distinctValues":len(by_value),"valuesWithReplicates":sum(len(v)>=2 for v in by_value.values())}
        mapping[value]=rows[0]["output"]
        held.extend(rows[1:])
    if len({json.dumps(v,sort_keys=True) for v in mapping.values()})<2:
        return {"status":"uninformative-constant-output","distinctValues":len(by_value)}
    valid=all(mapping.get(json.dumps(p["input"],sort_keys=True))==p["output"] for p in held)
    return {"status":"held-out-validated" if valid else "holdout-failed","distinctValues":len(by_value),
            "trainPairs":len(mapping),"heldOutPairs":len(held),"mapping":{"form":"enum-lookup","values":[{"input":json.loads(k),"output":v} for k,v in mapping.items()]},
            "trainingResidualsPassed":True,"heldOutResidualsPassed":valid}

def infer(items):
    groups={}; audit={"nativeCompletePairs":0,"savedReceiptPairs":0,"mismatchReceiptsRejected":0,"multiControlPairsExcluded":0,
                    "pairedGraphLeavesChanged":0,"opaqueChangedLeaves":0,"acceptedControlPoints":0}
    insufficient=[]
    for it in items:
        r=it.get("receipt")
        if not r:continue
        native_complete=r.get("nativeRun",{}).get("status")=="complete"
        saved_acceptance=(r.get("parameterRetained") is True or r.get("parametersRetained") is True
                          or any(isinstance(v,dict) and v.get("matched") is True for v in r.get("fieldChecks",{}).values())
                          or r.get("sourceEditMatched") is True)
        if not native_complete and not saved_acceptance:continue
        audit["nativeCompletePairs"]+=int(native_complete);audit["savedReceiptPairs"]+=1
        if any(r.get(k) is False for k in ("parameterRetained","parametersRetained","allRequestedFieldsMatched","sourceEditMatched")):
            audit["mismatchReceiptsRejected"]+=1;continue
        cs=controls(r)
        if len(cs)!=1:
            if len(cs)>1:audit["multiControlPairsExcluded"]+=1
            continue
        label,value=cs[0]
        numeric=isinstance(value,(int,float)) and not isinstance(value,bool)
        if not numeric and not isinstance(value,(str,bool)):continue
        src=pathlib.Path(r["source"])
        if not src.is_absolute():src=(it["receipt_path"].parent/src).resolve()
        if not src.is_file():raise FileNotFoundError(f"Receipt source missing: {src}")
        leaves=changed_leaves(src,it["prism"]); records=changed_record_scalars(src,it["prism"])
        audit["pairedGraphLeavesChanged"]+=len(leaves);audit["changedRecordScalarSites"] = audit.get("changedRecordScalarSites",0)+len(records)
        if not leaves and not records:continue
        audit["acceptedControlPoints"]+=1
        for d in leaves:
            dec=scalar(d["after"])
            if numeric:
                if not dec:audit["opaqueChangedLeaves"]+=1;continue
                for enc,v in dec:
                    key=(str(r.get("kind","unknown")),canonical_label(label),schema_path(d["graphMember"]),schema_path(d["leafPath"]),enc)
                    groups.setdefault(key,{}).setdefault(float(value),[]).append({"variant":r["id"],"input":value,"output":v,"rawAfter":d["after"],"rawBefore":d["before"]})
            else:
                key=(str(r.get("kind","unknown")),canonical_label(label),d["graphMember"],d["leafPath"],"enum-raw")
                groups.setdefault(key,{}).setdefault(json.dumps(value,sort_keys=True),[]).append({"variant":r["id"],"input":value,"output":json.dumps(d["after"],sort_keys=True),"rawAfter":d["after"],"rawBefore":d["before"]})
        for d in records:
            path=d["recordPath"]+f"@{d['offset']}:{d['width']}"
            if numeric:
                key=(str(r.get("kind","unknown")),canonical_label(label),schema_path(d["graphMember"]),schema_path(path),d["encoding"])
                groups.setdefault(key,{}).setdefault(float(value),[]).append({"variant":r["id"],"input":value,"output":d["afterValue"],"rawAfter":d["afterRaw"],"rawBefore":d["beforeRaw"]})
            else:
                key=(str(r.get("kind","unknown")),canonical_label(label),d["graphMember"],path,"enum-raw")
                groups.setdefault(key,{}).setdefault(json.dumps(value,sort_keys=True),[]).append({"variant":r["id"],"input":value,"output":d["afterRaw"],"rawAfter":d["afterRaw"],"rawBefore":d["beforeRaw"]})
    rules=[]
    for (kind,label,graph,path,enc),by_input in sorted(groups.items()):
        points=[{"variant":p["variant"],"input":json.loads(x) if enc=="enum-raw" else x,"output":p["output"],"rawAfter":p["rawAfter"],"rawBefore":p["rawBefore"]}
                for x,rows in by_input.items() for p in rows]
        fit=fit_enum(points) if enc=="enum-raw" else fit_numeric(points)
        record={"interventionKind":kind,"control":label,"graphMember":graph,"leafOrRecordPath":path,"encodingHypothesis":enc,
                "points":points,**fit,"authority":"observed serialization only; no certified semantic or write authority"}
        if fit["status"]=="held-out-validated":
            record["status"]="predictive-encoding-candidate"
            record["semanticRuleVerified"]=False
            rules.append(record)
        else:insufficient.append(record)
    return rules,insufficient,audit

def reconcile_known(rules_path,observations):
    known=json.loads(rules_path.read_text(encoding="utf-8")); out=[]
    for rule in known.get("rules",[]):
        semantic=str(rule.get("semantic","")); rec=rule.get("record")
        norm=str(rec).replace("0x","").upper() if rec else ""
        hit=[o for o in observations if norm and str(o.get("recordType","" )).upper()==norm]
        out.append({"id":rule.get("id"),"semantic":semantic,"researchEvidenceTier":rule.get("evidenceTier"),
                    "atlasStatus":"observed-same-record-context" if hit else "unverified-no-direct-atlas-identity",
                    "observedContexts":len(hit),"productionCodecIdentity":"not established by record-name coincidence"})
    return out

def self_check():
    import tempfile,zlib
    def leaf(n):return b"Mval"+struct.pack("<II",2,4)+struct.pack("<i",n)+b"Mend"
    def zval(n):
        raw=leaf(n);c=zlib.compress(raw);return b"Zval"+struct.pack("<II",len(c),len(raw))+c+b"Zend"
    def archive(path,n):
        record=struct.pack("<HI",0x0852,len(zval(n)))+zval(n);raw=b"PCFFGRA4"+record
        with zipfile.ZipFile(path,"w") as z:z.writestr("graphs/g/data.bin",raw)
    with tempfile.TemporaryDirectory() as td:
        root=pathlib.Path(td);items=[]
        for i,x in enumerate((1,2,3,4,5)):
            src=root/f"s{i}.prism";dst=root/f"v{i}.prism";archive(src,0);archive(dst,2*x)
            receipt={"id":f"v{i}","kind":"numeric-probe","source":str(src),"nativeRun":{"status":"complete"},
                     "parameterRetained":True,"fieldChecks":{"bottom":{"expected":x,"observed":x,"matched":True}}}
            items.append({"receipt":receipt,"receipt_path":root/f"r{i}.json","prism":dst})
        # Validate actual pair extraction -> actual leaf value -> fitted scale and held-out prediction.
        diffs=changed_leaves(items[0]["receipt"]["source"],items[0]["prism"])
        assert len(diffs)==1 and scalar(diffs[0]["after"])[0][1]==2
        fitted,_,_=infer(items);assert any(x["status"]=="predictive-encoding-candidate" and x["mapping"]["slope"]==2 for x in fitted)
        retained_without_run=[dict(i,receipt={k:v for k,v in {**i["receipt"],"nativeRun":None}.items() if k!="nativeRun"}) for i in items]
        assert any(x["status"]=="predictive-encoding-candidate" for x in infer(retained_without_run)[0])
        assert controls({"parameterRetained":True,"parameterPath":["content","calc","enabled"],"after":False}) == [("/content/calc/enabled",False)]
        bad=[dict(i,receipt={**i["receipt"],"parameterRetained":False}) for i in items]
        assert infer(bad)[0]==[]
        archive(items[-1]["prism"],99);assert not any(x["encodingHypothesis"]=="uint32-le" for x in infer(items)[0])
        assert fit_numeric([{"input":x,"output":7} for x in range(4)])["status"]=="uninformative-constant-output"
        assert fit_numeric([{"input":1,"output":2},{"input":2,"output":4},{"input":3,"output":6},{"input":4,"output":99}])["status"]=="holdout-failed"
        # A nonlinear training value must fail even if there are enough distinct inputs.
        assert fit_numeric([{"input":1,"output":2},{"input":2,"output":4},{"input":3,"output":99},{"input":4,"output":8}])["status"]=="training-fit-failed"
        assert fit_numeric([{"input":x,"output":y*1e-280} for x,y in [(1,2),(2,4),(3,99),(4,8)]])["status"]=="training-fit-failed"
        enums=[{'variant':str(x),'input':x,'output':str(x)} for x in ('A','B','C')]
        assert fit_enum(enums+enums)['status']=='insufficient-enum-replicates'
        assert fit_enum(enums+[{**row,'variant':row['variant']+'-independent'} for row in enums])['status']=='held-out-validated'
        # Distinct array indices survive the established tree decoder.
        payload=b"Asiz"+struct.pack("<I",2)+b"Aval"+leaf(1)+b"Aval"+leaf(2)+b"Afin"
        array=b"Mval"+struct.pack("<II",6,len(payload))+payload+b"Mend"
        assert set(prism_diff.tree_leaves(array))=={"/0","/1"}
    return {"actualPairDecodeAndScale":"pass","nativeMismatchRejected":"pass","savedReceiptWithoutNativeRun":"pass","singularParameterRetainedPath":"pass","arrayIndicesPreserved":"pass","trainingResidualRejected":"pass","holdoutFailureRejected":"pass","holdoutValidated":"pass"}

def main():
    ap=argparse.ArgumentParser();ap.add_argument("--root",type=pathlib.Path,default=ATLAS);ap.add_argument("--out",type=pathlib.Path);ap.add_argument("--self-check",action="store_true");a=ap.parse_args()
    a.out=a.out or pathlib.Path(os.environ.get('PRISM_DECODE_OUT',a.root/'decoding-production'))/'inferred-rules.json'
    if a.self_check:print(json.dumps(self_check(),separators=(",",":")));return
    items,excluded=decoder.select_inputs(a.root)
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for i in items for p in (i["prism"],i["pzfx"])}
    rules,insufficient,audit=infer(items)
    unchanged=all(hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()==h for p,h in hashes.items())
    if not unchanged:raise RuntimeError("Atlas source hash changed during read-only inference")
    fields=[]
    # Inventory actual graph contexts for cautious comparison with known research records.
    for it in items:
        with zipfile.ZipFile(it["prism"]) as z:
            for member in z.namelist():
                if member.startswith("graphs/") and member.endswith("/data.bin"):
                    try:recs=prism_diff.pcff_records(z.read(member))
                    except ValueError as e:
                        if str(e).startswith("Not a PCFFGRA4"):continue
                        raise
                    fields.extend({"graphMember":member,"recordType":r["type"]} for r in recs)
    known_path=TOOLKIT/"semantic_rules_v3.json"
    insufficient_counts={}
    for x in insufficient:
        key=x["status"]+"|"+x["control"]
        insufficient_counts[key]=insufficient_counts.get(key,0)+1
    report={"method":"Exact source-paired PCFF/Zval leaf changes; native receipt controls; single-control interventions; affine fit on all but largest distinct input.",
      "readOnly":True,"sourceHashInvariant":{"selectedFiles":len(hashes),"unchangedAfterRun":unchanged},"authority":"Inferences describe observed serialization only; they do not grant writer permission.",
      "selectedPairs":{"seeds":sum(i["kind"]=="seed" for i in items),"variants":sum(i["kind"]=="variant" for i in items),"excluded":dict(excluded)},
      "inference":{"validatedRuleCount":0,"validatedRules":[],"predictiveEncodingCandidateCount":len(rules),"predictiveEncodingCandidates":rules,"insufficientEvidenceCount":len(insufficient),"insufficientEvidenceCountsByStatusAndControl":insufficient_counts,"insufficientEvidenceExamples":insufficient[:30],"audit":audit},
      "knownResearchRules":{"source":str(known_path.relative_to(REPO)),"count":len(json.loads(known_path.read_text(encoding="utf-8")).get("rules",[])),"reconciliation":reconcile_known(known_path,fields)},
      "limitations":["Control-to-leaf associations remain observational when a run changes multiple fields; such runs are excluded.","Numeric byte interpretations are explicitly labeled encoding hypotheses and require replicated interventions.","No change is made to production codec behavior."]}
    a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
    print(json.dumps({"selected":report["selectedPairs"],"predictiveCandidates":len(rules),"insufficientEvidence":len(insufficient),"output":str(a.out)},separators=(",",":")))
if __name__=="__main__":main()
