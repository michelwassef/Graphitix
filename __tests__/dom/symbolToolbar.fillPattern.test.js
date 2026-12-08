/* Pattern control should respect the same Scope, Undo and color settings as Fill. */
describe('Trace toolbar fill pattern', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '<button id="fill-pattern-host"></button>';
    window.Main = { session: { getActiveTab: () => ({id:'fill-pattern-tab'}) } };
    require('../../js/vendor.js');
    require('../../js/shared/undo.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/styleUndo.js');
    require('../../js/shared/colorPicker.js');
    require('../../js/shared/fillPatterns.js');
    require('../../js/shared/symbolToolbar.js');
    window.Shared.undoManager.clear();
  });

  test('pattern options stay selected within each scoped series, preserve trace fill, and undo', () => {
    const state={A:{fill:'#6699aa',pattern:'solid'},B:{fill:'#dd8855',pattern:'prism-01'}};
    const {Shared}=window;
    const target=document.querySelector('#fill-pattern-host');
    const result=Shared.symbolToolbar.show({
      document,target,anchorId:'fill-pattern-host',scopeId:'fill-test',
      panelTitle:'Trace',
      scope:{label:'Scope',value:Shared.encodeScopeValue('series','A'),
        options:[{value:Shared.encodeScopeValue('series','A'),label:'A',scopeKind:'series',scopeDataset:'A'},
          {value:Shared.encodeScopeValue('series','B'),label:'B',scopeKind:'series',scopeDataset:'B'}]},
      fillShape:{label:'Fill',getColor:ctx=>state[ctx.scopeDataset]?.fill || state.A.fill,
        getShape:()=> 'square',showShapePicker:false,
        onColorInput(){},onColorChange(){}},
      fillPattern:{get:ctx=>state[ctx.scopeDataset]?.pattern || 'solid',
        onChange(value,ctx){state[ctx.scopeDataset].pattern=value;}},
      border:{getColor:()=> '#000000',getWidth:()=>0,onColorChange(){},onWidthChange(){}},
      size:{enabled:false},transparency:{enabled:false}
    });
    const selector=result.host.querySelector('.shared-fill-pattern-picker');
    const swatch=result.host.querySelector('.shared-fill-pattern-picker__swatch');
    expect(selector).not.toBeNull();
    expect(result.host.querySelector('.shared-fill-pattern-preview')).toBeNull();
    expect(selector.title).toBe('No pattern');
    expect(swatch.style.backgroundImage).toContain('6699aa');
    selector.click();
    const menu=document.querySelector('.shared-fill-pattern-menu');
    expect(menu).not.toBeNull();
    expect(menu.hidden).toBe(false);
    expect(menu.querySelectorAll('[role=option]')).toHaveLength(Shared.fillPatterns.catalog.length);
    expect(Array.from(menu.querySelectorAll('[role=option]')).every(el=>!el.textContent.trim())).toBe(true);
    expect(menu.querySelector('[data-pattern=prism-09]').title).toBe('9. Fine diagonal weave');
    menu.querySelector('[data-pattern=prism-09]').click();
    expect(menu.hidden).toBe(true);
    expect(selector.title).toBe('9. Fine diagonal weave');
    expect(state.A.pattern).toBe('prism-09');
    expect(state.B.pattern).toBe('prism-01');
    expect(Shared.undoManager.undo()).toBe(true);
    expect(state.A.pattern).toBe('solid');
    expect(Shared.undoManager.redo()).toBe(true);
    expect(state.A.pattern).toBe('prism-09');
    result.scopeSelect.selectedIndex=1;
    result.scopeSelect.dispatchEvent(new Event('change',{bubbles:true}));
    expect(selector.title).toBe('1. Fine dots');
    expect(swatch.style.backgroundImage).toContain('dd8855');
  });

  test('visual menu supports keyboard selection, Escape, and owner toolbar replacement', () => {
    const {Shared}=window;
    const state={pattern:'prism-01'};
    const config={document,target:document.querySelector('#fill-pattern-host'),anchorId:'fill-pattern-host',scopeId:'fill-test',
      fillShape:{getColor:()=> '#ffffff',getShape:()=> 'square',showShapePicker:false,onColorChange(){}},
      fillPattern:{get:()=>state.pattern,onChange(value){state.pattern=value;}},
      border:{getColor:()=> '#000000',getWidth:()=>0,onColorChange(){},onWidthChange(){}},
      size:{enabled:false},transparency:{enabled:false}};
    let view=Shared.symbolToolbar.show(config);
    const trigger=view.host.querySelector('.shared-fill-pattern-picker');
    trigger.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'ArrowDown'}));
    let menu=document.querySelector('.shared-fill-pattern-menu');
    expect(menu.hidden).toBe(false);
    const selected=menu.querySelector('[aria-selected=true]');
    expect(selected.dataset.pattern).toBe('prism-01');
    selected.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'ArrowDown'}));
    expect(document.activeElement.dataset.pattern).toBe('prism-02');
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter'}));
    expect(state.pattern).toBe('prism-02');
    trigger.click();
    menu.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Escape'}));
    expect(menu.hidden).toBe(true);
    trigger.click();
    view=Shared.symbolToolbar.show(config);
    expect(document.querySelector('.shared-fill-pattern-menu')).toBeNull();
    expect(view.host.querySelector('.shared-fill-pattern-picker').title).toBe('2. Medium dots');
  });

  test('does not show the fill pattern control unless explicitly enabled', () => {
    const target=document.querySelector('#fill-pattern-host');
    const ui=window.Shared.symbolToolbar.show({
      document,target,anchorId:'fill-pattern-host',scopeId:'fill-test',
      fillShape:{getColor:()=> '#999999',showShapePicker:false,getShape:()=> 'square',onColorChange(){}},
      border:{getColor:()=> '#000000',getWidth:()=>0,onColorChange(){},onWidthChange(){}},
      size:{enabled:false},transparency:{enabled:false}
    });
    expect(ui.host.querySelector('.shared-fill-pattern-picker')).toBeNull();
  });

  test('scrolling within the pattern popup does not dismiss it, while outside clicks do', () => {
    const {Shared}=window;
    const ui=Shared.symbolToolbar.show({
      document,anchorId:'fill-pattern-host',scopeId:'fill-test',
      fillShape:{getColor:()=> '#999999',getShape:()=> 'square',showShapePicker:false,onColorChange(){}},
      fillPattern:{get:()=> 'prism-01',onChange(){}},
      border:{getColor:()=> '#000000',getWidth:()=>0,onColorChange(){},onWidthChange(){}},
      size:{enabled:false},transparency:{enabled:false}
    });
    const picker=ui.host.querySelector('.shared-fill-pattern-picker');
    expect(picker.getAttribute('data-session-ignore-dirty')).toBe('1');
    picker.click();
    const menu=document.querySelector('.shared-fill-pattern-menu');
    expect(menu.hidden).toBe(false);
    expect(picker.getAttribute('aria-expanded')).toBe('true');

    // Captured scroll events from the menu caused the original premature close.
    menu.dispatchEvent(new Event('scroll'));
    menu.querySelector('[data-pattern="prism-19"]').dispatchEvent(new Event('scroll'));
    expect(menu.hidden).toBe(false);
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    expect(menu.hidden).toBe(false);

    document.body.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true}));
    expect(menu.hidden).toBe(true);
    expect(picker.getAttribute('aria-expanded')).toBe('false');
  });
});
