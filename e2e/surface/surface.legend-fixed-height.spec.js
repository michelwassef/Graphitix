const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { readSvgGeometryBounds } = require('../helpers/svgGeometry');

const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive, summarizeArchiveMetadata } = require('../helpers/archiveDriver');

async function readLegend(page) {
  const legendState = await page.evaluate(() => {
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const legend = svg?.querySelector('g.surface-legend');
    const bar = legend?.querySelector('[data-surface-color-scale-bar="1"]');
    const ticks = Array.from(legend?.querySelectorAll('[data-surface-color-scale-tick="1"]') || []);
    const labels = Array.from(legend?.querySelectorAll('text[data-font-role="scaleTick"]') || []);
    const barStyle = bar ? getComputedStyle(bar) : null;
    const session = window.Components?.surface?.__testHooks?.getSession?.();
    return {
      transform: legend?.getAttribute('transform') || null,
      mode: legend?.dataset?.surfaceLegendHeightMode || null,
      zoom: Number(svg?.closest('.svgbox')?.dataset.resizerZoomLevel || 1),
      border: bar ? {
        stroke: bar.getAttribute('stroke'),
        width: bar.getAttribute('stroke-width'),
        vectorEffect: bar.getAttribute('vector-effect'),
        renderedStroke: barStyle?.stroke || null,
        renderedWidth: barStyle?.strokeWidth || null
      } : null,
      tickCount: ticks.length,
      labels: labels.map(node => node.textContent),
      labelsOnRight: labels.every(node => Number(node.getAttribute('x')) > Number(bar?.getAttribute('width'))),
      position: session?.state?.labelPositions?.legend || null
    };
  });
  const { bar } = await readSvgGeometryBounds(page, {
    bar: '#surfacePage:not([hidden]) #surfaceSvg [data-surface-color-scale-bar="1"]'
  });
  return { ...legendState, bar: bar[0] || null };
}

test('Surface uses a draggable Heatmap-style fixed-height color legend', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, { type: 'surface', pageId: 'surfacePage' }, { first: true });
  await clickExpectedExampleButton(page, 'surfaceLoadExample');
  await page.waitForFunction(() => {
    const workspace = window.Main?.session?.workspaceState;
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    return svg?.querySelectorAll('g.surface-faces polygon').length > 0
      && svg?.querySelectorAll('g.surface-legend text[data-font-role="scaleTick"]').length === 5
      && window.Components?.surface?.isIdleForSnapshot?.({ tabId: workspace?.activeTabId }) === true;
  });

  const before = await readLegend(page);
  expect(before.mode).toBe('fixed');
  expect(before.bar.width / before.zoom).toBeCloseTo(15, 0);
  expect(before.bar.height / before.zoom).toBeCloseTo(80, 0);
  expect(before.border).toEqual({
    stroke: '#333',
    width: '1',
    vectorEffect: 'non-scaling-stroke',
    renderedStroke: 'rgb(51, 51, 51)',
    renderedWidth: '1px'
  });
  expect(before.tickCount).toBe(5);
  expect(before.labels).toHaveLength(5);
  expect(before.labelsOnRight).toBe(true);

  const bar = page.locator('#surfacePage:not([hidden]) #surfaceSvg [data-surface-color-scale-bar="1"]');
  const box = await bar.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 45, box.y + 30, { steps: 8 });
  await page.mouse.up();

  await expect.poll(async () => (await readLegend(page)).position).not.toBeNull();
  const dragged = await readLegend(page);
  expect(dragged.transform).not.toBe(before.transform);

  await page.evaluate(() => {
    window.Components.surface.draw({ force: true, reason: 'e2e-surface-fixed-legend-redraw' });
  });
  await expect.poll(async () => (await readLegend(page)).transform).toBe(dragged.transform);
  const redrawn = await readLegend(page);
  expect(redrawn.bar.width / redrawn.zoom).toBeCloseTo(15, 0);
  expect(redrawn.bar.height / redrawn.zoom).toBeCloseTo(80, 0);
  expect(redrawn.tickCount).toBe(5);
  const limitBox = await bar.boundingBox();
  await page.mouse.move(limitBox.x + limitBox.width / 2, limitBox.y + limitBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(limitBox.x - 1000, limitBox.y, { steps: 5 });
  await page.mouse.up();
  const leftLimit = await page.evaluate(() => {
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const legend = svg?.querySelector('g.surface-legend');
    const compact = rect => rect ? ({ left: rect.left, right: rect.right, width: rect.width }) : null;
    return { svg: compact(svg?.getBoundingClientRect()), legend: compact(legend?.getBoundingClientRect()) };
  });
  expect(Math.abs(leftLimit.legend.left - leftLimit.svg.left)).toBeLessThanOrEqual(1.5);

  const rightStart = await bar.boundingBox();
  await page.mouse.move(rightStart.x + rightStart.width / 2, rightStart.y + rightStart.height / 2);
  await page.mouse.down();
  await page.mouse.move(1200, rightStart.y, { steps: 5 });
  await page.mouse.up();
  const rightLimit = await page.evaluate(() => {
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const legend = svg?.querySelector('g.surface-legend');
    return {
      svgRight: svg?.getBoundingClientRect?.().right || 0,
      legendRight: legend?.getBoundingClientRect?.().right || 0
    };
  });
  expect(Math.abs(rightLimit.svgRight - rightLimit.legendRight)).toBeLessThanOrEqual(1.5);
  expect(issues.critical).toEqual([]);
});

test('a left-positioned Surface legend stays inside after container resize', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, { type: 'surface', pageId: 'surfacePage' }, { first: true });
  await clickExpectedExampleButton(page, 'surfaceLoadExample');
  await page.waitForFunction(() => {
    const workspace = window.Main?.session?.workspaceState;
    return document.querySelectorAll('#surfacePage:not([hidden]) #surfaceSvg g.surface-faces polygon').length > 0
      && window.Components?.surface?.isIdleForSnapshot?.({ tabId: workspace?.activeTabId }) === true;
  });

  const bar = page.locator('#surfacePage:not([hidden]) #surfaceSvg [data-surface-color-scale-bar="1"]');
  const barBox = await bar.boundingBox();
  await page.mouse.move(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(0, barBox.y, { steps: 8 });
  await page.mouse.up();

  const beforeWidth = await page.locator('#surfacePage:not([hidden]) #surfaceSvg').evaluate(svg => svg.getBoundingClientRect().width);
  const handle = page.locator('#surfacePage:not([hidden]) #surfaceGraphPanel .svgbox .resizer-vertical');
  const handleBox = await handle.boundingBox();
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x - 70, handleBox.y + handleBox.height / 2, { steps: 10 });
  await page.mouse.up();

  await page.waitForFunction(previousWidth => {
    const workspace = window.Main?.session?.workspaceState;
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    return svg?.getBoundingClientRect?.().width < previousWidth - 30
      && window.Components?.surface?.isIdleForSnapshot?.({ tabId: workspace?.activeTabId }) === true;
  }, beforeWidth);
  const after = await page.evaluate(() => {
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const legend = svg?.querySelector('g.surface-legend');
    const svgRect = svg?.getBoundingClientRect?.();
    const legendRect = legend?.getBoundingClientRect?.();
    const session = window.Components?.surface?.__testHooks?.getSession?.();
    return {
      svg: svgRect ? { left: svgRect.left, right: svgRect.right } : null,
      legend: legendRect ? { left: legendRect.left, right: legendRect.right } : null,
      position: session?.state?.labelPositions?.legend || null
    };
  });
  expect(after.legend.left).toBeGreaterThanOrEqual(after.svg.left - 1.5);
  expect(after.legend.right).toBeLessThanOrEqual(after.svg.right + 1.5);
  expect(after.position).toBeTruthy();
  expect(issues.critical).toEqual([]);
});

test('Surface palette, asymmetric center and custom stops survive history and cold reopen', async ({page,browser,baseURL},testInfo) => {
  test.setTimeout(150000);
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, {type:'surface',pageId:'surfacePage',exampleButtonId:'surfaceLoadExample'}, {first:true,loadExample:true});
  const ready = p => waitForComponentOwnerReady(p, 'surface', {requireMountedRoot:true,requirePublished:true,requireIdle:true});
  await ready(page);
  const scene = p => p.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const session = Components.surface.__testHooks.getSession(tab.id);
    return {
      data:tab.payload.data, stats:tab.payload.stats, ramp:tab.payload.config.settings.colorRamp,
      owner:session.state.settings.colorRamp, frame:svg.getAttribute('viewBox'),
      faces:Array.from(svg.querySelectorAll('g.surface-faces polygon'), node => [node.getAttribute('points'),node.getAttribute('fill')]),
      stops:Array.from(svg.querySelectorAll('stop[data-quantitative-ramp]'), node => [node.getAttribute('offset'),node.getAttribute('stop-color')]),
      ticks:Array.from(svg.querySelectorAll('g.surface-legend text[data-font-role="scaleTick"]'), node => node.textContent)
    };
  });
  const choose = async name => {
    await page.locator('#surfacePage .color-scheme-picker__button').click();
    await page.getByRole('option',{name,exact:true}).click();
    await ready(page);
  };
  const initial = await scene(page);
  expect(initial.faces.length).toBeGreaterThan(0);
  await choose('Plasma');
  const plasma = await scene(page);
  expect(plasma.ramp).toEqual({version:1,palette:'plasma',scale:{mode:'linear',min:null,max:null}});
  expect(plasma.owner).toEqual(plasma.ramp);
  expect(plasma.faces.map(f=>f[0])).toEqual(initial.faces.map(f=>f[0]));
  expect(plasma.faces.map(f=>f[1])).not.toEqual(initial.faces.map(f=>f[1]));
  expect(plasma.data).toEqual(initial.data);
  expect(plasma.stats).toEqual(initial.stats);
  await page.locator('#surfacePage .color-scheme-picker__edit').click();
  const field = key => page.locator('[data-quantitative-type="surface"]:visible [data-quantitative-field="'+key+'"]');
  await expect(field('mode')).toBeVisible();
  await field('mode').selectOption('centered');
  const number = async (key,value) => {
    await field(key).fill(String(value));
    await page.evaluate(()=>Shared.colorSchemes.syncQuantitativeFields('surface',document));
    await expect(field(key)).toHaveValue(String(value));
    await field(key).press('Tab');
    await ready(page);
  };
  await number('min',-4);
  await number('max',8);
  await number('center',2);
  await number('max',10);
  const centered = await scene(page);
  expect(centered.ramp.scale).toEqual({mode:'centered',center:2,min:-4,max:10});
  expect(centered.ticks.map(s=>Number(s.replace('−','-')))).toEqual([-4,-1,2,6,10]);
  const revision = () => page.evaluate(() => Main.session.getActiveTab().userRevision);
  const beforeInvalid = await revision();
  await number('min',3);
  expect(await revision()).toBe(beforeInvalid);
  expect(await scene(page)).toEqual(centered);
  await page.screenshot({path:testInfo.outputPath('surface-centered.png')});
  await choose('Custom');
  await expect(field('positive')).toBeVisible();
  const custom = await scene(page);
  expect(custom.ramp.palette).toEqual(['#0d0887','#e16462','#f0f921']);
  expect(custom.ramp.scale).toEqual(centered.ramp.scale);
  await number('stopCount',7);
  const expanded=await scene(page);
  expect(expanded.ramp.palette).toHaveLength(7);
  expect(expanded.ramp.scale).toEqual(custom.ramp.scale);
  expect(await page.evaluate(()=>Shared.undoManager.undo({tabId:Main.session.getActiveTab().id}))).toBe(true);
  await ready(page);
  expect(await scene(page)).toEqual(custom);
  for(const [phase, expected] of [['undo',centered],['redo',custom]]){
    expect(await page.evaluate(phase=>Shared.undoManager[phase]({tabId:Main.session.getActiveTab().id}),phase)).toBe(true);
    await ready(page);
    expect(await scene(page)).toEqual(expected);
  }
  await page.setViewportSize({width:1000,height:800});
  await page.screenshot({path:testInfo.outputPath('surface-custom-narrow.png')});
  await page.setViewportSize(viewport);
  await ready(page);
  const first = await page.evaluate(()=>Main.session.getActiveTab().id);
  await openComponentFromWelcome(page, {type:'surface',pageId:'surfacePage',exampleButtonId:'surfaceLoadExample'}, {loadExample:true});
  await ready(page);
  await choose('Magma');
  const sibling = await scene(page);
  expect(sibling.ramp.palette).toBe('magma');
  for(const phase of ['undo','redo']){
    expect(await page.evaluate(({first,phase})=>Shared.undoManager[phase]({tabId:first}),{first,phase})).toBe(true);
    const inactive = await page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id).payload.config.settings.colorRamp,first);
    expect(inactive).toEqual(phase === 'undo' ? centered.ramp : custom.ramp);
    expect(await scene(page)).toEqual(sibling);
  }
  await page.locator('#workspaceTabsList [data-tab-id="'+first+'"]').first().click();
  await ready(page);
  expect(await scene(page)).toEqual(custom);
  await page.locator('#surfacePage [data-color-appearance-select]').selectOption('dark');
  await ready(page);
  const dark = await scene(page);
  expect(dark.owner).toEqual(custom.ramp);
  expect(dark.ramp).toEqual(custom.ramp);
  expect(dark.stops).not.toEqual(custom.stops);
  expect(dark.faces.map(f=>f[1])).not.toEqual(custom.faces.map(f=>f[1]));
  await page.screenshot({path:testInfo.outputPath('surface-dark.png')});
  await page.locator('#surfacePage [data-color-appearance-select]').selectOption('light');
  await ready(page);
  expect(await scene(page)).toEqual(custom);
  for(const [payloadMode, stored, includeRenderCache] of [
    ['full', 'full', true], ['lite', 'lite', true], ['adaptive', 'full', false]
  ]){
    const archive = await buildWorkspaceArchive(page, {
      scope:'workspace', snapshotKind:'document-snapshot', compression:'STORE',
      payloadMode, includeRenderCacheInSnapshot: includeRenderCache
    });
    const parsed = summarizeArchiveMetadata(await parseWorkspaceArchive(page, archive.base64));
    const owners = parsed.tabs.filter(tab => tab.type === 'surface');
    expect(owners).toHaveLength(2);
    expect(owners.map(tab => tab.payloadMode)).toEqual([stored, stored]);
    expect(owners.map(tab => tab.hasRenderCache)).toEqual([includeRenderCache, includeRenderCache]);
    const fresh = await browser.newContext({baseURL,viewport});
    try{
      const p = await fresh.newPage();
      await installLocalCdnOverrides(p);
      await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'surface'});
      await waitForDocumentOpenComplete(p);
      await ready(p);
      expect(await scene(p)).toEqual(custom);
      await expect(p.locator('#surfacePage .color-scheme-picker__button')).toHaveAccessibleName('Palette: Custom');
      const ids = await p.evaluate(() => Main.session.workspaceState.tabs.filter(t => t.type === 'surface').map(t => t.id));
      expect(ids).toHaveLength(2);
      await p.locator('#workspaceTabsList [data-tab-id="' + ids[1] + '"]').first().click();
      await ready(p);
      expect(await scene(p)).toEqual(sibling);
      await expect(p.locator('#surfacePage .color-scheme-picker__button')).toHaveAccessibleName('Palette: Magma');
      await p.locator('#workspaceTabsList [data-tab-id="' + ids[0] + '"]').first().click();
      await ready(p);
      expect(await scene(p)).toEqual(custom);
    }finally{ await fresh.close(); }
  }
});

test('Surface quantitative palette survives mounted export and copy', async ({ page, browserName }, testInfo) => {
  test.setTimeout(120_000);
  const { readFile } = require('node:fs/promises');
  const issues = registerIssueCollectors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined });
    window.__surfaceClipboard = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write(items) { window.__surfaceClipboard.push(items[0].items); return Promise.resolve(); } }
    });
    window.ClipboardItem = class {
      constructor(items) { this.items = items; }
      static supports() { return true; }
    };
  });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, {
    type: 'surface', pageId: 'surfacePage', exampleButtonId: 'surfaceLoadExample'
  }, { first: true, loadExample: true });
  const ready = () => waitForComponentOwnerReady(page, 'surface', {
    requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  await ready();
  const root = page.locator('#surfacePage:not([hidden])');
  const choose = async name => {
    await root.locator('.color-scheme-picker__button').click();
    await page.getByRole('option', { name, exact: true }).click();
    await ready();
  };
  await choose('Plasma');
  await root.locator('.color-scheme-picker__edit').click();
  const field = key => page.locator('[data-quantitative-type="surface"]:visible [data-quantitative-field="' + key + '"]');
  await field('mode').selectOption('centered');
  await ready();
  for (const [key, value] of [['min', -4], ['max', 10], ['center', 2]]) {
    await field(key).fill(String(value));
    await field(key).press('Tab');
    await ready();
  }
  await choose('Custom');
  const owner = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    return { payload: tab.payload, revision: tab.userRevision };
  });
  const before = await owner();
  expect(before.payload.config.settings.colorRamp).toEqual({
    version: 1, palette: ['#0d0887', '#e16462', '#f0f921'],
    scale: { mode: 'centered', min: -4, max: 10, center: 2 }
  });
  const scene = xml => page.evaluate(xml => {
    const svg = xml === null ? document.querySelector('#surfacePage:not([hidden]) #surfaceSvg')
      : new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement;
    if (svg.localName !== 'svg') throw new Error('Invalid SVG');
    const ctx = document.createElement('canvas').getContext('2d');
    const color = value => {
      if (!value || value === 'none') return value;
      ctx.fillStyle = '#010203';
      ctx.fillStyle = value;
      return ctx.fillStyle;
    };
    // Compare the effective paint, not the spelling of an RGBA attribute.
    // The existing static SVG contract uses 8-bit color alpha and serializes
    // the combined paint opacity to three decimal places.
    const paint = (node, kind) => {
      const css = color(node.getAttribute(kind) || node.style[kind]);
      const opacity = Number(node.getAttribute(kind + '-opacity') ?? 1);
      const rgba = typeof css === 'string' && css.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)$/);
      const rgb = rgba ? color('rgb(' + rgba.slice(1, 4).join(',') + ')') : css;
      const alpha = rgba ? Math.round(Number(rgba[4]) * 255) / 255 : 1;
      return [rgb, Number((alpha * opacity).toFixed(3))];
    };
    const gradients = Array.from(svg.querySelectorAll('linearGradient'));
    const references = gradients.filter(g => Array.from(svg.querySelectorAll('[fill]'))
      .some(node => node.getAttribute('fill') === 'url(#' + g.id + ')'));
    return {
      faces: Array.from(svg.querySelectorAll('polygon.surface-face'), node => [paint(node, 'fill'), paint(node, 'stroke')]),
      panes: Array.from(svg.querySelectorAll('polygon:not(.surface-face)'), node => paint(node, 'fill')),
      gradients: gradients.map(g => Array.from(g.querySelectorAll('stop'), stop => [
        Number.parseFloat(stop.getAttribute('offset')), color(stop.getAttribute('stop-color') || stop.style.stopColor)
      ])),
      references: references.length,
      texts: Array.from(svg.querySelectorAll('text'), node => node.textContent.trim()),
      width: Number.parseFloat(svg.getAttribute('width')),
      height: Number.parseFloat(svg.getAttribute('height'))
    };
  }, xml);
  const live = await scene(null);
  expect(live.faces.length).toBeGreaterThan(0);
  expect(new Set(live.faces.map(face => face[0][0])).size).toBeGreaterThan(1);
  expect(live.panes).toHaveLength(6);
  expect(live.faces.every(face => face[0][1] === 0.95)).toBe(true);
  expect(live.references).toBe(1);
  expect(live.gradients).toEqual([[[0, '#0d0887'], [50, '#e16462'], [100, '#f0f921']]]);
  const open = async action => {
    const menu = root.locator('#surfaceExportControls [data-action-key="' + action + '"]');
    await menu.locator('button.export-select').click();
    return menu;
  };
  const select = async (action, format) => (await open(action)).locator('[role="menuitem"][data-format="' + format + '"]').click();
  const download = async format => {
    const pending = page.waitForEvent('download');
    await select('download', format);
    const file = await pending;
    const target = testInfo.outputPath('surface-palette.' + format);
    await file.saveAs(target);
    return readFile(target);
  };
  const xml = (await download('svg')).toString('utf8');
  const vector = await scene(xml);
  expect(vector.faces).toEqual(live.faces);
  expect(vector.panes).toEqual(live.panes);
  expect(vector.gradients).toEqual(live.gradients);
  expect(vector.references).toBe(1);
  for (const tick of ['-4', '-1', '2', '6', '10']) {
    expect(vector.texts.map(t => t.replace('−', '-'))).toContain(tick);
  }
  const png = await download('png');
  const raster = await page.evaluate(async ({ xml, base64, width, height }) => {
    const bitmap = await createImageBitmap(await fetch('data:image/png;base64,' + base64).then(r => r.blob()));
    const scale = Shared.exporter.DEFAULT_PNG_SCALE;
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const actual = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    await image.decode();
    ctx.scale(scale, scale);
    ctx.drawImage(image, 0, 0, width, height);
    const reference = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    return {
      size: [bitmap.width, bitmap.height], expectedSize: [Math.round(width * scale), Math.round(height * scale)],
      same: actual.every((value, i) => value === reference[i]),
      digest: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', actual)))
    };
  }, { xml, base64: png.toString('base64'), width: vector.width, height: vector.height });
  expect(raster.size).toEqual(raster.expectedSize);
  expect(raster.same).toBe(true);
  if (browserName === 'firefox') {
    await expect((await open('copy')).locator('[data-format="svg"]')).toBeDisabled();
    await page.keyboard.press('Escape');
  } else {
    await select('copy', 'svg');
    await page.waitForFunction(() => window.__surfaceClipboard.length === 1);
    const copied = await page.evaluate(async () => (await window.__surfaceClipboard[0]['image/svg+xml']).text());
    expect(await scene(copied)).toEqual(vector);
  }
  const count = browserName === 'firefox' ? 1 : 2;
  await select('copy', 'png');
  await page.waitForFunction(count => window.__surfaceClipboard.length === count, count);
  const copied = await page.evaluate(async index => {
    const item = window.__surfaceClipboard[index];
    const wrapper = new DOMParser().parseFromString(await (await item['image/svg+xml']).text(), 'image/svg+xml');
    const bitmap = await createImageBitmap(await fetch(wrapper.querySelector('image').getAttribute('href')).then(r => r.blob()));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return { size: [bitmap.width, bitmap.height], digest: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', ctx.getImageData(0, 0, canvas.width, canvas.height).data))) };
  }, count - 1);
  expect(copied).toEqual({ size: raster.size, digest: raster.digest });
  expect(await owner()).toEqual(before);
  expect(issues.critical).toEqual([]);
});

test('Surface point colors follow an independent asymmetric centered scale without changing geometry', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, {
    type: 'surface', pageId: 'surfacePage', exampleButtonId: 'surfaceLoadExample'
  }, { first: true });
  const ready = () => waitForComponentOwnerReady(page, 'surface', {
    requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  const csv = 'X,Y,Z\n0,0,-8\n1,0,-4\n2,0,-1\n3,0,2\n0,1,6\n1,1,10\n2,1,14\n3,1,';
  const file = page.locator('#surfaceFile');
  await file.evaluate(node => { node.dataset.importOptionsConfirmed = 'true'; });
  await file.setInputFiles({ name: 'surface-points.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  // Wait for this import's actual source and settings, rather than a ready
  // receipt belonging to the preceding empty owner.
  await page.waitForFunction(() => {
    const tab = Main.session.getActiveTab();
    return tab?.type === 'surface' && tab.payload?.data?.some(row => String(row[2]) === '14')
      && tab.payload?.config?.settings && Components.surface.isIdleForSnapshot({ tabId: tab.id });
  });
  await page.locator('#surfaceInterpolation').selectOption('scatter');
  await page.waitForFunction(() => {
    const tab = Main.session.getActiveTab();
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const points = Array.from(svg?.querySelectorAll('g.surface-points circle') || [])
      .filter(node => node.style.display !== 'none');
    return tab?.payload?.config?.settings?.interpolation === 'scatter' && points.length === 7
      && Components.surface.isIdleForSnapshot({ tabId: tab.id });
  });
  await ready();
  const root = page.locator('#surfacePage:not([hidden])');
  const read = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const owner = Components.surface.__testHooks.getSession(tab.id);
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const points = Array.from(svg.querySelectorAll('g.surface-points circle'))
      .filter(node => node.style.display !== 'none');
    return {
      data: tab.payload.data, stats: tab.payload.stats, ramp: tab.payload.config.settings.colorRamp,
      mesh: owner.cache.rotationModel.meshKey,
      frame: svg.getAttribute('viewBox'),
      coords: points.map(node => [node.getAttribute('cx'), node.getAttribute('cy'), node.getAttribute('r')]),
      colors: points.map(node => node.getAttribute('fill')).sort(),
      ticks: Array.from(svg.querySelectorAll('g.surface-legend text[data-font-role="scaleTick"]'), node => node.textContent)
    };
  });
  await expect.poll(async () => (await read()).coords.length).toBe(7);
  const choose = async name => {
    await root.locator('.color-scheme-picker__button').click();
    await page.getByRole('option', { name, exact: true }).click();
    await ready();
  };
  await choose('Plasma');
  await root.locator('.color-scheme-picker__edit').click();
  const field = key => page.locator('[data-quantitative-type="surface"]:visible [data-quantitative-field="' + key + '"]');
  await field('mode').selectOption('centered');
  await ready();
  for (const [key, value] of [['min', -4], ['max', 10], ['center', 2]]) {
    await field(key).fill(String(value));
    await field(key).press('Tab');
    await ready();
  }
  const prior = await read();
  await choose('Custom');
  const after = await read();
  expect(after.ramp).toEqual({ version: 1, palette: ['#0d0887', '#e16462', '#f0f921'],
    scale: { mode: 'centered', min: -4, max: 10, center: 2 } });
  // Independent channel interpolation: clipped endpoints, two interior
  // half-segments, explicit nonzero center, and one missing observation.
  expect(after.colors).toEqual([
    'rgb(13,8,135)', 'rgb(13,8,135)', 'rgb(119,54,117)', 'rgb(225,100,98)',
    'rgb(233,175,66)', 'rgb(240,249,33)', 'rgb(240,249,33)'
  ].sort());
  expect(after.ticks.map(value => Number(value.replace('−', '-')))).toEqual([-4,-1,2,6,10]);
  expect(after.data).toEqual(prior.data);
  expect(after.stats).toEqual(prior.stats);
  expect(after.coords).toEqual(prior.coords);
  expect(after.frame).toEqual(prior.frame);
  expect(after.mesh).toBeTruthy();
  expect(after.mesh).toBe(prior.mesh);
  expect(await page.evaluate(() => Shared.undoManager.undo({tabId:Main.session.getActiveTab().id}))).toBe(true);
  await ready();
  expect(await read()).toEqual(prior);
  expect(await page.evaluate(() => Shared.undoManager.redo({tabId:Main.session.getActiveTab().id}))).toBe(true);
  await ready();
  expect(await read()).toEqual(after);
  expect(issues.critical).toEqual([]);
});

test('Surface ordinary settings commit and replay on their owning tab', async ({page,browser,baseURL}) => {
  test.setTimeout(150000);
  const viewport = {width:1440,height:900};
  await page.setViewportSize(viewport);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  const open = first => openComponentFromWelcome(page, {
    type:'surface',pageId:'surfacePage',exampleButtonId:'surfaceLoadExample'
  }, {first,loadExample:true});
  const ready = p => waitForComponentOwnerReady(p,'surface',{
    requireMountedRoot:true,requirePublished:true,requireIdle:true
  });
  const active = p => p.evaluate(()=>Main.session.getActiveTab().id);
  const snapshot = (p,id) => p.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
    const owner=Components.surface.__testHooks.getSession(id);
    return {settings:tab.payload.config.settings,owner:owner.state.settings,
      data:tab.payload.data,stats:tab.payload.stats,exclusions:tab.payload.exclusions,
      filters:tab.payload.filters};
  },id);
  const scene = p => p.evaluate(()=>{
    const svg=document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    const root=svg.closest('#surfacePage');
    return {mode:svg.getAttribute('data-surface-render-mode'),frame:svg.getAttribute('viewBox'),
      points:Array.from(svg.querySelectorAll('g.surface-points circle'),n=>[n.getAttribute('cx'),n.getAttribute('cy'),n.getAttribute('fill'),n.style.display]),
      legend:!!svg.querySelector('g.surface-legend'),controls:Object.fromEntries(
        ['surfaceInterpolation','surfaceFontSize','surfaceAxisStroke','surfaceAxisColor','surfaceShowGrid','surfaceShowFrame','surfaceShowPoints','surfaceShowLegend'].map(id=>{
          const el=root.querySelector('#'+id);return [id,el.type==='checkbox'?el.checked:el.value];
        }))};
  });
  await open(true);
  await ready(page);
  const first=await active(page);
  const before=await snapshot(page,first);
  expect(before.owner).toEqual(before.settings);
  const root=page.locator('#surfacePage:not([hidden])');
  const controls=[
    ['interpolation','surfaceInterpolation','scatter','select'],
    ['fontSize','surfaceFontSize',13,'range'],
    ['axisStroke','surfaceAxisStroke',1.25,'range'],
    ['axisColor','surfaceAxisColor','#665544','color'],
    ['showGrid','surfaceShowGrid',!before.settings.showGrid,'checkbox'],
    ['showFrame','surfaceShowFrame',!before.settings.showFrame,'checkbox'],
    ['showPoints','surfaceShowPoints',!before.settings.showPoints,'checkbox'],
    ['showLegend','surfaceShowLegend',!before.settings.showLegend,'checkbox']
  ];
  const revision = p => p.evaluate(()=>Main.session.getActiveTab().userRevision);
  const expected={...before.settings};
  for(const [field,id,value,kind] of controls){
    const control=root.locator('#'+id);
    expect(expected[field]).not.toBe(value);
    if(field==='showLegend') await root.locator('.resizer-options-summary').click();
    const previousRevision=await revision(page);
    if(kind==='select') await control.selectOption(value);
    else if(kind==='range') await control.press('ArrowRight');
    else if(kind==='color') await control.fill(value);
    else await control.setChecked(value);
    expected[field]=value;
    await expect.poll(async()=> (await snapshot(page,first)).settings[field]).toEqual(value);
    await ready(page);
    expect(await revision(page),field+' must commit exactly once').toBe(previousRevision+1);
    const current=await snapshot(page,first);
    expect(current.settings).toEqual(expected);
    expect(current.owner).toEqual(expected);
    expect(current.data).toEqual(before.data);
    expect(current.stats).toEqual(before.stats);
    expect(current.exclusions).toEqual(before.exclusions);
    expect(current.filters).toEqual(before.filters);
  }
  await root.locator('.resizer-options-summary').click();
  const after=await snapshot(page,first);
  const editedScene=await scene(page);
  expect(editedScene.mode).toBe('scatter');
  expect(editedScene.legend).toBe(false);
  await open(false);
  await ready(page);
  const second=await active(page);
  const peer=await snapshot(page,second);
  const peerScene=await scene(page);
  for(const [phase,order] of [['undo',controls.slice().reverse()],['redo',controls]]){
    for(const [field,,value] of order){
      expect(await page.evaluate(({first,phase})=>Shared.undoManager[phase]({tabId:first}),{first,phase})).toBe(true);
      expected[field]=phase==='undo'?before.settings[field]:value;
      const current=await snapshot(page,first);
      expect(current.settings).toEqual(expected);
      expect(current.owner).toEqual(expected);
      expect(current.data).toEqual(before.data);
      expect(current.stats).toEqual(before.stats);
      expect(await snapshot(page,second)).toEqual(peer);
      expect(await scene(page)).toEqual(peerScene);
    }
  }
  await page.locator('#workspaceTabsList [data-tab-id="'+first+'"]').first().click();
  await ready(page);
  expect(await snapshot(page,first)).toEqual(after);
  expect(await scene(page)).toEqual(editedScene);
  for(const [payloadMode,stored,includeRenderCache] of [['full','full',true],['lite','lite',true],['adaptive','full',false]]){
    const archive=await buildWorkspaceArchive(page,{
      scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode,
      includeRenderCacheInSnapshot:includeRenderCache
    });
    const parsed=summarizeArchiveMetadata(await parseWorkspaceArchive(page,archive.base64));
    const owners=parsed.tabs.filter(t=>t.type==='surface');
    expect(owners.map(t=>t.payloadMode)).toEqual([stored,stored]);
    expect(owners.map(t=>t.hasRenderCache)).toEqual([includeRenderCache,includeRenderCache]);
    const fresh=await browser.newContext({baseURL,viewport});
    try{
      const p=await fresh.newPage();
      await installLocalCdnOverrides(p);
      await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'surface'});
      await waitForDocumentOpenComplete(p);
      await ready(p);
      expect(await snapshot(p,await active(p))).toEqual(after);
      expect(await scene(p)).toEqual(editedScene);
      const restoredId=await active(p);
      const restoredRevision=await revision(p);
      await p.locator('#surfacePage:not([hidden]) #surfaceAxisColor').fill('#123456');
      await ready(p);
      expect(await revision(p)).toBe(restoredRevision+1);
      const changed=await snapshot(p,restoredId);
      expect(changed.settings).toEqual({...after.settings,axisColor:'#123456'});
      expect(changed.owner).toEqual(changed.settings);
      expect(changed.data).toEqual(after.data);
      expect(changed.stats).toEqual(after.stats);
      expect(await p.evaluate(id=>Shared.undoManager.undo({tabId:id}),restoredId)).toBe(true);
      await ready(p);
      expect(await snapshot(p,restoredId)).toEqual(after);
      expect(await scene(p)).toEqual(editedScene);
      const ids=await p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='surface').map(t=>t.id));
      await p.locator('#workspaceTabsList [data-tab-id="'+ids[1]+'"]').first().click();
      await ready(p);
      expect(await snapshot(p,ids[1])).toEqual(peer);
      expect(await scene(p)).toEqual(peerScene);
    }finally{await fresh.close();}
  }
  expect(issues.critical).toEqual([]);
});


test('Surface centered palette remains finite after an extreme source edit', async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(180000);
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, {
    type: 'surface', pageId: 'surfacePage', exampleButtonId: 'surfaceLoadExample'
  }, { first: true });
  const ready = (target = page) => waitForComponentOwnerReady(target, 'surface', {
    requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  const file = page.locator('#surfaceFile');
  await file.evaluate(node => { node.dataset.importOptionsConfirmed = 'true'; });
  await file.setInputFiles({
    name: 'surface-extreme.csv', mimeType: 'text/csv',
    buffer: Buffer.from('X,Y,Z\n0,0,0\n1,0,1\n0,1,0\n1,1,1')
  });
  await page.waitForFunction(() => {
    const tab = Main.session.getActiveTab();
    const s = Components.surface.__testHooks.getSession(tab.id)?.results?.lastStats;
    return s?.zMin === 0 && s.zMax === 1;
  });
  await ready();
  const root = page.locator('#surfacePage:not([hidden])');
  await root.locator('.color-scheme-picker__button').click();
  await page.getByRole('option', { name: 'Plasma', exact: true }).click();
  await ready();
  await root.locator('.color-scheme-picker__edit').click();
  const field = key => page.locator('[data-quantitative-type="surface"]:visible [data-quantitative-field="' + key + '"]');
  await field('mode').selectOption('centered');
  await field('center').fill('5e307');
  await field('center').press('Tab');
  await ready();
  const read = (target = page) => target.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const svg = document.querySelector('#surfacePage:not([hidden]) #surfaceSvg');
    return {
      data: tab.payload.data,
      style: tab.payload.config.settings.colorRamp,
      frame: svg.getAttribute('viewBox'),
      faces: Array.from(svg.querySelectorAll('g.surface-faces polygon'), node => [node.getAttribute('points'), node.getAttribute('fill')]),
      stops: Array.from(svg.querySelectorAll('stop[data-quantitative-ramp]'), node => [node.getAttribute('offset'), node.getAttribute('stop-color')]),
      labels: Array.from(svg.querySelectorAll('g.surface-legend text[data-font-role="scaleTick"]'), node => window.Shared.chartStyle.readMathText(node)),
      richRuns: Array.from(svg.querySelectorAll('g.surface-legend text[data-font-role="scaleTick"] tspan[data-math-script="super"]'), node => node.textContent)
    };
  });
  const initial = await read();
  expect(initial.style.scale).toEqual({ mode: 'centered', center: 5e307, min: null, max: null });
  expect(initial.faces.length).toBeGreaterThan(0);
  await page.evaluate(() => Components.surface.__getState().hot.setDataAtCell(1, 2, -1e308, 'edit'));
  await page.waitForFunction(() => {
    const tab = Main.session.getActiveTab();
    return Components.surface.__testHooks.getSession(tab.id)?.results?.lastStats?.zMin === -1e308;
  });
  await ready();
  const changed = await read();
  expect(changed.style).toEqual(initial.style);
  expect(changed.faces).toHaveLength(initial.faces.length);
  expect(changed.faces.every(([points, fill]) => !/NaN|Infinity/.test(points + fill))).toBe(true);
  expect(changed.stops[0]).toEqual(['0%', 'rgb(13,8,135)']);
  expect(changed.stops.at(-1)[0]).toBe('100%');
  expect(changed.labels).toContain('5×10³⁰⁷');
  expect(changed.richRuns).toContain('307');
  expect(changed.labels.every(label => !/NaN|Infinity/.test(label))).toBe(true);
  expect(await page.evaluate(() => Shared.undoManager.undo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
  await ready();
  expect(await read()).toEqual(initial);
  expect(await page.evaluate(() => Shared.undoManager.redo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
  await ready();
  expect(await read()).toEqual(changed);
  await page.screenshot({ path: testInfo.outputPath('extreme-centered.png') });
  for (const [payloadMode, stored, includeRenderCache] of [
    ['full', 'full', true], ['lite', 'lite', true], ['adaptive', 'full', false]
  ]) {
    const archive = await buildWorkspaceArchive(page, {
      scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE',
      payloadMode, includeRenderCacheInSnapshot: includeRenderCache
    });
    const parsed = summarizeArchiveMetadata(await parseWorkspaceArchive(page, archive.base64));
    const owners = parsed.tabs.filter(tab => tab.type === 'surface');
    expect(owners).toHaveLength(1);
    expect(owners[0].payloadMode).toBe(stored);
    expect(owners[0].hasRenderCache).toBe(includeRenderCache);
    const fresh = await browser.newContext({ baseURL, viewport });
    try {
      const reopened = await fresh.newPage();
      const reopenedIssues = registerIssueCollectors(reopened);
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened, Buffer.from(archive.base64, 'base64'), {
        reload: false, componentType: 'surface'
      });
      await waitForDocumentOpenComplete(reopened);
      await ready(reopened);
      expect(await read(reopened)).toEqual(changed);
      expect(reopenedIssues.critical).toEqual([]);
    } finally {
      await fresh.close();
    }
  }
  expect(issues.critical).toEqual([]);
});
