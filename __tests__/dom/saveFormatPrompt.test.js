describe('Save format prompt', () => {
  let originalRects;
  let prompt;

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '<main><button id="save">Save</button></main>';
    originalRects = HTMLElement.prototype.getClientRects;
    HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
    window.Main = {};
    window.Shared = {};
    require('../../js/shared/modalLifecycle.js');
    require('../../js/main/saveFormatPrompt.js');
    prompt = window.Main.saveFormatPrompt;
  });

  afterEach(() => {
    HTMLElement.prototype.getClientRects = originalRects;
    delete window.Main;
    delete window.Shared;
  });

  test('shows linked owners, disables uncertified Prism update, and focuses Cancel', async () => {
    document.getElementById('save').focus();
    const resultPromise = prompt.request({
      sourceName: 'study.prism',
      nativeScopeLabel: 'Workspace',
      linkedTabs: [
        { title: 'Control', modified: true },
        { title: 'Treated', modified: false }
      ],
      blockedReason: 'This graph field has no verified Prism writer.'
    });

    const dialog = document.getElementById('prismSaveFormatPrompt');
    const controls = dialog.__prismSaveFormatControls;
    expect(dialog.hidden).toBe(false);
    expect(controls.message.textContent).toContain('study.prism');
    expect(controls.sourceTabs.textContent).toBe('Prism · 2 linked tabs · 1 edited');
    expect(controls.nativeSummary.textContent).toBe('Workspace .graph · keeps Graphitix settings');
    expect(controls.exportCopy.disabled).toBe(true);
    expect(controls.exportCopy.hidden).toBe(true);
    expect(controls.status.textContent).toBe('This graph field has no verified Prism writer.');
    expect(document.activeElement).toBe(controls.cancel);

    controls.cancel.click();
    await expect(resultPromise).resolves.toMatchObject({
      status: 'cancelled',
      reason: 'save-choice-cancelled'
    });
    expect(dialog.hidden).toBe(true);
  });

  test('starts native Save synchronously from the selected button gesture', async () => {
    const onNative = jest.fn(() => Promise.resolve({ status: 'saved', via: 'picker' }));
    const resultPromise = prompt.request({ onNative });
    const dialog = document.getElementById('prismSaveFormatPrompt');

    dialog.__prismSaveFormatControls.saveGraph.click();

    expect(onNative).toHaveBeenCalledTimes(1);
    await expect(resultPromise).resolves.toMatchObject({ status: 'saved', via: 'picker' });
    expect(dialog.hidden).toBe(true);
  });

  test('enables Prism update only with an available capability and handler', async () => {
    const onPrism = jest.fn(() => Promise.resolve({ status: 'saved', format: 'prism' }));
    const resultPromise = prompt.request({ prismAvailable: true, onPrism });
    const dialog = document.getElementById('prismSaveFormatPrompt');
    const updateButton = dialog.__prismSaveFormatControls.exportCopy;

    expect(updateButton.disabled).toBe(false);
    expect(updateButton.hidden).toBe(false);
    expect(dialog.__prismSaveFormatControls.details.open).toBe(false);
    expect(dialog.__prismSaveFormatControls.status.textContent).toContain('Ready to export a validated Prism copy');
    expect(dialog.__prismSaveFormatControls.message.textContent).toContain('Direct updates to the original are unavailable');
    updateButton.click();

    expect(onPrism).toHaveBeenCalledTimes(1);
    await expect(resultPromise).resolves.toMatchObject({ status: 'saved', format: 'prism' });
    expect(dialog.hidden).toBe(true);
  });

  test('keeps a blocked result open, explains the field, and prevents retrying the same snapshot', async () => {
    const modal = window.Shared.modalLifecycle;
    const open = jest.spyOn(modal, 'open');
    const close = jest.spyOn(modal, 'close');
    const onPrism = jest.fn(async () => ({
      status: 'blocked',
      reason: 'Prism save is blocked because this import includes unsupported or nonrepresentable changes.',
      changes: [{ paths: ['/payload/data/0/0'] }]
    }));
    const resultPromise = prompt.request({ prismAvailable: true, onPrism });
    const dialog = document.getElementById('prismSaveFormatPrompt');
    const controls = dialog.__prismSaveFormatControls;

    controls.exportCopy.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(dialog.hidden).toBe(false);
    expect(controls.status.textContent).toContain('/payload/data/0/0');
    expect(controls.exportCopy.disabled).toBe(true);
    expect(controls.exportCopy.hidden).toBe(true);
    expect(controls.message.textContent).toContain('Save a Graphitix file (.graph)');
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    controls.exportCopy.click();
    expect(onPrism).toHaveBeenCalledTimes(1);

    controls.cancel.click();
    await expect(resultPromise).resolves.toMatchObject({ status: 'cancelled' });
  });

  test('opens directly to expanded details when save preflight blocks Prism', async () => {
    const resultPromise = prompt.request({
      sourceName: 'study.prism',
      prismAvailable: false,
      blockedReason: 'Prism cannot represent this graph type.',
      blockedResult: {
        status: 'blocked',
        reason: 'Prism cannot represent this graph type.',
        changes: [{ paths: ['/payload/config/graphType'] }]
      }
    });
    const dialog = document.getElementById('prismSaveFormatPrompt');
    const controls = dialog.__prismSaveFormatControls;

    expect(dialog.hidden).toBe(false);
    expect(controls.details.open).toBe(true);
    expect(controls.status.textContent).toContain('Prism cannot represent this graph type.');
    expect(controls.status.textContent).toContain('/payload/config/graphType');
    expect(controls.exportCopy.disabled).toBe(true);
    expect(controls.exportCopy.hidden).toBe(true);
    expect(controls.message.textContent).toContain('A Prism copy of study.prism is unavailable');

    controls.cancel.click();
    await expect(resultPromise).resolves.toMatchObject({ status: 'cancelled' });
  });

  test('uses readable setting names when a native copy block supplies them', async () => {
    const pending = prompt.request({
      prismAvailable: false,
      blockedResult: {
        status: 'blocked',
        reason: 'Prism save is blocked because this import includes unsupported changes.',
        changes: [{ paths: ['/payload/config/colors/scale/min', '/payload/config/matrixAppearance/colorBarTickCount'],
          displayPaths: ['quantitative color range', 'color-bar tick count'],
          guidance: 'Save as .graph to keep the edit.' }]
      }
    });
    const status = document.getElementById('prismSaveFormatPrompt-status');

    expect(status.textContent).toContain('Affected settings: quantitative color range, color-bar tick count.');
    expect(status.textContent).not.toContain('/payload/config/');

    document.getElementById('prismSaveFormatPrompt').__prismSaveFormatControls.cancel.click();
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' });
  });

  test('separates native blockers from local viewport preferences', async () => {
    const pending = prompt.request({
      prismAvailable: false,
      blockedResult: {
        status: 'blocked', reason: 'Unsupported native change.',
        changes: [
          { paths: ['/payload/config/graphType'] },
          { localPaths: ['/layout/graphView/mode', '/layout/graphView/zoomLevel'] }
        ]
      }
    });
    const controls = document.getElementById('prismSaveFormatPrompt').__prismSaveFormatControls;
    expect(controls.status.textContent).toContain('Affected native fields: /payload/config/graphType.');
    expect(controls.status.textContent).toContain('Graphitix-only settings (not export blockers): /layout/graphView/mode, /layout/graphView/zoomLevel.');
    controls.cancel.click();
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' });
  });

  test('discloses local-only Prism results and keeps the Graphitix save choice available', async () => {
    const onPrism = jest.fn(async () => ({
      status: 'saved',
      savePolicy: 'no-native-change-with-local-differences',
      changes: [{ localPaths: ['/layout/workspace/tableFraction'] }]
    }));
    const onNative = jest.fn(async () => ({ status: 'saved', format: 'graph' }));
    const resultPromise = prompt.request({ prismAvailable: true, onPrism, onNative });
    const dialog = document.getElementById('prismSaveFormatPrompt');
    const controls = dialog.__prismSaveFormatControls;

    controls.exportCopy.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(dialog.hidden).toBe(false);
    expect(controls.status.textContent).toContain('original Prism file was unchanged');
    expect(controls.status.textContent).toContain('.graph file');
    expect(controls.status.textContent).toContain('/layout/workspace/tableFraction');
    expect(controls.exportCopy.disabled).toBe(true);
    controls.saveGraph.click();
    await expect(resultPromise).resolves.toMatchObject({ status: 'saved', format: 'graph' });
    expect(onNative).toHaveBeenCalledTimes(1);
  });

  test('a successful Prism update closes the prompt with workspace edits pending', async () => {
    const onPrism = jest.fn(async () => ({
      status: 'saved',
      savePolicy: 'native-save-with-local-differences',
      changes: [{ localPaths: ['/payload/config/summaryGlobalStylesByType/strip/color'] }]
    }));
    const onNative = jest.fn(async () => ({ status: 'saved', format: 'graph' }));
    const pending = prompt.request({ prismAvailable: true, onPrism, onNative });
    const dialog = document.getElementById('prismSaveFormatPrompt');
    const controls = dialog.__prismSaveFormatControls;

    controls.exportCopy.click();
    await expect(pending).resolves.toMatchObject({ status: 'saved', savePolicy: 'native-save-with-local-differences' });
    expect(dialog.hidden).toBe(true);
    expect(onPrism).toHaveBeenCalledTimes(1);
    expect(onNative).not.toHaveBeenCalled();
  });

  test('one chosen save prevents a second action and restores the invoking focus', async () => {
    const invoker = document.getElementById('save');
    invoker.focus();
    let finishSave;
    const onNative = jest.fn(() => new Promise(resolve => { finishSave = resolve; }));
    const onPrism = jest.fn();
    const pending = prompt.request({ onNative, prismAvailable: true, onPrism });
    const controls = document.getElementById('prismSaveFormatPrompt').__prismSaveFormatControls;
    const clickNative = controls.saveGraph.onclick;
    const clickPrism = controls.exportCopy.onclick;

    clickNative();
    clickPrism();
    clickNative();

    expect(onNative).toHaveBeenCalledTimes(1);
    expect(onPrism).not.toHaveBeenCalled();
    const dialog = document.getElementById('prismSaveFormatPrompt');
    expect(dialog.hidden).toBe(false);
    expect(dialog.contains(document.activeElement)).toBe(true);
    finishSave({ status: 'saved' });
    await expect(pending).resolves.toMatchObject({ status: 'saved' });
    expect(document.activeElement).toBe(invoker);
  });

  test('Escape cancels the format choice', async () => {
    const resultPromise = prompt.request({ sourceName: 'study.prism' });
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(escape);

    await expect(resultPromise).resolves.toMatchObject({
      status: 'cancelled',
      reason: 'save-choice-cancelled'
    });
    expect(escape.defaultPrevented).toBe(true);
    expect(document.getElementById('prismSaveFormatPrompt').hidden).toBe(true);
  });
});
