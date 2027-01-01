const { test, expect } = require('@playwright/test');
const { COMPONENT_MATRIX, openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { clickExampleButton } = require('../helpers/uiDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { legendLayoutControls, selectLegend } = require('../helpers/graphPresentationToolbar');

const CATEGORICAL_LEGEND_CASES = [
  { type: 'box', svg: '#boxSvg', toggle: '#boxShowLegend', grouped: true },
  { type: 'scatter', svg: '#scatterSvg', toggle: '#scatterShowLegend' },
  { type: 'pca', svg: '#pcaSvg', toggle: '#pcaShowLegend' },
  { type: 'line', svg: '#lineSvg', toggle: '#lineShowLegend' },
  { type: 'hist', svg: '#histSvg', toggle: '#histShowLegend' },
  { type: 'pie', svg: '#pieSvg', toggle: '#pieShowLegend' },
  { type: 'pie', svg: '#pieSvg', toggle: '#pieShowLegend', chartType: 'stacked' },
  { type: 'roc', svg: '#rocSvg', toggle: '#rocShowLegend' },
  { type: 'survival', svg: '#survivalSvg', toggle: '#survivalShowLegend' },
  { type: 'scatter', svg: '#scatterSvg', toggle: '#scatterShowLegend', viewMode: '#scatterViewMode', reloadExample: true },
  { type: 'pca', svg: '#pcaSvg', toggle: '#pcaShowLegend', viewMode: '#pcaViewMode' },
  { type: 'line', svg: '#lineSvg', toggle: '#lineShowLegend', viewMode: '#lineViewMode' }
];
const SCALE_LEGEND_CASES = [
  { type: 'heatmap', svg: '#heatmapSvg', scale: '#heatmapSvg g.heatmap-color-scale' },
  { type: 'surface', svg: '#surfaceSvg', scale: '#surfaceSvg g.surface-legend' }
];

async function waitForComponentReady(page, type) {
  await page.evaluate(async componentType => {
    const component = window.Components?.[componentType];
    const tab = window.Main?.session?.getActiveTab?.();
    if (component?.awaitReadyForSnapshot && tab) {
      await component.awaitReadyForSnapshot({ tab, tabId: tab.id, reason: 'legend-font-reserve', settleFrames: 2 });
    }
  }, type);
}

async function readLegendMetrics(page, componentCase) {
  return page.evaluate(({ type, svgSelector }) => {
    const svg = document.querySelector(`#${type}Page:not([hidden]) ${svgSelector}`);
    const legend = svg?.querySelector('[data-legend-viewport-content="true"]');
    const text = legend?.querySelector('text');
    const viewBoxText = String(svg?.getAttribute('viewBox') || '').trim();
    const viewBox = viewBoxText ? viewBoxText.split(/[\\s,]+/).map(Number) : [];
    const svgBox = svg?.closest('.svgbox');
    return {
      fontSize: Number.parseFloat(text?.getAttribute('font-size') || ''),
      legendWidth: Number(legend?.dataset?.legendContentWidth),
      renderedLegendWidth: Number(legend?.getBBox?.().width),
      reserve: Number(svg?.dataset?.graphContentReserveRight),
      rendererReserve: Number(svg?.dataset?.legendReserveWidth),
      viewportWidth: viewBox.length === 4 ? Number(viewBox[2]) : NaN,
      baseWidth: Number(svg?.dataset?.legendBaseWidth),
      outerReservePx: Number.parseFloat(svgBox?.style?.getPropertyValue('--graph-content-extra-right') || '0')
    };
  }, { type: componentCase.type, svgSelector: componentCase.svg });
}

async function setLegendFontSize(page, value) {
  const size = page.locator('.font-controls-panel[data-open="1"] input[aria-label="Font size"]');
  await size.fill(String(value));
  await size.dispatchEvent('change');
}

for(const type of ['line','scatter']){
  test(type+' ordinary wrapped legend measures its scoped font and keeps the source label',async({page},testInfo)=>{
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true,requirePublished:true});
    await ready();
    await page.evaluate(async type=>{
      const payload=Components[type].getPayload();
      payload.data=[
        ...(type==='scatter'?[['Labels','Time','Mean reaction time','','Vehicle response','']]:[['Time','Mean reaction time','','Vehicle response','']]),
        ...[[1,11,12,34,32],[2,17,19,29,27],[3,25,27,21,19],[4,32,31,12,14],[5,38,39,7,8]].map(row=>type==='scatter'?['',...row]:row)
      ];
      Object.assign(payload.config,{tableFormat:'grouped',replicates:2,showLegend:true,
        ...(type==='scatter'?{graphType:'scatter',showGroupedReplicatePoints:true,showErrorBars:false}:{viewMode:'2d'})});
      const tab=Main.session.getActiveTab();
      Main.session.assignTabPayload(tab,payload,{reason:'legend-wrap-witness'});
      await Components[type].loadFromPayload(payload,{tabId:tab.id,reason:'legend-wrap-witness'});
    },type);
    await ready();
    const root=page.locator('#'+type+'Page:not([hidden])');
    const labels=root.locator('#'+type+'Plot [data-legend-viewport-content="true"] text[data-font-role="legend"]');
    const first=labels.filter({hasText:'Mean reaction time'});
    await expect(first).toHaveCount(1);
    await first.click();
    await setLegendFontSize(page,20);
    await ready();
    const width=await first.evaluate(node=>{
      const style=getComputedStyle(node),ctx=document.createElement('canvas').getContext('2d');
      ctx.font=`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return Math.ceil(Math.max(ctx.measureText('Mean').width,ctx.measureText('reaction time').width)+1);
    });
    await page.keyboard.press('Escape');
    const layout=await legendLayoutControls(page,type);
    await layout.openGroup('Spacing');
    const wrap=layout.field('labelWidthPx');
    const spacing=layout.field('lineSpacingPx');
    await wrap.fill(String(width));await wrap.press('Tab');await ready();
    await spacing.fill('32');await spacing.press('Shift+Tab');await ready();
    const wrapped=labels.filter({has:page.locator('tspan', {hasText:'Mean'})});
    await expect(wrapped).toHaveAttribute('aria-label','Mean reaction time');
    const geometry=await wrapped.evaluate(node=>({font:getComputedStyle(node).fontSize,
      lines:[...node.querySelectorAll('tspan')].map(t=>({text:t.textContent,dy:Number(t.getAttribute('dy')),width:t.getComputedTextLength()}))}));
    expect(geometry.lines.map(line=>line.text).join(' ')).toBe('Mean reaction time');
    expect(geometry.lines.length).toBeGreaterThan(1);
    expect(geometry.lines.slice(1).every(line=>line.dy===32)).toBe(true);
    expect(geometry.lines.every(line=>line.width<=width+0.5)).toBe(true);
    expect(await page.evaluate(type=>Components[type].getPayload().data[0].includes('Mean reaction time'),type)).toBe(true);
    await testInfo.attach('geometry',{body:JSON.stringify({width,...geometry},null,2),contentType:'application/json'});
    await root.locator('#'+type+'Plot').screenshot({path:testInfo.outputPath('wrapped-legend.png')});
    await layout.openGroup('Spacing');
    await wrap.fill('');await wrap.press('Tab');await ready();
    await expect(first.locator('tspan')).toHaveCount(0);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready();
    await expect(wrapped).toHaveAttribute('aria-label','Mean reaction time');

    // A selected legend entry has its own typography, independent of the
    // collection font. Wrapping must use that exact visible font.
    await wrap.fill('');await wrap.press('Tab');await ready();
    await spacing.fill('');await spacing.press('Shift+Tab');await ready();
    await first.click();
    const fontPanel=page.locator('.font-controls-panel[data-open="1"]');
    await fontPanel.locator('.font-controls-panel__field--scope select').selectOption('selection');
    await setLegendFontSize(page,36);
    await ready();
    const entryWidth=await first.evaluate(node=>{
      const style=getComputedStyle(node),ctx=document.createElement('canvas').getContext('2d');
      ctx.font=`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return Math.ceil(Math.max(ctx.measureText('Mean reaction').width,ctx.measureText('reaction time').width)+1);
    });
    await page.keyboard.press('Escape');
    await selectLegend(page,type);
    await layout.openGroup('Spacing');
    await wrap.fill(String(entryWidth));await wrap.press('Tab');await ready();
    await expect(wrapped).toHaveAttribute('aria-label','Mean reaction time');
    const mixed=await labels.evaluateAll(nodes=>nodes.map(node=>({
      font:parseFloat(getComputedStyle(node).fontSize),
      bounds:{top:node.getBBox().y,bottom:node.getBBox().y+node.getBBox().height},
      lines:[...node.querySelectorAll('tspan')].map(t=>({
        width:t.getComputedTextLength(),dy:Number(t.getAttribute('dy')),
        top:t.getBBox().y,bottom:t.getBBox().y+t.getBBox().height
      }))
    })));
    expect(mixed[0].font).toBeGreaterThan(mixed[1].font);
    expect(mixed[0].lines).toHaveLength(2);
    expect(mixed[0].lines.every(line=>line.width<=entryWidth+0.5)).toBe(true);
    expect(mixed[0].lines[1].dy).toBeCloseTo(mixed[0].font*1.2,2);
    expect(mixed[0].lines[0].bottom).toBeLessThan(mixed[0].lines[1].top);
    expect(mixed[0].bounds.bottom).toBeLessThan(mixed[1].bounds.top);
    await testInfo.attach('mixed-geometry',{body:JSON.stringify({entryWidth,mixed},null,2),contentType:'application/json'});
    await root.locator('#'+type+'Plot').screenshot({path:testInfo.outputPath('mixed-wrapped-legend.png')});

    await root.locator('.resizer-options-summary').click();
    await root.locator('.resizer-fontresize-checkbox').check({timeout:5000});
    await root.locator('.resizer-options-summary').click();
    await ready();
    const handle=root.locator('.svgbox .resizer-vertical').first();
    await handle.scrollIntoViewIfNeeded();
    const rect=await handle.boundingBox();
    expect(rect).not.toBeNull();
    await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
    await page.mouse.down();
    await page.mouse.move(rect.x+rect.width/2+96,rect.y+rect.height/2,{steps:6});
    await page.mouse.up();
    await ready();
    const resized=await labels.evaluateAll(nodes=>nodes.map(node=>({
      font:parseFloat(getComputedStyle(node).fontSize),
      lines:[...node.querySelectorAll('tspan')].map(t=>({width:t.getComputedTextLength(),dy:Number(t.getAttribute('dy'))}))
    })));
    await testInfo.attach('resize-geometry',{body:JSON.stringify({entryWidth,mixed,resized},null,2),contentType:'application/json'});
    expect(resized[0].font).toBeGreaterThan(mixed[0].font);
    expect(resized[0].lines.length).toBeGreaterThan(1);
    expect(resized[0].lines.every(line=>line.width<=entryWidth+0.5)).toBe(true);
    expect(resized[0].lines[1].dy).toBeCloseTo(resized[0].font*1.2,2);

    // Exercise the existing ordinary persisted inline-run format, rather
    // than injecting SVG text or relying on a native-only render path.
    await page.evaluate(async type=>{
      const tab=Main.session.getActiveTab(),component=Components[type];
      const payload=component.getPayload({tabId:tab.id});
      payload.config.fontStyles={'legend-0':{fontFamily:'Arial',fontSize:'12px',inlineSegments:[
        {start:5,end:13,style:{fontSize:'32px',fontWeight:'bold',fontFamily:'Arial'}}]}};
      payload.config.legendLayout={...payload.config.legendLayout,labelWidthPx:150};
      Main.session.assignTabPayload(tab,payload,{reason:'legend-inline-archive-witness'});
      await component.loadFromPayload(payload,{tabId:tab.id,reason:'legend-inline-archive-witness'});
    },type);
    await ready();
    const readRich=()=>labels.evaluateAll(nodes=>nodes.map(node=>({
      text:node.dataset.fontStructureSource||node.textContent,
      top:node.getBBox().y,bottom:node.getBBox().y+node.getBBox().height,
      lines:[...node.querySelectorAll(':scope > tspan')].map(line=>({
        text:line.textContent,width:line.getComputedTextLength(),dy:Number(line.getAttribute('dy')),
        runs:[...line.querySelectorAll('tspan')].map(run=>({text:run.textContent,font:getComputedStyle(run).fontSize,weight:getComputedStyle(run).fontWeight}))
      }))
    })));
    const rich=await readRich();
    expect(rich[0].text).toBe('Mean reaction time');
    expect(rich[0].lines.map(line=>line.text).join(' ')).toBe('Mean reaction time');
    expect(rich[0].lines.length).toBeGreaterThan(1);
    expect(rich[0].lines.flatMap(line=>line.runs)).toContainEqual({text:'reaction',font:'32px',weight:'700'});
    expect(rich[0].lines.every(line=>line.width<=150.5)).toBe(true);
    expect(rich[0].bottom).toBeLessThan(rich[1].top);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'legend-inline-archive-witness'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await ready();
    expect(await readRich()).toEqual(rich);
    await testInfo.attach('rich-inline-geometry',{body:JSON.stringify(rich,null,2),contentType:'application/json'});

    await page.evaluate(async type=>{
      const tab=Main.session.getActiveTab(),component=Components[type];
      const payload=component.getPayload({tabId:tab.id});
      payload.config.fontStyles={'legend-0':{fontFamily:'Arial',fontSize:'12px',inlineSegments:[
        {start:0,end:4,style:{fontSize:'200%',baselineShift:'super'}},
        {start:5,end:13,style:{fontSize:'2em',baselineShift:'sub'}},
        {start:14,end:18,style:{fontSize:'200%',baselineShift:'super'}}]}};
      payload.config.legendLayout={...payload.config.legendLayout,labelWidthPx:100};
      Main.session.assignTabPayload(tab,payload,{reason:'legend-script-archive-witness'});
      await component.loadFromPayload(payload,{tabId:tab.id,reason:'legend-script-archive-witness'});
    },type);
    await ready();
    const readScript=()=>labels.evaluateAll(nodes=>nodes.map(node=>({
      text:node.dataset.fontStructureSource||node.textContent,
      top:node.getBBox().y,bottom:node.getBBox().y+node.getBBox().height,
      lines:[...node.querySelectorAll(':scope > tspan')].map(line=>({
        text:line.textContent,width:line.getComputedTextLength(),top:line.getBBox().y,
        bottom:line.getBBox().y+line.getBBox().height,
        runs:[...line.querySelectorAll('tspan')].map(run=>({text:run.textContent,font:getComputedStyle(run).fontSize}))
      }))
    })));
    const scripted=await readScript();
    await testInfo.attach('script-geometry',{body:JSON.stringify(scripted,null,2),contentType:'application/json'});
    expect(scripted[0].lines.map(line=>line.text)).toEqual(['Mean','reaction','time']);
    expect(scripted[0].lines.flatMap(line=>line.runs).map(run=>run.font)).toEqual(['24px','24px','24px']);
    expect(scripted[0].lines.every(line=>line.width<=100.5)).toBe(true);
    for(let i=1;i<scripted[0].lines.length;i++) expect(scripted[0].lines[i-1].bottom).toBeLessThan(scripted[0].lines[i].top);
    expect(scripted[0].bottom).toBeLessThan(scripted[1].top);
    const readScriptScene=()=>page.evaluate(type=>{
      const tab=Main.session.getActiveTab();
      const svg=document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const legend=svg.querySelector('[data-legend-viewport-content="true"]');
      const box=svg.closest('.svgbox');
      const rect=node=>{const b=node.getBoundingClientRect();return [b.width,b.height];};
      return {data:tab.payload.data,fontStyles:tab.payload.config.fontStyles,legendLayout:tab.payload.config.legendLayout,
        graphSizing:tab.payload.meta?.graphSizing,svg:{viewBox:svg.getAttribute('viewBox'),size:rect(svg),style:svg.getAttribute('style')},
        box:{size:rect(box),style:box.getAttribute('style')},legend:legend.outerHTML};
    },type);
    const scene=await readScriptScene();
    const scriptedArchive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'legend-script-archive-witness'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(scriptedArchive.base64,'base64'),{componentType:type});
    await ready();
    await testInfo.attach('script-archive-scene',{body:JSON.stringify({before:scene,after:await readScriptScene()},null,2),contentType:'application/json'});
    expect(await readScript()).toEqual(scripted);
  });
}

async function readScaleMetrics(page, componentCase) {
  return page.evaluate(({ type, svgSelector, scaleSelector }) => {
    const svg = document.querySelector(`#${type}Page:not([hidden]) ${svgSelector}`);
    const scale = svg?.querySelector(scaleSelector);
    const tick = scale?.querySelector('text[data-font-role="scaleTick"]');
    const svgBox = svg?.closest('.svgbox');
    let reserve = Number(svg?.dataset?.graphContentReserveRight);
    if (type === 'heatmap') {
      const cells = svg?.querySelector('[data-layer="cells"]');
      const matrixEnd = Number(cells?.getAttribute('data-heatmap-data-start-x'))
        + Number(cells?.getAttribute('data-heatmap-width'));
      const sceneWidth = Number(svg?.dataset?.heatmapSceneWidth);
      reserve = Number.isFinite(sceneWidth) && Number.isFinite(matrixEnd) ? sceneWidth - matrixEnd : NaN;
    }
    return {
      fontSize: Number.parseFloat(tick?.getAttribute('font-size') || ''),
      renderedScaleWidth: Number(scale?.getBBox?.().width),
      reserve,
      outerReservePx: Number.parseFloat(svgBox?.style?.getPropertyValue('--graph-content-extra-right') || '0')
    };
  }, { type: componentCase.type, svgSelector: componentCase.svg, scaleSelector: componentCase.scale });
}

for (const componentCase of CATEGORICAL_LEGEND_CASES) {
  const modeLabel = componentCase.viewMode ? ' 3D' : (componentCase.chartType ? ` ${componentCase.chartType}` : '');
  test(`${componentCase.type}${modeLabel} legend reserve follows font size changes and undo`, async ({ page }) => {
    test.setTimeout(90_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = COMPONENT_MATRIX.find(entry => entry.type === componentCase.type);
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });

    if (componentCase.grouped) {
      await page.evaluate(() => {
        const format = document.querySelector('#boxTableFormat');
        format.value = 'grouped';
        format.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await clickExampleButton(page, component, { requireMountedRoot: true });
    }

    if (componentCase.viewMode) {
      await page.evaluate(async ({ type, selector }) => {
        const mode = document.querySelector(`#${type}Page:not([hidden]) ${selector}`);
        mode.value = '3d';
        mode.dispatchEvent(new Event('change', { bubbles: true }));
      }, { type: componentCase.type, selector: componentCase.viewMode });
      if (componentCase.reloadExample) {
        await clickExampleButton(page, component, { requireMountedRoot: true });
      } else {
        await page.evaluate(async type => {
          const tab = window.Main.session.getActiveTab();
          await window.Components[type].draw({ reason: 'e2e-legend-font-reserve-3d', tabId: tab.id });
        }, componentCase.type);
      }
      await page.waitForFunction(({ type, svgSelector }) => (
        document.querySelector(`#${type}Page:not([hidden]) ${svgSelector}`)?.dataset?.viewMode === '3d'
      ), { type: componentCase.type, svgSelector: componentCase.svg });
    }

    if (componentCase.chartType) {
      await page.locator(`#${componentCase.type}Page:not([hidden]) #pieChartType`).selectOption(componentCase.chartType);
      await waitForComponentReady(page, componentCase.type);
    }

    await page.evaluate(async ({ type, toggle }) => {
      const control = document.querySelector(`#${type}Page:not([hidden]) ${toggle}`);
      if (control && !control.checked) {
        control.checked = true;
        control.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const tab = window.Main.session.getActiveTab();
      await window.Components[type].draw({ reason: 'e2e-legend-font-reserve-setup', tabId: tab.id });
    }, componentCase);

    const text = page.locator(`#${componentCase.type}Page:not([hidden]) ${componentCase.svg} [data-legend-viewport-content="true"] text`).first();
    await expect(text).toBeVisible();
    await text.dispatchEvent('click');
    await expect(page.locator('.font-controls-panel[data-open="1"]')).toBeVisible();

    const baseline = await readLegendMetrics(page, componentCase);
    await setLegendFontSize(page, 24);
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readLegendMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeGreaterThan(baseline.reserve);
    const large = await readLegendMetrics(page, componentCase);
    await setLegendFontSize(page, 6);
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readLegendMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeLessThan(large.reserve);
    const small = await readLegendMetrics(page, componentCase);
    expect(small.renderedLegendWidth, JSON.stringify({ large, small })).toBeLessThan(large.renderedLegendWidth);
    expect(large.reserve, JSON.stringify({ baseline, large, small })).toBeGreaterThan(baseline.reserve);
    expect(small.reserve, JSON.stringify({ baseline, large, small })).toBeLessThan(large.reserve);
    expect(large.outerReservePx, JSON.stringify({ baseline, large })).toBeGreaterThan(baseline.outerReservePx);
    expect(small.outerReservePx, JSON.stringify({ large, small })).toBeLessThan(large.outerReservePx);

    await page.evaluate(() => window.Shared.undoManager.undo());
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readLegendMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeGreaterThan(small.reserve);
    const restored = await readLegendMetrics(page, componentCase);
    expect(restored.fontSize).toBeCloseTo(large.fontSize, 1);
    expect(restored.reserve, JSON.stringify({ large, small, restored })).toBeCloseTo(large.reserve, 1);
    expect(restored.outerReservePx, JSON.stringify({ large, restored })).toBeCloseTo(large.outerReservePx, 1);
    await page.evaluate(() => window.Shared.undoManager.redo());
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readLegendMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeCloseTo(small.reserve, 1);
    const redone = await readLegendMetrics(page, componentCase);
    expect(redone.fontSize).toBeCloseTo(small.fontSize, 1);
    expect(redone.reserve, JSON.stringify({ small, redone })).toBeCloseTo(small.reserve, 1);
    expect(redone.outerReservePx, JSON.stringify({ small, redone })).toBeCloseTo(small.outerReservePx, 1);
  });
}

for (const componentCase of SCALE_LEGEND_CASES) {
  test(`${componentCase.type} scale legend reserve follows font size changes and undo`, async ({ page }) => {
    test.setTimeout(90_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = COMPONENT_MATRIX.find(entry => entry.type === componentCase.type);
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });

    const tick = page.locator(`#${componentCase.type}Page:not([hidden]) ${componentCase.scale} text[data-font-role="scaleTick"]`).first();
    await expect(tick).toBeVisible();
    await tick.dispatchEvent('click');
    const panel = page.locator('.font-controls-panel[data-open="1"]');
    await expect(panel.locator('.font-controls-panel__field--scope select')).toHaveValue('scale');

    const baseline = await readScaleMetrics(page, componentCase);
    await setLegendFontSize(page, 24);
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readScaleMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeGreaterThan(baseline.reserve);
    const large = await readScaleMetrics(page, componentCase);
    if (componentCase.type !== 'heatmap') {
      expect(large.outerReservePx, JSON.stringify({ baseline, large })).toBeGreaterThan(baseline.outerReservePx);
    }
    await setLegendFontSize(page, 6);
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readScaleMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeLessThan(large.reserve);
    const small = await readScaleMetrics(page, componentCase);
    expect(small.renderedScaleWidth, JSON.stringify({ large, small })).toBeLessThan(large.renderedScaleWidth);
    if (componentCase.type !== 'heatmap') {
      expect(small.outerReservePx, JSON.stringify({ large, small })).toBeLessThan(large.outerReservePx);
    }

    await page.evaluate(() => window.Shared.undoManager.undo());
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readScaleMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeGreaterThan(small.reserve);
    const restored = await readScaleMetrics(page, componentCase);
    expect(restored.fontSize).toBeCloseTo(large.fontSize, 1);
    expect(restored.reserve, JSON.stringify({ large, small, restored })).toBeCloseTo(large.reserve, 1);
    if (componentCase.type !== 'heatmap') {
      expect(restored.outerReservePx, JSON.stringify({ large, restored })).toBeCloseTo(large.outerReservePx, 1);
    }
    await page.evaluate(() => window.Shared.undoManager.redo());
    await waitForComponentReady(page, componentCase.type);
    await expect.poll(async () => (await readScaleMetrics(page, componentCase)).reserve, { timeout: 20_000 })
      .toBeCloseTo(small.reserve, 1);
    const redone = await readScaleMetrics(page, componentCase);
    expect(redone.fontSize).toBeCloseTo(small.fontSize, 1);
    expect(redone.reserve, JSON.stringify({ small, redone })).toBeCloseTo(small.reserve, 1);
    if (componentCase.type !== 'heatmap') {
      expect(redone.outerReservePx, JSON.stringify({ small, redone })).toBeCloseTo(small.outerReservePx, 1);
    }
  });
}
