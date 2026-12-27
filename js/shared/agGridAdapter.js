// Shared helpers for AG Grid integration. Keeps data stored as plain arrays to minimize memory use.
(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const agNS = Shared.agGrid = Shared.agGrid || {};

  const logDebug = (label, payload)=>{
    try{
      if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
        return;
      }
    }catch(err){
      // ignore debug toggle failures
    }
    if(typeof console?.debug === 'function'){
      console.debug(label, payload || {});
    }
  };

  const toExcelColumnLabel = (colIndex)=>{
    let n = Number(colIndex);
    if(!Number.isInteger(n) || n < 0){
      return 'A';
    }
    let out = '';
    while(n >= 0){
      out = String.fromCharCode((n % 26) + 65) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  };

  agNS.isAvailable = function isAvailable(){
    return !!(global.agGrid && (typeof global.agGrid.createGrid === 'function' || typeof global.agGrid.Grid === 'function'));
  };

  agNS.getVersion = function getVersion(){
    if(!agNS.isAvailable()){
      return null;
    }
    return global.agGrid?.VERSION || global.agGrid?.version || null;
  };

  agNS.ensureTheme = function ensureTheme(container, theme){
    const themeClass = theme || 'ag-theme-balham';
    if(container && container.classList && !container.classList.contains(themeClass)){
      container.classList.add(themeClass);
      logDebug('Debug: agGrid theme applied', { id: container.id || null, theme: themeClass });
    }
    return themeClass;
  };

  agNS.buildRowData = function buildRowData(dataMatrix, startRow = 0){
    const rowCount = Array.isArray(dataMatrix) ? Math.max(0,dataMatrix.length-startRow) : 0;
    return Array.from({ length: rowCount }, (_, idx) => ({ __rowIndex: idx+startRow }));
  };

  agNS.createColumnDefs = function createColumnDefs(colCount, options){
    const opts = options || {};
    const dataHandle = opts.dataHandle;
    const dataRef = opts.dataRef;
    const colHeaders = Array.isArray(opts.colHeaders) ? opts.colHeaders : null;
    const columns = [];
    for(let c = 0; c < colCount; c++){
      const fieldId = `c${c}`;
      const rawHeader = colHeaders ? colHeaders[c] : null;
      const headerName = rawHeader == null || rawHeader === ''
        ? toExcelColumnLabel(c)
        : rawHeader;
      columns.push({
        headerName,
        colId: fieldId,
        field: fieldId,
        valueGetter(params){
          const rowIndex = params?.data?.__rowIndex ?? params?.node?.rowIndex ?? 0;
          const matrix = dataHandle?.current || dataRef;
          if(!Array.isArray(matrix?.[rowIndex])){
            return '';
          }
          const value = matrix[rowIndex][c];
          return typeof value === 'undefined' ? ''
            : (typeof dataHandle?.readCell === 'function' ? dataHandle.readCell(value) : value);
        },
        ...(!opts.readOnly ? {valueSetter(params){
          const rowIndex = params?.data?.__rowIndex ?? params?.node?.rowIndex ?? 0;
          const matrix = dataHandle?.current || dataRef;
          if(!Array.isArray(matrix)){
            return false;
          }
          const row = typeof dataHandle?.ensureMutableRow === 'function'
            ? dataHandle.ensureMutableRow(rowIndex, c + 1)
            : null;
          if(row){
            row[c] = typeof dataHandle?.adoptCell === 'function'
              ? dataHandle.adoptCell(params.newValue) : params.newValue;
            if(typeof dataHandle?.markDataChanged === 'function'){
              dataHandle.markDataChanged('agGrid:valueSetter');
            }
          }else{
            if(!Array.isArray(matrix[rowIndex])){
              matrix[rowIndex] = [];
            }
            matrix[rowIndex][c] = params.newValue;
          }
          return true;
        }} : {editable:false,cellDataType:false})
      });
    }
    logDebug('Debug: agGrid column defs created', { colCount, hasHeaders: !!colHeaders });
    return columns;
  };

  // Read-only presentation grid. No HOT instance, source-owner registration,
  // editor commands, formula evaluator, undo transaction or mutable cell data.
  // Rows borrow the immutable DataViews matrix; AG Grid holds only indices.
  agNS.createResultProjection = function createResultProjection(container){
    if(!container || !agNS.isAvailable()) throw new Error('Result grid requires AG Grid.');
    agNS.ensureTheme(container);
    let api=null,selected=null;
    const dataHandle={current:[]};
    const clear=()=>{
      api?.destroy();
      api=null;selected=null;dataHandle.current=[];
      container.replaceChildren();
      container.removeAttribute('aria-label');
    };
    function project(view,columnPresentation=null){
      if(!view){clear();return;}
      const presentationSignature=JSON.stringify(columnPresentation);
      if(selected?.id===view.id&&selected.data===view.data&&selected.title===view.title
        &&selected.presentationSignature===presentationSignature) return;
      const matrix=view.data;
      if(!Array.isArray(matrix)) throw new TypeError('Result grid requires a matrix.');
      const headers=matrix[0]||[];
      const width=matrix.reduce((max,row)=>Math.max(max,row.length),0);
      const signature=JSON.stringify([Array.from({length:width},(_,col)=>headers[col]??''),columnPresentation]);
      const label=view.title+' (read-only results)';
      dataHandle.current=matrix;
      const rowData=agNS.buildRowData(matrix,1);
      const createColumns=()=>{
        const columns=agNS.createColumnDefs(width,{dataHandle,colHeaders:headers,readOnly:true});
        if(!columnPresentation) return columns;
        return columnPresentation.map(({index,width})=>({
          ...columns[index],width,minWidth:60,
          tooltipValueGetter:params=>params.value==null?'':String(params.value)
        }));
      };
      if(!api){
        const options={
          columnDefs:createColumns(),rowData,headerHeight:28,rowHeight:26,
          defaultColDef:{editable:false,sortable:false,filter:false,resizable:false,suppressMovable:true,
            cellClass:params=>typeof params.value==='number'?'hot-cell-numeric':'hot-cell-text'},
          enableCellTextSelection:true,ensureDomOrder:true,suppressMovableColumns:true,
          getRowId:params=>String(params.data.__rowIndex)
        };
        api=typeof global.agGrid.createGrid==='function'
          ?global.agGrid.createGrid(container,options):new global.agGrid.Grid(container,options);
      }else{
        if(signature!==selected.signature) api.setGridOption('columnDefs',createColumns());
        if(selected.data!==matrix){
          api.setGridOption('rowData',rowData);
          api.refreshCells({force:true});
        }
      }
      container.setAttribute('aria-label',label);
      const root=container.querySelector('.ag-root');
      if(root){root.setAttribute('aria-label',label);root.setAttribute('aria-readonly','true');}
      selected={id:view.id,data:matrix,title:view.title,signature,presentationSignature};
    }
    return {project,destroy:clear};
  };
})(typeof window !== 'undefined' ? window : globalThis);
