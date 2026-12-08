#!/usr/bin/env python3
"""Chromium E3: Prism individual XY replicate tracks versus mean/error modes.

Takes three external Prism controls in the order: individual, mean/no bars,
mean/error bars. Native controls are not bundled with Graphitix.
"""
import argparse
import importlib.util
import json
from pathlib import Path
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('individual', type=Path)
    parser.add_argument('average_no_errorbars', type=Path)
    parser.add_argument('average_errorbars', type=Path)
    parser.add_argument('--screenshots', type=Path, default=None)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    spec = importlib.util.spec_from_file_location('prism_render_test',
        root / 'scripts/test-prism-atlas-rendering-browser.py')
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    outcomes = []
    with sync_playwright() as api:
        browser = api.chromium.launch(headless=True, executable_path='/usr/bin/chromium',
            args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for prism_file in (args.individual, args.average_no_errorbars, args.average_errorbars):
                page = browser.new_page(viewport={'width': 1650, 'height': 1050})
                errors = []
                page.on('pageerror', lambda err: errors.append(str(err)))
                page.on('dialog', lambda dlg: dlg.accept())
                try:
                    page.set_content(helper.build_inline_application(root), wait_until='domcontentloaded', timeout=60000)
                    for rel in ('libs/jszip.min.js', 'libs/pako.min.js',
                                'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                                'js/components/line.js'):
                        page.add_script_tag(content=(root / rel).read_text(encoding='utf-8-sig'))
                    page.evaluate('''() => {
                      const original=Main.components.loadComponentBundle;
                      Main.components.loadComponentBundle=(type, options)=>Components?.[type]
                        ? Promise.resolve(Components[type]) : original(type, options);
                    }''')
                    page.locator('#welcomeGraphFileInput').set_input_files(str(prism_file.resolve()))
                    page.wait_for_function('''() => Main.session.getActiveTab()?.type === 'line'
                      && !!document.querySelector('#linePlot svg')
                      && !!document.querySelector('#linePlot svg path[data-line-style-role="line"]')''', timeout=50000)
                    info = page.evaluate('''() => {
                      const tab=Main.session.getActiveTab();
                      const svg=document.querySelector('#linePlot svg');
                      const paths=[...svg.querySelectorAll('path[data-line-style-role="line"],path[data-line-connection]')];
                      const lines=paths.length ? paths : [...svg.querySelectorAll('path')]
                        .filter(node => node.dataset.lineStyleRole === 'line');
                      const markers=[...svg.querySelectorAll('[data-line-point-interaction]')];
                      const perSeries={};
                      for(const marker of markers){
                        const data=JSON.parse(marker.getAttribute('data-line-point-interaction'));
                        (perSeries[data.seriesName] ||= []).push({x:data.point.x,y:data.point.y,
                          replicateIndex:data.point.replicateIndex??null});
                      }
                      return { title:tab.title, mode:tab.payload?.config?.prismXYPresentation,
                        uncertainty:tab.payload?.config?.prismXYUncertaintyVisible,
                        ownerTabId:tab.id, markerCount:markers.length, perSeries,
                        linePaths:lines.map(p=>({series:p.dataset.series,
                          commands:p.getAttribute('d')?.match(/[ML]/g)?.length||0,
                          segments:p.getAttribute('d')?.match(/M/g)?.length||0})),
                        errorBars:svg.querySelectorAll('[data-line-error-bar]').length,
                        numberOfRawValues:tab.payload?.data?.length,
                        supported:tab.payload?.prismMeta?.supported !== false};
                    }''')
                    # Ordinary display changes are reversible through owner history.
                    path = page.locator('#linePlot path[data-line-style-role="line"]').first
                    path.evaluate('node => node.dispatchEvent(new MouseEvent("click", { bubbles: true }))')
                    selector = page.locator('.line-uncertainty-inline-panel:visible select[aria-label="Uncertainty display"]').first
                    selector.wait_for(state='visible', timeout=15000)
                    override = 'bars' if prism_file == args.individual else 'individual'
                    selector.select_option(override)
                    page.wait_for_function('mode => document.querySelector("#linePlot svg")?.dataset?.lineUncertaintyDisplay === mode', arg=override, timeout=25000)
                    assert page.evaluate('() => Shared.undoManager.undo()') is True
                    page.wait_for_function('mode => document.querySelector("#linePlot svg")?.dataset?.lineUncertaintyDisplay === mode', arg=('individual' if prism_file == args.individual else 'none' if prism_file == args.average_no_errorbars else 'bars'), timeout=25000)
                    restored = page.evaluate('''() => ({
                      mode: Main.session.getActiveTab()?.payload?.config?.uncertaintyDisplay,
                      native: Main.session.getActiveTab()?.payload?.config?.prismDatasetPresentation?.map(x =>
                        ({ presentation:x.xyPresentation, visible:x.uncertaintyVisible })),
                      count: document.querySelectorAll('#linePlot [data-line-point-interaction]').length,
                      errorBars: document.querySelectorAll('#linePlot [data-line-error-bar]').length
                    })''')
                    assert restored['mode'] in ('individual', 'individual-means', 'none', 'bars'), restored
                    assert restored['count'] == info['markerCount'], (prism_file, restored, info)
                    assert restored['errorBars'] == info['errorBars'], (prism_file, restored, info)
                    assert restored['native'], restored
                    info['roundtrip'] = restored
                    if args.screenshots:
                        args.screenshots.mkdir(parents=True,exist_ok=True)
                        page.locator('#linePlot').screenshot(
                            path=str(args.screenshots/prism_file.with_suffix('.png').name),timeout=20000)
                    outcomes.append(info)
                    if errors:
                        raise AssertionError(f'{prism_file.name}: browser page errors: {errors}')
                finally:
                    page.close()
        finally:
            browser.close()
    print(json.dumps(outcomes, indent=2))
    individual, no_bars, bars = outcomes
    assert individual['markerCount'] == 12, individual
    assert no_bars['markerCount'] == 6, no_bars
    assert bars['markerCount'] == 6, bars
    assert no_bars['errorBars'] == 0, no_bars
    assert bars['errorBars'] > 0, bars
    for name in ('NPC','C2'):
        samples=individual['perSeries'][name]
        assert len(samples)==6, individual
        assert len(set(sample['replicateIndex'] for sample in samples))==2, individual
        assert individual['linePaths'] and any(p['series']==name and p['segments']==2 for p in individual['linePaths']),individual
    # AG Grid maintains spare editable rows; compare the original native observations, not their padded grid length.
    assert individual['numberOfRawValues']==no_bars['numberOfRawValues']==bars['numberOfRawValues']
    assert all(len(set(v['x'] for v in item['perSeries']['NPC'])) == 3 for item in outcomes)
    print('PASS real Chromium native individual XY tracks (12 markers, 2 paths with 2 tracks each), summary no bars, summary error bars')


if __name__=='__main__':
    main()
