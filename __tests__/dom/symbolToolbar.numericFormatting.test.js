describe('Shared symbol toolbar numeric formatting', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '<button id="numericFormatHost"></button>';
    require('../../js/vendor.js');
    require('../../js/shared/undo.js');
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/colorPicker.js');
    require('../../js/shared/symbolToolbar.js');
  });

  test('uses compact chip labels but preserves exact editable dimensions', () => {
    const toolbar = window.Shared.symbolToolbar.show({
      document,
      anchorId: 'numericFormatHost',
      scopeId: 'numericFormat',
      fillShape: {
        getColor(){ return '#777777'; },
        getShape(){ return 'circle'; },
        onColorInput(){},
        onColorChange(){},
        onShapeChange(){}
      },
      border: {
        getColor(){ return '#000000'; },
        onColorInput(){},
        onColorChange(){},
        getWidth(){ return 1.236789; },
        onWidthChange(){}
      },
      size: {
        step: 0.01,
        get(){ return 2.790303; },
        onChange(){}
      },
      transparency: { enabled: false }
    });

    const fillChip = toolbar.host.querySelector('.shared-fill-style-chip');
    const borderChipValue = toolbar.host.querySelector('.shared-border-style-chip-value');
    expect(fillChip.dataset.sizeText).toBe('2.79');
    expect(borderChipValue.textContent).toBe('1.24px');

    fillChip.click();
    expect(document.querySelector('.shared-color-picker__scatter-style-input[aria-label="Size"]')?.value).toBe('2.790303');

    toolbar.host.querySelector('.shared-border-style-chip').click();
    expect(document.querySelector('.shared-color-picker__scatter-style-input[aria-label="Border thickness"]')?.value).toBe('1.236789');
  });

  test('marker size policy sits inside the Symbol row and reprojects the size UI in place', () => {
    let fixed = false;
    const commits = [];
    const toolbar = window.Shared.symbolToolbar.show({
      document,
      anchorId: 'numericFormatHost',
      scopeId: 'numericPolicy',
      fillShape: {
        getColor(){ return '#777777'; },
        getShape(){ return 'circle'; },
        onColorInput(){},
        onColorChange(){},
        onShapeChange(){}
      },
      border: {
        getColor(){ return '#000000'; },
        onColorInput(){},
        onColorChange(){},
        getWidth(){ return 1; },
        onWidthChange(){}
      },
      size: {
        label: () => fixed ? 'Half-size (px)' : 'Size',
        unit: () => fixed ? 'px' : 'markerScale',
        dimension: () => ({
          authored: fixed ? 4 : null,
          effective: fixed ? 4 : 2,
          mode: 'Automatic',
          unit: fixed ? 'px' : 'markerScale',
          increment: fixed ? 0.01 : 0.5
        }),
        onChange(){}
      },
      transparency: { enabled: false },
      markerSizePolicy: {
        get: () => fixed,
        canEdit: () => true,
        onChange(checked){ commits.push(checked); fixed = checked; }
      }
    });

    const children = Array.from(toolbar.wrap.children);
    const policyInput = toolbar.wrap.querySelector('[data-marker-size-policy-field="fixed"]');
    expect(policyInput).not.toBeNull();
    const policyField = policyInput.closest('.workspace-toolbar__check-field');
    const index = children.indexOf(policyField);
    expect(index).toBeGreaterThan(0);
    expect(children[index - 1].classList.contains('additional-line-controls-panel__field--symbol-fill')).toBe(true);
    expect(children[index + 1].classList.contains('additional-line-controls-panel__field--symbol-border')).toBe(true);
    expect(policyInput.dataset.undoIgnore).toBe('1');
    expect(policyInput.dataset.sessionIgnoreDirty).toBe('1');

    const swatch = toolbar.host.querySelector('.shared-fill-style-chip');
    expect(swatch.dataset.sizeText).toBe('2');
    policyInput.checked = true;
    policyInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(commits).toEqual([true]);
    expect(policyInput.checked).toBe(true);
    expect(policyInput.isConnected).toBe(true);
    expect(swatch.dataset.sizeText).toBe('4px');
    expect(swatch.title).toContain('physical marker half-size (px)');

    swatch.click();
    const pickerSize = document.querySelector('.shared-color-picker__scatter-style-input[aria-label="Half-size (px)"]');
    expect(pickerSize?.value).toBe('4');
    expect(pickerSize?.step).toBe('any');

    // Undo or redo projects the policy outside the checkbox click path.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixed = false;
    expect(window.Shared.symbolToolbar.refreshActive('numericPolicy')).toBe(true);
    expect(policyInput.checked).toBe(false);
    expect(swatch.dataset.sizeText).toBe('2');
    expect(window.Shared.symbolToolbar.refreshActive('otherScope')).toBe(false);
  });
});
