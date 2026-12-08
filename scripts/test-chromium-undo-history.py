#!/usr/bin/env python3
"""Real Chromium ownership and persistence regressions for AG Grid history.

The test loads shipped scripts into Chromium (no fake grid or stubbed session).
"""
from __future__ import annotations
import importlib.util
import json
import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('graphitix_browser', ROOT / 'scripts/test-prism-atlas-rendering-browser.py')
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, **({'executable_path': os.environ.get('GRAPHITIX_CHROMIUM') or shutil.which('chromium')}
                                            if (os.environ.get('GRAPHITIX_CHROMIUM') or shutil.which('chromium')) else {}), args=['--no-sandbox', '--disable-dev-shm-usage'])
    try:
        page = browser.new_page(viewport={'width': 1450, 'height': 900})
        errors = []
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_content(harness.build_inline_application(ROOT), wait_until='domcontentloaded', timeout=60000)
        for rel in ('libs/jszip.min.js', 'libs/pako.min.js', 'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                    'js/components/boxIndexedStylesModel.js', 'js/components/box.js', 'js/components/scatter.js', 'js/components/line.js'):
            page.add_script_tag(content=(ROOT / rel).read_text(encoding='utf-8-sig'))
        page.evaluate('''() => {
          const original = Main.components.loadComponentBundle;
          Main.components.loadComponentBundle = (type, options) =>
            Components?.[type] ? Promise.resolve(Components[type]) : original(type, options);
        }''')
        result = page.evaluate('''async () => {
          const open = async type => {
            if (!Main.session.getActiveTab()?.isWelcome) Main.tabs.handleAddTabClick();
            return Main.tabs.launchWelcomeGraph(type, {loadExample:true, reason:'history-regression'});
          };
          const getHot = type => type === 'box' ? Components.box.__getState().ensureHotForActiveTab()
            : Components[type].__ensureHotForActiveTab();
          const cases = [];
          for (const type of ['box', 'box', 'scatter', 'line']) {
            await open(type);
            const tab = Main.session.getActiveTab();
            const hot = getHot(type);
            if (!hot) throw new Error('missing table for ' + type);
            const data = hot.getData();
            const r = 2, c = 1;
            const initial = data[r][c];
            const edited = (Number(initial) || 10) + 37 + cases.length;
            const changes = [];
            hot.addHook('afterChange', (ch, source)=>{
              if (String(source).startsWith('UndoRedo.')) changes.push({source, count: ch?.length || 0});
            });
            hot.setDataAtCell(r,c,edited,'edit');
            const edit = [hot.getDataAtCell(r,c), tab.payload.data[r][c]];
            const undo = hot.undo();
            const undone = [hot.getDataAtCell(r,c), tab.payload.data[r][c]];
            const redo = hot.redo();
            const redone = [hot.getDataAtCell(r,c), tab.payload.data[r][c]];
            const undoAgain = hot.undo();
            const final = [hot.getDataAtCell(r,c), tab.payload.data[r][c]];
            cases.push({type, tabId:tab.id, r, c, initial, edited, edit, undo, undone, redo, redone,
              undoAgain, final, changes});
          }
          const boxTabs = cases.filter(x=>x.type==='box');
          if (Main.session.getTabById) {
            for (const row of cases) {
              const t = Main.session.workspaceState.tabs.find(t=>t.id===row.tabId);
              row.inactivePayload = t?.payload?.data?.[row.r]?.[row.c];
            }
          }
          const ctx=Main.tabs.getSessionActionsContext();
          const checkpoint=await Main.sessionActions.createDocumentCheckpoint(ctx,{
            scope:'workspace',reason:'history-regression',snapshotKind:'manual-save',
            policyMode:'manual-save',captureRenderCacheBeforeSnapshot:true});
          const zip=await Main.sessionActions.serializeDocumentCheckpoint(ctx,checkpoint,{useWorker:false});
          const parsed=await Shared.graphArchive.parseArchiveBuffer(await zip.arrayBuffer(),{fileName:'history.graph'});
          for (const row of cases) {
            const tab=parsed.session.tabs[cases.indexOf(row)];
            row.archived=tab?.payload?.data?.[row.r]?.[row.c];
          }
          const restored=await Main.sessionActions.applyArchiveBlob(ctx,zip,{fileName:'history.graph',loadMode:'replace'});
          for (const row of cases) {
            const tab=Main.session.workspaceState.tabs.filter(t=>!t.isWelcome)[cases.indexOf(row)];
            row.reopened=tab?.payload?.data?.[row.r]?.[row.c];
          }
          return {cases, restored:restored?.status, bytes:zip.size, tabs:parsed.session.tabs.length,

            archiveTabTypes: parsed.session.tabs.map(t=>t.type)};
        }''')
        for case in result['cases']:
            assert case['undo'] and case['redo'] and case['undoAgain'], case
            for phase in ('undone', 'final'):
                assert case[phase] == [case['initial'], case['initial']], case
            assert case['redone'] == [case['edited'], case['edited']], case
            assert case['edit'] == [case['edited'], case['edited']], case
            for field in ('archived', 'reopened'):
                assert case[field] == case['initial'], case
            assert len(case['changes']) == 3, case
            assert case.get('inactivePayload', case['initial']) == case['initial'], case
        assert result['restored'] == 'loaded', result
        assert not errors, errors
        print(json.dumps({'status':'PASS', 'tested':[(x['type'],x['tabId']) for x in result['cases']],
                          'checks':'edit/undo/redo/undo, owner payload, inactive tab, archive, reopen',
                          'archiveBytes':result['bytes'], 'pageErrors':errors}, indent=2))
    finally:
        browser.close()
