function loadToolbarModules(){
  window.Shared.workspaceToolbar = {};
  require('../../js/shared/workspaceToolbar.js');
  require('../../js/shared/workspaceToolbarAccess.js');
  require('../../js/shared/colorPicker.js');
  require('../../js/shared/symbolToolbar.js');
}

function showBoxSymbolToolbar(){
  const { Shared } = window;
  const page = document.getElementById('boxPage');
  const topbar = page?.querySelector('.workspace-page__topbar[data-toolbar="box"]');
  if(!page || !topbar){
    throw new Error('Box workspace fixture is unavailable.');
  }
  page.hidden = false;
  Shared.workspaceToolbar.renderForElement(topbar);

  const toolbarOwner = topbar.querySelector('.workspace-toolbar');
  const anchor = document.getElementById('boxFontHost');
  if(!toolbarOwner || !anchor){
    throw new Error('Box workspace toolbar did not render its Format dock.');
  }
  toolbarOwner.appendChild(anchor);

  const state = Shared.symbolToolbar.show({
    document,
    anchorId: anchor.id,
    scopeId: 'box',
    target: anchor,
    scope: {
      label: 'Scope',
      value: 'global',
      options: [{ value: 'global', label: 'Global' }]
    },
    fillShape: {
      label: 'Fill / shape',
      showShapePicker: false,
      getColor(){ return '#808080'; },
      getShape(){ return 'circle'; },
      onColorInput(){},
      onColorChange(){},
      onShapeChange(){}
    },
    border: {
      label: 'Border',
      getColor(){ return '#000000'; },
      onColorInput(){},
      onColorChange(){},
      getWidth(){ return 1.5; },
      onWidthChange(){}
    },
    size: { enabled: false },
    transparency: { enabled: false }
  });

  return { ...state, toolbarOwner };
}

describe('shared color picker toolbar ownership', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="boxPage" class="workspace-page">
        <div class="workspace-page__topbar" data-toolbar="box">
          <div data-toolbar-root></div>
        </div>
        <button id="boxFontHost" type="button">Format</button>
      </div>`;
    loadToolbarModules();
  });

  test('retargeted click after editing picker thickness cannot dismiss its owning Format toolbar', () => {
    const { Shared } = window;
    const { host, toolbarOwner } = showBoxSymbolToolbar();
    const borderChip = host.querySelector('.shared-border-style-chip');
    expect(borderChip).toBeTruthy();

    borderChip.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    const overlay = document.querySelector('.shared-color-picker[data-visible="1"]');
    expect(overlay).toBeTruthy();
    expect(overlay.querySelector('input[aria-label="Border thickness"]')).toBeTruthy();
    expect(overlay.querySelector('.shared-color-picker__color-input').getAttribute('data-undo-ignore')).toBe('1');
    expect(overlay.querySelector('.shared-color-picker__hex-input').getAttribute('data-undo-ignore')).toBe('1');
    expect(Shared.isColorPickerOpenFor(host)).toBe(true);
    expect(Shared.isColorPickerOpenFor(toolbarOwner)).toBe(true);

    // A selection drag can synthesize its final click on a common ancestor outside
    // the body-ported picker. That click still belongs to the open picker and must
    // not collapse either the contextual host or the workspace Format section.
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(overlay.dataset.visible).toBe('1');
    expect(host.classList.contains('font-toolbar-host--visible')).toBe(true);
    expect(host.style.display).not.toBe('none');
    expect(toolbarOwner.dataset.toolbarActiveSection).toMatch(/-format$/);

    // A genuine outside pointer press remains the authoritative dismissal path:
    // colorPicker closes first, then the normal outside click may close the host.
    const outside = document.createElement('button');
    document.getElementById('boxPage').appendChild(outside);
    outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    expect(overlay.dataset.visible).toBe('0');
    expect(Shared.isColorPickerOpenFor(host)).toBe(false);

    outside.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(host.style.display).toBe('none');
    expect(toolbarOwner.dataset.toolbarActiveSection).toMatch(/-general$/);
  });

  test('fallback system color picker publishes only the confirmed selection and ignores cancelled or superseded selections', () => {
    const { Shared } = window;
    const originalEyeDropper = Object.getOwnPropertyDescriptor(window, 'EyeDropper');
    const originalShowPicker = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'showPicker');
    const anchor = document.getElementById('boxFontHost');
    const onOverlayInput = jest.fn();
    const onOverlayChange = jest.fn();
    try{
      Object.defineProperty(window, 'EyeDropper', {configurable:true,value:undefined});
      Object.defineProperty(HTMLInputElement.prototype, 'showPicker', {configurable:true,value:jest.fn()});
      const open = () => Shared.openColorPicker({anchor,color:'#123456',ownerTabId:'owner-a',
        target:{onOverlayInput,onOverlayChange}});
      const fallback = () => {
        document.querySelector('.shared-color-picker__eyedropper').click();
        return document.querySelector('.shared-color-picker__hidden-fallback-input');
      };
      const emit = (input,type,color) => {
        input.value = color;
        input.dispatchEvent(new Event(type,{bubbles:true}));
      };
      open();
      let input = fallback();
      emit(input,'input','#234567');
      emit(input,'input','#345678');
      expect(onOverlayInput).not.toHaveBeenCalled();
      expect(onOverlayChange).not.toHaveBeenCalled();
      emit(input,'change','#345678');
      expect(onOverlayInput).toHaveBeenCalledTimes(1);
      expect(onOverlayChange).toHaveBeenCalledTimes(1);
      expect(onOverlayChange).toHaveBeenCalledWith('#345678',{source:'eyedropper'});
      expect(input.isConnected).toBe(false);
      input = fallback();
      emit(input,'input','#456789');
      input.dispatchEvent(new Event('cancel'));
      expect(onOverlayChange).toHaveBeenCalledTimes(1);
      expect(input.isConnected).toBe(false);
      input = fallback();
      open();
      emit(input,'change','#567890');
      expect(onOverlayChange).toHaveBeenCalledTimes(1);
      Shared.closeColorPickerForTab('owner-a');
    }finally{
      if(originalEyeDropper) Object.defineProperty(window,'EyeDropper',originalEyeDropper);
      else delete window.EyeDropper;
      if(originalShowPicker) Object.defineProperty(HTMLInputElement.prototype,'showPicker',originalShowPicker);
      else delete HTMLInputElement.prototype.showPicker;
    }
  });

  test('prepared appearance controls project only admitted color and shape selections',()=>{
    const anchor=document.getElementById('boxFontHost');
    const mark=jest.fn();
    const previous=window.Main;
    window.Main={session:{markWorkspaceTargetUserModified:mark}};
    const commitColor=jest.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const commitShape=jest.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const onInput=jest.fn(),onChange=jest.fn();
    try{
      window.Shared.openColorPicker({anchor,color:'#123456',ownerTabId:'owner-a',commitColor,onInput,onChange,
        shapePicker:{value:'circle',options:['circle','square'],commit:commitShape}});
      const overlay=document.querySelector('.shared-color-picker[data-visible="1"]');
      const hex=overlay.querySelector('.shared-color-picker__hex-input');
      const choose=color=>{
        hex.value=color;hex.dispatchEvent(new Event('input',{bubbles:true}));
        expect(onInput).not.toHaveBeenCalled();expect(mark).not.toHaveBeenCalled();
        hex.dispatchEvent(new Event('change',{bubbles:true}));
      };
      choose('#ABCDEF');
      expect(commitColor).toHaveBeenLastCalledWith('#ABCDEF');
      expect(hex.value).toBe('#123456');
      choose('#ABCDEF');
      expect(hex.value).toBe('#ABCDEF');
      const circle=overlay.querySelector('input[value="circle"]');
      const square=overlay.querySelector('input[value="square"]');
      expect(circle.dataset.undoIgnore).toBe('1');
      expect(square.dataset.undoIgnore).toBe('1');
      expect(overlay.dataset.sessionIgnoreDirty).toBe('1');
      square.click();
      expect(commitShape).toHaveBeenLastCalledWith('square');
      expect(circle.checked).toBe(true);
      expect(square.checked).toBe(false);
      square.click();
      expect(square.checked).toBe(true);
      expect(commitShape).toHaveBeenCalledTimes(2);
      expect(mark).not.toHaveBeenCalled();
      expect(onInput).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    }finally{
      window.Shared.closeColorPickerForTab('owner-a');
      window.Main=previous;
    }
  });

  test('selecting the displayed inherited shape still requests an authored owner edit', () => {
    const anchor = document.getElementById('boxFontHost');
    const commit = jest.fn().mockReturnValue(true);
    window.Shared.openColorPicker({
      anchor, color: '#123456', ownerTabId: 'owner-a',
      shapePicker: { value: 'circle', options: ['circle', 'square'], commit }
    });
    try {
      const circle = document.querySelector('.shared-color-picker__shape-input[value="circle"]');
      expect(circle.checked).toBe(true);
      expect(commit).not.toHaveBeenCalled();
      circle.click();
      expect(commit).toHaveBeenCalledTimes(1);
      expect(commit).toHaveBeenCalledWith('circle');
      expect(circle.checked).toBe(true);
    } finally {
      window.Shared.closeColorPickerForTab('owner-a');
    }
  });

  test('native color-picker fallback clicks its input when showPicker is unavailable', () => {
    const { host } = showBoxSymbolToolbar();
    const originalEyeDropper = Object.getOwnPropertyDescriptor(window, 'EyeDropper');
    const originalShowPicker = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'showPicker');
    let clickedFallbackInput = null;
    const recordFallbackClick = event => {
      if(event.target?.classList?.contains('shared-color-picker__hidden-fallback-input')){
        clickedFallbackInput = event.target;
      }
    };

    try{
      Object.defineProperty(window, 'EyeDropper', { configurable: true, value: undefined });
      Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: undefined });
      document.addEventListener('click', recordFallbackClick, true);
      host.querySelector('.shared-border-style-chip').click();

      const overlay = document.querySelector('.shared-color-picker[data-visible="1"]');
      const fallbackButton = overlay.querySelector('.shared-color-picker__eyedropper');
      expect(fallbackButton.getAttribute('aria-label')).toBe('Open the system color picker');
      fallbackButton.click();

      expect(clickedFallbackInput).toBeTruthy();
      expect(clickedFallbackInput.isConnected).toBe(true);
      expect(clickedFallbackInput.getAttribute('data-undo-ignore')).toBe('1');
    }finally{
      document.removeEventListener('click', recordFallbackClick, true);
      if(originalEyeDropper){
        Object.defineProperty(window, 'EyeDropper', originalEyeDropper);
      }else{
        delete window.EyeDropper;
      }
      if(originalShowPicker){
        Object.defineProperty(HTMLInputElement.prototype, 'showPicker', originalShowPicker);
      }else{
        delete HTMLInputElement.prototype.showPicker;
      }
    }
  });
});
