'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

// Opt-in authentic ROC project with two single-source curves and a multi-source overlay.
async function main(){
  const filename = process.argv[2];
  assert.ok(filename, 'Supply the authentic native ROC Atlas project');
  const { result, errors } = await inspectFile(filename);
  assert.deepEqual(errors, []);
  const views = result.prismImportViews;
  const recovered = views.filter(view => view.prismMeta?.graphTypeSource === 'verified-native-roc-recomputed');
  assert.equal(recovered.length, 2);
  assert.equal(views.filter(view => view.prismMeta?.supported).length, 5);
  assert.equal(views.filter(view => view.prismMeta?.supported === false
    && /multiple source/i.test(view.prismMeta.unsupportedReason)).length, 1);
  for(const view of recovered){
    assert.equal(view.prismMeta.component, 'roc');
    assert.equal(view.prismMeta.nativeAnalysisUids.length, 1);
    assert.deepEqual(view.sourceTableOwners, view.prismMeta.nativeSourceTableOwners);
    const selected = await inspectFile(filename, { prismTableId: view.tableId, prismGraphId: view.graphId });
    assert.deepEqual(selected.errors, []);
    assert.equal(selected.result.prismMeta.graphTypeSource, 'verified-native-roc-recomputed');
    assert.deepEqual(selected.result.prismMeta.nativeAnalysisUids, view.prismMeta.nativeAnalysisUids);
    assert.equal(selected.result.prismMeta.classLabels.length, 2);
  }
  const bytes = await fs.readFile(filename);
  const target = recovered[0];
  const entry = `analyses/${target.prismMeta.nativeAnalysisUids[0]}/parameters.json`;
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'graphitix-roc-'));
  try{
    for(const [name, mutate] of [
      ['reversed-class-roles', params => {
        const data = params.content.data;
        [data.controlID, data.patientID] = [data.patientID, data.controlID];
      }],
      ['unverified-option', params => { params.content.options.unverifiedOption = true; }]
    ]){
      const zip = await JSZip.loadAsync(bytes);
      const params = JSON.parse(await zip.file(entry).async('string'));
      mutate(params);
      zip.file(entry, JSON.stringify(params));
      const candidate = path.join(temporary, name + '.prism');
      await fs.writeFile(candidate, await zip.generateAsync({ type: 'nodebuffer' }));
      const inspected = await inspectFile(candidate);
      assert.deepEqual(inspected.errors, []);
      const affected = inspected.result.prismImportViews.find(view => view.graphId === target.graphId);
      assert.equal(affected?.prismMeta?.supported, false, name);
      assert.equal(inspected.result.prismImportViews.filter(view =>
        view.prismMeta?.graphTypeSource === 'verified-native-roc-recomputed').length, 1);
    }
  }finally{
    await fs.rm(temporary, { recursive: true, force: true });
  }
  console.log('PASS native ROC graph admission, source ownership, multi-source refusal and two malformed recipe controls');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
