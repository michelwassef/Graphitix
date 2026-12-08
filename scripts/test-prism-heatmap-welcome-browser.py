#!/usr/bin/env python3
"""Real Graphitix welcome -> .prism -> Heatmap Chromium regression.

This sandbox sometimes blocks network/file navigation, so load the genuine
production entrypoint scripts and styles into the browser document. Dynamic
bundles are preloaded from the exact component sources; all Graphitix welcome,
Prism import, AG Grid and Heatmap graphing code runs unchanged.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re, sys, time

ROOT = Path(__file__).resolve().parents[1]
if len(sys.argv) < 2:
    raise SystemExit('Usage: python scripts/test-prism-heatmap-welcome-browser.py path/to/correlation-graph-simple.prism')
FILE = Path(sys.argv[1]).resolve()
assert FILE.exists(), FILE
OUTPUT = ROOT / 'artifacts' / 'prism-heatmap-welcome-browser'
OUTPUT.mkdir(parents=True, exist_ok=True)
markup = (ROOT / 'index.html').read_text(encoding='utf-8')

def inline_script(m):
    rel=m.group(2).split('?')[0];p=ROOT/rel
    if not p.is_file(): raise FileNotFoundError(p)
    return '<script data-source="'+rel+'">\n'+p.read_text(encoding='utf-8-sig').replace('</script','<\\/script')+'\n</script>'
markup = re.sub(r'<script([^>]*?)\s+src=["\']([^"\']+)["\']([^>]*)>\s*</script>',inline_script,markup, flags=re.I)
markup = re.sub(r'<link\b[^>]*rel=["\']stylesheet["\'][^>]*href=["\']([^"\']+)["\'][^>]*>',
    lambda m:'<style>\n'+(ROOT/m.group(1)).read_text(encoding='utf-8-sig')+'\n</style>',markup,flags=re.I)
scripts=[]
markup=re.sub(r'<script\b[^>]*>[\s\S]*?</script>',lambda m:scripts.append(m.group(0)) or '',markup,flags=re.I)
markup=markup.replace('</body>','\n'.join(scripts)+'\n</body>')

with sync_playwright() as pw:
    chromium=Path('/usr/bin/chromium')
    browser=pw.chromium.launch(headless=True, args=['--no-sandbox','--disable-dev-shm-usage'],
        **({'executable_path':str(chromium)} if chromium.exists() else {}))
    page=browser.new_page(viewport={'width':1510,'height':960},device_scale_factor=1)
    errors=[];console=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda msg: console.append((msg.type,msg.text[:240])) if msg.type=='error' else None)
    page.set_content(markup,wait_until='domcontentloaded',timeout=65000)
    for path in ('libs/jszip.min.js','libs/pako.min.js','js/components/heatmap.js','js/components/boxIndexedStylesModel.js','js/components/box.js'):
        page.add_script_tag(content=(ROOT/path).read_text(encoding='utf-8-sig'))
    page.evaluate('''()=>{
      const native=Main.components.loadComponentBundle;
      Main.components.loadComponentBundle=(type,options)=>window.Components?.[type]
        ? Promise.resolve(window.Components[type]) : native(type,options);
    }''')
    page.screenshot(path=str(OUTPUT/'01_welcome_before_import.png'))
    print('BEFORE', page.evaluate('''()=>({tabs:Main.session.workspaceState.tabs.map(t=>t.type),heatmapReady:typeof Components.heatmap?.init})'''),flush=True)
    t0=time.monotonic()
    print('SET_INPUT_START',flush=True)
    page.locator('#welcomeGraphFileInput').set_input_files(str(FILE),timeout=13000)
    print('SET_INPUT_DONE',round(time.monotonic()-t0,2),flush=True)
    try:
      page.wait_for_function('''()=>Main.session.workspaceState.tabs.some(t=>t.type==='heatmap')''',timeout=12000)
    except Exception as ex:
      print('FAIL_WAIT',str(ex)[:550],flush=True)
      print('TABS',page.evaluate('''()=>Main.session.workspaceState.tabs.map(t=>({id:t.id,type:t.type,title:t.title,rows:t.payload?.data?.length,graphId:t.prismBinding?.graphId}))'''),flush=True)
      print('ERRORS',errors[:10],console[:10],flush=True)
      page.screenshot(path=str(OUTPUT/'FAIL_after_import.png'))
      raise
    page.wait_for_function('''expected => {
      const tab=Main.session.getActiveTab();
      return tab?.type==='heatmap' && tab.title===expected
        && (tab.payload?.dataViews?.views?.length||0)>=2;
    }''',arg=FILE.stem,timeout=35000)
    elapsed=round(time.monotonic()-t0,2)
    result=page.evaluate('''()=>({
      tabs:Main.session.workspaceState.tabs.filter(t=>t.type).map(t=>({id:t.id,type:t.type,title:t.title,rows:t.payload?.data?.length,graphId:t.prismBinding?.graphId})),
      activeType:Main.session.getActiveTab()?.type,
      activeGraphId:Main.session.getActiveTab()?.prismBinding?.graphId,
      activeView:document.querySelector('#heatmapView')?.value,
      heatmapPaths:document.querySelectorAll('#heatmapPage svg path').length,
      heatmapCanvas:document.querySelectorAll('#heatmapPage canvas').length,
      heatmapSvg:document.querySelectorAll('#heatmapPage svg').length,
      activeRows:Main.session.getActiveTab()?.payload?.data?.length,
      dataViews:Main.session.getActiveTab()?.payload?.dataViews?.views?.map(v=>v.id),
      heatmapText:document.querySelector('#heatmapPage')?.innerText?.slice(0,240),
      sourceBinding:Main.session.getActiveTab()?.payload?.prismSourceBinding?.graphId || null,
      pageErrors:(document.body.innerText||'').slice(-240)
    })''')
    print('RESULT',elapsed,result,flush=True)
    print('ERRORS',errors[:8],console[:8],flush=True)
    page.screenshot(path=str(OUTPUT/'02_real_prism_heatmap_import.png'))
    assert result['activeType']=='heatmap',result
    assert result['activeRows']>=43198,result
    assert result['tabs'] and all(t['type']!='box' for t in result['tabs']),result
    assert result['activeView']=='corr-columns',result
    assert result['heatmapSvg']>0 or result['heatmapCanvas']>0,result
    assert 'Spearman' in page.locator('#heatmapPage').inner_text(),result
    assert page.locator('#heatmapPage').get_by_text('Spearman r:',exact=False).count()>0,result
    browser.close()
    print('PASS: real welcome file input imported the actual Prism file into Heatmap',flush=True)
