#!/usr/bin/env python3
"""Chromium E3/E4 contract: Heatmap computed correlations remain live and read-only.

Uses a built-in Graphitix example, not a Prism result sheet. Runs the real
Heatmap owner and the production .graph checkpoint/open pipeline.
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
                'js/components/heatmap.js',
            ):
                page.add_script_tag(content=(ROOT / relative).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const old = Main.components.loadComponentBundle;
              Main.components.loadComponentBundle = (type, opts) =>
                Components?.[type] ? Promise.resolve(Components[type]) : old(type, opts);
            }''')
            page.locator('#graphSelectionGrid [data-graph-type="heatmap"]') \
                .get_by_role('button', name='Load example').first.click()
            page.wait_for_function('''() => Main.session.getActiveTab()?.type === 'heatmap'
              && document.querySelectorAll('#heatmapSvg rect').length > 3''', timeout=50000)

            page.locator('#heatmapView').select_option('corr-columns')
            page.wait_for_function('''() => {
              const hot = Components.heatmap.__getState().ensureHotForActiveTab();
              return hot?.__heatmapDataViewsManager?.getViews().some(
                view => view.computationKey === 'heatmap:correlation-matrix');
            }''', timeout=45000)

            edit = page.evaluate('''() => {
              const hot = Components.heatmap.__getState().ensureHotForActiveTab();
              const manager = hot.__heatmapDataViewsManager;
              const result = manager.getViews().find(
                view => view.computationKey === 'heatmap:correlation-matrix');
              const row = manager.getView('raw').data.findIndex((cells, i) =>
                i > 0 && cells[1] !== '' && Number.isFinite(Number(cells[1])));
              if (!result || row < 0) throw Error('Missing result or original value');
              const oldValue = Number(manager.getView('raw').data[row][1]);
              const revisedValue = oldValue * 3.5 + 1;
              const resultId = result.id;
              const resultRevision = result.revision;
              hot.setDataAtCell(row, 1, revisedValue, 'edit');
              return {row, revisedValue, resultId, resultRevision};
            }''')
            page.wait_for_function('''({resultId, resultRevision}) => {
              const hot = Components.heatmap.__getState().ensureHotForActiveTab();
              const result = hot?.__heatmapDataViewsManager?.getView(resultId);
              return result && !result.sourceDataStale && result.revision > resultRevision;
            }''', arg=edit, timeout=35000)

            result = page.evaluate('''async ({row, revisedValue, resultId}) => {
              const hot = Components.heatmap.__getState().ensureHotForActiveTab();
              const manager = hot.__heatmapDataViewsManager;
              if (manager.getViewCount() !== 2) throw Error('Duplicate computed views');
              if (manager.getView('raw').data[row][1] !== revisedValue)
                throw Error('Source value was not updated');
              const originalTabId = Main.session.getActiveTab().id;
              manager.activateView(resultId, {reason: 'computed-heatmap-reopen'});
              if (!hot.__dataViewsReadOnly) throw Error('Computed view is editable');
              const context = Main.tabs.getSessionActionsContext();
              const checkpoint = await Main.sessionActions.createDocumentCheckpoint(context, {
                scope: 'workspace', reason: 'computed-heatmap-reopen',
                snapshotKind: 'archive-save', policyMode: 'manual-save',
                captureRenderCacheBeforeSnapshot: true
              });
              const archive = await Main.sessionActions.serializeDocumentCheckpoint(
                context, checkpoint, {useWorker: false});
              const parsed = await Shared.graphArchive.parseArchiveBuffer(
                await archive.arrayBuffer(), {fileName: 'computed-heatmap.graph'});
              const saved = parsed.session.tabs.find(tab => tab.type === 'heatmap');
              if (saved?.payload?.dataViews?.activeViewId !== resultId)
                throw Error('Archive lost selected derived view');
              const savedView = saved.payload.dataViews.views.find(view => view.id === resultId);
              if (savedView?.sourceDataStale || savedView?.computationKey !== 'heatmap:correlation-matrix')
                throw Error('Archive contains an invalid computed view');
              const loaded = await Main.sessionActions.applyArchiveBlob(context, archive, {
                fileName: 'computed-heatmap.graph', loadMode: 'replace'
              });
              const reopenedHot = Components.heatmap.__getState().ensureHotForActiveTab();
              const restored = reopenedHot.__heatmapDataViewsManager;
              return {
                size: archive.size, loadStatus: loaded.status,
                sourceTabId: originalTabId, reopenedTabId: Main.session.getActiveTab().id,
                selected: restored.getActiveViewId(), count: restored.getViewCount(),
                computedKey: restored.getView(resultId)?.computationKey,
                computedStale: restored.getView(resultId)?.sourceDataStale,
                readOnly: reopenedHot.__dataViewsReadOnly,
                originalValue: restored.getView('raw').data[row][1],
                revisedValue
              };
            }''', edit)
            assert result['size'] > 1000 and result['loadStatus'] == 'loaded', result
            assert result['sourceTabId'] != result['reopenedTabId'], result
            assert result['selected'] == edit['resultId'] and result['count'] == 2, result
            assert result['computedKey'] == 'heatmap:correlation-matrix', result
            assert result['computedStale'] is False and result['readOnly'] is True, result
            assert result['originalValue'] == edit['revisedValue'], result
            assert not errors, errors
            print('PASS Chromium Heatmap: source edit, stable result, read-only, .graph reopen')
        finally:
            page.close()
            browser.close()


if __name__ == '__main__':
    main()
