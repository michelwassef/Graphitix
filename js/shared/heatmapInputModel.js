(function(global){
  'use strict';
  const Shared=global.Shared=global.Shared||{};

  // Explicit matrix roles take precedence over the historical inference for
  // untyped spreadsheets. A label that looks numeric is still a label.
  function parseNumber(value){
    const number=Shared.dataTransforms.toFiniteNumber(value);
    return Number.isFinite(number)?number:NaN;
  }

  function parse(data, {rowLabels=false,preserveEmptyAxes=false}={}){
    if(!Array.isArray(data)||data.length<2||!Array.isArray(data[0])||!data[0].length) return null;
    const header=data[0];
    const body=data.slice(1).filter(Array.isArray);
    const inferred=!rowLabels&&body.some(row=>row[0]!=null&&String(row[0]).trim()&&!Number.isFinite(parseNumber(row[0])));
    const labeled=rowLabels||inferred;
    const start=labeled?1:0;
    if(header.length<=start) return null;
    const label=(value,fallback)=>value!=null&&String(value).trim()?String(value).trim():fallback;
    const columnLabels=header.slice(start).map((value,index)=>label(value,`Column ${index+1}`));
    const columnMeta=columnLabels.map((value,index)=>({label:value,originalIndex:index+start}));
    const matrix=[], labels=[], rowMeta=[];
    let skippedRows=0;
    for(let index=0;index<body.length;index++){
      const source=body[index];
      const values=columnLabels.map((_,column)=>parseNumber(source[column+start]));
      if(!preserveEmptyAxes&&!values.some(Number.isFinite)){
        skippedRows++;
        continue;
      }
      const title=label(labeled?source[0]:null,`Row ${labels.length+1}`);
      labels.push(title);
      rowMeta.push({label:title,originalIndex:index});
      matrix.push(values);
    }
    if(!matrix.length) return null;
    const result=pruneColumns(matrix,columnLabels,columnMeta,preserveEmptyAxes);
    if(!result.columnLabels.length) return null;
    return {...result,rowLabels:labels,rowMeta,
      rowHeaderLabel:labeled?label(header[0],'Row'):'Row',
      firstColumnHasNonNumericText:labeled,skippedRows,preserveEmptyAxes,
      removedEmptyColumns:result.removed};
  }

  function pruneColumns(matrix,columnLabels,columnMeta,preserveEmptyAxes=false){
    if(preserveEmptyAxes||!matrix.length) return {matrix,columnLabels,columnMeta,removed:0};
    const keep=new Uint8Array(columnLabels.length);
    let remaining=columnLabels.length;
    for(const row of matrix){
      for(let i=0;i<keep.length;i++){
        if(!keep[i]&&Number.isFinite(row[i])){
          keep[i]=1;
          remaining--;
        }
      }
      if(!remaining) return {matrix,columnLabels,columnMeta,removed:0};
    }
    const indices=Array.from(keep.keys()).filter(i=>keep[i]);
    return {matrix:matrix.map(row=>indices.map(i=>row[i])),
      columnLabels:indices.map(i=>columnLabels[i]),
      columnMeta:indices.map(i=>columnMeta[i]),removed:remaining};
  }

  const api=Shared.heatmapInputModel=Object.freeze({parse,pruneColumns});
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
})(typeof self!=='undefined'?self:globalThis);
