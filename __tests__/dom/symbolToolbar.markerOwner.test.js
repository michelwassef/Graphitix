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
        isLive:()=>Object.hasOwn(owners,id),
        capture:()=>copy(owners[id]),
        restore(value){owners[id]=copy(value);return true;}
      },
      scope:{options:[{value:'global',label:'Global'}],value:'global'},
      fillShape:{
        shapeOptions:[{value:'circle',label:'Circle'},{value:'square',label:'Square'}],
        getColor:()=> '#112233',getShape:()=>owners[id].shape || 'circle',
        onShapeChange(value){
          owners[id].shape=value;
          owners[id].styles={first:{...owners[id].styles?.first,shape:value},second:{shape:value}};
        }
      },
      border:{getColor:()=> '#000000',getWidth:()=>1},
      size:{
        get:()=>owners[id].styles?.first?.size ?? 3,
        onChange(value){
          owners[id].styles={...owners[id].styles,first:{...owners[id].styles?.first,size:value}};
        }
      },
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

  active='A';
  owners.A.styles={first:{fill:'#112233'}};
  const shapeToolbar=mount('A');
  shapeToolbar.host.querySelector('.shared-shape-color-swatch').click();
  document.querySelector('.shared-color-picker__shape-input[value="square"]').click();
  expect(owners.A.shape).toBe('square');
  expect(owners.A.styles).toEqual({first:{fill:'#112233',shape:'square'},second:{shape:'square'}});
  // A later independent field update must survive inactive shape history.
  owners.A.styles.second.stroke='#000000';
  owners.A.outline=0.25;
  active='B';
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(Object.hasOwn(owners.A,'shape')).toBe(false);
  expect(owners.A.styles).toEqual({first:{fill:'#112233'},second:{stroke:'#000000'}});
  expect(owners.A.outline).toBe(0.25);
  expect(owners.B).toEqual(originals.B);
  expect(Shared.undoManager.redo({tabId:'A'})).toBe(true);
  expect(owners.A.styles).toEqual({first:{fill:'#112233',shape:'square'},second:{stroke:'#000000',shape:'square'}});
  expect(owners.A.outline).toBe(0.25);
  expect(owners.B).toEqual(originals.B);
  // Several live numeric inputs are one owner-local command.
  active='A';
  const sizeToolbar=mount('A');
  const sizeInput=sizeToolbar.host.querySelector('[aria-label="Marker size"]');
  const beforeSize=copy(owners.A);
  change(sizeInput,5);
  change(sizeInput,8);
  sizeInput.dispatchEvent(new Event('change',{bubbles:true}));
  expect(owners.A.styles.first.size).toBe(8);
  active='B';
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A).toEqual(beforeSize);
  expect(Shared.undoManager.redo({tabId:'A'})).toBe(true);
  expect(owners.A.styles.first.size).toBe(8);
  expect(owners.B).toEqual(originals.B);
  // Cancel only the preview's own fields, even after a tab switch.
  active='A';
  change(sizeInput,12);
  owners.A.styles.first.stroke='#abcdef';
  active='B';
  sizeInput.dispatchEvent(new CustomEvent(Shared.workspaceToolbar.numericWheelEndEventName,{detail:{committed:false}}));
  expect(owners.A.styles.first).toEqual({...beforeSize.styles.first,size:8,stroke:'#abcdef'});
  change(sizeInput,20);
  expect(owners.A.styles.first.size).toBe(8);
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A.styles.first).toEqual({...beforeSize.styles.first,stroke:'#abcdef'});
  expect(owners.B).toEqual(originals.B);
  delete owners.A;
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(false);
  expect(Object.hasOwn(owners,'A')).toBe(false);
  expect(owners.B).toEqual(originals.B);
});
