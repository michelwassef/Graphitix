const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { registerIssueCollectors } = require('../helpers/diagnostics');

test('scatter AG Grid accepts a browser paste event in the visible table', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await waitForComponentOwnerReady(page, 'scatter');
  await page.waitForSelector('#scatterHot .ag-root', { timeout: 20000 });

  const targetCell = page.locator('#scatterHot .ag-center-cols-container .ag-row .ag-cell[col-id^=\"c\"]').first();
  await expect(targetCell, 'Expected a visible scatter data cell').toBeVisible();
  const targetBox = await targetCell.boundingBox();
  expect(targetBox).toBeTruthy();
  await page.mouse.click(targetBox.x + (targetBox.width / 2), targetBox.y + (targetBox.height / 2));
  const handled = await page.evaluate(() => {
    const host = document.getElementById('scatterHot');
    if (!host) return false;
    const transfer = new DataTransfer();
    transfer.setData('text/plain', '11\t22');
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: transfer });
    host.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(handled).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const host = document.getElementById('scatterHot');
    const cellTexts = Array.from(host?.querySelectorAll('.ag-center-cols-container .ag-row .ag-cell') || [])
      .map(cell => String(cell.textContent || '').trim());
    const selection = host?.querySelector('.ag-cell-range-selected, .ag-cell-focus') || null;
    return {
      cell00: cellTexts.includes('11') ? '11' : '',
      cell01: cellTexts.includes('22') ? '22' : '',
      selected: !!selection
    };
  }), { timeout: 20_000, intervals: [50, 100, 250, 500] }).toMatchObject({
    cell00: '11',
    cell01: '22',
    selected: true
  });
});

test('AG Grid distinguishes spreadsheet decimal commas from plain CSV', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await page.waitForSelector('#scatterHot .ag-root', { timeout: 20000 });

  await page.evaluate(() => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    hot?.setDataAtCell?.(0, 1, '');
    hot?.selectCell?.(0, 0, 0, 0);
    const transfer = new DataTransfer();
    transfer.setData('text/plain', '1,2\n3,4');
    transfer.setData('text/html', '<table><tr><td>1,2</td></tr><tr><td>3,4</td></tr></table>');
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', { value: transfer });
    document.querySelector('#scatterHot')?.dispatchEvent(pasteEvent);
  });

  await expect.poll(() => page.evaluate(() => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    return [hot?.getDataAtCell?.(0, 0), hot?.getDataAtCell?.(1, 0), hot?.getDataAtCell?.(0, 1)];
  })).toEqual(['1.2', '3.4', '']);

  await page.evaluate(() => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    hot?.selectCell?.(0, 1, 0, 1);
    const transfer = new DataTransfer();
    transfer.setData('text/plain', '5,6\n7,8');
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', { value: transfer });
    document.querySelector('#scatterHot')?.dispatchEvent(pasteEvent);
  });

  await expect.poll(() => page.evaluate(() => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    return [
      hot?.getDataAtCell?.(0, 1),
      hot?.getDataAtCell?.(0, 2),
      hot?.getDataAtCell?.(1, 1),
      hot?.getDataAtCell?.(1, 2)
    ];
  })).toEqual(['5', '6', '7', '8']);
});

test('AG Grid completes a large three-column paste without rebuilding the table repeatedly', async ({ page, browserName }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  if (browserName === 'chromium') {
    await page.addInitScript(() => {
      window.__graphitixClipboardKeyboardTrace = null;
      window.addEventListener('keydown', event => {
        if ((event.ctrlKey || event.metaKey) && String(event.key || '').toLowerCase() === 'v') {
          const state = window.__graphitixClipboardKeyboardTrace;
          if (state) state.keydownAt = performance.now();
        }
      }, true);
      window.addEventListener('paste', () => {
        const state = window.__graphitixClipboardKeyboardTrace;
        if (state) state.pasteAt = performance.now();
      }, true);
    });
  }
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await waitForComponentOwnerReady(page, 'scatter');
  await page.waitForSelector('#scatterHot .ag-root', { timeout: 20_000 });
  await page.evaluate(() => window.Shared.hot.setPasteTraceEnabled(true));

  const nativeClipboard = browserName === 'chromium';
  if (nativeClipboard) {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await page.evaluate(async useNativeClipboard => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    const host = document.getElementById('scatterHot');
    if (!hot || !host) throw new Error('Scatter table unavailable');
    hot.selectCell?.(0, 0, 0, 0);
    const rows = 7753;
    const text = Array.from({ length: rows }, (_, row) => `${row}\t${row + 1}\t${row + 2}`).join('\n');
    if (useNativeClipboard) {
      const html = `<table><tbody>${Array.from({ length: rows }, (_, row) => `<tr><td>${row}</td><td>${row + 1}</td><td>${row + 2}</td></tr>`).join('')}</tbody></table>`;
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' })
        })
      ]);
      // Selecting a cell must not make this a focused-grid-only test. The
      // workspace tab clears the router's last focused table, just as opening
      // or switching tabs does before the user returns from a spreadsheet.
      const tabId = window.Main.session.workspaceState.activeTabId;
      document.querySelector(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`)?.focus();
    } else {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', text);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: transfer });
      host.dispatchEvent(event);
    }
  }, nativeClipboard);
  if (nativeClipboard) {
    expect(await page.evaluate(() => document.getElementById('scatterHot')?.contains(document.activeElement))).toBe(false);
    await page.evaluate(() => {
      const state = window.__graphitixClipboardKeyboardTrace = {
        keydownAt: null,
        pasteAt: null,
        dataAt: null,
        paintAt: null
      };
      const host = document.getElementById('scatterHot');
      const observer = new MutationObserver(() => {
        const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
        if (state.dataAt == null && hot?.getDataAtCell?.(7752, 2) === '7754'
          && host.querySelector('.ag-floating-top [col-id="c1"]')?.textContent === '1') {
          state.dataAt = performance.now();
          // A second frame allows the changed, visible cells to be painted.
          requestAnimationFrame(() => requestAnimationFrame(() => { state.paintAt = performance.now(); }));
          observer.disconnect();
        }
      });
      observer.observe(host, { subtree: true, childList: true, characterData: true });
    });
    await page.keyboard.press('Control+v');
  }
  await expect.poll(() => page.evaluate(() => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    return { rows: hot?.countRows?.(), lastCell: hot?.getDataAtCell?.(7752, 2) };
  })).toEqual({ rows: 7753, lastCell: '7754' });
  await expect(page.locator('#scatterHot .ag-floating-top [col-id="c1"]')).toHaveText('1');
  const trace = await page.evaluate(() => window.Shared.hot.getPasteTraceReport({ limit: 1 })[0]);
  const keyboardTrace = await page.evaluate(() => window.__graphitixClipboardKeyboardTrace || null);
  expect(trace.events.find(event => event.phase === 'paste-start').eventDeliveryMs).toBeGreaterThanOrEqual(0);
  expect(trace.events.some(event => event.phase === 'clipboard-read-end')).toBe(true);
  if (nativeClipboard) {
    expect(trace.events.find(event => event.phase === 'paste-start').source).toBe('clipboard');
    expect(trace.events.find(event => event.phase === 'clipboard-read-end').clipboardSource).toBe('navigator.clipboard.readText');
    expect(keyboardTrace?.keydownAt).toEqual(expect.any(Number));
    expect(keyboardTrace?.dataAt).toEqual(expect.any(Number));
    expect(keyboardTrace?.paintAt).toEqual(expect.any(Number));
    expect(keyboardTrace.paintAt - keyboardTrace.keydownAt).toBeLessThan(2_000);
    expect(keyboardTrace.pasteAt).toBeNull();
  }
});

test('AG Grid uses the native textarea catcher when async clipboard access is unavailable', async ({ page, browserName }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await waitForComponentOwnerReady(page, 'scatter');
  await page.waitForSelector('#scatterHot .ag-root', { timeout: 20_000 });
  await page.evaluate(() => window.Shared.hot.setPasteTraceEnabled(true));

  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-write']);
  }
  await page.evaluate(async useSystemClipboard => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    const host = document.getElementById('scatterHot');
    if (!hot || !host) throw new Error('Scatter table unavailable');
    hot.selectCell?.(0, 0, 0, 0);
    hot.__asyncClipboardPastePermission = 'denied';
    if (useSystemClipboard) {
      await navigator.clipboard.writeText('31\t42');
    }
    host.querySelector('.ag-body-viewport')?.focus();
    if (!useSystemClipboard) {
      const keydown = new KeyboardEvent('keydown', {
        key: 'v',
        code: 'KeyV',
        ctrlKey: true,
        bubbles: true,
        cancelable: true
      });
      document.activeElement?.dispatchEvent(keydown);
      const catcher = document.querySelector('.graphitix-clipboard-paste-catcher');
      if (!catcher) throw new Error('Native clipboard catcher was not armed');
      const transfer = new DataTransfer();
      transfer.setData('text/plain', '31\t42');
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', { value: transfer });
      catcher.dispatchEvent(paste);
    }
  }, browserName === 'chromium');
  if (browserName === 'chromium') {
    await page.keyboard.press('Control+v');
  }
  await expect.poll(() => page.evaluate(() => {
    const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
    return [hot?.getDataAtCell?.(0, 0), hot?.getDataAtCell?.(0, 1)];
  })).toEqual(['31', '42']);
  await expect.poll(() => page.evaluate(() => ({
    catcherCount: document.querySelectorAll('.graphitix-clipboard-paste-catcher').length,
    focusRestoredToGrid: document.getElementById('scatterHot')?.contains(document.activeElement) === true
      && document.activeElement?.classList?.contains('graphitix-clipboard-paste-catcher') !== true
  }))).toEqual({ catcherCount: 1, focusRestoredToGrid: true });
  const trace = await page.evaluate(() => window.Shared.hot.getPasteTraceReport({ limit: 1 })[0]);
  expect(trace.events.find(event => event.phase === 'paste-start').source).toBe('native-clipboard-catcher');
});

for (const type of ['scatter', 'box', 'heatmap']) {
  test(`${type} keyboard and menu paste use one text read with grid, tab and body focus`, async ({ page, browserName }) => {
    test.setTimeout(90_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.addInitScript(() => {
      window.__pasteRouteProbe = { reads: 0, nativePastes: 0 };
      window.addEventListener('paste', () => { window.__pasteRouteProbe.nativePastes += 1; }, true);
    });
    if (browserName === 'chromium') {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = { type, pageId: `${type}Page` };
    await openComponentFromWelcome(page, component, { first: true });
    await waitForComponentOwnerReady(page, type);
    const firstTabId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
    await page.evaluate(async ({ componentType, systemClipboard }) => {
      const text = '701\t702\n703\t704';
      const clipboard = navigator.clipboard;
      if (systemClipboard) {
        await clipboard.write([new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob(['<table><tr><td>WRONG HTML</td></tr></table>'], { type: 'text/html' })
        })]);
      }
      // Chromium forwards the real system read. Firefox uses a text-read stub
      // because browser automation cannot grant its async clipboard prompt.
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { readText: () => {
          window.__pasteRouteProbe.reads += 1;
          return systemClipboard ? clipboard.readText() : Promise.resolve(text);
        } }
      });
      window.__pasteComponentType = componentType;
    }, { componentType: type, systemClipboard: browserName === 'chromium' });

    const readBlock = () => page.evaluate(() => {
      const tabId = window.Main.session.workspaceState.activeTabId;
      const hot = window.Shared.hot.__tabTablePools[window.__pasteComponentType].byTab[tabId].instance;
      return hot.getSourceData().slice(2, 4).map(row => row.slice(2, 4));
    });
    const expectedBlock = [['701', '702'], ['703', '704']];
    let reads = 0;
    for (const focusTarget of ['grid', 'workspace-tab', 'body']) {
      await page.evaluate(focus => {
        const tabId = window.Main.session.workspaceState.activeTabId;
        const hot = window.Shared.hot.__tabTablePools[window.__pasteComponentType].byTab[tabId].instance;
        hot.setDataAtCell([[2, 2, ''], [2, 3, ''], [3, 2, ''], [3, 3, '']], 'edit');
        hot.selectCell(2, 2);
        if (focus !== 'grid') {
          const tab = document.querySelector(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`);
          tab.focus();
          if (focus === 'body') tab.blur();
        }
      }, focusTarget);
      await page.keyboard.press('Control+v');
      await expect.poll(readBlock).toEqual(expectedBlock);
      reads += 1;
      expect(await page.evaluate(() => window.__pasteRouteProbe)).toEqual({ reads, nativePastes: 0 });
    }

    // Exercise the real cell context menu, including its async action scope.
    await page.evaluate(() => {
      const tabId = window.Main.session.workspaceState.activeTabId;
      const hot = window.Shared.hot.__tabTablePools[window.__pasteComponentType].byTab[tabId].instance;
      hot.setDataAtCell([[2, 2, ''], [2, 3, ''], [3, 2, ''], [3, 3, '']], 'edit');
      hot.selectCell(2, 2);
    });
    await page.locator(`#${type}Page .ag-cell.hot-selected-anchor[col-id="c2"]`).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Paste', exact: true }).click();
    await expect.poll(readBlock).toEqual(expectedBlock);
    reads += 1;
    expect(await page.evaluate(() => window.__pasteRouteProbe)).toEqual({ reads, nativePastes: 0 });

    await openComponentFromWelcome(page, component, { first: false });
    await waitForComponentOwnerReady(page, type);
    const secondTabId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
    expect(secondTabId).not.toBe(firstTabId);
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${secondTabId}"]`).focus();
    await page.keyboard.press('Control+v');
    await expect.poll(() => page.evaluate(() => {
      const tabId = window.Main.session.workspaceState.activeTabId;
      const hot = window.Shared.hot.__tabTablePools[window.__pasteComponentType].byTab[tabId].instance;
      return hot.getDataAtCell(1, 1);
    })).toBe('704');
    expect(await page.evaluate(id => {
      const hot = window.Shared.hot.__tabTablePools[window.__pasteComponentType].byTab[id].instance;
      return hot.getSourceData().slice(2, 4).map(row => row.slice(2, 4));
    }, firstTabId)).toEqual(expectedBlock);
    reads += 1;
    expect(await page.evaluate(() => window.__pasteRouteProbe)).toEqual({ reads, nativePastes: 0 });
    expect(issues.critical).toEqual([]);
  });
}
