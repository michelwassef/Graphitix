#!/usr/bin/env python3
"""Real Chromium smoke for native signed row bars and matched raw-observation connections.

Uses original Atlas Prism archives; reports E2 graph presence and source identity,
not Prism pixel parity or native Prism saveback.
"""
import argparse
import importlib.util
import json
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('atlas', type=Path)
    cli.add_argument('--output', type=Path, default=None)
    cli.add_argument('--fixture', choices=['portfolio-before-after','portfolio-population-pyramid'], default=None)
    cli.add_argument('--lifecycle', action='store_true')
    args = cli.parse_args()
    root = Path(__file__).resolve().parent.parent
    spec = importlib.util.spec_from_file_location('mounted_app', root / 'scripts/test-prism-atlas-rendering-browser.py')
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    results = []
    with sync_playwright() as api:
        browser = api.chromium.launch(headless=True, executable_path='/usr/bin/chromium',
            args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for name in (args.fixture,) if args.fixture else ('portfolio-before-after', 'portfolio-population-pyramid'):
                page = browser.new_page(viewport={'width': 1510, 'height': 940})
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.on('dialog', lambda dialog: dialog.accept())
                try:
                    page.set_content(helper.build_inline_application(root), wait_until='domcontentloaded', timeout=60000)
                    for filename in ('libs/jszip.min.js', 'libs/pako.min.js',
                                     'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                                     'js/components/boxIndexedStylesModel.js', 'js/components/box.js'):
                        page.add_script_tag(content=(root / filename).read_text(encoding='utf-8-sig'))
                    page.evaluate('''() => {
                      const original=Main.components.loadComponentBundle;
                      Main.components.loadComponentBundle=(type, options)=>Components?.[type]
                        ? Promise.resolve(Components[type]) : original(type,options);
                    }''')
                    source = args.atlas / 'seeds' / name / 'baseline.prism'
                    page.locator('#welcomeGraphFileInput').set_input_files(str(source.resolve()))
                    page.wait_for_function('''() => Main.session.getActiveTab()?.type==='box'
                      && !!document.querySelector('#boxPlot svg')''', timeout=65000)
                    page.wait_for_timeout(650)
                    outcome = page.evaluate('''() => {
                      const tab=Main.session.getActiveTab();
                      const plot=document.querySelector('#boxPlot svg');
                      const config=tab.payload?.config||{};
                      const graph=plot?.querySelectorAll('[data-box-point-connections]').length||0;
                      return {id:tab.id, title:tab.title, type:tab.type,
                        graphType:config.graphType, graphFamily:tab.payload?.prismMeta?.graphType,
                        adapter:tab.payload?.prismMeta?.adapter,
                        connectionGroups:config.connectionGroups,
                        connectPointsAcrossDatasets:config.connectPointsAcrossDatasets,
                        plottedConnectionPath:plot?.querySelector('[data-box-point-connections]')?.getAttribute('d')||'',
                        points:plot?.querySelectorAll('[data-individual] circle,[data-individual] path').length||0,
                        rendered:!!plot, shapes:plot?.querySelectorAll('rect,path').length||0,
                        sourceRows:tab.payload?.data?.length||0};
                    }''')
                    if args.output:
                        args.output.mkdir(exist_ok=True, parents=True)
                        page.locator('#boxPlot').screenshot(path=str(args.output / f'{name}.png'), timeout=20000)
                    if name == 'portfolio-before-after':
                        assert outcome['graphType'] == 'strip', outcome
                        assert outcome['connectionGroups'] == [[0, 1], [2, 3], [4, 5]], outcome
                        assert outcome['connectPointsAcrossDatasets'] is True, outcome
                        assert outcome['plottedConnectionPath'].count('M ') == 15, outcome
                        assert outcome['points'] == 30, outcome
                    else:
                        assert outcome['graphType'] == 'bar' and outcome['shapes'] >= 20, outcome
                    if args.lifecycle:
                        snapshot = page.evaluate('''async () => {
                          const ctx=Main.tabs.getSessionActionsContext();
                          const checkpoint=await Main.sessionActions.createDocumentCheckpoint(ctx,{
                            scope:'workspace',reason:'atlas-native-family-browser',
                            snapshotKind:'archive-save',policyMode:'manual-save',
                            captureRenderCacheBeforeSnapshot:true
                          });
                          const blob=await Main.sessionActions.serializeDocumentCheckpoint(
                            ctx,checkpoint,{useWorker:false});
                          const opened=await Main.sessionActions.applyArchiveBlob(ctx,blob,{
                            fileName:'native-family.graph',loadMode:'replace'
                          });
                          return {status:opened?.status,bytes:blob.size};
                        }''')
                        assert snapshot['status'] == 'loaded' and snapshot['bytes'] > 1000, snapshot
                        page.wait_for_function('''() => Main.session.getActiveTab()?.type==='box'
                          && !!document.querySelector('#boxPlot svg')''', timeout=45000)
                        reopened = page.evaluate('''() => {
                          const tab=Main.session.getActiveTab();
                          return {graphType:tab.payload?.config?.graphType,
                            connectionGroups:tab.payload?.config?.connectionGroups,
                            connected:tab.payload?.config?.connectPointsAcrossDatasets,
                            path:document.querySelector('#boxPlot [data-box-point-connections]')?.getAttribute('d')||''};
                        }''')
                        assert reopened['graphType'] == outcome['graphType'], (outcome,reopened)
                        if name == 'portfolio-before-after':
                            assert reopened['connectionGroups'] == outcome['connectionGroups'], reopened
                            assert reopened['connected'] and reopened['path'].count('M ') == 15, reopened
                        outcome['reopened'] = True
                    outcome['fixture'] = name
                    outcome['pageErrors'] = errors
                    assert outcome['rendered'] and not errors, outcome
                    results.append(outcome)
                    print(json.dumps({'fixtureStatus': outcome}), flush=True)
                finally:
                    page.close()
            print(json.dumps({'status': 'PASS', 'tier': 'E2-rendered-not-native-visual-parity',
                'fixtures': results}, indent=2))
        finally:
            browser.close()


if __name__ == '__main__':
    main()
