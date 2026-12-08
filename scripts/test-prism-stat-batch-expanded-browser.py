"""Chromium source-level contract for broad two-sample and pooled-comparison Prism profiles.

This tests the actual Prism importer + shared statistics calculation, not the
mounted Box UI, multi-tab restore, or fresh-page .graph owner lifecycle.
"""
from pathlib import Path
import json
import math
import sys
import zipfile
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
if len(sys.argv)!=2:
    sys.exit('Usage: python scripts/test-prism-stat-batch-expanded-browser.py ATLAS_ROOT')
ATLAS=Path(sys.argv[1])
CASES=(
 ('recipe-one-tailed-mann-whitney-test','MANN_WHITNEY_TEST','mannWhitneyTestModel','mannWhitneyTest'),
 ('recipe-two-sample-wilcoxon-test','WILCOXON_TEST','wilcoxonTestModel','wilcoxonTest'),
 ('recipe-one-tailed-wilcoxon-test','WILCOXON_TEST','wilcoxonTestModel','wilcoxonTest'),
 ('recipe-two-sample-kolmogorov-smirnov-test','KOLMOGOROV_SMIRNOV_TEST','kolmogorovSmirnovTestModel','kolmogorovSmirnovTest'),
 ('recipe-two-sample-ratio-paired-t-test','RATIO_PAIRED_T_TEST','ratioPairedTTestModel','ratioPairedTTest'),
 ('recipe-posttest-bonferroni-dunn','ORDINARY_ANOVA',None,None),
 ('recipe-posttest-bonferroni-sidak','ORDINARY_ANOVA',None,None),
 ('recipe-posttest-holm-sidak','ORDINARY_ANOVA',None,None),
 ('recipe-posttest-no-correction','ORDINARY_ANOVA',None,None),
 ('recipe-fdr-benjamini-hochberg','ORDINARY_ANOVA',None,None),
 ('recipe-fdr-benjamini-yekutieli','ORDINARY_ANOVA',None,None)
)
SCRIPTS=(
 'libs/jszip.min.js','libs/pako.min.js','libs/jstat.min.js',
 'js/shared/graphArchive.js','js/shared/hotFilterModel.js',
 'js/shared/hotUiStateAdapter.js','js/shared/hot.js','js/shared/stats.js',
 'js/shared/boxStatsModel.js','js/shared/dataViewPersistence.js',
 'js/shared/dataTransforms.js','js/shared/dataViews.js',
 'js/shared/projectNotes.js','js/shared/prismSourceModel.js',
 'js/shared/prismBinary.js','js/shared/linkedDatasets.js',
 'js/shared/prismAnalyses.js','js/shared/tableImport.js')

with sync_playwright() as tools:
    browser=tools.chromium.launch(headless=True,executable_path='/usr/bin/chromium',
        args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.set_content('<input id="prism-source" type="file">',wait_until='domcontentloaded')
    for script in SCRIPTS:
        page.add_script_tag(content=(ROOT/script).read_text(encoding='utf-8-sig'))
    for fixture,design,model_name,test_name in CASES:
        filename=ATLAS/'variants'/fixture/'project.prism'
        with zipfile.ZipFile(filename) as z:
            matches=[name for name in z.namelist()
                if name.startswith('analyses/') and name.endswith('/parameters.json')
                and json.loads(z.read(name))['content'].get('experimentalDesign')==design
                and (design!='MANN_WHITNEY_TEST' or json.loads(z.read(name))['content']['options']['pValueTailType']=='P_VALUE_ONE_TAILED')]
            assert len(matches)==1,(fixture,matches)
            analysis_id=matches[0].split('/')[1]
            sheet=json.loads(z.read(f'analyses/{analysis_id}/sheet.json'))
            assert sheet['isCalculated'],fixture
            result_oracle=json.loads(z.read(f'analyses/{analysis_id}/results.json'))['content']
            source_sheet=sheet['inputSheets'][0]['uid']
            if design=='MANN_WHITNEY_TEST':
                native=result_oracle['mannWhitneyTestModel']['mannWhitneyTest']
                expected_stat=native['U']
                expected_p=native['pValueExact']['value']
                expected_pairs=1
            elif design=='ORDINARY_ANOVA':
                native=result_oracle['ordinaryAnovaModel']
                expected_stat=native['anovaTable']['colFactor']['fTest']['f']
                expected_p=native['anovaTable']['colFactor']['fTest']['pValue']['value']
                expected_pairs=3
            else:
                native=result_oracle[model_name][test_name]
                expected_stat=native.get('t',native.get('D'))
                if design=='WILCOXON_TEST':
                    expected_stat=min(native['positiveRanksSum'],abs(native['negativeRanksSum'])) if \
                        fixture=='recipe-two-sample-wilcoxon-test' else native['positiveRanksSum']
                expected_p=native['pValue']['value']
                expected_pairs=1
        page.locator('#prism-source').set_input_files(str(filename))
        actual=page.evaluate('''async ({sourceSheet,analysisId}) => {
          const failures=[];
          const imported=await Shared.tableImport.openFile({
            files:[document.getElementById('prism-source').files[0]],dataset:{}
          },{
            prismTableId:sourceSheet,prismAnalysisId:analysisId,suppressPrismBatch:true,
            onRows:rows=>({rows}),onError:error=>failures.push(String(error))
          });
          const def=imported?.prismPreferredAnalysis;
          if(!def||def.status!=='supported')return {failures,reason:'unsupported'};
          if(!Shared.prismAnalyses.validateImportedBoxInput(def,imported.rows))
            return {failures,reason:'native source not eligible'};
          const isMulti=def.analysisClass==='ONE_WAY_ANOVA';
          const cols=isMulti?def.sourceColumnIndexes:Shared.prismAnalyses.orderedNativeTwoSampleColumns(def);
          const selection=cols.map(index=>{
            const values=[],rowIndices=[];
            imported.rows.forEach((row,i)=>{
              if(i===0)return;
              const cell=row[index];
              if(cell==null||String(cell).trim()==='')return;
              values.push(Number(cell));rowIndices.push(i);
            });
            return {index,label:imported.rows[0][index],values,rowIndices};
          });
          const model=Shared.boxStatsModel.computeBoxStatsModel({
            mode:'single',selection,...def.settings,
            statsParametricVariant:def.settings.statsPairwiseParametricVariant,
            statsAlpha:0.05
          });
          return {failures,ok:model.ok,message:model.message,
            statistic:isMulti?model.overall?.F:model.pairs?.[0]?.stat,
            p:isMulti?model.overall?.p:model.pairs?.[0]?.rawP,
            count:model.pairs?.length,method:model.pairs?.[0]?.computationMethod,
            ciType:model.effectiveAnalysisSpec?.ciType,
            noPrismResultInput:!Object.prototype.hasOwnProperty.call(def.nativeDescriptor,'results')};
        }''',{'sourceSheet':source_sheet,'analysisId':analysis_id})
        assert not errors,(fixture,errors)
        assert not actual['failures'] and actual.get('ok'),(fixture,actual)
        assert actual['noPrismResultInput'],fixture
        observed_stat=actual['statistic']
        if design=='MANN_WHITNEY_TEST':
            observed_stat=min(observed_stat,36-observed_stat)
        assert math.isclose(observed_stat,expected_stat,rel_tol=1e-10,abs_tol=1e-9),(fixture,actual)
        assert math.isclose(actual['p'],expected_p,rel_tol=1e-9,abs_tol=1e-10),(fixture,actual)
        assert actual['count']==expected_pairs,(fixture,actual)
        if design in ('MANN_WHITNEY_TEST','WILCOXON_TEST','KOLMOGOROV_SMIRNOV_TEST'):
            assert actual['method'].startswith('exact'),(fixture,actual)
        print(f'PASS Chromium {fixture}: native source + independent numerical parity')
    browser.close()
