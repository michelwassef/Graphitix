'use strict';
// Native PDF text is an independent font/size oracle; PNGs verify reopening.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const Zip=require('../libs/jszip.min.js'),binary=require('../js/shared/prismBinary.js');
require('../js/shared/prismCapabilities.js');globalThis.Shared.prismBinary=binary;globalThis.pako=require('../libs/pako.min.js');
const codec=require('../js/shared/prismCodec.js'),{runNative}=require('./certify-prism-native.cjs');
const {pixels}=require('./verify-prism-parameter-probes.cjs'),{quote,dataUnchanged}=require('./probe-prism-native-precedence.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const writerOnly=process.argv.includes('--writer-only');
const ownerProbes=process.argv.includes('--owner-probes');
const option=name=>{const index=process.argv.indexOf(name);return index<0?null:process.argv[index+1];};
const outputName=option('--output-name')||(ownerProbes?'native-text-owner':writerOnly?'native-text-writer':'native-text-styles');
if(!/^[a-z0-9-]+$/.test(outputName))throw Error('Output name must be a simple directory name');
const OUT=path.join(ROOT,'decoding-production',outputName),TITLE='Decoded font probe';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const sources=option('--seeds')?.split(',')||['portfolio-before-after','portfolio-pie-chart','portfolio-grid-lines'];
if(sources.some(source=>!/^[a-z0-9-]+$/.test(source)))throw Error('Seed names must be simple directory names');
const selectedSpecs=option('--specs')?.split(',');
const clone=style=>({runs:style.runs.map(run=>({start:run.start,properties:new Map(run.properties)}))});
const family=fonts=>fonts.find(font=>font.name==='Corbel'&&font.usableFamilyName);
async function main(){
  await fs.mkdir(OUT,{recursive:true});const cases=[],sourceHashes=[];
  for(const [index,seed]of (writerOnly||ownerProbes?sources.slice(0,1):sources).entries()){
    const source=path.join(ROOT,'seeds',seed,'baseline.prism'),bytes=await fs.readFile(source),zip=await Zip.loadAsync(bytes);
    const document=JSON.parse(await zip.file('document.json').async('string'));
    if(document.sheets.graphs.length!==1)throw Error('Font probes require one explicit graph');
    const graphId=document.sheets.graphs[0],member=`graphs/${graphId}/data.bin`,original=await zip.file(member).async('uint8array');
    const originalTitle=binary.extractTexts(binary.parseOuter(original)).texts.find(text=>text.role==='title');
    if(!originalTitle)throw Error('No unambiguous title');
    // Set the known custom-title mode in this experimental control. Some
    // authored titles use another mode outside the public text writer scope.
    const custom=Uint8Array.from(original),customOuter=binary.parseOuter(custom);
    const layout=customOuter.nodes.get(originalTitle.recordOffset)?.parent;
    if(!layout||![0x802b,0x902b].includes(layout.type)||layout.size!==18)throw Error('Unknown title owner');
    const customView=new DataView(custom.buffer);customView.setUint16(layout.start+8,(originalTitle.objectFlags&~0x4000)|0x0400,true);
    const control=codec.patchTextFields(custom,[{path:'/payload/config/title',baseline:originalTitle.value,value:TITLE},
      {path:'/payload/config/fontStyles/graphTitle/hidden',baseline:!originalTitle.visible,value:false},
      {path:'/payload/config/fontStyles/graphTitle/fontSize',baseline:originalTitle.fontSize+'pt',value:'12pt'}]).after;
    const outer=binary.parseOuter(control),title=binary.extractTexts(outer).texts.find(text=>text.role==='title');
    const record=outer.records.find(record=>record.offset===title.styleOffset),style=binary.parseTextStyle(control,record);
    const fonts=binary.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array')).fonts,font=family(fonts);
    if(!font)throw Error('Corbel is absent from this native directory');
    const specs=[['control',()=>{}],['font-family',s=>s.runs[0].properties.set(0,font.id)],
      ['fractional-size',s=>{s.runs[0].properties.set(1,12);s.runs[0].properties.set(9,12500);}]];
    if(index===0)specs.push(
      ['integer-size',s=>{s.runs[0].properties.set(1,14);s.runs[0].properties.set(9,14000);}],
      ['integer-only',s=>s.runs[0].properties.set(1,14)],
      ['millis-only',s=>s.runs[0].properties.set(9,14000)],
      ['mixed-size-integer',s=>s.runs.push({start:8,properties:new Map([[1,18]])})],
      ['mixed-size-millis',s=>s.runs.push({start:8,properties:new Map([[9,18000]])})],
      ['mixed-size-fractional',s=>s.runs.push({start:8,properties:new Map([[1,18],[9,18500]])})],
      ['fraction-rounded-up',s=>{s.runs[0].properties.set(1,13);s.runs[0].properties.set(9,12500);}],
      ['font-zero',s=>s.runs[0].properties.set(0,0)],['font-omitted',s=>s.runs[0].properties.delete(0)],
      ['bold',s=>s.runs[0].properties.set(2,1)],['italic',s=>s.runs[0].properties.set(2,2)],
      ['bold-italic',s=>s.runs[0].properties.set(2,3)],
      ['color-legacy',s=>{s.runs[0].properties.set(4,0x003c1ee6);s.runs[0].properties.delete(8);}],
      ['color-rgba',s=>{s.runs[0].properties.set(4,0);s.runs[0].properties.set(8,0xff3c1ee6);}],
      ['color-conflict',s=>{s.runs[0].properties.set(4,0x003c1ee6);s.runs[0].properties.set(8,0xff3cb41e);}],
      ['mixed-superscript',s=>{s.runs.push({start:8,properties:new Map([[7,1]])},{start:13,properties:new Map([[7,0]])});}],
      ['mixed-subscript',s=>{s.runs.push({start:8,properties:new Map([[7,0xffffffff]])},{start:13,properties:new Map([[7,0]])});}]);
    specs.push(['mixed-inheritance',s=>{s.runs.push({start:8,properties:new Map([[0,font.id],[2,1]])},
      {start:13,properties:new Map([[2,0]])});}]);
    if(writerOnly)specs.splice(0,specs.length,...[13.375,14.15].map(size=>['writer-fractional-'+size,s=>{
      s.runs[0].properties.set(1,Math.round(size));s.runs[0].properties.set(9,Math.round(size*1000));
    }]));
    if(ownerProbes)specs.splice(0,specs.length,...[1,2,3].map(count=>['owner-'+count,s=>s.runs.push(
      {start:8,properties:new Map([[0,font.id],[2,1]])},{start:13,properties:new Map([[2,0]])})]));
    for(const [spec,modify]of specs.filter(([name])=>!selectedSpecs||selectedSpecs.includes(name))){
      const next=clone(style);modify(next);
      const raw=writerOnly?codec.patchTextFields(control,[{path:'/payload/config/fontStyles/graphTitle/fontSize',
        baseline:'12pt',value:(next.runs[0].properties.get(9)/1000)+'pt'}]).after:codec.replaceTextStyle(control,record.offset,next).after;
      if(ownerProbes){const owner=binary.parseOuter(raw).nodes.get(record.offset).parent;
        new DataView(raw.buffer,raw.byteOffset,raw.byteLength).setUint16(owner.start+2,Number(spec.slice(6)),true);}
      const candidate=await Zip.loadAsync(bytes);candidate.file(member,raw);
      const name=seed+'-'+spec,file=path.join(OUT,name+'.prism');
      await fs.writeFile(file,await candidate.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
      cases.push({name,spec,seed,file,source,sourceHash:hash(bytes),graphId,member,
        requestedRuns:next.runs.map(run=>({start:run.start,properties:Object.fromEntries(run.properties)})),font:{id:font.id,name:font.name}});
    }
    sourceHashes.push({source,sha256:hash(bytes)});
  }
  if(!cases.length)throw Error('No text probes selected');
  await fs.writeFile(path.join(OUT,'prepared.json'),JSON.stringify({cases,sourceHashes},null,2));
  if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({cases:cases.length,output:OUT}));return;}
  const commands=[],images=[],pdfs=[];
  for(const item of cases){
    const saved=path.join(OUT,item.name+'-resaved.prism');
    for(const stage of ['opened','reopened']){
      const png=path.join(OUT,item.name+'-'+stage+'.png'),pdf=path.join(OUT,item.name+'-'+stage+'.pdf');images.push(png);pdfs.push(pdf);
      commands.push('Open '+quote(stage==='opened'?item.file:saved),'GoTo G, 1','ExportPNG '+quote(png)+' 100','ExportPDF '+quote(pdf));
      if(stage==='opened')commands.push('Save '+quote(saved));commands.push('Close');
    }
  }
  const native=await runNative(commands,'text-styles',OUT),paint=await pixels(images);
  const program=[
    'import sys,json,pymupdf','out={}',
    'for p in sys.argv[1:]:',' d=pymupdf.open(p); lines=[]',
    ' for page in d:',"  for b in page.get_text('dict')['blocks']:","   for line in b.get('lines',[]):",
    "    spans=[{k:s[k] for k in ['text','font','size','flags','color','bbox']} for s in line['spans']]",
    "    if 'Decoded' in ''.join(s['text'] for s in spans): lines.append(spans)",' out[p]=lines','print(json.dumps(out))'].join('\n');
  const text=JSON.parse(execFileSync('python',['-c',program,...pdfs],{encoding:'utf8',maxBuffer:4*1024*1024}));
  const observations=[];
  for(const item of cases){
    const saved=await Zip.loadAsync(await fs.readFile(path.join(OUT,item.name+'-resaved.prism')));
    const raw=await saved.file(item.member).async('uint8array'),outer=binary.parseOuter(raw);
    // Style conflicts must not hide the raw text record from this oracle.
    const payload=outer.records.find(record=>[0x002c,0x102c].includes(record.type)
      &&Buffer.from(raw.subarray(record.start,record.start+record.size)).toString('utf8')===TITLE);
    const record=payload&&outer.records[outer.records.indexOf(payload)+1],style=record&&binary.parseTextStyle(raw,record);
    const owner=record&&outer.nodes.get(record.offset)?.parent;
    const png=stage=>paint[path.join(OUT,item.name+'-'+stage+'.png')],pdf=stage=>text[path.join(OUT,item.name+'-'+stage+'.pdf')];
    const mixedFontEffective=item.spec!=='mixed-inheritance'||pdf('opened').flat().some(span=>span.font.startsWith('Corbel'));
    observations.push({...item,savedRuns:style?.runs.map(run=>({start:run.start,properties:Object.fromEntries(run.properties)})),
      savedOwnerRunCount:owner?.size===18?new DataView(raw.buffer,raw.byteOffset,raw.byteLength).getUint16(owner.start+2,true):null,
      parsedTitle:binary.extractTexts(outer).texts.find(text=>text.role==='title')||null,
      pdfOpened:pdf('opened'),pdfReopened:pdf('reopened'),
      renderedReopen:JSON.stringify([png('opened').size,png('opened').pixelHash])===JSON.stringify([png('reopened').size,png('reopened').pixelHash]),
      pdfTextReopen:JSON.stringify(pdf('opened'))===JSON.stringify(pdf('reopened')),mixedFontEffective,
      rawDataUnchanged:await dataUnchanged(await Zip.loadAsync(await fs.readFile(item.source)),saved),
      sourceUnchanged:hash(await fs.readFile(item.source))===item.sourceHash});
  }
  const report={native,observations,scope:'Native PDF fonts and point sizes, record retention and pixel-identical reopen; tested profiles only. No new public edit permission.',
    exportReference:'https://www.graphpad.com/guides/prism/latest/user-guide/exporting_a_graph_or_layout.htm',
    exportScope:'ExportPDF verified on the installed Prism; ExportSVG from the newer guide was rejected by this installation.'};
  await fs.writeFile(path.join(OUT,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({cases:observations.length,passedPreservation:observations.every(row=>row.renderedReopen&&row.rawDataUnchanged&&row.sourceUnchanged),
    casesSummary:observations.map(row=>({seed:row.seed,spec:row.spec,pdf:row.pdfOpened,reopened:row.renderedReopen})),output:OUT}));
  if(observations.some(row=>!row.sourceUnchanged||!row.rawDataUnchanged||!row.renderedReopen||!row.pdfOpened.length||!row.mixedFontEffective))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
