#!/usr/bin/env python3
"""Mounted Chromium: native Prism correlation settings, computation, and .graph reopen.

Uses Graphitix's production welcome/import/Heatmap/session/archive code. Native
statistics are never loaded for the rendered graph or the computed DataView.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
if len(sys.argv) != 4:
    raise SystemExit('Usage: python scripts/test-prism-correlation-options-browser.py <native.prism> <90|95|99> <true|false>')
FIXTURE = Path(sys.argv[1]).resolve()
CONFIDENCE = int(sys.argv[2])
COMPLETE_ROWS = sys.argv[3].lower() == 'true'
assert FIXTURE.is_file() and CONFIDENCE in (90, 95, 99)
assert sys.argv[3].lower() in ('true', 'false')


def inline_script(match):
    source = match.group(2).split('?')[0]
    return '<script>\n' + (ROOT / source).read_text(encoding='utf-8-sig').replace('</script', '<\\/script') + '\n</script>'


markup = (ROOT / 'index.html').read_text(encoding='utf-8')
markup = re.sub(r'<script([^>]*?)\s+src=["\']([^"\']+)["\']([^>]*)>\s*</script>',
                inline_script, markup, flags=re.I)
markup = re.sub(r'<link\b[^>]*rel=["\']stylesheet["\'][^>]*href=["\']([^"\']+)["\'][^>]*>',
                lambda match: '<style>\n' + (ROOT / match.group(1)).read_text(encoding='utf-8-sig') + '\n</style>',
                markup, flags=re.I)
scripts = []
markup = re.sub(r'<script\b[^>]*>[\s\S]*?</script>', lambda match: scripts.append(match.group(0)) or '',
                markup, flags=re.I)
markup = markup.replace('</body>', '\n'.join(scripts) + '\n</body>')

with sync_playwright() as playwright:
    executable = Path('/usr/bin/chromium')
    browser = playwright.chromium.launch(headless=True,
        args=['--no-sandbox', '--disable-dev-shm-usage'],
        **({'executable_path': str(executable)} if executable.is_file() else {}))
    try:
        page = browser.new_page(viewport={'width': 1510, 'height': 960})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_content(markup, wait_until='domcontentloaded', timeout=65000)
        for source in ('libs/jszip.min.js', 'libs/pako.min.js', 'js/components/heatmap.js'):
            page.add_script_tag(content=(ROOT / source).read_text(encoding='utf-8-sig'))
        page.evaluate('''() => {
          const original = Main.components.loadComponentBundle;
          Main.components.loadComponentBundle = (component, opts) =>
            window.Components?.[component] ? Promise.resolve(window.Components[component])
            : original(component, opts);
        }''')
        print('BROWSER START', FIXTURE.name, CONFIDENCE, COMPLETE_ROWS, flush=True)
        page.locator('#welcomeGraphFileInput').set_input_files(str(FIXTURE), timeout=15000)
        page.wait_for_function('''() => {
          const tab = Main.session.getActiveTab();
          return tab?.type === 'heatmap'
            && (tab.payload?.dataViews?.views?.length || 0) >= 2
            && document.querySelector('#heatmapMethod')?.value === 'spearman';
        }''', timeout=40000)
        print('BROWSER IMPORTED', flush=True)
        page.wait_for_function('''() => {
          const tab = Main.session.getActiveTab();
          return Components.heatmap.__testHooks.getSession(tab.id)?.results?.stats?.type === 'correlation';
        }''', timeout=35000)
        print('BROWSER STATS READY', flush=True)
        snapshot = page.evaluate('''() => {
          const tab = Main.session.getActiveTab();
          const session = Components.heatmap.__testHooks.getSession(tab.id);
          const matrix = session.managers.hot.__heatmapDataViewsManager.getViews()
            .find(view => view.computationKey === 'heatmap:correlation-matrix');
          return { owner:tab.id, rows:tab.payload.data.length,
            rawRows:session.managers.hot.__heatmapDataViewsManager.getView('raw').data.length,
            options: {computeInference:session.state.controls.computeInference,
              showSignificance:session.state.controls.showSignificance,
              correlationConfidenceLevel:session.state.controls.correlationConfidenceLevel,
              excludeIncompleteRows:session.state.controls.excludeIncompleteRows},
            stats: {method:session.results.stats.method,
              pairs:session.results.stats.pairResults?.length,
              n:session.results.stats.pairResults?.[0]?.n,
              alpha:session.results.stats.inferenceLevel},
            computedReadOnly:matrix?.readOnly, computed:!!matrix,
            figure:document.querySelector('#heatmapPage')?.innerText?.slice(-1500)};
        }''')
        assert snapshot['options'] == dict(computeInference=True, showSignificance=False,
            correlationConfidenceLevel=CONFIDENCE, excludeIncompleteRows=COMPLETE_ROWS), snapshot
        assert snapshot['computed'], snapshot
        assert snapshot['stats']['method'] == 'spearman' and snapshot['stats']['pairs'] == 10, snapshot
        assert (snapshot['stats']['n'] == 41335 if COMPLETE_ROWS else 0 < snapshot['stats']['n'] < 43197), snapshot
        assert snapshot['rows'] == 43198, snapshot
        assert abs(snapshot['stats']['alpha'] - (1-CONFIDENCE/100)) < 1e-12, snapshot

        # Run production archive-save/reopen on the actual UI owner.
        print('BROWSER REOPEN BEGIN', flush=True)
        reopened = page.evaluate('''async () => {
          const oldOwner = Main.session.getActiveTab().id;
          const context = Main.tabs.getSessionActionsContext();
          const checkpoint = await Main.sessionActions.createDocumentCheckpoint(context, {
            scope:'workspace', reason:'correlation-options-reopen',
            snapshotKind:'archive-save', policyMode:'manual-save',
            captureRenderCacheBeforeSnapshot:true});
          const archive = await Main.sessionActions.serializeDocumentCheckpoint(
            context, checkpoint, {useWorker:false});
          const parsed = await Shared.graphArchive.parseArchiveBuffer(
            await archive.arrayBuffer(), {fileName:'correlation-options.graph'});
          const stored = parsed.session.tabs.find(tab => tab.type === 'heatmap');
          const persisted = stored?.payload?.config || stored?.payload?.presentation || null;
          const savedRows = stored?.payload?.data?.length || null;
          const result = await Main.sessionActions.applyArchiveBlob(context, archive, {
            fileName:'correlation-options.graph', loadMode:'replace'});
          const tab = Main.session.getActiveTab();
          const session = Components.heatmap.__testHooks.getSession(tab.id);
          return { status:result.status, archiveSize:archive.size,
            oldOwner, newOwner:tab.id, savedRows,
            persistedOptions: {confidence:persisted?.correlationConfidenceLevel,
              completeRows:persisted?.excludeIncompleteRows,
              inference:persisted?.computeInference},
            controls:session.state.controls,
            stats:session.results.stats && {
              method:session.results.stats.method,
              pairs:session.results.stats.pairResults?.length,
              n:session.results.stats.pairResults?.[0]?.n,
              confidence:session.results.stats.correlationConfidenceLevel,
              completeRows:session.results.stats.excludeIncompleteRows,
              computeInference:session.results.stats.computeInference,
              alpha:session.results.stats.inferenceLevel},
            rawRows:session.managers.hot.__heatmapDataViewsManager.getView('raw').data.length};
        }''')
        assert reopened['status'] == 'loaded' and reopened['newOwner'] != reopened['oldOwner'], reopened
        assert reopened['archiveSize'] > 1000, reopened
        print('RAW GRID ROW COUNT', snapshot['rawRows'], reopened['rawRows'], 'CANONICAL', snapshot['rows'], reopened['savedRows'], flush=True)
        assert reopened['savedRows'] == snapshot['rows'], reopened
        controls = reopened['controls']
        assert controls['computeInference'] is True and controls['showSignificance'] is False, reopened
        assert controls['correlationConfidenceLevel'] == CONFIDENCE, reopened
        assert controls['excludeIncompleteRows'] == COMPLETE_ROWS, reopened
        assert reopened['stats']['pairs'] == 10, reopened
        assert abs(reopened['stats']['alpha'] - (1-CONFIDENCE/100)) < 1e-12, reopened
        assert (reopened['stats']['n'] == 41335 if COMPLETE_ROWS else 0 < reopened['stats']['n'] < 43197), reopened
        assert not errors, errors[:6]
        print('PASS native mounted Chromium correlation option/reopen', {
            'confidence':CONFIDENCE, 'completeRows':COMPLETE_ROWS,
            'pairs':snapshot['stats']['pairs'], 'n':snapshot['stats']['n'],
            'archiveBytes':reopened['archiveSize'], 'reopenedOwner':reopened['newOwner']})
    finally:
        browser.close()
