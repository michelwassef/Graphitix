#!/usr/bin/env python3
"""Bounded real Chromium Prism import -> ordinary Scatter style control smoke.

Intentionally not an E4 source-retention or .graph test: the injected page has
an opaque origin (no secure source-byte storage). Requires Python Playwright.
"""
from pathlib import Path
import importlib.util
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / '__tests__/fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.prism'
SPEC = importlib.util.spec_from_file_location('graphitix_render_harness',
    ROOT / 'scripts/test-prism-atlas-rendering-browser.py')
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path='/usr/bin/chromium',
        args=['--no-sandbox', '--disable-dev-shm-usage'])
    try:
        page = browser.new_page(viewport={'width': 1500, 'height': 960})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_content(HARNESS.build_inline_application(ROOT),
                         wait_until='domcontentloaded', timeout=60000)
        for path in ('libs/jszip.min.js', 'libs/pako.min.js',
                     'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                     'js/shared/scatterLabelModel.js',
                     'js/shared/scatterDensityModel.js',
                     'js/shared/scatterLowessModel.js',
                     'js/components/scatter.js'):
            page.add_script_tag(content=(ROOT / path).read_text(encoding='utf-8-sig'))
        page.evaluate('''() => {
          const loader = Main.components.loadComponentBundle;
          Main.components.loadComponentBundle = (type, options) =>
            Components?.[type] ? Promise.resolve(Components[type]) : loader(type, options);
        }''')
        page.locator('#welcomeGraphFileInput').set_input_files(str(FIXTURE))
        page.wait_for_function('''() => Main.session.workspaceState.tabs
          .some(tab => tab.type === 'scatter' && tab.payload?.data?.length > 2)
          && document.querySelector('#scatterColorMode')?.value === 'solid' ''',timeout=50000)
        initial = page.evaluate('''() => {
          const tab=Main.session.getActiveTab();
          return {id:tab.id,type:tab.type,colorMode:tab.payload?.config?.colorMode,
            renderColorMode:document.querySelector('#scatterColorMode')?.value,
            retainedOriginFlag:Object.hasOwn(tab.payload?.config||{},'preservePrismColors'),
            frameLayout:tab.payload?.config?.axis?.cartesianFrameLayout||null,
            legacyFrame:Object.hasOwn(tab.payload?.config?.axis||{},'prismFrameGeometry')};
        }''')
        print('IMPORTED', initial, flush=True)
        assert initial['type']=='scatter' and initial['renderColorMode']=='solid',initial
        assert not initial['retainedOriginFlag'],initial
        assert initial['frameLayout'] and initial['frameLayout']['version']==1,initial
        assert not initial['legacyFrame'],initial
        page.evaluate('''() => {
          const select=document.querySelector('#scatterColorMode');
          if(![...select.options].some(option=>option.value==='auto')) throw Error('Missing ordinary Auto mode');
          select.value='auto';
          select.dispatchEvent(new Event('change',{bubbles:true}));
        }''')
        page.wait_for_timeout(850)
        after = page.evaluate('''() => ({
          control:document.querySelector('#scatterColorMode')?.value,
          owner:Main.session.getActiveTab()?.payload?.config?.colorMode,
          frameLayout:Main.session.getActiveTab()?.payload?.config?.axis?.cartesianFrameLayout||null
        })''')
        print('EDITED',after,flush=True)
        assert after['control']=='auto',after
        assert after['owner']=='auto',after
        assert after['frameLayout']==initial['frameLayout'],"Ordinary color edits must not change imported Cartesian owner layout"
        assert not errors,errors[:5]
        print('PASS mounted Prism import uses ordinary editable Scatter color mode',flush=True)
    finally:
        browser.close()
