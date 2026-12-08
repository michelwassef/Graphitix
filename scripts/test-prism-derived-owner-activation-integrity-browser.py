#!/usr/bin/env python3
"""Chromium regression: a derived Scatter owner must not lose its computed binding.

Requires an independently authored drug-response.prism. This is a failing
regression on the 2026-11-17 baseline, not a compatibility certification.
"""
import argparse
import importlib.util
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location('graphitix_render_harness',
    ROOT / 'scripts/test-prism-atlas-rendering-browser.py')
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('project', type=Path)
    parser.add_argument('--chromium-path', type=Path, default=Path('/usr/bin/chromium'))
    args = parser.parse_args()
    project = args.project.resolve()
    if not project.is_file():
        raise FileNotFoundError(project)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True,
            executable_path=str(args.chromium_path) if args.chromium_path.is_file() else None,
            args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            page = browser.new_page(viewport={'width': 1550, 'height': 1000})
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
              const load = Main.components.loadComponentBundle;
              Main.components.loadComponentBundle = (type, options) =>
                Components?.[type] ? Promise.resolve(Components[type]) : load(type, options);
            }''')
            page.locator('#welcomeGraphFileInput').set_input_files(str(project))
            page.wait_for_function('''() => Main.session.workspaceState.prismImportOperation?.active === true''', timeout=30000)
            barrier = page.evaluate('''() => {
              const state = Main.session.workspaceState;
              const before = state.activeTabId;
              const target = state.tabs.find(t => t.id !== before)?.id || before;
              const accepted = Main.tabs.activateTab(target, { reason: 'prism-import-barrier-regression' });
              return {
                accepted, unchanged: state.activeTabId === before,
                importActive: state.prismImportOperation?.active === true
              };
            }''')
            assert barrier['importActive'] and barrier['accepted'] is False and barrier['unchanged'], barrier
            page.wait_for_function('''() => {
              const tabs = Main.session.workspaceState.tabs.filter(t => t.type === 'scatter');
              return tabs.length === 2 && !Main.session.workspaceState.documentOperation?.active
                && !Main.session.workspaceState.prismImportOperation?.active
                && tabs.some(t => t.dataBindings?.[0]?.computed?.kind === 'transform');
            }''', timeout=60000)
            result = page.evaluate('''async () => {
              const tabs = Main.session.workspaceState.tabs.filter(t => t.type === 'scatter');
              const derived = tabs.find(t => t.dataBindings?.[0]?.computed);
              const source = tabs.find(t => t.id !== derived.id);
              const baseline = {
                derivedBinding: !!derived.dataBindings?.[0]?.computed,
                derivedRows: derived.payload?.data?.length,
                sourceRows: source.payload?.data?.length ?? null
              };
              Main.tabs.activateTab(derived.id, { reason: 'owner-integrity-derived-first' });
              await new Promise(resolve => setTimeout(resolve, 1600));
              const afterDerived = {
                derivedBinding: !!derived.dataBindings?.[0]?.computed,
                derivedRows: derived.payload?.data?.length,
                sourceRows: source.payload?.data?.length ?? null
              };
              Main.tabs.activateTab(source.id, { reason: 'owner-integrity-source-second' });
              await new Promise(resolve => setTimeout(resolve, 1600));
              const root = Shared.workspaceTabs.getMountedRoot(source, 'scatter');
              const plot = root?.querySelector('#scatterPlot');
              return {
                baseline, afterDerived,
                afterSource: {
                  derivedBinding: !!derived.dataBindings?.[0]?.computed,
                  derivedRows: derived.payload?.data?.length,
                  sourceRows: source.payload?.data?.length ?? null,
                  sourceMarkers: plot?.querySelectorAll('[data-plot-point]').length ?? 0,
                  sourceNotice: !!plot?.querySelector('[data-plot-notice="1"]'),
                  sourceRendered: Components.scatter.hasRenderedGraph({
                    tab: source, root, payload: source.payload
                  })
                }
              };
            }''')
            print(result, flush=True)
            assert result['baseline']['derivedBinding'], result
            assert result['afterDerived']['derivedBinding'], (
                'Computed graph lost canonical transform binding on activation', result)
            assert result['afterSource']['derivedBinding'], (
                'Computed graph lost canonical transform binding on source activation', result)
            assert result['afterSource']['sourceMarkers'] > 0, (
                'Original source graph failed to publish observations', result)
            assert result['afterSource']['sourceRendered'], result
        finally:
            browser.close()


if __name__ == '__main__':
    main()
