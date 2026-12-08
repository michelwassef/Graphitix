'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const JSZip=require('../libs/jszip.min.js');
const decode=require('./decode-prism-parameters.cjs');
async function run(){
  const cache=require('./probe-prism-cache-invalidation.cjs');
  assert.deepEqual(cache.csvRows('"a,b",2\r\n"line\nvalue","3"\n'),[['a,b','2'],['line\nvalue','3']]);
  assert.throws(()=>cache.csvRows('"unclosed'),/Unterminated/);
  const tables=new JSZip(),put=(name,value)=>tables.file(name,JSON.stringify(value));
  put('analyses/a/sheet.json',{uid:'a',resultSheets:[{uid:'view'}],inputSheets:[{uid:'derived'}]});
  put('analyses/a/result_sheets/view.json',{dataSheet:'derived'});
  put('data/sheets/derived/sheet.json',{table:{uid:'result'},flags:['ANALYSIS_VIEW']});
  tables.file('data/tables/result/data.csv','"label, 900",2,\nother,-3e-4,7\n');
  tables.file('data/tables/unrelated/data.csv','99999\n');
  const values=await cache.resultTables(tables,'a');
  assert.equal(values.get('/view/view/cell/1/1'),-0.0003);
  assert.ok(![...values.values()].includes(99999));assert.ok(![...values.values()].includes(900));
  put('data/sheets/raw/sheet.json',{table:{uid:'source'},flags:[]});
  tables.file('data/tables/source/data.csv','sample,4\n');
  put('analyses/a/sheet.json',{uid:'a',resultSheets:[{uid:'view'}],inputSheets:[{uid:'raw'}]});
  const edit=await require('./generate-prism-table-oracles.cjs').rawAncestor(tables,{inputSheets:[{uid:'derived'}]});
  assert.equal(edit.member,'data/tables/source/data.csv');assert.equal(edit.before,4);
  assert.equal(await tables.file(edit.member).async('string'),'sample,4\n','Oracle preparation must not edit source members');
  const binary=require('../js/shared/prismBinary.js');
  require('../js/shared/prismCapabilities.js');
  globalThis.Shared.prismBinary=binary;globalThis.pako=require('../libs/pako.min.js');
  const codec=require('../js/shared/prismCodec.js'),zlib=require('node:zlib');
  const raw=await fs.readFile(path.join(__dirname,'../__tests__/fixtures/prism-binary/prism10_graph_data.bin'));
  const saved=Buffer.from(raw),outer=binary.parseOuter(raw),frame=binary.extractZvalFrame(outer);
  const patternFields=binary.locateSeriesFillPatternFields(outer);assert.ok(patternFields.length);
  const pattern=patternFields.find(field=>field.dataSetIndex!==null);assert.ok(pattern);
  for(let code=1;code<=20;code++){
    const edited=codec.patchSeriesFillPattern(raw,pattern.plotObjectId,code).after;
    const next=binary.locateSeriesFillPatternFields(binary.parseOuter(edited)).find(field=>field.plotObjectId===pattern.plotObjectId);
    assert.equal(next.modern.value,code);assert.equal(next.legacy.value,Math.min(code,16));
    for(let i=0;i<raw.length;i++)if(![pattern.modern.offset,pattern.modern.offset+1,pattern.legacy.offset,pattern.legacy.offset+1].includes(i))assert.equal(edited[i],raw[i]);
  }
  for(const code of [0,21,1.5])assert.throws(()=>codec.patchSeriesFillPattern(raw,pattern.plotObjectId,code));
  assert.throws(()=>codec.patchSeriesFillPattern(raw,0xffff,1));
  const title=binary.extractTexts(outer).texts.find(text=>text.role==='title');
  const record=outer.records.find(record=>record.offset===title.styleOffset);
  const style=binary.parseTextStyle(raw,record);
  style.runs[0].properties.set(1,12);style.runs[0].properties.set(9,12500);
  const fractional=codec.replaceTextStyle(raw,record.offset,style).after;
  const fractionalTitle=binary.extractTexts(binary.parseOuter(fractional)).texts.find(text=>text.role==='title');
  assert.equal(fractionalTitle.value,title.value);assert.equal(fractionalTitle.fontSize,12.5);
  assert.equal(fractionalTitle.nativeFontSize.representationsAgree,false);
  const fontPath='/payload/config/fontStyles/graphTitle/fontSize';
  assert.deepEqual(codec.readTextBaseline(fractional,fontPath),{found:true,value:'12.5pt'});
  const resized=codec.patchTextFields(fractional,[{path:fontPath,baseline:'12.5pt',value:'13.375pt'}]).after;
  assert.equal(binary.extractTexts(binary.parseOuter(resized)).texts.find(text=>text.role==='title').fontSize,13.375);
  const pixelBaseline=(13.375*4/3)+'px';
  const pixelResized=codec.patchTextFields(resized,[{path:fontPath,baseline:pixelBaseline,value:(14.125*4/3)+'px'}]).after;
  assert.equal(binary.extractTexts(binary.parseOuter(pixelResized)).texts.find(text=>text.role==='title').fontSize,14.125);
  for(const value of ['13.3751pt','129pt','0.5pt'])assert.throws(()=>codec.patchTextFields(fractional,[{path:fontPath,baseline:'12.5pt',value}]));
  style.runs.push({start:1,properties:new Map([[2,3],[65535,0xffffffff]])});
  const rich=codec.replaceTextStyle(raw,record.offset,style).after,richOuter=binary.parseOuter(rich);
  const richTitle=binary.extractTexts(richOuter).texts.find(text=>text.role==='title');
  assert.equal(richTitle.runs.length,2);
  const owner=richOuter.nodes.get(richTitle.styleOffset).parent;
  assert.equal(new DataView(rich.buffer,rich.byteOffset,rich.byteLength).getUint16(owner.start+2,true),2,'Text owner run count must agree with the style payload');
  const restricted=Uint8Array.from(rich);new DataView(restricted.buffer).setUint16(owner.start+2,1,true);
  const restrictedTitle=binary.extractTexts(binary.parseOuter(restricted)).texts.find(text=>text.role==='title');
  assert.equal(restrictedTitle.runs.length,2);assert.equal(restrictedTitle.effectiveRuns.length,1);
  assert.equal(binary.resolveTextFontReferences([restrictedTitle],[])[0].runs.length,1);
  const changedOwners=new Set([record.offset,outer.nodes.get(record.offset).parent.offset]);
  outer.records.forEach((prior,i)=>{if(changedOwners.has(prior.offset))return;const next=richOuter.records[i];
    assert.deepEqual(Buffer.from(rich.subarray(next.start,next.start+next.size)),Buffer.from(raw.subarray(prior.start,prior.start+prior.size)));});
  const tree=binary.parsePropertyTree(zlib.inflateSync(frame.payload));
  tree.get('PCFF_Graph::bkgndcolor').bytes=Uint8Array.of(17,34,51,64);
  const patched=codec.replacePropertyTree(raw,tree).after,patchedOuter=binary.parseOuter(patched);
  const next=binary.parsePropertyTree(zlib.inflateSync(binary.extractZvalFrame(patchedOuter).payload));
  assert.deepEqual(Array.from(next.get('PCFF_Graph::bkgndcolor').bytes),[17,34,51,64]);
  assert.deepEqual(raw,saved,'A graph edit must not mutate the original buffer');
  assert.deepEqual(outer.records.map(r=>r.type),patchedOuter.records.map(r=>r.type));
  outer.records.forEach((r,i)=>{
    if(r.type!==0x0852)assert.deepEqual(Buffer.from(raw.subarray(r.start,r.start+r.size)),Buffer.from(patched.subarray(patchedOuter.records[i].start,patchedOuter.records[i].start+patchedOuter.records[i].size)));
  });
  assert.deepEqual(decode.parameterLeaves({list:[{n:1},{n:2}],'a/b':false}),[
    {path:'/list/0/n',value:1,type:'number'},
    {path:'/list/1/n',value:2,type:'number'},
    {path:'/a~1b',value:false,type:'boolean'}]);
  assert.equal(decode.sameValue(0.21,0.21000000000000002),true);
  assert.equal(decode.sameValue(0.21,0.22),false);
  assert.equal(decode.sameValue(0,1e-200),false);
  assert.equal(decode.sameValue(undefined,undefined),true);
  const exact=decode.parameterValues('{"sentinel":-9223372036854775807,"float":95.0,"negativeZero":-0.0}');
  assert.equal(exact[0].value,'-9223372036854775807');
  assert.equal(exact[0].type,'integer64-literal');
  assert.equal(exact[1].rawLiteral,'95.0');
  assert.equal(exact[2].rawLiteral,'-0.0');
  const xml=decode.xmlParameterFields('<P xmlns="urn:p"><Table ID="T"><Title>A &amp; B</Title><YColumn><Subcolumn><d>123</d></Subcolumn></YColumn></Table><Template>SECRET</Template></P>');
  assert.ok(xml.some(f=>f.value==='A & B'));
  assert.ok(!xml.some(f=>f.value==='123'||f.value==='SECRET'));
  assert.throws(()=>decode.xmlParameterFields('<P><bad></P>'));
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'prism-parameters-'));
  try{
    const project=async(file,enabled)=>{
      const zip=new JSZip();
      const write=(member,value)=>zip.file(member,JSON.stringify(value));
      write('document.json',{formatVersion:'1-2-0',sheets:{graphs:['graph'],analyses:['analysis'],data:[]}});
      write('graphs/graph/sheet.json',{'@class':'GraphSheet',uid:'graph',title:'Sheet title',
        graph:{'@class':'MVGraph',uid:'inner',title:{text:{string:'Plot title'},isVisible:false},
          axisX:{segments:[{lowerLimit:0,upperLimit:5,interval:1}]}}});
      zip.file('graphs/graph/data.bin',Buffer.from('opaque defaults'));
      write('analyses/analysis/sheet.json',{uid:'analysis',analysisClass:'FUTURE_ANALYSIS',inputSheets:[],inputDataSets:[]});
      write('analyses/analysis/parameters.json',{$id:'future.schema',content:{enabled,items:[1,2],statistics:{method:'keep-named-setting'}}});
      write('analyses/analysis/results.json',{MUST_NOT_BECOME_A_PARAMETER:999});
      write('analyses/analysis/constants.json',{constant:'preserve-me'});
      await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer'}));
    };
    const before=path.join(directory,'before.prism'),after=path.join(directory,'after.prism');
    await project(before,false);await project(after,true);
    const snapshot=await decode.decodePrism({prism:after});
    assert.equal(snapshot.graphs[0].serializer,'MVGraph');
    assert.equal(snapshot.graphs[0].status,'decoded-json-graph');
    assert.ok(snapshot.graphs[0].parameters.some(f=>f.path==='/title/isVisible'&&f.value===false));
    assert.ok(snapshot.members.some(m=>m.role==='analysis-constants'));
    assert.ok(snapshot.members.find(m=>m.role==='analysis-parameters').values.some(f=>f.value==='keep-named-setting'));
    assert.ok(!snapshot.members.some(m=>m.member.endsWith('results.json')));
    const item={prism:after,receiptPath:path.join(directory,'receipt.json'),receipt:{source:'before.prism',analysisId:'analysis',
      parameterRetained:true,parameterPath:['content','enabled'],before:false,after:true}};
    let evidence=await decode.safeProvenance(item,snapshot);
    assert.equal(evidence.analysisParameterChecks[0].savedMatchesRequested,true);
    assert.equal(evidence.analysisParameterChecks[0].sourceMatchesBefore,true);
    item.receipt={source:before,analysisId:'analysis',parametersRetained:true,
      parameterChecks:[{path:'content/enabled',requested:false,observed:false,matched:true}]};
    evidence=await decode.safeProvenance(item,snapshot);
    assert.equal(evidence.analysisParameterChecks[0].savedMatchesRequested,false,'Receipt cannot override the independently saved value');
    item.receipt.parameterChecks=[{path:'content/absent',requested:null,matched:true}];
    evidence=await decode.safeProvenance(item,snapshot);
    assert.equal(evidence.analysisParameterChecks[0].savedMatchesRequested,false);
    item.receipt.analysisId='missing';
    evidence=await decode.safeProvenance(item,snapshot);
    assert.equal(evidence.analysisParameterChecks[0].savedMatchesRequested,false);
  }finally{await fs.rm(directory,{recursive:true,force:true});}
  const nativeDirectory=path.join(process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113','decoding-production/native-range-activation');
  const oracle=await fs.readFile(path.join(nativeDirectory,'report.json'),'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(oracle){
    let checked=0;
    for(const observation of oracle.observations.filter(observation=>observation.mask!==undefined)){
      const zip=await JSZip.loadAsync(await fs.readFile(path.join(nativeDirectory,observation.name+'-resaved.prism')));
      const document=JSON.parse(await zip.file('document.json').async('string'));
      const raw=await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
      const info=await binary.inspect(raw,bytes=>zlib.inflateSync(bytes));
      assert.equal(info.axisRanges.primaryY.manual,observation.matchesFullyActive,'Decoded activation must agree with the independent native-rendered result');
      const baseline=codec.readAxisNumericBaseline(raw,'/payload/config/yMin');
      assert.equal(baseline.found,true);assert.equal(baseline.value,observation.matchesFullyActive?oracle.target:null);
      checked++;
    }
    console.log(`PASS independent native range oracle: ${checked} activation combinations`);
  }
  for(const textFolder of ['native-text-styles','native-text-writer','native-text-owner','native-text-styles-xy']){
  const textDirectory=path.join(path.dirname(nativeDirectory),textFolder);
  const textOracle=await fs.readFile(path.join(textDirectory,'report.json'),'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(textOracle){
    let checked=0;
    for(const observation of textOracle.observations){
      const zip=await JSZip.loadAsync(await fs.readFile(path.join(textDirectory,observation.name+'-resaved.prism')));
      const raw=await zip.file(observation.member).async('uint8array'),outer=binary.parseOuter(raw);
      const title=binary.extractTexts(outer).texts.find(text=>text.role==='title');assert.ok(title,'Native-rendered text must remain readable despite stale size fields');
      const fonts=binary.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array'));
      const refs=binary.resolveTextFontReferences([title],fonts.fonts)[0].runs;
      if(observation.spec==='font-family'){
        assert.equal(refs[0].family,observation.font.name);
        assert.ok(observation.pdfOpened.flat().every(span=>span.font.split(',')[0]===refs[0].family));
      }
      if(observation.spec==='mixed-inheritance'){
        assert.deepEqual(refs.slice(1).map(run=>[run.family,run.bold,run.italic]),[['Corbel',true,false],['Corbel',false,false]]);
        for(const run of refs.slice(1))assert.ok(observation.pdfOpened.flat().some(span=>span.font.startsWith(run.family)));
      }
      if(observation.spec.startsWith('mixed-size-')){
        const target=observation.spec==='mixed-size-fractional'?18.5:18;
        assert.equal(refs[1].fontSize,target);
        assert.ok(observation.pdfOpened.flat().some(span=>Math.abs(span.size-target)<0.13));
      }else if(!observation.spec.startsWith('mixed-')){
        assert.ok(Math.abs(observation.pdfOpened.flat()[0].size-title.fontSize)<0.13);
      }
      if(observation.spec.startsWith('color-')){
        const color=parseInt(refs[0].color.hex.slice(1),16);
        assert.ok(observation.pdfOpened.flat().every(span=>span.color===color));
      }
      if(['mixed-superscript','mixed-subscript'].includes(observation.spec)){
        assert.equal(refs[1].script,observation.spec.slice(6));assert.equal(refs[2].script,'normal');
        const base=observation.pdfOpened.flat().find(span=>span.text==='Decoded'),script=observation.pdfOpened.flat().find(span=>span.text==='font');
        assert.equal(script.size,base.size*0.75);
        assert.equal(script.bbox[1]<base.bbox[1],refs[1].script==='superscript');
      }
      const activeCount=observation.spec.startsWith('owner-')?Number(observation.spec.slice(6)):observation.requestedRuns.length;
      assert.equal(title.effectiveRuns.length,activeCount);
      assert.equal(refs.length,activeCount);
      if(observation.spec.startsWith('owner-')){
        assert.equal(title.runs.length,3,'Inactive native style runs remain available as provenance');
        assert.equal(title.activeTextRunCount,activeCount,'The graph owner controls how many stored runs are active');
        assert.deepEqual(title.effectiveRuns.map(run=>run.start),[0,8,13].slice(0,activeCount));
        assert.equal(title.effectiveRuns.at(-1).start,[0,8,13][activeCount-1],
          'The active run boundary must follow the observed native owner count');
        assert.equal(observation.pdfOpened.flat().length,activeCount);
      }
      if(observation.spec==='mixed-inheritance'){
        assert.deepEqual(refs.slice(1).map(run=>run.family),['Corbel','Corbel']);
        assert.equal(refs[1].bold,true);assert.equal(refs[2].bold,false);
      }
      checked++;
    }
    console.log(`PASS independent native PDF text oracle: ${checked} cases`);
  }
  }
  console.log('PASS parameter extraction, arrays, MVGraph, results separation, XML, and independent native-receipt checks');
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
