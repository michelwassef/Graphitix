/* Source-preserving access to PZFX XML and embedded graph templates. */
(function(root){
  'use strict';
  const Shared = root.Shared = root.Shared || {};
  const api = Shared.pzfxTransport = Shared.pzfxTransport || {};

  // Pair parsed elements with their lexical spans. DOM supplies XML semantics;
  // spans allow edits without serializing or normalizing unrelated content.
  function indexXml(text){
    const doc = new root.DOMParser().parseFromString(text, 'application/xml');
    if(doc.getElementsByTagName('parsererror').length || !doc.documentElement){
      throw new Error('Invalid PZFX XML.');
    }
    const hasPrismProject = doc.documentElement.localName === 'GraphPadPrismFile'
      || Array.from(doc.getElementsByTagName('*')).some(node => node.localName === 'GraphPadPrismFile');
    if(!hasPrismProject){
      throw new Error('Invalid PZFX XML.');
    }
    const elements = Array.from(doc.getElementsByTagName('*'));
    const spans = new WeakMap();
    const stack = [];
    let position = 0, elementIndex = 0;
    function endOfTag(start){
      let quote = '';
      for(let i = start; i < text.length; i++){
        const char = text[i];
        if(quote){ if(char === quote) quote = ''; }
        else if(char === '"' || char === "'") quote = char;
        else if(char === '>') return i + 1;
      }
      throw new Error('Unterminated PZFX markup.');
    }
    function endOfDeclaration(start){
      let quote = '', depth = 0;
      for(let i = start; i < text.length; i++){
        if(!quote && text.startsWith('<!--', i)){
          const end = text.indexOf('-->', i + 4);
          if(end < 0) throw new Error('Unterminated PZFX declaration comment.');
          i = end + 2;
          continue;
        }
        const char = text[i];
        if(quote){ if(char === quote) quote = ''; }
        else if(char === '"' || char === "'") quote = char;
        else if(char === '[') depth++;
        else if(char === ']' && depth) depth--;
        else if(char === '>' && depth === 0) return i + 1;
      }
      throw new Error('Unterminated PZFX declaration.');
    }
    while(position < text.length){
      const start = text.indexOf('<', position);
      if(start < 0) break;
      if(text.startsWith('<!--', start) || text.startsWith('<![CDATA[', start) || text.startsWith('<?', start)){
        const marker = text.startsWith('<!--', start) ? '-->' : text.startsWith('<![CDATA[', start) ? ']]>' : '?>';
        const end = text.indexOf(marker, start + 2);
        if(end < 0) throw new Error('Unterminated PZFX markup.');
        position = end + marker.length;
        continue;
      }
      if(text.startsWith('<!', start)){
        if(stack.length || elementIndex) throw new Error('PZFX declaration is not in the document prologue.');
        position = endOfDeclaration(start + 2);
        continue;
      }
      const end = endOfTag(start + 1);
      const closing = text[start + 1] === '/';
      const name = /^<\/?([^\s/>]+)/.exec(text.slice(start, end))?.[1];
      if(!name) throw new Error('Invalid PZFX element.');
      if(closing){
        const item = stack.pop();
        if(!item || item.name !== name) throw new Error('PZFX element nesting is invalid.');
        item.span.contentEnd = start;
        item.span.end = end;
      }else{
        const element = elements[elementIndex++];
        if(!element || element.tagName !== name) throw new Error('PZFX XML and source spans disagree.');
        const selfClosing = /\/\s*>$/.test(text.slice(start, end));
        const span = { start, openEnd: end, contentEnd: selfClosing ? end : null, end: selfClosing ? end : null, selfClosing, name };
        spans.set(element, span);
        if(!selfClosing) stack.push({ name, span });
      }
      position = end;
    }
    if(stack.length || elementIndex !== elements.length) throw new Error('PZFX XML spans are incomplete.');
    return { doc, spans };
  }

  function escapeText(value){
    const text = String(value ?? '');
    if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text)) throw new Error('PZFX text contains an invalid XML character.');
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function createEditor(text){
    const source = String(text);
    const { doc, spans } = indexXml(source);
    const edits = new Map();
    function replaceContent(node, value){
      const span = spans.get(node);
      if(!span) throw new Error('PZFX element does not belong to the source.');
      if(Array.from(node.childNodes).some(child => child.nodeType !== 3 && child.nodeType !== 4)){
        throw new Error('PZFX value contains structured content that cannot be replaced safely.');
      }
      const encoded = escapeText(value);
      if(span.selfClosing){
        const open = source.slice(span.start, span.end).replace(/\/\s*>$/, '>');
        edits.set(node, { start: span.start, end: span.end, value: `${open}${encoded}</${span.name}>` });
      }else edits.set(node, { start: span.openEnd, end: span.contentEnd, value: encoded });
    }
    function appendValues(node, values){
      const span = spans.get(node);
      if(!span || span.selfClosing) throw new Error('PZFX subcolumn cannot be extended safely.');
      edits.set(node, { start: span.contentEnd, end: span.contentEnd,
        value: values.map(value => `<d>${escapeText(value)}</d>`).join('') });
    }
    function replaceChildren(node, markup){
      const span = spans.get(node);
      if (!span) throw new Error('PZFX element does not belong to the source.');
      // Markup is generated by the project-information adapter, never imported
      // HTML. Parse it before replacing the lexical content of this element.
      const namespaces = new Map();
      for (let ancestor = node; ancestor?.nodeType === 1; ancestor = ancestor.parentElement) {
        for (const attribute of Array.from(ancestor.attributes || [])) {
          if ((attribute.name === 'xmlns' || attribute.prefix === 'xmlns') && !namespaces.has(attribute.name)) {
            namespaces.set(attribute.name, attribute.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;'));
          }
        }
      }
      const declarations = Array.from(namespaces, ([name, value]) => ` ${name}="${value}"`).join('');
      const parsed = new root.DOMParser().parseFromString(`<root${declarations}>${markup}</root>`, 'application/xml');
      if (parsed.getElementsByTagName('parsererror').length) throw new Error('Invalid PZFX information text.');
      if (span.selfClosing) {
        edits.set(node, { start: span.start, end: span.end,
          value: source.slice(span.start, span.end).replace(/\/\s*>$/, '>') + markup + `</${span.name}>` });
      } else edits.set(node, { start: span.openEnd, end: span.contentEnd, value: markup });
    }
    function rewriteSubcolumn(node, rows){
      const span = spans.get(node);
      if(!span || span.selfClosing) throw new Error('PZFX subcolumn cannot be restructured safely.');
      const values = Array.from(node.children || []);
      if(values.some(value => value.localName !== 'd')) throw new Error('PZFX subcolumn contains unsupported elements.');
      if(Array.from(node.childNodes).some(child => child.nodeType !== 1 && (child.nodeType !== 3 || child.nodeValue.trim()))){
        throw new Error('PZFX subcolumn contains metadata that cannot be restructured safely.');
      }
      const first = values.length ? spans.get(values[0]).start : span.contentEnd;
      let content = source.slice(span.openEnd, first);
      for(const row of rows){
        const old = Number.isInteger(row.originalIndex) ? values[row.originalIndex] : null;
        if(!old){ content += `<d>${escapeText(row.value)}</d>`; continue; }
        const cellSpan = spans.get(old);
        let cell = source.slice(cellSpan.start, cellSpan.end);
        if(Shared.tableImport.normalizePzfxDataValue(old.textContent || '') !== String(row.value ?? '')){
          if(Array.from(old.childNodes).some(child => child.nodeType !== 3 && child.nodeType !== 4)){
            throw new Error('PZFX value contains structured content that cannot be replaced safely.');
          }
          const encoded = escapeText(row.value);
          cell = cellSpan.selfClosing
            ? `${source.slice(cellSpan.start, cellSpan.end).replace(/\/\s*>$/, '>')}${encoded}</${cellSpan.name}>`
            : source.slice(cellSpan.start, cellSpan.openEnd) + encoded + source.slice(cellSpan.contentEnd, cellSpan.end);
        }
        const next = values[row.originalIndex + 1];
        content += cell + source.slice(cellSpan.end, next ? spans.get(next).start : span.contentEnd);
      }
      edits.set(node, { start: span.openEnd, end: span.contentEnd, value: content });
    }
    function render(){
      const ordered = Array.from(edits.values()).sort((a, b) => a.start - b.start || a.end - b.end);
      let cursor = 0, result = '';
      for(const edit of ordered){
        if(edit.start < cursor) throw new Error('PZFX edits overlap.');
        result += source.slice(cursor, edit.start) + edit.value;
        cursor = edit.end;
      }
      return result + source.slice(cursor);
    }
    function markup(node){
      const span = spans.get(node);
      if (!span) throw new Error('PZFX element does not belong to the source.');
      return source.slice(span.start, span.end);
    }
    return { doc, markup, replaceContent, replaceChildren, appendValues, rewriteSubcolumn, render };
  }

  function inflateTemplate(node){
    const encoded = String(node.textContent || '').replace(/\s+/g, '');
    if(!encoded || encoded.length > 8 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)){
      throw new Error('PZFX graph template is invalid or too large.');
    }
    const binary = root.atob(encoded);
    const compressed = Uint8Array.from(binary, char => char.charCodeAt(0));
    const inflater = new root.pako.Inflate({ chunkSize: 65536 });
    const chunks = [];
    let size = 0;
    inflater.onData = chunk => {
      size += chunk.length;
      if(size > 32 * 1024 * 1024) throw new Error('PZFX graph template exceeds its size limit.');
      chunks.push(chunk);
    };
    inflater.push(compressed, true);
    if(inflater.err || !inflater.ended) throw new Error('PZFX graph template compression is invalid.');
    const output = new Uint8Array(size);
    let offset = 0;
    for(const chunk of chunks){ output.set(chunk, offset); offset += chunk.length; }
    return output;
  }

  function encodeTemplate(bytes){
    const compressed = root.pako.deflate(bytes);
    let binary = '';
    for(let offset = 0; offset < compressed.length; offset += 0x8000){
      binary += String.fromCharCode(...compressed.subarray(offset, offset + 0x8000));
    }
    return root.btoa(binary);
  }

  const MILLIS_PER_DAY = 86400000;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function parseDateDisplay(value){
    const text = String(value ?? '').trim();
    if(!text) return null;
    const named = /^(\d{1,2})[-/ ]([A-Za-z]{3,9})[-/ ](\d{2,4})$/.exec(text);
    if(named){
      const month = MONTHS.findIndex(item => item.toLowerCase() === named[2].slice(0, 3).toLowerCase());
      if(month >= 0){
        const year = Number(named[3]) < 100 ? 2000 + Number(named[3]) : Number(named[3]);
        const date = new Date(Date.UTC(year, month, Number(named[1])));
        if(date.getUTCFullYear() === year && date.getUTCMonth() === month
          && date.getUTCDate() === Number(named[1])) return date;
      }
    }
    const parsed = Date.parse(text);
    if(!Number.isFinite(parsed)) return null;
    const date = new Date(parsed);
    return Number.isFinite(date.getTime())
      ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
      : null;
  }

  function dateDisplayPattern(value){
    const text = String(value ?? '').trim();
    const named = /^(\d{1,2})([-/ ])([A-Za-z]{3,9})([-/ ])(\d{2,4})$/.exec(text);
    if(named){
      return { kind: 'named', dayWidth: named[1].length, separator: named[2],
        separator2: named[4], monthWidth: named[3].length, yearWidth: named[5].length };
    }
    const iso = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(text);
    if(iso) return { kind: 'iso', separator: iso[2], monthWidth: iso[3].length, dayWidth: iso[4].length };
    return null;
  }

  function formatDateDisplay(date, pattern){
    const day = String(date.getUTCDate()).padStart(pattern.dayWidth || 1, '0');
    const month = pattern.kind === 'named'
      ? MONTHS[date.getUTCMonth()].slice(0, pattern.monthWidth || 3)
      : String(date.getUTCMonth() + 1).padStart(pattern.monthWidth || 2, '0');
    const year = String(date.getUTCFullYear()).slice(pattern.yearWidth === 2 ? -2 : 0);
    return pattern.kind === 'named'
      ? `${day}${pattern.separator}${month}${pattern.separator2 || pattern.separator}${year}`
      : `${year}${pattern.separator}${month}${pattern.separator}${day}`;
  }

  function createAdvancedXAdapter(tableNode, sourceX, display){
    const xFormat = String(tableNode?.getAttribute('XFormat') || '').trim().toLowerCase();
    const pairs = [];
    for(let index = 0; index < Math.min(sourceX.values.length, display.values.length); index += 1){
      const numeric = Number(Shared.tableImport.normalizePzfxDataValue(sourceX.values[index]?.textContent || ''));
      const displayText = display.values[index]?.textContent || '';
      const date = xFormat === 'date' ? parseDateDisplay(displayText) : null;
      if(Number.isFinite(numeric) && date){
        pairs.push({ numeric, serial: date.getTime() / MILLIS_PER_DAY });
      }else if(Number.isFinite(numeric) && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(displayText.trim())){
        pairs.push({ numeric, displayed: Number(displayText.trim()), text: displayText.trim() });
      }
    }
    if(pairs.length < 2) return null;
    const datePairs = pairs.filter(pair => Number.isFinite(pair.serial));
    if(xFormat === 'date'){
      if(datePairs.length < 2) return null;
      const reference = datePairs.find(pair => datePairs.some(other => other.numeric !== pair.numeric));
      const second = datePairs.find(pair => pair.numeric !== reference?.numeric);
      if(!reference || !second) return null;
      const slope = (second.serial - reference.serial) / (second.numeric - reference.numeric);
      const intercept = reference.serial - slope * reference.numeric;
      if(!Number.isFinite(slope) || !Number.isFinite(intercept) || slope === 0
        || datePairs.some(pair => Math.abs((slope * pair.numeric + intercept) - pair.serial) > 1e-6)) return null;
      const pattern = dateDisplayPattern(display.values.find(cell => parseDateDisplay(cell.textContent || ''))?.textContent || '');
      if(!pattern) return null;
      return value => {
        const numeric = Number(Shared.tableImport.normalizePzfxDataValue(value));
        if(!Number.isFinite(numeric)) return String(value ?? '');
        const date = new Date(Math.round((slope * numeric + intercept) * MILLIS_PER_DAY));
        return formatDateDisplay(date, pattern);
      };
    }
    const numericPairs = pairs.filter(pair => Number.isFinite(pair.displayed));
    if(numericPairs.length < 2) return null;
    const reference = numericPairs.find(pair => numericPairs.some(other => other.numeric !== pair.numeric));
    const second = numericPairs.find(pair => pair.numeric !== reference?.numeric);
    if(!reference || !second) return null;
    const slope = (second.displayed - reference.displayed) / (second.numeric - reference.numeric);
    const intercept = reference.displayed - slope * reference.numeric;
    if(!Number.isFinite(slope) || !Number.isFinite(intercept) || slope === 0
      || numericPairs.some(pair => Math.abs((slope * pair.numeric + intercept) - pair.displayed) > 1e-7)) return null;
    const scientific = numericPairs.some(pair => /e/i.test(pair.text));
    const decimals = numericPairs.reduce((maximum, pair) => {
      const mantissa = pair.text.split(/[eE]/, 1)[0];
      const point = mantissa.indexOf('.');
      return Math.max(maximum, point < 0 ? 0 : mantissa.length - point - 1);
    }, 0);
    const roundingTolerance = 0.5 * (10 ** -decimals) + 1e-9;
    const isFormattingOnly = !scientific && numericPairs.every(pair =>
      Math.abs(Number(pair.numeric.toFixed(decimals)) - pair.displayed) <= roundingTolerance);
    return value => {
      const numeric = Number(Shared.tableImport.normalizePzfxDataValue(value));
      if(!Number.isFinite(numeric)) return String(value ?? '');
      const transformed = isFormattingOnly ? numeric : slope * numeric + intercept;
      return scientific ? transformed.toExponential(decimals) : transformed.toFixed(decimals);
    };
  }

  function open(sourceBytes){
    const input = sourceBytes instanceof Uint8Array ? sourceBytes : new Uint8Array(sourceBytes);
    const split = Shared.tableImport.extractPzfxXmlAndOpaquePayload(input);
    if(!split.hasXmlDocument) throw new Error('PZFX XML document is incomplete.');
    const editor = createEditor(split.xmlText);
    const project = Array.from(editor.doc.getElementsByTagName('*'))
      .find(node => node.localName === 'GraphPadPrismFile');
    const tables = Shared.tableImport.listPzfxTables(project, { allowEmpty: true });
    const templates = Array.from(editor.doc.getElementsByTagNameNS('*', 'Template'));
    if(templates.reduce((total, node) => total + String(node.textContent || '').replace(/\s+/g, '').length, 0) > 8 * 1024 * 1024){
      throw new Error('PZFX graph templates exceed their encoded size limit.');
    }
    const changedTemplates = new Map();
    const originalTemplates = new Map();
    let totalExpandedBytes = 0;
    const templateBytes = index => {
      if(changedTemplates.has(index)) return changedTemplates.get(index);
      if(!originalTemplates.has(index)) {
        const bytes = inflateTemplate(templates[index]);
        totalExpandedBytes += bytes.length;
        if(totalExpandedBytes > 32 * 1024 * 1024) throw new Error('PZFX graph templates exceed their expanded size limit.');
        originalTemplates.set(index, bytes);
      }
      return originalTemplates.get(index);
    };
    function graphLocator(locator){
      const match = /^pzfx-template:(\d+):graph:(\d+)$/.exec(String(locator || ''));
      if(!match) throw new Error('PZFX graph locator is invalid.');
      const templateIndex = Number(match[1]), graphIndex = Number(match[2]);
      if(!templates[templateIndex]) throw new Error('PZFX graph template is missing.');
      return { templateIndex, graphIndex };
    }
    function readGraph(locator){
      const { templateIndex, graphIndex } = graphLocator(locator);
      const graph = Shared.prismBinary.extractTemplateGraphs(templateBytes(templateIndex))[graphIndex];
      if(!graph) throw new Error('PZFX graph section is missing.');
      return graph.bytes;
    }
    function writeGraph(locator, replacement){
      const { templateIndex, graphIndex } = graphLocator(locator);
      changedTemplates.set(templateIndex, Shared.prismBinary.replaceTemplateGraph(templateBytes(templateIndex), graphIndex, replacement));
    }
    function table(id){
      const match = Shared.prismSourceModel.resolveUniqueSheet(tables, node => node.getAttribute('ID') === id);
      if(!match) throw new Error('PZFX source table identity is ambiguous.');
      return match;
    }
    const children = (node, name) => Array.from(node.children || []).filter(child => child.localName === name);
    function sourceColumns(tableNode){
      const columns = [];
      const xColumns = [];
      const advancedXColumns = [];
      children(tableNode, 'XColumn').forEach(column => xColumns.push(column));
      children(tableNode, 'XAdvancedColumn').forEach(column => advancedXColumns.push(column));
      const xKind = xColumns.some(column => children(column, 'Subcolumn').length)
        ? 'XColumn' : 'XAdvancedColumn';
      for(const kind of ['RowTitlesColumn', xKind, 'YColumn']){
        for(const column of children(tableNode, kind)){
          const title = children(column, 'Title')[0] || null;
          for(const subcolumn of children(column, 'Subcolumn')){
            const values = Array.from(subcolumn.children || []);
            if(values.some(node => node.localName !== 'd')) throw new Error('PZFX data cells use an unsupported representation.');
            columns.push({ kind, column, title, subcolumn, values });
          }
        }
      }
      const displayColumns = [];
      if(xKind === 'XColumn'){
        advancedXColumns.forEach(column => {
          const title = children(column, 'Title')[0] || null;
          for(const subcolumn of children(column, 'Subcolumn')){
            const values = Array.from(subcolumn.children || []);
            if(values.some(node => node.localName !== 'd')) throw new Error('PZFX data cells use an unsupported representation.');
            displayColumns.push({ kind: 'XAdvancedColumn', column, title, subcolumn, values });
          }
        });
      }
      Object.defineProperties(columns, {
        displayColumns: { value: displayColumns, enumerable: false },
        authoritativeXColumns: { value: columns.filter(column => column.kind === xKind), enumerable: false }
      });
      return columns;
    }
    // PZFX stores analysis definitions, not cached results. Prism recalculates
    // them from the XML source data when opened/viewed (GraphPad FAQ 643/913).
    // For both raw and entered tables, retain the original analysis template
    // and use the same source-preserving XML inverse.
    function writeTable(binding, tab){
      const entered = Shared.prismDocument?.isSummaryWritebackBinding(binding) === true;
      if(tab.dataBindings?.[0]?.computed||binding.derivedTransform||binding.derivedFrequency){
        throw new Error('Computed native data cannot be written as source observations.');
      }
      if(!Shared.prismSourceModel.supportsEditableSourceFormat(binding.tableType,binding.dataFormat)
        || (!entered && !['y_single', 'y_replicates'].includes(binding.dataFormat))){
        throw new Error('This PZFX table requires an inverse data and dependency adapter.');
      }
      const node = table(binding.tableId);
      const columns = sourceColumns(node);
      const displayColumns = Array.isArray(columns.displayColumns) ? columns.displayColumns : [];
      const matrix = tab.linkedSourceData;
      const projection = tab.dataBindings?.[0]?.projection || binding.sourceProjection;
      if(!Array.isArray(matrix) || !matrix.length || !projection || columns.length !== projection.width
        || matrix.some(row => !Array.isArray(row) || row.length !== columns.length)){
        throw new Error('PZFX source table no longer matches its imported projection.');
      }
      if (entered) {
        const format=Shared.prismSourceModel.fixedMeanSummaryFormat(binding.dataFormat);
        const yRoles=format.columnRoles;
        const datasets = children(node, 'YColumn');
        const xy = binding.tableType === 'xy';
        const numericLayout = xy
          ? node.getAttribute('TableType') === 'XY' && node.getAttribute('XFormat') === 'numbers'
            && columns.authoritativeXColumns.length === 1 && columns.authoritativeXColumns[0].kind === 'XColumn'
            && binding.xDatasetId === `${binding.tableId}:x` && !binding.rowTitlesDatasetId
          : ['OneWay', 'TwoWay'].includes(node.getAttribute('TableType')) && node.getAttribute('XFormat') === 'none';
        const allowedKinds = xy ? ['XColumn', 'YColumn'] : ['RowTitlesColumn', 'YColumn'];
        if (node.getAttribute('YFormat') !== format.xmlFormat || !numericLayout
          || datasets.length !== binding.datasetIds.length
          || datasets.some((dataset, index) => children(dataset, 'Subcolumn').length !== yRoles.length
            || binding.datasetIds[index] !== `${binding.tableId}:Y${index + 1}`)
          || columns.some(column => !allowedKinds.includes(column.kind))) {
          throw new Error('PZFX entered-summary native roles no longer match their source table.');
        }
        const roles = columns.map(column => column.kind === 'RowTitlesColumn' ? 'label'
          : column.kind === 'XColumn' ? 'x'
            : yRoles[children(column.column, 'Subcolumn').indexOf(column.subcolumn)]);
        Shared.prismDocument.validateFixedSummaryWriteback(binding, tab, roles,
          Math.max(0, ...columns.map(column => column.values.length)));
      }
      Shared.prismDocument.validateSourceViewCells(binding,tab);
      const rowCount = matrix.length - 1;
      const currentIds = projection.rowPlan?.sourceRowIds;
      const baselineIds = binding.sourceRowIds;
      const structural = Array.isArray(currentIds) && Array.isArray(baselineIds)
        && (currentIds.length !== baselineIds.length || currentIds.some((id, index) => id !== baselineIds[index]));
      if(structural && (currentIds.length !== matrix.length || currentIds[0] !== baselineIds[0] || new Set(currentIds).size !== currentIds.length
        || new Set(baselineIds).size !== baselineIds.length)) throw new Error('PZFX observation identities are invalid.');
      if(!structural && columns.some(column => column.values.length > rowCount)){
        throw new Error('PZFX observation mapping no longer matches its source table.');
      }
      const titleWrites = new Map();
      columns.forEach((column, col) => {
        const baselineTitle = binding.sourceHeader?.[col];
        const title = String(matrix[0][col] ?? '');
        if(title !== String(baselineTitle ?? '')){
          if(!column.title) throw new Error('This PZFX column has no editable title.');
          const previous = titleWrites.get(column.title);
          if(previous != null && previous !== title) throw new Error('PZFX replicate titles conflict.');
          titleWrites.set(column.title, title);
        }
        if(structural){
          const baselineRows = new Map(baselineIds.slice(1).map((id, index) => [id, index]));
          const rows = currentIds.slice(1).map((id, index) => ({ originalIndex: baselineRows.get(id), value: matrix[index + 1][col] }));
          while(rows.length && rows.at(-1).originalIndex == null && String(rows.at(-1).value ?? '') === '') rows.pop();
          editor.rewriteSubcolumn(column.subcolumn, rows);
        }else{
          column.values.forEach((cell, row) => {
            const value = String(matrix[row + 1][col] ?? '');
            if(value !== Shared.tableImport.normalizePzfxDataValue(cell.textContent || '')) {
              editor.replaceContent(cell, value);
            }
          });
          const missing = matrix.slice(column.values.length + 1).map(row => String(row[col] ?? ''));
          let last = missing.length;
          while(last && missing[last - 1] === '') last--;
          if(last){
            editor.appendValues(column.subcolumn, missing.slice(0, last));
          }
        }
      });
      const xColumns = columns.filter(column => column.kind === 'XColumn');
      if(displayColumns.length){
        displayColumns.forEach((display, displayIndex) => {
          const sourceX = xColumns[displayIndex] || xColumns[0];
          if(!sourceX || sourceX.values.length !== display.values.length){
            throw new Error('PZFX advanced X display has no matching numeric source column.');
          }
          const unchangedMirror = display.values.every((cell, index) =>
            Shared.tableImport.normalizePzfxDataValue(cell.textContent || '') ===
            Shared.tableImport.normalizePzfxDataValue(sourceX.values[index]?.textContent || ''));
          const xColumnIndex = columns.indexOf(sourceX);
          const sourceChanged = structural || sourceX.values.some((cell, index) =>
            String(matrix[index + 1]?.[xColumnIndex] ?? '') !==
            Shared.tableImport.normalizePzfxDataValue(cell.textContent || ''));
          const adapter = unchangedMirror ? null : createAdvancedXAdapter(node, sourceX, display);
          if(sourceChanged && !unchangedMirror && !adapter){
            throw new Error('Changing formatted PZFX advanced X values requires an inverse display adapter.');
          }
          if(!sourceChanged) return;
          if(structural){
            const baselineRows = new Map(baselineIds.slice(1).map((id, index) => [id, index]));
            const rows = currentIds.slice(1).map((id, index) => ({
              originalIndex: baselineRows.get(id),
              value: adapter ? adapter(matrix[index + 1][xColumnIndex]) : matrix[index + 1][xColumnIndex]
            }));
            while(rows.length && rows.at(-1).originalIndex == null && String(rows.at(-1).value ?? '') === '') rows.pop();
            editor.rewriteSubcolumn(display.subcolumn, rows);
          }else{
            display.values.forEach((cell, row) => {
              const raw = String(matrix[row + 1]?.[xColumnIndex] ?? '');
              const value = adapter ? adapter(raw) : raw;
              if(value !== Shared.tableImport.normalizePzfxDataValue(cell.textContent || '')){
                editor.replaceContent(cell, value);
              }
            });
          }
        });
      }
      for(const [title, value] of titleWrites) if(value !== title.textContent) editor.replaceContent(title, value);
    }
    function render(){
      for(const [index, bytes] of changedTemplates) editor.replaceContent(templates[index], encodeTemplate(bytes));
      const xml = typeof split.encodeXmlText === 'function'
        ? split.encodeXmlText(editor.render())
        : new TextEncoder().encode(editor.render());
      const output = new Uint8Array(xml.length + split.opaqueBytes.length);
      output.set(xml);
      output.set(split.opaqueBytes, xml.length);
      return output;
    }
    return { doc: editor.doc, markup: editor.markup, replaceContent: editor.replaceContent, replaceChildren: editor.replaceChildren, table, sourceColumns, writeTable, readGraph, writeGraph, render };
  }

  api.createEditor = createEditor;
  api.open = open;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
