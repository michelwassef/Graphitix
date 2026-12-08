"""Chromium source-import/owner-engine check for real Prism Friedman+Dunn.

This is E1–E3 source-level only, NOT mounted tab switching or .graph E4.
Prism results are offline oracles, never loaded into app state.
"""
import json
import math
from pathlib import Path
import sys
import zipfile
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
if len(sys.argv)!=2:
    sys.exit('Usage: python scripts/test-prism-stat-batch-friedman-browser.py ATLAS_ROOT')
FIXTURE=Path(sys.argv[1])/'variants'/'recipe-one-way-friedman-test-none'/'project.prism'
SCRIPTS=(
    'libs/jszip.min.js','libs/pako.min.js','libs/jstat.min.js',
    'js/shared/graphArchive.js','js/shared/hotFilterModel.js',
    'js/shared/hotUiStateAdapter.js','js/shared/hot.js','js/shared/stats.js',
    'js/shared/boxStatsModel.js','js/shared/dataViewPersistence.js',
    'js/shared/dataTransforms.js','js/shared/dataViews.js',
    'js/shared/projectNotes.js','js/shared/prismSourceModel.js',
    'js/shared/prismBinary.js','js/shared/linkedDatasets.js',
    'js/shared/prismAnalyses.js','js/shared/tableImport.js'
)
with zipfile.ZipFile(FIXTURE) as archive:
    matches=[name for name in archive.namelist()
             if name.startswith('analyses/') and name.endswith('/parameters.json')
             and json.loads(archive.read(name))['content'].get('experimentalDesign')=='FRIEDMAN_TEST']
    assert len(matches)==1,matches
    uid=matches[0].split('/')[1]
    sheet=json.loads(archive.read(f'analyses/{uid}/sheet.json'))
    native=json.loads(archive.read(f'analyses/{uid}/results.json'))['content']['friedmanTestModel']
    expected_p=native['friedmanTest']['pValueExact']['value']
    expected_q=native['friedmanTest']['statistic']
    expected_adj=[second['value']['pValueAdjusted']['value']
                  for first in native['multipleComparisons']['tests'].values()
                  for second in first['value'].values()]
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(headless=True,executable_path='/usr/bin/chromium',
        args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<input type="file" id="file">',wait_until='domcontentloaded')
    for script in SCRIPTS:
        page.add_script_tag(content=(ROOT/script).read_text(encoding='utf-8-sig'))
    page.locator('#file').set_input_files(str(FIXTURE))
    result=page.evaluate('''async ({sourceId,analysisId}) => {
      const errors=[];
      const imported=await Shared.tableImport.openFile({
        files:[document.getElementById('file').files[0]],dataset:{}
      },{
        prismTableId:sourceId,prismAnalysisId:analysisId,suppressPrismBatch:true,
        onRows:rows=>({rows}),onError:err=>errors.push(String(err))
      });
      const def=imported.prismPreferredAnalysis;
      if(!def || def.status!=='supported') return {errors,reason:'unsupported'};
      if(!Shared.prismAnalyses.validateImportedBoxInput(def,imported.rows))
        return {errors,reason:'invalid-source'};
      const selection=def.sourceColumnIndexes.map(index=>{
        const values=[],rowIndices=[];
        imported.rows.forEach((row,i)=>{
          if(!i)return;
          const cell=row[index];
          if(cell==null||String(cell).trim()==='')return;
          values.push(Number(cell));rowIndices.push(i);
        });
        return {index,label:imported.rows[0][index],values,rowIndices};
      });
      const computed=Shared.boxStatsModel.computeBoxStatsModel({
        mode:'single',selection,...def.settings,statsAlpha:0.05
      });
      return {errors,ok:computed.ok,message:computed.message,
        q:computed.overall?.Q,p:computed.overall?.p,
        calibration:computed.overall?.calibrationMethod,
        test:computed.overall?.method,postHoc:computed.effectivePostHoc,
        adjusted:computed.pairs?.map(pair=>pair.adjP),
        noPrismResults:!Object.hasOwn(def.nativeDescriptor,'results')};
    }''',{'sourceId':sheet['inputSheets'][0]['uid'],'analysisId':uid})
    assert not errors,(errors,result)
    assert not result['errors'] and result.get('ok'),result
    assert result['noPrismResults']
    assert result['calibration']=='exact' and result['test']=='friedman'
    assert result['postHoc']=='friedmanDunn'
    assert math.isclose(result['q'],expected_q,rel_tol=1e-12)
    assert math.isclose(result['p'],expected_p,rel_tol=1e-12)
    assert len(result['adjusted'])==len(expected_adj)==3
    for actual,expected in zip(result['adjusted'],expected_adj):
        assert math.isclose(actual,expected,rel_tol=1e-10,abs_tol=1e-12),(actual,expected)
    print('PASS Chromium actual native Friedman import, exact Q/p, paired Dunn, no imported results')
    browser.close()
