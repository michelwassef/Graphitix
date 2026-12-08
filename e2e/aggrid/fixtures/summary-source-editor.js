/* Real shared-toolbar and AG Grid integration, without admitting an incomplete component. */
(() => {
  'use strict';
  const equal = (a,b,message) => { if(JSON.stringify(a)!==JSON.stringify(b)) throw new Error(`${message}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
  const check = (condition,message) => { if(!condition) throw new Error(message); };
  const format = {version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true};
  const source = {format,layout:'column',datasets:2};
  const original = [['Control','','','Treatment','',''],[10,2,6,14,3,8]];
  const clone = matrix => matrix.map(row=>row.slice());
  function mount(id, initialFormat, cancel=false){
    const parent=document.createElement('section');parent.dataset.workspaceTabId=id;document.body.appendChild(parent);
    const toolbar=document.createElement('div');toolbar.className='workspace-toolbar__section';parent.appendChild(toolbar);
    let current=initialFormat, requests=0;
    const panels=Shared.workspaceToolbar.createSummaryInputModePanel({readFormat:()=>current,
      async requestMode(typed){requests++;if(!cancel)current=typed?format:undefined;}});
    toolbar.append(panels.panel);
    const host=document.createElement('div');host.id=id;host.dataset.workspaceTabId=id;host.style.cssText='width:1050px;height:180px';parent.appendChild(host);
    const hot=Shared.hot.createStandardTable(host,{rows:4,cols:8},()=>{}, {data:clone(original),summarySource:source});
    return {hot,panels,parent,getFormat:()=>current,getRequests:()=>requests};
  }
  async function exercise(){
    const a=mount('summary-a',format), b=mount('summary-b',undefined,true);
    const matrix=hot=>Shared.summaryData.sourceMatrix(source,hot.getSourceData());
    equal(matrix(a.hot),original,'initial typed source');
    const headers=a.hot.gridApi.getColumnDefs().filter(def=>def.children);
    equal(headers.map(def=>def.headerName),['Control','Treatment'],'derived group titles');
    equal(headers[0].children.map(def=>def.headerName),['Mean','SD','N'],'derived role headers');
    a.hot.setDataAtCell(1,1,0,'edit');
    equal(matrix(a.hot)[1][1],0,'zero uncertainty is valid');
    equal(a.hot.setDataAtCell([[1,0,20],[1,2,'6.5']],'edit'),false,'batch validation is atomic');
    equal(matrix(a.hot)[1],[10,0,6,14,3,8],'invalid batch left data intact');
    equal(a.hot.setDataAtCell(0,1,'fake title','edit'),false,'protected title cell');
    equal(a.hot.setDataAtCell(2,0,7,'edit'),false,'protected spare row');
    equal(a.hot.setDataAtCell(1,6,7,'edit'),false,'protected spare column');
    equal(a.hot.populateFromArray(1,0,[[11,-1,7]],1,2,'clipboard','paste'),false,'invalid uncertainty paste rejected');
    a.hot.populateFromArray(1,0,[[11,1,7]],1,2,'clipboard','paste');
    equal(matrix(a.hot)[1],[11,1,7,14,3,8],'valid paste');
    equal(a.hot.alter('remove_col',1,1,'test'),false,'raw structural mutation rejected');
    let rejected=false;try{a.hot.loadData([['Control','SD','','Treatment','',''],original[1]]);}catch(_error){rejected=true;}
    check(rejected,'invalid full replacement rejected');
    const order=Array.from({length:a.hot.countCols()},(_,i)=>i);[order[0],order[1]]=[order[1],order[0]];
    equal(a.hot.applyColumnOrder(order),false,'partial dataset move rejected');
    equal(matrix(b.hot),original,'other grid unchanged');
    // Test the actual AG Grid editable/valueSetter callbacks, not a parallel UI.
    const errorDef=headers[0].children[1];
    const params={data:{__rowIndex:1},node:{data:{__rowIndex:1}},column:{getColId:()=> 'c1'},newValue:-2};
    equal(errorDef.valueSetter(params),false,'direct AG Grid setter rejects invalid SD');
    equal(errorDef.editable({...params,data:{__rowIndex:0}}),false,'role title not editable');
    const nDef=headers[0].children[2];
    equal(nDef.valueSetter({...params,column:{getColId:()=> 'c2'},newValue:'9007199254740991.1'}),false,'integer text validation precedes number conversion');
    check(!a.panels.panel.querySelector('select, input'), 'input mode panel has no statistic selectors');
    a.panels.panel.querySelectorAll('button')[0].click();await new Promise(resolve=>setTimeout(resolve,0));
    equal(a.getFormat(),undefined,'controlled input mode update');
    equal(a.panels.panel.querySelectorAll('button')[0].getAttribute('aria-pressed'),'true','mode reflects owner');
    b.panels.panel.querySelectorAll('button')[1].click();await new Promise(resolve=>setTimeout(resolve,0));
    equal(b.getFormat(),undefined,'cancelled format change leaves owner raw');
    equal(b.panels.panel.querySelectorAll('button')[0].getAttribute('aria-pressed'),'true','cancelled mode restored');
    equal(a.getRequests(),1,'only one owner edit');equal(b.getRequests(),1,'one cancelled request');
    return {roleHeaders:true,protectedCells:true,atomicPaste:true,formatCancellation:true,tabIsolation:true};
  }
  window.summarySourceEditorProbe={exercise};
})();
