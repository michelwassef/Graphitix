#!/usr/bin/env python3
"""Real Chromium: Prism 4PL profile results, source propagation and .graph restore.

The statistical oracle is checked by test-prism-atlas-4pl-profile.cjs. This
browser test checks owner isolation and result lifecycle only.
"""
from pathlib import Path
import argparse
import importlib.util
import json
import math
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('h',ROOT/'scripts/test-prism-atlas-rendering-browser.py')
h = importlib.util.module_from_spec(spec); spec.loader.exec_module(h)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('atlas',type=Path)
    parser.add_argument('--chromium-path',type=Path,default=Path('/usr/bin/chromium'))
    args=parser.parse_args()
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,executable_path=str(args.chromium_path),
            args=['--no-sandbox','--disable-dev-shm-usage'])
        page=browser.new_page(viewport={'width':1550,'height':1000})
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('dialog',lambda d:d.accept())
        try:
            page.set_content(h.build_inline_application(ROOT),wait_until='domcontentloaded',timeout=60000)
            for name in ('libs/jszip.min.js','libs/pako.min.js',
                         'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                         'js/shared/scatterLabelModel.js', 'js/shared/scatterDensityModel.js',
                         'js/shared/scatterLowessModel.js','js/components/scatter.js'):
                page.add_script_tag(content=(ROOT/name).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const previous=Main.components.loadComponentBundle;
              Main.components.loadComponentBundle=(type,opts)=>
                Components?.[type] ? Promise.resolve(Components[type]) : previous(type,opts);
            }''')
            page.locator('#welcomeGraphFileInput').set_input_files(str(
                (args.atlas/'drug-response'/'drug-response.prism').resolve()))
            ready='''() => {
                const tabs=Main.session.workspaceState.tabs.filter(t=>t.type==='scatter');
                if(tabs.length!==2 || Main.session.workspaceState.documentOperation?.active)return false;
                const d=tabs.find(t=>t.dataBindings?.[0]?.computed);
                const source=tabs.find(t=>t.id!==d?.id);
                if(!source?.datasetId || source.datasetId!==d.datasetId)return false;
                const stats=d?.payload?.config?.stats?.precomputedStats?.groupedSeriesStats;
                return stats?.length===2 && stats.every(entry=>
                  entry.stats?.regression?.profileLikelihood?.available===true
                  && entry.stats.regression.profileLikelihood.parameters?.length===4);
            }'''
            page.wait_for_function(ready,timeout=60000)
            initial=page.evaluate('''() => {
              const tabs=Main.session.workspaceState.tabs.filter(t=>t.type==='scatter');
              const derived=tabs.find(t=>t.dataBindings?.[0]?.computed);
              const source=tabs.find(t=>t.id!==derived.id);
              const stats=derived.payload.config.stats.precomputedStats.groupedSeriesStats;
              return {source:source.id,derived:derived.id,
                initial:stats.map(s=>({label:s.label,sse:s.stats.regression.metrics.sse,
                  profile:s.stats.regression.profileLikelihood.parameters.map(p=>[p.lower,p.upper])})),
                sourceHasNoProfile:!source.payload?.config?.stats?.precomputedStats?.groupedSeriesStats,
                method:derived.payload.config.stats.fitSpec?.parameterConfidenceMethod,
                recipe:derived.payload.config.prismFitRecipe?.modelId,
                sameDataset:source.datasetId===derived.datasetId};
            }''')
            assert initial['sourceHasNoProfile'] and initial['sameDataset'], initial
            assert initial['method']=='profile-likelihood' and initial['recipe']=='doseResponse4pl', initial
            page.evaluate('''(id) => Main.tabs.activateTab(id,{reason:'4pl-profile-test-source'})''',initial['source'])
            page.wait_for_timeout(500)
            page.evaluate('''() => {
              const hot=Components.scatter.__getActiveHot();
              if(hot.__dataViewsReadOnly)throw Error('Source must remain editable');
              const raw=hot.__scatterDataViewsManager.getActiveView();
              if(Number(raw.data[1][1])!==1e-10 || Number(raw.data[1][2])!==0)
                throw Error('Unexpected original raw XY observations');
              hot.setDataAtCell(1,1,1e-9,'edit');
              hot.setDataAtCell(1,2,7,'edit');
            }''')
            page.evaluate('''(id) => Main.tabs.activateTab(id,{reason:'4pl-profile-test-derived'})''',initial['derived'])
            page.wait_for_function('''(baseline) => {
              const d=Main.session.workspaceState.tabs.find(t=>t.dataBindings?.[0]?.computed);
              const fit=d?.payload?.config?.stats?.precomputedStats?.groupedSeriesStats;
              return fit?.length===2 && fit.every(s=>s.stats?.regression?.profileLikelihood?.available)
                && Math.abs(fit[0].stats.regression.metrics.sse-baseline)>1;
            }''',arg=initial['initial'][0]['sse'],timeout=60000)
            edited=page.evaluate('''() => {
              const derived=Main.session.workspaceState.tabs.find(t=>t.dataBindings?.[0]?.computed);
              const stats=derived.payload.config.stats.precomputedStats.groupedSeriesStats;
              const hot=Components.scatter.__getActiveHot();
              return {profiles:stats.map(s=>({sse:s.stats.regression.metrics.sse,
                intervals:s.stats.regression.profileLikelihood.parameters.map(p=>[p.lower,p.upper])})),
                method:derived.payload.config.stats.fitSpec?.parameterConfidenceMethod,
                readOnly:hot.__dataViewsReadOnly,
                changedY:Number(hot.__scatterDataViewsManager.getView('raw').data[1][2])};
            }''')
            assert edited['readOnly'] and edited['changedY']==7, edited
            assert edited['method']=='profile-likelihood',edited
            assert edited['profiles'][0]['intervals'] != initial['initial'][0]['profile']
            # Owner/archive codepath uses exactly the application's normal save
            # and restore contract; never inject fixture results.
            archive=page.evaluate('''async () => {
              const ctx=Main.tabs.getSessionActionsContext();
              const checkpoint=await Main.sessionActions.createDocumentCheckpoint(ctx,{
                scope:'workspace',reason:'4pl-profile-browser-test',snapshotKind:'archive-save',
                policyMode:'manual-save',captureRenderCacheBeforeSnapshot:true
              });
              const blob=await Main.sessionActions.serializeDocumentCheckpoint(ctx,checkpoint,{useWorker:false});
              const opened=await Main.sessionActions.applyArchiveBlob(ctx,blob,{
                fileName:'4pl-profile.graph',loadMode:'replace'
              });
              return {opened:opened?.status,bytes:blob.size};
            }''')
            assert archive['opened']=='loaded' and archive['bytes']>1000,archive
            page.wait_for_function(ready,timeout=60000)
            reopened=page.evaluate('''() => {
              const tabs=Main.session.workspaceState.tabs.filter(t=>t.type==='scatter');
              const d=tabs.find(t=>t.dataBindings?.[0]?.computed);
              const source=tabs.find(t=>t.id!==d.id);
              const stats=d.payload.config.stats.precomputedStats.groupedSeriesStats;
              return {profiles:stats.map(s=>({sse:s.stats.regression.metrics.sse,
                intervals:s.stats.regression.profileLikelihood.parameters.map(p=>[p.lower,p.upper])})),
                method:d.payload.config.stats.fitSpec?.parameterConfidenceMethod,
                sourceTabId:source.id};
            }''')
            assert reopened['method']=='profile-likelihood',reopened
            page.evaluate('''(id) => Main.tabs.activateTab(id,{reason:'4pl-profile-reopened-source-check'})''',reopened['sourceTabId'])
            page.wait_for_timeout(600)
            source_xy=page.evaluate('''() => Number(
              Components.scatter.__getActiveHot().__scatterDataViewsManager.getView('raw').data[1][2])''')
            source_x=page.evaluate('''() => Number(
              Components.scatter.__getActiveHot().__scatterDataViewsManager.getView('raw').data[1][1])''')
            assert source_xy==7 and source_x==1e-9,(source_x,source_xy,reopened)
            for a,b in zip(edited['profiles'],reopened['profiles']):
                assert math.isclose(a['sse'],b['sse'],abs_tol=0.03),(a,b)
                for pair_a,pair_b in zip(a['intervals'],b['intervals']):
                    for x,y in zip(pair_a,pair_b):
                        assert math.isclose(x,y,abs_tol=0.03,rel_tol=0.00001),(pair_a,pair_b)
            assert not errors,errors
            print(json.dumps({'status':'PASS','series':2,'profileBoundsPerSeries':4,
                'sourceEditRecomputed':True,'ownerIsolation':True,'archiveReload':True,
                'archiveBytes':archive['bytes'],'pageErrors':len(errors)},indent=2))
        finally:
            page.close();browser.close()
if __name__=='__main__':main()
