"""Chromium source/engine contract for authentic one-way Prism analyses.

This exercises the real browser importer and shared statistics engine. It does
not claim full mounted-Box owner controls or fresh-page .graph E4 certification.
"""
from pathlib import Path
import json
import math
import sys
import zipfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
if len(sys.argv) != 2:
    sys.exit('Usage: python scripts/test-prism-stat-batch-anova-browser.py EXTRACTED_ATLAS_ROOT')
ATLAS = Path(sys.argv[1])
CASES = (
    ('portfolio-box-and-whiskers-with-asterisks', '24227936-1E35-4D68-96D7-E27BDF9BEE33'),
    ('user-testnew2', '83492EAC-1A4F-4480-A4D6-D5114DD67966'),
    ('user-dna-methylation-fractions', '8806269E-8FB1-4242-8A10-EA3666DDA70B'),
)
SCRIPTS = (
    'libs/jszip.min.js', 'libs/pako.min.js', 'libs/jstat.min.js',
    'js/shared/graphArchive.js', 'js/shared/hotFilterModel.js',
    'js/shared/hotUiStateAdapter.js', 'js/shared/hot.js', 'js/shared/stats.js',
    'js/shared/boxStatsModel.js', 'js/shared/dataViewPersistence.js',
    'js/shared/dataTransforms.js', 'js/shared/dataViews.js',
    'js/shared/projectNotes.js', 'js/shared/prismSourceModel.js',
    'js/shared/prismBinary.js', 'js/shared/linkedDatasets.js',
    'js/shared/prismAnalyses.js', 'js/shared/tableImport.js',
)

with sync_playwright() as browser_tools:
    browser = browser_tools.chromium.launch(headless=True,
        executable_path='/usr/bin/chromium',
        args=['--no-sandbox', '--disable-dev-shm-usage'])
    page = browser.new_page()
    page_errors = []
    page.on('pageerror', lambda err: page_errors.append(str(err)))
    page.set_content('<input type="file" id="prism-source">', wait_until='domcontentloaded')
    for script in SCRIPTS:
        page.add_script_tag(content=(ROOT / script).read_text(encoding='utf-8-sig'))
    for seed, analysis_id in CASES:
        file_path = ATLAS / 'seeds' / seed / 'baseline.prism'
        with zipfile.ZipFile(file_path) as archive:
            analysis = json.loads(archive.read(f'analyses/{analysis_id}/sheet.json'))
            output = json.loads(archive.read(f'analyses/{analysis_id}/results.json'))['content']
            native = (output.get('ordinaryAnovaModel') or output.get('kruskalWallisTestModel'))
            assert native is not None, seed
            omnibus = native.get('anovaTable', {}).get('colFactor', {}).get('fTest') or native.get('kruskalWallisTest')
            assert omnibus and omnibus['status'] == 'VALID', seed
            expected_stat = omnibus.get('f', omnibus.get('statistic'))
            expected_p = omnibus['pValue']['value']
            expected_pairs = native['multipleComparisons']['comparisonCount']
            input_sheet_id = analysis['inputSheets'][0]['uid']
        page.locator('#prism-source').set_input_files(str(file_path))
        result = page.evaluate('''async ({inputSheetId,analysisId}) => {
          const errors=[];
          const imported=await Shared.tableImport.openFile({
            files:[document.getElementById('prism-source').files[0]], dataset:{}
          },{
            prismTableId:inputSheetId,prismAnalysisId:analysisId,suppressPrismBatch:true,
            onRows:rows=>({rows}),onError:error=>errors.push(String(error))
          });
          if(!imported) return {errors,failed:'Importer returned no data'};
          const def=imported.prismPreferredAnalysis;
          if(!def || def.status!=='supported') return {errors,failed:'Native recipe unsupported'};
          if(!Shared.prismAnalyses.validateImportedBoxInput(def,imported.rows))
            return {errors,failed:'Native data rejected'};
          const selection=def.sourceColumnIndexes.map(index=>{
            const values=[],rowIndices=[];
            imported.rows.forEach((row,r)=>{
              if(r===0)return;
              if(row[index]!=null && String(row[index]).trim()!==''){
                values.push(Number(row[index]));rowIndices.push(r);
              }
            });
            return {index,label:imported.rows[0][index],values,rowIndices};
          });
          const model=Shared.boxStatsModel.computeBoxStatsModel({
            mode:'single', selection,...def.settings,
            statsParametricVariant:def.settings.statsMode==='reference'
              ? def.settings.statsPairwiseParametricVariant
              : def.settings.statsOmnibusParametricVariant,
            statsAlpha:0.05
          });
          return {errors,modelOk:model.ok,message:model.message,
            overall:model.overall && (model.overall.F ?? model.overall.H),
            p:model.overall?.p,comparisonCount:model.pairs.length,
            method:model.report?.analysisSpec?.analysisId,
            nativeNumbersImported:Object.prototype.hasOwnProperty.call(def.nativeDescriptor,'results'),
            sourceUuids:def.datasetIds.length};
        }''', {'inputSheetId': input_sheet_id, 'analysisId': analysis_id})
        assert not page_errors, page_errors
        assert not result['errors'] and result.get('modelOk'), result
        assert not result['nativeNumbersImported'], result
        assert math.isclose(result['overall'], expected_stat, rel_tol=1e-10, abs_tol=1e-9), (seed, result)
        assert math.isclose(result['p'], expected_p, rel_tol=1e-7, abs_tol=1e-10), (seed, result)
        assert result['comparisonCount'] == expected_pairs, (seed, result)
        assert result['method'] in ('oneWayAnova', 'kruskalWallis'), (seed, result)
        print(f'PASS Chromium {seed}: native import, {result["method"]}, {expected_pairs} post-hoc contrasts')
    browser.close()
