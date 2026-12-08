#!/usr/bin/env python3
"""Chromium contract: a recorded full-table replacement is an atomic owner mutation.

Uses shipped AG Grid, session code, and Box/Scatter/Line components.
Verifies both directions of history, independent tab ownership, and .graph reopen.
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

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, executable_path=os.environ.get('GRAPHITIX_CHROMIUM') or shutil.which('chromium'),
                                 args=['--no-sandbox', '--disable-dev-shm-usage'])
    try:
        page = browser.new_page(viewport={'width': 1490, 'height': 900})
        errors = []
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_content(harness.build_inline_application(ROOT), wait_until='domcontentloaded', timeout=60000)
        for rel in ('libs/jszip.min.js', 'libs/pako.min.js', 'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                    'js/components/boxIndexedStylesModel.js', 'js/components/box.js', 'js/components/scatter.js',
                    'js/components/line.js', 'js/components/hist.js'):
            page.add_script_tag(content=(ROOT / rel).read_text(encoding='utf-8-sig'))
        page.evaluate('''() => {
          const original = Main.components.loadComponentBundle;
          Main.components.loadComponentBundle = (type, options) =>
            Components?.[type] ? Promise.resolve(Components[type]) : original(type, options);
        }''')
        result = page.evaluate('''async () => {
          const open = async type => {
            if (!Main.session.getActiveTab()?.isWelcome) Main.tabs.handleAddTabClick();
            await Main.tabs.launchWelcomeGraph(type, {loadExample:true, reason:'bulk-persistence-regression'});
            return Main.session.getActiveTab();
          };
          const getHot = type => type === 'box'
            ? Components.box.__getState().ensureHotForActiveTab()
            : type === 'hist' ? Components.hist.__getState().hot
              : Components[type].__ensureHotForActiveTab();
          const cases = [];
          for (const type of ['box','box','scatter','line']) {
            const tab = await open(type);
            const hot = getHot(type);
            if(!hot) throw new Error('no hot: ' + type);
            const r = 2, c = 1;
            const original = hot.getDataAtCell(r,c);
            const matrix = hot.getData().map(row=>row.slice());
            const next = (Number(original)||10) + 51 + cases.length;
            matrix[r][c] = next;
            const events=[];
            hot.addHook('afterLoadData', info=>events.push(info?.source));
            hot.loadData(matrix,{source:'bulk-user-replace',recordUndo:true,undoLabel:'bulk-persistence'});
            const edit = [hot.getDataAtCell(r,c),tab.payload.data[r][c]];
            const undo = hot.undo();
            const undone = [hot.getDataAtCell(r,c),tab.payload.data[r][c]];
            const redo = hot.redo();
            const redone = [hot.getDataAtCell(r,c),tab.payload.data[r][c]];
            const lastUndo = hot.undo();
            const final = [hot.getDataAtCell(r,c),tab.payload.data[r][c]];
            cases.push({type,tabId:tab.id,r,c,original,next,edit,undo,undone,redo,redone,lastUndo,final,events});
          }
          // Inactive history must not publish into the currently active Box tab.
          const first = cases[0], second = cases[1];
          Main.tabs.activateTab(first.tabId,{reason:'history-owner-check'});
          const firstOwner = Main.session.workspaceState.tabs.find(t=>t.id===first.tabId);
          const secondOwner = Main.session.workspaceState.tabs.find(t=>t.id===second.tabId);
          const boxA = Components.box.__getState().ensureHotForActiveTab();
          const currentA = firstOwner.payload.data[first.r][first.c];
          const replacementA = boxA.getData().map(row=>row.slice());
          replacementA[first.r][first.c]=177.5;
          boxA.loadData(replacementA,{source:'bulk-user-replace',recordUndo:true});
          const stateA=[firstOwner.payload.data[first.r][first.c],secondOwner.payload.data[second.r][second.c]];
          Main.tabs.activateTab(second.tabId,{reason:'history-owner-check'});
          const stateB=[firstOwner.payload.data[first.r][first.c],secondOwner.payload.data[second.r][second.c]];
          Main.tabs.activateTab(first.tabId,{reason:'history-owner-check'});
          const undoA=Components.box.__getState().ensureHotForActiveTab().undo();
          const stateUndoA=[firstOwner.payload.data[first.r][first.c],secondOwner.payload.data[second.r][second.c]];
          // The CSV/table import helper must use that same owner transaction,
          // rather than updating AG Grid via updateSettings({data}) only.
          Main.tabs.activateTab(second.tabId,{reason:'table-import-transaction'});
          const boxB=Components.box.__getState().ensureHotForActiveTab();
          const sourceBefore=boxB.getDataAtCell(second.r,second.c);
          const importMatrix=[['Label','Value'], ['A',22.1], ['B',987.5]];
          const importResult=Shared.tableImport.processRows(importMatrix,boxB,{
            debugLabel:'bulk-persistence-csv',startRow:0,startCol:0
          });
          const importEdit=[boxB.getDataAtCell(second.r,second.c),secondOwner.payload.data[second.r][second.c]];
          const importUndo=boxB.undo();
          const importUndone=[boxB.getDataAtCell(second.r,second.c),secondOwner.payload.data[second.r][second.c]];
          const importRedo=boxB.redo();
          const importRedone=[boxB.getDataAtCell(second.r,second.c),secondOwner.payload.data[second.r][second.c]];
          const importFinalUndo=boxB.undo();
          const importFinal=[boxB.getDataAtCell(second.r,second.c),secondOwner.payload.data[second.r][second.c]];
          const imported={fullReplace:importResult?.fullReplace,sourceBefore,importEdit,importUndo,
            importUndone,importRedo,importRedone,importFinalUndo,importFinal};
          // A full-table clipboard paste must create exactly one undo entry,
          // not both a loadData history step and a clipboard snapshot.
          const priorHistory=Shared.undoManager.getTabHistoryInfo(second.tabId);
          const pasteEvent={
            preventDefault(){},stopPropagation(){},
            clipboardData:{getData(type){return type==='text/plain'
              ? 'Label\\tValue\\nA\\t22.1\\nB\\t246.75' : '';}}
          };
          const pasteResult=await Shared.tableImport.handlePaste(pasteEvent,boxB,{
            startRow:0,startCol:0,debugLabel:'bulk-persistence-paste'
          });
          const afterHistory=Shared.undoManager.getTabHistoryInfo(second.tabId);
          const pasted=[boxB.getDataAtCell(second.r,second.c),secondOwner.payload.data[second.r][second.c]];
          const pasteUndo=boxB.undo();
          const undonePaste=[boxB.getDataAtCell(second.r,second.c),secondOwner.payload.data[second.r][second.c]];
          const pastedState={fullReplace:pasteResult?.fullReplace,priorHistory,afterHistory,
            pasted,pasteUndo,undonePaste};
          // Restore every tab's original value before saving.
          const ctx=Main.tabs.getSessionActionsContext();
          const checkpoint=await Main.sessionActions.createDocumentCheckpoint(ctx,{scope:'workspace',reason:'bulk-history',
             snapshotKind:'manual-save',policyMode:'manual-save',captureRenderCacheBeforeSnapshot:true});
          const zip=await Main.sessionActions.serializeDocumentCheckpoint(ctx,checkpoint,{useWorker:false});
          const parsed=await Shared.graphArchive.parseArchiveBuffer(await zip.arrayBuffer(),{fileName:'bulk.graph'});
          for(const row of cases){
            const tab=parsed.session.tabs[cases.indexOf(row)];
            row.archived=tab?.payload?.data?.[row.r]?.[row.c];
          }
          const restored=await Main.sessionActions.applyArchiveBlob(ctx,zip,{fileName:'bulk.graph',loadMode:'replace'});
          for(const row of cases){
            const tab=Main.session.workspaceState.tabs.filter(t=>!t.isWelcome)[cases.indexOf(row)];
            row.reopened=tab?.payload?.data?.[row.r]?.[row.c];
          }
          return {cases,stateA,stateB,undoA,stateUndoA,currentA,imported,pastedState,
            restored:restored?.status,bytes:zip.size};
        }''')
        for case in result['cases']:
            assert case['edit'] == [case['next'], case['next']], case
            assert case['undo'] and case['redo'] and case['lastUndo'], case
            assert case['undone'] == [case['original'], case['original']], case
            assert case['redone'] == [case['next'], case['next']], case
            assert case['final'] == [case['original'], case['original']], case
            assert case['archived'] == case['original'], case
            assert case['reopened'] == case['original'], case
            assert case['events'].count('bulk-user-replace') >= 1, case
        assert result['undoA'], result
        assert result['stateA'] == [177.5, result['cases'][1]['original']], result
        assert result['stateB'] == result['stateA'], result
        assert result['stateUndoA'] == [result['cases'][0]['original'], result['cases'][1]['original']], result
        imported=result['imported']
        assert imported['fullReplace'] is True, imported
        assert imported['importEdit'] == [987.5, 987.5], imported
        assert imported['importUndo'] and imported['importRedo'] and imported['importFinalUndo'], imported
        assert imported['importUndone'] == [imported['sourceBefore'], imported['sourceBefore']], imported
        assert imported['importRedone'] == [987.5, 987.5], imported
        assert imported['importFinal'] == [imported['sourceBefore'], imported['sourceBefore']], imported
        pasted=result['pastedState']
        assert pasted['fullReplace'] is True, pasted
        assert pasted['pasted'] == ['246.75','246.75'], pasted
        assert pasted['pasteUndo'] and pasted['undonePaste'] == [imported['sourceBefore']]*2, pasted
        assert pasted['afterHistory']['pointer'] == pasted['priorHistory']['pointer'] + 1, pasted
        assert result['restored'] == 'loaded', result
        assert not errors, errors
        print(json.dumps({'status':'PASS','cases':[(c['type'],c['tabId']) for c in result['cases']],
                          'scope':'bulk replace/undo/redo + CSV import + clipboard one-step history + two Box tabs + archive/reopen',
                          'pageErrors':errors,'bytes':result['bytes']},indent=2))
    finally:
        browser.close()
