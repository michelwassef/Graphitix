const { selectReplicateMode, activateToolbarSection } = require('../helpers/uiDriver');
const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

const COMPONENTS = [
  {
    type: 'box',
    pageId: 'boxPage',
    formatId: 'boxTableFormat',
    standardValue: 'single',
    panels: ['boxGroupedControls']
  },
  {
    type: 'pca',
    pageId: 'pcaPage',
    formatId: 'pcaTableFormat',
    standardValue: 'standard',
    panels: ['pcaGroupedControls']
  },
  {
    type: 'line',
    pageId: 'linePage',
    formatId: 'lineTableFormat',
    standardValue: 'single',
    panels: ['lineGroupedControls']
  },
  {
    type: 'scatter',
    pageId: 'scatterPage',
    formatId: 'scatterTableFormat',
    standardValue: 'single',
    panels: ['scatterGroupedControls', 'scatterGroupedControlsExtra']
  }
];

async function expectPanelState(panel, expected){
  await expect.poll(() => panel.evaluate(node => ({
    hidden: node.hidden,
    ariaHidden: node.getAttribute('aria-hidden'),
    inlineDisplay: node.style.display
  }))).toEqual(expected);
  if(expected.hidden){
    await expect(panel).toBeHidden();
  }else{
    await expect(panel).toBeVisible();
  }
}

test('grouped table control panels use one hidden state across graph workspaces', async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.setViewportSize({ width: 1600, height: 1000 });

  for(let index = 0; index < COMPONENTS.length; index += 1){
    const component = COMPONENTS[index];
    await openComponentFromWelcome(page, component, {
      first: index === 0,
      loadExample: true
    });

    const root = page.locator(`#${component.pageId}:not([hidden])`);
    const format = root.locator(`#${component.formatId}`);
    const replicates = root.locator('.workspace-toolbar__panel--replicates');
    const panels = component.panels.map(id => page.locator(`#${component.pageId}:not([hidden]) #${id}`));
    await selectReplicateMode(page, component.type, component.standardValue);
    await expect(format).toBeHidden();
    await expect(root.locator(`#${component.type}TablePanel [data-replicates-controls]`)).toHaveCount(0);
    await expect(replicates.getByRole('button', { name: 'Single', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await replicates.evaluate(panel => {
      const transform = panel.parentElement.querySelector('.workspace-toolbar__panel--transform');
      return !!(panel.compareDocumentPosition(transform) & Node.DOCUMENT_POSITION_FOLLOWING);
    })).toBe(true);
    const expectAligned = async () => {
      const offset = await replicates.evaluate(panel => {
        const button = panel.querySelector('[data-replicate-value]');
        const transform = panel.parentElement.querySelector('.workspace-toolbar__panel--transform > .ribbon-disclosure');
        return Math.abs(button.getBoundingClientRect().top - transform.getBoundingClientRect().top);
      });
      expect(offset).toBeLessThanOrEqual(1);
    };
    await expectAligned();
    for(const panel of panels){
      await expectPanelState(panel, { hidden: true, ariaHidden: 'true', inlineDisplay: '' });
    }

    await selectReplicateMode(page, component.type, 'grouped');
    await waitForComponentOwnerReady(page, component.type, {
      requireMountedRoot: true,
      requireIdle: true
    });
    for(const panel of panels){
      await expectPanelState(panel, { hidden: false, ariaHidden: 'false', inlineDisplay: '' });
    }
    await expect(replicates.getByRole('button', { name: 'Grouped', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(replicates.locator('input[type="number"]')).toBeVisible();
    await expectAligned();
    await page.screenshot({ path: testInfo.outputPath(`${component.type}-replicates-wide.png`) });

    await page.setViewportSize({ width: 760, height: 900 });
    const single = replicates.getByRole('button', { name: 'Single', exact: true });
    await single.focus();
    await single.press('Space');
    await expect(single).toHaveAttribute('aria-pressed', 'true');
    await expect(format).toHaveValue(component.standardValue);
    await waitForComponentOwnerReady(page, component.type, {
      requireMountedRoot: true,
      requireIdle: true
    });
    for(const panel of panels){
      await expectPanelState(panel, { hidden: true, ariaHidden: 'true', inlineDisplay: '' });
    }
    await expect(single).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`${component.type}-replicates-narrow.png`) });
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
});

test('entered-summary owners hide raw-only controls and restore them on Raw', async ({ page }) => {
  test.setTimeout(150_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  const rawControls = {
    box: ['.workspace-toolbar__panel--transform', '#boxImport', '#boxPointModeCtl'],
    scatter: ['.workspace-toolbar__panel--transform', '#scatterImport', '.config-panel__item:has(> #scatterGraphType)'],
    line: ['.workspace-toolbar__panel--transform', '#lineImport', 'label:has(> #lineViewMode)']
  };
  const unsupportedRegression = {
    scatter: '#scatterStatsAssociationRow, label:has(> #scatterFitMethod), .scatter-fit-advanced-options, #scatterStatsAdvisor .stats-advisor__toggle',
    line: 'label:has(> #lineStatType), #lineForecastControls, #lineStatsAdvisor .stats-advisor__toggle'
  };
  for (const [index, type] of ['box', 'scatter', 'line'].entries()) {
    const component = COMPONENTS.find(item => item.type === type);
    await openComponentFromWelcome(page, component, { first: index === 0 });
    const ready = () => waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    const root = page.locator('#' + component.pageId + ':not([hidden])');
    const display = selector => root.locator(selector).evaluateAll(nodes => nodes.map(node => getComputedStyle(node).display));
    const headerGeometry = () => root.locator('.ag-header').first().evaluate(header => {
      const frame = header.getBoundingClientRect();
      const groups = Array.from(header.querySelectorAll('.ag-header-row-column-group'));
      const rows = [...header.querySelectorAll('.ag-header-row')].map(row => row.getBoundingClientRect()).filter(row => row.width > 0 && row.height > 0);
      return { height: frame.height, groupCount: groups.length,
        contained: rows.length > 0 && rows.every(row => row.top >= frame.top - 0.5 && row.bottom <= frame.bottom + 0.5), rows: rows.map(row => ({height: row.height, width: row.width, top: row.top - frame.top, bottom: row.bottom - frame.bottom})) };
    });
    await activateToolbarSection(page, type, 'Data');
    const ownerGeometry = () => page.evaluate(() => {
      const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
      const state=Shared.componentLayout.captureStateFor(t.type,{tabId:t.id});
      return {fraction:state.workspace?.tableFraction,width:g.rootElement.getBoundingClientRect().width};
    });
    const rawHeader = await headerGeometry();
    const rawGeometry = await ownerGeometry();
    const host = await root.locator('.ag-theme-balham').first().elementHandle();
    expect(host).toBeTruthy();
    expect(rawHeader).toMatchObject({ height: 20, groupCount: 0 });
    const raw = await display(rawControls[type].join(','));
    expect(raw.length).toBeGreaterThanOrEqual(rawControls[type].length);
    expect(raw.some(value => value !== 'none')).toBe(true);
    const id = await page.evaluate(() => Main.session.getActiveTab().id);
    await root.getByRole('button', { name: 'Summary data', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Summary table', exact: true });
    await expect(dialog).toBeVisible();
    if(type==='box') await expect(dialog.getByRole('combobox',{name:'Graph type',exact:true})).toBeVisible();
    else await expect(dialog.locator('select[aria-label="Graph type"]')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(root).toHaveAttribute('data-entered-summary', '');
    await ready();
    expect(await page.evaluate(() => Main.session.getActiveTab().id)).toBe(id);
    const summaryHeader = await headerGeometry();
    await expect.poll(ownerGeometry).toEqual(rawGeometry);
    expect(await host.evaluate(node=>node.isConnected)).toBe(true);
    if (type !== 'box') {
      expect(summaryHeader.groupCount).toBeGreaterThan(0);
      expect(summaryHeader.height).toBeGreaterThan(rawHeader.height);
      expect(summaryHeader.contained, JSON.stringify(summaryHeader)).toBe(true);
    }
    const summary = await display(rawControls[type].join(','));
    expect(summary).toEqual(raw.map(() => 'none'));
    await activateToolbarSection(page, type, 'General');
    await expect(root.locator('#' + type + 'LoadExample')).toBeHidden();
    await activateToolbarSection(page, type, 'Data');
    await expect(root.locator('#' + type + 'LoadExample')).toBeVisible();
    if (unsupportedRegression[type]) {
      await expect(root).toHaveAttribute('data-summary-xy-regression', '');
      const controls = await display(unsupportedRegression[type]);
      expect(controls.length).toBeGreaterThan(0);
      expect(controls, type).toEqual(controls.map(() => 'none'));
    }
    const metric = root.getByRole('combobox', { name: type === 'box' ? 'Displayed uncertainty' : 'Uncertainty type' });
    await expect(metric).toBeVisible();
    await expect(root.locator('[data-summary-confidence-level]')).toBeHidden();
    const initialMetric = await metric.inputValue();
    await metric.selectOption('ci');
    await expect(root.locator('[data-summary-confidence-level]')).toBeVisible();
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await expect(metric).toHaveValue(initialMetric);
    await expect(root.locator('[data-summary-confidence-level]')).toBeHidden();
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await expect(metric).toHaveValue('ci');
    await expect(root.locator('[data-summary-confidence-level]')).toBeVisible();
    await activateToolbarSection(page, type, 'Data');
    await root.getByRole('button', { name: 'Raw values', exact: true }).click();
    await expect(root).not.toHaveAttribute('data-entered-summary', '');
    await ready();
    expect(await page.evaluate(() => Main.session.getActiveTab().id)).toBe(id);
    expect(await display(rawControls[type].join(','))).toEqual(raw);
    await expect.poll(ownerGeometry).toEqual(rawGeometry);
    expect(await host.evaluate(node=>node.isConnected)).toBe(true);
    await host.dispose();
    await expect.poll(headerGeometry).toEqual(rawHeader);
    if(type === 'box') await expect(root.locator('[data-summary-display-control]')).toBeHidden();
    else await expect(root.locator('[data-xy-uncertainty-controls]')).toBeHidden();
  }
});
