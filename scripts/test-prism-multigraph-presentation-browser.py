#!/usr/bin/env python3
"""Real Chromium smoke for independent two-Line/six-Box Prism projects.

The Prism files are required as positional arguments and are never embedded in
Graphitix's test fixtures. No Prism application round-trip is claimed.
"""
import argparse
import base64
import importlib.util
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('switching', type=Path)
    parser.add_argument('boxplots', type=Path)
    parser.add_argument('--screenshots', type=Path, default=None)
    parser.add_argument('--only', choices=['box','line'], default=None)
    parser.add_argument('--reopen', action='store_true', help='Verify a fresh-page .graph save/reopen')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    helper_path = root / 'scripts/test-prism-atlas-rendering-browser.py'
    spec = importlib.util.spec_from_file_location('render_helper', helper_path)
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)

    chromium_path = os.environ.get('GRAPHITIX_CHROMIUM_PATH')
    if not chromium_path and Path('/usr/bin/chromium').is_file():
        chromium_path = '/usr/bin/chromium'
    launch_options = {'headless': True}
    if chromium_path:
        launch_options['executable_path'] = chromium_path
    if os.name != 'nt':
        launch_options['args'] = ['--no-sandbox', '--disable-dev-shm-usage']

    with sync_playwright() as api:
        browser = api.chromium.launch(**launch_options)
        try:
            cases = ((args.switching, 'line', 2), (args.boxplots, 'box', 6))
            for prism_file, component, expected in cases:
                if args.only is not None and args.only != component:
                    continue
                page = browser.new_page(viewport={'width': 1650, 'height': 1000})
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.on('dialog', lambda dialog: dialog.accept())
                try:
                    page.set_content(helper.build_inline_application(root),
                                     wait_until='domcontentloaded', timeout=60000)
                    dependencies = [
                        'libs/jszip.min.js', 'libs/pako.min.js',
                        'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                    ]
                    if component == 'box':
                        dependencies.append('js/components/boxIndexedStylesModel.js')
                    dependencies.append(f'js/components/{component}.js')
                    for name in dependencies:
                        page.add_script_tag(content=(root / name).read_text(encoding='utf-8-sig'))
                    page.evaluate('''() => {
                      const original = Main.components.loadComponentBundle;
                      Main.components.loadComponentBundle = (type, options) => Components?.[type]
                        ? Promise.resolve(Components[type]) : original(type, options);
                    }''')
                    page.locator('#welcomeGraphFileInput').set_input_files(str(prism_file.resolve()))
                    page.wait_for_function('''args => (Main.session.workspaceState?.tabs || [])
                      .filter(tab => tab.type === args.component).length === args.count''',
                      arg={'component': component, 'count': expected}, timeout=110000)
                    page.wait_for_function('''args => {
                      const owners=(Main.session.workspaceState?.tabs || [])
                        .filter(tab => tab.type === args.component);
                      return owners.length === args.count && owners.every(tab =>
                        tab.title !== 'Line & Area Charts' && tab.title !== 'Box & Violin Plots'
                        && !!tab.payload && (args.component === 'line'
                          ? !!tab.payload.config?.axis?.cartesianFrameLayout
                          : tab.payload.config?.pointMode === 'none'));
                    }''', arg={'component':component,'count':expected}, timeout=110000)
                    tabs = page.evaluate('''type => Main.session.workspaceState.tabs
                      .filter(tab => tab.type === type).map(tab => ({ id:tab.id, title:tab.title,
                        pointMode:tab.payload?.config?.pointMode,
                        frame:tab.payload?.config?.axis?.cartesianFrameLayout,
                        nativeGraphId:tab.payload?.prismMeta?.graphId || tab.payload?.prismGraphId }))''', component)
                    assert len(set(t['id'] for t in tabs)) == expected
                    if component == 'box':
                        for tab in tabs:
                            assert tab['pointMode'] == 'none', f'Box owner {tab}'
                        # Switch every owner, waiting for actual panel and
                        # rendered graph to prove inactive owner restoration.
                        for tab in tabs:
                            page.locator(f'#workspaceTabsList .workspace-tab[data-tab-id="{tab["id"]}"]').first.click()
                            page.wait_for_function('''id => Main.session.getActiveTab()?.id === id
                              && !!document.querySelector('#boxPlot svg')''',
                              arg=tab['id'], timeout=35000)
                            actual = page.locator('#boxPointMode').input_value()
                            assert actual == 'none', (tab, actual)
                            count=page.locator('#boxPlot svg [data-box-point-interaction]').count()
                            assert count == 0, (tab, 'unexpected individual observation marks', count)
                    else:
                        assert [t['title'] for t in tabs] == ['SP8','Slc40a1'], tabs
                        line_view_widths = []
                        for tab in tabs:
                            page.locator(f'#workspaceTabsList .workspace-tab[data-tab-id="{tab["id"]}"]').first.click()
                            page.wait_for_function('''id => Main.session.getActiveTab()?.id === id
                              && !!document.querySelector('#linePlot svg')''',
                              arg=tab['id'], timeout=35000)
                            measured = page.evaluate('''() => {
                              const root=document.querySelector('#linePlot');
                              const svg=root.querySelector('svg');
                              const legend=svg.querySelector('[data-line-legend], [data-chart-legend], [data-line-legend-mode]');
                              return { viewBox:svg.getAttribute('viewBox'),
                                rootWidth:root.clientWidth, svgWidth:svg.getBoundingClientRect().width,
                                visibleLegend:!!legend,
                                position:Main.session.getActiveTab()?.payload?.config?.axis?.cartesianFrameLayout?.legendOffset };
                            }''')
                            assert measured['visibleLegend'], f"{tab['title']}: legend missing"
                            line_view_widths.append(float(measured['viewBox'].split()[2]))
                            if args.screenshots:
                                args.screenshots.mkdir(exist_ok=True,parents=True)
                                page.locator('#linePlot').screenshot(
                                  path=str(args.screenshots/(tab['title']+'.png')),timeout=30000)
                        assert line_view_widths[1] < 1.5 * line_view_widths[0], (
                            "Slc40a1's native legend must not enlarge its SVG frame",
                            line_view_widths)
                    if component == 'box':
                        # Edit a Prism-imported graph through ordinary controls;
                        # the linked sibling must retain its own presentation.
                        edited, sibling = tabs[0], tabs[1]

                        def focus(owner):
                            selector = (f'#workspaceTabsList .workspace-tab'
                                        f'[data-tab-id="{owner["id"]}"]')
                            page.locator(selector).first.click()
                            page.wait_for_function(
                                'id => Main.session.getActiveTab()?.id === id',
                                arg=owner['id'], timeout=35000)

                        focus(edited)
                        page.locator('#boxPointMode').select_option('overlay')
                        page.wait_for_function(
                            '() => Main.session.getActiveTab()?.payload?.config?.pointMode === "overlay"',
                            timeout=35000)
                        focus(sibling)
                        assert page.locator('#boxPointMode').input_value() == 'none', (
                            'Imported Box sibling inherited another owner’s display choice')
                        focus(edited)
                        assert page.locator('#boxPointMode').input_value() == 'overlay'
                        page.locator('#boxPointMode').select_option('none')
                        page.wait_for_function(
                            '() => Main.session.getActiveTab()?.payload?.config?.pointMode === "none"',
                            timeout=35000)

                    # Import hooks may reorder newly materialized owners after
                    # the first ready event; sample the settled array only
                    # after activating every owner.
                    tabs = page.evaluate('''type => Main.session.workspaceState.tabs
                      .filter(tab => tab.type === type).map(tab => ({ id:tab.id, title:tab.title,
                        pointMode:tab.payload?.config?.pointMode,
                        frame:tab.payload?.config?.axis?.cartesianFrameLayout,
                        nativeGraphId:tab.payload?.prismMeta?.graphId || tab.payload?.prismGraphId }))''', component)
                    assert not errors, f'{component}: JS page errors: {errors}'
                    if args.reopen:
                        encoded = page.evaluate('''async () => {
                          const context=Main.tabs.getSessionActionsContext();
                          const archive=await Main.sessionActions.buildWorkspaceArchiveBlob(context, {});
                          if(!archive) throw new Error('Cannot build .graph workspace archive');
                          const bytes=new Uint8Array(await archive.arrayBuffer());
                          let binary='';
                          for(let i=0;i<bytes.length;i+=0x8000){
                            binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
                          }
                          return btoa(binary);
                        }''')
                        archive_bytes = base64.b64decode(encoded)
                        assert len(archive_bytes)>1000
                        page.set_content(helper.build_inline_application(root),
                                         wait_until='domcontentloaded', timeout=60000)
                        for name in dependencies:
                            page.add_script_tag(content=(root / name).read_text(encoding='utf-8-sig'))
                        page.evaluate('''() => {
                          const original=Main.components.loadComponentBundle;
                          Main.components.loadComponentBundle=(type,options)=>Components?.[type]
                            ? Promise.resolve(Components[type]):original(type,options);
                        }''')
                        page.locator('#workspaceSessionInput').set_input_files({
                            'name':'multi-graph-reopen.graph',
                            'mimeType':'application/octet-stream',
                            'buffer':archive_bytes
                        })
                        page.wait_for_function('''args => {
                          const owners=(Main.session.workspaceState?.tabs || [])
                            .filter(tab => tab.type === args.component);
                          return owners.length === args.count && owners.every(tab =>
                            (args.component === 'line'
                              ? !!tab.payload?.config?.axis?.cartesianFrameLayout
                              : tab.payload?.config?.pointMode === 'none'));
                        }''', arg={'component':component,'count':expected}, timeout=110000)
                        reopened=page.evaluate('''type => Main.session.workspaceState.tabs
                          .filter(tab => tab.type === type).map(tab => ({title:tab.title,
                            pointMode:tab.payload?.config?.pointMode,
                            legendOffset:tab.payload?.config?.axis?.cartesianFrameLayout?.legendOffset}))''', component)
                        assert [item['title'] for item in reopened] == [item['title'] for item in tabs], (reopened,tabs)
                        if component=='line':
                            assert reopened[0]['legendOffset']==tabs[0]['frame']['legendOffset']
                            assert reopened[1]['legendOffset'] is None
                        else:
                            assert all(item['pointMode']=='none' for item in reopened)
                        assert not errors, f'{component}: fresh-page errors: {errors}'
                    print(f'PASS Chromium {component} project: {expected} independent graph owners, render controls, ' +
                          ('fresh-page .graph reopen' if args.reopen else 'native import'))
                finally:
                    page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
