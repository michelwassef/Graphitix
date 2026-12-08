#!/usr/bin/env python3
"""Mounted Chromium Prism XY/Scatter regression import contract.

Verifies the ordinary welcome/owner import (not just an isolated translator).
Use a genuine Prism XY source supplied as argv[1].
"""
from pathlib import Path
import re, sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FILE = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/'__tests__/fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.prism'
assert FILE.exists(), FILE
LINE_SOURCE = Path(sys.argv[2]).resolve() if len(sys.argv)>2 else None
if LINE_SOURCE is not None:
    assert LINE_SOURCE.exists(), LINE_SOURCE
markup = (ROOT/'index.html').read_text(encoding='utf-8')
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
    browser=pw.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1450,'height':950})
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.set_content(markup,wait_until='domcontentloaded',timeout=65000)
    for rel in ('libs/jszip.min.js','libs/pako.min.js','js/components/scatter.js','js/components/line.js'):
        page.add_script_tag(content=(ROOT/rel).read_text(encoding='utf-8-sig'))
    page.evaluate('''()=>{const original=Main.components.loadComponentBundle;
      Main.components.loadComponentBundle=(type,opts)=>Components?.[type] ? Promise.resolve(Components[type]) : original(type,opts);
      const existing=Shared.prismAnalyses;
      window.__xyPlans=[];
      Shared.prismAnalyses={...existing,planNativeXYLinearRegression:(bridges,options)=>{
        const plan=existing.planNativeXYLinearRegression(bridges,options);
        window.__xyPlans.push({component:options.component,analysisId:plan?.analysisId,
           count:plan?.observationCount,coverage:plan?.coverage,
           sourceX:plan?.sourceXDatasetId,sourceY:plan?.sourceDatasetId});
        return plan;
      },planNativeXYAnalysisBatch:(bridges,options)=>{
        const batch=existing.planNativeXYAnalysisBatch(bridges,options);
        const plans=batch?.mode==='uniform-line-ols' ? batch.datasets
          : batch?.regression ? [batch.regression] : [];
        plans.forEach(plan=>window.__xyPlans.push({component:options.component,
          analysisId:plan.analysisId,count:plan.observationCount,coverage:plan.coverage,
          sourceX:plan.sourceXDatasetId,sourceY:plan.sourceDatasetId}));
        return batch;
      }};
    }''')
    page.locator('#welcomeGraphFileInput').set_input_files(str(FILE),timeout=20000)
    page.wait_for_function('''()=>Main.session.workspaceState.tabs.some(t=>t.type==='scatter'||t.type==='line')''',timeout=45000)
    page.wait_for_timeout(2500)
    state=page.evaluate('''()=>({active:Main.session.getActiveTab()?.type,
       tabs:Main.session.workspaceState.tabs.map(t=>({id:t.id,type:t.type,title:t.title,rows:t.payload?.data?.length,
         bridged:t.payload?.config?.prismAnalysisBridges?.length})),
       regression:document.querySelector('#scatterRegressionMode')?.value,
       line:document.querySelector('#scatterShowLine')?.checked,
       xyPlans:window.__xyPlans,
       pageErrors:document.body.innerText.slice(-200)})''')
    print('XY OWNER',state,'ERRORS',errors[:10],flush=True)
    assert state['active'] in ('scatter','line'),state
    assert any(p.get('component')=='scatter' and p.get('count') for p in state['xyPlans']),state
    if LINE_SOURCE is not None:
        scatter_id=page.evaluate('Main.session.getActiveTab().id')
        page.evaluate('Main.tabs.handleAddTabClick()')
        page.evaluate('''async()=>{await Main.tabs.launchWelcomeGraph('line', {reason:'xy-test-new-line'})}''')
        page.wait_for_function('''()=>Main.session.getActiveTab()?.type==='line' ''',timeout=45000)
        page.locator('#lineFile').set_input_files(str(LINE_SOURCE),timeout=20000)
        page.wait_for_function('''()=>window.__xyPlans.some(p=>p.component==='line'&&p.count>=3)''',timeout=45000)
        line_state=page.evaluate('''()=>({id:Main.session.getActiveTab().id,
          type:Main.session.getActiveTab().type,
          plans:window.__xyPlans.filter(p=>p.component==='line'),
          regression:document.querySelector('#lineRegressionMode')?.value,
          trend:document.querySelector('#lineShowTrendLine')?.checked,
          rows:Main.session.getActiveTab()?.payload?.data?.length})''')
        print('LINE OWNER',line_state,flush=True)
        assert line_state['id']!=scatter_id and line_state['type']=='line',line_state
        assert line_state['plans'] and line_state['plans'][-1]['count']==247,line_state
        line_edit=page.evaluate('''()=>{
          const hot=Components.line.getHot();
          if(!hot?.getData || !hot?.setDataAtCell) throw Error('Line owner table is missing');
          const data=hot.getData();
          const row=1;
          const col=data[row].findIndex((value,index)=>index>0 &&
            value!=='' && value!=null && Number.isFinite(Number(value)));
          if(col<0) throw Error('Line source observation not found');
          const newValue=Number(data[row][col])+0.125;
          hot.setDataAtCell(row,col,newValue,'edit');
          return {row,col,newValue};
        }''')
        print('SOURCE_EDIT',line_edit,flush=True)
        page.wait_for_timeout(1800)
        print('PRE_SWITCH',page.evaluate('''id=>({payload:Main.session.workspaceState.tabs.find(t=>t.id===id)?.payload?.config?.showLine, owner:'not-inspected'})''',scatter_id),flush=True)
        page.evaluate('''id=>Main.tabs.activateTab(id,{reason:'xy-scatter-isolation'})''',scatter_id)
        page.wait_for_function('''id=>Main.session.getActiveTab()?.id===id''',arg=scatter_id,timeout=14000)
        scatter_after=page.evaluate('''()=>({active:Main.session.getActiveTab()?.type,
          regression:document.querySelector('#scatterRegressionMode')?.value,
          showLine:document.querySelector('#scatterShowLine')?.checked})''')
        print('POST_SWITCH',page.evaluate('''id=>({payload:Main.session.workspaceState.tabs.find(t=>t.id===id)?.payload?.config?.showLine, owner:'not-inspected'})''',scatter_id),flush=True)
        assert scatter_after['active']=='scatter' and scatter_after['regression']=='linear' and scatter_after['showLine'],scatter_after
        checkpoint = page.evaluate('''async edit=>{
          const context=Main.tabs.getSessionActionsContext();
          const checkpoint=await Main.sessionActions.createDocumentCheckpoint(context,{
            scope:'workspace',reason:'prism-xy-ols-reopen',snapshotKind:'archive-save',
            policyMode:'manual-save',captureRenderCacheBeforeSnapshot:true});
          const blob=await Main.sessionActions.serializeDocumentCheckpoint(context,checkpoint,{useWorker:false});
          const decoded=await Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer(),{fileName:'prism-xy-ols.graph'});
          const data=decoded.session.tabs.filter(tab=>['scatter','line'].includes(tab.type))
            .map(tab=>({type:tab.type,regressionMode:tab.payload?.config?.regressionMode,
              showLine:tab.payload?.config?.showLine,
              showTrendLine:tab.payload?.config?.showTrendLine,
              bridges:tab.payload?.config?.prismAnalysisBridges?.length}));
          const result=await Main.sessionActions.applyArchiveBlob(context,blob,{
            fileName:'prism-xy-ols.graph',loadMode:'replace'});
          return {bytes:blob.size,status:result.status,data,
            editedSavedValue:decoded.session.tabs.find(tab=>tab.type==='line')?.payload?.data?.[edit.row]?.[edit.col],
            editedRestoredValue:Main.session.workspaceState.tabs.find(tab=>tab.type==='line')?.payload?.data?.[edit.row]?.[edit.col],
            restoredTabs:Main.session.workspaceState.tabs
              .filter(tab=>['scatter','line'].includes(tab.type))
              .map(tab=>({id:tab.id,type:tab.type,
                sourceRows:tab.payload?.data?.length,
                bridges:tab.payload?.config?.prismAnalysisBridges?.length})),
            active:Main.session.getActiveTab()?.type,
            currentScatter:{regression:document.querySelector('#scatterRegressionMode')?.value,showLine:document.querySelector('#scatterShowLine')?.checked},
            currentLine:{regression:document.querySelector('#lineRegressionMode')?.value,trend:document.querySelector('#lineShowTrendLine')?.checked}};
        }''',line_edit)
        print('ARCHIVE',checkpoint,flush=True)
        assert checkpoint['bytes']>3000 and checkpoint['status']=='loaded',checkpoint
        assert abs(float(checkpoint['editedSavedValue'])-line_edit['newValue'])<1e-8,checkpoint
        assert abs(float(checkpoint['editedRestoredValue'])-line_edit['newValue'])<1e-8,checkpoint
        assert {row['type'] for row in checkpoint['data']}=={'scatter','line'},checkpoint
        assert {row['type'] for row in checkpoint['restoredTabs']}=={'scatter','line'},checkpoint
        assert all(row['bridges'] for row in checkpoint['restoredTabs']),checkpoint
        assert next(row for row in checkpoint['data'] if row['type']=='scatter')['showLine'],checkpoint
        assert next(row for row in checkpoint['data'] if row['type']=='line')['showTrendLine'],checkpoint
        assert checkpoint['currentScatter']['regression']=='linear' and checkpoint['currentScatter']['showLine'],checkpoint
        line_id = next(row['id'] for row in checkpoint['restoredTabs'] if row['type']=='line')
        page.evaluate('''id=>Main.tabs.activateTab(id,{reason:'prism-xy-line-restore'})''',line_id)
        page.wait_for_function('''id=>Main.session.getActiveTab()?.id===id''',arg=line_id,timeout=14000)
        restored_line = page.evaluate('''()=>({regression:document.querySelector('#lineRegressionMode')?.value,
          trend:document.querySelector('#lineShowTrendLine')?.checked})''')
        print('RESTORED LINE',restored_line,flush=True)
        assert restored_line['regression']=='linear' and restored_line['trend'],restored_line
    assert not errors,errors
    browser.close()
