#!/usr/bin/env python3
"""Real Chromium acceptance of Prism one-phase decay import and owner recomputation.

Native saved Prism numerical results are consulted only by this independent
Python test oracle, never passed to the Graphitix application.
"""
import argparse
import importlib.util
import json
import math
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location('prism_harness', ROOT / 'scripts/test-prism-atlas-rendering-browser.py')
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


def native_oracle(path):
    with zipfile.ZipFile(path) as z:
        names = [name for name in z.namelist() if name.startswith('analyses/') and name.endswith('/results.json')]
        assert len(names) == 1
        model = next(iter(json.loads(z.read(names[0]))['content']['models'].values()))['value']
        return {
            'parameters': {key: next(iter(model['parameters'][key].values()))['value']['estimate']
                           for key in ('Y0', 'Plateau', 'K')},
            'sse': next(iter(model['goodnessOfFit']['ss'].values()))['value']
        }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('atlas', type=Path)
    ap.add_argument('--chromium-path', type=Path, default=Path('/usr/bin/chromium'))
    ap.add_argument('--screenshot', type=Path, default=None)
    args = ap.parse_args()
    project = args.atlas / 'confidence-bands' / 'confidence-bands.prism'
    assert project.is_file(), str(project)
    oracle = native_oracle(project)

    with sync_playwright() as playwright:
        launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        if args.chromium_path.is_file():
            launch['executable_path'] = str(args.chromium_path)
        browser = playwright.chromium.launch(**launch)
        page = browser.new_page(viewport={'width': 1550, 'height': 1000})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('dialog', lambda dialog: dialog.accept())
        try:
            page.set_content(HARNESS.build_inline_application(ROOT),wait_until='domcontentloaded',timeout=60000)
            for name in ('libs/jszip.min.js','libs/pako.min.js',
                         'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                         'js/shared/scatterLabelModel.js','js/shared/scatterDensityModel.js',
                         'js/shared/scatterLowessModel.js','js/components/scatter.js'):
                page.add_script_tag(content=(ROOT/name).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const load=Main.components.loadComponentBundle;
              Main.components.loadComponentBundle=(type,options)=>
                Components?.[type] ? Promise.resolve(Components[type]):load(type,options);
            }''')
            page.locator('#welcomeGraphFileInput').set_input_files(str(project.resolve()))
            ready = '''() => {
              const owner=Main.session.workspaceState.tabs.find(t=>t.type==='scatter');
              const svg=document.querySelector('#scatterPlot svg');
              const fit=owner?.payload?.config?.stats?.precomputedStats?.regression;
              return !Main.session.workspaceState.documentOperation?.active && owner
                && fit?.metrics?.sampleSize===37 && Number.isFinite(fit?.metrics?.sse)
                && fit?.profileLikelihood?.available===true
                && fit.profileLikelihood.parameters.every(p=>p.lowerStatus==='ok'&&p.upperStatus==='ok')
                && svg?.querySelectorAll('[data-plot-point]').length===37
                && svg.querySelectorAll('[data-scatter-overlay="trend"]').length===1
                && svg.querySelectorAll('[data-scatter-overlay="confidence"]').length===1;
            }'''
            print("WAIT READY",flush=True)
            page.wait_for_function(ready,timeout=45000)
            inspect = '''() => {
              const owner=Main.session.workspaceState.tabs.find(t=>t.type==='scatter');
              const svg=document.querySelector('#scatterPlot svg');
              const fit=owner?.payload?.config?.stats?.precomputedStats?.regression;
              const manager=Components.scatter.__getActiveHot()?.__scatterDataViewsManager;
              return {tabId:owner?.id,recipe:owner?.payload?.config?.prismFitRecipe,
                parameterEstimates:fit?.summary?.parameters,sse:fit?.metrics?.sse,
                profile:fit?.profileLikelihood, selectedMethod:document.querySelector('#scatterParameterConfidenceMethod')?.value,
                firstBand:fit?.intervals?.samples?.[0],sampleSize:fit?.metrics?.sampleSize,
                contextVersion:owner?.payload?.config?.stats?.contextVersion,
                lastRunVersion:owner?.payload?.config?.stats?.lastRunVersion,
                observations:svg?.querySelectorAll('[data-plot-point]').length,
                curves:svg?.querySelectorAll('[data-scatter-overlay="trend"]').length,
                bands:svg?.querySelectorAll('[data-scatter-overlay="confidence"]').length,
                rawValues:manager?.getView('raw')?.data?.[1]?.slice(1,4),
                readOnly:!!Components.scatter.__getActiveHot()?.__dataViewsReadOnly,
                results:manager?.getViews()?.map(v=>({id:v.id,key:v.computationKey||null,title:v.title}))};
            }'''
            print("READY INITIAL",flush=True)
            before = page.evaluate(inspect)
            assert page.evaluate("() => Main.session.getActiveTab()?.title") == 'Data 1', \
                'A single native Prism graph must keep its graph title, not the .prism filename'
            assert before['recipe']['modelId']=='onePhaseDecay',before
            assert before['selectedMethod']=='profile-likelihood',before
            assert before['profile']['available'],before
            for name,tol in [('Y0',0.02),('Plateau',0.02),('K',2e-5)]:
                # Each original Prism saved limit is checked in the separate
                # native test; browser checks that the runtime did not lose it.
                entry=next(p for p in before['profile']['parameters'] if p['term']==name)
                assert entry['lowerStatus']==entry['upperStatus']=='ok',entry
                assert entry['lower']<before['parameterEstimates'][name]<entry['upper'],entry
            assert before['sampleSize']==before['observations']==37,before
            assert before['curves']==before['bands']==1,before
            assert list(map(float,before['rawValues']))==[1,6532,7905],before
            assert not before['readOnly'],before
            for name,tol in [('Y0',0.1),('Plateau',0.1),('K',1e-4)]:
                assert math.isclose(before['parameterEstimates'][name],oracle['parameters'][name],abs_tol=tol), (name,before,oracle)
            assert math.isclose(before['sse'],oracle['sse'],abs_tol=0.05), (before,oracle)
            assert math.isclose(before['firstBand']['ciHigh']-before['firstBand']['y'],619.3448925695121,abs_tol=0.1),before
            # The actual source Y value, not a separate displayed mean, is editable.
            print('EDIT',flush=True)
            accepted = page.evaluate('''() => Components.scatter.__getActiveHot().setDataAtCell(1,2,8500,'edit')''')
            assert accepted is not False
            # Wait for completed new computation, not a fixed delay or a redraw.
            page.wait_for_function('''(previous) => {
              const owner=Main.session.workspaceState.tabs.find(t=>t.type==='scatter');
              const st=owner?.payload?.config?.stats;
              return Number(st?.contextVersion)>previous.version
                && st?.lastRunVersion===st?.contextVersion
                && !st?.recomputeRequested
                && Math.abs((st?.precomputedStats?.regression?.metrics?.sse||0)-previous.sse)>1000;
            }''',arg={'version':before['contextVersion'],'sse':before['sse']},timeout=60000)
            print("READY AFTER EDIT",flush=True)
            after=page.evaluate(inspect)
            assert after['profile']['available'],after
            assert after['selectedMethod']=='profile-likelihood',after
            assert after['observations']==37 and after['curves']==after['bands']==1,after
            assert abs(after['profile']['parameters'][0]['lower'] - before['profile']['parameters'][0]['lower'])>0.05,after
            assert list(map(float,after['rawValues']))==[1,8500,7905],after
            assert abs(after['sse']-before['sse'])>1000,after
            # Preserve full owner/session state and the recomputed band in E4.
            print('SAVING',flush=True)
            saved=page.evaluate('''async() => {
              const ctx=Main.tabs.getSessionActionsContext();
              const checkpoint=await Main.sessionActions.createDocumentCheckpoint(ctx,{
                scope:'workspace',reason:'prism-one-phase-e4',snapshotKind:'archive-save',
                policyMode:'manual-save',captureRenderCacheBeforeSnapshot:true
              });
              const archive=await Main.sessionActions.serializeDocumentCheckpoint(ctx,checkpoint,{useWorker:false});
              const parsed=await Shared.graphArchive.parseArchiveBuffer(await archive.arrayBuffer(),{
                fileName:'confidence-bands.graph'
              });
              const payload=parsed.session.tabs.find(t=>t.type==='scatter')?.payload;
              const stored=payload?.config?.stats?.precomputedStats?.regression;
              const opened=await Main.sessionActions.applyArchiveBlob(ctx,archive,{
                fileName:'confidence-bands.graph',loadMode:'replace'
              });
              const owner=Main.session.workspaceState.tabs.find(t=>t.type==='scatter');
              Main.tabs.activateTab(owner.id,{reason:'prism-one-phase-e4-verify'});
              return {bytes:archive.size,opened:opened?.status||null,
                storedSse:stored?.metrics?.sse,storedBand:stored?.intervals?.samples?.[0]||null,
                storedProfile:stored?.profileLikelihood||null,
                storedRecipe:payload?.config?.prismFitRecipe||null};
            }''')
            print("WAIT READY REOPEN",flush=True)
            page.wait_for_function(ready,timeout=45000)
            print("REOPENED",flush=True)
            reopened=page.evaluate(inspect)
            assert saved['bytes']>1000 and saved['opened']=='loaded',saved
            assert saved['storedRecipe']['modelId']=='onePhaseDecay',saved
            assert saved['storedProfile']['available'],saved
            assert math.isclose(saved['storedSse'],after['sse'],abs_tol=0.1),saved
            assert list(map(float,reopened['rawValues']))==[1,8500,7905],reopened
            assert reopened['sampleSize']==reopened['observations']==37,reopened
            assert reopened['curves']==reopened['bands']==1,reopened
            assert reopened['selectedMethod']=='profile-likelihood',reopened
            assert reopened['profile']['available'],reopened
            for old,new in zip(after['profile']['parameters'],reopened['profile']['parameters']):
                assert math.isclose(old['lower'],new['lower'],abs_tol=0.002), (old,new)
                assert math.isclose(old['upper'],new['upper'],abs_tol=0.002), (old,new)
            assert math.isclose(reopened['sse'],after['sse'],abs_tol=0.1),reopened
            assert math.isclose(reopened['firstBand']['ciHigh'],after['firstBand']['ciHigh'],abs_tol=0.1),reopened
            assert not errors,errors
            if args.screenshot:
                args.screenshot.parent.mkdir(parents=True,exist_ok=True)
                page.screenshot(path=str(args.screenshot))
            print(json.dumps({'status':'PASS','prismReferenceSse':oracle['sse'],
                'computedSse':before['sse'],'recomputedAfterEditSse':after['sse'],
                'reopenedSse':reopened['sse'],'observations':37,
                'renderedCurves':1,'renderedConfidenceBands':1,
                'initialConfidenceBandHalfWidth':before['firstBand']['ciHigh']-before['firstBand']['y'],
                'profileLimitsBefore':before['profile']['parameters'],
                'profileLimitsAfterEdit':after['profile']['parameters'],
                'profileLimitsAfterReopen':reopened['profile']['parameters'],
                'sourceEditRecalculated':True,'graphArchiveReopened':True,
                'pageErrors':errors},indent=2))
        finally:
            browser.close()

if __name__=='__main__':
    main()
