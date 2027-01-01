const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { launchChromiumAtBrowserZoom } = require('../helpers/actualBrowserZoom');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');

async function readZoomLayout(page, pageId) {
  return page.evaluate(targetPageId => {
    const root = document.getElementById(targetPageId);
    const activePage = document.querySelector('.workspace-page:not([hidden])');
    const actions = Array.from(root?.querySelectorAll(
      'button, input, select, textarea, [role="button"], [role="tab"], [role="checkbox"], [role="switch"]'
    ) || []).filter(element => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    const clippedActions = actions.filter(element => {
      const rect = element.getBoundingClientRect();
      const hasHorizontalScrollOwner = Array.from((function* ancestors(){
        for(let node = element.parentElement; node && node !== root; node = node.parentElement) yield node;
      })()).some(parent => {
        const style = getComputedStyle(parent);
        return ['auto', 'scroll'].includes(style.overflowX) && parent.scrollWidth > parent.clientWidth;
      });
      return !hasHorizontalScrollOwner && (rect.left < -1 || rect.right > innerWidth + 1);
    }).map(element => ({
      tag: element.tagName.toLowerCase(),
      id: element.id || '',
      className: typeof element.className === 'string' ? element.className : '',
      left: Math.round(element.getBoundingClientRect().left),
      right: Math.round(element.getBoundingClientRect().right)
    }));
    return {
      activePage: activePage?.id || null,
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      visibleActions: actions.length,
      clippedActions
    };
  }, pageId);
}

test('all component workspaces and toolbar disclosures remain reachable at actual 200% Chromium browser zoom', async ({ browserName, baseURL }, testInfo) => {
  test.skip(browserName !== 'chromium', '[skip-policy issue=ROADMAP-FIREFOX-PARITY owner=test-infrastructure expires=2026-12-31 gate=firefox-zoom-enabled] Actual tab zoom uses Chromium tabs.setZoom.');
  test.setTimeout(300_000);
  const { page, setZoom, close } = await launchChromiumAtBrowserZoom({ width: 640, height: 800 });
  try {
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto(`${baseURL}/index.html`, { waitUntil: 'domcontentloaded' });
    await setZoom(2);
    await page.waitForFunction(() => document.querySelector('#welcomeScreen')?.dataset?.welcomeReady === 'true');

    const zoomMetrics = await page.evaluate(() => ({
      devicePixelRatio,
      innerWidth,
      innerHeight,
      visualViewportWidth: visualViewport.width
    }));
    expect(zoomMetrics.devicePixelRatio).toBeGreaterThanOrEqual(1.9);
    expect(zoomMetrics.innerWidth).toBeLessThanOrEqual(322);
    expect(zoomMetrics.innerHeight).toBeLessThanOrEqual(402);

    await page.locator('#welcomeViewAllExamples').click();
    const gallery = page.getByRole('dialog', { name: 'Explore Graphitix examples' });
    await expect(gallery).toBeVisible();
    const galleryBounds = await gallery.locator('.welcome-dialog__panel').evaluate(panel => {
      const rect = panel.getBoundingClientRect();
      return { left: rect.left, right: rect.right, viewportWidth: innerWidth };
    });
    expect(galleryBounds.left).toBeGreaterThanOrEqual(0);
    expect(galleryBounds.right).toBeLessThanOrEqual(galleryBounds.viewportWidth);
    await page.keyboard.press('Escape');
    await expect(gallery).toBeHidden();

    const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/zoom-200');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const disclosureCaptures = [];
    const sectionAudits = [];
    const formatContexts = {
      venn: { plotId: 'stage', point: '[data-venn-trace-id]', host: '.venn-upset-trace-controls' },
      box: { plotId: 'boxPlot', point: '[data-box-shape="body"]:not([data-summary-line="1"])', host: '.font-toolbar-host[data-font-toolbar-scope="box"]' },
      scatter: { plotId: 'scatterPlot', point: '[data-scatter-point-interaction]', host: '.font-toolbar-host[data-font-toolbar-scope="scatter"]' },
      pca: { plotId: 'pcaPlot', point: '[data-pca-point-interaction]', host: '.font-toolbar-host[data-font-toolbar-scope="pca"]' },
      heatmap: { plotId: 'heatmapSvg', point: '[data-heatmap-cell-hit-layer="1"]', host: '.font-toolbar-host[data-font-toolbar-scope="heatmap"]', focusTarget: true },
      line: { plotId: 'linePlot', point: 'path[data-line-style-role="line"][data-series]:not([data-plot-point="1"]):not([data-line-overlay])', host: '.font-toolbar-host[data-font-toolbar-scope="line"]' },
      hist: { plotId: 'histPlot', point: '[data-hist-bar="1"]', host: '.font-toolbar-host[data-font-toolbar-scope="hist"]' },
      roc: { plotId: 'rocPlot', point: 'path[data-series]', host: '.font-toolbar-host[data-font-toolbar-scope="roc"]' },
      survival: { plotId: 'survivalPlot', point: 'path[data-survival-series-color-target="stroke"][data-group]:not([data-survival-censor-mark="1"])', host: '.font-toolbar-host[data-font-toolbar-scope="survival"]' },
      pie: { plotId: 'piePlot', point: '[data-pie-trace="1"]', host: '.font-toolbar-host[data-font-toolbar-scope="pie"]' }
    };
    for (let index = 0; index < COMPONENT_CATALOG.length; index += 1) {
      const component = COMPONENT_CATALOG[index];
      await openComponentFromWelcome(page, component, {
        first: index === 0,
        loadExample: true
      });
      await waitForComponentOwnerReady(page, component.type, {
        requireMountedRoot: true,
        requirePublished: true,
        requireIdle: true,
        timeout: 30_000
      });
      const layout = await readZoomLayout(page, component.pageId);
      expect(layout.activePage, `${component.type} active workspace at 200%`).toBe(component.pageId);
      expect(layout.documentWidth, `${component.type} document overflow at 200%`).toBeLessThanOrEqual(layout.viewportWidth);
      expect(layout.bodyWidth, `${component.type} body overflow at 200%`).toBeLessThanOrEqual(layout.viewportWidth);
      expect(layout.visibleActions, `${component.type} visible controls at 200%`).toBeGreaterThan(0);
      expect(layout.clippedActions, `${component.type} horizontally clipped controls at 200%`).toEqual([]);

      const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
      const formatContext = formatContexts[component.type];
      const sectionTabs = toolbar.locator('[data-toolbar-section-target]');
      for (let sectionIndex = 0; sectionIndex < await sectionTabs.count(); sectionIndex += 1) {
        const sectionTab = sectionTabs.nth(sectionIndex);
        if (!await sectionTab.isVisible()) continue;
        const targetSectionId = await sectionTab.getAttribute('data-toolbar-section-target');
        await sectionTab.click();
        if (targetSectionId.includes('format') && formatContext) {
          const plot = page.locator(`#${component.pageId}:not([hidden]) #${formatContext.plotId}`);
          const mark = plot.locator(formatContext.point).first();
          await expect(mark, `${component.type} Format context at 200%`).toBeVisible();
          const heatmapScrollSettled = component.type === 'heatmap'
            ? page.evaluate(() => new Promise(resolve => document.addEventListener('scrollend', () => resolve(true), { once: true })))
            : null;
          await (formatContext.focusTarget ? mark : plot).focus();
          await page.keyboard.press('ArrowRight');
          await expect(mark).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(page.locator(`#${component.pageId}:not([hidden]) ${formatContext.host}`).last()).toBeVisible();
          if (heatmapScrollSettled) await heatmapScrollSettled;
        }
        await page.evaluate(selector => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector(selector)),
          `#${component.pageId}:not([hidden]) .workspace-toolbar`);
        const section = toolbar.locator('.workspace-toolbar__section--active');
        await expect(section, `${component.type} section activation at 200%`).toHaveAttribute('data-toolbar-section-id', targetSectionId);
        const triggers = section.locator('[data-ribbon-disclosure="1"]:visible');
        sectionAudits.push({ component: component.type, section: targetSectionId,
          disclosureCount: await triggers.count() });
        for (let triggerIndex = 0; triggerIndex < await triggers.count(); triggerIndex += 1) {
          const trigger = triggers.nth(triggerIndex);
          const label = await trigger.getAttribute('aria-label') || (await trigger.innerText()).trim();
          const provider = await trigger.evaluate(node => {
            const panel = node.closest('.workspace-toolbar__panel');
            return panel?.dataset.ribbonProvider || panel?.dataset.xyRegressionOverlayPanel
              || panel?.dataset.xyUncertaintyAppearance || panel?.className || 'unknown-provider';
          });
          await trigger.scrollIntoViewIfNeeded();
          await trigger.focus();
          await page.keyboard.press('Enter');
          const tray = section.locator('.ribbon-tray:not([hidden])');
          await expect(tray, `${component.type} ${label} at 200%`).toBeVisible();
          await expect(trigger).toHaveAttribute('aria-expanded', 'true');
          const geometry = await tray.evaluate(element => {
            const rect = element.getBoundingClientRect();
            const triggerRect = element.previousElementSibling.getBoundingClientRect();
            const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            const pageRoot = document.querySelector('.workspace-page:not([hidden])');
            const bodyStyle = getComputedStyle(document.body);
            const documentStyle = getComputedStyle(document.documentElement);
            return {
              viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
              x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom,
              width: rect.width, height: rect.height,
              anchorGap: rect.top - triggerRect.bottom,
              scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
              scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
              visibility: getComputedStyle(element).visibility,
              opacity: getComputedStyle(element).opacity,
              centerHit: center ? `${center.tagName.toLowerCase()}.${String(center.className || '').trim().replaceAll(' ', '.')}` : null,
              pageRootOpacity: pageRoot ? getComputedStyle(pageRoot).opacity : null,
              documentState: {
                visibility: document.visibilityState,
                scrollX, scrollY,
                scrollWidth: document.scrollingElement?.scrollWidth || 0,
                scrollHeight: document.scrollingElement?.scrollHeight || 0,
                background: bodyStyle.backgroundColor,
                color: bodyStyle.color,
                documentOpacity: documentStyle.opacity,
                textLength: document.body.innerText.length
              },
              visibleChildCount: Array.from(element.children).filter(child => child.getClientRects().length
                && getComputedStyle(child).display !== 'none').length,
              trayText: element.innerText.trim().replaceAll('\n', ' ').replaceAll('\r', ' ').slice(0, 360)
            };
          });
          expect(geometry.x, `${component.type} ${label} left edge at 200%`).toBeGreaterThanOrEqual(-1);
          expect(geometry.right, `${component.type} ${label} right edge at 200%`).toBeLessThanOrEqual(geometry.viewport.width + 1);
          expect(geometry.y, `${component.type} ${label} top edge at 200%`).toBeGreaterThanOrEqual(-1);
          expect(geometry.bottom, `${component.type} ${label} bottom edge at 200%`).toBeLessThanOrEqual(geometry.viewport.height + 1);
          expect(geometry.scrollWidth, `${component.type} ${label} horizontal clipping at 200%`).toBeLessThanOrEqual(geometry.clientWidth);
          expect(geometry.anchorGap, `${component.type} ${label} anchor gap at 200%`).toBeGreaterThanOrEqual(0);
          expect(geometry.anchorGap, `${component.type} ${label} anchor gap at 200%`).toBeLessThanOrEqual(2);
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const safe = String(label).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unnamed';
          const sectionId = await section.getAttribute('data-toolbar-section-id') || `section-${sectionIndex}`;
          const file = `${component.type}-${sectionId}-${safe}-${triggerIndex}.png`;
          const captureScroll = component.type === 'heatmap' && label === 'Palette' ? 'document-top' : 'natural';
          let naturalTrayCapture = null;
          if (captureScroll === 'document-top') {
            naturalTrayCapture = path.join(evidenceDir, 'heatmap-palette-natural-tray.png');
            await tray.screenshot({ path: naturalTrayCapture });
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.waitForFunction(() => window.scrollY === 0);
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          }
          await page.screenshot({ path: path.join(evidenceDir, file) });
          disclosureCaptures.push({ component: component.type, section: sectionId, label, provider, file, captureScroll, naturalTrayCapture, geometry });
          await page.keyboard.press('Escape');
          await expect(tray, `${component.type} ${label} closes at 200%`).toBeHidden();
          await expect(trigger).toHaveAttribute('aria-expanded', 'false');
          await expect(trigger).toBeFocused();
        }
      }
    }
    expect(issues.critical).toEqual([]);
    fs.writeFileSync(path.join(evidenceDir, 'disclosure-ledger.json'), JSON.stringify(disclosureCaptures, null, 2) + '\n');
    fs.writeFileSync(path.join(evidenceDir, 'section-ledger.json'), JSON.stringify(sectionAudits, null, 2) + '\n');
    await testInfo.attach('toolbar-disclosure-200-percent-ledger.json', {
      body: Buffer.from(JSON.stringify(disclosureCaptures, null, 2)), contentType: 'application/json'
    });
  } finally {
    await close();
  }
});
