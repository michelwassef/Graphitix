'use strict';
const assert = require('node:assert/strict');
const { createStore } = require('../js/shared/linkedDatasets.js');
const run = async () => {
  const matrix = [['gene','s1','s2'], ['A',1,2], ['B',3,4]];
  const source = {id:'t-box',type:'box',payload:{data:matrix,config:{color:'red'}},isWelcome:false};
  const linked = {id:'t-heatmap',type:'heatmap',payload:{data:matrix.map(row=>row.slice()),config:{color:'blue'}},isWelcome:false};
  const state = {tabs:[source,linked]};
  const store = createStore(state);
  assert.equal(store.datasetCount(),0);
  const initial = store.makeLink(source,linked);
  assert.equal(store.datasetCount(),1);
  assert.equal(initial.data[1][1],1);
  assert.notStrictEqual(initial.data,source.payload.data);
  const result=store.commit({datasetId:source.datasetId,expectedRevision:0,originTabId:source.id,
    changes:[{row:1,col:1,previous:1,value:9},{row:2,col:2,previous:4,value:12}]});
  assert.equal(result.revision,1);
  assert.deepEqual(store.snapshot(source.datasetId).data,[['gene','s1','s2'],['A',9,2],['B',3,12]]);
  assert.equal(source.payload.data[1][1],1,'store must not mutate component data');
  assert.equal(linked.payload.config.color,'blue','style cannot propagate');
  assert.throws(()=>store.commit({datasetId:source.datasetId,expectedRevision:0,originTabId:source.id,
    changes:[{row:1,col:1,value:10}]}),/Stale/);
  assert.throws(()=>store.commit({datasetId:source.datasetId,expectedRevision:1,originTabId:source.id,
    changes:[{row:1,col:1,previous:1,value:10}]}),/stale source/);
  assert.throws(()=>store.commit({datasetId:source.datasetId,expectedRevision:1,originTabId:'other',
    changes:[{row:1,col:1,value:10}]}),/Origin/);
  assert.equal(store.snapshot(source.datasetId).data[1][1],9);
  store.unlink(linked);store.prune();assert.equal(store.datasetCount(),1);
  store.unlink(source);store.prune();assert.equal(store.datasetCount(),0);
  source.datasetId = null; source.linkGroupId = null;
  linked.datasetId = null;linked.linkGroupId = null;
  const store2=createStore(state);store2.makeLink(source,linked);const did=source.datasetId;
  linked.payload.data=[['gene','s1','s2'],['A',1,2],['B',3,4]];
  store2.rebuildFromTabs();assert.equal(store2.get(did).cells.length,3);
  linked.payload.data[2][1]=999;
  assert.throws(()=>store2.rebuildFromTabs(),/conflicting/);

  // Verify archive v5 writes source CSV ONCE, restores per-tab values and
  // retains independent graph config. Existing independent v4 stays supported.
  global.window=global;
  global.JSZip=require('../libs/jszip.min.js');
  global.Shared=global.Shared || {};
  require('../js/shared/graphArchiveSchema.js');
  require('../js/shared/dataViewPersistence.js');
  require('../js/shared/graphArchive.js');
  const id='test-dataset-1';
  const left={title:'Box',type:'box',datasetId:id,linkGroupId:'linked-1',
    payload:{type:'box',data:[['gene','x'],['A',2]],config:{fontSize:12}}};
  const right={title:'Heatmap',type:'heatmap',datasetId:id,linkGroupId:'linked-1',
    payload:{type:'heatmap',data:[['gene','x'],['A',2]],config:{palette:'blue'},
      dataViews:{activeViewId:'derived',views:[{id:'raw',kind:'raw',data:[['gene','x'],['A',2]]},
        {id:'derived',kind:'derived',sourceViewId:'raw',replayable:false,data:[['derived'],[0.9]]}]}}};
  const blob=await global.Shared.graphArchive.buildArchiveBlob({tabs:[left,right],activeIndex:1,
    scope:'workspace',fileName:'linked.graph',useWorker:false});
  const bytes=await blob.arrayBuffer();
  const archive=await global.JSZip.loadAsync(bytes);
  const entries=Object.keys(archive.files);
  const sourceNames=entries.filter(name=>name.startsWith('datasets/')&&name.endsWith('.csv'));
  assert.deepEqual(sourceNames,['datasets/test-dataset-1/data.csv']);
  assert.equal(entries.filter(x=>x.endsWith('/raw/data.csv')).length,0);
  const manifest=JSON.parse(await archive.file('manifest.json').async('string'));
  assert.equal(manifest.version,5);
  assert.equal(manifest.datasets.length,1);
  const parsed=await global.Shared.graphArchive.parseArchiveBuffer(bytes,{fileName:'linked.graph'});
  assert.equal(parsed.session.tabs.length,2);
  assert.deepEqual(parsed.session.tabs[0].payload.data,parsed.session.tabs[1].payload.data);
  assert.equal(parsed.session.tabs[0].datasetId,id);
  assert.equal(parsed.session.tabs[1].linkGroupId,'linked-1');
  assert.equal(parsed.session.tabs[0].payload.config.fontSize,12);
  assert.equal(parsed.session.tabs[1].payload.config.palette,'blue');
  assert.equal(parsed.session.tabs[1].payload.dataViews.activeViewId,'derived');
  assert.equal(parsed.session.tabs[1].payload.dataViews.views[1].data[1][0],0.9);
  const v4=await global.Shared.graphArchive.buildArchiveBlob({tabs:[{title:'Box',type:'box',payload:{type:'box',data:[['x'],[4]]}}],
    scope:'tab',useWorker:false});
  const v4Parsed=await global.Shared.graphArchive.parseArchiveBuffer(await v4.arrayBuffer());
  assert.equal(v4Parsed.manifest.version,4);
  assert.equal(v4Parsed.session.tabs[0].datasetId,null);
  const bad=await global.JSZip.loadAsync(bytes);
  const badManifest=JSON.parse(await bad.file('manifest.json').async('string'));
  badManifest.tabs[1].datasetId='some-other-dataset';
  bad.file('manifest.json',JSON.stringify(badManifest));
  await assert.rejects(global.Shared.graphArchive.parseArchiveBuffer(await (await bad.generateAsync({type:'blob'})).arrayBuffer()),
    /missing shared dataset|Invalid or missing shared dataset/i);
  console.log('PASS: linked dataset transactions, stale-edit guards, archive v5 dedup/reopen, derived view, v4 compatibility and corruption tests.');
};
run().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
