#!/usr/bin/env python3
"""Real Chromium coverage of the ordinary grouped Line 'Individual values' UI.

Runs using in-memory inline application assets to avoid localhost restrictions.
Requires Python playwright and /usr/bin/chromium.
"""
from pathlib import Path
import importlib.util
import json
import base64
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('prism_render_test',
    ROOT / 'scripts/test-prism-atlas-rendering-browser.py')
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)


def snapshot(page):
    return page.evaluate('''() => {
      const tab=Main.session.getActiveTab();
      const svg=document.querySelector('#linePlot svg');
      const points=[...svg.querySelectorAll('[data-line-point-interaction]')]
        .map(node=> JSON.parse(node.getAttribute('data-line-point-interaction')));
      return {
        tabId:tab?.id,
        selected:document.querySelector('#lineUncertaintyDisplay')?.value,
        stored:tab?.payload?.config?.uncertaintyDisplay,
        points:points.length,
        perSeries:Object.fromEntries([...new Set(points.map(p=>p.seriesName))].map(name=>
          [name,points.filter(p=>p.seriesName===name).map(p=>({x:p.point.x,y:p.point.y,replicateIndex:p.point.replicateIndex??null}))])),
        paths:[...svg.querySelectorAll('path[data-line-style-role="line"]')]
          .map(p=>({series:p.dataset.series,d:p.getAttribute('d'),segments:(p.getAttribute('d')?.match(/M/g)||[]).length})),
        bars:svg.querySelectorAll('[data-line-error-bar]').length,
        bands:svg.querySelectorAll('[data-line-uncertainty-band]').length,
        hasToolbar:!!document.querySelector('.line-uncertainty-inline-panel select[aria-label="Uncertainty display"]')
      }
    }''')


def main():
  with sync_playwright() as api:
    browser=api.chromium.launch(headless=True,executable_path='/usr/bin/chromium',
        args=['--no-sandbox','--disable-dev-shm-usage'])
    try:
      page=browser.new_page(viewport={'width':1650,'height':1050})
      errors=[]
      page.on('pageerror',lambda err:errors.append(str(err)))
      page.on('dialog',lambda dlg:dlg.accept())
      page.set_content(helper.build_inline_application(ROOT),wait_until='domcontentloaded',timeout=60000)
      for rel in ('libs/jszip.min.js','libs/pako.min.js',
                  'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                  'js/components/line.js'):
        page.add_script_tag(content=(ROOT / rel).read_text(encoding='utf-8-sig'))
      page.evaluate('''() => {
        const load=Main.components.loadComponentBundle;
        Main.components.loadComponentBundle=(type, options)=>
          Components?.[type] ? Promise.resolve(Components[type]) : load(type, options);
      }''')
      card=page.locator('#graphSelectionGrid [data-graph-type="line"]')
      page.wait_for_function('''() => document.querySelector('#graphSelectionGrid [data-graph-type="line"]')?.dataset?.welcomeCardHydrated === 'true' ''', timeout=20000)
      card.locator('button').filter(has_text='New').first.click(no_wait_after=True,timeout=7000)
      page.wait_for_function("() => Main.session.getActiveTab()?.type === 'line' && !!document.querySelector('#linePage:not([hidden])')",timeout=30000)
      print('OPENED',page.evaluate("() => ({type:Main.session.getActiveTab()?.type,fmt:document.querySelector('#lineTableFormat')?.value,toolbar:document.querySelector('#lineReplicates')?.value})"))
      # Data tab exposes grouped formatting without altering a populated grid.
      print('REPLICATE TABS',page.locator('#linePage [data-replicate-value]').count())
      page.locator('#linePage [data-toolbar-section-target]').filter(has_text='Data').first.click()
      page.locator('#linePage button[data-replicate-value="grouped"]').click()
      page.locator('#linePage [data-toolbar-section-target]').filter(has_text='General').first.click()
      page.locator('#linePage .workspace-toolbar__tab').filter(has_text='Data').click()
      page.locator('#linePage #lineLoadExample').click(no_wait_after=True)
      page.locator('#linePage .workspace-toolbar__tab').filter(has_text='General').click()
      page.wait_for_function('''() => !!document.querySelector('#linePlot svg path[data-line-style-role="line"]')''', timeout=45000)
      before=snapshot(page)
      assert before['selected']=='bars' and before['points']>0 and before['bars']>0, before
      assert all(point['replicateIndex'] is None for entries in before['perSeries'].values() for point in entries)

      page.evaluate("""() => document.querySelector('#linePlot svg path[data-line-style-role="line"]')?.dispatchEvent(new MouseEvent('click',{bubbles:true}))""")
      panel=page.locator('.line-uncertainty-inline-panel:visible').first
      panel.wait_for(state='visible',timeout=20000)
      select=panel.locator('select[aria-label="Uncertainty display"]')
      select.select_option('individual')
      page.wait_for_function("() => document.querySelector('#linePlot svg')?.dataset?.lineUncertaintyDisplay === 'individual'",timeout=20000)
      individual=snapshot(page)
      assert individual['selected']=='individual' and individual['stored']=='individual', individual
      assert individual['points']==before['points']*3, (before['points'],individual['points'])
      assert individual['bars']==0 and individual['bands']==0, individual
      assert all(set(p['replicateIndex'] for p in points)=={0,1,2} for points in individual['perSeries'].values())
      assert all(point['replicateIndex'] is not None for entries in individual['perSeries'].values() for point in entries)

      select.select_option('bars')
      page.wait_for_function("() => document.querySelector('#linePlot svg')?.dataset?.lineUncertaintyDisplay === 'bars'",timeout=20000)
      restored=snapshot(page)
      assert restored['selected']=='bars' and restored['points']==before['points'], restored
      assert restored['bars']==before['bars'], restored
      # Two independently owned Line tabs must never share the display choice.
      select.select_option('individual')
      page.wait_for_function('() => document.querySelector("#linePlot svg")?.dataset?.lineUncertaintyDisplay === "individual"',timeout=25000)
      first=page.evaluate('() => Main.session.getActiveTab().id')
      page.locator('#addWorkspaceTab').click()
      page.wait_for_function('() => !!document.querySelector(`#graphSelectionGrid [data-graph-type="line"]`)',timeout=10000)
      card=page.locator('#graphSelectionGrid [data-graph-type="line"]')
      card.locator('button').filter(has_text='New').first.click(no_wait_after=True,timeout=10000)
      page.wait_for_function('previous => Main.session.getActiveTab()?.type === "line" && Main.session.getActiveTab()?.id !== previous',arg=first,timeout=30000)
      second=page.evaluate('() => Main.session.getActiveTab().id')
      page.wait_for_function('() => document.querySelector("#lineUncertaintyDisplay")?.value === "bars"',timeout=30000)
      assert first!=second
      page.locator(f'#workspaceTabsList .workspace-tab[data-tab-id="{first}"]').first.click()
      page.wait_for_function('first => Main.session.getActiveTab()?.id === first && document.querySelector("#lineUncertaintyDisplay")?.value === "individual"',arg=first,timeout=30000)
      page.wait_for_function('() => document.querySelector("#linePlot svg")?.dataset?.lineUncertaintyDisplay === "individual"',timeout=30000)
      assert snapshot(page)['points']==individual['points'], 'Tab switch changed the original replicate points'
      page.locator(f'#workspaceTabsList .workspace-tab[data-tab-id="{second}"]').first.click()
      page.wait_for_function('second => Main.session.getActiveTab()?.id === second && document.querySelector("#lineUncertaintyDisplay")?.value === "bars"',arg=second,timeout=30000)
      # The archive must restore two independently owned Line presentation states.
      encoded=page.evaluate('''async () => {
        const context=Main.tabs.getSessionActionsContext();
        const blob=await Main.sessionActions.buildWorkspaceArchiveBlob(context, {});
        const bytes=new Uint8Array(await blob.arrayBuffer());
        let binary='';
        for(let i=0;i<bytes.length;i+=32768){
          binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
        }
        return btoa(binary);
      }''')
      archived=base64.b64decode(encoded)
      assert len(archived)>1000
      reopened=browser.new_page(viewport={'width':1650,'height':1050})
      reopened_errors=[]
      reopened.on('pageerror',lambda err: reopened_errors.append(str(err)))
      reopened.on('dialog',lambda dlg:dlg.accept())
      reopened.set_content(helper.build_inline_application(ROOT),wait_until='domcontentloaded',timeout=60000)
      for rel in ('libs/jszip.min.js','libs/pako.min.js',
                  'libs/ag-grid-community/ag-grid-community.min.noStyle.js',
                  'js/components/line.js'):
        reopened.add_script_tag(content=(ROOT / rel).read_text(encoding='utf-8-sig'))
      reopened.evaluate('''() => {
        const load=Main.components.loadComponentBundle;
        Main.components.loadComponentBundle=(type, options)=>
          Components?.[type] ? Promise.resolve(Components[type]) : load(type, options);
      }''')
      reopened.locator('#workspaceSessionInput').set_input_files({
        'name':'reopen-line-individual.graph','mimeType':'application/zip','buffer':archived
      })
      reopened.wait_for_function('''() => {
        const tabs=Main.session.workspaceState?.tabs || [];
        return tabs.filter(t=>t?.type==='line').length===2 &&
          Main.session.getActiveTab()?.type === 'line';
      }''',timeout=45000)
      states=reopened.evaluate('''() => Main.session.workspaceState.tabs.filter(t=>t.type==='line')
        .map(t=>({id:t.id,mode:t.payload?.config?.uncertaintyDisplay}))''')
      assert sorted(item['mode'] for item in states)==['bars','individual'], states
      individual_owner=next(item for item in states if item['mode']=='individual')
      reopened.locator(f'#workspaceTabsList .workspace-tab[data-tab-id="{individual_owner["id"]}"]').first.click()
      reopened.wait_for_function('''() => document.querySelector('#lineUncertaintyDisplay')?.value==='individual'
        && !!document.querySelector('#linePlot svg[data-line-uncertainty-display="individual"]')''',timeout=45000)
      assert snapshot(reopened)['points']==individual['points'], 'Reopened graph lost individual tracks'
      assert not reopened_errors,reopened_errors
      print('PASS Chromium ordinary grouped Line: individual values, summary restoration, tab isolation and .graph reopen')

      assert not errors,errors

    finally:
      browser.close()

if __name__=='__main__':main()
