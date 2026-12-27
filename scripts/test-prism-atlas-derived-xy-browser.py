#!/usr/bin/env python3
"""Real Chromium acceptance: Prism-derived graphs bind to computed primary data.

Uses independently authored Prism source bytes; never imports saved fit results.
"""
import argparse
import importlib.util
import json
import math
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location('graphitix_render_harness',
                                             ROOT / 'scripts/test-prism-atlas-rendering-browser.py')
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('atlas', type=Path)
    parser.add_argument('--chromium-path', type=Path, default=Path('/usr/bin/chromium'))
    parser.add_argument('--screenshot', type=Path, default=None, help='Optional diagnostic screenshot')
    args = parser.parse_args()
    # Accept an exact original Prism project as well as the historical atlas folder.
    project = args.atlas if args.atlas.is_file() else args.atlas / 'drug-response' / 'drug-response.prism'
    assert project.is_file(), str(project)
    # Prism's saved results are independent test oracles only. The application
    # receives the original .prism bytes; none of these values are injected.
    oracle = {}
    with zipfile.ZipFile(project) as native:
        for name in native.namelist():
            if not name.startswith('analyses/') or not name.endswith('/results.json'):
                continue
            result = json.loads(native.read(name))
            if result.get('$id') != 'analyses/nonlinear_regression/results.schema.json':
                continue
            for model in result.get('content', {}).get('models', {}).values():
                estimate = model['value']
                oracle[model['id']['col']['title'].strip()] = {
                    'parameters': {name: next(iter(estimate['parameters'][name].values()))['value']['estimate']
                                   for name in ('Bottom', 'Top', 'LogEC50', 'HillSlope')},
                    'sse': next(iter(estimate['goodnessOfFit']['ss'].values()))['value']
                }
    assert len(oracle) == 2
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True,
            executable_path=str(args.chromium_path) if args.chromium_path.is_file() else None,
            args=['--no-sandbox', '--disable-dev-shm-usage'])
        page = browser.new_page(viewport={'width': 1550, 'height': 1000})
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('dialog', lambda dialog: dialog.accept())
        try:
            page.set_content(HARNESS.build_inline_application(ROOT),
                             wait_until='domcontentloaded', timeout=60000)
            for name in ('libs/jszip.min.js', 'libs/pako.min.js',
                         'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                         'js/shared/scatterLabelModel.js',
                         'js/shared/scatterDensityModel.js',
                         'js/shared/scatterLowessModel.js',
                         'js/components/scatter.js'):
                page.add_script_tag(content=(ROOT / name).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const previous=Main.components.loadComponentBundle;
              Main.components.loadComponentBundle=(type,opts)=>
                Components?.[type] ? Promise.resolve(Components[type]) : previous(type,opts);
            }''')
            page.locator('#welcomeGraphFileInput').set_input_files(str(project.resolve()))
            page.wait_for_function('''() => {
              const tabs=Main.session.workspaceState.tabs.filter(t=>t.type==='scatter');
              return tabs.length===2 && tabs.every(t=>!!t.datasetId)
                && !Main.session.workspaceState.documentOperation?.active
                && !Main.session.workspaceState.prismImportOperation?.active
                && tabs.some(t=>t.dataBindings?.[0]?.computed?.kind==='transform');
            }''', timeout=60000)
            result = page.evaluate('''async () => {
              const delay=t=>new Promise(resolve=>setTimeout(resolve,t));
              const tabs=Main.session.workspaceState.tabs.filter(t=>t.type==='scatter');
              const derived=tabs.find(t=>t.dataBindings?.[0]?.computed);
              const source=tabs.find(t=>t.id!==derived.id);
              if(!source || source.datasetId!==derived.datasetId)
                throw Error('Canonical source identity is not shared');
              const binding=derived.dataBindings[0].computed;
              if(binding.version!==3 || binding.stages.length!==1 || binding.stages[0].transformSpec.type!=='log' || binding.stages[0].transformSpec.base!==10)
                throw Error('Computed primary recipe mismatch');
              Main.tabs.activateTab(derived.id,{reason:'computed-primary-check'});
              await delay(900);
              let hot=Components.scatter.__getActiveHot();
              let manager=hot?.__scatterDataViewsManager;
              const initial=manager?.getViews();
              if(!initial || initial[0]?.title!=='log10(X)' || initial[0]?.readOnly!==true
                || initial.some(view=>view.title==='Raw')
                || initial.some(view=>view.computationKey?.startsWith('prism:transform:')))
                throw Error('Derived workspace contains duplicate Raw/transform views: '+JSON.stringify(initial));
              if(!hot.__dataViewsReadOnly || hot.setDataAtCell(1,1,999,'edit')!==false)
                throw Error('Primary computed grid must reject edits');
              const captureAppearance=()=>{
                const svg=document.querySelector('#scatterPlot svg');
                if(!svg) throw Error('Active Scatter SVG missing');
                const series={};
                for(const element of svg.querySelectorAll('[data-plot-point]')){
                  const interaction=JSON.parse(element.getAttribute('data-scatter-point-interaction')||'{}');
                  const label=interaction.series || interaction.label;
                  if(label && !series[label]){
                    series[label]={shape:element.tagName.toLowerCase(),
                      fill:element.getAttribute('fill'), stroke:element.getAttribute('stroke')};
                  }
                }
                const curves=Object.fromEntries([...svg.querySelectorAll('[data-scatter-overlay="trend"]')]
                  .map(element=>[element.getAttribute('data-series'),element.getAttribute('stroke')]));
                return {series,curves};
              };
              const readPowerTicks=()=>[...document.querySelectorAll('#scatterPlot svg text')]
                .map(element=>(window.Shared?.chartStyle?.readMathText?.(element) ?? element.textContent).trim())
                .filter(label=>/^10[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+$/.test(label));
              const initialPowerTicks=readPowerTicks();
              const initialAppearance=captureAppearance();
              const firstOwner=Main.session.workspaceState.tabs.find(t=>t.id===derived.id);
              const initialFit=firstOwner?.payload?.config?.stats?.precomputedStats?.groupedSeriesStats?.map(s=>({
                label:s.label, parameters:s.stats?.regression?.summary?.parameters,
                sse:s.stats?.regression?.metrics?.sse
              }))||[];
              const fitRecipe=firstOwner?.payload?.config?.prismFitRecipe||null;
              const initialCurves=document.querySelectorAll('[data-scatter-overlay="trend"]').length;
              const initialBands=document.querySelectorAll('[data-scatter-overlay="confidence"]').length;
              const firstX=Number(initial[0].data[1][1]);
              const yBefore=initial[0].data.slice(1,12).map(row=>row.slice(2));
              const idsBefore=initial.filter(v=>v.computationKey?.startsWith('scatter:'))
                .map(v=>({id:v.id,key:v.computationKey}));
              Main.tabs.activateTab(source.id,{reason:'computed-primary-edit-source'});
              await delay(600);
              hot=Components.scatter.__getActiveHot();
              const sourcePlotMarks=document.querySelectorAll('#scatterPlot svg [data-plot-point]').length;
              if(!sourcePlotMarks) throw Error('Canonical source graph did not publish original observations');
              if(hot.__dataViewsReadOnly) throw Error('Canonical source grid is not editable');
              hot.setDataAtCell(1,1,1e-9,'edit');
              Main.tabs.activateTab(derived.id,{reason:'computed-primary-sync'});
              await delay(1000);
              hot=Components.scatter.__getActiveHot();manager=hot.__scatterDataViewsManager;
              const current=manager.getViews();
              const x=Number(current[0].data[1][1]);
              const sameY=JSON.stringify(yBefore)===JSON.stringify(current[0].data.slice(1,12).map(row=>row.slice(2)));
              const diagnostics=current.filter(v=>v.computationKey?.startsWith('scatter:'));
              const keys=diagnostics.map(v=>v.computationKey);
              const unique=keys.length===new Set(keys).size;
              const originalIdsStillPresent=idsBefore.every(x=>diagnostics.some(v=>v.id===x.id&&v.computationKey===x.key));
              Main.tabs.activateTab(source.id,{reason:'computed-primary-edit-source-y'});
              await delay(550);
              const sourceHot=Components.scatter.__getActiveHot();
              if(sourceHot.__dataViewsReadOnly) throw Error('Original Y observations became read-only');
              sourceHot.setDataAtCell(1,2,7,'edit');
              Main.tabs.activateTab(derived.id,{reason:'computed-primary-after-y'});
              await delay(900);
              const updatedY=Number(Components.scatter.__getActiveHot().__scatterDataViewsManager.getView('raw').data[1][2]);
              const ctx=Main.tabs.getSessionActionsContext();
              const checkpoint=await Main.sessionActions.createDocumentCheckpoint(ctx,{
                scope:'workspace', reason:'computed-primary-e4', snapshotKind:'archive-save',
                policyMode:'manual-save',captureRenderCacheBeforeSnapshot:true
              });
              const archive=await Main.sessionActions.serializeDocumentCheckpoint(ctx,checkpoint,{useWorker:false});
              const parsed=await Shared.graphArchive.parseArchiveBuffer(await archive.arrayBuffer(),
                {fileName:'computed-primary.graph'});
              const saved=parsed.session.tabs.find(t=>t.dataBindings?.[0]?.computed);
              const savedPrimary=saved?.payload?.dataViews?.views?.[0];
              const opened=await Main.sessionActions.applyArchiveBlob(ctx,archive,{
                fileName:'computed-primary.graph', loadMode:'replace'
              });
              const restored=Main.session.workspaceState.tabs.find(t=>t.dataBindings?.[0]?.computed);
              Main.tabs.activateTab(restored.id,{reason:'computed-primary-reopen'});
              await delay(1100);
              const reopenedManager=Components.scatter.__getActiveHot().__scatterDataViewsManager;
              const reopenedViews=reopenedManager.getViews();
              const reopenedAppearance=captureAppearance();
              const reopenedPowerTicks=readPowerTicks();
              const reopenedCurves=document.querySelectorAll('[data-scatter-overlay="trend"]').length;
              const reopenedBands=document.querySelectorAll('[data-scatter-overlay="confidence"]').length;
              const reopenedFit=restored?.payload?.config?.stats?.precomputedStats?.groupedSeriesStats?.map(s=>({
                label:s.label,parameters:s.stats?.regression?.summary?.parameters,
                sse:s.stats?.regression?.metrics?.sse
              }))||[];
              return {initialFit,fitRecipe,initialCurves,initialBands,reopenedFit,
                initialAppearance,reopenedAppearance,initialPowerTicks,reopenedPowerTicks,
                reopenedCurves,reopenedBands,firstX,x,sameY,rawSourceId:source.datasetId,derivedSourceId:derived.datasetId,
                firstCount:initial.length,currentCount:current.length,sourcePlotMarks,unique,originalIdsStillPresent,
                residualCount:keys.filter(k=>k==='scatter:residuals').length,
                qqCount:keys.filter(k=>k==='scatter:residual-qq').length,
                savedComputed:!!saved?.dataBindings?.[0]?.computed,
                savedPrimaryTitle:savedPrimary?.title,savedPrimaryReadOnly:savedPrimary?.readOnly,
                savedX:Number(savedPrimary?.data?.[1]?.[1]),savedY:Number(savedPrimary?.data?.[1]?.[2]),updatedY,
                opened:opened?.status||null,
                reopenedX:Number(reopenedViews?.[0]?.data?.[1]?.[1]),reopenedY:Number(reopenedViews?.[0]?.data?.[1]?.[2]),
                reopenedReadOnly:!!Components.scatter.__getActiveHot().__dataViewsReadOnly,
                reopenedCount:reopenedViews.length,
                reopenedTitle:reopenedViews?.[0]?.title,
                rendered:!!document.querySelector('#scatterPlot svg'),
                archiveBytes:archive.size};
            }''')
            expected_appearance = {
                'series': {
                    'No inhibitor': {'shape': 'circle', 'fill': '#7da1d5', 'stroke': '#285291'},
                    'Inhibitor': {'shape': 'rect', 'fill': '#bdde85', 'stroke': '#579125'}
                },
                'curves': {'No inhibitor': '#285291', 'Inhibitor': '#579125'}
            }
            expected_power_ticks = [f'10⁻{exp}' for exp in ('¹⁰', '⁹', '⁸', '⁷', '⁶', '⁵', '⁴', '³')]
            assert result['initialPowerTicks'] == expected_power_ticks, result
            assert result['reopenedPowerTicks'] == expected_power_ticks, result
            assert result['initialAppearance'] == expected_appearance, result
            assert result['reopenedAppearance'] == expected_appearance, result
            assert result['initialCurves'] == result['reopenedCurves'] == 2, result
            assert result['initialBands'] == result['reopenedBands'] == 0, result
            assert result['fitRecipe']['parameterConfidenceMethod'] == 'profile-likelihood', result
            assert len(result['initialFit']) == len(result['reopenedFit']) == 2, result
            for fit in result['initialFit']:
                label = fit['label'].strip()
                assert label in oracle
                reference = oracle[label]
                for prism_name, graph_name in [('Bottom','Bottom'), ('Top','Top'),
                                               ('LogEC50','LogIC50'), ('HillSlope','HillSlope')]:
                    assert math.isclose(fit['parameters'][graph_name],
                        reference['parameters'][prism_name], abs_tol=0.02, rel_tol=0.0001), (label, prism_name, fit, reference)
                assert math.isclose(fit['sse'],reference['sse'],abs_tol=0.02), (label,fit,reference)
            assert any(abs(before['sse']-after['sse']) > 1
                for before,after in zip(result['initialFit'],result['reopenedFit'])), result
            assert math.isclose(result['firstX'], -10, abs_tol=1e-10), result
            assert math.isclose(result['x'], -9, abs_tol=1e-10), result
            assert result['sameY'] and result['unique'] and result['originalIdsStillPresent'], result
            assert result['sourcePlotMarks'] > 0, result
            assert result['updatedY'] == result['savedY'] == result['reopenedY'] == 7, result
            assert result['firstCount'] == result['currentCount'] == result['reopenedCount'] == 3, result
            assert result['residualCount'] == result['qqCount'] == 1, result
            assert result['savedComputed'] and result['savedPrimaryReadOnly'], result
            assert result['savedPrimaryTitle']=='log10(X)', result
            assert math.isclose(result['savedX'], -9, abs_tol=1e-10), result
            assert math.isclose(result['reopenedX'], -9, abs_tol=1e-10), result
            assert result['reopenedReadOnly'] and result['reopenedTitle']=='log10(X)', result
            assert result['opened']=='loaded' and result['rendered'], result
            assert result['archiveBytes']>1000, result
            assert not errors, errors
            if args.screenshot:
                args.screenshot.parent.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(args.screenshot), full_page=False)
            print(json.dumps({'status':'PASS', 'externalPrismFitOracleUsedForComparisonOnly':True, **result}, indent=2))
        finally:
            page.close()
            browser.close()

if __name__ == '__main__':
    main()
