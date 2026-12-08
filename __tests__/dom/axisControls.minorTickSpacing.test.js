'use strict';
test('minor tick spacing is an owner projection with one reversible history entry',()=>{
  jest.resetModules();delete window.Shared;document.body.innerHTML='';
  let active='A';
  window.Main={session:{getActiveTab:()=>({id:active})}};
  require('../../js/vendor.js');
  require('../../js/shared/chartStyle.js');
  require('../../js/shared/undo.js');
  require('../../js/shared/workspaceToolbarAccess.js');
  require('../../js/shared/workspaceToolbar.js');
  require('../../js/shared/styleUndo.js');
  require('../../js/shared/axisControls.js');
  const {Shared}=window;
  const owners={A:{spacing:null,enabled:true},B:{spacing:'auto',enabled:true},C:{spacing:null,enabled:false}};
  const history=jest.spyOn(Shared.undoManager,'recordStateChange');
  const writes=jest.fn((id,value)=>{owners[id].spacing=value;});
  const host=document.createElement('div');
  host.className='font-toolbar-host';host.dataset.fontToolbarScope='test';
  document.body.appendChild(host);
  const control=()=>host.querySelector('[aria-label="Minor tick spacing"]');
  const open=(id,axis='x',supported=true)=>{
    const root=document.createElement('div');root.dataset.workspaceTabId=id;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const line=document.createElementNS(svg.namespaceURI,'line');
    svg.appendChild(line);root.appendChild(svg);document.body.appendChild(root);
    Shared.axisControls.registerAxisElement(line,{
      axis,scopeId:'test',tabId:id,getThickness:()=>1,getColor:()=> '#000000',
      onThicknessChange:()=>{},onColorChange:()=>{},
      getMinorTicksEnabled:()=>owners[id].enabled,onMinorTicksChange:enabled=>{owners[id].enabled=enabled;},
      getMinorTickSubdivisions:()=>8,onMinorTickSubdivisionsChange:()=>{},
      ...(supported?{getMinorTickSpacing:()=>owners[id].spacing,
        onMinorTickSpacingChange:value=>writes(id,value)}:{})
    });
    line.dispatchEvent(new MouseEvent('click',{bubbles:true}));
  };
  const change=(select,value)=>{
    select.value=value;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  open('A');
  expect(control().value).toBe('');
  expect(control().selectedOptions[0].textContent).toBe('Original');
  Shared.axisControls.refreshActivePanel();
  expect(writes).not.toHaveBeenCalled();
  const old=control();
  change(old,'logarithmic');
  expect(owners.A.spacing).toBe('logarithmic');
  expect(control().value).toBe('logarithmic');
  expect([...control().options].map(option=>option.value)).toEqual(['auto','equal','logarithmic']);
  expect(history.mock.calls.map(([e])=>[e.label,e.tabId,e.from,e.to])).toEqual([
    ['axis:test:x:minor-tick-spacing','A',{value:null},{value:'logarithmic'}]
  ]);
  active='B';open('B','y');
  expect(control().value).toBe('auto');
  expect(old.isConnected).toBe(false);
  change(old,'equal');
  expect(owners.A.spacing).toBe('logarithmic');
  expect(owners.B.spacing).toBe('auto');
  change(control(),'equal');
  expect(owners.B.spacing).toBe('equal');
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A.spacing).toBeNull();
  expect(control().value).toBe('equal');
  expect(Shared.undoManager.redo({tabId:'A'})).toBe(true);
  expect(owners.A.spacing).toBe('logarithmic');
  expect(owners.B.spacing).toBe('equal');
  active='C';open('C');
  expect(control().disabled).toBe(true);
  change(control(),'auto');
  expect(owners.C.spacing).toBeNull();
  open('C','x',false);
  expect(control()).toBeNull();
  active='A';open('A');
  const closing=control();
  Shared.axisControls.close('test-cleanup');
  expect(closing.isConnected).toBe(false);
  change(closing,'equal');
  expect(owners.A.spacing).toBe('logarithmic');
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A.spacing).toBeNull();
});
