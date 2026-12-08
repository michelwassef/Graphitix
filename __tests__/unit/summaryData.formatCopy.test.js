'use strict';
const assert = require('node:assert/strict');
const summary = require('../../js/shared/summaryData.js');
const format = (center='mean', uncertainty='sd', sampleSize=true) => ({version:1,kind:'summary',center,uncertainty,sampleSize});
const schema = (layout='column', f=format()) => ({layout,datasets:2,format:f,...(['column','grouped'].includes(layout)?{orientation:'rows'}:{}),...(layout==='grouped'?{conditionsPerGroup:1}:{})});
const change = (s,m,f,policy='convert',exclusions) => summary.planSourceEdit(s,m,{kind:'format',source:{...s,format:f},policy,exclusions});

test('statistic rows: mean SD to SEM converts only with usable sample size, retaining titles and N',()=>{
  const s=schema(), m=[['A','B'],[12,20],[4,6],[4,9]], original=m.map(row=>row.slice());
  const result=change(s,m,format('mean','sem'));
  assert.deepEqual(result.matrix,[['A','B'],[12,20],[2,2],[4,9]]);
  assert.deepEqual(change(result.source,result.matrix,format()).matrix,m);
  assert.deepEqual(m,original);
  assert.deepEqual(change(s,m,format('mean','sem'), 'convert',{cells:[[3,0]]}).matrix,[['A','B'],[12,20],['',2],[4,9]]);
  assert.deepEqual(change(s,[['A','B'],[12,20],[4,6],[1,'']],format('mean','sem')).matrix,[['A','B'],[12,20],['',''],[1,'']]);
  assert.deepEqual(change(s,m,format('mean','sem',false)).matrix,[['A','B'],[12,20],[2,2]]);
});

test('changes of meaning require explicit correction; new roles are blank and N is retained',()=>{
  const s=schema(),m=[['A','B'],[12,20],[4,6],[4,9]];
  assert.deepEqual(change(s,m,format('median','sd')).matrix,[['A','B'],['',''],['',''],[4,9]]);
  assert.deepEqual(change(s,m,format('median','sd'),'relabel').matrix,m);
  assert.deepEqual(change(s,m,format('mean','sem'),'relabel').matrix,m);
  assert.deepEqual(change(s,m,format('mean','limits')).matrix,[['A','B'],[12,20],['',''],['',''],[4,9]]);
  assert.deepEqual(change(s,m,format('median','limits'),'relabel').matrix,[['A','B'],[12,20],['',''],['',''],[4,9]]);
  const noN=change(s,m,format('mean','sd',false));
  assert.deepEqual(change(noN.source,noN.matrix,format()).matrix,[['A','B'],[12,20],[4,6],['','']]);
  assert.throws(()=>change(s,m,format('median','sd'),'guess'),/policy/);
});

test('group and XY headers, coordinates, missing cells and role exclusions remap without positional assumptions',()=>{
  const s=schema('grouped'),m=[['A','B'],['Day','Day'],[12,20],[4,6],[4,9]];
  const grouped=change(s,m,format('mean','limits'),'convert',{cells:[[4,1]]});
  assert.deepEqual(grouped.matrix,[['A','B'],['Day','Day'],[12,20],['',''],['',''],[4,9]]);
  assert.deepEqual(grouped.exclusions.cells,[[5,1]]);
  for(const layout of ['xy','xy-labelled']){
    const s=schema(layout),prefix=layout==='xy'?[['X'],[1],[2]]:[['Label','X'],['p',1],['q',2]];
    const m=prefix.map((row,i)=>row.concat(i===0?['A','','','B','','']:i===1?[12,4,4,20,6,9]:[null,0,4,22,4,4]));
    const next=change(s,m,format('mean','limits'),'convert',{cells:[[1,prefix[0].length+5]]});
    assert.deepEqual(next.matrix,prefix.map((row,i)=>row.concat(i===0?['A','','','','B','','','']:i===1?[12,'','',4,20,'','',9]:[null,'','',4,22,'','',4])));
    assert.deepEqual(next.exclusions.cells,[[1,prefix[0].length+7]]);
  }
});

test('format-edit payload retains owner presentation, validates display, and never carries statistical results',()=>{
  const s=schema(),m=[['A','B'],[12,20],[4,6],[4,9]];
  const payload={type:'box',data:m,layout:{width:400},config:{inputData:s,summaryDisplay:{metric:'sem',confidenceLevel:0.99},colors:['red','blue'],stats:{resultsModel:{stale:true}}}};
  const defaults={type:'box',config:{stats:{resultsModel:null}}};
  const next=summary.createFormatEditPayload(payload,format('mean','sem'),'convert',defaults);
  assert.deepEqual(next.config.colors,payload.config.colors);
  assert.deepEqual(next.layout,payload.layout);
  assert.deepEqual(next.config.stats,defaults.config.stats);
  assert.deepEqual(next.config.summaryDisplay,{metric:'entered',confidenceLevel:0.99});
  assert.equal(payload.config.stats.resultsModel.stale,true);
  assert.equal(summary.createFormatEditPayload(payload,format(),'convert',defaults),null);
  assert.throws(()=>summary.createFormatEditPayload({...payload,filters:{columns:{c0:{type:'numeric'}}}},format('mean','sem'),'convert',defaults),/Clear table filters/);
});

test('typed graph publication requires a valid estimate and valid X, not other numeric roles',()=>{
  for(const layout of ['column','grouped','xy','xy-labelled']){
    const s=schema(layout), m=summary.emptySource(s), r=summary.createSourceReader(s);
    const block=r.blocks[0], center=r.roleCoordinate(r.headerRows,block.firstColumn,0), n=r.roleCoordinate(r.headerRows,block.firstColumn,2);
    m[n.row][n.column]=4;
    if(!r.categorical)m[r.headerRows][r.xColumn]=1;
    const payload={data:m,config:{inputData:s}};
    assert.equal(summary.hasRenderablePayload(payload),false);
    m[center.row][center.column]=0;
    assert.equal(summary.hasRenderablePayload(payload),true);
    assert.equal(summary.hasRenderablePayload({...payload,exclusions:{cells:[[center.row,center.column]]}}),false);
    if(!r.categorical){m[r.headerRows][r.xColumn]='';assert.equal(summary.hasRenderablePayload(payload),false);}
  }
});

test('statistic header choices use the table-wide format and expose all admitted roles', () => {
  for(const [center, uncertainties] of Object.entries(summary.formats)) for(const uncertainty of uncertainties) for(const sampleSize of [false,true]){
    const f={version:1,kind:'summary',center,uncertainty,sampleSize};
    const choices=summary.statisticHeaderChoices(f,'center').filter(x=>x!=='separator');
    assert.deepEqual(choices.filter(x=>typeof x.checked==='boolean').map(x=>x.format.center),Object.keys(summary.formats));
    assert.equal(choices.filter(x=>x.checked).length,1);
    const role=uncertainty==='limits'?'lower':'error';
    const errors=summary.statisticHeaderChoices(f,role).filter(x=>x!=='separator');
    assert.deepEqual(errors.filter(x=>typeof x.checked==='boolean').map(x=>x.format.uncertainty),uncertainties);
    assert.equal(errors.filter(x=>x.checked).length,1);
    for(const choice of [...choices,...errors,...summary.statisticHeaderChoices(f,'n')].filter(x=>x!=='separator')) assert.deepEqual(summary.describeFormat(choice.format),choice.format);
    assert.equal(summary.statisticHeaderChoices(f,'n')[0].format.sampleSize,!sampleSize);
    assert.equal(summary.statisticHeaderChoices(f,'x').length,0);
    assert.deepEqual(summary.changeFormat(f,{}),f);
  }
});

test('statistic header roles follow source coordinates and not titles or grid capacity', () => {
  for(const layout of ['column','grouped','xy','xy-labelled']) for(const rowOriented of [false,true]){
    if(rowOriented && layout.startsWith('xy')) continue;
    const s={layout,datasets:4,format:{version:1,kind:'summary',center:'median',uncertainty:'limits',sampleSize:true},...(layout==='grouped'?{conditionsPerGroup:2}:{}),...(rowOriented?{orientation:'rows'}:{})};
    const r=summary.createSourceReader(s), e=summary.createEditorModel(s,summary.emptySource(s));
    for(let row=0;row<r.headerRows+5;row++) assert.deepEqual(e.statisticHeaderRole('row',row),rowOriented?r.roles[row-r.headerRows]||null:null);
    for(let col=0;col<=r.width;col++) assert.deepEqual(e.statisticHeaderRole('column',col),!rowOriented&&col>=r.prefixColumns&&col<r.width?r.roles[(col-r.prefixColumns)%r.blockWidth]:null);
    assert.equal(e.statisticHeaderRole('column',-1),null);
  }
});

test('independent summary grid capacity is not part of its declared design',()=>{
  const s=schema(), m=[['A','B'],[1,2],[0.2,0.5],[10,10]];
  const capacity=summary.editorCapacity(s,m,42,100);
  assert.equal(capacity.matrix.length,4);assert.equal(capacity.matrix[0].length,42);
  assert.deepEqual(summary.projectEditorSource(s,capacity.matrix),{schema:summary.createSourceReader(s).schema,matrix:m});
  capacity.matrix[0][4]='New';capacity.matrix[1][4]=0;
  const next=summary.projectEditorSource(s,capacity.matrix);
  assert.equal(next.schema.datasets,5);assert.equal(next.matrix[1][4],0);
  assert.equal(summary.withEditorSourcePayload({config:{inputData:s}},next.schema,next.matrix).config.inputData.datasets,5);
  assert.throws(()=>summary.withEditorSourcePayload({config:{inputData:s}}, {...next.schema,format:format('median')},next.matrix),/owner transaction/);
  capacity.matrix[0][4]='';capacity.matrix[1][4]='';assert.equal(summary.projectEditorSource(s,capacity.matrix).schema.datasets,2);
});

test('XY and grouped spare capacity expands only in complete source blocks',()=>{
  const xy=schema('xy'), x=summary.editorCapacity(xy,summary.emptySource(xy),12,20);
  assert.equal(x.matrix[0].length,13);assert.equal(x.matrix.length,20);
  x.matrix[1][9]=4;assert.equal(summary.projectEditorSource(xy,x.matrix).schema.datasets,3);
  x.matrix[0][8]='invalid anchor';assert.throws(()=>summary.projectEditorSource(xy,x.matrix),/independent source titles/);
  const g={...schema('grouped'),datasets:4,conditionsPerGroup:2};
  const m=summary.emptySource(g);m[1]=['WT','KO','WT','KO'];
  const capacity=summary.editorCapacity(g,m,9);assert.equal(capacity.matrix[0].length,10);
  capacity.matrix[2][4]=1;const next=summary.projectEditorSource(g,capacity.matrix);
  assert.equal(next.schema.datasets,6);assert.equal(next.matrix.length,5);
  assert.deepEqual([...summary.createSourceReader(next.schema).records(next.matrix)].slice(4).map(r=>r.title),['WT','KO']);
});

test('in-place format edits cannot discard an unconvertible entered uncertainty',()=>{
  const s=schema(), defaults={type:'box',config:{}};
  const payload={type:'box',config:{inputData:s},data:[['A','B'],[1,2],[2,4],[4,'']]};
  assert.equal(summary.hasEnteredValues(s,payload.data),true);
  assert.throws(()=>summary.createFormatEditPayload(payload,format('mean','sem'),'convert',defaults),/valid, included N/);
  assert.throws(()=>summary.createFormatEditPayload(payload,format('median'),'convert',defaults),/cannot be converted/);
  assert.deepEqual(summary.createFormatEditPayload(payload,format('median'),'relabel',defaults).data,payload.data);
  assert.equal(summary.hasEnteredValues(s,summary.emptySource(s)),false);
  assert.equal(summary.hasEnteredValues(s,[['A','B'],['bad',''],['',''],['','']]),true);
});

test('physical SD/SEM conversion uses ordinary moments without changing labels or losing precision silently',()=>{
  const before=format(), after=format('mean','sem');
  const matrix=[['X','A','A','A','B','B','B'],[0,'1','4','4',2,0,9],[1,3,'',null,4,6,9]];
  const converted=summary.convertPhysicalMeanUncertainty(before,after,matrix,1);
  assert.deepEqual(converted,[matrix[0],[0,'1',2,'4',2,0,9],[1,3,'',null,4,2,9]]);
  assert.equal(matrix[1][2],'4');
  for(const n of [null,'',1,2.5,Infinity,'2.00000000000000001']){
    assert.throws(()=>summary.convertPhysicalMeanUncertainty(before,after,[['A','A','A'],[1,2,n]],0),/valid N/);
  }
  assert.throws(()=>summary.convertPhysicalMeanUncertainty(before,after,[['A','A','A'],[1,Number.MIN_VALUE,16]],0),/representable/);
  assert.throws(()=>summary.convertPhysicalMeanUncertainty(after,before,[['A','A','A'],[1,Number.MAX_VALUE,4]],0),/representable/);
  assert.throws(()=>summary.convertPhysicalMeanUncertainty(before,after,[['A','A'],[1,2]],0),/complete role blocks/);
});

test('independent source conversion retains the actually displayed uncertainty',()=>{
  const s=schema(),payload={type:'box',data:[['A','B'],[12,20],[4,6],[4,9]],config:{inputData:s}};
  const next=summary.createFormatEditPayload(payload,format('mean','sem'),'convert',{type:'box',config:{}});
  assert.equal(next.config.summaryDisplay.metric,'sd');
  const back=summary.createFormatEditPayload(next,format(),'convert',{type:'box',config:{}});
  assert.equal(back.config.summaryDisplay.metric,'entered');
  assert.deepEqual(back.data,payload.data);
});
