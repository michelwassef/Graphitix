# Browser source contract; full application UI/Graphitix archive E4 is separately gated.
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
ROOT=Path(__file__).resolve().parents[1]
if len(sys.argv) != 2:
 print('Usage: python scripts/test-prism-row-statistics-recipe-browser.py PATH_TO_EXTRACTED_ATLAS', file=sys.stderr)
 sys.exit(2)
SOURCE=Path(sys.argv[1])/'seeds/portfolio-rainbow-scatter/baseline.prism'
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page(); errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<input type="file" id="original"/>',wait_until='domcontentloaded')
 for f in ['libs/jszip.min.js','libs/pako.min.js','libs/jstat.min.js','js/shared/graphArchive.js','js/shared/hotFilterModel.js','js/shared/hotUiStateAdapter.js','js/shared/hot.js','js/shared/stats.js','js/shared/boxStatsModel.js','js/shared/dataViewPersistence.js','js/shared/dataTransforms.js','js/shared/dataViews.js','js/shared/projectNotes.js','js/shared/prismSourceModel.js','js/shared/prismBinary.js','js/shared/linkedDatasets.js','js/shared/prismAnalyses.js','js/shared/tableImport.js']:
  page.add_script_tag(content=(ROOT/f).read_text(encoding='utf-8-sig'))
 page.locator('#original').set_input_files(str(SOURCE))
 result=page.evaluate('''async () => {
    const errors=[];
    const r=await Shared.tableImport.openFile({files:[document.getElementById('original').files[0]],dataset:{}}, {
      prismAnalysisId:'7275B861-B4CB-4BA1-A973-F5556951DA9E',suppressPrismBatch:true,onRows:rows=>({rows}),onError:err=>errors.push(String(err))
    });
    if(!r) return {errors, nil:true};
    const mapped=r.prismPreferredAnalysis;
    const raw=r.rows.map(row=>row.slice());
    while(raw.length < 100) raw.push(Array(raw[0].length).fill(''));
    const recipe=Shared.prismAnalyses.bindRowStatisticsSource(mapped,{
      dataSheetId:mapped.sourceSheetIds[0],datasetIds:mapped.nativeDescriptor.sourceTable.datasetIds,
      sourceCellMap:r.prismMeta.prismSourceMap
    },raw);
    const initial=Shared.dataTransforms.applyTransform(raw,recipe);
    const manager=Shared.dataViews.createManager({componentKey:'box',initialData:raw});
    const saved=manager.publishComputedView({computationKey:'prism:row-statistics:'+mapped.id,
      title:'Row statistics',data:initial.data,sourceViewId:'raw',transformSpec:recipe,
      transformOptions:{},replayable:true,expectedSourceRevision:manager.getView('raw').revision,
      shareExclusions:false,activate:false});
    const edited=raw.map(row=>row.slice()); edited[2][16]=175.5;
    manager.updateActiveData(edited);
    return {errors,mapped:mapped.status,cols:recipe.sourceColumnIndexes,rawRows:raw.length,rows:initial.data,
      recalculated:manager.getView(saved.id).data,recipeKept:manager.getView(saved.id).transformSpec.type};
  }''')
 assert not errors, errors
 assert not result['errors'], result['errors']
 assert result['mapped']=='supported' and result['rawRows']==100,result
 assert result['cols']==[16,12,8,4,0],result
 assert result['rows'][1][1]==343.6,result
 assert result['recalculated'][1][1]==348.7,result
 assert result['recipeKept']=='rowStatistics',result
 print('PASS Chromium native prism source import, UUID sample binding, existing Box math, DataViews live source replay',flush=True)
 browser.close()
