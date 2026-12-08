'use strict';

function setup(){
  jest.resetModules(); delete window.Shared; document.body.innerHTML='';
  let active='A';
  window.Main={session:{getActiveTab:()=>({id:active})}};
  require('../../js/vendor.js');
  require('../../js/shared/undo.js');
  require('../../js/shared/workspaceToolbarAccess.js');
  require('../../js/shared/workspaceToolbar.js');
  require('../../js/shared/styleUndo.js');
  require('../../js/shared/axisControls.js');
  return {Shared:window.Shared,setActive:id=>{active=id;}};
}

test('categorical anchors preserve identity independently of order, names and gaps',()=>{
  const {Shared}=setup();
  const model=Shared.axisExtras.categoricalSeparators;
  const entry={before:[4,0],after:[1,5],lineColor:'#123456',lineWidth:2,linePattern:'dashed',lineTransparency:30};
  expect(model.normalize([entry,{...entry,before:entry.after,after:entry.before}])).toEqual([{...entry,before:[0,4],after:[1,5]}]);
  expect(model.gaps([{columns:[5,1],label:'Renamed'},{columns:[0,4],label:'Repeated name'}])[0].key).toBe(model.key(entry));
  expect(model.remap([entry],i=>i+2)).toEqual([{...entry,before:[2,6],after:[3,7]}]);
  expect(model.remap([entry],i=>i===4?null:i)).toEqual([]);
  expect(model.gaps([{columns:[0],label:'A'},{columns:[1],label:'A'},{columns:[2],label:'A'}])
    .map(gap=>gap.label)).toEqual(['A / A (positions 1–2)','A / A (positions 2–3)']);
  expect(model.gaps([{columns:[0],label:'A'},{columns:[2],label:'C'},{columns:[1],label:'B'}])
    .some(gap=>gap.key===model.key({before:[0],after:[1]}))).toBe(false);
  expect(model.normalize([{before:[1],after:[1]},{before:['1'],after:[2]}])).toEqual([]);
  expect(model.normalize([{before:[0],after:[1]}])[0]).toMatchObject({lineWidth:1,lineColor:null});
});

test('categorical editor uses adjacent pairs, rejects stale events, and replays inactive-owner history',()=>{
  const {Shared,setActive}=setup();
  const owners={A:[],B:[]};
  const categories={A:[{columns:[0],label:'One'},{columns:[1],label:'Two'},{columns:[2],label:'Three'}],
    B:[{columns:[10],label:'Other'},{columns:[11],label:'Next'}]};
  const host=document.createElement('div'); host.className='font-toolbar-host';host.dataset.fontToolbarScope='test';
  document.body.appendChild(host);
  const open=id=>{
    const root=document.createElement('div');root.dataset.workspaceTabId=id;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const line=document.createElementNS(svg.namespaceURI,'line');svg.appendChild(line);root.appendChild(svg);document.body.appendChild(root);
    Shared.axisControls.registerAxisElement(line,{
      axis:'x',scopeId:'test',tabId:id,getThickness:()=>1,getColor:()=> '#000000',
      onThicknessChange:()=>{},onColorChange:()=>{},
      isCategoricalSeparatorsSupported:()=>true,getCategoricalCategories:()=>categories[id],
      getCategoricalSeparators:()=>owners[id],onCategoricalSeparatorsChange:entries=>{owners[id]=entries;}
    });
    line.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    const button=host.querySelector('.axis-controls-panel__button--additional-ticks');
    expect(button.textContent).toBe('Additional lines');
    if(button.getAttribute('aria-expanded')!=='true')button.click();
  };
  const editor=()=>host.querySelector('.axis-controls-panel__categorical-separators');
  const add=()=>editor().querySelector('.axis-controls-panel__button--add-extra');
  open('A');add().click();
  expect(owners.A[0]).toEqual({before:[0],after:[1],lineColor:'#000000',lineWidth:1.9168,linePattern:'dashed',lineTransparency:0});
  const stale=editor().querySelector('select');
  setActive('B');open('B');add().click();
  expect(owners.B[0]).toMatchObject({before:[10],after:[11]});
  stale.value=stale.options[1].value;stale.dispatchEvent(new Event('change',{bubbles:true}));
  expect(owners.A[0]).toEqual({before:[0],after:[1],lineColor:'#000000',lineWidth:1.9168,linePattern:'dashed',lineTransparency:0});
  expect(Shared.undoManager.undo({tabId:'A'})).toBe(true);
  expect(owners.A).toEqual([]);expect(owners.B).toHaveLength(1);
  expect(Shared.undoManager.redo({tabId:'A'})).toBe(true);
  expect(owners.A).toHaveLength(1);
  expect(add().disabled).toBe(true);
  editor().querySelector('[aria-label="Remove separator 1"]').click();
  expect(owners.B).toEqual([]);expect(owners.A).toHaveLength(1);
  Shared.axisControls.close('test-cleanup');
});
