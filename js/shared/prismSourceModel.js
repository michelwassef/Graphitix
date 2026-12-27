/* Immutable native Prism identity and lineage index. */
(function installPrismSourceModel(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};

  const asId = value => {
    if(typeof value === 'string' || typeof value === 'number') return String(value);
    if(value && typeof value === 'object'){
      const id = value.uid ?? value.id ?? value.dataSetId ?? value.datasetId
        ?? value.datasetUid ?? value.uuid;
      return id == null || id === '' ? '' : String(id);
    }
    return '';
  };
  const asPlotId = value => {
    const id = asId(value);
    return id || null;
  };
  // Native SetSheetTitle may retain sheet.json unchanged and write an
  // effective navigator title in document.json instead. Plot drawing titles
  // are separate; resolve only this sheet's exact UUID, including blank text.
  function sheetTitle(document, sheet, fallbackUid = ''){
    const uid = asId(sheet) || asId(fallbackUid);
    const override = document?.sheetAttributesMap?.[uid]?.title;
    return typeof override === 'string' ? override
      : (typeof sheet?.title === 'string' ? sheet.title : '');
  }
  const list = value => Array.isArray(value) ? value : [];

  // Modern native tables have a fixed comma-delimited physical record format.
  // Read and write must agree on every row; only mutations retain lexical tokens.
  function parseNativeCsvRecords(text, preserveFields = false) {
    if (typeof text !== 'string') throw new TypeError('Prism table CSV must be decoded text.');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const records = [];
    let cells = [];
    let rawFields = preserveFields ? [] : null;
    let cell = '';
    let inQuotes = false;
    let closedQuote = false;
    let recordStart = 0;
    let fieldStart = 0;
    function finishField(end) {
      cells.push(cell);
      if (rawFields) rawFields.push(text.slice(fieldStart, end));
      cell = '';
      closedQuote = false;
    }
    function finishRecord(end, ending) {
      finishField(end);
      records.push(preserveFields
        ? { cells, rawFields, raw: text.slice(recordStart, end), ending }
        : { cells });
      cells = [];
      rawFields = preserveFields ? [] : null;
      recordStart = fieldStart = end + ending.length;
    }
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (inQuotes) {
        if (character === '"') {
          if (text[index + 1] === '"') {
            cell += '"';
            index += 1;
          } else {
            inQuotes = false;
            closedQuote = true;
          }
        } else cell += character;
        continue;
      }
      if (character === '"') {
        if (index !== fieldStart || closedQuote) throw new Error('Prism table CSV has malformed quoting.');
        inQuotes = true;
      } else if (character === ',') {
        finishField(index);
        fieldStart = index + 1;
      } else if (character === '\n' || character === '\r') {
        const ending = character === '\r' && text[index + 1] === '\n' ? '\r\n' : character;
        finishRecord(index, ending);
        if (ending.length === 2) index += 1;
      } else {
        if (closedQuote) throw new Error('Prism table CSV has malformed quoting.');
        cell += character;
      }
    }
    if (inQuotes) throw new Error('Prism table CSV has an unterminated quoted cell.');
    if (recordStart < text.length) finishRecord(text.length, '');
    return records;
  }

  function parseNativeCsvRows(text) {
    return parseNativeCsvRecords(text).map(record => record.cells);
  }

  function serializeCsvCell(value) {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  // Keep the original lexical representation of every untouched field.
  // Numeric dependency checks only need decoded cells, not lexical copies.
  function setCsvRecordCell(record, column, value, width) {
    while (record.cells.length < width) record.cells.push('');
    if (record.rawFields && record.cells[column] !== value) record.rawFields[column] = serializeCsvCell(value);
    record.cells[column] = value;
    record.raw = null;
  }

  function serializeCsvRecords(records, originalText, originalBytes) {
    const ending = records.find(record => record.ending)?.ending || '\n';
    const trailing = /(?:\r\n|\r|\n)$/.test(originalText);
    const bom = originalBytes[0] === 0xef && originalBytes[1] === 0xbb && originalBytes[2] === 0xbf;
    return (bom ? '\uFEFF' : '') + records.map((record, index) => {
      const row = record.raw ?? record.cells.map((value, column) =>
        record.rawFields?.[column] ?? serializeCsvCell(value)).join(',');
      const recordEnding = record.ending || (index < records.length - 1 || trailing ? ending : '');
      // An empty row disappears at EOF or when its LF joins the preceding CR.
      const joinsCR = recordEnding === '\n' && records[index - 1]?.ending === '\r';
      return (row === '' && (recordEnding === '' || joinsCR) ? '""' : row) + recordEnding;
    }).join('');
  }

  // One transaction-local cell writer for both native table adapters.
  // Validate physical role coordinates before touching the record, retain
  // duplicate-write identity, and avoid re-encoding unchanged observations.
  function createNativeCsvCellWriter(records, width) {
    if(!Array.isArray(records) || !Number.isSafeInteger(width) || width < 1){
      throw new Error('Invalid Prism physical table dimensions.');
    }
    const requestedCells = new Map();
    return function writeCell(row, start, replicate, replicateCount, raw, role = 'number'){
      if(!Number.isSafeInteger(row) || row < 0
        || !Number.isSafeInteger(start) || start < 0
        || !Number.isSafeInteger(replicateCount) || replicateCount < 1
        || !Number.isSafeInteger(replicate) || replicate < 0 || replicate >= replicateCount
        || start + replicateCount > width || !['number','text'].includes(role)){
        throw new Error('Invalid Prism physical source-cell coordinate.');
      }
      const column = start + replicate;
      const text = String(raw ?? '');
      const requested = role === 'number' ? text.trim() : text;
      const key = row * width + column;
      if(!Number.isSafeInteger(key)) throw new Error('Invalid Prism physical source-cell coordinate.');
      if(requestedCells.has(key)){
        if(requestedCells.get(key) !== requested) throw new Error('Conflicting table cells target one Prism observation.');
        return false;
      }
      requestedCells.set(key, requested);
      const original = String(records[row]?.cells[column] ?? '');
      if(text === original || requested === original) return false;
      if(role === 'number' && requested !== ''
        && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(requested)
          || !Number.isFinite(Number(requested)))){
        throw new Error('Prism source observations must be finite numeric values.');
      }
      while(records.length <= row) records.push({ cells: Array(width).fill(''), raw: null, ending: '' });
      setCsvRecordCell(records[row], column, requested, width);
      return true;
    };
  }

  function nativeReplicateBounds(records, column){
    let firstRow = -1, lastRow = -1;
    for(let row = 0; row < records.length; row++){
      if(String(records[row].cells[column] ?? '') === '') continue;
      if(firstRow === -1) firstRow = row;
      lastRow = row;
    }
    return { firstRow, lastRow };
  }

  // Classify physical source effects before granting analysis-specific
  // cache invalidation. The terminal clear profile retains every row and
  // column, changes exactly one populated numeric field and has no holes.
  function classifyFixedShapeNumericSourceEdit(before,after){
    if(!Array.isArray(before)||!Array.isArray(after)||!before.length||before.length!==after.length) return null;
    const numeric=value=>String(value).trim()!==''&&Number.isFinite(Number(value));
    let numericOnly=true,changes=0,terminalClear=false;
    for(let i=0;i<before.length;i++){
      const a=before[i].cells,b=after[i].cells;
      if(a.length!==b.length) return null;
      for(let j=0;j<a.length;j++){
        if(a[j]===b[j]) continue;
        changes++;
        if(!numeric(a[j])||!numeric(b[j])){
          numericOnly=false;
          terminalClear=i===before.length-1&&j===0&&a.length===1&&numeric(a[j])&&b[j]==='';
        }
      }
    }
    if(numericOnly) return 'numeric-replacement';
    return changes===1&&terminalClear&&before.every(row=>row.cells.length===1&&numeric(row.cells[0]))
      ?'terminal-numeric-clear':null;
  }

  // The editable display label is normalized, while the retained native
  // title remains literal. Use the same projection in both directions.
  function normalizeDisplayText(value){
    return value == null ? '' : String(value).replace(/\0/g, '').trim();
  }

  // Modern Prism stores per-physical-column metadata either explicitly or
  // as inclusive, zero-based replicate ranges. Never borrow another column's
  // exclusion flags: missing, overlapping or out-of-range compressed records
  // cannot establish observation identity.
  function readReplicateMetadata(model, count){
    if(!Number.isSafeInteger(count) || count < 0 || count > 10000){
      throw new Error('Prism replicate count is outside the supported range.');
    }
    const explicit = model?.replicates;
    const ranges = model?.['replicate ranges'];
    if(explicit != null && ranges != null){
      throw new Error('Prism replicate metadata uses conflicting encodings.');
    }
    if(explicit != null){
      if(!Array.isArray(explicit) || explicit.length > count){
        throw new Error('Prism explicit replicate metadata exceeds its table.');
      }
      return Array.from({length:count}, (_, index) => explicit[index] || null);
    }
    if(ranges == null) return new Array(count).fill(null);
    if(!Array.isArray(ranges)) throw new Error('Prism replicate ranges are invalid.');
    const result = new Array(count).fill(null);
    for(const entry of ranges){
      const match = /^(\d+)(?:~(\d+))?$/.exec(String(entry?.range ?? ''));
      if(!match || !entry.replicate || typeof entry.replicate !== 'object' || Array.isArray(entry.replicate)){
        throw new Error('Prism replicate range is not recognized.');
      }
      const first = Number(match[1]), last = Number(match[2] ?? match[1]);
      if(!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last || last >= count){
        throw new Error('Prism replicate range exceeds its table.');
      }
      for(let index = first; index <= last; index++){
        if(result[index]) throw new Error('Prism replicate ranges overlap.');
        result[index] = entry.replicate;
      }
    }
    if(result.some(value => value === null)){
      throw new Error('Prism replicate ranges do not cover the declared columns.');
    }
    return result;
  }
  function parsePrismRowSelectors(value, rowCount, options = {}){
    const count = Number(rowCount);
    const maxExpansion = Number.isSafeInteger(options.maxExpansion) && options.maxExpansion >= 0
      ? options.maxExpansion : 100000;
    const rows = new Set();
    const invalid = [];
    const tokens = String(value ?? '').trim().split(/[\s,;]+/).filter(Boolean);
    tokens.forEach(token => {
      const match = /^(\d+)(?:~(\d+))?$/.exec(token);
      if(!match){
        invalid.push({ token, reason: 'invalid-row-selector' });
        return;
      }
      const start = Number(match[1]);
      const end = match[2] == null ? start : Number(match[2]);
      if(!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
        || start < 0 || end < 0 || start > end){
        invalid.push({ token, reason: 'invalid-row-range' });
        return;
      }
      if(!Number.isSafeInteger(count) || count < 0 || end >= count){
        invalid.push({ token, reason: 'row-out-of-bounds' });
        return;
      }
      if(end - start + 1 > maxExpansion || rows.size + end - start + 1 > maxExpansion){
        invalid.push({ token, reason: 'row-range-too-large' });
        return;
      }
      for(let row = start; row <= end; row += 1) rows.add(row);
    });
    return { rows: [...rows].sort((left, right) => left - right), invalid };
  }

  // The explicitly qualified reversible metadata effect is one populated
  // numeric observation in a single-column source. A blank, a formatting
  // flag, common exclusion, compressed range, or multi-cell effect is NOT
  // interchangeable with this profile. Import can read more than we can
  // currently write. (#1865/#1866)
  function readNativeSingleColumnExclusionRows(dataset){
    const rep=dataset?.replicates?.[0];
    if(dataset?.['@class']!=='DataSet'||dataset.format!=='y_single'
      ||typeof dataset.uid!=='string'||!dataset.uid
      ||!Array.isArray(dataset.replicates)||dataset.replicates.length!==1
      ||dataset['replicate ranges']!=null
      ||rep?.['@class']!=='DriverReplicate'||rep.valueType!=='real'
      ||JSON.stringify(rep.commonAttributes)!=='["NUMERIC"]'
      ||rep.firstRow!==0||!Number.isSafeInteger(rep.lastRow)||rep.lastRow<1
      ||Object.keys(rep).some(key=>!['@class','valueType','commonAttributes',
        'decimalsLength','significantDigitsCount','firstRow','lastRow','cellAttributes'].includes(key))) return null;
    if(!Object.hasOwn(rep,'cellAttributes')) return [];
    const attrs=rep.cellAttributes;
    if(!Array.isArray(attrs)||attrs.length!==1) return null;
    const attr=attrs[0];
    if(Object.keys(attr||{}).sort().join(',')!=='attributes,rows'
      ||JSON.stringify(attr.attributes)!=='["EXCLUDED"]'||typeof attr.rows!=='string') return null;
    const parsed=parsePrismRowSelectors(attr.rows,rep.lastRow+1);
    return !parsed.invalid.length&&parsed.rows.length===1&&String(parsed.rows[0])===attr.rows?parsed.rows:null;
  }

  function planNativeSingleColumnExclusionEffect(dataset,targetRows){
    const origin=readNativeSingleColumnExclusionRows(dataset);
    if(!origin||!Array.isArray(targetRows)||targetRows.length>1
      ||targetRows.length===origin.length
      ||targetRows.some(row=>!Number.isSafeInteger(row)||row<0||row>dataset.replicates[0].lastRow)) return null;
    const target=JSON.parse(JSON.stringify(dataset)),rep=target.replicates[0];
    if(targetRows.length) rep.cellAttributes=[{rows:String(targetRows[0]),attributes:['EXCLUDED']}];
    else delete rep.cellAttributes;
    return {kind:'single-cell-exclusion-toggle',datasetId:dataset.uid,
      originRows:origin,targetRows:targetRows.slice(),dataset:target};
  }

  // Independently re-derive the exact field mutation from the retained
  // original and proposed JSON. Cache assembly must not trust the caller's
  // effect marker or accept an arbitrary metadata replacement.
  function classifyNativeSingleColumnExclusionEffect(before,after){
    const rows=readNativeSingleColumnExclusionRows(after);
    const plan=rows&&planNativeSingleColumnExclusionEffect(before,rows);
    return plan&&JSON.stringify(plan.dataset)===JSON.stringify(after)?plan:null;
  }

  // Verified grouped numeric profile: each populated real replicate owns
  // independent cell exclusions. Do not reinterpret formatting attributes
  // or common attributes as an exclusion mask.
  function readGroupedReplicateExclusions(dataset,count,rowCount){
    if(dataset?.['@class']!=='DataSet'||dataset.format!=='y_replicates'
      ||!Number.isSafeInteger(rowCount)||rowCount<1) return null;
    const reps=readReplicateMetadata(dataset,count);
    const rows=[];
    for(const rep of reps){
      if(rep?.['@class']!=='DriverReplicate'||rep.valueType!=='real'
        ||JSON.stringify(rep.commonAttributes)!=='["NUMERIC"]'
        ||rep.firstRow!==0||rep.lastRow!==rowCount-1) return null;
      if(rep.cellAttributes==null){rows.push([]);continue;}
      if(!Array.isArray(rep.cellAttributes)||rep.cellAttributes.length!==1) return null;
      const attr=rep.cellAttributes[0];
      if(Object.keys(attr||{}).sort().join(',')!=='attributes,rows'
        ||JSON.stringify(attr.attributes)!=='["EXCLUDED"]'||typeof attr.rows!=='string') return null;
      const parsed=parsePrismRowSelectors(attr.rows,rowCount);
      if(parsed.invalid.length||!parsed.rows.length) return null;
      rows.push(parsed.rows);
    }
    return rows;
  }

  function planGroupedReplicateExclusions(dataset,count,rowCount,target){
    const origin=readGroupedReplicateExclusions(dataset,count,rowCount);
    if(!origin||!Array.isArray(target)||target.length!==count||target.some(rows=>
      !Array.isArray(rows)||rows.some((row,i)=>!Number.isSafeInteger(row)||row<0||row>=rowCount
        ||(i>0&&row<=rows[i-1])))) return null;
    const changed=target.map((rows,i)=>JSON.stringify(rows)!==JSON.stringify(origin[i]));
    if(!changed.some(Boolean)) return {dataset,origin,changed:false};
    const next=JSON.parse(JSON.stringify(dataset));
    const reps=readReplicateMetadata(next,count).map(rep=>({...rep}));
    for(let i=0;i<count;i++){
      if(!changed[i]) continue;
      if(target[i].length) reps[i].cellAttributes=[{rows:target[i].join(','),attributes:['EXCLUDED']}];
      else delete reps[i].cellAttributes;
    }
    setGroupedReplicateMetadata(next,reps);
    return {dataset:next,origin,changed:true};
  }

  function setGroupedReplicateMetadata(dataset,reps){
    if(Array.isArray(dataset.replicates)) dataset.replicates=reps;
    else {
      const ranges=[];
      for(let start=0;start<reps.length;){
        let end=start;
        while(end+1<reps.length&&stableValue(reps[end+1])===stableValue(reps[start])) end++;
        ranges.push({range:start===end?String(start):`${start}~${end}`,replicate:reps[start]});
        start=end+1;
      }
      dataset['replicate ranges']=ranges;
    }
  }

  // Physical condition edits remap row-specific attributes by observation
  // identity, not display position. An empty attribute entry is retained
  // native row metadata, not an excluded observation. Only the independently
  // observed numeric/row-title profile and EXCLUDED flag are admitted.
  function planGroupedReplicateStructure(dataset,count,{before,after,sourceRows,start,role,targetExclusions}){
    const text=role==='row-title';
    if(!['row-title','y'].includes(role)||dataset?.['@class']!=='DataSet'
      ||dataset.format!==(text?'text':'y_replicates')||(text&&count!==1)
      ||!Number.isSafeInteger(start)||start<0||!Array.isArray(before)||!Array.isArray(after)
      ||!Array.isArray(sourceRows)||sourceRows.length!==after.length
      ||!Array.isArray(targetExclusions)||targetExclusions.length!==count) return null;
    const retained=sourceRows.filter(row=>row!==null);
    if(retained.some((row,i)=>!Number.isSafeInteger(row)||row<0||row>=before.length
      ||(i>0&&row<=retained[i-1]))) return null;
    const reps=readReplicateMetadata(dataset,count),next=[],origin=[];
    const keys=new Set(['@class','valueType','maxWidth','commonAttributes','decimalsLength',
      'significantDigitsCount','firstRow','lastRow','cellAttributes']);
    for(let i=0;i<count;i++){
      const rep=reps[i],column=start+i;
      const bounds=nativeReplicateBounds(before,column);
      if(rep?.['@class']!=='DriverReplicate'||rep.valueType!==(text?'string':'real')
        ||JSON.stringify(rep.commonAttributes)!=='["NUMERIC"]'
        ||rep.firstRow!==bounds.firstRow||rep.lastRow!==bounds.lastRow
        ||Object.keys(rep).some(key=>!keys.has(key))) return null;
      const flags=new Map();
      if(rep.cellAttributes!=null&&!Array.isArray(rep.cellAttributes)) return null;
      for(const attr of rep.cellAttributes||[]){
        const excluded=JSON.stringify(attr?.attributes)==='["EXCLUDED"]';
        if(Object.keys(attr||{}).sort().join(',')!=='attributes,rows'
          ||(!excluded&&JSON.stringify(attr.attributes)!=='[]')||(text&&excluded)) return null;
        const parsed=parsePrismRowSelectors(attr.rows,before.length);
        if(parsed.invalid.length||!parsed.rows.length||parsed.rows.some(row=>flags.has(row)
          ||(excluded&&String(before[row].cells[column]??'')===''))) return null;
        for(const row of parsed.rows) flags.set(row,excluded);
      }
      origin.push([...flags].filter(([,excluded])=>excluded).map(([row])=>row).sort((a,b)=>a-b));
      const requested=targetExclusions[i];
      if(!Array.isArray(requested)||(text&&requested.length)||requested.some((row,j)=>
        !Number.isSafeInteger(row)||row<0||row>=after.length||(j>0&&row<=requested[j-1])
        ||String(after[row].cells[column]??'')==='')) return null;
      const excluded=new Set(requested),empty=[];
      sourceRows.forEach((previous,row)=>{
        if(!excluded.has(row)&&previous!==null&&(flags.has(previous)
          ||(previous!==row&&String(after[row].cells[column]??'')!==''))) empty.push(row);
      });
      const updated={...rep,...nativeReplicateBounds(after,column)};
      const attributes=[];
      if(empty.length) attributes.push({rows:empty.join(','),attributes:[]});
      if(requested.length) attributes.push({rows:requested.join(','),attributes:['EXCLUDED']});
      if(attributes.length) updated.cellAttributes=attributes;
      else delete updated.cellAttributes;
      next.push(updated);
    }
    const result={...dataset};
    setGroupedReplicateMetadata(result,next);
    return {dataset:result,origin,changed:stableValue(result)!==stableValue(dataset)};
  }

  // Sheet identity is unique within its declared inventory. A physical
  // archive member or a repeated identifier cannot establish authority.
  function resolveUniqueSheet(items, matches){
    const selected = list(items).filter(matches);
    return selected.length === 1 ? selected[0] : null;
  }
  // Validate the declared navigation identities before building any index.
  // Positional aliases can also collide with a different sheet's native ID.
  function requireUniqueSheetIdentities(items, identities, description){
    const seen = new Set();
    list(items).forEach((item, index) => {
      for(const identity of new Set(identities(item, index).filter(Boolean).map(String))){
        if(seen.has(identity)){
          throw new Error(`Prism ${description} identity is ambiguous in this project (duplicate identity: ${identity}).`);
        }
        seen.add(identity);
      }
    });
    return items;
  }
  function declaredSheetIds(document, kind){
    const ids = list(document?.sheets?.[kind]).filter(Boolean).map(String);
    const description = { data: 'data sheet', graphs: 'graph', analyses: 'analysis' }[kind];
    return requireUniqueSheetIdentities(ids, id => [id], description);
  }
  const unique = values => Array.from(new Set(list(values).filter(Boolean).map(String)));
  const stableValue = value => {
    if(Array.isArray(value)) return `[${value.map(stableValue).join(',')}]`;
    if(value && typeof value === 'object') return `{${Object.keys(value).sort()
      .map(key => `${JSON.stringify(key)}:${stableValue(value[key])}`).join(',')}}`;
    return JSON.stringify(value);
  };
  const fingerprint = value => {
    let hash = 2166136261;
    for(const character of stableValue(value)){
      hash ^= character.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
  };
  const preloaded = (collection, key) => {
    if(collection instanceof Map) return collection.get(key);
    if(Array.isArray(collection)) return collection.find(item => String(item?.id || item?.uid || '') === String(key));
    return collection && typeof collection === 'object' ? collection[key] : undefined;
  };
  const freeze = value => {
    if(Array.isArray(value)) return Object.freeze(value.map(freeze));
    if(value && typeof value === 'object'){
      const copy = {};
      Object.keys(value).forEach(key => { copy[key] = freeze(value[key]); });
      return Object.freeze(copy);
    }
    return value;
  };

  // A Prism table's data format describes the meaning of its subcolumns,
  // independently of its graph family. In particular, y_high_low is NOT
  // replicate data and upper/lower limits are NOT error magnitudes. Keep
  // unsupported source shapes intact rather than synthesizing observations.
  // The native .prism and PZFX readers both normalize to these format names.
  function describeTableDataFormat(value){
    const dataFormat = String(value || '').trim().toLowerCase();
    const shapes = {
      y_single: ['raw-values', ['value'], ['Value']],
      y_replicates: ['raw-replicates', [], []],
      y_high_low: ['entered-limits', ['estimate', 'upper-limit', 'lower-limit'],
        ['Estimate', 'Upper limit', 'Lower limit']],
      y_plus_minus: ['entered-offsets', ['estimate', 'plus-error', 'minus-error'],
        ['Estimate', '+ error', '- error']],
      y_sd_n: ['entered-summary', ['mean', 'sd', 'n'], ['Mean', 'SD', 'N']],
      y_se_n: ['entered-summary', ['mean', 'sem', 'n'], ['Mean', 'SEM', 'N']],
      y_cv_n: ['entered-summary', ['mean', 'cv', 'n'], ['Mean', 'CV', 'N']],
      y_sd: ['entered-summary', ['mean', 'sd'], ['Mean', 'SD']],
      y_se: ['entered-summary', ['mean', 'sem'], ['Mean', 'SEM']],
      y_cv: ['entered-summary', ['mean', 'cv'], ['Mean', 'CV']],
      y_error: ['entered-error', [], []]
    };
    const shape = shapes[dataFormat];
    const kind = shape?.[0] || 'unknown';
    return freeze({
      schemaVersion: 1, dataFormat, kind,
      columnRoles: shape?.[1] || [], columnLabels: shape?.[2] || [],
      // "Entered" values have already been calculated or supplied outside
      // Graphitix; they must not become editable replicate observations.
      requiresUnsupportedInputModel: kind.startsWith('entered-'),
      valueOrigin: kind.startsWith('entered-') ? 'externally-provided'
        : (kind.startsWith('raw-') ? 'observations' : 'unknown')
    });
  }

  // A fixed physical mean/error block is a scalar identity projection.
  // Limits, offsets and CV are not equivalent to entered SD or SEM.
  const fixedMeanXmlFormats=Object.freeze({y_sd_n:'SDN',y_se_n:'SEN',y_sd:'SD',y_se:'SE'});
  function fixedMeanSummaryFormat(dataFormat){
    if(!Object.hasOwn(fixedMeanXmlFormats,dataFormat)) return null;
    const {columnRoles}=describeTableDataFormat(dataFormat);
    return freeze({xmlFormat:fixedMeanXmlFormats[dataFormat],columnRoles});
  }
  function isFixedMeanRoleMetadata(role,valueType,flags){
    if(!['mean','sd','sem','n'].includes(role)||!Array.isArray(flags)) return false;
    return valueType===(role==='n'?'int':'real') && flags.includes('NUMERIC')
      && (role==='mean'||flags.includes('POSITIVE'))
      && (role!=='n'||flags.includes('INTEGER'));
  }

  function isCompleteModernSummaryNumericX({ values, table, dataset, replicate, documentFormatVersion, prismVersion }){
    return table?.format === 'xy' && table.dataFormat === 'y_sd_n'
      && documentFormatVersion === '1-2-0' && prismVersion === '10.1.2.324'
      && table.xDataSetFormat === 'y_single' && dataset?.format === 'y_single'
      && dataset.attributes?.includes('DS_ATTR_X') && replicate?.['@class'] === 'DriverReplicate'
      && replicate.valueType === 'real' && Array.isArray(replicate.commonAttributes)
      && values.length > 0 && replicate.firstRow === 0 && replicate.lastRow === values.length - 1
      && values.every(value => value != null && String(value).trim() !== ''
        && Number.isFinite(Number(value)) && Number(value) > 0);
  }

  function isLegacySummaryNumericXMask(options){
    const {replicate, commonFlags} = options;
    const required = ['NUMERIC', 'NOTCONV', 'CENSORED', 'NOACTUAL',
      'OUTLIER', 'USER', 'SECTION_TITLE', 'ERRONEOUS_VALUE', 'BAD_VALUE'];
    const formatting = ['SCI_NOTATION', 'NOAUTODEC'];
    return isCompleteModernSummaryNumericX(options) && replicate.significantDigitsCount === 15
      && required.every(flag => commonFlags.includes(flag))
      && new Set(commonFlags).size === commonFlags.length
      && commonFlags.every(flag => required.includes(flag) || formatting.includes(flag))
      && (replicate.cellAttributes == null || (Array.isArray(replicate.cellAttributes)
        && replicate.cellAttributes.every(entry => Array.isArray(entry?.attributes)
          && entry.attributes.every(flag => formatting.includes(flag)))));
  }

  // Native mean-only writes to this unlabelled SD/N profile retain the
  // complete positive X column, including its final-row formatting.
  function isUnlabelledSummaryFormattedX(options){
    const {values, table, replicate} = options;
    if(!isCompleteModernSummaryNumericX(options) || table.rowTitlesDataSet
      || replicate.significantDigitsCount !== 7) return false;
    const flags = replicate.commonAttributes, cells = replicate.cellAttributes;
    return flags.length === 2 && flags.includes('NUMERIC') && flags.includes('NOTCONV')
      && Array.isArray(cells) && cells.length === 1
      && cells[0]?.rows === String(values.length - 1)
      && Array.isArray(cells[0].attributes) && cells[0].attributes.length === 1
      && cells[0].attributes[0] === 'SCI_NOTATION';
  }

  function isFixedSummaryRowLabelMetadata(dataFormat, valueType, flags){
    return dataFormat === 'y_sd_n' && valueType === 'string'
      && Array.isArray(flags) && flags.length === 1 && flags[0] === 'NUMERIC';
  }

  // Prism native CSV uses *offsets from the estimate* for y_high_low.
  // The corresponding independently authored PZFX uses absolute limits.
  // This projection is display-only: physicalRows always retain the original
  // source representation for provenance and byte-preserving native retention.
  function nativeTableDisplayValue(view, rowIndex, column){
    const physicalColumn = column?.physicalColumn;
    const rawRow = list(view?.physicalRows)[rowIndex];
    if(!Array.isArray(rawRow) || !Number.isInteger(physicalColumn)) return '';
    const value = rawRow[physicalColumn] ?? '';
    const role = column?.semanticRole;
    if(view?.sourceFormat !== 'prism'
      || view?.nativeCsvIntervalEncoding !== 'offsets-from-estimate'
      || view?.dataShape?.kind !== 'entered-limits'
      || (role !== 'estimate' && role !== 'upper-limit' && role !== 'lower-limit')) return value;
    const numeric = input => typeof input === 'string'
      && /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(input)
      ? Number(input) : Number.NaN;
    // Native Prism CSV can serialize a displayed 1.3 as 1.30000000000000004.
    // Only the verified source profile gets a normalized *display* value;
    // keep physicalRows verbatim for lossless transport and writeback.
    const displayNumber = number => String(Number(number.toPrecision(15)));
    if(role === 'estimate'){
      const estimate = numeric(value);
      return Number.isFinite(estimate) ? displayNumber(estimate) : value;
    }
    // The canonical table reader resolved the column owner once, rather than
    // searching all columns for every cell of a potentially large table.
    const estimateValue = Number.isInteger(column.estimatePhysicalColumn)
      ? rawRow[column.estimatePhysicalColumn] : null;
    const center = numeric(estimateValue);
    const offset = numeric(value);
    if(!Number.isFinite(center) || !Number.isFinite(offset)) return value;
    const resolved = role === 'upper-limit' ? center + offset : center - offset;
    // Display rounds binary arithmetic noise only. Original cell strings are
    // untouched, and this value must never be written back as native CSV.
    return Number.isFinite(resolved) ? displayNumber(resolved) : value;
  }

  // The archive stores elapsed clock strings, not absolute timestamps.
  // Interpret only verified metadata profiles; retain the native archive and
  // keep numeric projection separate from native source mutation authority.
  function projectNativeTemporalX({ nativeFormat, dateTimeConversion, xDataset, values,
    documentFormatVersion, prismVersion } = {}){
    if(nativeFormat !== 'timeSpan') return null;
    const conversion = xDataset?.dateTimeConversion ?? dateTimeConversion;
    const unit = conversion?.units;
    const flags = conversion?.flags;
    const legacy = documentFormatVersion === '1-2-0'
      && /^10\.1\.2(?:\.|$)/.test(String(prismVersion || ''))
      && unit === 'Hours' && Array.isArray(flags) && flags.includes('ZERO_DATE')
      && /^1601-01-01 \d{2}:\d{2}:\d{2}$/.test(String(conversion?.zeroDate || ''));
    // The 1-4-1 dataset-owned profile records its selected conversion unit,
    // including the unit selected by AUTO_UNITS, independently of CSV storage.
    const replicate = xDataset?.replicates?.[0];
    const modern = documentFormatVersion === '1-4-1'
      && xDataset?.dateTimeConversion === conversion && xDataset?.format === 'timeSpan'
      && xDataset.attributes?.includes('DS_ATTR_X') && xDataset.replicates?.length === 1
      && replicate?.['@class'] === 'DriverReplicate' && replicate.valueType === 'timespan'
      && ['Hours', 'Days'].includes(unit)
      && Array.isArray(flags) && flags.includes('ZERO_DATE')
      && new Set(flags).size === flags.length
      && flags.every(flag => ['ZERO_DATE', 'AUTO_UNITS'].includes(flag))
      && /^\d{4}-\d{2}-\d{2} 00:00:00$/.test(String(conversion.zeroDate || ''));
    const unsupported = reason => freeze({ status: 'unsupported', reason,
      sourceType: 'timeSpan', sourceUnit: String(unit || '') });
    if(!legacy && !modern) return unsupported('Unverified native timeSpan profile or elapsed-time units');
    if(xDataset?.dateTimeConversion && dateTimeConversion &&
      (dateTimeConversion.units !== unit || dateTimeConversion.zeroDate !== conversion.zeroDate
        || !Array.isArray(dateTimeConversion.flags) || dateTimeConversion.flags.length !== flags.length
        || dateTimeConversion.flags.some(flag => !flags.includes(flag)))){
      return unsupported('Conflicting native timeSpan conversion metadata');
    }
    if(!Array.isArray(values)) return unsupported('Missing native timeSpan values');
    const converted = [];
    for(const raw of values){
      if(raw == null || String(raw).trim() === ''){
        converted.push('');
        continue;
      }
      const match = /^(\d{1,5}):([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(String(raw).trim());
      if(!match) return unsupported('Invalid native timeSpan coordinate');
      const hours = Number(match[1]) + Number(match[2]) / 60 + Number(match[3]) / 3600;
      const number = unit === 'Days' ? hours / 24 : hours;
      if(!Number.isFinite(number) || !Number.isSafeInteger(Number(match[1]))) {
        return unsupported('Native timeSpan coordinate exceeds numeric precision');
      }
      converted.push(String(number));
    }
    return freeze({
      status: 'projected',
      values: converted,
      descriptor: {
        version: 1, kind: 'elapsed-time', sourceType: 'timeSpan',
        sourceStorage: 'elapsed-hh:mm:ss', sourceUnit: unit,
        viewStorage: unit === 'Days' ? 'numeric-days' : 'numeric-hours',
        axisDisplay: modern ? 'numeric' : '24-hour-clock',
        nativeProfile: 'Prism/' + documentFormatVersion,
        sourcePreserved: true, nativeWriteSupported: false
      }
    });
  }

  function isProjectedTemporalX(descriptor){
    return descriptor?.version === 1 && descriptor.kind === 'elapsed-time'
      && descriptor.sourceType === 'timeSpan' && descriptor.sourceStorage === 'elapsed-hh:mm:ss'
      && descriptor.sourcePreserved === true && descriptor.nativeWriteSupported === false
      && ((descriptor.nativeProfile === 'Prism/1-2-0' && descriptor.sourceUnit === 'Hours'
        && descriptor.viewStorage === 'numeric-hours' && descriptor.axisDisplay === '24-hour-clock')
      || (descriptor.nativeProfile === 'Prism/1-4-1' && descriptor.axisDisplay === 'numeric'
        && ((descriptor.sourceUnit === 'Days' && descriptor.viewStorage === 'numeric-days')
          || (descriptor.sourceUnit === 'Hours' && descriptor.viewStorage === 'numeric-hours'))));
  }

  // Shared XY tick semantics. An unknown descriptor is never interpreted as
  // a clock; the owning graph's ordinary numeric formatter stays authoritative.
  function formatTemporalXTick(descriptor, input){
    if(descriptor?.kind !== 'elapsed-time' || descriptor?.axisDisplay !== '24-hour-clock'
      || descriptor?.viewStorage !== 'numeric-hours') return null;
    const value = Number(input);
    if(!Number.isFinite(value) || value < 0) return null;
    const minutes = Math.round(value * 60);
    if(Math.abs(minutes / 60 - value) > 1e-8) return null;
    const wholeHours = Math.floor(minutes / 60);
    const hour = wholeHours > 24 ? wholeHours % 24 : wholeHours;
    return `${hour}:${String(minutes % 60).padStart(2, '0')}`;
  }

  function createSourceCell(input = {}){
    const flags = unique(input.flags);
    return freeze({
      schemaVersion: 1,
      transport: String(input.transport || 'prism'),
      tableUid: asId(input.tableUid),
      datasetUid: asId(input.datasetUid),
      role: String(input.role || 'unknown'),
      subcolumnIndex: Number.isSafeInteger(input.subcolumnIndex) ? input.subcolumnIndex : null,
      replicateIndex: Number.isSafeInteger(input.replicateIndex) ? input.replicateIndex : null,
      row: Number.isSafeInteger(input.row) ? input.row : null,
      physicalColumn: Number.isSafeInteger(input.physicalColumn) ? input.physicalColumn : null,
      physicalRow: Number.isSafeInteger(input.physicalRow) ? input.physicalRow : null,
      flags,
      unit: input.unit == null ? null : String(input.unit),
      provenance: input.provenance && typeof input.provenance === 'object'
        ? input.provenance : { source: 'native-table' },
      viewRow: Number.isSafeInteger(input.viewRow) ? input.viewRow : null,
      viewColumn: Number.isSafeInteger(input.viewColumn) ? input.viewColumn : null
    });
  }

  function plotIdsFromBinaryInfo(binaryInfo, count = 0){
    const records = [
      ...list(binaryInfo?.plotOccurrences),
      ...list(binaryInfo?.seriesStyles),
      ...list(binaryInfo?.seriesPlotTypes),
      ...list(binaryInfo?.seriesConnections)
    ];
    const limit = Math.max(0, Math.floor(Number(count) || 0));
    const highestIndex = records.reduce((max, item) => Number.isInteger(item?.dataSetIndex)
      ? Math.max(max, item.dataSetIndex + 1) : max, limit);
    return Array.from({ length: highestIndex }, (_unused, index) => {
      const record = records.find(item => Number.isInteger(item?.dataSetIndex)
        && item.dataSetIndex === index
        && (item.plotObjectId != null || item.plotId != null || item.objectId != null));
      return asPlotId(record?.plotObjectId ?? record?.plotId ?? record?.objectId);
    });
  }

  function resolveGraphRecordInputs(info, graphSheet){
    if(graphSheet?.graph?.['@class'] === 'MVGraph') return null;
    const dependencies = Array.isArray(graphSheet?.inputDataSets)
      ? graphSheet.inputDataSets.map(asId) : [];
    const dependencyTitles = Array.isArray(graphSheet?.inputDataSetTitles)
      ? graphSheet.inputDataSetTitles.map(normalizeDisplayText) : [];
    const graphInputs = dependencies.map((id,index) => ({id,title:dependencyTitles[index] || ''}))
      .filter(input => input.id);
    // Native record indices address active graph inputs. Some sheet metadata
    // repeats a dependency even though the binary has one active input for
    // that dataset. Resolve the index space from the native reference vector
    // and plot IDs, not the table order or the number of style records.
    let recordInputs = graphInputs;
    const firstInputs = new Map();
    for(const input of graphInputs) if(!firstInputs.has(input.id)) firstInputs.set(input.id,input);
    const uniqueInputs = [...firstInputs.values()];
    if(uniqueInputs.length !== graphInputs.length){
      const refs = info?.sourceReferences?.ids;
      const occurrences = (info?.plotOccurrences || []).filter(plot => plot.role === 'dataset'
        && Number.isInteger(plot.dataSetIndex));
      if(!Array.isArray(refs) || !occurrences.length){
        // Without native ordering evidence, repeated references are safe
        // only if every possible position owns the same dataset.
        return uniqueInputs.length === 1 ? graphInputs : null;
      }
      const uniqueRefs = [...new Set(refs)];
      const matches = vector => occurrences.every(plot => vector[plot.dataSetIndex] === plot.nativeDataSetId);
      // The binary decoder uses unique active references for its source-
      // identified records; preserve a genuine positional occurrence vector
      // when the decoded indices establish that alternative instead.
      if(uniqueRefs.length === uniqueInputs.length && matches(uniqueRefs)){
        recordInputs = uniqueInputs;
      }else if(refs.length !== graphInputs.length || !matches(refs)){
        return null;
      }
    }
    return recordInputs;
  }

  function inputRefs(sheet, binaryInfo = null){
    const plotIds = plotIdsFromBinaryInfo(binaryInfo, list(sheet?.inputDataSets).length);
    const declared = list(sheet?.inputDataSets);
    const active = binaryInfo && resolveGraphRecordInputs(binaryInfo,sheet);
    const inputs = active && active.length!==declared.length
      ? active.map(item=>declared.find(ref=>asId(ref)===item.id) ?? item.id) : declared;
    return inputs.map((ref,index)=>({
      uid:asId(ref),index,plotId:plotIds[index] ?? null,raw:ref
    }));
  }

  // MVGraph is a JSON variable-role graph, not a PCFF dataset-plot vector.
  // Record declared dependencies without inventing positional plot IDs. The
  // sheet and every variable owner are verified once the full index is built.
  function readVariableGraphReferences(sheet){
    const graph = sheet?.graph;
    if(graph?.['@class'] !== 'MVGraph') return null;
    const diagnostics = [];
    const references = [];
    const add = (value, role, path) => {
      if(typeof value !== 'string' || !value){
        diagnostics.push({ code: 'invalid-native-variable-reference', path });
        return;
      }
      references.push({ uid: value, index: references.length, role, path });
    };
    for(const [key, role] of [['xVariables','x'], ['yVariables','y']]){
      const values = graph[key];
      if(!Array.isArray(values) || !values.length){
        diagnostics.push({ code: 'missing-native-variable-axis', path: key });
        continue;
      }
      values.forEach((value,index) => add(value,role,`${key}/${index}`));
      if(new Set(values).size !== values.length){
        diagnostics.push({ code: 'duplicate-native-axis-variable', path: key });
      }
    }
    const settings = graph.gdoSettings;
    const classes = { symbols: 'BubblesFigure::Settings', lines: 'LinesFigure::Settings' };
    if(!settings || typeof settings !== 'object' || Array.isArray(settings)){
      diagnostics.push({ code: 'unverified-native-variable-settings' });
    }else{
      for(const [key, value] of Object.entries(settings)){
        if(!Object.hasOwn(classes,key) || value?.['@class'] !== classes[key]){
          diagnostics.push({ code: 'unverified-native-variable-settings', path: key });
        }
        if(!value || typeof value !== 'object') continue;
        for(const [field, variable] of Object.entries(value)){
          if(!/Variable$/.test(field)) continue;
          if(key === 'symbols' && ['colorVariable','sizeVariable'].includes(field)){
            if(variable != null && variable !== '') add(variable,
              field === 'colorVariable' ? 'color' : 'size', `gdoSettings/${key}/${field}`);
          }else{
            diagnostics.push({ code: 'unverified-native-variable-role', path: `gdoSettings/${key}/${field}` });
          }
        }
      }
    }
    if(!graph.dataSheet || typeof graph.dataSheet !== 'string'){
      diagnostics.push({ code: 'missing-native-variable-sheet' });
    }
    if(list(sheet.inputDataSets).length){
      diagnostics.push({ code: 'conflicting-native-graph-input-models' });
    }
    return { sheetUid: typeof graph.dataSheet === 'string' ? graph.dataSheet : '', references, diagnostics };
  }

  function verifyVariableGraphReferences(binding, sheetsByUid, tablesByUid, datasetsByUid){
    const diagnostics = binding.diagnostics.slice();
    const sheet = sheetsByUid.get(binding.sheetUid);
    const table = tablesByUid.get(String(sheet?.raw?.table?.uid || ''));
    if(!table || table.sheetUid !== binding.sheetUid || table.format !== 'multivariable'){
      diagnostics.push({ code: 'native-variable-table-not-verified', sheetUid: binding.sheetUid });
    }
    for(const ref of binding.references){
      const dataset = datasetsByUid.get(ref.uid);
      if(!table || !table.datasetUids.includes(ref.uid) || dataset?.metadata?.uid !== ref.uid
        || dataset.metadata['@class'] !== 'VariableDataSet' || dataset.owners.length !== 1
        || dataset.owners[0].tableUid !== table.uid || dataset.owners[0].sheetUid !== binding.sheetUid){
        diagnostics.push({ code: 'native-variable-owner-not-verified', datasetUid: ref.uid, path: ref.path });
      }
    }
    return { ...binding, tableUid: table?.uid || null,
      status: diagnostics.length ? 'unresolved' : 'verified', diagnostics };
  }

  async function buildModernIndex(options = {}){
    const document = options.document || {};
    const readJson = typeof options.readJson === 'function' ? options.readJson : async () => null;
    const readBinaryInfo = typeof options.readBinaryInfo === 'function'
      ? options.readBinaryInfo : async () => null;
    const errors = [];
    const unresolvedReferences = [];
    const sheetsByUid = new Map();
    const tablesByUid = new Map();
    const datasetsByUid = new Map();
    const datasetsByFenId = new Map();
    const graphsByUidOrLocator = new Map();
    const analysesByUid = new Map();
    const resultViewsByUid = new Map();
    const ownershipEdges = [];
    const referenceEdges = [];
    const computationEdges = [];
    const analysisRecords = new Map();
    const datasetRefs = new Map();
    const declaredDataSheetIds = declaredSheetIds(document, 'data');
    const dataSheetIds = unique([...declaredDataSheetIds, ...list(options.additionalDataSheetIds)]);
    const graphIds = declaredSheetIds(document, 'graphs');
    const analysisIds = declaredSheetIds(document, 'analyses');
    const loadedDataSheets = new Map();
    const loadedResultSheets = new Map();
    const preloadedDataSheets = options.dataSheets;
    const preloadedGraphs = options.graphs;
    const preloadedDatasetInfo = options.datasetInfo;

    const read = async (path, context = {}) => {
      try { return await readJson(path); }
      catch(error){
        errors.push(freeze({ code: 'read-failed', path, message: String(error?.message || error), ...context }));
        return null;
      }
    };
    const addDatasetRef = (uid, context) => {
      const id = String(uid || '');
      if(!id) return;
      const refs = datasetRefs.get(id) || [];
      refs.push(freeze({ ...context, datasetUid: id }));
      datasetRefs.set(id, refs);
    };
    const addSheet = (sheet, kind, path, fallbackUid = '') => {
      const uid = String(sheet?.uid || fallbackUid || '');
      if(!uid) return '';
      const existing = sheetsByUid.get(uid);
      if(existing && JSON.stringify(existing.raw) !== JSON.stringify(sheet)){
        errors.push(freeze({ code: 'duplicate-sheet-uid', uid, path }));
        return uid;
      }
      sheetsByUid.set(uid, freeze({ uid, kind, path, title: sheetTitle(document, sheet, uid), raw: sheet || {} }));
      return uid;
    };

    for(const sheetId of dataSheetIds){
      const path = `data/sheets/${sheetId}/sheet.json`;
      const sheet = preloaded(preloadedDataSheets, sheetId)
        || await read(path, { sheetUid: sheetId });
      if(!sheet) continue;
      const uid = addSheet(sheet, 'data', path, sheetId);
      loadedDataSheets.set(uid || sheetId, { sheet, kind: declaredDataSheetIds.includes(String(sheetId)) ? 'source' : 'derived' });
    }

    const registerTable = (sheet, sheetUid, kind = 'source', originAnalysisUid = '') => {
      const table = sheet?.table;
      const tableUid = String(table?.uid || '');
      if(!tableUid) return;
      const existing = tablesByUid.get(tableUid);
      if(existing){
        if(existing.sheetUid !== sheetUid || existing.kind !== kind
          || String(existing.originAnalysisUid || '') !== String(originAnalysisUid || '')
          || JSON.stringify(existing.raw) !== JSON.stringify(table)){
          errors.push(freeze({ code: 'conflicting-table-provenance', uid: tableUid, sheetUid,
            originAnalysisUid: String(originAnalysisUid || '') }));
        }
        return;
      }
      const datasetUids = list(table.dataSets).map(asId).filter(Boolean);
      const roles = [
        ...datasetUids.map(datasetUid => ({ datasetUid, role: 'source' })),
        ...(asId(table.xDataSet) ? [{ datasetUid: asId(table.xDataSet), role: 'x' }] : []),
        ...(asId(table.rowTitlesDataSet) ? [{ datasetUid: asId(table.rowTitlesDataSet), role: 'row-title' }] : [])
      ];
      tablesByUid.set(tableUid, freeze({
        uid: tableUid, sheetUid, kind, format: String(table.format || ''),
        datasetUids: unique(roles.map(item => item.datasetUid)), roles, raw: table,
        originAnalysisUid: String(originAnalysisUid || '') || null
      }));
      roles.forEach(item => {
        addDatasetRef(item.datasetUid, { ownerType: 'table', ownerId: tableUid, role: item.role });
        ownershipEdges.push(freeze({ from: item.datasetUid, to: tableUid, type: item.role,
          sheetUid, derived: kind === 'derived' }));
      });
    };
    // Register declared SOURCE data immediately.  Extra sheets discovered in
    // the ZIP may be native analysis outputs.  Their parent is not known until
    // analysis/result-sheet references have been read; registering them here
    // would permanently lose provenance and incorrectly orphan derived graphs.
    for(const [sheetUid, entry] of loadedDataSheets){
      if(entry.kind === 'source') registerTable(entry.sheet, sheetUid, 'source');
    }

    const graphSheets = new Map();
    for(const graphId of graphIds){
      const path = `graphs/${graphId}/sheet.json`;
      const graph = preloaded(preloadedGraphs, graphId)
        || await read(path, { graphUid: graphId });
      if(!graph) continue;
      const uid = String(graph.uid || graphId);
      let binaryInfo = null;
      try {
        binaryInfo = await readBinaryInfo(graph, graphId);
      } catch(error){
        errors.push(freeze({ code: 'graph-binary-read-failed', graphUid: uid,
          path: `graphs/${graphId}/data.bin`, message: String(error?.message || error) }));
      }
      const refs = inputRefs(graph, binaryInfo);
      const variableBinding = readVariableGraphReferences(graph);
      if(variableBinding){
        if(variableBinding.sheetUid) referenceEdges.push(freeze({ from: uid,
          to: variableBinding.sheetUid, type: 'graph-variable-sheet' }));
        variableBinding.references.forEach(ref => {
          addDatasetRef(ref.uid, { ownerType: 'graph', ownerId: uid,
            role: 'graph-variable', variableRole: ref.role, path: ref.path });
          referenceEdges.push(freeze({ from: uid, to: ref.uid, type: 'graph-variable',
            variableRole: ref.role, path: ref.path }));
        });
      }
      refs.forEach(ref => {
        addDatasetRef(ref.uid, { ownerType: 'graph', ownerId: uid, role: 'graph-input', index: ref.index,
          plotId: ref.plotId });
        referenceEdges.push(freeze({ from: uid, to: ref.uid, type: 'graph-input', index: ref.index,
          plotId: ref.plotId }));
      });
      const record = freeze({ uid, locator: graphId, title: sheetTitle(document, graph, uid), raw: graph, inputRefs: refs,
        binaryInfo: binaryInfo || null, ...(variableBinding ? { variableBinding } : {}) });
      graphsByUidOrLocator.set(String(graphId), record);
      graphsByUidOrLocator.set(uid, record);
      graphSheets.set(String(graphId), graph);
    }

    for(const analysisId of analysisIds){
      const sheetPath = `analyses/${analysisId}/sheet.json`;
      const parametersPath = `analyses/${analysisId}/parameters.json`;
      const resultsPath = `analyses/${analysisId}/results.json`;
      const sheet = await read(sheetPath, { analysisUid: analysisId });
      if(!sheet) continue;
      const parameters = await read(parametersPath, { analysisUid: analysisId });
      // Native calculated results remain exclusively in the opaque source archive.
      // Analysis dependencies need sheet/parameter identities, never results.json values.
      const uid = String(sheet.uid || analysisId);
      const inputSheets = list(sheet.inputSheets).map(asId).filter(Boolean);
      const refs = inputRefs(sheet);
      refs.forEach(ref => {
        addDatasetRef(ref.uid, { ownerType: 'analysis', ownerId: uid, role: 'analysis-input', index: ref.index });
        referenceEdges.push(freeze({ from: uid, to: ref.uid, type: 'analysis-input', index: ref.index }));
        computationEdges.push(freeze({ from: ref.uid, to: uid, type: 'dataset-analysis-input', index: ref.index }));
      });
      inputSheets.forEach(sheetRef => referenceEdges.push(freeze({ from: uid, to: sheetRef, type: 'analysis-sheet-input' })));
      const resultRefs = list(sheet.resultSheets);
      const resultViews = [];
      for(const ref of resultRefs){
        const resultUid = asId(ref);
        if(!resultUid) continue;
        const resultPath = `analyses/${analysisId}/result_sheets/${resultUid}.json`;
        const result = await read(resultPath, { analysisUid: uid, resultViewUid: resultUid });
        const view = freeze({ uid: resultUid, analysisUid: uid, locator: resultPath, raw: result || {}, declaration: ref });
        resultViewsByUid.set(resultUid, view);
        resultViews.push(view);
        referenceEdges.push(freeze({ from: uid, to: resultUid, type: 'analysis-result-view' }));
        const resultSheetId = asId(result?.dataSheet);
        if(resultSheetId){
          referenceEdges.push(freeze({ from: resultUid, to: resultSheetId, type: 'result-view-sheet' }));
          const resultSheetPath = `data/sheets/${resultSheetId}/sheet.json`;
          const preloadedResult = loadedDataSheets.get(resultSheetId);
          const resultSheet = preloadedResult?.sheet
            || await read(resultSheetPath, { sheetUid: resultSheetId, derivedFrom: uid });
          if(resultSheet){
            const resultSheetUid = addSheet(resultSheet, 'result', resultSheetPath, resultSheetId);
            loadedResultSheets.set(resultSheetUid || resultSheetId, resultSheet);
            // Even when preloaded as an extra ZIP member, this is a verified
            // analysis output, never an independent observed source table.
            registerTable(resultSheet, resultSheetUid || resultSheetId, 'derived', uid);
          }
        }
      }
      const resultDatasetUids = unique(resultViews.flatMap(view => {
        const resultSheetId = asId(view.raw?.dataSheet);
        const resultSheet = resultSheetId ? sheetsByUid.get(resultSheetId)?.raw : null;
        return list(resultSheet?.table?.dataSets).map(asId);
      }));
      const resultViewUids = resultViews.map(view => view.uid);
      const resultFiles = [sheetPath, parametersPath, resultsPath,
        ...resultViews.map(view => view.locator)];
      analysisRecords.set(uid, {
        uid, locator: analysisId, raw: sheet, parameters: parameters || null,
        inputSheets, inputRefs: refs, resultViews,
        analysisClass: String(sheet.analysisClass || ''),
        parameterSchema: String(parameters?.$id || ''),
        parameterContent: parameters?.content || null,
        inputDatasetUids: refs.map(ref => ref.uid).filter(Boolean),
        resultViewUids, resultDatasetUids, resultFiles,
        resultProvenance: 'opaque-native-source-only',
        observedInputHash: String(sheet.inputHash || parameters?.inputHash || '')
          || fingerprint({ inputSheets, inputDatasetUids: refs.map(ref => ref.uid) })
      });
      resultViews.forEach(view => {
        computationEdges.push(freeze({ from: uid, to: view.uid, type: 'analysis-computation-result' }));
        const resultSheetId = asId(view.raw?.dataSheet);
        if(resultSheetId) computationEdges.push(freeze({ from: view.uid, to: resultSheetId,
          type: 'result-view-derived-sheet' }));
      });
      resultDatasetUids.forEach(datasetUid => computationEdges.push(freeze({ from: uid,
        to: datasetUid, type: 'analysis-derived-dataset' })));
    }

    // Preserve unreferenced native result tables without inventing an
    // analysis parent. They remain explicitly derived/orphaned and read-only.
    for(const [sheetUid, entry] of loadedDataSheets){
      if(entry.kind === 'derived' && !tablesByUid.has(String(entry.sheet?.table?.uid || ''))){
        registerTable(entry.sheet, sheetUid, 'derived');
      }
    }

    const allDatasetUids = unique([
      ...datasetRefs.keys(),
      ...Array.from(tablesByUid.values()).flatMap(table => table.datasetUids)
    ]);
    for(const uid of allDatasetUids){
      const cached = preloaded(preloadedDatasetInfo, uid);
      const metadata = cached && typeof cached.then === 'function' ? await cached
        : (cached || await read(`data/sets/${uid}.json`, { datasetUid: uid }));
      const fenID = metadata?.fenID;
      const existingFen = Number.isInteger(fenID) ? datasetsByFenId.get(String(fenID)) : null;
      if(existingFen && existingFen !== uid){
        errors.push(freeze({ code: 'fen-id-collision', fenID, datasetUids: [existingFen, uid] }));
      }else if(Number.isInteger(fenID)){
        datasetsByFenId.set(String(fenID), uid);
      }
      const ownerEdges = ownershipEdges.filter(edge => edge.from === uid);
      datasetsByUid.set(uid, freeze({ uid, fenID: Number.isInteger(fenID) ? fenID : null,
        metadata: metadata || null, owners: ownerEdges.map(edge => freeze({
          tableUid: edge.to, sheetUid: edge.sheetUid, role: edge.type, derived: edge.derived
        })), references: (datasetRefs.get(uid) || []).slice() }));
    }
    const collidingFenIds = new Set(errors.filter(error => error.code === 'fen-id-collision')
      .map(error => error.fenID));
    for(const [locator, graph] of graphsByUidOrLocator){
      if(locator !== graph.locator) continue;
      if(graph.variableBinding){
        const variableBinding = verifyVariableGraphReferences(graph.variableBinding,
          sheetsByUid,tablesByUid,datasetsByUid);
        const resolved = freeze({ ...graph, variableBinding });
        graphsByUidOrLocator.set(locator,resolved);
        graphsByUidOrLocator.set(graph.uid,resolved);
        continue;
      }
      const info = graph.binaryInfo;
      const ids = [...new Set(info?.sourceReferences?.ids || [])];
      const binaryUids = ids.map(id => datasetsByFenId.get(String(id)));
      const plots = (info?.plotOccurrences || []).filter(plot => plot.role === 'dataset');
      const plotByIndex = new Map(plots.map(plot => [plot.dataSetIndex, plot]));
      const verifiedVector = ids.length && binaryUids.every(Boolean) && plots.length === ids.length
        && plotByIndex.size === ids.length
        && plots.every(plot => ids[plot.dataSetIndex] === plot.nativeDataSetId);
      const declaredUids = unique(graph.inputRefs.map(ref => ref.uid));
      const declaredOwners = new Set();
      const directInputs = declaredUids.every(uid => {
        const dataset = datasetsByUid.get(uid);
        for(const owner of dataset?.owners || []) declaredOwners.add(owner.tableUid);
        return Number.isInteger(dataset?.fenID) && dataset.owners.length
          && dataset.owners.every(owner => !owner.derived);
      });
      const conflict = directInputs && declaredOwners.size === 1 && (
        declaredUids.some(uid => collidingFenIds.has(datasetsByUid.get(uid).fenID))
        || (verifiedVector && (binaryUids.length !== declaredUids.length
          || binaryUids.some((uid, index) => declaredUids[index] !== uid))));
      const recover = !Object.prototype.hasOwnProperty.call(graph.raw, 'inputDataSets')
        && verifiedVector && ids.every(id => !collidingFenIds.has(id))
        && binaryUids.every(uid => {
          const owners = datasetsByUid.get(uid).owners;
          return owners.length === 1 && owners[0].role === 'source' && !owners[0].derived
            && owners[0].tableUid === datasetsByUid.get(binaryUids[0]).owners[0]?.tableUid;
        });
      if(!recover && !conflict) continue;
      const refs = recover ? binaryUids.map((uid, index) => ({
        uid, index, plotId: plotByIndex.get(index).plotObjectId,
        raw: uid
      })) : graph.inputRefs;
      if(recover){
        for(const ref of refs){
          const dataset = datasetsByUid.get(ref.uid);
          datasetsByUid.set(ref.uid, freeze({ ...dataset, references: [...dataset.references,
            { ownerType: 'graph', ownerId: graph.uid, role: 'graph-input', index: ref.index, plotId: ref.plotId }] }));
          referenceEdges.push(freeze({ from: graph.uid, to: ref.uid,
            type: 'graph-input', index: ref.index, plotId: ref.plotId }));
        }
      }
      const resolved = freeze({ ...graph, inputRefs: refs, binaryInputsRecovered: !!recover,
        inputConflict: !!conflict });
      graphsByUidOrLocator.set(locator, resolved);
      graphsByUidOrLocator.set(graph.uid, resolved);
    }
    for(const uid of datasetRefs.keys()){
      if(!datasetsByUid.has(uid)) unresolvedReferences.push(freeze({ datasetUid: uid, reason: 'dataset-metadata-missing' }));
    }

    for(const [uid, record] of analysisRecords){
      const inputMetadata = record.inputDatasetUids.map(datasetUid => datasetsByUid.get(datasetUid)?.metadata || null);
      const observedInputHash = record.observedInputHash.startsWith('fnv1a-')
        ? fingerprint({ inputDatasetUids: record.inputDatasetUids, inputMetadata })
        : record.observedInputHash;
      analysesByUid.set(uid, freeze({ ...record, observedInputHash }));
    }
    for(const [datasetUid, dataset] of datasetsByUid){
      for(const owner of dataset.owners || []){
        if(!owner.derived) continue;
        const table = tablesByUid.get(owner.tableUid);
        if(table?.originAnalysisUid){
          computationEdges.push(freeze({ from: datasetUid, to: table.originAnalysisUid,
            type: 'derived-dataset-analysis-output' }));
        }
      }
    }

    const index = {
      sourceHash: String(options.sourceHash || document.sourceHash || ''),
      parserSchemaVersion: Number(options.parserSchemaVersion || 1),
      serializerProfile: String(options.serializerProfile || 'prism-source-index-v1'),
      transport: 'prism',
      observedFormatVersion: String(document.formatVersion || ''),
      prismVersion: String(document.modifiedBy?.version || document.createdBy?.version || ''),
      datasetsByUid, datasetsByFenId, sheetsByUid, tablesByUid, graphsByUidOrLocator,
      analysesByUid, resultViewsByUid, ownershipEdges, referenceEdges, computationEdges,
      errors, unresolvedReferences
    };
    return Object.freeze(index);
  }

  function buildPzfxIndex(options = {}){
    const tablesByUid = new Map();
    const datasetsByUid = new Map();
    const datasetsByFenId = new Map();
    const graphsByUidOrLocator = new Map();
    const sheetsByUid = new Map();
    const ownershipEdges = [];
    const referenceEdges = [];
    const errors = [];
    const tableList = requireUniqueSheetIdentities(list(options.tableDescriptors),
      (descriptor, index) => [descriptor?.id, `pzfx:${index}`], 'data sheet');
    const tableById = new Map();
    tableList.forEach((descriptor, tableIndex) => {
      const tableUid = String(descriptor?.id || `pzfx:${tableIndex}`);
      const datasetEntries = list(descriptor?.dataSets || descriptor?.datasetIds).map((entry, index) => {
        const uid = asId(entry) || `${tableUid}:Y${index + 1}`;
        return { uid, fenID: Number.isInteger(entry?.fenID) ? entry.fenID : null,
          title: String(entry?.title || '') };
      });
      const sheetUid = String(descriptor?.sheetId || tableUid);
      const kind = descriptor?.derived === true ? 'derived' : 'source';
      tablesByUid.set(tableUid, freeze({ uid: tableUid, sheetUid, kind,
        datasetUids: datasetEntries.map(entry => entry.uid),
        roles: datasetEntries.map(entry => ({ datasetUid: entry.uid, role: 'source' })),
        raw: descriptor || {} }));
      sheetsByUid.set(sheetUid, freeze({ uid: sheetUid, kind, raw: descriptor || {} }));
      tableById.set(tableUid, { tableUid, sheetUid, datasetEntries });
      datasetEntries.forEach(entry => {
        const existing = datasetsByUid.get(entry.uid);
        if(existing && JSON.stringify(existing.metadata) !== JSON.stringify(entry)){
          errors.push(freeze({ code: 'duplicate-dataset-uid', uid: entry.uid, tableUid }));
          return;
        }
        const owner = freeze({ tableUid, sheetUid, role: 'source', derived: kind === 'derived' });
        ownershipEdges.push(freeze({ from: entry.uid, to: tableUid, sheetUid,
          type: 'source', derived: kind === 'derived' }));
        datasetsByUid.set(entry.uid, freeze({ uid: entry.uid, fenID: entry.fenID,
          metadata: entry, owners: [owner], references: [] }));
        if(Number.isInteger(entry.fenID)){
          const fenKey = String(entry.fenID);
          const existingFen = datasetsByFenId.get(fenKey);
          if(existingFen && existingFen !== entry.uid){
            errors.push(freeze({ code: 'fen-id-collision', fenID: entry.fenID,
              datasetUids: [existingFen, entry.uid] }));
          }else datasetsByFenId.set(fenKey, entry.uid);
        }
      });
    });
    const analysesByUid = new Map();
    const computationEdges = [];
    // Legacy FEN IDs are local to each embedded template. Resolve them into
    // canonical XML dataset identities or scoped derived identities once,
    // before resolving any graph references. No title-only association and
    // no stored analysis results are used.
    const scopeFor = info => /^pzfx-template:\d+(?=:graph:)/.exec(String(info?.sourceLocator || ''))?.[0];
    const templateLineages = new Map();
    for(const info of list(options.templateInfos)){
      const scope = scopeFor(info);
      if(scope && info.legacyLineage) templateLineages.set(scope, info.legacyLineage);
    }
    const scopedDatasets = new Map();
    for(const [scope, lineage] of templateLineages){
      const ids = new Map();
      const nativeOwners = new Map();
      for(const table of lineage.tables){
        for(const entry of table.datasets){
          if(!nativeOwners.has(entry.id)) nativeOwners.set(entry.id, []);
          nativeOwners.get(entry.id).push(table.id);
        }
      }
      const derivedTables = new Map();
      const analysisUid = id => `${scope}:analysis:${id}`;
      for(const table of lineage.tables){
        if(table.datasets.some(entry => nativeOwners.get(entry.id).length !== 1)) continue;
        const xml = tableById.get(table.id);
        if(table.analysisId === null){
          // The table's native identity, name and physical directory slots
          // independently agree with the XML primary source.
          if(!xml || tablesByUid.get(xml.tableUid)?.kind !== 'source'
            || table.name !== String(tablesByUid.get(xml.tableUid)?.raw?.title || '')
            || table.columnCount !== xml.datasetEntries.length
            || table.datasets.some(entry => !xml.datasetEntries[entry.slot])) continue;
          table.datasets.forEach(entry => ids.set(entry.id, xml.datasetEntries[entry.slot].uid));
          continue;
        }
        // Never reinterpret an XML primary table as a generated table.
        if(xml) continue;
        const tableUid = `${scope}:table:${table.fenId}`;
        const datasetUids = table.datasets.map(entry => `${scope}:dataset:${entry.id}`);
        const originAnalysisUid = analysisUid(table.analysisId);
        if(tablesByUid.has(tableUid) || sheetsByUid.has(tableUid)
          || datasetUids.some(uid => datasetsByUid.has(uid))) continue;
        derivedTables.set(table.id, tableUid);
        const roles = datasetUids.map(datasetUid => ({datasetUid, role:'derived'}));
        tablesByUid.set(tableUid, freeze({uid:tableUid,sheetUid:tableUid,kind:'derived',
          originAnalysisUid,datasetUids,roles,raw:table}));
        sheetsByUid.set(tableUid, freeze({uid:tableUid,kind:'derived',raw:table}));
        table.datasets.forEach((entry,i) => {
          const uid = datasetUids[i];
          ids.set(entry.id, uid);
          const owner = freeze({tableUid,sheetUid:tableUid,role:'derived',derived:true});
          datasetsByUid.set(uid, freeze({uid,fenID:entry.id,metadata:entry,owners:[owner],references:[]}));
          ownershipEdges.push(freeze({from:uid,to:tableUid,sheetUid:tableUid,type:'derived',derived:true}));
        });
      }
      for(const native of lineage.analyses){
        const uid = analysisUid(native.id);
        const inputDatasetUids = native.inputDatasetIds.map(id => ids.get(id));
        const resultTableUids = native.resultTableIds.map(id => derivedTables.get(id));
        if(inputDatasetUids.some(id => !id) || resultTableUids.some(id => !id)) continue;
        const resultDatasetUids = resultTableUids.flatMap(id => tablesByUid.get(id).datasetUids);
        const inputSheets = native.sourceTableIds.map(id => derivedTables.get(id) || tableById.get(id)?.sheetUid);
        if(inputSheets.some(id => !id)) continue;
        analysesByUid.set(uid, freeze({uid,title:native.title,analysisClass:native.analysisClass || null,
          inputDatasetUids,inputSheets,resultDatasetUids,resultTableUids,resultViewUids:[],
          parameters:native.parameters || null,raw:native}));
        inputDatasetUids.forEach(id => computationEdges.push(freeze({from:id,to:uid,type:'analysis-input'})));
        resultDatasetUids.forEach(id => computationEdges.push(freeze({from:uid,to:id,type:'analysis-result'})));
      }
      scopedDatasets.set(scope, ids);
    }
    list(options.templateInfos).forEach((info, graphIndex) => {
      const graphId = String(info?.sourceLocator || info?.id || `pzfx-template:${graphIndex}`);
      const association = info?.sourceAssociation || {};
      const table = tableById.get(String(association.tableId || ''));
      const positions = Array.isArray(association.columnIndices) ? association.columnIndices : null;
      const declared = list(info?.inputDataSets).map(asId).filter(Boolean);
      const legacyIds = scopedDatasets.get(scopeFor(info));
      const references = list(info?.sourceReferences?.ids);
      const resolved = legacyIds && references.length
        ? references.map(id => legacyIds.get(id) || null) : null;
      const associated = table ? (positions || table.datasetEntries.map((_, index) => index))
        .map(index => table.datasetEntries[index]?.uid || null) : [];
      // Preserve direct-table association for older templates lacking the
      // independent ownership records, but never invent a generated dataset.
      const direct = association.status === 'matched' && associated.length === references.length
        && associated.every(Boolean);
      const inputUids = declared.length ? declared : (resolved
        ? resolved.map((uid, i) => uid || (direct ? associated[i] : null))
        : associated);
      const inputConflict = !!(resolved && direct && resolved.some((uid, i) => uid && uid !== associated[i]));
      // FEN IDs belong to the template, not the XML dataset. The same
      // physical dataset may have different FEN IDs in independent templates.
      // Carry the independently resolved directory identity on the reference;
      // association fallback alone must not certify a native plot.
      const inputRefs = inputUids.map((uid, index) => ({
        uid, index, raw: references[index] ?? uid,
        ...(uid && resolved?.[index] === uid && Number.isInteger(references[index])
          ? { nativeFenId: references[index] } : {})
      }));
      inputRefs.forEach(ref => referenceEdges.push(freeze({ from: graphId, to: ref.uid,
        type: 'graph-input', index: ref.index })));
      const record = freeze({ uid: graphId, locator: graphId, raw: info,
        inputRefs, inputConflict, sourceAssociation: association });
      graphsByUidOrLocator.set(graphId, record);
    });
    return Object.freeze({
      sourceHash: String(options.sourceHash || ''), transport: 'pzfx',
      observedFormatVersion: String(options.observedFormatVersion || ''),
      prismVersion: String(options.prismVersion || ''),
      datasetsByUid, datasetsByFenId, sheetsByUid, tablesByUid, graphsByUidOrLocator,
      analysesByUid, resultViewsByUid: new Map(), ownershipEdges,
      referenceEdges, computationEdges, errors, unresolvedReferences: []
    });
  }

  // PCFF table rows may have no corresponding visible drawing, including
  // rows retained from a previous comparison family. Resolve their native
  // analysis and physical source-column identities, not the visible subset.
  // This is dependency evidence only, not permission to change presentation.
  function resolveGraphComparisonDependencies(index,graphId,info){
    const graph=index?.graphsByUidOrLocator?.get(String(graphId));
    const table=info?.comparisonTable;
    const unresolved=reason=>freeze({status:'unresolved',analysisUids:[],rows:[],reason});
    if(!graph||!info||index.transport!=='prism') return unresolved('graph-identity-unavailable');
    if(!table) return info.comparisonPresentation
      ? unresolved('comparison-table-unavailable')
      : freeze({status:'none',analysisUids:[],rows:[]});
    if(table.status!=='decoded'||!Number.isInteger(graph.raw?.fenID)
      ||table.graphFenId!==graph.raw.fenID||info.graphFenId!==graph.raw.fenID
      ||!Array.isArray(table.rows)||!table.rows.length) return unresolved('comparison-table-identity');
    const graphIds=new Set(graph.inputRefs.map(ref=>ref.uid));
    const rows=[];
    for(const row of table.rows){
      const matches=[...index.analysesByUid.values()].filter(a=>a.raw?.fenID===row.analysisFenId);
      if(matches.length!==1) return unresolved('comparison-analysis-identity');
      const analysis=matches[0];
      if(analysis.inputSheets.length!==1) return unresolved('comparison-source-identity');
      const sources=[...index.tablesByUid.values()].filter(t=>t.sheetUid===analysis.inputSheets[0]);
      const source=sources[0];
      if(sources.length!==1||source.kind!=='source'||source.format!=='column'
        ||!Array.isArray(source.raw?.dataSets)||!Array.isArray(row.sourceColumns)
        ||row.sourceColumns.length!==2) return unresolved('comparison-source-roles');
      const datasetUids=row.sourceColumns.map(i=>Number.isInteger(i)&&i>=0?asId(source.raw.dataSets[i]):null);
      if(datasetUids.some(uid=>{
        const owners=index.datasetsByUid.get(uid)?.owners||[];
        return !uid||!graphIds.has(uid)||owners.length!==1
          ||owners[0].derived||owners[0].tableUid!==source.uid;
      })||new Set(datasetUids).size!==2) return unresolved('comparison-dataset-identity');
      rows.push({rowIndex:row.rowIndex,analysisUid:analysis.uid,sourceTableUid:source.uid,datasetUids});
    }
    return freeze({status:'resolved',analysisUids:unique(rows.map(row=>row.analysisUid)),rows});
  }

  // Traverse native analysis/result-sheet ownership by UUID, never by graph
  // or table title. These are dependency facts, NOT executable analysis
  // results. A saved derived dataset must not be installed as a fresh
  // Graphitix statistical computation.
  function resolveGraphLineage(index, graphId){
    const graph = index?.graphsByUidOrLocator?.get(String(graphId)) || null;
    if(!graph) return freeze({ graphOwnerId: String(graphId || ''), status: 'unresolved',
      inputs: [], sourceTableOwners: [], analysisUids: [],
      diagnostics: [{ code: 'graph-uid-not-found' }] });

    const trace = (datasetUid, ancestors) => {
      const dataset = index.datasetsByUid?.get(datasetUid);
      if(!dataset || dataset.metadata == null) return { status: 'unresolved',
        sourceTables: [], sourceDatasets: [], analyses: [], derivedTables: [],
        reason: 'dataset-metadata-missing' };
      const ownerIds = unique((dataset.owners || []).map(owner => owner.tableUid));
      if(ownerIds.length !== 1) return { status: ownerIds.length ? 'ambiguous' : 'unresolved',
        sourceTables: [], sourceDatasets: [], analyses: [], derivedTables: [],
        reason: ownerIds.length ? 'dataset-has-multiple-table-owners' : 'dataset-has-no-table-owner' };
      const table = index.tablesByUid?.get(ownerIds[0]);
      if(!table) return { status: 'unresolved', sourceTables: [], sourceDatasets: [],
        analyses: [], derivedTables: [], reason: 'table-uid-not-found' };
      if(table.kind !== 'derived') return { status: 'source', sourceTables: [table.uid],
        sourceDatasets: [datasetUid], analyses: [], derivedTables: [], reason: '' };
      const analysisUid = String(table.originAnalysisUid || '');
      const analysis = index.analysesByUid?.get(analysisUid);
      if(!analysis || !(analysis.resultDatasetUids || []).includes(datasetUid)){
        return { status: 'unresolved', sourceTables: [], sourceDatasets: [],
          analyses: [], derivedTables: [table.uid],
          reason: 'derived-result-analysis-reference-not-verified' };
      }
      if(ancestors.has(analysisUid)) return { status: 'cycle', sourceTables: [],
        sourceDatasets: [], analyses: [analysisUid], derivedTables: [table.uid],
        reason: 'analysis-dependency-cycle' };
      const inputs = unique(analysis.inputDatasetUids);
      if(!inputs.length) return { status: 'unresolved', sourceTables: [],
        sourceDatasets: [], analyses: [analysisUid], derivedTables: [table.uid],
        reason: 'analysis-has-no-source-dataset-references' };
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(analysisUid);
      const parents = inputs.map(uid => trace(uid, nextAncestors));
      const rejected = parents.find(parent => parent.status !== 'source' && parent.status !== 'derived');
      if(rejected) return { status: rejected.status, sourceTables: [],
        sourceDatasets: [], analyses: [analysisUid, ...unique(parents.flatMap(parent => parent.analyses))],
        derivedTables: [table.uid, ...unique(parents.flatMap(parent => parent.derivedTables))],
        reason: rejected.reason };
      return { status: 'derived', sourceTables: unique(parents.flatMap(parent => parent.sourceTables)),
        sourceDatasets: unique(parents.flatMap(parent => parent.sourceDatasets)),
        analyses: unique([analysisUid, ...parents.flatMap(parent => parent.analyses)]),
        derivedTables: unique([table.uid, ...parents.flatMap(parent => parent.derivedTables)]),
        reason: '' };
    };

    const variableBinding = graph.variableBinding;
    if(variableBinding && variableBinding.status !== 'verified') return freeze({
      graphOwnerId: graph.uid, status: 'unresolved', inputs: [], sourceTableOwners: [],
      analysisUids: [], diagnostics: variableBinding.diagnostics });
    const refs = variableBinding ? variableBinding.references : (graph.inputRefs || []);
    const inputs = refs.map(ref => {
      const datasetUid = String(ref.uid || '');
      const path = trace(datasetUid, new Set());
      return freeze({ index: ref.index, plotId: asPlotId(ref.plotId),
        datasetUid: datasetUid || null, kind: path.status,
        sourceTableUids: path.sourceTables, sourceDatasetUids: path.sourceDatasets,
        analysisUids: path.analyses, derivedTableUids: path.derivedTables,
        reason: path.reason, ...(variableBinding ? { variableRole: ref.role, nativeReferencePath: ref.path } : {}),
        provenance: variableBinding && path.status === 'source' ? 'native-graph-variable-uuid'
          : path.status === 'derived'
          ? (index.transport === 'pzfx' ? 'native-analysis-result-fen-chain' : 'native-analysis-result-uuid-chain')
            : (path.status === 'source'
              ? (index.transport === 'pzfx' ? 'native-source-dataset-reference' : 'native-source-dataset-uuid')
              : 'unresolved') });
    });
    const rejected = inputs.filter(input => !['source', 'derived'].includes(input.kind));
    const sourceTableOwners = unique(inputs.flatMap(input => input.sourceTableUids));
    const analyses = unique(inputs.flatMap(input => input.analysisUids));
    const anyDerived = inputs.some(input => input.kind === 'derived');
    const anySource = inputs.some(input => input.kind === 'source');
    const status = graph.inputConflict || !inputs.length || rejected.length ? 'unresolved'
      : sourceTableOwners.length > 1 ? 'multi-source'
      : anyDerived && anySource ? 'mixed-source-derived'
      : anyDerived ? 'analysis-derived' : 'source';
    return freeze({ graphOwnerId: graph.uid, status, inputs,
      sourceTableOwners, analysisUids: analyses,
      diagnostics: graph.inputConflict ? [{ code: 'conflicting-native-dataset-references' }]
        : rejected.map(input => ({ code: input.reason || 'unresolved-graph-input',
          datasetUid: input.datasetUid, index: input.index })) });
  }

  // E1 native plot-occurrence binding. Prism's PCFF record carries BOTH a
  // zero-based graph input position and a native dataset fenID. A plot is
  // source-bound only when those two independent native references agree.
  // This is the same rule for XY, Box, Grouped, Column and Strip graphs; it
  // is intentionally not a mutable component presentation model.
  function resolveGraphPlotOccurrences(index, graphId, binaryInfo){
    const graph = index?.graphsByUidOrLocator?.get(String(graphId)) || null;
    if(graph?.variableBinding) return freeze({ graphOwnerId: graph.uid, status: 'unavailable',
      occurrences: [], diagnostics: [{ code: 'native-variable-graph-has-no-pcff-plot-vector' }] });
    const info = binaryInfo ?? graph?.binaryInfo;
    const refs = binaryInfo && graph && index.transport === 'prism'
      ? inputRefs(graph.raw, binaryInfo) : graph?.inputRefs;
    const records = info?.plotOccurrences;
    const ambiguousVector = index.transport === 'prism' && graph && info
      && !resolveGraphRecordInputs(info,graph.raw);
    if(!graph || !Array.isArray(records) || ambiguousVector) return freeze({
      graphOwnerId: String(graphId || ''), status: 'unavailable', occurrences: [],
      diagnostics: [{ code: ambiguousVector ? 'ambiguous-native-input-vector'
        : graph ? 'native-plot-vectors-undecoded' : 'graph-uid-not-found' }]
    });
    const lineage = resolveGraphLineage(index, graphId);
    const seenIds = new Set();
    const diagnostics = [];
    const occurrences = records.map((record, occurrenceIndex) => {
      const plotObjectId = Number.isInteger(record.plotObjectId) ? record.plotObjectId : null;
      const duplicateId = plotObjectId == null || seenIds.has(plotObjectId);
      if(plotObjectId != null) seenIds.add(plotObjectId);
      const input = Number.isInteger(record.dataSetIndex)
        ? refs?.[record.dataSetIndex] : null;
      const dataset = input?.uid ? index.datasetsByUid?.get(input.uid) : null;
      const expectedFen = index.transport === 'pzfx' ? input?.nativeFenId : dataset?.fenID;
      const fenMatches = Number.isInteger(expectedFen)
        && record.nativeDataSetId === expectedFen;
      const sourceLineage = record.role === 'dataset'
        ? lineage.inputs.find(item => item.datasetUid === input?.uid) : null;
      const verified = !graph.inputConflict && !duplicateId && record.role === 'dataset' && !!input
        && fenMatches && sourceLineage
        && ['source', 'derived'].includes(sourceLineage.kind)
        && (input.plotId == null || String(input.plotId) === String(plotObjectId));
      const reference = !duplicateId && record.role === 'reference';
      const status = verified ? 'native-id-verified'
        : reference ? 'native-reference-plot' : 'unresolved';
      if(status === 'unresolved') diagnostics.push({ code: duplicateId
        ? 'duplicate-or-missing-native-plot-id' : !input
          ? 'native-plot-dataset-position-unresolved' : !fenMatches
            ? 'native-plot-fen-id-conflict' : 'native-plot-source-lineage-unresolved',
      occurrenceIndex, plotObjectId });
      return freeze({
        occurrenceIndex, plotObjectId, dataSetIndex: record.dataSetIndex,
        nativeDataSetId: record.nativeDataSetId, role: record.role,
        status, datasetUid: verified ? input.uid : null,
        nativeFenId: verified ? expectedFen : null,
        sourceRole: verified ? sourceLineage.kind : null,
        upstreamSourceTables: verified ? sourceLineage.sourceTableUids : [],
        upstreamNativeAnalyses: verified ? sourceLineage.analysisUids : [],
        presentation: {
          mode: record.mode, code: record.presentationCode,
          flags: record.presentationFlags, errorCode: record.errorCode,
          drawFlags: record.drawFlags, connectLines: record.connectLines,
          symbolVisible: record.symbolVisible, shapeCode: record.shapeCode,
          ...(record.generatedCurveBand === true ? { generatedCurveBand: true } : {})
        },
        // Offsets are read-only codec evidence; never a write capability.
        nativeRecord: { offset: record.recordOffset, size: record.recordSize }
      });
    });
    return freeze({ graphOwnerId: graph.uid,
      status: diagnostics.length ? 'partial' : 'complete', occurrences, diagnostics });
  }

  function resolveGraphInputs(index, graphId){
    const graph = index?.graphsByUidOrLocator?.get(String(graphId)) || null;
    // A variable-role binding is not an ordinary graph input vector, even
    // if a malformed native sheet also contains inputDataSets.
    const refs = graph?.variableBinding ? [] : (graph?.inputRefs || []);
    const inputs = [];
    const sourceTableOwners = [];
    const sourceSheetOwners = [];
    const unknownInputIndexes = [];
    refs.forEach(ref => {
      const uid = String(ref.uid || '');
      const dataset = uid ? index.datasetsByUid.get(uid) : null;
      const datasetKnown = !!dataset && dataset.metadata != null;
      const owners = datasetKnown ? (dataset.owners || []) : [];
      const ownerTables = unique(owners.filter(owner => !owner.derived).map(owner => owner.tableUid));
      const ownerSheets = unique(owners.filter(owner => !owner.derived).map(owner => owner.sheetUid));
      const derivedTableOwners = unique(owners.filter(owner => owner.derived).map(owner => owner.tableUid));
      ownerTables.forEach(owner => { if(!sourceTableOwners.includes(owner)) sourceTableOwners.push(owner); });
      ownerSheets.forEach(owner => { if(!sourceSheetOwners.includes(owner)) sourceSheetOwners.push(owner); });
      if(!datasetKnown) unknownInputIndexes.push(ref.index);
      inputs.push(freeze({ graphOwnerId: graph.uid, plotId: asPlotId(ref.plotId), fenId: ref.nativeFenId ?? dataset?.fenID ?? null,
        datasetUid: uid || null, tableUid: ownerTables[0] || null, analysisUid: null,
        role: ownerTables.length ? 'source' : (owners.some(owner => owner.derived) ? 'derived'
          : (datasetKnown ? 'source' : 'unknown')),
        sourceEvidence: datasetKnown ? 'native-id' : 'unresolved', multiplicity: 1,
        derivedTableOwners, rawReference: ref.raw }));
    });
    const orderedDatasetUids = refs.map(ref => ref.uid || null);
    return Object.freeze({
      graphOwnerId: graph?.uid || String(graphId || ''),
      orderedDatasetUids: Object.freeze(orderedDatasetUids),
      inputs: Object.freeze(inputs),
      sourceTableOwners: Object.freeze(sourceTableOwners),
      sourceSheetOwners: Object.freeze(sourceSheetOwners),
      unknownInputIndexes: Object.freeze(unknownInputIndexes),
      status: graph?.inputConflict || !refs.length || unknownInputIndexes.length ? 'unresolved'
        : (sourceTableOwners.length > 1 ? 'multi-source' : 'resolved')
    });
  }

  function affectedByDatasetChanges(index, changedDatasetIds){
    const changes = changedDatasetIds && typeof changedDatasetIds === 'object'
      && !Array.isArray(changedDatasetIds)
      ? changedDatasetIds : { datasetIds: changedDatasetIds };
    return dependencyImpact(index, changes);
  }

  function dependencyImpact(index, changes = {}){
    const changedDatasets = new Set(unique(changes.datasetIds || changes.changedDatasetIds));
    const staleAnalyses = new Set(unique(changes.analysisIds || changes.changedAnalysisIds));
    // Modern source sheets declare both physical datasets and analysis
    // input-sheet references. Keep direct edits separate from their
    // shared-axis consequences; the caller's changed IDs are not rewritten.
    const affectedDatasets = new Set(changedDatasets);
    const changedSourceTables = new Map();
    if(index?.transport === 'prism' && changedDatasets.size){
      for(const table of index.tablesByUid?.values() || []){
        if(table.kind !== 'source' || !table.datasetUids.some(uid => changedDatasets.has(uid))) continue;
        const tables = changedSourceTables.get(table.sheetUid) || [];
        tables.push(table);
        changedSourceTables.set(table.sheetUid, tables);
        if(table.roles.some(role => role.role !== 'source' && changedDatasets.has(role.datasetUid))){
          table.datasetUids.forEach(uid => affectedDatasets.add(uid));
        }
      }
    }
    const invalidatedDatasets = new Set();
    const invalidatedResultViews = new Set();
    const invalidatedResultSheets = new Set();
    // Scientific result Y-series lineage is not the physical cache closure.
    // A materialized result table also owns X and row-title datasets. Keep
    // those identities in invalidation, without granting them graph lineage.
    const ownedResultTables = new Map();
    for(const table of index?.tablesByUid?.values() || []){
      if(table.kind !== 'derived' || !table.originAnalysisUid) continue;
      const id = String(table.originAnalysisUid);
      if(!ownedResultTables.has(id)) ownedResultTables.set(id, []);
      ownedResultTables.get(id).push(table);
    }
    let expanded = true;
    while(expanded){
      expanded = false;
      // Seeded analyses must publish their invalidated outputs before
      // searching for downstream consumers, even if no new root is found.
      for(const id of staleAnalyses){
        const analysis = index?.analysesByUid?.get(id);
        (analysis?.resultDatasetUids || []).forEach(datasetUid => invalidatedDatasets.add(String(datasetUid)));
        (analysis?.resultViewUids || []).forEach(viewUid => invalidatedResultViews.add(String(viewUid)));
        for(const table of ownedResultTables.get(id) || []){
          (table.datasetUids || []).forEach(uid => invalidatedDatasets.add(String(uid)));
          if(table.sheetUid) invalidatedResultSheets.add(String(table.sheetUid));
        }
      }
      for(const [id, analysis] of index?.analysesByUid || []){
        if(staleAnalyses.has(id)) continue;
        const inputs = analysis.inputDatasetUids || analysis.inputRefs?.map(ref => ref.uid) || [];
        const sheetDependency = (analysis.inputSheets || []).some(sheetUid => {
          if(invalidatedResultSheets.has(String(sheetUid))) return true;
          const tables = changedSourceTables.get(String(sheetUid));
          if(!tables?.length) return false;
          // Only a verified explicit Y subset on one canonical source
          // can establish independence from edits to its other columns.
          const sourceIds = new Set(tables[0].roles.filter(role => role.role === 'source').map(role => role.datasetUid));
          return !(tables.length === 1 && analysis.raw?.isAllDataAnalyzed === false
            && inputs.length > 0 && inputs.every(uid => sourceIds.has(String(uid))));
        });
        if(inputs.some(datasetUid => affectedDatasets.has(String(datasetUid)) || invalidatedDatasets.has(String(datasetUid)))
          || sheetDependency){
          staleAnalyses.add(id);
          expanded = true;
        }
      }
    }
    const graphIds = [];
    for(const [id, graph] of index?.graphsByUidOrLocator || []){
      if(id !== graph.locator) continue;
      const references = [...(graph.inputRefs || []), ...(graph.variableBinding?.references || [])];
      const variableSheet = String(graph.variableBinding?.sheetUid || '');
      if(references.some(ref => affectedDatasets.has(String(ref.uid))
        || invalidatedDatasets.has(String(ref.uid)))
        || invalidatedResultSheets.has(variableSheet)
        || (graph.variableBinding?.status !== 'verified' && changedSourceTables.has(variableSheet))) graphIds.push(id);
    }
    const analysisIds = [...staleAnalyses];
    return Object.freeze({
      graphIds: Object.freeze(graphIds), analysisIds: Object.freeze(analysisIds),
      potentiallyStaleAnalysisIds: Object.freeze(analysisIds.slice()),
      invalidatedResultViewIds: Object.freeze([...invalidatedResultViews]),
      invalidatedDatasetIds: Object.freeze([...invalidatedDatasets]),
      changedDatasetIds: Object.freeze([...changedDatasets]),
      changedAnalysisIds: Object.freeze(unique(changes.analysisIds || changes.changedAnalysisIds))
    });
  }

  // Resolve editable native data independently of any graph. A result
  // table, shared physical dataset or ambiguous sheet never acquires
  // source authority merely because an importer can display its values.
  function supportsEditableSourceFormat(tableType,dataFormat){
    return ['y_single','y_replicates'].includes(dataFormat)
      ? ['xy','parts_of_whole','grouped','column','survival'].includes(tableType)
      : !!fixedMeanSummaryFormat(dataFormat)&&['xy','grouped','column'].includes(tableType);
  }

  function resolveEditableSourceTable(index,binding){
    const table=index?.tablesByUid?.get(String(binding?.tableId||''));
    if(!table||!supportsEditableSourceFormat(binding.tableType,binding.dataFormat)||table.kind!=='source'||table.originAnalysisUid
      ||table.sheetUid!==String(binding.dataSheetId||'')
      ||table.format!==binding.tableType||table.raw?.dataFormat!==binding.dataFormat) return null;
    const ids=[...(binding.datasetIds||[]),binding.xDatasetId,binding.rowTitlesDatasetId].filter(Boolean).map(String);
    if(!ids.length||new Set(ids).size!==ids.length||ids.length!==table.datasetUids.length
      ||ids.some(id=>!table.datasetUids.includes(id))) return null;
    for(const id of ids){
      const owners=index.datasetsByUid.get(id)?.owners||[];
      if(owners.length!==1||owners[0].derived||owners[0].tableUid!==table.uid
        ||owners[0].sheetUid!==table.sheetUid) return null;
    }
    return table;
  }

  // The bounded direct XY profile admits exactly one physical Y column
  // for every native plot. Establish the association at source acceptance,
  // never from a later displayed index, label or equal-valued column.
  function bindDirectXYLegendOccurrences(binding, source, records, objects) {
    if(binding?.sourceFormat !== 'prism' || binding.prismProfile?.formatVersion !== '1-2-0'
      || binding.component !== 'line' || binding.tableType !== 'xy' || binding.dataFormat !== 'y_single'
      || binding.sourceComputation || binding.derivedTransform || binding.derivedFrequency) return null;
    const evidence = source?.sourceEvidence;
    const ids = binding.viewDatasetIds;
    const graphIds = binding.graphDatasetIds;
    const plotIds = binding.graphPlotIds;
    const cells = binding.sourceCellMap?.sourceCells;
    const projection = binding.sourceProjection;
    const count = ids?.length;
    if(!count || !Array.isArray(records) || records.length !== count || !Array.isArray(objects)
      || objects.length !== count || graphIds?.length !== count || plotIds?.length !== count
      || new Set(ids).size !== count || new Set(graphIds).size !== count || new Set(plotIds).size !== count
      || plotIds.some(id=>!id) || !ids.every(id=>graphIds.includes(id))
      || !Array.isArray(cells) || !cells.length || projection?.width !== count+1
      || projection.cells?.length !== cells.length || projection.hasRepeatedCells
      || evidence?.columnIds?.length !== count+1) return null;
    const expected = [binding.xDatasetId,...ids];
    if(!expected[0] || new Set(expected).size !== expected.length) return null;
    if(!cells.every((row,r)=>row?.length === expected.length && row.every((cell,c)=>
      cell?.tableUid === binding.tableId && cell.datasetUid === expected[c]
      && cell.role === (c === 0 ? 'x' : 'y') && cell.subcolumnIndex === 0 && cell.replicateIndex === 0
      && cell.viewRow === r && cell.viewColumn === c && cell.physicalColumn === c
      && cell.physicalRow === (r === 0 ? null : r-1)
      && projection.cells[r]?.[c] === r*expected.length+c))) return null;
    const summary = Shared.summaryData;
    const model = Shared.datasetPresentation.legendOccurrences;
    const datasets = summary.bindXYSourceDatasets(evidence,{kind:'raw',xColumns:[0],
      responseBlocks:ids.map((_,index)=>[index+1])});
    const bound = records.map(record=>{
      const index = ids.indexOf(record.sourceId);
      const graphIndex = graphIds.indexOf(record.sourceId);
      const matches = objects.filter(item=>item.dataSetIndex === graphIndex
        && String(item.plotObjectId) === record.plotObjectId && typeof item.visible === 'boolean');
      if(index < 0 || !datasets[index] || record.role !== 'dataset-series' || record.connectLines !== true
        || record.plotObjectId !== plotIds[graphIndex] || matches.length !== 1) return null;
      const next = {...record,sourceDatasetId:datasets[index].datasetId};
      return {record:next,id:model.key(datasets[index],next),visible:matches[0].visible};
    });
    if(bound.some(item=>!item?.id) || new Set(bound.map(item=>item.id)).size !== count
      || new Set(bound.map(item=>item.record.sourceId)).size !== count) return null;
    return {records:bound.map(item=>item.record),membership:model.normalize(Object.fromEntries(
      bound.filter(item=>!item.visible).map(item=>[item.id,'hidden'])))};
  }

  // A typed response block owns several physical statistic-role columns.
  // Bind the native plot only after each role has been proven against the
  // admitted source projection, independently of its displayed title.
  function bindSummaryXYPlotOwners(binding, source, records, schema, columns) {
    const projection = binding?.sourceProjection;
    const evidence = source?.sourceEvidence;
    const ids = binding?.viewDatasetIds;
    const graphIds = binding?.graphDatasetIds;
    const plotIds = binding?.graphPlotIds;
    if(binding?.sourceFormat !== 'prism' || binding.tableType !== 'xy' || binding.dataFormat !== 'y_sd_n'
      || binding.sourceComputation || binding.derivedTransform || binding.derivedFrequency
      || !schema || !['xy','xy-labelled'].includes(schema.layout)
      || !Array.isArray(ids) || !ids.length || !Array.isArray(graphIds) || !Array.isArray(plotIds)
      || !Array.isArray(records) || records.length !== ids.length
      || graphIds.length !== ids.length || plotIds.length !== graphIds.length
      || new Set(ids).size !== ids.length || new Set(graphIds).size !== graphIds.length
      || new Set(plotIds).size !== plotIds.length || plotIds.some(id=>!id)
      || !projection || projection.hasRepeatedCells || !Array.isArray(columns)
      || columns.length !== projection.width || !Array.isArray(projection.sourceColumnIds)
      || !Array.isArray(projection.cells) || !evidence) return null;
    const reader = Shared.summaryData.createSourceReader(schema);
    if(reader.blocks.length !== ids.length || reader.blockWidth !== 3 || projection.cells.length <= reader.headerRows
      || evidence.columnIds.length !== reader.width) return null;
    const checkColumn = (viewColumn,datasetUid,role,summaryRole) => {
      const candidates = columns.flatMap((column,index)=>column?.datasetUid === datasetUid
        && column.role === role && (summaryRole == null || column.summaryRole === summaryRole) ? [index] : []);
      if(candidates.length !== 1) return false;
      const physical = candidates[0];
      if(evidence.columnIds[viewColumn] !== projection.sourceColumnIds[physical]) return false;
      return projection.cells.every((row,r)=>r < reader.headerRows
        ? row[viewColumn] == null || row[viewColumn] % projection.width === physical
        : Number.isSafeInteger(row[viewColumn]) && row[viewColumn] % projection.width === physical);
    };
    if(!checkColumn(reader.xColumn,binding.xDatasetId,'x')) return null;
    const roles = fixedMeanSummaryFormat(binding.dataFormat).columnRoles;
    if(!reader.blocks.every(block=>roles.every((role,i)=>
      checkColumn(block.firstColumn+i,ids[block.dataset],'y',role)))) return null;
    const datasets = Shared.summaryData.bindXYSummarySourceDatasets(evidence,reader);
    const bound = records.map(record=>{
      const index = ids.indexOf(record.sourceId);
      const graphIndex = graphIds.indexOf(record.sourceId);
      if(index < 0 || graphIndex < 0 || !datasets[index] || record.role !== 'dataset-series'
        || record.plotObjectId !== String(plotIds[graphIndex])) return null;
      return {...record,sourceDatasetId:datasets[index].datasetId};
    });
    if(bound.some(record=>!record) || new Set(bound.map(record=>record.sourceId)).size !== ids.length) return null;
    return bound;
  }

  const api = Object.freeze({ parseNativeCsvRecords, parseNativeCsvRows, setCsvRecordCell, serializeCsvRecords, createNativeCsvCellWriter, nativeReplicateBounds, classifyFixedShapeNumericSourceEdit, parsePrismRowSelectors, readNativeSingleColumnExclusionRows,
    bindDirectXYLegendOccurrences, bindSummaryXYPlotOwners,
    planNativeSingleColumnExclusionEffect, classifyNativeSingleColumnExclusionEffect, readGroupedReplicateExclusions, planGroupedReplicateExclusions, planGroupedReplicateStructure, normalizeDisplayText, resolveEditableSourceTable, supportsEditableSourceFormat, readReplicateMetadata, sheetTitle, resolveUniqueSheet, requireUniqueSheetIdentities, declaredSheetIds, buildModernIndex, buildPzfxIndex, resolveGraphInputs, resolveGraphLineage, resolveGraphComparisonDependencies, resolveGraphPlotOccurrences,
    resolveGraphRecordInputs, plotIdsFromBinaryInfo, affectedByDatasetChanges, dependencyImpact, createSourceCell,
    describeTableDataFormat, fixedMeanSummaryFormat, isFixedMeanRoleMetadata, isFixedSummaryRowLabelMetadata, isLegacySummaryNumericXMask, isUnlabelledSummaryFormattedX, nativeTableDisplayValue, projectNativeTemporalX, isProjectedTemporalX, formatTemporalXTick });
  Shared.prismSourceModel = api;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
