#!/usr/bin/env python3
"""Chromium E3/E4 contract: Histogram frequency outputs update and reopen.

Runs a built-in Histogram example through the real AG Grid, owner calculation,
and .graph archive paths. No native Prism results are imported.
"""
from pathlib import Path
import importlib.util
import os

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    'graphitix_render_harness', ROOT / 'scripts/test-prism-atlas-rendering-browser.py'
)
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


def main():
    executable = os.environ.get('GRAPHITIX_CHROMIUM_PATH')
    if not executable and Path('/usr/bin/chromium').exists():
        executable = '/usr/bin/chromium'
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            args=['--no-sandbox', '--disable-dev-shm-usage'],
            **({'executable_path': executable} if executable else {}),
        )
        page = browser.new_page(viewport={'width': 1550, 'height': 1000})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        try:
            page.set_content(HARNESS.build_inline_application(ROOT),
                             wait_until='domcontentloaded', timeout=60000)
            for relative in (
                'libs/jszip.min.js', 'libs/pako.min.js',
                'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                'js/components/hist.js',
            ):
                page.add_script_tag(content=(ROOT / relative).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const old = Main.components.loadComponentBundle;
              Main.components.loadComponentBundle = (type, opts) =>
                Components?.[type] ? Promise.resolve(Components[type]) : old(type, opts);
            }''')
            page.locator('#graphSelectionGrid [data-graph-type="hist"]') \
                .get_by_role('button', name='Load example').first.click()
            page.wait_for_function('''() => Main.session.getActiveTab()?.type === 'hist'
              && !!document.querySelector('#histSvg')''', timeout=45000)
            page.evaluate('''() => {
              const change = (id, value) => {
                const element = document.getElementById(id);
                if (!element) throw Error(`Missing control ${id}`);
                element.value = value;
                element.dispatchEvent(new Event('change', {bubbles: true}));
              };
              change('histPlotMode', 'histogram');
              change('histFrequencyCreateMode', 'cumulative');
              change('histFrequencyTabulateMode', 'percent');
              Components.hist.draw({reason: 'computed-publication-test'});
            }''')
            page.wait_for_function('''() => {
              const manager = document.querySelector('#histHotWrapper')?.__dataViewsOwner;
              return manager?.getViews().some(v => v.computationKey === 'hist:frequency-table');
            }''', timeout=45000)
            before = page.evaluate('''() => {
              const manager = document.querySelector('#histHotWrapper').__dataViewsOwner;
              const view = manager.getViews().find(v => v.computationKey === 'hist:frequency-table');
              return {id: view.id, revision: view.revision, count: manager.getViewCount()};
            }''')
            assert before['count'] == 2, before

            # Change a source value through a real AG Grid editor, not a test-side
            # mutation of the manager's internal matrix.
            cell = page.locator('#histHot [row-index="1"] [col-id="c0"]')
            cell.dblclick(timeout=10000)
            page.keyboard.press('ControlOrMeta+A')
            page.keyboard.type('585')
            page.keyboard.press('Enter')
            page.wait_for_function('''({id, revision}) => {
              const manager = document.querySelector('#histHotWrapper')?.__dataViewsOwner;
              const result = manager?.getView(id);
              return result && !result.sourceDataStale && result.revision > revision;
            }''', arg=before, timeout=20000)
            result = page.evaluate('''async id => {
              const manager = document.querySelector('#histHotWrapper').__dataViewsOwner;
              if (manager.getViewCount() !== 2 ||
                  !manager.getView('raw').data.some(row => row.includes('585')))
                throw Error('Source edit or computed identity missing');
              manager.activateView(id, {reason: 'computed-hist-reopen'});
              const context = Main.tabs.getSessionActionsContext();
              const checkpoint = await Main.sessionActions.createDocumentCheckpoint(context, {
                scope: 'workspace', reason: 'computed-hist-reopen',
                snapshotKind: 'archive-save', policyMode: 'manual-save',
                captureRenderCacheBeforeSnapshot: true
              });
              const archive = await Main.sessionActions.serializeDocumentCheckpoint(
                context, checkpoint, {useWorker: false});
              const parsed = await Shared.graphArchive.parseArchiveBuffer(
                await archive.arrayBuffer(), {fileName: 'computed-hist.graph'});
              const saved = parsed.session.tabs.find(tab => tab.type === 'hist');
              const savedResult = saved?.payload?.dataViews?.views?.find(view => view.id === id);
              const savedRaw = saved?.payload?.dataViews?.views?.find(view => view.id === 'raw');
              const loaded = await Main.sessionActions.applyArchiveBlob(context, archive, {
                fileName: 'computed-hist.graph', loadMode: 'replace'
              });
              const restored = document.querySelector('#histHotWrapper').__dataViewsOwner;
              return {
                size: archive.size, loadStatus: loaded.status,
                savedSelected: saved?.payload?.dataViews?.activeViewId,
                savedKey: savedResult?.computationKey,
                savedStale: savedResult?.sourceDataStale,
                savedRawEdited: savedRaw?.data?.some(row => row.includes('585')),
                selected: restored?.getActiveViewId(), count: restored?.getViewCount(),
                key: restored?.getView(id)?.computationKey,
                stale: restored?.getView(id)?.sourceDataStale,
                readOnly: restored?.hot?.__dataViewsReadOnly,
                rawEdited: restored?.getView('raw')?.data?.some(row => row.includes('585'))
              };
            }''', before['id'])
            assert result['size'] > 1000 and result['loadStatus'] == 'loaded', result
            assert result['savedSelected'] == result['selected'] == before['id'], result
            assert result['savedKey'] == result['key'] == 'hist:frequency-table', result
            assert not result['savedStale'] and not result['stale'] and result['readOnly'], result
            assert result['savedRawEdited'] and result['rawEdited'] and result['count'] == 2, result
            assert not errors, errors
            print('PASS Chromium Histogram: AG Grid edit, automatic result, .graph reopen')
        finally:
            page.close()
            browser.close()


if __name__ == '__main__':
    main()
