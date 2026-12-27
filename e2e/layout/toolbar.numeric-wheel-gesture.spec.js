const { test, expect } = require('@playwright/test');
const { COMPONENT_MATRIX, openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

// Each test owns a separate browser context. Keep the gesture itself ordered,
// but allow independent axis cases to use Chromium workers in parallel.
test.describe.configure({ mode: 'parallel' });

const HISTOGRAM = COMPONENT_MATRIX.find(entry => entry.type === 'hist');
if(!HISTOGRAM){
  throw new Error('Missing Histogram workspace harness entry');
}

async function openHistogramAxisToolbar(page, axisKey = 'y', { actualSize = false } = {}) {
  await openComponentFromWelcome(page, HISTOGRAM, { first: true, loadExample: true });
  await clickExpectedExampleButton(page, HISTOGRAM.exampleButtonId);
  if(actualSize){
    await page.locator(`#${HISTOGRAM.pageId}:not([hidden])`)
      .getByRole('button', { name: 'View graph at actual size', exact: true }).click();
  }
  const axis = page.locator(`#${HISTOGRAM.pageId}:not([hidden]) #histSvg [data-axis-control="1"][data-axis-key="${axisKey}"]`).first();
  await expect(axis).toHaveCount(1, { timeout: 30_000 });
  await axis.dispatchEvent('click');
  const panel = page.locator('.axis-controls-panel[data-open="1"]');
  await expect(panel).toHaveCount(1);
  return { axis, panel };
}

async function clearActiveUndoHistory(page) {
  await page.evaluate(() => {
    window.Shared?.undoManager?.clear?.({ all: false, reason: 'numeric-wheel-e2e-reset' });
  });
}

async function waitForNumericWheelCommit(page, inputSelector, { requireResizeCommit = false } = {}) {
  await page.waitForFunction(({ selector, requireResizeCommit: requireCommit }) => {
    const input = document.querySelector(selector);
    const phase = window.Shared?.workspaceToolbar?.getNumericWheelPhase?.(input) || null;
    const requests = window.__numericWheelResizeRequests || [];
    return !!input
      && phase === null
      && !!window.Shared?.undoManager?.canUndo?.()
      && (!requireCommit || requests.some(request => request.reason === 'axis-length-wheel-commit'));
  }, { selector: inputSelector, requireResizeCommit }, { timeout: 20_000 });
  await waitForComponentOwnerReady(page, 'hist', {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 30_000
  });
}

async function waitForHistogramDimension(page, dimensionKey, expected, tolerance = 4) {
  await waitForComponentOwnerReady(page, 'hist', {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 30_000
  });
  await page.waitForFunction(({ pageId, dimensionKey: key, expectedValue, toleranceValue }) => {
    const root = document.querySelector(`#${pageId}:not([hidden])`);
    const value = root?.querySelector('.svgbox')?.getBoundingClientRect?.()?.[key];
    return Number.isFinite(value) && Math.abs(value - expectedValue) <= toleranceValue;
  }, {
    pageId: HISTOGRAM.pageId,
    dimensionKey,
    expectedValue: expected,
    toleranceValue: tolerance
  }, { timeout: 20_000 });
}

function expectMonotonic(values, direction, tolerance = 0.01) {
  for(let index = 1; index < values.length; index += 1){
    const previous = Number(values[index - 1]);
    const current = Number(values[index]);
    if(direction === 'increase'){
      expect(current + tolerance, `expected ${current} not to move backwards from ${previous}`).toBeGreaterThanOrEqual(previous);
    }else{
      expect(current - tolerance, `expected ${current} not to move forwards from ${previous}`).toBeLessThanOrEqual(previous);
    }
  }
}

test('switching Histogram owners settles an outgoing axis wheel frame before the lifecycle checkpoint', async ({ page }) => {
  test.setTimeout(90_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openHistogramAxisToolbar(page, 'x', { actualSize: true });
  const firstId = await page.evaluate(() => Main.session.workspaceState.activeTabId);
  await openComponentFromWelcome(page, HISTOGRAM, { loadExample: true });
  const secondId = await page.evaluate(() => Main.session.workspaceState.activeTabId);
  expect(secondId).not.toBe(firstId);
  await waitForComponentOwnerReady(page, 'hist', { expectedTabId: secondId, requireMountedRoot: true, requireIdle: true });
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstId}"]`).click();
  await waitForComponentOwnerReady(page, 'hist', { expectedTabId: firstId, requireMountedRoot: true, requireIdle: true });
  await page.locator(`#${HISTOGRAM.pageId}:not([hidden]) #histSvg [data-axis-control="1"][data-axis-key="x"]`).first().dispatchEvent('click');
  const input = page.locator('.axis-controls-panel[data-open="1"] .axis-controls-panel__field--length input[type="number"]');
  await expect(input).toBeEnabled();
  await clearActiveUndoHistory(page);
  const readOwner = id => page.evaluate(tabId => {
    const tab = Main.session.workspaceState.tabs.find(entry => entry.id === tabId);
    const data = tab.layoutState.svgBox.dataset;
    return { frame: [data.graphWidthPx, data.graphHeightPx], revision: tab.userRevision,
      payloadSignature: tab.payloadSignature, history: Shared.undoManager.getTabHistoryInfo(tabId) };
  }, id);
  const before = await readOwner(firstId);
  const siblingBefore = await readOwner(secondId);
  // Keyboard activation dispatches a tab click without a preceding pointerdown.
  // Enter that actual UI path while the wheel preview is demonstrably live.
  const preview = await input.evaluate((element, nextId) => new Promise(resolve => {
    for(let i=0; i<7; i++) element.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
    requestAnimationFrame(() => {
      const box = document.querySelector('#histPage:not([hidden]) .svgbox');
      const state = { phase: Shared.workspaceToolbar.getNumericWheelPhase(element),
        frame: [box.dataset.graphWidthPx, box.dataset.graphHeightPx] };
      document.querySelector(`#workspaceTabsList .workspace-tab[data-tab-id="${nextId}"]`).click();
      resolve(state);
    });
  }), secondId);
  expect(preview.phase).toBe('active');
  expect(preview.frame).not.toEqual(before.frame);
  await waitForComponentOwnerReady(page, 'hist', { expectedTabId: secondId, requireMountedRoot: true, requireIdle: true });
  const after = await readOwner(firstId);
  expect(after.frame).toEqual(preview.frame);
  expect(after.revision).toBe(before.revision + 1);
  expect(after.history.stackLength).toBe(before.history.stackLength + 1);
  expect(await readOwner(secondId)).toEqual(siblingBefore);
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), firstId)).toBe(true);
  expect((await readOwner(firstId)).frame).toEqual(before.frame);
  expect(await readOwner(secondId)).toEqual(siblingBefore);
  expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), firstId)).toBe(true);
  expect((await readOwner(firstId)).frame).toEqual(after.frame);
  expect(await readOwner(secondId)).toEqual(siblingBefore);
  expect(issues.critical).toEqual([]);
});

test('axis thickness wheel burst is monotonic, uses the declared step, and records one undoable gesture', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const { axis, panel } = await openHistogramAxisToolbar(page, 'y');
  await clearActiveUndoHistory(page);

  const thicknessInput = panel.locator('.axis-controls-panel__field--style input[type="number"]');
  const thicknessChip = panel.locator('.axis-controls-panel__field--style .shared-border-style-chip');
  await expect(thicknessInput).toHaveCount(1);
  await expect(thicknessChip).toHaveCount(1);

  const initial = await thicknessInput.evaluate(input => ({
    value: Number(input.value),
    step: Number(input.step)
  }));
  expect(initial.step).toBe(0.25);

  // Keep the six events inside one physical-style burst. Waiting for a frame
  // between events can exceed the 120 ms idle deadline and create multiple
  // undo entries, which is not the gesture contract being tested.
  const samples = await thicknessChip.evaluate((chip, { pageId }) => new Promise(resolve => {
    const panel = chip.closest('.axis-controls-panel');
    const input = panel?.querySelector('.axis-controls-panel__field--style input[type="number"]');
    const root = document.querySelector(`#${pageId}:not([hidden])`);
    const axis = root?.querySelector('#histSvg [data-axis-control="1"][data-axis-key="y"]');
    const inputs = [];
    for(let index = 0; index < 6; index += 1){
      chip.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: -100
      }));
      inputs.push(Number(input?.value));
    }
    requestAnimationFrame(() => {
      const stroke = Number(axis?.getAttribute?.('stroke-width'));
      resolve(inputs.map(value => ({ input: value, stroke })));
    });
  }), { pageId: HISTOGRAM.pageId });
  await waitForNumericWheelCommit(
    page,
    '.axis-controls-panel[data-open="1"] .axis-controls-panel__field--style input[type="number"]'
  );

  expectMonotonic(samples.map(sample => sample.input), 'increase');
  expect(samples.map(sample => sample.input)).toEqual([
    initial.value + 0.25,
    initial.value + 0.50,
    initial.value + 0.75,
    initial.value + 1.00,
    initial.value + 1.25,
    initial.value + 1.50
  ]);
  const finiteStrokes = samples.map(sample => sample.stroke).filter(Number.isFinite);
  expect(finiteStrokes.length).toBeGreaterThan(0);
  expectMonotonic(finiteStrokes, 'increase', 0.001);

  const undoState = await page.evaluate(() => ({
    canUndo: !!window.Shared?.undoManager?.canUndo?.()
  }));
  expect(undoState.canUndo).toBe(true);
  expect(await page.evaluate(() => window.Shared?.undoManager?.undo?.())).toBe(true);
  await expect(thicknessInput).toHaveValue(String(initial.value));

  await testInfo.attach('axis-thickness-wheel-samples.json', {
    body: Buffer.from(JSON.stringify({ initial, samples, issues: issues.all }, null, 2), 'utf8'),
    contentType: 'application/json'
  });
  expect(issues.critical).toEqual([]);
  await expect(axis).toHaveCount(1);
});

for(const axisKey of ['x', 'y']){
  test(`axis ${axisKey.toUpperCase()} manual length edit preserves the non-axis frame offset`, async ({ page }) => {
    test.setTimeout(90_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const { panel } = await openHistogramAxisToolbar(page, axisKey, { actualSize: true });

    const lengthInput = panel.locator('.axis-controls-panel__field--length input[type="number"]');
    await expect(lengthInput).toHaveCount(1);
    await expect(lengthInput).toBeEnabled();
    const dimensionKey = axisKey === 'y' ? 'height' : 'width';
    const before = await page.evaluate(({ pageId, dimensionKey }) => {
      const root = document.querySelector(`#${pageId}:not([hidden])`);
      const box = root?.querySelector('.svgbox');
      const input = document.querySelector('.axis-controls-panel[data-open="1"] .axis-controls-panel__field--length input[type="number"]');
      const rect = box?.getBoundingClientRect?.();
      return {
        axisLength: Number(input?.value),
        boxDimension: Number(rect?.[dimensionKey])
      };
    }, { pageId: HISTOGRAM.pageId, dimensionKey });
    expect(Number.isFinite(before.axisLength)).toBe(true);
    expect(Number.isFinite(before.boxDimension)).toBe(true);
    const beforeOffset = before.boxDimension - before.axisLength;
    expect(beforeOffset).toBeGreaterThan(0);

    const requestedLength = before.axisLength + 20;
    await lengthInput.fill(String(requestedLength));
    await lengthInput.dispatchEvent('change');
    await waitForComponentOwnerReady(page, 'hist', {
      requireMountedRoot: true,
      requireIdle: true,
      timeout: 30_000
    });
    await expect(lengthInput).toHaveValue(String(requestedLength), { timeout: 20_000 });

    const after = await page.evaluate(({ pageId, dimensionKey }) => {
      const root = document.querySelector(`#${pageId}:not([hidden])`);
      const box = root?.querySelector('.svgbox');
      const input = document.querySelector('.axis-controls-panel[data-open="1"] .axis-controls-panel__field--length input[type="number"]');
      const rect = box?.getBoundingClientRect?.();
      return {
        axisLength: Number(input?.value),
        boxDimension: Number(rect?.[dimensionKey])
      };
    }, { pageId: HISTOGRAM.pageId, dimensionKey });
    const afterOffset = after.boxDimension - after.axisLength;
    expect(Math.abs(after.axisLength - requestedLength)).toBeLessThanOrEqual(1);
    expect(Math.abs(afterOffset - beforeOffset)).toBeLessThanOrEqual(4);
    expect(Math.abs((after.boxDimension - before.boxDimension) - 20)).toBeLessThanOrEqual(4);
    expect(issues.critical).toEqual([]);
  });
}

for(const axisKey of ['x', 'y']){
  test(`axis ${axisKey.toUpperCase()} length wheel burst uses live-resize phase, defers refinement, and avoids reverse jumps`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const { panel } = await openHistogramAxisToolbar(page, axisKey, { actualSize: true });
    await clearActiveUndoHistory(page);

    const lengthInput = panel.locator('.axis-controls-panel__field--length input[type="number"]');
    await expect(lengthInput).toHaveCount(1);
    await expect(lengthInput).toBeEnabled();
    const dimensionKey = axisKey === 'y' ? 'height' : 'width';

    const before = await page.evaluate(({ pageId, dimensionKey }) => {
      const root = document.querySelector(`#${pageId}:not([hidden])`);
      const box = root?.querySelector('.svgbox');
      const input = document.querySelector('.axis-controls-panel[data-open="1"] .axis-controls-panel__field--length input[type="number"]');
      const rect = box?.getBoundingClientRect?.();
      const original = window.Shared?.applyResizableBoxSize;
      window.__numericWheelOriginalApplyResizableBoxSize = original;
      window.__numericWheelResizeRequests = [];
      if(typeof original === 'function'){
        window.Shared.applyResizableBoxSize = function wrappedApplyResizableBoxSize(target, request = {}){
          const reason = String(request.reason || '');
          if(reason.startsWith('axis-length-wheel')){
            window.__numericWheelResizeRequests.push({
              reason,
              resizePhase: request.resizePhase || null,
              width: Number(request.width),
              height: Number(request.height),
              at: performance.now()
            });
          }
          return original.call(this, target, request);
        };
      }
      return {
        input: Number(input?.value),
        step: Number(input?.step),
        boxDimension: rect?.[dimensionKey] || 0,
        revision: Main.session.getActiveTab().userRevision,
        savedFrame: ['graphWidthPx', 'graphHeightPx'].map(key => Main.session.getActiveTab().layoutState.svgBox.dataset[key]),
        history: Shared.undoManager.getTabHistoryInfo(Main.session.getActiveTab().id)
      };
    }, { pageId: HISTOGRAM.pageId, dimensionKey });
    expect(before.step).toBeGreaterThan(0);

    // Dispatch the raw wheel events as one actual burst. Waiting for a full
    // animation frame between synthetic wheel events turns an expensive live
    // axis resize into a series of separate >120 ms idle gestures, which is not
    // the transaction this test is intended to exercise. The final rAF is
    // registered after the burst so it observes the coalesced live publication
    // before the idle commit deadline can run.
    const burst = await lengthInput.evaluate((input, { count, deltaY, pageId, dimensionKey }) => (
      new Promise(resolve => {
        const rawInputValues = [];
        for(let index = 0; index < count; index += 1){
          input.dispatchEvent(new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY
          }));
          rawInputValues.push(Number(input.value));
        }
        requestAnimationFrame(() => {
          const root = document.querySelector(`#${pageId}:not([hidden])`);
          const box = root?.querySelector('.svgbox');
          const rect = box?.getBoundingClientRect?.();
          resolve({
            rawInputValues,
            input: Number(input.value),
            boxDimension: rect?.[dimensionKey] || 0,
            phase: window.Shared?.workspaceToolbar?.getNumericWheelPhase?.(input) || null,
            requests: (window.__numericWheelResizeRequests || []).slice(),
            revision: Main.session.getActiveTab().userRevision,
            savedFrame: ['graphWidthPx', 'graphHeightPx'].map(key => Main.session.getActiveTab().layoutState.svgBox.dataset[key]),
            history: Shared.undoManager.getTabHistoryInfo(Main.session.getActiveTab().id)
          });
        });
      })
    ), {
      count: 7,
      deltaY: -100,
      pageId: HISTOGRAM.pageId,
      dimensionKey
    });

    await testInfo.attach(`axis-${axisKey}-length-wheel-live.json`, {body:JSON.stringify({before,burst},null,2),contentType:'application/json'});
    const requestsDuringBurst = burst.requests || [];
    expect(requestsDuringBurst.length).toBeGreaterThan(0);
    expect(
      requestsDuringBurst.every(request => request.reason === 'axis-length-wheel-live'),
      `unexpected axis-length request during wheel burst: ${JSON.stringify(requestsDuringBurst)}`
    ).toBe(true);
    expect(
      requestsDuringBurst.every(request => request.resizePhase === 'move'),
      `unexpected resize phase during wheel burst: ${JSON.stringify(requestsDuringBurst)}`
    ).toBe(true);
    expect(requestsDuringBurst.some(request => request.reason.includes('refine'))).toBe(false);
    expect(burst.phase).toBe('active');
    expectMonotonic(burst.rawInputValues, 'increase');
    expect(burst.input).toBeGreaterThan(before.input);
    expect(burst.boxDimension).toBeGreaterThan(before.boxDimension);
    expect(burst.revision).toBe(before.revision);
    expect(burst.savedFrame).toEqual(before.savedFrame);
    expect(burst.history).toEqual(before.history);

    await waitForNumericWheelCommit(
      page,
      '.axis-controls-panel[data-open="1"] .axis-controls-panel__field--length input[type="number"]',
      { requireResizeCommit: true }
    );
    const after = await page.evaluate(({ pageId, dimensionKey }) => {
      const root = document.querySelector(`#${pageId}:not([hidden])`);
      const box = root?.querySelector('.svgbox');
      const rect = box?.getBoundingClientRect?.();
      const requests = (window.__numericWheelResizeRequests || []).slice();
      const original = window.__numericWheelOriginalApplyResizableBoxSize;
      if(typeof original === 'function'){
        window.Shared.applyResizableBoxSize = original;
      }
      delete window.__numericWheelOriginalApplyResizableBoxSize;
      return {
        boxDimension: rect?.[dimensionKey] || 0,
        requests,
        canUndo: !!window.Shared?.undoManager?.canUndo?.(),
        revision: Main.session.getActiveTab().userRevision,
        savedFrame: ['graphWidthPx', 'graphHeightPx'].map(key => Main.session.getActiveTab().layoutState.svgBox.dataset[key]),
        liveFrame: ['graphWidthPx', 'graphHeightPx'].map(key => box.dataset[key]),
        history: Shared.undoManager.getTabHistoryInfo(Main.session.getActiveTab().id)
      };
    }, { pageId: HISTOGRAM.pageId, dimensionKey });

    const commits = after.requests.filter(request => request.reason === 'axis-length-wheel-commit');
    const liveRefinements = after.requests.filter(request => request.reason.startsWith('axis-length-wheel-live-refine'));
    const finalRefinements = after.requests.filter(request => request.reason.startsWith('axis-length-wheel-commit-refine'));
    expect(commits).toHaveLength(1);
    expect(commits[0].resizePhase).not.toBe('move');
    expect(liveRefinements).toHaveLength(0);
    expect(finalRefinements.length).toBeLessThanOrEqual(6);
    expect(after.canUndo).toBe(true);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.savedFrame).not.toEqual(before.savedFrame);
    expect(after.savedFrame).toEqual(after.liveFrame);
    expect(after.history.stackLength).toBe(before.history.stackLength + 1);
    expect(after.history.pointer).toBe(before.history.pointer + 1);

    const lastLiveDimension = burst.boxDimension;
    expect(
      Math.abs(after.boxDimension - lastLiveDimension),
      `final refinement should settle near the last live ${dimensionKey} (${lastLiveDimension} -> ${after.boxDimension})`
    ).toBeLessThanOrEqual(30);

    expect(await page.evaluate(() => window.Shared?.undoManager?.undo?.())).toBe(true);
    await waitForHistogramDimension(page, dimensionKey, before.boxDimension);
    const undoneDimension = await page.evaluate(({ pageId, dimensionKey }) => {
      const root = document.querySelector(`#${pageId}:not([hidden])`);
      const rect = root?.querySelector('.svgbox')?.getBoundingClientRect?.();
      return rect?.[dimensionKey] || 0;
    }, { pageId: HISTOGRAM.pageId, dimensionKey });
    expect(Math.abs(undoneDimension - before.boxDimension)).toBeLessThanOrEqual(4);
    const readSavedFrame = () => page.evaluate(() => ['graphWidthPx', 'graphHeightPx'].map(key => Main.session.getActiveTab().layoutState.svgBox.dataset[key]));
    expect(await readSavedFrame()).toEqual(before.savedFrame);
    expect(await page.evaluate(() => Shared.undoManager.getTabHistoryInfo(Main.session.getActiveTab().id).pointer)).toBe(before.history.pointer);
    expect(await page.evaluate(() => Shared.undoManager.redo())).toBe(true);
    await waitForHistogramDimension(page, dimensionKey, after.boxDimension);
    expect(await readSavedFrame()).toEqual(after.savedFrame);
    expect(await page.evaluate(() => Shared.undoManager.getTabHistoryInfo(Main.session.getActiveTab().id))).toEqual(after.history);

    await testInfo.attach(`axis-${axisKey}-length-wheel-samples.json`, {
      body: Buffer.from(JSON.stringify({ before, burst, after, issues: issues.all }, null, 2), 'utf8'),
      contentType: 'application/json'
    });
    expect(issues.critical).toEqual([]);
  });
}
