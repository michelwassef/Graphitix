#!/usr/bin/env python3
"""Chromium native XY correlation import, owner edit, owner isolation and .graph replay."""
from __future__ import annotations
import re
import sys
import json
import zipfile
import tempfile
from pathlib import Path

# The optional second argument checks a parameter-only 90/99% fixture variant.
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else None
EXPECTED_CONFIDENCE = int(sys.argv[2]) if len(sys.argv)>2 else 95
JOINT = "--joint" in sys.argv[3:]
FIT_CONFIDENCE = 95 if JOINT else EXPECTED_CONFIDENCE
if EXPECTED_CONFIDENCE not in (90,95,99):
    raise SystemExit('Confidence must be 90, 95, or 99')
if SOURCE is None or not SOURCE.is_file():
    raise SystemExit('Usage: python scripts/test-prism-xy-correlation-browser.py <atlas/seeds/user-figure-pnas/baseline.prism>')
# Controlled compound fixture: use two genuine Prism parameter schemas with
# one real XY source. This does NOT assert Prism computed a joint numerical
# analysis, and intentionally carries no OLS results.json into the importer.
fixture_directory = tempfile.TemporaryDirectory(prefix='graphitix-xy-joint-') if JOINT else None
if JOINT:
    regression_source = SOURCE.parents[1] / 'user-e-distances-copie' / 'baseline.prism'
    if not regression_source.is_file():
        raise SystemExit(f'Missing original Prism regression parameter fixture: {regression_source}')
    target = Path(fixture_directory.name) / 'controlled-joint-xy.prism'
    with zipfile.ZipFile(SOURCE) as correlation_zip, zipfile.ZipFile(regression_source) as ols_zip, \
            zipfile.ZipFile(target,'w') as output:
        document = json.loads(correlation_zip.read('document.json'))
        native_id = 'EC131AA7-B2B0-4D42-9909-BATCHXY011116'
        source_id = '02D60789-2128-4D31-A9A1-37D4FFD4C564'
        y_id = '37455431-2758-44DB-AF66-8F7E5E2C6C6E'
        original_id = '9B5C2E3E-6C2F-4F8D-B835-FE7B1476BE2E'
        ols_sheet = json.loads(ols_zip.read(f'analyses/{original_id}/sheet.json'))
        ols_sheet.update(uid=native_id, title='Controlled companion OLS',
                         isCalculated=False, resultSheets=[], currentResultSheet=None,
                         preferredResultSheet=None)
        ols_sheet['inputDataSets'] = [{'uid':y_id,'title':'Y','idx':'A'}]
        ols_sheet['inputSheets'] = [{'uid':source_id,'title':'EZH2/EZH1 ratio versus MKI67 bulk'}]
        document['sheets']['analyses'].append(native_id)
        for entry in correlation_zip.infolist():
            if entry.is_dir():
                continue
            contents = (json.dumps(document).encode() if entry.filename=='document.json'
                        else correlation_zip.read(entry.filename))
            output.writestr(entry, contents)
        output.writestr(f'analyses/{native_id}/sheet.json',json.dumps(ols_sheet))
        output.writestr(f'analyses/{native_id}/parameters.json',
                        ols_zip.read(f'analyses/{original_id}/parameters.json'))
    SOURCE = target
markup=(ROOT/'index.html').read_text(encoding='utf8')
def inline_script(m):
    rel=m.group(2).split('?')[0]
    return '<script data-source="'+rel+'">\n'+(ROOT/rel).read_text(encoding='utf-8-sig').replace('</script','<\\/script')+'\n</script>'
markup=re.sub(r'<script([^>]*?)\s+src=["\']([^"\']+)["\']([^>]*)>\s*</script>',inline_script,markup,flags=re.I)
markup=re.sub(r'<link\b[^>]*rel=["\']stylesheet["\'][^>]*href=["\']([^"\']+)["\'][^>]*>',
   lambda m:'<style>\n'+(ROOT/m.group(1)).read_text(encoding='utf-8-sig')+'\n</style>',markup,flags=re.I)
scripts=[]
markup=re.sub(r'<script\b[^>]*>[\s\S]*?</script>',lambda m:scripts.append(m.group(0)) or '',markup,flags=re.I)
markup=markup.replace('</body>','\n'.join(scripts)+'\n</body>')
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1450,'height':950})
    errors=[]
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content(markup,wait_until='domcontentloaded',timeout=65000)
    for rel in ('libs/jszip.min.js','libs/pako.min.js','js/components/scatter.js','js/components/line.js'):
        page.add_script_tag(content=(ROOT/rel).read_text(encoding='utf-8-sig'))
    page.evaluate('''()=>{const orig=Main.components.loadComponentBundle;
      Main.components.loadComponentBundle=(type,opts)=>Components?.[type] ? Promise.resolve(Components[type]) : orig(type,opts);
      window.__xyCorrelationPlans=[];
      const original=Shared.prismAnalyses;
      Shared.prismAnalyses={...original,planNativeXYAnalysisBatch:(bridges,options)=>{
        const batch=original.planNativeXYAnalysisBatch(bridges,options);
        const plan=batch?.correlation;
        window.__xyCorrelationPlans.push({component:options.component,analysisId:plan?.analysisId,
          observationCount:plan?.observationCount,method:plan?.method,calibration:plan?.pValueCalibration});
        return batch;
      }};
    }''')
    page.evaluate("async()=>Main.tabs.launchWelcomeGraph('scatter',{reason:'native-correlation-test'})")
    page.wait_for_function("()=>Main.session.getActiveTab()?.type==='scatter'",timeout=30000)
    page.evaluate("()=>{const input=document.querySelector('#scatterFile');input.dataset.prismTableId='02D60789-2128-4D31-A9A1-37D4FFD4C564';input.dataset.suppressPrismBatch='true';}")
    page.locator('#scatterFile').set_input_files(str(SOURCE),timeout=20000)
    page.wait_for_function('''()=>Main.session.workspaceState.tabs.some(t=>t.type==='scatter')''',timeout=45000)
    page.wait_for_timeout(2200)
    first=page.evaluate('''()=>({active:Main.session.getActiveTab()?.type,
      tabs:Main.session.workspaceState.tabs.map(t=>({id:t.id,type:t.type, title:t.title,
        prismId:t.payload?.prismSourceBinding?.dataSheetId, rows:t.payload?.data?.length,
        method:t.payload?.config?.stats?.statType,
        calibration:t.payload?.config?.stats?.correlationInference,
        bridges:t.payload?.config?.prismAnalysisBridges?.map(b=>b.analysisClass)})),
      plans:window.__xyCorrelationPlans, uiMethod:document.querySelector('#scatterStatType')?.value})''')
    print('IMPORTED',first,'ERRORS',errors[:5],flush=True)
    assert any(p['method']=='spearman' and p['observationCount']==27 for p in first['plans']),first
    scatter_tabs=[t for t in first['tabs'] if t['type']=='scatter' and t['method']=='spearman']
    assert scatter_tabs,first
    # Select the original native analysis owner; never infer it by active-tab order.
    sid=scatter_tabs[0]['id']
    page.evaluate('''id=>Main.tabs.activateTab(id,{reason:'xy-native-correlation-check'})''',sid)
    page.wait_for_function('''id=>Main.session.getActiveTab()?.id===id''',arg=sid,timeout=16000)
    state=page.evaluate('''()=>({method:document.querySelector('#scatterStatType')?.value,
      analysis:Components.scatter.__testHooks.getSession(Main.session.getActiveTab().id)?.state?.analysisSettings,
      bridges:Main.session.getActiveTab()?.payload?.config?.prismAnalysisBridges?.length,
      confidence:Number(document.querySelector('#scatterConfidenceLevel')?.value),
      associationConfidence:Number(document.querySelector('#scatterAssociationConfidenceLevel')?.value),
      alpha:Shared.statsInference.getAlpha({tabId:Main.session.getActiveTab().id})})''')
    print('OWNER',state,flush=True)
    assert state['method']=='spearman' and state['analysis']['correlationInference']=='asymptotic-t',state
    expected_mode = 'linear' if JOINT else 'none'
    assert state['analysis']['showLine'] is JOINT,state
    assert state['analysis']['regressionMode']==expected_mode,state
    assert page.locator('#scatterRegressionMode').input_value()==expected_mode
    assert state['confidence']==FIT_CONFIDENCE and state['analysis']['confidenceLevel']==FIT_CONFIDENCE,state
    assert state['associationConfidence']==EXPECTED_CONFIDENCE and state['analysis']['associationConfidenceLevel']==EXPECTED_CONFIDENCE,state
    assert abs(state['alpha']-(1-FIT_CONFIDENCE/100))<1e-10,state
    # Use ordinary stats computation after import, not any native saved result.
    page.wait_for_timeout(1200)
    before=page.evaluate('''()=>({state:Components.scatter.__testHooks.getSession(Main.session.getActiveTab().id)?.state?.stats,
      html:document.querySelector('#scatterStatsResults')?.innerText?.slice(0,800)})''')
    print('STATS',{'recomputeRequested':before['state'].get('recomputeRequested'),
          'hasResults':bool(before['state'].get('panelModel',{}).get('resultsModel')),
          'text':before['html'][:160]},flush=True)
    assert before['state'].get('recomputeRequested') is False or before['state'].get('panelModel',{}).get('resultsModel'),before['state']
    # A source edit is authoritative; do not clone native results to preserve the original p.
    edit=page.evaluate('''()=>{const hot=Components.scatter.__ensureHotForActiveTab({tabId:Main.session.getActiveTab().id});
      if(!hot?.setDataAtCell || !hot?.getData) throw Error('Scatter grid unavailable');
      const value=Number(hot.getDataAtCell(1,2));
      hot.setDataAtCell(1,2,value+10,'edit');
      return {row:1,col:2,value:value+10};}''')
    assert f'Correlation ({EXPECTED_CONFIDENCE}% CI)' in before['html'],before['html']
    assert ('Model and association summary' if JOINT else 'Association summary') in before['html'],before['html']
    if JOINT:
        assert 'RMSE' in before['html'] or 'Fit method' in before['html'],before['html']
        assert before['state'].get('precomputedStats',{}).get('regression'), 'Joint owner should fit the OLS model'
    else:
        assert 'RMSE' not in before['html'] and 'Fit method' not in before['html'],before['html']
        assert not before['state'].get('precomputedStats',{}).get('regression'), 'Correlation owner must not fit a model'
    original_correlation=re.search(r'rₛ\s+(-?[\d.]+)',before['html'])
    assert original_correlation, before['html']
    previous_r=original_correlation.group(1)
    page.wait_for_function(r'''old=>{const report=document.querySelector('#scatterStatsResults')?.innerText||'';
      const match=report.match(/rₛ\s+(-?[\d.]+)/);return match&&match[1]!==old;}''',arg=previous_r,timeout=15000)
    after_text=page.evaluate("()=>document.querySelector('#scatterStatsResults')?.innerText?.slice(0,250)")
    print('SOURCE-EDIT-RECOMPUTED',{'before':previous_r,'after':after_text[:130]},flush=True)
    # A second tab of the *same component* must not inherit native calibration.
    page.evaluate("async()=>{Main.tabs.handleAddTabClick();await Main.tabs.launchWelcomeGraph('scatter',{reason:'native-correlation-isolation-test'})}")
    page.wait_for_function('''id=>Main.session.getActiveTab()?.type==='scatter'&&Main.session.getActiveTab()?.id!==id''',arg=sid,timeout=20000)
    sibling=page.evaluate('''()=>({id:Main.session.getActiveTab()?.id,
      method:document.querySelector('#scatterStatType')?.value,
      calibration:Components.scatter.__testHooks.getSession(Main.session.getActiveTab().id)?.state?.analysisSettings?.correlationInference,
      confidence:Number(document.querySelector('#scatterConfidenceLevel')?.value),
      associationConfidence:document.querySelector('#scatterAssociationConfidenceLevel')?.value,
      alpha:Shared.statsInference.getAlpha({tabId:Main.session.getActiveTab().id}),
      bridges:Components.scatter.__testHooks.getSession(Main.session.getActiveTab().id)?.state?.prismAnalysisBridges?.length})''')
    print('SECOND-SCATTER',sibling,flush=True)
    assert sibling['id']!=sid and sibling['calibration']=='permutation' and not sibling['bridges'],sibling
    assert sibling['confidence']==95 and sibling['associationConfidence']=='' and abs(sibling['alpha']-0.05)<1e-10,sibling
    page.evaluate("id=>Main.tabs.activateTab(id,{reason:'native-correlation-return-owner'})",sid)
    page.wait_for_function('''id=>Main.session.getActiveTab()?.id===id''',arg=sid,timeout=15000)
    owner_after_switch=page.evaluate('''()=>({
      method:document.querySelector('#scatterStatType')?.value,
      calibration:Components.scatter.__testHooks.getSession(Main.session.getActiveTab().id)?.state?.analysisSettings?.correlationInference,
      confidence:Number(document.querySelector('#scatterConfidenceLevel')?.value),
      associationConfidence:Number(document.querySelector('#scatterAssociationConfidenceLevel')?.value),
      alpha:Shared.statsInference.getAlpha({tabId:Main.session.getActiveTab().id}),
      value:Components.scatter.__ensureHotForActiveTab({tabId:Main.session.getActiveTab().id}).getDataAtCell(1,2)})''')
    assert owner_after_switch['method']=='spearman' and owner_after_switch['calibration']=='asymptotic-t',owner_after_switch
    assert abs(float(owner_after_switch['value'])-edit['value'])<1e-8,owner_after_switch
    assert owner_after_switch['confidence']==FIT_CONFIDENCE and owner_after_switch['associationConfidence']==EXPECTED_CONFIDENCE,owner_after_switch
    assert abs(owner_after_switch['alpha']-(1-FIT_CONFIDENCE/100))<1e-10,owner_after_switch
    # Save the full workspace and reopen it in the standard archive path.
    saved=page.evaluate('''async edit=>{
      const context=Main.tabs.getSessionActionsContext();
      const checkpoint=await Main.sessionActions.createDocumentCheckpoint(context,{
        scope:'workspace',reason:'native-xy-correlation-e4',snapshotKind:'archive-save',
        policyMode:'manual-save',captureRenderCacheBeforeSnapshot:true});
      const blob=await Main.sessionActions.serializeDocumentCheckpoint(context,checkpoint,{useWorker:false});
      const decoded=await Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer(),{fileName:'native-xy-correlation.graph'});
      const original=decoded.session.tabs.find(t=>t.type==='scatter'&&t.payload?.config?.stats?.correlationInference==='asymptotic-t');
      const status=await Main.sessionActions.applyArchiveBlob(context,blob,{fileName:'native-xy-correlation.graph',loadMode:'replace'});
      const restored=Main.session.workspaceState.tabs.find(t=>t.type==='scatter'&&t.payload?.config?.stats?.correlationInference==='asymptotic-t');
      return {bytes:blob.size,status:status.status,savedMethod:original?.payload?.config?.stats?.statType,
       savedCalibration:original?.payload?.config?.stats?.correlationInference,
       savedRegressionMode:original?.payload?.config?.stats?.regressionMode,
       restoredRegressionMode:restored?.payload?.config?.stats?.regressionMode,
       savedConfidence:original?.payload?.config?.stats?.fitSpec?.confidenceLevel,
       savedAssociationConfidence:original?.payload?.config?.stats?.fitSpec?.associationConfidenceLevel,
       savedAlpha:original?.payload?.meta?.statsInference?.alpha,
       restoredMethod:restored?.payload?.config?.stats?.statType,
       restoredCalibration:restored?.payload?.config?.stats?.correlationInference,
       restoredConfidence:restored?.payload?.config?.stats?.fitSpec?.confidenceLevel,
       restoredAssociationConfidence:restored?.payload?.config?.stats?.fitSpec?.associationConfidenceLevel,
       restoredAlpha:Shared.statsInference.getAlpha({tabId:restored?.id}),
       savedValue:original?.payload?.data?.[edit.row]?.[edit.col],
       reopenedValue:restored?.payload?.data?.[edit.row]?.[edit.col],
       reopenedId:restored?.id,bridges:restored?.payload?.config?.prismAnalysisBridges?.map(b=>b.analysisClass),
       siblingCount:decoded.session.tabs.filter(t=>t.type==='scatter'&&t.payload?.config?.stats?.correlationInference==='permutation').length,
       reopenedSiblingCount:Main.session.workspaceState.tabs.filter(t=>t.type==='scatter'&&t.payload?.config?.stats?.correlationInference==='permutation').length};
    }''',edit)
    print('REOPEN',saved,flush=True)
    assert saved['status']=='loaded' and saved['bytes']>3000,saved
    assert saved['savedMethod']=='spearman' and saved['restoredMethod']=='spearman',saved
    assert saved['savedCalibration']=='asymptotic-t' and saved['restoredCalibration']=='asymptotic-t',saved
    assert saved['savedRegressionMode']==expected_mode and saved['restoredRegressionMode']==expected_mode,saved
    assert saved['savedConfidence']==FIT_CONFIDENCE and saved['restoredConfidence']==FIT_CONFIDENCE,saved
    assert saved['savedAssociationConfidence']==EXPECTED_CONFIDENCE and saved['restoredAssociationConfidence']==EXPECTED_CONFIDENCE,saved
    assert abs(saved['restoredAlpha']-(1-FIT_CONFIDENCE/100))<1e-10,saved
    assert abs(float(saved['savedValue'])-edit['value'])<1e-8 and abs(float(saved['reopenedValue'])-edit['value'])<1e-8,saved
    assert 'CORRELATION' in saved['bridges'],saved
    if JOINT: assert 'SIMPLE_LINEAR_REGRESSION' in saved['bridges'],saved
    assert saved['siblingCount']>=1 and saved['reopenedSiblingCount']>=1,saved
    page.evaluate("id=>Main.tabs.activateTab(id,{reason:'native-correlation-reopened-report'})",saved['reopenedId'])
    page.wait_for_function("id=>Main.session.getActiveTab()?.id===id",arg=saved['reopenedId'],timeout=15000)
    page.wait_for_function("()=>{const text=document.querySelector('#scatterStatsResults')?.innerText||'';return text.includes('association summary') || text.includes('Association summary');}",timeout=18000)
    reopen_report=page.locator('#scatterStatsResults').inner_text()
    assert page.locator('#scatterRegressionMode').input_value()==expected_mode
    assert page.locator('#scatterAssociationConfidenceLevel').input_value()==str(EXPECTED_CONFIDENCE)
    assert page.locator('#scatterConfidenceLevel').input_value()==str(FIT_CONFIDENCE)
    if JOINT:
        assert f'Correlation ({EXPECTED_CONFIDENCE}% CI)' in reopen_report,reopen_report[:750]
        assert 'RMSE' in reopen_report or 'Fit method' in reopen_report,reopen_report[:750]
    else:
        assert 'RMSE' not in reopen_report and 'Fit method' not in reopen_report,reopen_report[:750]
    assert not errors,errors[:8]
    browser.close()
    print(f'PASS mounted native XY Spearman{" + controlled OLS" if JOINT else ""}: source edit/recompute, same-component tab isolation, .graph reopen',flush=True)
if fixture_directory:
    fixture_directory.cleanup()
