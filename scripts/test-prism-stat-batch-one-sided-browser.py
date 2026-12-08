"""Chromium source/engine contract for native one-sided Prism t-test fixtures.

Uses genuine calculated Prism values as offline numerical oracles only.
Does not certify mounted Box UI, tab switching, or .graph reopening.
"""
from pathlib import Path
import json
import math
import sys
import zipfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
if len(sys.argv) != 2:
    sys.exit('Usage: python scripts/test-prism-stat-batch-one-sided-browser.py EXTRACTED_ATLAS_ROOT')
ATLAS = Path(sys.argv[1])
CASES = (
    ('recipe-one-tailed-unpaired-t-test', 'UNPAIRED_T_TEST', 'unpairedTTestModel', 'unpairedTTest'),
    ('recipe-one-tailed-welch-t-test', 'WELCH_T_TEST', 'welchTTestModel', 'welchTTest'),
    ('recipe-one-tailed-paired-t-test', 'PAIRED_T_TEST', 'pairedTTestModel', 'pairedTTest'),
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

with sync_playwright() as tools:
    browser = tools.chromium.launch(headless=True, executable_path='/usr/bin/chromium',
                                    args=['--no-sandbox', '--disable-dev-shm-usage'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content('<input type="file" id="prism-source">', wait_until='domcontentloaded')
    for script in SCRIPTS:
        page.add_script_tag(content=(ROOT / script).read_text(encoding='utf-8-sig'))
    for fixture, design, model_name, test_name in CASES:
        prism = ATLAS / 'variants' / fixture / 'project.prism'
        with zipfile.ZipFile(prism) as z:
            matches = [p for p in z.namelist() if p.startswith('analyses/') and p.endswith('/parameters.json')
                       and json.loads(z.read(p))['content'].get('experimentalDesign') == design]
            assert len(matches) == 1, (fixture, matches)
            uid = matches[0].split('/')[1]
            sheet = json.loads(z.read(f'analyses/{uid}/sheet.json'))
            stored = json.loads(z.read(f'analyses/{uid}/results.json'))['content'][model_name]
            oracle = stored[test_name]
            estimate = stored['meanOfDifferences' if design == 'PAIRED_T_TEST' else 'differenceOfMeans']
            ci = estimate['confidenceIntervalOfDifferences' if design == 'PAIRED_T_TEST' else 'confidenceIntervalOfDifference']
            input_sheet = sheet['inputSheets'][0]['uid']
            assert sheet['isCalculated'] and oracle['status'] == 'VALID'
        page.locator('#prism-source').set_input_files(str(prism))
        result = page.evaluate('''async ({sheetId, analysisId}) => {
          const failures=[];
          const imported=await Shared.tableImport.openFile({
            files:[document.querySelector('#prism-source').files[0]],dataset:{}
          },{
            prismTableId:sheetId,prismAnalysisId:analysisId,suppressPrismBatch:true,
            onRows:rows=>({rows}),onError:error=>failures.push(String(error))
          });
          const def=imported?.prismPreferredAnalysis;
          if(!def||def.status!=='supported')return {failures,reason:'unsupported'};
          const matrix=imported.rows;
          if(!Shared.prismAnalyses.validateImportedBoxInput(def,matrix))
            return {failures,reason:'source not valid'};
          const selection=Shared.prismAnalyses.orderedNativeTwoSampleColumns(def).map(index=>{
            const values=[],rowIndices=[];
            matrix.forEach((row,r)=>{
              if(r===0)return;
              if(row[index]!=null && String(row[index]).trim()!==''){
                values.push(Number(row[index]));rowIndices.push(r);
              }
            });
            return {index,label:matrix[0][index],values,rowIndices};
          });
          const model=Shared.boxStatsModel.computeBoxStatsModel({
            mode:'single',selection,...def.settings,
            statsParametricVariant:def.settings.statsPairwiseParametricVariant,statsAlpha:0.05
          });
          const pair=model.pairs?.[0];
          return {failures,ok:model.ok,reason:model.message,
            p:pair?.rawP,t:pair?.stat,df:pair?.df,ciLow:pair?.ciLow,ciHigh:pair?.ciHigh,
            alternative:def.settings.statsAlternative,ciAlternative:def.settings.statsCiAlternative,
            savedNumbersImported:Object.prototype.hasOwnProperty.call(def.nativeDescriptor,'results')};
        }''', {'sheetId':input_sheet, 'analysisId':uid})
        assert not errors and not result['failures'] and result.get('ok'), (fixture,errors,result)
        assert result['alternative'] == 'greater' and result['ciAlternative'] == 'two-sided', result
        assert not result['savedNumbersImported']
        for key,expected in (('p',oracle['pValue']['value']),('t',oracle['t']),('df',oracle['df']),
                             ('ciLow',ci['lower']),('ciHigh',ci['upper'])):
            assert math.isclose(result[key],expected,rel_tol=3e-12,abs_tol=3e-11), (fixture,key,result[key],expected)
        print(f'PASS Chromium {fixture}: directional p + two-sided CI; no saved Prism numerical imports')
    browser.close()
