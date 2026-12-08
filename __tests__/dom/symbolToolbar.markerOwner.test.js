'use strict';

test('independent symbol paint history restores the original owner without replaying visible scope or stale inputs', () => {
  jest.resetModules();
  delete window.Shared;
  document.body.innerHTML = '';
  let active = 'A';
  window.Main = {session:{getActiveTab:()=>({id:active})}};
  require('../../js/vendor.js');
  require('../../js/shared/undo.js');
  require('../../js/shared/workspaceToolbar.js');
  require('../../js/shared/colorPicker.js');
  require('../../js/shared/symbolToolbar.js');
  const {Shared} = window;
  const owners = {A:{fill:0.2,outline:0.4,overrides:{first:0.7,second:0.8}},B:{fill:0.1,outline:0.9,overrides:{first:0.5}}};
  const copy = value => JSON.parse(JSON.stringify(value));
  const originals = copy(owners);
  const mount = id => {
    const anchor = document.createElement('button');
    anchor.id = 'paint-host-'+id;
    document.body.appendChild(anchor);
    return Shared.symbolToolbar.show({
      document,anchor,ownerTabId:id,scopeId:'paint',
      markerPaintTransaction:{
        isActive:()=>active===id,
        capture:()=>copy(owners[id]),
        restore(value){owners[id]=copy(value);return true;}
      },
      scope:{options:[{value:'global',label:'Global'}],value:'global'},
      fillShape:{getColor:()=> '#112233',getShape:()=> 'circle'},
      border:{getColor:()=> '#000000',getWidth:()=>1},
      size:{enabled:false},
      transparency:{label:'Fill transparency',get:()=>owners[id].fill,onChange(value){owners[id].fill=value;owners[id].overrides={};}},
      outlineTransparency:{label:'Outline transparency',get:()=>owners[id].outline,onChange(value){owners[id].outline=value;}}
    });
  };
  const change = (input,value) => {input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));};
  const a=mount('A');
  const fillA=a.host.querySelector('[aria-label="Fill transparency"]');
  const outlineA=a.host.querySelector('[aria-label="Outline transparency"]');
  change(fillA,100); change(outlineA,0);
  expect(owners.A).toEqual({fill:1,outline:0,overrides:{}});
  active='B';
  const b=mount('B');
  change(fillA,33); change(outlineA,55);
  expect(owners.A).toEqual({fill:1,outline:0,overrides:{}});
  expect(owners.B).toEqual(originals.B);
  change(b.host.querySelector('[aria-label="Fill transparency"]'),60);
  expect(owners.B.fill).toBe(0.6);
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A.outline).toBe(0.4);
  expect(owners.B.fill).toBe(0.6);
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A).toEqual(originals.A);
  expect(Shared.undoManager.redo({tabId:'A'})).toBe(true);
  expect(owners.A.fill).toBe(1);
  expect(owners.B.fill).toBe(0.6);
  expect(Shared.undoManager.undo({tabId:'B'})).toBe(true);
  expect(owners.B).toEqual(originals.B);
});
