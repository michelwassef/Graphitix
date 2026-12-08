#!/usr/bin/env python3
"""Real Chromium regression checks for Histogram, Surface and Prism import ownership.

Loads shipped JS/CSS in source order, with locally bundled component scripts
instead of a network dependency. No source files are modified by the harness.
"""
from __future__ import annotations

import importlib.util
import json
import os
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    'graphitix_inline_browser_harness', ROOT / 'scripts/test-prism-atlas-rendering-browser.py'
)
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


def launch_component(page, kind, *, example=True):
    page.evaluate('''async ({ type, example }) => {
      await Main.tabs.launchWelcomeGraph(type, {reason: 'audit-regression', loadExample: example});
    }''', {'type': kind, 'example': example})
    page.wait_for_function('''type => Main.session.getActiveTab()?.type === type
        && document.querySelector(`#${type}Page:not([hidden])`) != null''', arg=kind, timeout=30000)


def run() -> None:
    results = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, **({'executable_path': os.environ.get('GRAPHITIX_CHROMIUM') or shutil.which('chromium')}
                                            if (os.environ.get('GRAPHITIX_CHROMIUM') or shutil.which('chromium')) else {}),
                                     args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            page = browser.new_page(viewport={'width': 1512, 'height': 980}, accept_downloads=True)
            errors = []
            warnings = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('console', lambda message: warnings.append(message.text)
                    if message.type in ('error', 'warning') else None)
            page.set_content(HARNESS.build_inline_application(ROOT),
                             wait_until='domcontentloaded', timeout=60000)
            for rel in ('libs/jszip.min.js', 'libs/pako.min.js',
                        'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                        'js/components/boxIndexedStylesModel.js', 'js/components/box.js',
                        'js/components/hist.js', 'js/components/surface.js'):
                page.add_script_tag(content=(ROOT / rel).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const original = Main.components.loadComponentBundle;
              Main.components.loadComponentBundle = (type, options) =>
                Components?.[type] ? Promise.resolve(Components[type]) : original(type, options);
            }''')

            launch_component(page, 'hist')
            page.wait_for_function('''() => !!document.querySelector('#histBinWidth')
                && !!Components.hist.ready''', timeout=30000)
            histogram = page.evaluate('''() => {
              const node = id => document.getElementById(id);
              const mode = node('histBinningMode');
              const center = node('histFirstBinCenter');
              const last = node('histLastBinCenter');
              const bin = node('histBinWidth');
              if (!mode || !center || !last || !bin) throw new Error('missing Histogram controls');
              mode.value = 'width';
              mode.dispatchEvent(new Event('change', { bubbles: true }));
              const auto = {
                firstCenter: center.value, lastCenter: last.value,
                binWidth: bin.value,
                firstSetting: Components.hist.getPayload()?.config?.frequency?.firstCenter
              };
              const centerAuto = node('histFirstBinCenterAuto');
              centerAuto.checked = false;
              centerAuto.dispatchEvent(new Event('change', { bubbles: true }));
              center.value = '0';
              center.dispatchEvent(new Event('input', { bubbles: true }));
              const zero = Components.hist.getPayload()?.config?.frequency?.firstCenter;
              center.value = '';
              center.dispatchEvent(new Event('input', { bubbles: true }));
              const cleared = Components.hist.getPayload()?.config?.frequency?.firstCenter;
              return { auto, zero, cleared,
                afterClear: center.value,
                firstCenterAuto: node('histFirstBinCenterAuto')?.checked };
            }''')
            results.append({'histogram': histogram})

            launch_component(page, 'surface')
            page.wait_for_function('''() => document.querySelector('#surfaceSvg')
                && !!Components.surface.ready''', timeout=30000)
            page.wait_for_timeout(1200)
            surface = page.evaluate('''async () => {
              const root = document.querySelector('#surfacePage:not([hidden])');
              const selects = [...root.querySelectorAll('select')];
              const candidates = selects.filter(node => Array.from(node.options).some(option => option.value === '1')
                && /\bX\b|\bY\b/.test(node.closest('label')?.textContent || ''));
              const payload = Components.surface.createEmptyPayload();
              const data = [['X', 'Y', 'Z']];
              for (let y=0; y<4; y++) for (let x=0; x<4; x++) data.push([x,y,x+y]);
              Components.surface.loadFromPayload({ ...payload, type:'surface', data,
                config: { ...(payload.config || {}), axisMap: {x:0,y:1,z:2} }
              }, { source:'audit-surface-valid' });
              await Components.surface.draw({ reason:'audit-surface-valid' });
              const valid = {faces: root.querySelectorAll('g.surface-faces polygon:not([style*="display: none"])').length,
                message: root.querySelector('#surfaceMessage')?.textContent?.trim()};
              Components.surface.loadFromPayload({ ...payload, type:'surface', data,
                config: { ...(payload.config || {}), axisMap: {x:1,y:1,z:2} }
              }, { source:'audit-surface-duplicate' });
              await Components.surface.draw({ reason:'audit-surface-duplicate' });
              const duplicate = { faces: root.querySelectorAll('g.surface-faces polygon').length,
                message: root.querySelector('#surfaceMessage')?.textContent?.trim(),
                noticeHidden: root.querySelector('#surfaceMessage')?.hidden };
              const line = [['X','Y','Z'], ...Array.from({length:9},(_,i)=>[i,2*i+1,i*i])];
              Components.surface.loadFromPayload({ ...payload, type:'surface', data:line,
                config: { ...(payload.config || {}), axisMap: {x:0,y:1,z:2} }
              }, { source:'audit-surface-collinear' });
              await Components.surface.draw({ reason:'audit-surface-collinear' });
              const collinear = { message: root.querySelector('#surfaceMessage')?.textContent?.trim(),
                noticeHidden: root.querySelector('#surfaceMessage')?.hidden };
              return {valid,duplicate,collinear};
            }''')
            results.append({'surface': surface})
            assert surface['valid']['faces'] > 0, surface
            assert 'same data column' in surface['duplicate']['message'], surface
            assert not surface['duplicate']['noticeHidden'], surface
            assert 'collinear' in surface['collinear']['message'], surface
            assert histogram['auto']['firstCenter'] == '', histogram
            assert histogram['auto']['lastCenter'] == '', histogram
            assert histogram['auto']['binWidth'] != 'null', histogram
            assert histogram['afterClear'] == '', histogram
            assert histogram['zero'] == 0, histogram
            assert histogram['cleared'] is None, histogram
            assert not errors, errors
            assert not any('cannot be parsed' in warning.lower() and 'number' in warning.lower()
                           for warning in warnings), warnings
            print(json.dumps({'status':'PASS','results':results,'pageErrors':errors,
                              'warnings':warnings[:12]}, indent=2))
        finally:
            browser.close()


if __name__ == '__main__':
    run()
