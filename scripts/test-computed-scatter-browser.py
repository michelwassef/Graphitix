#!/usr/bin/env python3
"""Real Chromium contract for Scatter computed residual/QQ table lifecycle.

Built-in example (no Prism fixtures). Uses production grid, owner, and .graph
checkpoint/serialization/reopening. Does not claim complete Prism fidelity.
"""
from pathlib import Path
import importlib.util
import os
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    'graphitix_render_harness', ROOT / 'scripts/test-prism-atlas-rendering-browser.py')
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


def main():
    path = os.environ.get('GRAPHITIX_CHROMIUM_PATH')
    if not path and Path('/usr/bin/chromium').exists():
        path = '/usr/bin/chromium'
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            args=['--no-sandbox', '--disable-dev-shm-usage'],
            **({'executable_path': path} if path else {}))
        page = browser.new_page(viewport={'width': 1550, 'height': 1000})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        try:
            page.set_content(HARNESS.build_inline_application(ROOT),
                             wait_until='domcontentloaded', timeout=60000)
            for relative in (
                'libs/jszip.min.js', 'libs/pako.min.js',
                'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                'js/components/scatter.js',
            ):
                page.add_script_tag(content=(ROOT / relative).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const loader = Main.components.loadComponentBundle;
              Main.components.loadComponentBundle = (type, options) =>
                Components?.[type] ? Promise.resolve(Components[type]) : loader(type, options);
            }''')
            page.locator('#graphSelectionGrid [data-graph-type="scatter"]') \
                .get_by_role('button', name='Load example').first.click()
            page.wait_for_function('''() => Main.session.getActiveTab()?.type === 'scatter'
              && document.querySelector('#scatterPlot svg')
              && !!Components.scatter.__getActiveHot()?.__scatterDataViewsManager''', timeout=55000)
            page.locator('#scatterComputeStats').click()
            page.wait_for_function('''() => {
              const manager = Components.scatter.__getActiveHot()?.__scatterDataViewsManager;
              return manager?.getViews().filter(v => v.computationKey?.startsWith('scatter:')).length === 2;
            }''', timeout=45000)

            edit = page.evaluate('''() => {
              const hot = Components.scatter.__getActiveHot();
              const manager = hot.__scatterDataViewsManager;
              const result = manager.getViews().find(v => v.computationKey === 'scatter:residuals');
              const qq = manager.getViews().find(v => v.computationKey === 'scatter:residual-qq');
              if (!result || !qq) throw Error('Both diagnostic tables must exist');
              const row = 1, column = 1;
              const previous = Number(manager.getView('raw').data[row][column]);
              const revised = previous + 2;
              const oldResidual = Number(result.data[1][2]);
              hot.setDataAtCell(row, column, revised, 'edit');
              if (!manager.getView(result.id).sourceDataStale)
                throw Error('Residuals must invalidate after source edit');
              return {row, column, revised, previous, oldResidual,
                resultId: result.id, qqId: qq.id,
                oldRevision: result.revision, oldQqRevision: qq.revision};
            }''')
            page.wait_for_function('''({resultId, qqId, oldRevision, oldQqRevision}) => {
              const manager = Components.scatter.__getActiveHot()?.__scatterDataViewsManager;
              const result = manager?.getView(resultId), qq = manager?.getView(qqId);
              return !!result && !!qq && !result.sourceDataStale && !qq.sourceDataStale
                && result.revision > oldRevision && qq.revision > oldQqRevision;
            }''', arg=edit, timeout=35000)

            # A burst of source edits within one JS turn should coalesce into one
            # regression publication, not one expensive fit per edited cell.
            batch = page.evaluate('''({row, column, resultId, qqId}) => {
              const hot = Components.scatter.__getActiveHot();
              const manager = hot.__scatterDataViewsManager;
              const previousResidualRevision = manager.getView(resultId).revision;
              const previousQqRevision = manager.getView(qqId).revision;
              for (let offset = 0; offset < 5; offset += 1) {
                hot.setDataAtCell(row, column, 20 + offset, 'edit');
              }
              return {resultId, qqId, previousResidualRevision,
                previousQqRevision, revised: 24};
            }''', edit)
            page.wait_for_function('''({resultId, qqId, previousResidualRevision,
                previousQqRevision}) => {
              const manager = Components.scatter.__getActiveHot()?.__scatterDataViewsManager;
              const residual = manager?.getView(resultId), qq = manager?.getView(qqId);
              return residual && qq && !residual.sourceDataStale && !qq.sourceDataStale
                && residual.revision > previousResidualRevision
                && qq.revision > previousQqRevision;
            }''', arg=batch, timeout=35000)
            page.wait_for_timeout(150)  # Detect delayed duplicate publications.
            revisions = page.evaluate('''({resultId, qqId}) => {
              const manager = Components.scatter.__getActiveHot().__scatterDataViewsManager;
              return {residual: manager.getView(resultId).revision,
                qq: manager.getView(qqId).revision,
                source: manager.getView('raw').data[1][1]};
            }''', batch)
            assert revisions == {
                'residual': batch['previousResidualRevision'] + 1,
                'qq': batch['previousQqRevision'] + 1,
                'source': batch['revised']
            }, (batch, revisions)
            edit['revised'] = batch['revised']

            result = page.evaluate('''async ({row, column, revised, oldResidual, resultId, qqId}) => {
              const hot = Components.scatter.__getActiveHot();
              const manager = hot.__scatterDataViewsManager;
              const residual = manager.getView(resultId);
              const qq = manager.getView(qqId);
              if (manager.getViewCount() !== 3 || residual.data[1][2] === oldResidual)
                throw Error('Residual was not recalculated in place');
              if (manager.getView('raw').data[row][column] !== revised)
                throw Error('Source edit was not retained');
              manager.activateView(resultId, {reason:'scatter-computed-reopen'});
              if (!hot.__dataViewsReadOnly) throw Error('Residuals table is editable');
              if (hot.setDataAtCell(1,2,12345,'edit') !== false)
                throw Error('Direct residual edits must be rejected');

              const context = Main.tabs.getSessionActionsContext();
              const originalTabId = Main.session.getActiveTab().id;
              const checkpoint = await Main.sessionActions.createDocumentCheckpoint(context, {
                scope:'workspace',reason:'scatter-computed-reopen',
                snapshotKind:'archive-save',policyMode:'manual-save',
                captureRenderCacheBeforeSnapshot:true
              });
              const archive = await Main.sessionActions.serializeDocumentCheckpoint(
                context, checkpoint, {useWorker:false});
              const parsed = await Shared.graphArchive.parseArchiveBuffer(
                await archive.arrayBuffer(), {fileName:'scatter-computed.graph'});
              const saved = parsed.session.tabs.find(tab => tab.type === 'scatter');
              const serialized = saved?.payload?.dataViews;
              if (!serialized || serialized.activeViewId !== resultId)
                throw Error('Archive lost the selected computed table');
              if (serialized.views.filter(v => v.computationKey?.startsWith('scatter:')).length !== 2)
                throw Error('Archive lost computed result tables');
              const loaded = await Main.sessionActions.applyArchiveBlob(context, archive, {
                fileName:'scatter-computed.graph',loadMode:'replace'
              });
              const reopenedHot = Components.scatter.__getActiveHot();
              const reopened = reopenedHot?.__scatterDataViewsManager;
              return {
                archiveSize:archive.size,status:loaded.status,
                originalTabId,reopenedTabId:Main.session.getActiveTab().id,
                selected:reopened?.getActiveViewId(),count:reopened?.getViewCount(),
                raw:reopened?.getView('raw')?.data?.[row]?.[column],
                residual:reopened?.getView(resultId)?.data?.[1]?.[2],
                expectedResidual:residual.data[1][2],
                qqStale:reopened?.getView(qqId)?.sourceDataStale,
                readOnly:reopenedHot?.__dataViewsReadOnly
              };
            }''', edit)
            assert result['archiveSize'] > 1000 and result['status'] == 'loaded', result
            assert result['originalTabId'] != result['reopenedTabId'], result
            assert result['selected'] == edit['resultId'] and result['count'] == 3, result
            assert result['raw'] == edit['revised'], result
            assert result['residual'] == result['expectedResidual'], result
            assert result['qqStale'] is False and result['readOnly'] is True, result

            # The same-component duplicate starts from the reopened result, but
            # must have its own source and result owner after divergence.
            duplicate_prompt = page.evaluate('''async () => {
              await Main.tabs.handleAddTabClick();
              await Main.tabs.handleGraphSelection('scatter', {
                reason: 'scatter-computed-owner-isolation'
              });
              return !!document.querySelector('#duplicatePrompt:not([hidden])');
            }''')
            assert duplicate_prompt, 'The ordinary duplicate prompt did not open'
            page.locator('#duplicateReuse').click()
            page.wait_for_function('''({ownerId}) =>
              Main.session.getActiveTab()?.type === 'scatter'
                && Main.session.getActiveTab()?.id !== ownerId
                && !!document.querySelector('#scatterPlot svg')
                && !!Components.scatter.__getActiveHot()?.__scatterDataViewsManager
            ''', arg={'ownerId': result['reopenedTabId']}, timeout=35000)
            duplicate = page.evaluate('''() => {
              const hot = Components.scatter.__getActiveHot();
              const manager = hot.__scatterDataViewsManager;
              const residual = manager.getViews().find(
                view => view.computationKey === 'scatter:residuals');
              if (!residual || manager.getViewCount() !== 3)
                throw Error('Duplicate lost the inherited computed views');
              manager.activateView('raw', {reason:'scatter-computed-isolation'});
              const previousRevision = residual.revision;
              hot.setDataAtCell(1, 1, 42, 'edit');
              return {residualId:residual.id, previousRevision};
            }''')
            page.wait_for_function('''({residualId,previousRevision}) => {
              const manager = Components.scatter.__getActiveHot()?.__scatterDataViewsManager;
              const residual = manager?.getView(residualId);
              return residual && !residual.sourceDataStale
                && residual.revision > previousRevision;
            }''', arg=duplicate, timeout=35000)
            assert page.evaluate('''() =>
              Components.scatter.__getActiveHot().__scatterDataViewsManager
                .getView('raw').data[1][1]''') == 42
            page.locator(
                f'#workspaceTabsList [data-tab-id="{result["reopenedTabId"]}"]').click()
            page.wait_for_function('''({ownerId}) =>
              Main.session.getActiveTab()?.id === ownerId
                && !!Components.scatter.__getActiveHot()?.__scatterDataViewsManager
            ''', arg={'ownerId': result['reopenedTabId']}, timeout=20000)
            isolated = page.evaluate('''({residualId}) => {
              const manager = Components.scatter.__getActiveHot().__scatterDataViewsManager;
              return {raw:manager.getView('raw').data[1][1],
                count:manager.getViewCount(),active:manager.getActiveViewId(),
                residual:manager.getView(residualId)?.data[1][2]};
            }''', {'residualId': edit['resultId']})
            assert isolated == {
                'raw': edit['revised'], 'count': 3,
                'active': edit['resultId'], 'residual': result['expectedResidual']
            }, isolated
            assert not errors, errors
            print('PASS Chromium Scatter: residual/QQ publication, burst coalescing, '
                  'read-only, .graph reopening, same-component owner isolation')
        finally:
            page.close()
            browser.close()


if __name__ == '__main__':
    main()
