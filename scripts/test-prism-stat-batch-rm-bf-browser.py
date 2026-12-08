"""Actual native Prism import + complete shared Box model in real Chromium.

Validates parameter-only source-binding and paired/reference comparison counts.
This is NOT a full mounted Box UI, two-tab, or .graph reopen certification.
"""
import json
import math
from pathlib import Path
import sys
import zipfile
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
if len(sys.argv)!=2:
    sys.exit('Usage: python scripts/test-prism-stat-batch-rm-bf-browser.py ATLAS_ROOT')
ATLAS=Path(sys.argv[1])
CASES=(
    ('recipe-one-way-repeated-measures-anova-glm','REPEATED_MEASURES_ANOVA',
     'repeatedMeasuresGlmAnovaModel','pairedDunnett'),
    ('recipe-one-way-brown-forsythe-anova-none','BROWN_FORSYTHE_ANOVA',
     'brownForsytheAnovaModel','dunnettT3Reference')
)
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
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',
                              args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.set_content('<input type="file" id="prism-file">',wait_until='domcontentloaded')
    for filename in SCRIPTS:
        page.add_script_tag(content=(ROOT/filename).read_text(encoding='utf-8-sig'))
    for name,design,model_name,post_hoc in CASES:
        file=ATLAS/'variants'/name/'project.prism'
        with zipfile.ZipFile(file) as archive:
            matches=[item for item in archive.namelist()
                     if item.startswith('analyses/') and item.endswith('/parameters.json')
                     and json.loads(archive.read(item))['content'].get('experimentalDesign')==design]
            assert len(matches)==1,(name,matches)
            uid=matches[0].split('/')[1]
            sheet=json.loads(archive.read(f'analyses/{uid}/sheet.json'))
            results=json.loads(archive.read(f'analyses/{uid}/results.json'))['content'][model_name]
            reference=(results['anovaTable']['colFactor']['fTest'] if design=='REPEATED_MEASURES_ANOVA'
                       else results['anovaBrownForsytheTest'])
            expected_f=reference['f'] if design=='REPEATED_MEASURES_ANOVA' else reference['F']
            native_tests=[sub['value'] for top in results['multipleComparisons']['tests'].values()
                          for sub in top['value'].values()]
            assert len(native_tests)==3
        page.locator('#prism-file').set_input_files(str(file))
        got=page.evaluate('''async ({sourceId,analysisId}) => {
          const imported=await Shared.tableImport.openFile({
            files:[document.getElementById('prism-file').files[0]],dataset:{}
          },{prismTableId:sourceId,prismAnalysisId:analysisId,
             suppressPrismBatch:true,onRows:rows=>({rows}),
             onError:error=>{throw error;}});
          const definition=imported.prismPreferredAnalysis;
          const cols=definition.sourceColumnIndexes;
          const selection=cols.map((col,index)=>({
            index:col,label:imported.rows[0][col],
            values:imported.rows.slice(1).filter(row=>row[col]!=null&&String(row[col]).trim()!=='').map(row=>Number(row[col])),
            rowIndices:imported.rows.slice(1).flatMap((row,r)=>row[col]==null||String(row[col]).trim()===''?[]:[r+1])
          }));
          const model=Shared.boxStatsModel.computeBoxStatsModel({
            mode:'single',selection,...definition.settings
          });
          return {status:definition.status,ok:model.ok,message:model.message,
            settings:definition.settings,F:model.overall?.F,p:model.overall?.p,
            correction:model.overall?.primaryCorrection,
            pairs:model.pairs.map(({df,stat,adjP,ciLow,ciHigh})=>({df,stat,adjP,ciLow,ciHigh})),
            ciType:model.effectiveAnalysisSpec?.ciType,
            familySize:model.effectiveAnalysisSpec?.correctionFamilySize,
            nativeResultValuesAbsent:!Object.hasOwn(definition.nativeDescriptor||{},'results')};
        }''',{'sourceId':sheet['inputSheets'][0]['uid'],'analysisId':uid})
        assert not errors,errors
        assert got['status']=='supported' and got['ok'] and got['nativeResultValuesAbsent'],(name,got)
        assert got['settings']['statsPostHoc']==post_hoc
        assert got['familySize']==3 and got['ciType']=='simultaneous'
        assert len(got['pairs'])==3
        assert math.isclose(got['F'],expected_f,rel_tol=2e-10),got
        assert math.isclose(got['p'],reference['pValue']['value'],rel_tol=2e-10,abs_tol=1e-21),got
        if design=='REPEATED_MEASURES_ANOVA':
            assert got['correction']=='greenhouse-geisser'
        for actual,native in zip(got['pairs'],native_tests):
            assert math.isclose(abs(actual['stat']),native['statistic'],rel_tol=1e-10)
            assert math.isclose(actual['df'],native['df'],rel_tol=1e-10)
            assert math.isfinite(actual['adjP'])
            if design=='REPEATED_MEASURES_ANOVA':
                assert abs(actual['adjP']-native['pValueAdjusted']['value'])<8e-11
                assert abs(actual['ciLow']-native['meansDifferenceCI']['lower'])<4e-5
            else:
                assert abs(actual['adjP']-native['pValueAdjusted']['value'])<2e-6
                assert abs(actual['ciLow']-native['meansDifferenceCI']['lower'])<0.03
        print(f'PASS Chromium {name}: native source+parameters to Graphitix {post_hoc}, 3 comparisons; no saved results imported')
    browser.close()
