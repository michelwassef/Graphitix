'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root=path.join(__dirname,'..');
const JSZip=require(root+'/libs/jszip.min.js');
global.JSZip=JSZip;global.Shared={};
for(const f of ['prismBinary','prismCapabilities','prismDocument','prismCodec','prismWriter'])require(root+'/js/shared/'+f+'.js');
const S=global.Shared;
(async()=>{
const sourceBytes=new Uint8Array(fs.readFileSync(path.join(root,'__tests__','fixtures','prism-binary','v10','matched-pzfx','individual-baseline-boxplot.prism')));
const zip=await JSZip.loadAsync(sourceBytes);const json=JSON.parse(await zip.file('document.json').async('string'));
const graphId=json.sheets.graphs[0],dataSheetId=json.sheets.data[0];
const graph=await zip.file(`graphs/${graphId}/data.bin`).async('uint8array');
const dataSheet=JSON.parse(await zip.file(`data/sheets/${dataSheetId}/sheet.json`).async('string'));
const graphSheet=JSON.parse(await zip.file(`graphs/${graphId}/sheet.json`).async('string'));
const p=S.prismBinary.parseOuter(graph);
const g=S.prismBinary.extractAxisGeometry(p),a=S.prismBinary.extractAxisThickness(p),r=S.prismBinary.extractAxisRanges(p),f=S.prismBinary.extractAxisTextStyles(p),t=S.prismBinary.extractAxisTickLengths(p),frame=S.prismBinary.extractAxisFrameGrid(p);
const calibration=S.prismCodec.capabilities.axisThickness.importCalibration;
const base={type:'box',data:[[1,2]],config:{xMin:'',xMax:'',yMin:'',yMax:'',showFrame:frame.showFrame,showGrid:frame.gridAxes.y,logScale:false,logBase:'10',axis:{strokeWidth:calibration.intercept+calibration.slope*a.points,prismAxisTargetPx:{x:g.x.cssPixelsAt96Dpi,y:g.y.cssPixelsAt96Dpi},tickInterval:{x:r.x.majorTickInterval,y:r.primaryY.majorTickInterval},tickStart:{x:r.x.tickStart,y:r.primaryY.tickStart},majorTickLength:{x:t.x.lengthPx,y:t.y.lengthPx},notation:{x:'decimal',y:'decimal'}},fontStyles:{xTick:{fontSize:f.x.fontSizePt+'pt',fontWeight:f.x.bold?'700':'400'},yTick:{fontSize:f.y.fontSizePt+'pt',fontWeight:f.y.bold?'700':'400'}}}};
base.config.axis.minorTicks={x:false,y:false};base.config.axis.minorTickSubdivisions={x:4,y:4};base.config.axis.minorTickSpacing={x:'auto',y:'auto'};
const meta={title:'Test',type:'box',uiState:null}, layout={svgBox:{dataset:{cartesianAxisLengthX:String(g.x.cssPixelsAt96Dpi),cartesianAxisLengthY:String(g.y.cssPixelsAt96Dpi),cartesianEnvelopeMaxX:'221'}}};let proof=await S.prismDocument.createSavebackProof(base,layout,meta);proof.prismGraphBinaryHash=await S.prismDocument.sha256(graph);proof.prismAxisThicknessPoints=a.points;
const binding={component:'box',graphId,dataSheetId,tableId:dataSheet.table.uid,datasetIds:dataSheet.table.dataSets,graphDatasetIds:graphSheet.inputDataSets,savebackProof:proof};
const options={sourceBytes,descriptor:{baselineHash:await S.prismDocument.sha256(sourceBytes)},bindings:[{tab:{id:'one',...meta,payload:base,layout},binding}]};
const clone=obj=>JSON.parse(JSON.stringify(obj));
async function check(name,mut,read,expected){const payload=clone(base);mut(payload);options.bindings[0].tab.payload=payload;
const result=await S.prismWriter.preflight(options);
assert.equal(result.available,true,`${name}: ${JSON.stringify(result.changes||result.reason)}`);
assert.equal(result.status,'candidate',`${name}: status ${result.status}`);
const modified=await JSZip.loadAsync(result.candidateBytes,{checkCRC32:true});
for(const name of Object.keys(zip.files)){if(zip.files[name].dir)continue;
 if(name===`graphs/${graphId}/data.bin`) continue;
 assert.deepEqual(await modified.file(name).async('uint8array'),await zip.file(name).async('uint8array'),`${name} altered`);
}
const binary=await modified.file(`graphs/${graphId}/data.bin`).async('uint8array');
const decoded=S.prismBinary.parseOuter(binary);
assert.ok(decoded,`invalid graph binary ${name}`);
if(read)assert.deepEqual(read(decoded),expected,`${name}: incorrect readback`);
console.log('PASS',name);
}

const minor=p=>{
  const native=S.prismBinary.locateAxisMinorTickFields(p,'primaryY');
  assert.equal(native.modeFlags&1,0,'native automatic intervals must be disabled');
  const source=S.prismBinary.locateAxisMinorTickFields(S.prismBinary.parseOuter(graph),'primaryY');
  assert.equal(native.modeFlags&~1,source.modeFlags&~1,'other automatic settings must be preserved');
  return S.prismBinary.extractAxisMinorTicks(p).primaryY;
};
await check('enable four equal ticks',b=>{b.config.axis.minorTicks.y=true},minor,{enabled:true,subdivisions:4,spacing:'equal'});
await check('enable eight logarithmic ticks',b=>{b.config.axis.minorTicks.y=true;b.config.axis.minorTickSubdivisions.y=8;b.config.axis.minorTickSpacing.y='logarithmic'},minor,{enabled:true,subdivisions:8,spacing:'logarithmic'});
const enabled=clone(base);enabled.config.axis.minorTicks.y=true;enabled.config.axis.minorTickSubdivisions.y=8;enabled.config.axis.minorTickSpacing.y='logarithmic';
options.bindings[0].tab.payload=enabled;
const first=await S.prismWriter.preflight(options);
assert.equal(first.available,true,JSON.stringify(first.changes||first.reason));
const proof2=await S.prismDocument.createSavebackProof(enabled,layout,meta);
proof2.prismGraphBinaryHash=await S.prismDocument.sha256(first.patches[0].after);
proof2.prismAxisThicknessPoints=first.patches[0].points;
options.sourceBytes=first.candidateBytes;options.descriptor.baselineHash=first.candidateHash;
options.bindings[0].binding={...binding,savebackProof:proof2};
const off=clone(enabled);off.config.axis.minorTicks.y=false;
options.bindings[0].tab.payload=off;
const second=await S.prismWriter.preflight(options);
assert.equal(second.available,true,JSON.stringify(second.changes||second.reason));
assert.equal(second.status,'candidate');
assert.deepEqual(minor(S.prismBinary.parseOuter(second.patches[0].after)),{enabled:false});
console.log('PASS disable against promoted native baseline');
if(process.env.PRISM_MINOR_CANDIDATE_DIR){
  const dir=process.env.PRISM_MINOR_CANDIDATE_DIR;fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'box-minor-on.prism'),first.candidateBytes);
  fs.writeFileSync(path.join(dir,'box-minor-off.prism'),second.candidateBytes);
}
})().catch(e=>{console.error(e);process.exitCode=1});
