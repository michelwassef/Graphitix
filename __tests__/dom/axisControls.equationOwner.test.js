'use strict';
test('reference equation commands preserve owner snapshots across stale events and inactive undo',()=>{
  jest.resetModules();delete window.Shared;document.body.innerHTML='';
  let active='A';
  window.Main={session:{getActiveTab:()=>({id:active})}};
  require('../../js/vendor.js');
  require('../../js/shared/undo.js');
  require('../../js/shared/workspaceToolbarAccess.js');
  require('../../js/shared/workspaceToolbar.js');
  require('../../js/shared/styleUndo.js');
  require('../../js/shared/axisControls.js');
  const {Shared}=window;
  const history=jest.spyOn(Shared.undoManager,'recordStateChange');
  const owners={A:[],B:[]};
  const host=document.createElement('div');
  host.className='font-toolbar-host';host.dataset.fontToolbarScope='test';
  document.body.appendChild(host);
  const open=id=>{
    const root=document.createElement('div');root.dataset.workspaceTabId=id;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const axis=document.createElementNS(svg.namespaceURI,'line');
    svg.appendChild(axis);root.appendChild(svg);document.body.appendChild(root);
    Shared.axisControls.registerAxisElement(axis,{
      axis:'y',scopeId:'test',tabId:id,getThickness:()=>1,getColor:()=> '#000000',
      onThicknessChange:()=>{},onColorChange:()=>{},getAdditionalTicks:()=>[],
      onAdditionalTickChange:()=>{},onAdditionalTickAdd:()=>{},onAdditionalTickRemove:()=>{},
      getEquationLines:()=>owners[id],onEquationLinesChange:entries=>{owners[id]=entries;}
    });
    axis.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    const button=host.querySelector('.axis-controls-panel__button--additional-ticks');
    if(button.getAttribute('aria-expanded')!=='true')button.click();
  };
  open('A');
  const add=()=>host.querySelector('.axis-controls-panel__button--add-equation');
  add().click();
  expect(owners.A.map(e=>e.slope)).toEqual([1]);
  const stale=host.querySelector('[aria-label="Slope"]');
  active='B';open('B');add().click();
  const slopeB=host.querySelector('[aria-label="Slope"]');
  slopeB.value='2';
  expect(slopeB.isConnected).toBe(true);
  expect(slopeB.validity.valid).toBe(true);
  slopeB.dispatchEvent(new Event('change',{bubbles:true}));
  expect(owners.B.map(e=>e.slope)).toEqual([2]);
  stale.value='9';stale.dispatchEvent(new Event('change',{bubbles:true}));
  expect(owners.A.map(e=>e.slope)).toEqual([1]);
  expect(history.mock.calls.map(([e])=>[e.label,e.tabId,e.from,e.to])).toEqual([
    ['axis:test:y:equation-lines','A',{entries:[]},expect.any(Object)],
    ['axis:test:y:equation-lines','B',{entries:[]},expect.any(Object)],
    ['axis:test:y:equation-lines','B',expect.any(Object),expect.any(Object)]
  ]);
  expect(Shared.undoManager.getSnapshot({tabId:'A'}).stackLength).toBe(1);
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A).toEqual([]);expect(owners.B.map(e=>e.slope)).toEqual([2]);
  expect(Shared.undoManager.redo({tabId:'A'})).toBe(true);
  expect(owners.A.map(e=>e.slope)).toEqual([1]);
  expect(Shared.undoManager.undo({tabId:'B'})).toBe(true);
  expect(owners.B.map(e=>e.slope)).toEqual([1]);
  expect(Shared.undoManager.undo({tabId:'B'})).toBe(true);
  expect(owners.B).toEqual([]);expect(owners.A.map(e=>e.slope)).toEqual([1]);
  Shared.axisControls.close('test-cleanup');
});
