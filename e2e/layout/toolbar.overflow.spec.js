const { test, expect } = require('@playwright/test');
const {
  openComponentFromWelcome,
  clickExpectedExampleButton
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');

const LINE_TOOLBAR = '#linePage:not([hidden]) .workspace-toolbar';

async function openLineExample(page) {
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true });
  await clickExpectedExampleButton(page, 'lineLoadExample');
  await page.waitForFunction(() => document.querySelectorAll('#linePlot path[data-series]').length > 0);
}

async function constrainLineToolbar(page, width = 400) {
  await page.addStyleTag({
    content: `${LINE_TOOLBAR}{width:${width}px!important;max-width:${width}px!important}`
  });
  await page.evaluate(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    window.Shared?.toolbarOverflow?.refresh?.(toolbar);
  });
}

async function activeRailState(page) {
  return page.evaluate(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    const section = toolbar?.querySelector('.workspace-toolbar__section--active');
    const shell = section?.querySelector('[data-toolbar-overflow-shell="1"]');
    const viewport = section?.querySelector('[data-toolbar-overflow-viewport="1"]');
    const track = section?.querySelector('[data-toolbar-overflow-track="1"]');
    const previous = section?.querySelector('[data-toolbar-overflow-direction="previous"]');
    const next = section?.querySelector('[data-toolbar-overflow-direction="next"]');
    return {
      sectionId: section?.dataset?.toolbarSectionId || null,
      overflow: shell?.dataset?.toolbarOverflow || null,
      scrollLeft: viewport?.scrollLeft || 0,
      maxScroll: viewport ? Math.max(0, viewport.scrollWidth - viewport.clientWidth) : 0,
      previousVisible: !!previous && !previous.hidden && !previous.disabled,
      nextVisible: !!next && !next.hidden && !next.disabled,
      controlCount: track?.querySelectorAll('button,input,select').length || 0,
      duplicateControlIds: (() => {
        const ids = Array.from(toolbar?.querySelectorAll('[id]') || []).map(node => node.id).filter(Boolean);
        return ids.filter((id, index) => ids.indexOf(id) !== index);
      })()
    };
  });
}

test('toolbar controls stay left-aligned even when the ribbon fits', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true, loadExample: true });
  const root = page.locator('#boxPage:not([hidden])');
  const toolbar = root.locator('.workspace-toolbar');
  const shell = toolbar.locator('.workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
  const leftGap = () => shell.evaluate(el => {
    const viewport = el.querySelector('[data-toolbar-overflow-viewport="1"]');
    const track = el.querySelector('[data-toolbar-overflow-track="1"]');
    return track.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
  });

  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 1320, height: 900 });
  await toolbar.locator('.workspace-toolbar__tab', { hasText: /^Data$/ }).click();
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '1');
  await expect.poll(leftGap).toBeCloseTo(0, 0);

  await toolbar.locator('.workspace-toolbar__tab', { hasText: /^General$/ }).click();
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await root.locator('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])').first().dispatchEvent('click');
  await expect(root.locator('.box-shape-controls')).toBeVisible();
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 2600, height: 900 });
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await toolbar.locator('.workspace-toolbar__tab', { hasText: /^Data$/ }).click();
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 1320, height: 900 });
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '1');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 2600, height: 900 });
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
});

async function expectFlush(button) {
  await expect(button).toBeVisible();
  const edge = await button.evaluate(el => {
    const content = el.closest('.workspace-toolbar__content');
    const outer = content.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const previous = el.dataset.toolbarOverflowDirection === 'previous';
    const style = getComputedStyle(el);
    const outerStyle = getComputedStyle(content);
    return {
      edgeGap: Math.abs(previous ? rect.left - outer.left : outer.right - rect.right),
      topGap: Math.abs(rect.top - outer.top),
      bottomGap: Math.abs(outer.bottom - rect.bottom),
      outerCornersMatch: previous
        ? style.borderTopLeftRadius === outerStyle.borderTopLeftRadius && style.borderBottomLeftRadius === outerStyle.borderBottomLeftRadius
        : style.borderTopRightRadius === outerStyle.borderTopRightRadius && style.borderBottomRightRadius === outerStyle.borderBottomRightRadius,
      innerCornersSquare: previous
        ? style.borderTopRightRadius === '0px' && style.borderBottomRightRadius === '0px'
        : style.borderTopLeftRadius === '0px' && style.borderBottomLeftRadius === '0px'
    };
  });
  expect(edge.edgeGap).toBeLessThan(0.5);
  expect(edge.topGap).toBeLessThan(0.5);
  expect(edge.bottomGap).toBeLessThan(0.5);
  expect(edge.outerCornersMatch).toBe(true);
  expect(edge.innerCornersSquare).toBe(true);
}

test('the Data ribbon reserves space only for available overflow directions', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1320, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true, loadExample: true });
  const toolbar = page.locator('#boxPage:not([hidden]) .workspace-toolbar');
  await toolbar.locator('.workspace-toolbar__tab', { hasText: 'Data' }).click();
  const section = toolbar.locator('.workspace-toolbar__section--active');
  const shell = section.locator('[data-toolbar-overflow-shell="1"]');
  const viewport = shell.locator('[data-toolbar-overflow-viewport="1"]');
  const previous = shell.locator('[data-toolbar-overflow-direction="previous"]');
  const next = shell.locator('[data-toolbar-overflow-direction="next"]');
  const geometry = () => shell.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const view = el.querySelector('[data-toolbar-overflow-viewport="1"]');
    const viewRect = view.getBoundingClientRect();
    return {
      leftGap: viewRect.left - rect.left,
      rightGap: rect.right - viewRect.right,
      scrollLeft: view.scrollLeft,
      remaining: view.scrollWidth - view.clientWidth - view.scrollLeft
    };
  });

  await expect(shell).toHaveAttribute('data-toolbar-overflow', '1');
  await expectFlush(next);
  await expect.poll(async () => (await geometry()).leftGap).toBeCloseTo(0, 0);
  expect((await geometry()).rightGap).toBeGreaterThan(0);

  await next.click();
  await expectFlush(previous);
  await expectFlush(next);
  await expect.poll(async () => (await geometry()).leftGap).toBeGreaterThan(0);
  await viewport.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  await expect.poll(async () => (await geometry()).rightGap).toBeCloseTo(0, 0);
  await expect.poll(async () => (await geometry()).remaining).toBeLessThanOrEqual(1);
  await expect(next).toBeHidden();
  await expectFlush(previous);
  await previous.click();
  await expectFlush(next);
  await viewport.evaluate(el => { el.scrollLeft = 0; });
  await expect.poll(async () => (await geometry()).leftGap).toBeCloseTo(0, 0);
  await expect(previous).toBeHidden();
  expect((await geometry()).scrollLeft).toBe(0);
});

test('toolbar overflow keeps General and Data controls in one scrollable owner rail', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await openLineExample(page);
  await constrainLineToolbar(page);

  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });

  const initial = await activeRailState(page);
  expect(initial.overflow).toBe('1');
  expect(initial.previousVisible).toBe(false);
  expect(initial.nextVisible).toBe(true);
  expect(initial.duplicateControlIds).toEqual([]);

  const next = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`);
  const generalSectionId = initial.sectionId;
  await next.click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);
  await expect.poll(async () => (await activeRailState(page)).previousVisible).toBe(true);
  const scrolledGeneral = await activeRailState(page);
  expect(scrolledGeneral.sectionId).toBe(generalSectionId);
  expect(scrolledGeneral.previousVisible).toBe(true);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__tab`, { hasText: 'Data' }).click();
  await expect.poll(async () => (await activeRailState(page)).sectionId).toContain('data');
  const dataState = await activeRailState(page);
  expect(dataState.controlCount).toBeGreaterThan(1);
  expect(dataState.duplicateControlIds).toEqual([]);

  const dataSectionGeometry = await page.evaluate(() => {
    const section = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active');
    const buttons = section?.querySelector('.workspace-toolbar__buttons');
    const style = buttons ? getComputedStyle(buttons) : null;
    return {
      flexWrap: style?.flexWrap || null,
      sectionHeight: section?.getBoundingClientRect().height || 0,
      toolbarHeight: section?.closest('.workspace-toolbar__content')?.getBoundingClientRect().height || 0
    };
  });
  expect(dataSectionGeometry.flexWrap).toBe('nowrap');
  expect(dataSectionGeometry.sectionHeight).toBeLessThanOrEqual(dataSectionGeometry.toolbarHeight + 1);
  // Protect spacing and containment, not the chosen font, shade, or pixel size.
  const multiple = page.locator(LINE_TOOLBAR).getByLabel('Multiple', { exact: true });
  for (const checked of [false, true]) {
    await multiple.setChecked(checked);
    const geometry = await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__panel--transform`).evaluate(panel => {
      const options = panel.querySelector('.workspace-toolbar__transform-row--options').getBoundingClientRect();
      const selection = panel.querySelector('.workspace-toolbar__transform-row--selection').getBoundingClientRect();
      const caption = panel.querySelector('.workspace-toolbar__panel-title').getBoundingClientRect();
      const ribbon = panel.closest('.workspace-toolbar__content').getBoundingClientRect();
      return {
        gap: selection.top - options.bottom,
        panelHeight: panel.getBoundingClientRect().height,
        ribbonHeight: ribbon.height,
        selectionBottom: selection.bottom,
        captionBottom: caption.bottom,
        ribbonBottom: ribbon.bottom
      };
    });
    expect(geometry.gap).toBeGreaterThan(0);
    expect(geometry.panelHeight).toBeLessThanOrEqual(geometry.ribbonHeight + 1);
    expect(geometry.selectionBottom).toBeLessThanOrEqual(geometry.ribbonBottom + 1);
    expect(geometry.captionBottom).toBeLessThanOrEqual(geometry.ribbonBottom + 1);
  }
  expect(issues.critical).toEqual([]);
});

test('format overflow reveals hidden panels and toolbar menus escape clipping', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 400 });
  await openLineExample(page);
  await constrainLineToolbar(page, 280);

  await page.evaluate(() => {
    const path = document.querySelector('#linePlot path[data-series]');
    path?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  });
  await page.waitForFunction(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    const section = toolbar?.querySelector('.workspace-toolbar__section--active');
    const visibleHost = section?.querySelector('.font-toolbar-host.font-toolbar-host--visible');
    return !!visibleHost;
  });
  await page.evaluate(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    window.Shared?.toolbarOverflow?.refresh?.(toolbar);
  });
  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });

  const formatState = await activeRailState(page);
  const banners = await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__panel`).evaluateAll(panels => panels
    .filter(panel => panel.getBoundingClientRect().width > 0)
    .map(panel => {
      const rect = panel.getBoundingClientRect();
      const title = panel.querySelector('.workspace-toolbar__panel-title');
      const titleRect = title.getBoundingClientRect();
      const contentBottom = Math.max(...Array.from(panel.children)
        .filter(child => child !== title).map(child => child.getBoundingClientRect().bottom));
      return {
        height: rect.height,
        containerHeight: panel.closest('.workspace-toolbar__content').getBoundingClientRect().height,
        bottomGap: rect.bottom - titleRect.bottom,
        contentGap: titleRect.top - contentBottom,
      };
    }));
  expect(banners.length).toBeGreaterThan(0);
  for (const banner of banners) {
    expect(banner.height).toBeLessThanOrEqual(banner.containerHeight + 1);
    expect(banner.bottomGap).toBeGreaterThanOrEqual(-0.5);
    expect(banner.contentGap).toBeGreaterThanOrEqual(-0.5);
  }
  expect(formatState.overflow).toBe('1');
  expect(formatState.scrollLeft).toBeLessThanOrEqual(1);
  expect(formatState.nextVisible).toBe(true);
  const formatNext = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`);
  const scrollerStyle = await formatNext.evaluate(button => {
    const buttonRect = button.getBoundingClientRect();
    const shellRect = button.closest('[data-toolbar-overflow-shell="1"]').getBoundingClientRect();
    const style = getComputedStyle(button);
    return {
      buttonHeight: buttonRect.height,
      shellHeight: shellRect.height,
      marginLeft: style.marginLeft,
      marginRight: style.marginRight,
      boxShadow: style.boxShadow,
      filter: style.filter
    };
  });
  expect(scrollerStyle.buttonHeight).toBeCloseTo(scrollerStyle.shellHeight, 0);
  expect(scrollerStyle.marginLeft).toBe('0px');
  expect(scrollerStyle.marginRight).toBe('0px');
  await expectFlush(formatNext);
  expect(scrollerStyle.boxShadow).toBe('none');
  expect(scrollerStyle.filter).toBe('none');

  await formatNext.click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);
  const scrolledFormat = await activeRailState(page);
  expect(scrolledFormat.sectionId).toBe(formatState.sectionId);
  expect(scrolledFormat.controlCount).toBe(formatState.controlCount);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__tab`, { hasText: 'General' }).click();
  const openTrigger = page.locator(`${LINE_TOOLBAR} #openLine`);
  await openTrigger.click();
  const menu = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__menu--open > .workspace-toolbar__menu-list`);
  await expect(menu).toBeVisible();
  const popupGeometry = await menu.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const viewport = node.closest('[data-toolbar-overflow-viewport="1"]')?.getBoundingClientRect() || null;
    return {
      position: getComputedStyle(node).position,
      inlinePosition: node.style.position,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      margin: getComputedStyle(node).margin,
      viewportTop: viewport?.top ?? null,
      viewportBottom: viewport?.bottom ?? null,
      zIndex: getComputedStyle(node).zIndex,
      floatingLayer: getComputedStyle(document.documentElement).getPropertyValue('--ui-layer-floating-overlay').trim(),
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight
    };
  });
  expect(popupGeometry.position).toBe('fixed');
  expect(popupGeometry.inlinePosition).toBe('fixed');
  expect(popupGeometry.margin).toBe('0px');
  expect(popupGeometry.left).toBeGreaterThanOrEqual(0);
  expect(popupGeometry.right).toBeLessThanOrEqual(popupGeometry.windowWidth + 1);
  expect(popupGeometry.top).toBeGreaterThanOrEqual(0);
  expect(popupGeometry.bottom).toBeLessThanOrEqual(popupGeometry.windowHeight + 1);
  expect(popupGeometry.bottom).toBeGreaterThan(popupGeometry.viewportBottom);
  expect(popupGeometry.zIndex).toBe(popupGeometry.floatingLayer);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__tab`, { hasText: 'Data' }).click();
  const customTransformTrigger = page.locator(`${LINE_TOOLBAR} [data-transform-option="custom"]`);
  await customTransformTrigger.scrollIntoViewIfNeeded();
  await customTransformTrigger.click();
  const transformPopup = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__transform-custom-dropdown[data-open="1"]`);
  await expect(transformPopup).toBeVisible();
  await expect.poll(() => transformPopup.evaluate(node => getComputedStyle(node).margin)).toBe('0px');
  expect(issues.critical).toEqual([]);
});

async function getActiveTabId(page) {
  return page.evaluate(() => String(window.Main?.session?.workspaceState?.activeTabId || ''));
}

async function activateWorkspaceTab(page, tabId) {
  const tab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).first();
  await expect(tab).toBeVisible();
  await tab.click({ force: true });
  const activated = await page.waitForFunction(
    id => window.Main?.session?.workspaceState?.activeTabId === id,
    tabId,
    { timeout: 3_000 }
  ).then(() => true).catch(() => false);
  if (!activated) {
    await page.evaluate(id => {
      window.Main?.tabs?.activateTab?.(id, { reason: 'e2e-toolbar-overflow-owner-switch' });
    }, tabId);
    await page.waitForFunction(
      id => window.Main?.session?.workspaceState?.activeTabId === id,
      tabId,
      { timeout: 20_000 }
    );
  }
  await page.waitForFunction(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    const shell = toolbar?.querySelector('.workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return !!shell;
  });
}

test('same-component tab activation resets transient toolbar scroll without cloning state', async ({ page }) => {
  test.setTimeout(150_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await openLineExample(page);
  await constrainLineToolbar(page);

  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });
  const firstTabId = await getActiveTabId(page);
  expect(firstTabId).toBeTruthy();

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`).click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);

  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, {
    first: false,
    loadExample: true
  });
  const secondTabId = await getActiveTabId(page);
  expect(secondTabId).toBeTruthy();
  expect(secondTabId).not.toBe(firstTabId);
  await constrainLineToolbar(page);
  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });
  expect((await activeRailState(page)).scrollLeft).toBe(0);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`).click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);

  await activateWorkspaceTab(page, firstTabId);
  await constrainLineToolbar(page);
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBe(0);

  await activateWorkspaceTab(page, secondTabId);
  await constrainLineToolbar(page);
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBe(0);
  expect(issues.critical).toEqual([]);
});
