#!/usr/bin/env python3
"""E2 only: four authentic PNAS Prism XY owners in mounted Chromium.

Does not claim native annotation geometry or any E3/E4/E5 evidence.
"""
import argparse
import importlib.util
import json
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('project', type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    spec = importlib.util.spec_from_file_location('app_harness', root / 'scripts/test-prism-atlas-rendering-browser.py')
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    expected = [
        'EZH2/EZH1 ratio versus MKI67',
        'EZH2 versus MKI67',
        'EZH1 versus MKI67',
        'EZH2/EZH1 ratio versus MKI67 bulk',
    ]
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path='/usr/bin/chromium',
            args=['--no-sandbox', '--disable-dev-shm-usage'])
        page = browser.new_page(viewport={'width': 1500, 'height': 950})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('dialog', lambda dialog: dialog.accept())
        try:
            page.set_content(helper.build_inline_application(root), wait_until='domcontentloaded', timeout=60000)
            for file in ('libs/jszip.min.js', 'libs/pako.min.js',
                         'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                         'js/shared/scatterLabelModel.js', 'js/shared/scatterDensityModel.js',
                         'js/shared/scatterLowessModel.js', 'js/components/scatter.js'):
                page.add_script_tag(content=(root / file).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const loader=Main.components.loadComponentBundle;
              Main.components.loadComponentBundle=(type,options)=>Components?.[type]
                ? Promise.resolve(Components[type]) : loader(type,options);
            }''')
            page.locator('#welcomeGraphFileInput').set_input_files(str(args.project.resolve()))
            page.wait_for_function('''titles => {
              const actual=Main.session.workspaceState.tabs.filter(t=>t.type==='scatter')
                .map(t=>t.title);
              return actual.length===titles.length && titles.every(t=>actual.includes(t));
            }''', arg=expected, timeout=65000)
            tabs = page.evaluate('''() => Main.session.workspaceState.tabs
              .filter(t=>t.type==='scatter')
              .map(t=>({id:t.id,title:t.title,source:t.datasetId}))''')
            assert len(tabs) == 4 and set(t['title'] for t in tabs) == set(expected), tabs
            assert len(set(t['source'] for t in tabs)) == 4 and all(t['source'] for t in tabs), tabs
            results = []
            for title in expected:
                owner = next(t for t in tabs if t['title'] == title)
                page.evaluate('''id=>Main.tabs.activateTab(id,{reason:'g1-pnas-e2-owner'})''', owner['id'])
                page.wait_for_function('''id=>Main.session.getActiveTab()?.id===id
                  && !!document.querySelector('#scatterPlot svg [data-plot-point]')''',
                  arg=owner['id'], timeout=30000)
                report = page.evaluate('''() => {
                  const tab=Main.session.getActiveTab();
                  const plot=document.querySelector('#scatterPlot svg');
                  const marks=plot?.querySelectorAll('[data-plot-point]').length||0;
                  return {id:tab.id,title:tab.title,source:tab.datasetId,marks,
                    plotPublished:!!plot, regressionMode:tab.payload?.config?.stats?.regressionMode};
                }''')
                assert report['id'] == owner['id'] and report['marks'] > 0, report
                results.append(report)
            assert not errors, errors
            print(json.dumps({'status':'PASS','tier':'E2',
                'project':args.project.name,'nativeOwners':len(results),
                'owners':results,'pageErrors':errors,
                'E3':'NOT_TESTED','E4':'NOT_TESTED','E5':'NOT_TESTED'}, indent=2))
        finally:
            page.close()
            browser.close()


if __name__ == '__main__':
    main()
