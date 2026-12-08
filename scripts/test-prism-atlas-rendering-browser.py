#!/usr/bin/env python3
"""Chromium E3 geometry check against an independently Prism-authored project.

The source project's original CSV and Prism-exported PNG must be supplied in
an external reference atlas. No Prism source/statistical results are bundled,
imported into Graphitix statistical state, or rewritten by this test.

This is an SVG/owner-state test, not pixel-difference certification or a native
Prism Open/Save/Reopen certification. File-local scripts are injected because
this environment may prohibit localhost access; browser engine is real Chromium.
"""
from __future__ import annotations

import argparse
import csv
import io
import math
import re
from pathlib import Path
from zipfile import ZipFile


def build_inline_application(root: Path) -> str:
    markup = (root / 'index.html').read_text(encoding='utf-8-sig')

    def inline_script(match: re.Match[str]) -> str:
        relative = match.group(2).split('?', 1)[0]
        source = root / relative
        if not source.is_file():
            raise AssertionError(f'Missing local JavaScript dependency: {source}')
        content = source.read_text(encoding='utf-8-sig').replace('</script', '<\\/script')
        return f'<script data-local-source="{relative}">\n{content}\n</script>'

    markup = re.sub(r'<script([^>]*?)\s+src=["\']([^"\']+)["\']([^>]*)>\s*</script>',
                    inline_script, markup, flags=re.I)
    markup = re.sub(r'<link\b[^>]*rel=["\']stylesheet["\'][^>]*href=["\']([^"\']+)["\'][^>]*>',
                    lambda match: '<style>\n' + (root / match.group(1)).read_text(encoding='utf-8-sig')
                    + '\n</style>', markup, flags=re.I)
    # Keep original page inline scripts in their original order and after app DOM
    # initialization, as required by index.html's normal loading contract.
    scripts: list[str] = []
    markup = re.sub(r'<script\b[^>]*>[\s\S]*?</script>',
                    lambda match: scripts.append(match.group(0)) or '', markup, flags=re.I)
    return markup.replace('</body>', '\n'.join(scripts) + '\n</body>')


def independent_native_means(project: Path) -> tuple[list[str], list[float], int]:
    with ZipFile(project) as archive:
        candidates = [name for name in archive.namelist()
                      if re.fullmatch(r'data/tables/[^/]+/data\.csv', name)]
        if len(candidates) != 1:
            raise AssertionError(f'Expected exactly one independent source table, got {candidates}')
        rows = list(csv.reader(io.StringIO(archive.read(candidates[0]).decode('utf-8-sig'))))
        if len(rows) != 4:
            raise AssertionError('Unexpected independent category count')
        labels = [row[0] for row in rows]
        measurements = [[float(value) for value in row[1:] if value != ''] for row in rows]
        if len(set(len(values) for values in measurements)) != 1:
            raise AssertionError('Unexpected native replicate shape')
        return labels, [sum(values) / len(values) for values in measurements], len(measurements[0])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('atlas', type=Path)
    parser.add_argument('--chromium-path', type=Path, default=None)
    parser.add_argument('--screenshot', type=Path, default=None)
    args = parser.parse_args()
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise SystemExit('Install Chromium Playwright: python -m pip install playwright') from exc
    root = Path(__file__).resolve().parent.parent
    project = args.atlas.resolve() / 'rainbow-individual-values' / 'rainbow-individual-values.prism'
    reference = project.with_name('Data 1.png')
    if not project.is_file() or not reference.is_file():
        raise SystemExit('The original Prism project and independently exported PNG are required')
    categories, native_means, source_count = independent_native_means(project)
    assert categories == ['a', 'b', 'c', 'd'] and source_count == 5
    with sync_playwright() as playwright:
        launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        if args.chromium_path is not None:
            launch['executable_path'] = str(args.chromium_path.resolve())
        browser = playwright.chromium.launch(**launch)
        try:
            page = browser.new_page(viewport={'width': 1550, 'height': 1000})
            page_errors: list[str] = []
            draw_errors: list[str] = []
            page.on('pageerror', lambda error: page_errors.append(str(error)))
            page.on('console', lambda message: draw_errors.append(message.text)
                    if message.type == 'error' else None)
            page.set_content(build_inline_application(root), wait_until='domcontentloaded', timeout=60000)
            # These are the very same local libraries and component bundle that
            # the normal app loads dynamically. No fake renderer or data model.
            dependencies = [
                'libs/jszip.min.js', 'libs/pako.min.js',
                'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                'js/components/boxIndexedStylesModel.js', 'js/components/box.js'
            ]
            for name in dependencies:
                page.add_script_tag(content=(root / name).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const realLoader = Main.components.loadComponentBundle;
              Main.components.loadComponentBundle = (type, options) =>
                Components?.[type] ? Promise.resolve(Components[type]) : realLoader(type, options);
            }''')
            page.locator('#welcomeGraphFileInput').set_input_files(str(project))
            page.wait_for_function('''() => {
              const tab = Main.session.getActiveTab();
              return tab?.type === 'box' && document.querySelectorAll('[data-category-summary="1"]')
                .length === 4 && document.querySelector('#boxPlot svg');
            }''', timeout=45000)
            result = page.evaluate('''() => {
              const tab = Main.session.getActiveTab();
              const groups = [...document.querySelectorAll('[data-category-summary="1"]')];
              const tickLabels = [...document.querySelectorAll('[data-box-x-tick-label="1"]')];
              return {
                tabId: tab.id,
                projection: tab.payload?.config?.prismGraphPresentation,
                summaryMode: tab.payload?.config?.individualSummary,
                labels: tickLabels.map(el => ({ name: el.textContent, x: Number(el.getAttribute('x')) })),
                summaries: groups.map(group => {
                  const line = group.querySelector('line[data-summary-line="1"]');
                  return {
                    index: Number(group.dataset.categoryIndex),
                    mean: Number(group.dataset.summaryValue),
                    count: Number(group.dataset.summaryCount),
                    orientation: line?.getAttribute('x1') !== line?.getAttribute('x2') ? 'vertical' : 'horizontal',
                    x1: Number(line?.getAttribute('x1')), x2: Number(line?.getAttribute('x2')),
                    y1: Number(line?.getAttribute('y1')), y2: Number(line?.getAttribute('y2')),
                    stroke: line?.getAttribute('stroke')
                  };
                }),
                perTraceSummaryCount: document.querySelectorAll('[data-summary][data-trace]').length,
                symbolCount: document.querySelectorAll('[data-individual] circle, [data-individual] path, [data-individual] ellipse').length,
                individualGroupCount: document.querySelectorAll('[data-individual]').length,
                sourceValues: (tab.payload?.data || []).slice(2).flat().filter(value =>
                  value !== '' && value != null && Number.isFinite(Number(value))).length,
                capturedProjection: Components.box.getPayload({tabId: tab.id})?.config?.prismGraphPresentation
              };
            }''')
            assert result['projection'] == {
                'version': 1, 'kind': 'grouped-category-summary',
                'summaryScope': 'category', 'nativeSummary': 'mean-point'
            }, result['projection']
            assert result['capturedProjection'] == result['projection'], 'Owner capture lost projection'
            assert result['summaryMode'] == 'mean-point'
            assert result['perTraceSummaryCount'] == 0, 'Regression: 20 incorrect individual summary markers'
            assert len(result['summaries']) == len(categories)
            assert [entry['name'] for entry in result['labels']] == categories
            for expected_index, entry in enumerate(result['summaries']):
                assert entry['index'] == expected_index
                assert entry['count'] == source_count, entry
                assert math.isclose(entry['mean'], native_means[expected_index],
                                    abs_tol=1e-9, rel_tol=1e-12), entry
                assert entry['orientation'] == 'vertical'
                assert math.isclose(entry['y1'], entry['y2'], abs_tol=1e-8), entry
                assert entry['x2'] - entry['x1'] > 20, 'Prism category bar should span its category band'
                assert math.isclose((entry['x1'] + entry['x2']) / 2,
                                    result['labels'][expected_index]['x'], abs_tol=1e-6)
            assert result['sourceValues'] == 20, 'Original observation values must remain in owner data'
            assert result['individualGroupCount'] >= 1, 'Original point glyph layer must be visible'
            assert not page_errors and not draw_errors, (page_errors, draw_errors)
            if args.screenshot:
                args.screenshot.resolve().parent.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(args.screenshot.resolve()), full_page=False)
            # Exercise Graphitix's actual canonical .graph checkpoint, archive
            # serializer, parser and workspace restore path. Do not replace this
            # with a JSON stringify/parse roundtrip of a component payload.
            reopened = page.evaluate('''async () => {
              const ctx = Main.tabs.getSessionActionsContext();
              const before = Main.session.getActiveTab();
              const checkpoint = await Main.sessionActions.createDocumentCheckpoint(ctx, {
                scope: 'workspace', reason: 'atlas-render-roundtrip',
                snapshotKind: 'manual-save', policyMode: 'manual-save',
                captureRenderCacheBeforeSnapshot: true
              });
              const archive = await Main.sessionActions.serializeDocumentCheckpoint(ctx, checkpoint,
                { useWorker: false });
              const parsed = await Shared.graphArchive.parseArchiveBuffer(await archive.arrayBuffer(),
                { fileName: 'atlas-rainbow-reopen.graph' });
              const source = checkpoint.snapshot.tabs.find(tab => tab.runtimeTabId === before.id);
              const inArchive = parsed.session.tabs.find(tab => tab.type === 'box');
              if (!source || !inArchive || parsed.session.tabs.length !== 1) {
                throw new Error('Invalid native Prism .graph snapshot lineage');
              }
              const restored = await Main.sessionActions.applyArchiveBlob(ctx, archive, {
                fileName: 'atlas-rainbow-reopen.graph', loadMode: 'replace'
              });
              const after = Main.session.getActiveTab();
              return {
                beforeTabId: before.id, afterTabId: after?.id,
                scope: restored?.scope, status: restored?.status,
                bytes: archive.size,
                checkpointProjection: source.payload?.config?.prismGraphPresentation,
                archivedProjection: inArchive.payload?.config?.prismGraphPresentation,
                activeProjection: after?.payload?.config?.prismGraphPresentation,
                sourceCount: Array.isArray(inArchive.payload?.data)
                  ? inArchive.payload.data.slice(2).flat().filter(value =>
                      value !== '' && value != null && Number.isFinite(Number(value))).length : null
              };
            }''')
            assert reopened['status'] == 'loaded' and reopened['scope'] == 'workspace', reopened
            assert reopened['bytes'] > 0 and reopened['beforeTabId'] != reopened['afterTabId'], reopened
            assert reopened['checkpointProjection'] == result['projection'], reopened
            assert reopened['archivedProjection'] == result['projection'], reopened
            assert reopened['activeProjection'] == result['projection'], reopened
            assert reopened['sourceCount'] == 20, reopened
            page.wait_for_function('''() => {
              const tab = Main.session.getActiveTab();
              return tab?.type === 'box' && document.querySelectorAll('[data-category-summary="1"]').length === 4;
            }''', timeout=30000)
            after = page.evaluate('''() => ({
              activeTabId: Main.session.getActiveTab()?.id,
              summaries: [...document.querySelectorAll('[data-category-summary="1"]')]
                .map(node => ({ index: Number(node.dataset.categoryIndex),
                  mean: Number(node.dataset.summaryValue),
                  count: Number(node.dataset.summaryCount) })),
              ownerProjection: Components.box.getPayload({ tabId: Main.session.getActiveTab().id })
                ?.config?.prismGraphPresentation
            })''')
            assert after['activeTabId'] == reopened['afterTabId']
            assert after['ownerProjection'] == result['projection'], after
            assert len(after['summaries']) == 4
            for index, summary in enumerate(after['summaries']):
                assert summary['index'] == index and summary['count'] == source_count
                assert math.isclose(summary['mean'], native_means[index], abs_tol=1e-9), summary
            assert not page_errors and not draw_errors, (page_errors, draw_errors)
            print('PASS: independent Prism native rainbow: 4 rendered category means from '
                  '20 preserved observations, owner capture + canonical workspace .graph '
                  'serialize/parse/reopen with new owner ID and identical recomputed means; '
                  'no duplicate per-trace summaries or Chromium errors. '
                  'Native pixel parity, multi-tab isolation and installed Prism E5 remain uncertified.')
        finally:
            browser.close()


if __name__ == '__main__':
    main()
