#!/usr/bin/env python3
"""Prism-backed Chromium acceptance: immutable derived grids, replay and .graph reopening.

The reference atlas must be supplied externally, never distributed with Graphitix.
"""
from pathlib import Path
import importlib.util
import json
import os
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location(
    'prism_atlas_browser_harness', ROOT / 'scripts/test-prism-atlas-rendering-browser.py'
)
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)
atlas = Path(sys.argv[1] if len(sys.argv) > 1 else '/mnt/data/atlas_graphitix')
project = atlas / 'rainbow-individual-values/rainbow-individual-values.prism'
if not project.is_file():
    raise FileNotFoundError(f'External Prism reference not found: {project}')

with sync_playwright() as playwright:
    # Prefer the system Chromium on Linux; Windows uses Playwright-installed
    # Chromium unless an explicit executable override is provided.
    selected_browser = os.environ.get('GRAPHITIX_CHROMIUM_PATH')
    if not selected_browser and Path('/usr/bin/chromium').is_file():
        selected_browser = '/usr/bin/chromium'
    launch_options = {'executable_path': selected_browser} if selected_browser else {}
    browser = playwright.chromium.launch(
        headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'],
        **launch_options
    )
    page = browser.new_page(viewport={'width': 1550, 'height': 1000})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        page.set_content(harness.build_inline_application(ROOT), wait_until='domcontentloaded', timeout=60000)
        for script in (
            'libs/jszip.min.js', 'libs/pako.min.js',
            'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
            'js/components/boxIndexedStylesModel.js', 'js/components/box.js'
        ):
            page.add_script_tag(content=(ROOT / script).read_text(encoding='utf-8-sig'))
        page.evaluate('''() => {
            const loader = Main.components.loadComponentBundle;
            Main.components.loadComponentBundle = (type, options) =>
                Components?.[type] ? Promise.resolve(Components[type]) : loader(type, options);
        }''')
        page.locator('#welcomeGraphFileInput').set_input_files(str(project))
        # The importer may render an SVG before source binding is complete.
        # Never mutate a graph while Prism's asynchronous owner import is still ongoing.
        page.wait_for_function('''() => Main.session.getActiveTab()?.type === 'box'
            && !!Main.session.getActiveTab()?.datasetId
            && !Main.session.workspaceState?.documentOperation?.active
            && !!document.querySelector('#boxPlot svg')''', timeout=60000)

        outcome = page.evaluate('''async () => {
            const owner = Main.session.getActiveTab();
            const hot = Components.box.__getState().ensureHotForActiveTab();
            const manager = hot.__boxDataViewsManager;
            if (!manager || manager.getActiveViewId() !== 'raw') {
                throw new Error('Prism source not fully initialized');
            }
            const row = 2, column = 1;
            const value = Number(manager.getView('raw').data[row][column]);
            if (!Number.isFinite(value)) throw new Error('Expected a numeric Prism source cell');
            const result = manager.applyTransform({type:'add', value:3}, {
                title:'Plus 3',transformOptions:{headerRows:2,startCol:1,endCol:1}
            });
            if (!result.ok) throw new Error(result.error);
            const derivedId = result.view.id;
            const firstResult = manager.getView(derivedId).data[row][column];
            const blockedEdit = hot.setDataAtCell(row,column,54321,'edit');
            const unchangedAfterBlockedEdit = manager.getView(derivedId).data[row][column];
            const computedReadOnly = hot.__dataViewsReadOnly === true;

            manager.activateView('raw', {reason:'source-data-edit'});
            hot.setDataAtCell(row,column,value + 7,'edit');
            const rawAfter = manager.getView('raw').data[row][column];
            const computedAfter = manager.getView(derivedId).data[row][column];
            // Use the genuine AG Grid view tab interaction to capture user selection.
            const select = document.querySelector(`.data-view-tabs__tab[data-view-id="${derivedId}"]`);
            if (!select) throw new Error('Derived data view tab not rendered');
            select.click();
            if (manager.getActiveViewId() !== derivedId) {
                throw new Error('Selected computed view did not activate');
            }
            const selectedReadOnly = hot.__dataViewsReadOnly === true;

            const ctx = Main.tabs.getSessionActionsContext();
            const checkpoint = await Main.sessionActions.createDocumentCheckpoint(ctx, {
                scope:'workspace', reason:'derived-readonly-regression',
                snapshotKind:'manual-save', policyMode:'manual-save',
                captureRenderCacheBeforeSnapshot:true
            });
            const originalTab = checkpoint.snapshot.tabs.find(t => t.runtimeTabId === owner.id);
            if (!originalTab) throw new Error('Owner missing from .graph checkpoint');
            const archive = await Main.sessionActions.serializeDocumentCheckpoint(ctx, checkpoint,
                {useWorker:false});
            const parsed = await Shared.graphArchive.parseArchiveBuffer(await archive.arrayBuffer(),
                {fileName:'derived-readonly.graph'});
            const archivedView = parsed.session.tabs.flatMap(t => t.payload?.dataViews?.views || [])
                .find(view => view.id === derivedId);
            const reopened = await Main.sessionActions.applyArchiveBlob(ctx, archive, {
                fileName:'derived-readonly.graph',loadMode:'replace'
            });
            const restoredHot = Components.box.__getState().ensureHotForActiveTab();
            const restoredManager = restoredHot.__boxDataViewsManager;
            return {
                firstResult, unchangedAfterBlockedEdit, blockedEdit,
                computedReadOnly,selectedReadOnly,rawAfter,computedAfter,
                expectedSource:value + 7, expectedDerived:value + 10,
                capturedActive:originalTab.payload?.dataViews?.activeViewId,
                archivedDerived:archivedView?.data?.[row]?.[column],
                archiveBytes:archive.size, reopenStatus:reopened.status,
                reopenedDerived:restoredManager?.getView(derivedId)?.data?.[row]?.[column],
                reopenedActive:restoredManager?.getActiveViewId(),
                reopenedReadOnly:restoredHot?.__dataViewsReadOnly
            };
        }''')
        assert outcome['computedReadOnly'] and outcome['selectedReadOnly'], outcome
        assert outcome['blockedEdit'] is False, outcome
        assert outcome['firstResult'] == outcome['unchangedAfterBlockedEdit'], outcome
        assert abs(float(outcome['rawAfter']) - float(outcome['expectedSource'])) < 1e-10, outcome
        assert abs(float(outcome['computedAfter']) - float(outcome['expectedDerived'])) < 1e-10, outcome
        assert outcome['capturedActive'] == outcome['reopenedActive'], outcome
        assert outcome['reopenedReadOnly'], outcome
        assert abs(float(outcome['archivedDerived']) - float(outcome['computedAfter'])) < 1e-10, outcome
        assert abs(float(outcome['reopenedDerived']) - float(outcome['computedAfter'])) < 1e-10, outcome
        assert outcome['reopenStatus'] == 'loaded' and outcome['archiveBytes'] > 0, outcome
        assert not errors, errors
        print('PASS Prism-authored Chromium: computed AG Grid read-only, source propagation, '
              'active view and `.graph` reopening')
        print(json.dumps(outcome, indent=2))
    finally:
        page.close()
        browser.close()
