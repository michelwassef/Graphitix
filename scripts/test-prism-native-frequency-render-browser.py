#!/usr/bin/env python3
"""Native Prism E2 Histogram comparison, not a source-retention E4 test.

Chromium is launched against the real Histogram component. The imported source
is read as raw observations and Graphitix recomputes the frequency view. The
native saved result CSV is consulted **only by this test** as an offline oracle.
The inline browser origin lacks secure storage, so linked Prism save/reopen
must be tested separately in a secure application origin.
"""
from pathlib import Path
from zipfile import ZipFile
import argparse
import csv
import io
import importlib.util

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    'graphitix_render_harness', ROOT / 'scripts/test-prism-atlas-rendering-browser.py'
)
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


def reference_rows(prism: Path):
    with ZipFile(prism) as archive:
        # The independent native histogram project has one frequency-value
        # result table. Find it by its actual content shape, not by a guessed
        # order in the archive or the Graphitix result.
        matches = []
        for name in archive.namelist():
            if not name.startswith('data/tables/') or not name.endswith('/data.csv'):
                continue
            text = archive.read(name).decode('utf-8-sig')
            records = list(csv.reader(io.StringIO(text)))
            if len(records) == 9 and all(len(row) == 3 and not row[0]
                  and row[1].strip() and row[2].strip() for row in records):
                try:
                    pairs = [(float(row[1]), int(row[2])) for row in records]
                except ValueError:
                    continue
                if sum(value for _, value in pairs) == 50:
                    matches.append(pairs)
        if len(matches) != 1:
            raise AssertionError('Expected exactly one native frequency table oracle')
        return matches[0]


def main():
    argp = argparse.ArgumentParser()
    argp.add_argument('prism', type=Path)
    argp.add_argument('--chromium-path', default='/usr/bin/chromium')
    args = argp.parse_args()
    reference = reference_rows(args.prism)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=args.chromium_path,
                                     args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            page = browser.new_page(viewport={'width': 1500, 'height': 980})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.set_content(HARNESS.build_inline_application(ROOT),
                             wait_until='domcontentloaded', timeout=60000)
            for rel in ('libs/jszip.min.js', 'libs/pako.min.js',
                        'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                        'js/components/boxIndexedStylesModel.js', 'js/components/box.js',
                        'js/components/hist.js'):
                page.add_script_tag(content=(ROOT / rel).read_text(encoding='utf-8-sig'))
            page.evaluate('''() => {
              const old = Main.components.loadComponentBundle;
              Main.components.loadComponentBundle = (type, opts) =>
                Components?.[type] ? Promise.resolve(Components[type]) : old(type, opts);
            }''')
            page.evaluate("() => Main.tabs.launchWelcomeGraph('hist', {reason:'native-hist-test'})")
            page.wait_for_function('''() => Main.session.getActiveTab()?.type === 'hist'
                && !!document.querySelector('#histFile')''', timeout=30000)
            page.evaluate('''() => {
              const input = document.querySelector('#histFile');
              input.dataset.prismGraphId = '9AD3A56D-AD19-4036-982C-5840E4D6A808';
              input.dataset.suppressPrismLimitations = 'true';
              window.__histImported = false;
              input.addEventListener('graphitix-table-import-complete',
                () => { window.__histImported = true; }, {once:true});
            }''')
            page.locator('#histFile').set_input_files(str(args.prism.resolve()), timeout=15000)
            page.wait_for_function('()=>window.__histImported === true', timeout=30000)
            tabs = page.evaluate('''() => Main.session.workspaceState.tabs
              .filter(tab => tab.type === 'hist').map(tab => tab.id)''')
            assert len(tabs) == 1, tabs
            page.evaluate('id => Main.tabs.activateTab(id, {reason:"native-hist-e2"})', tabs[0])
            page.wait_for_function('''() => {
              const mgr = document.querySelector('#histHotWrapper')?.__dataViewsOwner;
              return !!document.querySelector('#histSvg')
                && mgr?.getViews()?.some(v => v.computationKey === 'hist:frequency-table');
            }''', timeout=30000)
            result = page.evaluate('''() => {
              const mgr = document.querySelector('#histHotWrapper').__dataViewsOwner;
              const view = mgr.getViews().find(v => v.computationKey === 'hist:frequency-table');
              const raw = mgr.getView('raw');
              return {
                points: view.data.slice(1).map(row => [Number(row[0]), Number(row[1])]),
                sourceCount: raw.data.slice(1).filter(row =>
                  row[0] !== '' && Number.isFinite(Number(row[0]))).length,
                graphPublished: document.querySelectorAll('#histSvg rect').length > 0,
                sourceGraphTabs: Main.session.workspaceState.tabs.filter(tab => tab.type === 'box').length
              };
            }''')
            native_style = page.evaluate('''() => {
              const svg = document.querySelector('#histSvg');
              const tab = Main.session.getActiveTab();
              const c = tab?.payload?.config || {};
              const axes = [...svg.querySelectorAll('[data-axis-control="1"]')]
                .map(el=>({width:el.getAttribute('stroke-width'),length: Math.hypot(
                Number(el.getAttribute('x2'))-Number(el.getAttribute('x1')),
                Number(el.getAttribute('y2'))-Number(el.getAttribute('y1')))}));
              return { config: {title:c.title,xLabel:c.xLabel,yLabel:c.yLabel,
                axis:c.axis,fontStyles:c.fontStyles},
                texts:[...svg.querySelectorAll('text')].map(t=>t.textContent).filter(Boolean).slice(-12),
                axes, svg: {width:svg.getAttribute('width'),height:svg.getAttribute('height')}};
            }''')
            styled = native_style['config']
            assert styled['title'] == 'Frequency distribution', styled
            assert styled['xLabel'] == 'Bin Center' and styled['yLabel'] == 'Number of values', styled
            assert styled['axis']['strokeWidth'] == 1.9168, styled
            assert styled['axis']['tickIntervalX'] == 1 and styled['axis']['tickIntervalY'] == 5, styled
            assert styled['axis']['majorTickLengthX'] == styled['axis']['majorTickLengthY'] == 8, styled
            assert styled['fontStyles']['xTick']['fontFamily'] == 'Arial', styled
            assert styled['fontStyles']['xTick']['fontSize'] == '11pt', styled
            assert styled['fontStyles']['graphTitle']['fontSize'] == '14pt', styled
            lengths = [axis['length'] for axis in native_style['axes'] if axis['length'] > 0]
            assert len(lengths) == 2 and abs(lengths[0] - 288) < 1 and abs(lengths[1] - 192) < 1, native_style
            assert result['sourceCount'] == 50, result
            assert result['graphPublished'], result
            assert result['points'] == [list(pair) for pair in reference], (result, reference)
            # Exercise the ordinary Graphitix source-edit dependency, rather
            # than assuming that matching imported bins implies reactivity.
            baseline = page.evaluate('''() => {
              const manager = document.querySelector('#histHotWrapper').__dataViewsOwner;
              const view = manager.getViews().find(v => v.computationKey === 'hist:frequency-table');
              return {id: view.id, revision: view.revision,
                bins: view.data.slice(1).map(row => [Number(row[0]), Number(row[1])])};
            }''')
            cell = page.locator('#histHot [row-index="1"] [col-id="c0"]')
            cell.dblclick(timeout=10000)
            page.keyboard.press('ControlOrMeta+A')
            page.keyboard.type('585')
            page.keyboard.press('Enter')
            page.wait_for_function('''({id, revision}) => {
              const manager = document.querySelector('#histHotWrapper')?.__dataViewsOwner;
              const computed = manager?.getView(id);
              return computed && !computed.sourceDataStale && computed.revision > revision;
            }''', arg=baseline, timeout=30000)
            edited = page.evaluate('''id => {
              const manager = document.querySelector('#histHotWrapper').__dataViewsOwner;
              const view = manager.getView(id);
              return {bins: view.data.slice(1).map(row => [Number(row[0]), Number(row[1])]),
                rawEdited: manager.getView('raw').data.some(row => row.includes('585')),
                readOnly: view.readOnly !== false,
                active: Main.session.getActiveTab()?.type};
            }''', baseline['id'])
            assert edited['rawEdited'] and edited['active'] == 'hist', edited
            assert edited['bins'] != baseline['bins'], (baseline, edited)
            assert sum(row[1] for row in edited['bins']) == 50, edited
            # This is a bounded imported-owner .graph persistence check, not
            # proof that retained native Prism bytes survive source rebinds.
            archive = page.evaluate('''async () => {
              const ctx = Main.tabs.getSessionActionsContext();
              const checkpoint = await Main.sessionActions.createDocumentCheckpoint(ctx, {
                scope: 'workspace', reason: 'native-frequency-bounded-reopen',
                snapshotKind: 'archive-save', policyMode: 'manual-save',
                captureRenderCacheBeforeSnapshot: true
              });
              const blob = await Main.sessionActions.serializeDocumentCheckpoint(
                ctx, checkpoint, {useWorker: false});
              const reopened = await Main.sessionActions.applyArchiveBlob(ctx, blob, {
                fileName: 'native-frequency-bounded.graph', loadMode: 'replace'
              });
              return {size: blob.size, status: reopened?.status};
            }''')
            assert archive['size'] > 1000 and archive['status'] == 'loaded', archive
            page.wait_for_function('''() => {
              const manager = document.querySelector('#histHotWrapper')?.__dataViewsOwner;
              return Main.session.getActiveTab()?.type === 'hist'
                && manager?.getViews().some(v => v.computationKey === 'hist:frequency-table')
                && manager.getView('raw')?.data.some(row => row.includes('585'));
            }''', timeout=30000)
            reopened = page.evaluate('''() => {
              const manager = document.querySelector('#histHotWrapper').__dataViewsOwner;
              const view = manager.getViews().find(v => v.computationKey === 'hist:frequency-table');
              const svg = document.querySelector('#histSvg');
              const style = Main.session.getActiveTab()?.payload?.config || {};
              return {bins: view.data.slice(1).map(row => [Number(row[0]), Number(row[1])]),
                stale: view.sourceDataStale, active: Main.session.getActiveTab()?.type,
                title: style.title, xLabel: style.xLabel, yLabel: style.yLabel,
                strokeWidth: style.axis?.strokeWidth,
                fontSize: style.fontStyles?.graphTitle?.fontSize,
                axisLengths: [...(svg?.querySelectorAll('[data-axis-control="1"]') || [])]
                  .map(el => Math.hypot(Number(el.getAttribute('x2'))-Number(el.getAttribute('x1')),
                    Number(el.getAttribute('y2'))-Number(el.getAttribute('y1'))))
                  .filter(n => n > 0)};
            }''')
            assert reopened['bins'] == edited['bins'] and not reopened['stale'], reopened
            assert reopened['active'] == 'hist', reopened
            assert reopened['title'] == styled['title'] and reopened['xLabel'] == styled['xLabel'], reopened
            assert reopened['yLabel'] == styled['yLabel'] and reopened['strokeWidth'] == styled['axis']['strokeWidth'], reopened
            assert reopened['fontSize'] == styled['fontStyles']['graphTitle']['fontSize'], reopened
            assert len(reopened['axisLengths']) == 2 and abs(reopened['axisLengths'][0]-288) < 1, reopened
            assert abs(reopened['axisLengths'][1]-192) < 1, reopened
            assert not errors, errors
            print('PASS native Prism Histogram E2: 50 independent source observations, '
                  '9 recomputed frequency bins identical to Prism offline oracle; '
                  'graph rendered; source edit triggers recalculation. Bounded .graph reopen passes; Prism-byte source-link E4 not certified.')
        finally:
            browser.close()

if __name__ == '__main__':
    main()
