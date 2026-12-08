'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

const fixture = path.join(__dirname,
  '../../__tests__/fixtures/prism-binary/v10/controlled/sparse-vacant-y-slots.pzfx');

test('PZFX vacant Y slots retain physical source identity without inventing a native graph', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  const imported = await page.evaluate(async encoded => {
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const file = new File([bytes], 'sparse-vacant-y-slots.pzfx');
    const read = async opts => {
      const failures = [];
      const result = await Shared.tableImport.openFile({ files: [file], dataset: {} }, {
        prismTableId: 'Table4', suppressPrismBatch: true, renameTab: false,
        onRows: rows => ({ importedRows: rows }),
        onError: (error, message) => failures.push(message + ': ' + error?.message),
        ...opts
      });
      return { result, failures };
    };
    const inspected = await read({inspectPrismOnly:true});
    const rejected = await read({prismGraphId:'pzfx-template:0:graph:0'});
    const source = await read({prismTableOnly:true});
    return {
      inspectionErrors:inspected.failures,
      view:inspected.result?.prismImportViews.find(v=>v.graphId==='pzfx-template:0:graph:0'),
      inventory:inspected.result?.prismNativeGraphInventory[0],
      rejected:rejected.result===null, rejection:rejected.failures,
      sourceErrors:source.failures, rows:source.result?.importedRows,
      binding:source.result?.prismSourceBinding
    };
  }, fs.readFileSync(fixture).toString('base64'));

  expect(imported.inspectionErrors).toEqual([]);
  expect(imported.view).toMatchObject({
    tableId:'Table4',graphDataSetIds:['Table4:Y3'],viewDataSetIds:['Table4:Y3'],
    prismMeta:{supported:false,unsupportedReason:expect.stringMatching(/no verified source-backed plot records/)}
  });
  expect(imported.inventory).toMatchObject({sourceStatus:'source',inputDatasetUids:['Table4:Y3'],plotIds:[]});
  expect(imported.rejected).toBe(true);
  expect(imported.rejection).toEqual([expect.stringMatching(/no verified source-backed plot records/)]);
  expect(imported.sourceErrors).toEqual([]);
  expect(imported.binding).toMatchObject({sourceTableOnly:true,graphId:'',
    datasetIds:['Table4:Y1','Table4:Y2','Table4:Y3'],xDatasetId:'Table4:x'});
  expect(imported.binding.sourceCellMap.sourceColumns.map(c=>[c.datasetUid,c.physicalColumn])).toEqual([
    ['Table4:x',0],['Table4:Y1',1],['Table4:Y2',2],['Table4:Y3',3]
  ]);
  expect(imported.rows).toEqual([
    ['Labels','X','Series 1','Series 2','Series 3'],
    ['','1','','','4.5'],['','2','','','7.75'],['','3','','','-1']
  ]);
  expect(errors).toEqual([]);
});
