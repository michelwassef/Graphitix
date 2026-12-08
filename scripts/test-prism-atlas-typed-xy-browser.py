#!/usr/bin/env python3
"""Independent Prism-native X-coordinate E3 rendering and targeted E4 reopen.

Uses the real Chromium renderer, original app modules, and the shipping .graph
checkpoint/archive/restore APIs. Supplied native references remain external.
This is not Prism pixel-parity or Prism Open/Save As certification.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from zipfile import ZipFile
import csv
import io
from playwright.sync_api import sync_playwright

from importlib.machinery import SourceFileLoader


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('atlas', type=Path)
    parser.add_argument('--chromium-path', default=None)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    atlas = args.atlas.resolve()
    # Preserve a single renderer fixture generator and the shipping app's script
    # order, rather than maintaining a second hand-written bootstrap.
    import importlib.util
    spec = importlib.util.spec_from_file_location('prism_atlas_renderer',
        root / 'scripts' / 'test-prism-atlas-rendering-browser.py')
    harness = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(harness)

    projects = [
        ('mitotic-index/mitotic-index.prism', 'line',
         ['js/shared/lineOverlayModel.js', 'js/components/line.js']),
        ('area-fills/area-fills.prism', 'scatter',
         ['js/shared/scatterLabelModel.js', 'js/shared/scatterDensityModel.js',
          'js/shared/scatterLowessModel.js', 'js/components/scatter.js']),
        ('Box and whiskers graph/Box and whiskers graph.prism', 'box',
         ['js/components/boxIndexedStylesModel.js', 'js/components/box.js'])
    ]
    outcomes = []
    with sync_playwright() as playwright:
        launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        if args.chromium_path:
            launch['executable_path'] = str(Path(args.chromium_path).resolve())
        browser = playwright.chromium.launch(**launch)
        try:
            for relative, component, modules in projects:
                project = atlas / relative
                assert project.is_file(), f'Missing original Prism fixture {project}'
                page = browser.new_page(viewport={'width': 1550, 'height': 1000})
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                try:
                    page.set_content(harness.build_inline_application(root),
                                     wait_until='domcontentloaded', timeout=60000)
                    dependencies = ['libs/jszip.min.js', 'libs/pako.min.js',
                                    'libs/ag-grid-community/ag-grid-community.min.noStyle.js', *modules]
                    for name in dependencies:
                        page.add_script_tag(content=(root / name).read_text(encoding='utf-8-sig'))
                    page.evaluate('''() => {
                      const load = Main.components.loadComponentBundle;
                      Main.components.loadComponentBundle = (type, options) =>
                        Components?.[type] ? Promise.resolve(Components[type]) : load(type, options);
                    }''')
                    page.locator('#welcomeGraphFileInput').set_input_files(str(project))
                    page.wait_for_function('''component => Main.session.getActiveTab()?.type === component
                      && !!document.querySelector('#' + component + 'Plot svg')
                      && !document.body.innerText.includes('Importing table data...')''',
                      arg=component, timeout=55000)
                    before = page.evaluate('''component => {
                      const tab = Main.session.getActiveTab();
                      const first = (tab.payload?.data || []).slice(1, 10);
                      return { id: tab.id, component: tab.type,
                        rows: first, count: tab.payload?.data?.length,
                        graphCount: document.querySelectorAll('#' + component + 'Plot svg').length,
                        plottedGeometry: document.querySelectorAll('#' + component + 'Plot svg path,'
                          + ' #' + component + 'Plot svg circle,' + ' #' + component + 'Plot svg rect').length,
                        prismXCoordinate: tab.payload?.config?.prismXCoordinate || null,
                        tickLabels: [...document.querySelectorAll('#' + component + 'Plot svg text')]
                          .map(node => String(node.textContent || '').trim()),
                        prismResults: Object.keys(tab.payload?.results || {})
                      };
                    }''', component)
                    assert before['graphCount'] > 0 and before['plottedGeometry'] > 0, before
                    if component == 'line':
                        xs = [float(row[0]) for row in before['rows']]
                        assert xs == [9, 12, 15, 18, 21, 24, 27, 30, 33], xs
                        assert len(before['rows'][0]) == 7
                        assert before['prismXCoordinate'] and before['prismXCoordinate']['kind'] == 'elapsed-time', before
                        assert '9:00' in before['tickLabels'] and '24:00' in before['tickLabels'], before['tickLabels']
                    assert not errors, errors
                    if component == 'line':
                        result = page.evaluate('''async () => {
                          const ctx = Main.tabs.getSessionActionsContext();
                          const before = Main.session.getActiveTab();
                          const checkpoint = await Main.sessionActions.createDocumentCheckpoint(ctx, {
                            scope: 'workspace', reason: 'atlas-native-temporal-e4',
                            snapshotKind: 'manual-save', policyMode: 'manual-save',
                            captureRenderCacheBeforeSnapshot: true
                          });
                          const archive = await Main.sessionActions.serializeDocumentCheckpoint(
                            ctx, checkpoint, { useWorker: false });
                          const parsed = await Shared.graphArchive.parseArchiveBuffer(
                            await archive.arrayBuffer(), { fileName: 'temporal-reopen.graph' });
                          const saved = parsed.session.tabs.find(item => item.type === 'line');
                          const restored = await Main.sessionActions.applyArchiveBlob(ctx, archive, {
                            fileName: 'temporal-reopen.graph', loadMode: 'replace'
                          });
                          return { bytes: archive.size, status: restored?.status,
                            oldTab: before.id, newTab: Main.session.getActiveTab()?.id,
                            savedCoordinate: saved?.payload?.config?.prismXCoordinate,
                            savedRows: saved?.payload?.data?.slice(1, 10),
                            activeRows: Main.session.getActiveTab()?.payload?.data?.slice(1, 10),
                            activeCoordinate: Main.session.getActiveTab()?.payload?.config?.prismXCoordinate };
                        }''')
                        assert result['status'] == 'loaded' and result['bytes'] > 0, result
                        assert result['newTab'] != result['oldTab'], result
                        assert result['savedRows'] == before['rows'], result
                        assert result['activeRows'] == before['rows'], result
                        assert result['savedCoordinate'] == before['prismXCoordinate'], result
                        assert result['activeCoordinate'] == before['prismXCoordinate'], result
                        page.wait_for_function("() => document.querySelectorAll('#linePlot svg').length > 0",
                                               timeout=25000)
                        after = page.evaluate('''() => ({
                          paths: document.querySelectorAll('#linePlot svg path').length,
                          values: Main.session.getActiveTab()?.payload?.data?.slice(1, 10) })''')
                        assert after['paths'] > 0 and after['values'] == before['rows'], after
                        assert not errors, errors
                    outcomes.append({'project': relative, 'component': component,
                                     'sourceRows': before['count'], 'svgRendered': True,
                                     'actualReopening': component == 'line',
                                     'originalNumericXPreserved': component == 'line'})
                finally:
                    page.close()
        finally:
            browser.close()
    print(json.dumps({'status': 'PASS', 'visualLevel': 'real Graphitix SVG geometry, not Prism PNG pixel parity',
                      'referenceGraphFamilies': 3, 'cases': outcomes,
                      'PrismNativeWritebackCertified': False}, indent=2))


if __name__ == '__main__':
    main()
