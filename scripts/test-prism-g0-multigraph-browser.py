#!/usr/bin/env python3
"""G0 real-project browser gate for four independent Prism XY regression owners.

This intentionally fails rather than using saved Prism numerical results, sleeping
away a readiness failure, or manufacturing a missing graph from another owner.
"""
import argparse
import importlib.util
import json
from pathlib import Path
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('prism_file', type=Path, help='Native user-e-distances-copie/baseline.prism')
    parser.add_argument('--order', choices=('forward', 'last-first'), default='forward')
    parser.add_argument('--lifecycle', action='store_true', help='Also verify source edit, owner isolation, and .graph reopen')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    spec = importlib.util.spec_from_file_location('prism_render_test', root / 'scripts/test-prism-atlas-rendering-browser.py')
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True,
            executable_path='/usr/bin/chromium', args=['--no-sandbox', '--disable-dev-shm-usage'])
        page = browser.new_page(viewport={'width': 1550, 'height': 960})
        page.on('dialog', lambda dialog: dialog.accept())
        page_errors = []
        page.on('pageerror', lambda exc: page_errors.append(str(exc)))
        try:
            page.set_content(helper.build_inline_application(root), wait_until='domcontentloaded', timeout=60000)
            for rel in ('libs/jszip.min.js', 'libs/pako.min.js',
                        'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                        'js/shared/scatterLabelModel.js', 'js/shared/scatterDensityModel.js',
                        'js/shared/scatterLowessModel.js', 'js/components/scatter.js'):
                page.add_script_tag(content=(root / rel).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
                const load = Main.components.loadComponentBundle;
                Main.components.loadComponentBundle = (type, opts) => Components?.[type]
                    ? Promise.resolve(Components[type]) : load(type, opts);
            }''')
            page.locator('#welcomeGraphFileInput').set_input_files(str(args.prism_file.resolve()))
            page.wait_for_function('''() => Main.session.workspaceState.tabs
                .filter(tab => tab.type === 'scatter' && tab.datasetId).length === 4''', timeout=60000)
            tab_ids = page.evaluate('''() => Main.session.workspaceState.tabs
                .filter(tab => tab.type === 'scatter' && tab.datasetId).map(tab => tab.id)''')
            order = tab_ids if args.order == 'forward' else tab_ids[-1:] + tab_ids[:-1]
            results = []
            for tab_id in order:
                page.evaluate('''id => Main.tabs.activateTab(id, {reason:'g0-e-distances'})''', tab_id)
                try:
                    page.wait_for_function('''id => Main.session.getActiveTab()?.id === id
                        && !!document.querySelector('#scatterPlot svg')''', arg=tab_id, timeout=9000)
                    readiness = True
                except Exception:
                    readiness = False
                results.append(page.evaluate('''id => {
                    const tab = Main.session.workspaceState.tabs.find(t => t.id === id);
                    return {title:tab?.title, sourceUuid:tab?.datasetId,
                        rendered:!!document.querySelector('#scatterPlot svg')
                            && Main.session.getActiveTab()?.id === id,
                        fitModel:document.querySelector('#scatterRegressionMode')?.value,
                        statsRevision:tab?.payload?.config?.stats?.lastRunVersion || 0,
                        computedOLS:!!tab?.payload?.config?.stats?.precomputedStats?.regression,
                        rawRowCount:tab?.payload?.data?.length || 0};
                }''', tab_id))
                if not readiness:
                    break
            report = {'fixture':args.prism_file.name, 'activationOrder':args.order,
                      'tabs':results, 'pageErrors':page_errors}
            print(json.dumps(report, indent=2), flush=True)
            assert len(results) == 4, 'Not all four imported graph owners reached their render gate'
            assert len({tab['sourceUuid'] for tab in results}) == 4, 'Multiple graphs share an unexpected source owner'
            assert all(tab['rendered'] and tab['computedOLS'] and tab['statsRevision'] > 0
                       for tab in results), 'One or more owners did not calculate and render its own regression'
            assert not page_errors, 'Browser threw an exception'
            if args.lifecycle:
                # Inspect only recomputed Graphitix fits, never cached Prism results.
                before = page.evaluate('''() => Main.session.workspaceState.tabs
                    .filter(t=>t.type==='scatter' && t.datasetId).map(t=>({
                      id:t.id, title:t.title, source:t.datasetId,
                      rows:t.payload?.data?.length,
                      version:t.payload?.config?.stats?.lastRunVersion,
                      sse:t.payload?.config?.stats?.precomputedStats?.regression?.metrics?.sse,
                      fitMode:t.payload?.config?.stats?.regressionMode,
                      regression:t.payload?.config?.stats?.precomputedStats?.regression ? true : false
                    }))''')
                assert len(before)==4 and all(t['regression'] for t in before), before
                target = before[0]
                page.evaluate('''id=>Main.tabs.activateTab(id,{reason:'g1-edit-first-owner'})''',target['id'])
                page.wait_for_function('''id=>Main.session.getActiveTab()?.id===id
                    && !!document.querySelector('#scatterPlot svg')''',arg=target['id'],timeout=30000)
                changed=page.evaluate('''() => {
                  const hot=Components.scatter.__getActiveHot();
                  if(!hot?.setDataAtCell || !hot?.__scatterDataViewsManager)
                    throw Error('Source editor unavailable');
                  const raw=hot.__scatterDataViewsManager.getView('raw').data;
                  const row=raw.findIndex((cells,index)=>index>0
                    && Number.isFinite(Number(cells?.[1]))
                    && Number.isFinite(Number(cells?.[2])));
                  if(row<0)throw Error('No valid original observations');
                  const prior=Number(raw[row][2]);
                  const next=prior+Math.max(100,Math.abs(prior)*2);
                  hot.setDataAtCell(row,2,next,'edit');
                  return {row,prior,next};
                }''')
                page.wait_for_function('''({id,baseline})=>{
                  const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
                  const stats=t?.payload?.config?.stats;
                  return stats?.lastRunVersion>baseline
                    && !!stats?.precomputedStats?.regression
                    && stats?.recomputeRequested!==true
                    && (stats?.contextVersion||0)<=stats.lastRunVersion;
                }''',arg={'id':target['id'],'baseline':target['version'] or 0},timeout=45000)
                after_edit=page.evaluate('''() => Main.session.workspaceState.tabs
                  .filter(t=>t.type==='scatter' && t.datasetId).map(t=>({
                    id:t.id, source:t.datasetId,
                    version:t.payload?.config?.stats?.lastRunVersion,
                    sse:t.payload?.config?.stats?.precomputedStats?.regression?.metrics?.sse,
                    computed:!!t.payload?.config?.stats?.precomputedStats?.regression
                  }))''')
                by_id={item['id']:item for item in after_edit}
                assert all(by_id[b['id']]['computed'] for b in before), after_edit
                assert all(by_id[b['id']]['version']==b['version']
                           for b in before if b['id']!=target['id']), (before,after_edit)
                if target['sse'] is not None:
                    assert by_id[target['id']]['sse'] != target['sse'], (before,after_edit)
                # Save and reopen through the application's own checkpoint/archive path.
                archive = page.evaluate('''async () => {
                  const ctx=Main.tabs.getSessionActionsContext();
                  const checkpoint=await Main.sessionActions.createDocumentCheckpoint(ctx,{
                    scope:'workspace',reason:'g1-four-owner-browser',
                    snapshotKind:'archive-save',policyMode:'manual-save',
                    captureRenderCacheBeforeSnapshot:true
                  });
                  const blob=await Main.sessionActions.serializeDocumentCheckpoint(
                    ctx,checkpoint,{useWorker:false});
                  const opened=await Main.sessionActions.applyArchiveBlob(ctx,blob,{
                    fileName:'g1-four-owner.graph',loadMode:'replace'
                  });
                  return {status:opened?.status,bytes:blob.size};
                }''')
                assert archive['status']=='loaded' and archive['bytes']>1000,archive
                page.wait_for_function('''()=>Main.session.workspaceState.tabs
                    .filter(t=>t.type==='scatter' && t.datasetId).length===4''',timeout=45000)
                reloaded=page.evaluate('''()=>Main.session.workspaceState.tabs
                  .filter(t=>t.type==='scatter' && t.datasetId).map(t=>({
                    title:t.title,source:t.datasetId, rows:t.payload?.data?.length,
                    version:t.payload?.config?.stats?.lastRunVersion,
                    sse:t.payload?.config?.stats?.precomputedStats?.regression?.metrics?.sse,
                    fitMode:t.payload?.config?.stats?.regressionMode,
                    id:t.id
                  }))''')
                assert len(reloaded)==4, reloaded
                for previous in before:
                    current=next((entry for entry in reloaded if entry['title']==previous['title']),None)
                    assert current is not None and current['rows']==previous['rows'], (previous,current)
                    assert current['fitMode']==previous['fitMode'], (previous,current)
                    edited_sse=by_id[previous['id']]['sse']
                    if edited_sse is not None:
                        assert current['sse'] is not None and abs(current['sse']-edited_sse)<1e-5*max(1,abs(edited_sse)),(previous,current)
                reopened_first=next(t for t in reloaded if t['title']==target['title'])
                page.evaluate('''id=>Main.tabs.activateTab(id,{reason:'g1-reopen-edited'})''',reopened_first['id'])
                page.wait_for_function('''id=>Main.session.getActiveTab()?.id===id
                    && !!document.querySelector('#scatterPlot svg')''',arg=reopened_first['id'],timeout=45000)
                preserved=page.evaluate('''row=>{
                  const hot=Components.scatter.__getActiveHot();
                  return Number(hot.__scatterDataViewsManager.getView('raw').data[row][2]);
                }''',changed['row'])
                assert abs(preserved-changed['next'])<1e-9*max(1,abs(changed['next'])),(preserved,changed)
                assert not page_errors,page_errors
                print('G1_E4_PASS',json.dumps({'owners':4,'changedObservation':changed,
                  'archiveBytes':archive['bytes'],'reopenParity':True,'tabIsolation':True}),flush=True)
        finally:
            page.close()
            browser.close()


if __name__ == '__main__':
    main()
