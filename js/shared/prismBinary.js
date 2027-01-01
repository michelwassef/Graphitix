/* Binary-only GraphPad PCFFGRA4 reader. No DOM, no tab state, no side effects. */
(function(root){
  'use strict';
  const MAX_BINARY = 32 * 1024 * 1024;
  const MAX_PROPERTIES = 8 * 1024 * 1024;
  const MAX_RECORDS = 250000;
  const MAX_DEPTH = 64;
  const HEADER = 'PCFFGRA4';
  const SERIES_GRAPH_FAMILIES = Object.freeze({
    1: 'bar', 2: 'bar', 3: 'strip', 4: 'box', 5: 'bar', 6: 'bar', 11: 'violin'
  });
  const GRAPHICS_UNITS_PER_INCH = 600;
  const CSS_PIXELS_PER_INCH = 96;
  const decoder = encoding => new TextDecoder(encoding, { fatal: true });
  const text = (bytes, encoding = 'utf-8') => decoder(encoding).decode(bytes);
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tagName = (bytes, start, count) => String.fromCharCode(...bytes.subarray(start, start + count));
  // Typed scalar representation is shared by native readers and encoders.
  // A location is relative to the actual resolved record, never a global
  // offset copied from a fixture.
  const scalarTypes = Object.freeze({
    uint8: ['getUint8', 'setUint8', 1],
    uint16: ['getUint16', 'setUint16', 2],
    uint32: ['getUint32', 'setUint32', 4],
    int16: ['getInt16', 'setInt16', 2],
    int32: ['getInt32', 'setInt32', 4],
    float32: ['getFloat32', 'setFloat32', 4],
    float64: ['getFloat64', 'setFloat64', 8]
  });

  function nativeScalarField(record, displacement, type){
    const length = scalarTypes[type]?.[2];
    if(!record || !Number.isInteger(displacement) || displacement < 0
      || !length || displacement + length > record.size){
      throw new Error('Prism scalar field exceeds its native record.');
    }
    return {offset:record.start + displacement, type};
  }

  // Width presets shared by the graph-level reference stroke and ordinary
  // symbol outlines. Fractional presets are not the affine whole-point rule.
  function nativeStrokePreset(points){
    if(!Number.isFinite(points)) return null;
    const quarter=Math.abs(points-0.25)<0.001;
    const half=Math.abs(points-0.5)<0.001;
    const whole=Math.round(points);
    if(!quarter&&!half&&(whole<1||whole>128||Math.abs(points-whole)>0.001)) return null;
    return quarter?{points:0.25,code:7,storedValue:3}
      :half?{points:0.5,code:8,storedValue:6}
      :{points:whole,code:whole+8,storedValue:(whole+1)*6};
  }

  function readSeriesStrokeWidth(data, plot, style, kind){
    if (!plot || !style || plot.size !== 144 || ![313, 317, 321].includes(style.size)) return null;
    const line = kind === 'line';
    const code = data.getUint8(plot.start + (line ? 92 : 122));
    const mirror = data.getUint8(style.start + (line ? 145 : 153));
    const storedValue = data.getFloat32(style.start + (line ? 261 : 269), true);
    if (code < 8 || code > 136 || code !== mirror) return null;
    const points = storedValue === -3 ? (code === 8 ? 0.5 : code - 8)
      : storedValue > 6 ? storedValue / 6 - 1 : NaN;
    if (!Number.isFinite(points) || points <= 0 || points > 128) return null;
    return { encodedValue: code, points, mode: storedValue === -3 && code === 8 ? 'automatic' : 'explicit' };
  }

  function decodeNativeStrokePreset(value){
    const preset=nativeStrokePreset(value===3?0.25:value===6?0.5:value/6-1);
    return preset?.storedValue===value?preset:null;
  }

  function readNativeScalar(bytes, field){
    const spec = scalarTypes[field?.type];
    if(!spec) throw new Error('Unknown Prism numeric record type.');
    const [getter,,length] = spec;
    if(!Number.isInteger(field.offset) || field.offset < 0 || field.offset + length > bytes.length){
      throw new Error('Prism field offset is invalid.');
    }
    return view(bytes)[getter](field.offset, true);
  }

  function encodeNativeScalar(type, value){
    const spec = scalarTypes[type];
    if(!spec) throw new Error('Unknown Prism numeric record type.');
    if(!Number.isFinite(value)) throw new Error('Prism numeric field has an invalid value.');
    const [getter,setter,length] = spec;
    const bytes = new Uint8Array(length);
    const data = view(bytes);
    data[setter](0, value, true);
    const stored = data[getter](0, true);
    if(!Number.isFinite(stored) || (type.includes('int') && stored !== value)){
      throw new Error('Prism value cannot be represented in its binary field.');
    }
    return bytes;
  }


  function selectGraphForTable(table, graphs, requestedId = ''){
    const yIds = Array.isArray(table?.dataSets)
      ? table.dataSets.filter(id => typeof id === 'string' && id) : [];
    if(!yIds.length || yIds.length !== table.dataSets.length
      || new Set(yIds).size !== yIds.length){
      return null;
    }
    const allIds = new Set([ ...yIds, table?.xDataSet, table?.rowTitlesDataSet ]
      .filter(id => typeof id === 'string' && id));
    const ySet = new Set(yIds);
    // Any graph that includes a Y series from this table is relevant for
    // ambiguity detection, even if it also plots another table's data.
    const references = (Array.isArray(graphs) ? graphs : []).filter(graph =>
      Array.isArray(graph?.inputDataSets)
        && graph.inputDataSets.some(id => ySet.has(id)));
    const eligible = references.filter(graph => {
      const inputs = graph.inputDataSets;
      return inputs.length > 0
        && inputs.every(id => typeof id === 'string' && allIds.has(id))
        && inputs.some(id => ySet.has(id));
    });
    // An explicit graph choice may intentionally plot a subset of the table.
    // Implicit association requires complete coverage to avoid choosing a
    // misleading table-level view.
    if(requestedId){
      return eligible.find(graph => graph.id === requestedId) || null;
    }
    // No implicit 'first graph': a Prism table can have many graphs.
    const complete = eligible.filter(graph => yIds.every(id => graph.inputDataSets.includes(id)));
    return references.length === 1 && complete.length === 1 ? complete[0] : null;
  }

  function parseOuter(buffer){
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if(bytes.byteLength < 8 || tagName(bytes, 0, 8) !== HEADER){
      return null;
    }
    if(bytes.byteLength > MAX_BINARY){
      throw new Error('Prism graph binary exceeds size limit');
    }
    const data = view(bytes);
    const records = [];
    const parents = [];
    let position = 8;
    let recordCount = 0;
    let legacyUnclosed8003 = false;
    while(position < bytes.length){
      if(++recordCount > MAX_RECORDS){
        throw new Error('Prism graph contains too many records');
      }
      // The parser never searches for a tag in payload bytes: every offset is
      // derived from the previous record's verified, little-endian length.
      if(position + 2 > bytes.length){
        throw new Error('Truncated Prism record type');
      }
      const type = data.getUint16(position, true);
      const kind = type & 0xC000;
      if(kind === 0x4000){
        if(parents.length === 2 && parents[0] === (type & 0x3FFF) && parents[1] === 3){
          // Legacy Prism 6 closes the parent without a 0x4003 close.
          parents.pop();
          legacyUnclosed8003 = true;
        }
        if(parents.length === 0 || parents[parents.length - 1] !== (type & 0x3FFF)){
          throw new Error('Unbalanced Prism record section');
        }
        parents.pop();
        records.push({ type, offset: position, start: position + 2, size: 0, depth: parents.length });
        position += 2;
        continue;
      }
      if(position + 6 > bytes.length){
        throw new Error('Truncated Prism record length');
      }
      const size = data.getUint32(position + 2, true);
      if(size > bytes.length - position - 6){
        throw new Error('Prism record extends beyond the binary');
      }
      const record = { type, offset: position, start: position + 6, size, depth: parents.length };
      records.push(record);
      position += 6 + size;
      if(kind === 0x8000){
        if(parents.length >= MAX_DEPTH){
          throw new Error('Excessively nested Prism records');
        }
        parents.push(type & 0x3FFF);
      }
    }
    // A single unclosed 0x8003 at EOF was observed in a Prism 6 PZFX file.
    // It is accepted only as that precise legacy exception, never generically.
    if(parents.length){
      throw new Error('Unclosed Prism record section');
    }
    // Index ownership once. Consumers must follow references and containment,
    // never infer an object's role from its numeric ID or physical position.
    const nodes = new Map();
    const stack = [];
    for(const record of records){
      stack.length = record.depth;
      const parent = stack[record.depth - 1] || null;
      const node = { record, parent, children: [] };
      nodes.set(record.offset, node);
      if(parent){ nodes.get(parent.offset).children.push(record); }
      if((record.type & 0xC000) === 0x8000){ stack[record.depth] = record; }
    }
    return { bytes, records, legacyUnclosed8003, nodes };
  }

  // Structural inverse; opaque payloads retain their bytes and order. Field
  // meaning and native edit authority remain with the semantic/writer layer.
  function serializeOuter(outer){
    if(!outer || !(outer.bytes instanceof Uint8Array) || !Array.isArray(outer.records)
      || outer.records.length > MAX_RECORDS || tagName(outer.bytes, 0, 8) !== HEADER){
      throw new TypeError('A parsed Prism record stream is required');
    }
    let size = 8;
    for(const record of outer.records){
      if(!Number.isInteger(record.type) || record.type < 0 || record.type > 0xffff
        || !Number.isSafeInteger(record.size) || record.size < 0
        || !Number.isSafeInteger(record.start) || record.start < 8
        || record.size > outer.bytes.length - record.start
        || ((record.type & 0xc000) === 0x4000 && record.size !== 0)){
        throw new TypeError('Invalid Prism record span');
      }
      size += ((record.type & 0xc000) === 0x4000 ? 2 : 6 + record.size);
      if(size > MAX_BINARY) throw new Error('Prism graph binary exceeds size limit');
    }
    const result = new Uint8Array(size), output = view(result);
    result.set(new TextEncoder().encode(HEADER));
    let offset = 8;
    for(const record of outer.records){
      output.setUint16(offset, record.type, true);
      if((record.type & 0xc000) === 0x4000){ offset += 2; continue; }
      output.setUint32(offset + 2, record.size, true);
      result.set(outer.bytes.subarray(record.start, record.start + record.size), offset + 6);
      offset += 6 + record.size;
    }
    parseOuter(result);
    return result;
  }

  function parseFontTable(buffer){
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if(bytes.length < 32 || tagName(bytes, 0, 4) !== 'PCFF') return null;
    const data = view(bytes);
    const headerSize = data.getUint32(4, true), count = data.getUint32(8, true);
    const recordSize = data.getUint32(12, true), stringsOffset = data.getUint32(16, true);
    const stringsLength = data.getUint32(20, true), recordsOffset = data.getUint32(24, true);
    const recordsLength = data.getUint32(28, true);
    if(headerSize !== 32 || recordSize !== 44) return null;
    if(bytes.length > MAX_BINARY || count > MAX_RECORDS || stringsOffset !== headerSize
      || recordsOffset !== stringsOffset + stringsLength || recordsLength !== count * recordSize
      || recordsOffset + recordsLength !== bytes.length){
      throw new Error('Invalid Prism font-table bounds');
    }
    const fonts = [];
    for(let index = 0; index < count; index++){
      const offset = recordsOffset + index * recordSize;
      const nameOffset = data.getUint32(offset + 8, true), nameLength = data.getUint32(offset + 12, true);
      if(nameOffset > stringsLength || nameLength > stringsLength - nameOffset) throw new Error('Invalid Prism font-name span');
      const nameBytes = bytes.subarray(stringsOffset + nameOffset, stringsOffset + nameOffset + nameLength);
      let name = null;
      try { name = text(nameBytes); } catch(_error){ /* Retain undecoded names; never guess a code page. */ }
      fonts.push({ id: data.getUint32(offset, true), nativeCode: data.getUint32(offset + 4, true),
        name, nameOffset, nameLength, nameBytes,
        usableFamilyName: Boolean(name && !/[\u0000-\u001f\u007f]/.test(name)),
        descriptorBytes: bytes.subarray(offset, offset + recordSize) });
    }
    return { profile: 'pcff-font-table-32-44', fonts,
      stringBytes: bytes.subarray(stringsOffset, recordsOffset), recordSize };
  }

  function serializeFontTable(table){
    if(table?.profile !== 'pcff-font-table-32-44' || !Array.isArray(table.fonts)
      || !(table.stringBytes instanceof Uint8Array) || table.fonts.length > MAX_RECORDS){
      throw new TypeError('A parsed Prism font table is required');
    }
    const recordsOffset = 32 + table.stringBytes.length, recordBytes = table.fonts.length * 44;
    if(recordsOffset + recordBytes > MAX_BINARY) throw new Error('Prism font table exceeds bounds');
    const bytes = new Uint8Array(recordsOffset + recordBytes), data = view(bytes);
    bytes.set(new TextEncoder().encode('PCFF'));
    [32, table.fonts.length, 44, 32, table.stringBytes.length, recordsOffset, recordBytes]
      .forEach((number, index) => data.setUint32(4 + index * 4, number, true));
    bytes.set(table.stringBytes, 32);
    table.fonts.forEach((font, index) => {
      if(!(font.descriptorBytes instanceof Uint8Array) || font.descriptorBytes.length !== 44) throw new TypeError('Invalid native font descriptor');
      bytes.set(font.descriptorBytes, recordsOffset + index * 44);
    });
    parseFontTable(bytes);
    return bytes;
  }

  function appendFontFamilies(table, requestedFamilies){
    if(!requestedFamilies.length) return table;
    if(table?.profile !== 'pcff-font-table-32-44') throw new Error('Prism document font directory is unavailable');
    // Prism treats font ID 0 as its default-font sentinel. A same-name alias
    // with a positive ID is discarded on native Save As, so fail closed when
    // that is the only row matching a requested family.
    const positiveFonts = table.fonts.filter(font => font.id > 0 && font.usableFamilyName);
    const existing = new Set(positiveFonts.map(font => font.name));
    const zeroIdNames = new Set(table.fonts.filter(font => font.id === 0 && font.usableFamilyName)
      .map(font => font.name.toLowerCase()));
    const requested = [...new Set(requestedFamilies.map(name => String(name ?? '').trim()))];
    for (const name of requested) {
      if (!existing.has(name) && zeroIdNames.has(name.toLowerCase())) {
        throw new Error(`Prism default font '${name}' cannot be selected as an explicit text-run family.`);
      }
    }
    const additions = requested.filter(name => !existing.has(name));
    if(!additions.length) return table;
    const folded = new Set([...existing].map(name => name.toLowerCase()));
    const encoder = new TextEncoder();
    const names = additions.map(name => {
      if(!/^[A-Za-z0-9][A-Za-z0-9 ._'-]{0,30}$/.test(name) || folded.has(name.toLowerCase())){
        throw new Error('Prism requires an unambiguous plain font family name');
      }
      folded.add(name.toLowerCase());
      return encoder.encode(name);
    });
    const ids = new Set(table.fonts.map(font => font.id));
    const lastId = table.fonts.reduce((highest, font) => Math.max(highest, font.id), -1);
    if(!ids.size || ids.size !== table.fonts.length || lastId + names.length >= 0xffffffff
      || table.fonts.length + names.length > MAX_RECORDS){
      throw new Error('Prism document font directory has ambiguous or exhausted IDs');
    }
    const stringBytes = new Uint8Array(table.stringBytes.length + names.reduce((size, name) => size + name.length, 0));
    stringBytes.set(table.stringBytes);
    let nameOffset = table.stringBytes.length;
    const fonts = names.map((name, index) => {
      const descriptorBytes = new Uint8Array(44);
      const descriptor = view(descriptorBytes);
      descriptor.setUint32(0, lastId + index + 1, true);
      descriptor.setUint32(8, nameOffset, true);
      descriptor.setUint32(12, name.length, true);
      // Font metrics and emphasis come from the graph or text run. A regular
      // descriptor with default metrics lets Prism resolve the named face.
      descriptor.setUint32(32, 400, true);
      stringBytes.set(name, nameOffset);
      nameOffset += name.length;
      return { descriptorBytes };
    });
    return parseFontTable(serializeFontTable({ ...table, stringBytes, fonts: [...table.fonts, ...fonts] }));
  }

  function templateFontDirectory(outer){
    if(!outer) return [];
    return outer.records.filter(record => record.type === 0x0007 && record.size === 66
      && outer.nodes.get(record.offset)?.parent?.type === 0x8006).map(record => {
      const bytes = outer.bytes.subarray(record.start, record.start + record.size), data = view(bytes);
      const nameBytes = bytes.subarray(6, 38), zero = nameBytes.indexOf(0);
      const raw = zero < 0 ? nameBytes : nameBytes.subarray(0, zero);
      const ascii = raw.every(byte => byte >= 32 && byte < 127);
      return { id: data.getUint32(0, true), nativeCode: data.getUint16(4, true),
        name: ascii ? text(raw) : null, nameBytes: raw,
        usableFamilyName: ascii && raw.length > 0, recordOffset: record.offset,
        nameEncoding: ascii ? 'ascii' : 'unresolved-legacy-codepage' };
    });
  }

  function resolveTextFontReferences(texts, fonts){
    return texts.map(item => {
      const effective = resolveTextRunProperties(item.runs).slice(0, item.activeTextRunCount ?? item.runs.length);
      let explicitFontReference = false;
      return { objectId: item.objectId, role: item.role, runs: effective.map(run => {
        if(run.referenceMode === 'explicit-run'){ explicitFontReference = true; }
        const matches = !explicitFontReference ? []
          : fonts.filter(font => font.id === run.fontId && font.usableFamilyName);
        return { ...run, family: matches.length === 1 ? matches[0].name : null,
          status: matches.length === 1 ? 'resolved-storage-reference' : 'unresolved-font-reference' };
      }) };
    });
  }

  // Adobe Symbol encoding. Zero entries have no portable Unicode equivalent.
  const SYMBOL_UNICODE = [
    0x0020, 0x0021, 0x2200, 0x0023, 0x2203, 0x0025, 0x0026, 0x220b, 0x0028, 0x0029, 0x2217, 0x002b,
    0x002c, 0x2212, 0x002e, 0x002f, 0x0030, 0x0031, 0x0032, 0x0033, 0x0034, 0x0035, 0x0036, 0x0037,
    0x0038, 0x0039, 0x003a, 0x003b, 0x003c, 0x003d, 0x003e, 0x003f, 0x2245, 0x0391, 0x0392, 0x03a7,
    0x2206, 0x0395, 0x03a6, 0x0393, 0x0397, 0x0399, 0x03d1, 0x039a, 0x039b, 0x039c, 0x039d, 0x039f,
    0x03a0, 0x0398, 0x03a1, 0x03a3, 0x03a4, 0x03a5, 0x03c2, 0x2126, 0x039e, 0x03a8, 0x0396, 0x005b,
    0x2234, 0x005d, 0x22a5, 0x005f, 0x0000, 0x03b1, 0x03b2, 0x03c7, 0x03b4, 0x03b5, 0x03c6, 0x03b3,
    0x03b7, 0x03b9, 0x03d5, 0x03ba, 0x03bb, 0x00b5, 0x03bd, 0x03bf, 0x03c0, 0x03b8, 0x03c1, 0x03c3,
    0x03c4, 0x03c5, 0x03d6, 0x03c9, 0x03be, 0x03c8, 0x03b6, 0x007b, 0x007c, 0x007d, 0x223c, 0x0000,
    0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
    0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
    0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x20ac, 0x03d2, 0x2032, 0x2264,
    0x2044, 0x221e, 0x0192, 0x2663, 0x2666, 0x2665, 0x2660, 0x2194, 0x2190, 0x2191, 0x2192, 0x2193,
    0x00b0, 0x00b1, 0x2033, 0x2265, 0x00d7, 0x221d, 0x2202, 0x2022, 0x00f7, 0x2260, 0x2261, 0x2248,
    0x2026, 0x0000, 0x0000, 0x21b5, 0x2135, 0x2111, 0x211c, 0x2118, 0x2297, 0x2295, 0x2205, 0x2229,
    0x222a, 0x2283, 0x2287, 0x2284, 0x2282, 0x2286, 0x2208, 0x2209, 0x2220, 0x2207, 0x0000, 0x0000,
    0x0000, 0x220f, 0x221a, 0x22c5, 0x00ac, 0x2227, 0x2228, 0x21d4, 0x21d0, 0x21d1, 0x21d2, 0x21d3,
    0x25ca, 0x2329, 0x0000, 0x0000, 0x0000, 0x2211, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
    0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x232a, 0x222b, 0x2320, 0x0000, 0x2321,
  ];

  function projectTextRunOffsets(item, runs){
    if(item.codePage !== 65001 || !runs.length) return runs;
    // Explicit UTF-8 records store run starts in bytes, not JS string units.
    // Build the boundary map once and never project a split code point.
    const boundaries = new Map([[0, 0]]);
    let byteOffset = 0, stringOffset = 0;
    const encoder = new TextEncoder();
    for(const character of item.value){
      byteOffset += encoder.encode(character).length;
      stringOffset += character.length;
      boundaries.set(byteOffset, stringOffset);
    }
    if(byteOffset !== item.recordSize || runs.some(run => !boundaries.has(run.start))) return [];
    return runs.map(run => ({ ...run, start: boundaries.get(run.start) }));
  }

  function projectSymbolText(value, nativeRuns, encoding = {}){
    const runs = projectTextRunOffsets({ ...encoding, value }, nativeRuns);
    let displayValue = value;
    const displayRuns = runs.map((run, index) => {
      if(run.status !== 'resolved-storage-reference' || run.family?.trim().toLowerCase() !== 'symbol') return run;
      const start = run.start, end = runs[index + 1]?.start ?? value.length;
      if(!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > value.length) return run;
      let unsupported = false;
      const converted = value.slice(start, end).replace(/[\x20-\xff\uf020-\uf0ff]/g, char => {
        const unit = char.charCodeAt(0);
        const mapped = SYMBOL_UNICODE[(unit >= 0xf020 ? unit - 0xf000 : unit) - 0x20];
        if(!mapped){ unsupported = true; return char; }
        return String.fromCharCode(mapped);
      });
      if(unsupported) return run;
      // One UTF-16 code unit per input unit preserves native rich-text offsets.
      displayValue = displayValue.slice(0, start) + converted + displayValue.slice(end);
      return { ...run, family: null };
    });
    return { displayValue, displayRuns };
  }

  function extractAxisFontReferences(outer, fonts){
    const segments = axisSegmentsByRole(outer);
    if(!segments) return [];
    const data = view(outer.bytes);
    return [['x',0],['primaryY',3],['secondaryY',6]].flatMap(([axis,index]) => {
      const segment = segments.get(index);
      if(!segment || segment.size < 46) return [];
      const fontId = data.getUint32(segment.start + 34, true);
      const matches = fonts.filter(font => font.id === fontId && font.usableFamilyName);
      return [{ axis, fontId, family: matches.length === 1 ? matches[0].name : null,
        recordOffset: segment.offset, payloadOffset: segment.start + 34,
        encoding: 'u32-le', byteWidth: 4,
        status: matches.length === 1 ? 'resolved-storage-reference' : 'unresolved-font-reference' }];
    });
  }

  function childrenOf(outer, record){
    return outer.nodes.get(record.offset)?.children || [];
  }

  function graphChildren(outer){
    const sections = outer.records.filter(record => record.type === 0x8012 && record.depth === 1);
    return sections.length === 1 ? childrenOf(outer, sections[0]) : [];
  }

  // Decode every native comparison identity, independently of drawing
  // visibility. A table row can survive without a currently visible bracket.
  // Never interpret its numerical cache as an executable statistical result.
  function extractComparisonTable(outer){
    const records = graphChildren(outer).filter(record => record.type === 0x200f);
    if(!records.length) return null;
    if(records.length !== 1) return { status: 'unresolved' };
    const record = records[0], data = view(outer.bytes), start = record.start;
    const u32 = offset => data.getUint32(start + offset, true);
    if(record.size < 40 || u32(0) !== 24 || u32(20) !== 56 || u32(24) !== 16){
      return { status: 'unresolved' };
    }
    const graphFenId = u32(4), count = u32(8), stringBytes = u32(28);
    const rowsOffset = 24 + u32(32);
    if(!count || count > MAX_RECORDS || rowsOffset !== 40 + stringBytes
      || u32(36) !== count * 56 || rowsOffset + count * 56 !== record.size
      || stringBytes < 8) return { status: 'unresolved' };
    const stringCount = u32(40), stringHeader = u32(44);
    if(stringCount > count || stringHeader !== 8 + stringCount * 8
      || stringHeader > stringBytes) return { status: 'unresolved' };
    const labels = [];
    for(let i = 0; i < stringCount; i++){
      const offset = u32(48 + i * 8), length = u32(52 + i * 8);
      const labelStart = 40 + stringHeader + offset;
      if(!length || labelStart + length >= rowsOffset
        || outer.bytes[start + labelStart + length] !== 0) return { status: 'unresolved' };
      try{ labels.push(text(outer.bytes.subarray(start + labelStart, start + labelStart + length))); }
      catch(error){ return { status: 'unresolved' }; }
    }
    const rows = Array.from({length:count}, (_, rowIndex) => {
      const offset=rowsOffset+rowIndex*56;
      return {rowIndex,analysisFenId:u32(offset),
        sourceColumns:[u32(offset+4),u32(offset+8)],
        label:labels[u32(offset+16)] ?? null};
    });
    if(rows.some(row=>row.label===null||row.sourceColumns[0]===row.sourceColumns[1])){
      return {status:'unresolved'};
    }
    return {status:'decoded',graphFenId,rows};
  }

  // Presentation is a stricter, separate projection. Require the proven
  // drawing layout, mirrored row identity and supported label mode.
  function extractComparisonPresentation(outer, objects = extractGraphObjectTree(outer).objects,
    table = extractComparisonTable(outer)){
    if(!table||table.status!=='decoded') return table;
    const data=view(outer.bytes),count=table.rows.length;
    const pairs = [];
    const seen = new Set();
    for(const object of objects.filter(item => item.kindCode === 3)){
      const parent = outer.nodes.get(object.recordOffset).record;
      const children = childrenOf(outer, parent);
      const layout = children.filter(child => child.type === 0x00db && [218, 286].includes(child.size));
      const shape = children.filter(child => child.type === 0x80d8 && child.size === 32);
      if(layout.length !== 1 || shape.length !== 1 || data.getUint16(parent.start + 28, true) !== 0){
        return { status: 'unresolved' };
      }
      const l = layout[0].start, s = shape[0].start;
      const row = data.getUint32(l + 158, true);
      const refs = childrenOf(outer, shape[0]).filter(child => child.type === 0x2010 && child.size === 4);
      const vertices = childrenOf(outer, shape[0]).filter(child => child.type === 0x00d9 && child.size === 20);
      const layoutVersion = layout[0].size === 218 ? 12 : 13;
      if(row >= count || seen.has(row) || data.getUint32(l, true) !== layoutVersion
        || data.getUint32(l + 150, true) !== 2 || data.getUint32(s, true) !== 2
        || data.getUint32(l + 4, true) !== data.getUint32(s + 4, true)
        || data.getUint32(s + 24, true) !== 3 || vertices.length !== 3
        || refs.length !== 1 || data.getUint32(refs[0].start, true) !== row
        || Array.from({length: 12}, (_, i) => i).some(i =>
          data.getInt16(parent.start + 2 + i * 2, true) !== data.getInt32(l + 162 + i * 4, true))){
        return { status: 'unresolved' };
      }
      seen.add(row);
      const native=table.rows[row];
      const label=native.label;
      if(label == null || !/^(?:ns|[*\u2731]{1,4})$/i.test(label)){
        return { status: 'unresolved' };
      }
      pairs.push({ analysisFenId:native.analysisFenId, sourceColumns:native.sourceColumns.slice() });
    }
    if(!pairs.length) return { status: 'unresolved' };
    return { status: 'decoded', graphFenId:table.graphFenId, labelMode: 'stars', pairs };
  }

  function extractGraphObjectTree(outer){
    const bytes = outer?.bytes;
    if(!(bytes instanceof Uint8Array)) return { objects: [], diagnostics: [{ code: 'invalid-binary' }] };
    const data = view(bytes);
    const graphRoots = outer.records.filter(record => record.type === 0x8012 && record.depth === 1);
    const graphRootFor = record => {
      let node = outer.nodes.get(record.offset);
      while(node?.parent){
        if(node.parent.type === 0x8012 && node.parent.depth === 1) return node.parent;
        node = outer.nodes.get(node.parent.offset);
      }
      return null;
    };
    const objects = [];
    const diagnostics = [];
    const tuple = (start, reader) => Array.from({ length: 3 }, (_, rectIndex) =>
      Array.from({ length: 4 }, (_, valueIndex) => reader(start + 2 + rectIndex * 8 + valueIndex * 2)));
    for(const root of graphRoots){
      const parents = outer.records.filter(record => record.type === 0x8020 && record.size === 30
        && graphRootFor(record)?.offset === root.offset);
      for(const parent of parents){
        const directChildren = childrenOf(outer, parent);
        const children = directChildren.filter(record => record.type === 0x00DB);
        // Preserve *direct* native references with their record offsets. The
        // semantic layer will join these to source-index plot occurrences;
        // this decoder must not infer role from order, kind code, or labels.
        const embeddedPlots = directChildren.filter(record => record.type === 0x8028 && record.size === 144)
          .map(record => ({ recordOffset: record.offset,
            nativePlotObjectId: data.getUint16(record.start, true),
            nativeDataSetId: data.getUint16(record.start + 4, true) }));
        const nativeReferences = directChildren.filter(record => record.type === 0x002F)
          .map(record => ({ recordOffset: record.offset, size: record.size,
            targetNativeObjectId: record.size === 2 ? data.getUint16(record.start, true) : null,
            words: record.size === 6 ? [0, 2, 4].map(offset => data.getUint16(record.start + offset, true)) : null }));
        const parentKind = data.getUint16(parent.start, true);
        const parentFlags = data.getUint16(parent.start + 28, true);
        const object = {
          graphOffset: root.offset,
          recordOffset: parent.offset,
          type: '0x8020',
          kindCode: parentKind,
          flags: parentFlags,
          childCount: children.length,
          embeddedPlots, nativeReferences,
          profile: null,
          rectTuple: null,
          mirror: null,
          diagnostics: []
        };
        if(children.length !== 1){
          object.profile = children.length === 0 ? 'missing-child' : 'duplicate-child';
          object.diagnostics.push({ code: object.profile });
          diagnostics.push({ code: object.profile, recordOffset: parent.offset });
          objects.push(object);
          continue;
        }
        const child = children[0];
        const childBytes = bytes.slice(child.start, child.start + child.size);
        object.child = { type: '0x00DB', recordOffset: child.offset, size: child.size,
          rawPayload: childBytes };
        if(child.size === 210 || child.size === 286){
          object.profile = child.size === 210 ? 'expanded-210' : 'expanded-286';
          object.rectTuple = tuple(parent.start, offset => data.getInt16(offset, true));
          object.geometry = null;
          const expandedTuple = Array.from({ length: 3 }, (_, rectIndex) =>
            Array.from({ length: 4 }, (_, valueIndex) =>
              data.getInt32(child.start + 162 + rectIndex * 16 + valueIndex * 4, true)));
          const stateMirror = data.getUint16(child.start + 36, true);
          const coordinateMatch = object.rectTuple.every((rect, rectIndex) =>
            rect.every((value, valueIndex) => expandedTuple[rectIndex][valueIndex] === value));
          const stateMatch = stateMirror === parentFlags;
          object.mirror = { rectTuple: expandedTuple, flags: stateMirror,
            coordinateMatch, stateMatch };
          if(coordinateMatch && stateMatch){
            object.geometry = { rectTuple: object.rectTuple, unit: 'unknown-native-integers' };
          }else{
            object.diagnostics.push({ code: !coordinateMatch ? 'coordinate-mirror-mismatch' : 'state-mirror-mismatch' });
            diagnostics.push({ code: object.diagnostics.at(-1).code, recordOffset: parent.offset,
              childOffset: child.offset });
          }
        }else if(child.size === 12 || child.size === 150){
          object.profile = child.size === 12 ? 'short-12' : 'short-150';
          object.geometry = null;
          object.diagnostics.push({ code: 'legacy-short-profile' });
        }else{
          object.profile = 'unsupported-child-profile';
          object.geometry = null;
          object.diagnostics.push({ code: 'unsupported-child-profile', size: child.size });
          diagnostics.push({ code: 'unsupported-child-profile', recordOffset: parent.offset,
            childOffset: child.offset, size: child.size });
        }
        objects.push(object);
      }
    }
    return { objects, diagnostics };
  }

  function parseTextStyle(bytes, rec){
    if(!(bytes instanceof Uint8Array) || !rec || ![0x002D, 0x102D].includes(rec.type)
      || !Number.isInteger(rec.start) || rec.start < 0 || !Number.isInteger(rec.size)
      || rec.size < 8 || rec.size > bytes.length - rec.start){
      return null;
    }
    const data = view(bytes);
    const start = rec.start;
    const runCount = data.getUint16(start, true);
    const count = data.getUint16(start + 2, true);
    if(runCount < 1 || data.getUint32(start + 4, true) !== 0 || rec.size < 8 + count * 6){
      return null;
    }
    const values = new Map();
    for(let index = 0; index < count; index += 1){
      const offset = start + 8 + index * 6;
      const key = data.getUint16(offset, true);
      if(values.has(key)){
        return null;
      }
      values.set(key, data.getUint32(offset + 2, true));
    }
    // Subsequent runs are [property count, start character, properties...].
    // Retain them separately; a mixed font must not erase the text itself.
    const runs = [{ start: 0, properties: values }];
    let position = 8 + count * 6;
    for(let index = 1; index < runCount; index += 1){
      if(position + 6 > rec.size){ return null; }
      const properties = data.getUint16(start + position, true);
      const character = data.getUint32(start + position + 2, true);
      position += 6;
      if(character <= runs[runs.length - 1].start || position + properties * 6 > rec.size){ return null; }
      const overrides = new Map();
      for(let j = 0; j < properties; j += 1){
        const key = data.getUint16(start + position, true);
        if(overrides.has(key)){ return null; }
        overrides.set(key, data.getUint32(start + position + 2, true));
        position += 6;
      }
      runs.push({ start: character, properties: overrides });
    }
    if(position !== rec.size){ return null; }
    return { runs };
  }

  function serializeTextStyle(style){
    if(!Array.isArray(style?.runs) || !style.runs.length || style.runs.length > 0xffff){
      throw new TypeError('A parsed Prism text style is required');
    }
    let length = 2, prior = -1;
    for(const run of style.runs){
      if(!Number.isInteger(run.start) || run.start < 0 || run.start > 0xffffffff
        || run.start <= prior || (prior === -1 && run.start !== 0)
        || !(run.properties instanceof Map) || run.properties.size > 0xffff){
        throw new TypeError('Invalid Prism text run');
      }
      prior = run.start; length += 6 + run.properties.size * 6;
      for(const [key, value] of run.properties){
        if(!Number.isInteger(key) || key < 0 || key > 0xffff
          || !Number.isInteger(value) || value < 0 || value > 0xffffffff){
          throw new TypeError('Invalid Prism text property');
        }
      }
    }
    if(length > MAX_BINARY) throw new Error('Prism text style exceeds bounds');
    const bytes = new Uint8Array(length), data = view(bytes);
    data.setUint16(0, style.runs.length, true); let position = 2;
    for(const run of style.runs){
      data.setUint16(position, run.properties.size, true);
      data.setUint32(position + 2, run.start, true); position += 6;
      for(const [key, value] of run.properties){
        data.setUint16(position, key, true); data.setUint32(position + 2, value, true); position += 6;
      }
    }
    return bytes;
  }

  function resolveTextRunProperties(runs){
    let previous = { fontId: 0, fontSize: null, fontSizeSource: 'unknown', bold: false, italic: false,
      weightCode: 0, script: 'normal', scriptCode: 0, color: null, colorSource: 'unknown' };
    return runs.map((run, index) => {
      const properties = run.properties;
      const has = key => Object.hasOwn(properties, key);
      const current = { ...previous, start: run.start,
        referenceMode: has(0) ? 'explicit-run' : index ? 'inherited-run' : 'default-zero-candidate' };
      if(has(0)) current.fontId = properties[0];
      // Inheritance operates on the semantic size, not on a merged dictionary
      // of old/new wire keys: a later integer-only run overrides an inherited
      // millipoint size. Within one run, property 9 is authoritative.
      if(has(9) || has(1)){
        const size = has(9) ? properties[9] / 1000 : properties[1];
        current.fontSize = Number.isFinite(size) && size > 0 && size <= 128 ? size : null;
        current.fontSizeSource = has(9) ? 'millipoints' : 'legacy-integer-points';
      }
      if(has(2)){
        const weight = properties[2]; current.weightCode = weight;
        current.bold = Number.isInteger(weight) && weight >= 0 && weight <= 3 ? (weight & 1) !== 0 : null;
        current.italic = Number.isInteger(weight) && weight >= 0 && weight <= 3 ? (weight & 2) !== 0 : null;
      }
      if(has(7)){
        current.scriptCode = properties[7];
        current.script = ({0:'normal',1:'superscript',4294967295:'subscript'})[properties[7]] || 'unknown';
      }
      if(has(8) || has(4)){
        const packed = has(8) ? properties[8] : properties[4];
        current.colorSource = has(8) ? 'rgba8' : 'legacy-colorref';
        current.color = has(8) || (packed >>> 24) === 0
          ? colorFromRgba({type:1,bytes:Uint8Array.of(packed & 255,(packed >>> 8) & 255,(packed >>> 16) & 255,has(8) ? packed >>> 24 : 255)}) : null;
      }
      previous = current; return current;
    });
  }

  function readTextStyle(bytes, rec){
    const parsed = parseTextStyle(bytes, rec);
    if(!parsed) return null;
    const values = parsed.runs[0].properties;
    const runs = parsed.runs.map(run => ({ start: run.start, properties: Object.fromEntries(run.properties) }));
    const size = values.get(1);
    const milliSize = values.get(9);
    const effectiveRuns = resolveTextRunProperties(runs), first = effectiveRuns[0];
    return {
      fontSize: first.fontSize, fontSizeSource: first.fontSizeSource,
      nativeFontSize: { integerPoints: size ?? null, millipoints: milliSize ?? null,
        representationsAgree: size == null || milliSize == null ? null : milliSize === size * 1000 },
      rotation: values.has(6) ? values.get(6) / 10 : null,
      codePage: values.get(10) || null,
      runs,
      effectiveRuns,
      ...(typeof first.bold === 'boolean' && typeof first.italic === 'boolean'
        ? { bold: first.bold, italic: first.italic } : {})
    };
  }

  const titleTextMode = Object.freeze({
    automatic: flags => (flags & 0x4000) !== 0,
    custom: flags => (flags & ~0x4000) | 0x0400
  });

  // Title mode is independent of the other bits in the 18-byte text
  // owner. Qualify the owner and length mirror, not mutually exclusive
  // values of the automatic/custom bits.
  function locateTextLayout(outer, item){
    if (!item) return null;
    const node = outer.nodes.get(item.recordOffset);
    const record = outer.records.find(entry => entry.offset === item.recordOffset);
    const owner = node?.parent;
    if (!record || !owner || ![0x802B,0x902B].includes(owner.type)
      || owner.size !== 18 || owner.depth + 1 !== record.depth
      || owner.offset + 6 + owner.size !== record.offset) return null;
    const data = view(outer.bytes);
    const flags = data.getUint16(owner.start + 8,true);
    if (data.getUint16(owner.start,true) !== item.objectId
      || data.getUint16(owner.start + 6,true) !== record.size
      || record.size !== item.recordSize || flags !== item.objectFlags) return null;
    return {record:owner,flags};
  }

  function locateTitleTextLayout(outer, item){
    if (!item || !['title','xLabel','yLabel'].includes(item.role)) return null;
    const layout = locateTextLayout(outer,item);
    if (!layout || !(layout.flags & 0x8000) || (layout.flags & ~0xC602) !== 0) return null;
    return {...layout,customFlags:titleTextMode.custom(layout.flags)};
  }

  function extractTexts(outer){
    const { bytes, records } = outer;
    const found = [];
    const data = view(bytes);
    const children = graphChildren(outer);
    const graphSettings = children.filter(record => record.type === 0x0013 && record.size === 48);
    const axes = children.filter(record => record.type === 0x0017 && record.size === 60);
    const roleById = new Map();
    if(graphSettings.length === 1){ roleById.set(data.getUint16(graphSettings[0].start + 32, true), 'title'); }
    if(axes.length === 3){
      axes.forEach((axis, index) => roleById.set(data.getUint16(axis.start + 48, true), ['xLabel', 'yLabel', 'secondaryY'][index]));
    }
    for(let i = 0; i < records.length - 1; i += 1){
      const record = records[i];
      if(![0x002C, 0x102C].includes(record.type) || record.size > 8192){
        continue;
      }
      const style = readTextStyle(bytes, records[i + 1]);
      if(!style || records[i + 1].depth !== record.depth){
        continue;
      }
      const raw = bytes.subarray(record.start, record.start + record.size);
      let value = null;
      // A declared but unsupported code page must not be silently read as
      // UTF-8. This is particularly important for non-Western Prism files.
      const encoding = style.codePage === 1252 ? 'windows-1252'
        : (style.codePage == null || style.codePage === 65001 ? 'utf-8' : null);
      if(!encoding){
        continue;
      }
      try{
        value = text(raw, encoding);
      }catch(_err){
        continue;
      }
      const parent = outer.nodes.get(record.offset)?.parent;
      const ownerStyleCount = parent && [0x802B, 0x902B].includes(parent.type) && parent.size === 18
        ? data.getUint16(parent.start + 2, true) : null;
      // Native counter conflicts render exactly the first 1/2/3 runs, even
      // when all three remain stored. Additional paragraph-style records can
      // also contribute owner entries; never rewrite a count from equality
      // alone or discard the unrendered raw runs.
      const activeTextRunCount = ownerStyleCount != null && ownerStyleCount >= 1
        && ownerStyleCount < style.runs.length ? ownerStyleCount : style.runs.length;
      style.effectiveRuns = style.effectiveRuns.slice(0, activeTextRunCount);
      const objectId = parent && [0x802B, 0x902B].includes(parent.type) && parent.size === 18
        ? data.getUint16(parent.start, true) : null;
      const objectFlags = parent && [0x802B, 0x902B].includes(parent.type) && parent.size === 18
        ? data.getUint16(parent.start + 8, true) : null;
      const role = roleById.get(objectId) || '';
      const automaticText = objectFlags != null && titleTextMode.automatic(objectFlags);
      const nativeDefaultAxisTitle = automaticText
        && ['xLabel', 'yLabel', 'secondaryY'].includes(role)
        && ['XTitle', 'YTitle', 'Y1Title'].includes(String(value).trim());
      const textContainer = parent && outer.nodes.get(parent.offset)?.parent;
      const layoutMirror = textContainer?.type === 0x8020 && textContainer.size === 30
        ? childrenOf(outer, textContainer).filter(item => item.type === 0x00DB && item.size >= 38) : [];
      const layoutFlags = layoutMirror.length === 1 ? data.getUint16(textContainer.start + 28, true) : null;
      const visibilityKnown = layoutFlags != null
        && data.getUint16(layoutMirror[0].start + 36, true) === layoutFlags;
      found.push({ value, ...style, role, objectId, objectFlags, activeTextRunCount,
        nativeStyleActivation: { ownerStyleCount, storedTextRuns: style.runs.length,
          paragraphStyleRecords: parent ? childrenOf(outer, parent).filter(child => child.type === 0x002E).length : null },
        // This is the actual 0x8020 parent of the 0x802B/0x902B text section.
        // Keep ownership independent of visibility and of matching text IDs.
        ownerDrawingRecordOffset: textContainer?.type === 0x8020 && textContainer.size === 30
          ? textContainer.offset : null,
        ...(objectFlags == null ? {} : {
          textMode: automaticText ? 'automatic' : 'custom',
          ...(nativeDefaultAxisTitle ? { nativeDefaultAxisTitle: true } : {}),
          // 0x4000 selects automatic/inherited text; it does not by itself
          // hide the object. Prism's default axis placeholders are the
          // separate native-hidden case handled above.
          visible: visibilityKnown
            ? (layoutFlags & 0x0200) === 0 && !nativeDefaultAxisTitle
            : Boolean(value.trim()) && !nativeDefaultAxisTitle,
          ...(visibilityKnown ? { visibilityOffsets: [textContainer.start + 28, layoutMirror[0].start + 36] } : {})
        }),
        recordOffset: record.offset, recordStart: record.start,
        recordSize: record.size, styleRecordType: records[i + 1].type, styleOffset: records[i + 1].offset,
        styleStart: records[i + 1].start, styleSize: records[i + 1].size });
    }
    const labels = { title: '', xLabel: '', yLabel: '' };
    let titleTextObjects = [];
    const roles = ['title', 'xLabel', 'yLabel'];
    const titles = roles.map(role => found.filter(item => item.role === role));
    titles.forEach((items, index) => {
      if(items.length === 1){ labels[roles[index]] = items[0].value; }
    });
    if(titles.every(items => items.length === 1)){
      titleTextObjects = titles.map(items => items[0]);
    }else if(titles[0].length === 1){
      // Pie and partial Cartesian graphs can have a title without both axes.
      titleTextObjects = [titles[0][0]];
    }
    return { labels, texts: found, titleTextObjects };
  }

  function axisSegmentsByRole(outer){
    const { bytes, records } = outer;
    const segments = records.filter(record => record.type === 0x8025
      && (record.size === 122 || record.size === 134));
    if(segments.length !== 9){
      return null;
    }
    const data = view(bytes);
    const summaries = graphChildren(outer).filter(record => record.type === 0x0017 && record.size === 60);
    if(summaries.length !== 3){ return null; }
    const byId = new Map(segments.map(segment => [data.getUint16(segment.start, true), segment]));
    const references = summaries.flatMap(summary => [54, 56, 58].map(offset => data.getUint16(summary.start + offset, true)));
    if(byId.size !== 9 || new Set(references).size !== 9 || references.some(id => !byId.has(id))){ return null; }
    return new Map(references.map((id, index) => [index, byId.get(id)]));
  }

  // A segmented axis has its own ordered segment references. The stored
  // length of the later segment includes its preceding physical gap.
  // Cross-check the independent axis-summary extent and total length.
  function locateAxisDiscontinuityFields(outer){
    const records=axisSegmentsByRole(outer);
    const summaries=graphChildren(outer).filter(r=>r.type===0x0017&&r.size===60);
    if(!records||summaries.length!==3) return null;
    const data=view(outer.bytes);
    const scales=extractAxisScales(outer)||{};
    const result={};
    for(const [index,role] of ['x','primaryY','secondaryY'].entries()){
      const [first,second,third]=[0,1,2].map(offset=>records.get(index*3+offset));
      const summary=summaries[index];
      if(!first||!second||!third||first.size!==second.size||first.size!==third.size
        ||![122,134].includes(first.size)||scales[role]?.type!=='linear') continue;
      const flag=record=>data.getUint16(record.start+26,true);
      if(![0x2000,0x2040].includes(flag(first))||![0x1000,0x1040].includes(flag(second))
        ||flag(third)!==0) continue;
      const segmentFields = record => ({
        start:nativeScalarField(record,2,'float64'),
        end:nativeScalarField(record,10,'float64'),
        storedLength:nativeScalarField(record,30,'uint16'),
        precedingGap:nativeScalarField(record,32,'uint16'),
        tickInterval:nativeScalarField(record,54,'float64'),
        tickStart:nativeScalarField(record,62,'float64')
      });
      const fields=[segmentFields(first),segmentFields(second)];
      const totalLength=nativeScalarField(summary,42,'uint16');
      const read=locations=>Object.fromEntries(Object.entries(locations)
        .map(([key,location])=>[key,readNativeScalar(outer.bytes,location)]));
      const [a,b]=fields.map(read);
      if([a,b].some(seg=>![seg.start,seg.end,seg.tickInterval,seg.tickStart].every(Number.isFinite)
        ||seg.start>=seg.end||seg.tickInterval<=0||seg.storedLength<=seg.precedingGap)
        ||a.end>=b.start||a.precedingGap!==0
        ||a.start!==data.getFloat64(summary.start+16,true)
        ||b.end!==data.getFloat64(summary.start+24,true)
        ||a.storedLength+b.storedLength!==readNativeScalar(outer.bytes,totalLength)) continue;
      const segment=(seg,gap)=>({start:seg.start,end:seg.end,
        lengthWeight:seg.storedLength-seg.precedingGap,
        tickInterval:seg.tickInterval,tickStart:seg.tickStart,
        ...(gap!==undefined?{gapAfterPx:gap*CSS_PIXELS_PER_INCH/GRAPHICS_UNITS_PER_INCH}:{})});
      result[role]={
        fields,totalLength,recordSize:first.size,
        hasAdditionalMarks:[first,second].some(record=>childrenOf(outer,record).some(child=>child.type===0x26)),
        value:{segments:[segment(a,b.precedingGap),segment(b)],storedUnits:a.storedLength+b.storedLength}
      };
    }
    return Object.keys(result).length?result:null;
  }


  function extractAxisDiscontinuities(outer){
    const located=locateAxisDiscontinuityFields(outer);
    return located?Object.fromEntries(Object.entries(located).map(([role,entry])=>[role,entry.value])):null;
  }

  function locateDiscontinuousSegmentMarks(outer,record,texts,{requireVisible=true}={}){
    const legacy=record.size===122;
    const children=childrenOf(outer,record),data=view(outer.bytes);
    const marks=children.filter(r=>r.type===0x26);
    const flags=children.filter(r=>r.type===0xfc);
    const layouts=children.filter(r=>r.type===0xa2);
    if(!marks.length&&!layouts.length&&!flags.length) return [];
    if(!marks.length||marks.length!==layouts.length
      ||marks.some(r=>r.size!==(legacy?20:34))||layouts.some(r=>r.size!==(legacy?82:110))
      ||(legacy?flags.length!==0:flags.length!==marks.length||flags.some(r=>r.size!==12))) return null;
    const min=data.getFloat64(record.start+2,true),max=data.getFloat64(record.start+10,true);
    const entries=marks.map((mark,j)=>{
      const layout=layouts[j],mode=data.getUint16(mark.start+8,true);
      const value=data.getFloat64(mark.start,true),id=data.getUint16(layout.start+12,true);
      const matches=texts.filter(item=>item.objectId===id&&item.role===''),item=matches[0];
      const label=item?.displayValue??item?.value;
      if(![0,3].includes(mode)||!Number.isFinite(value)||data.getUint16(layout.start,true)!==(legacy?4:7)
        ||value!==data.getFloat64(layout.start+2,true)||(!legacy&&data.getUint32(flags[j].start,true)!==1)
        ||data.getUint32(layout.start+28,true)!==0||data.getUint32(layout.start+70,true)!==0
        ||matches.length!==1||typeof label!=='string'||!label.trim()) return null;
      const inDomain=value>=min&&value<=max;
      if(requireVisible&&inDomain&&item.visible!==true) return null;
      return {value,label,item,mark,inDomain,rotation:item.rotation??null};
    });
    return entries.every(Boolean)?entries:null;
  }

  function extractDiscontinuousAxisMarks(outer,discontinuities,texts){
    if(!discontinuities) return;
    const records=axisSegmentsByRole(outer);
    for(const [index,role] of ['x','primaryY'].entries()){
      const axis=discontinuities[role];
      if(!axis) continue;
      const decoded=axis.segments.map((_,i)=>{
        const entries=locateDiscontinuousSegmentMarks(outer,records.get(index*3+i),texts);
        const visible=entries?.filter(entry=>entry.inDomain);
        return visible?.length&&new Set(visible.map(e=>e.value)).size===visible.length?visible:null;
      });
      if(decoded.some(entries=>!entries)) continue;
      axis.segments=axis.segments.map(segment=>({...segment,showRegularTicks:false}));
      const entries=decoded.flat().sort((a,b)=>a.value-b.value);
      axis.customMarks=entries.map(({value,label})=>({value,label,showTick:true,showLine:false}));
      const rotations=new Set(entries.map(entry=>entry.rotation));
      if(role==='x'&&rotations.size===1&&rotations.has(90)) axis.labelAngle=-90;
    }
  }

  function extractAxes(outer){
    const { bytes, records } = outer;
    const summary = records.filter(r => r.type === 0x0017 && r.size === 60);
    const byIndex = axisSegmentsByRole(outer);
    if(summary.length !== 3 || !byIndex){
      return null;
    }
    const data = view(bytes);
    const axes = {};
    const discontinuities=extractAxisDiscontinuities(outer)||{};
    for(let index = 0; index < 3; index += 1){
      const segment = byIndex.get(index * 3);
      if(!segment){
        return null;
      }
      const min = data.getFloat64(summary[index].start + 16, true);
      const max = data.getFloat64(summary[index].start + 24, true);
      const segmentMin = data.getFloat64(segment.start + 2, true);
      const segmentMax = data.getFloat64(segment.start + 10, true);
      if(!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(segmentMin)
        || !Number.isFinite(segmentMax) || min > max || segmentMin > segmentMax){
        return null;
      }
      const summaryBytes = bytes.subarray(summary[index].start + 16, summary[index].start + 32);
      const segmentBytes = bytes.subarray(segment.start + 2, segment.start + 18);
      const exact = summaryBytes.every((value, byteIndex) => value === segmentBytes[byteIndex]);
      const knownLowerException = (min === 0 && segmentMin === 0.5)
        || (min === 0.5 && segmentMin === 0);
      const upperExact = summaryBytes.slice(8).every((value, byteIndex) => value === segmentBytes[byteIndex + 8]);
      const role=['x','primaryY','secondaryY'][index];
      if(discontinuities[role]){axes[role]={min,max};continue;}
      if(!exact && !(knownLowerException && upperExact)) return null;
      axes[['x', 'primaryY', 'secondaryY'][index]] = exact ? { min, max }
        : { min, max, segmentMin, segmentMax, consistency: 'segment-start-differs' };
    }
    // Ranges can be Prism's defaults or cached autoscales. They are metadata,
    // NOT instructions to force user-visible axis bounds in Graphitix.
    return axes;
  }

  // Verified modern continuous segment layout. Native count is the
  // number of intervals, not the number of interior tick marks.
  // Do not infer settings for other layouts or discontinuous axes.
  function extractAxisMinorTicks(outer){
    const segments=axisSegmentsByRole(outer);
    const scales=extractAxisScales(outer);
    if(!segments||!scales) return null;
    const data=view(outer.bytes),result={};
    for(const [index,role] of ['x','primaryY','secondaryY'].entries()){
      const segment=segments.get(index*3);
      if(segment?.size!==134||!scales[role]) continue;
      const flags=data.getUint16(segment.start+26,true);
      const intervals=data.getUint16(segment.start+52,true);
      if(![0,0x20,0x200].includes(flags)||intervals>13) continue;
      const spacing=(flags&0x20)!==0?'logarithmic':'equal';
      if(intervals<=1){
        result[role]={enabled:false};
      }else if(flags!==0x200){
        result[role]={enabled:true,subdivisions:intervals-1,spacing};
      }
    }
    return Object.keys(result).length?result:null;
  }

  function locateAxisMinorTickFields(outer, role){
    const index = ['x', 'primaryY', 'secondaryY'].indexOf(role);
    const decoded = extractAxisMinorTicks(outer)?.[role];
    if(index < 0 || !decoded) return null;
    const segment = axisSegmentsByRole(outer)?.get(index * 3);
    const flags = view(outer.bytes).getUint16(segment.start + 26, true);
    // 0x200 is not an admitted numeric enablement profile. Preserve it.
    if(segment.size !== 134 || (flags & ~0x20) !== 0) return null;
    const mode = locateAxisModeRecord(outer, index * 3);
    if(!mode) return null;
    return {decoded, flags, flagOffset: segment.start + 26, countOffset: segment.start + 52,
      modeOffset: mode.offset, modeFlags: mode.flags};
  }

  function extractAxisRanges(outer){
    const { bytes, records } = outer;
    const summaries = records.filter(record => record.type === 0x0017 && record.size === 60);
    const settings = records.filter(record => record.type === 0x00A5);
    const segments = axisSegmentsByRole(outer);
    if(summaries.length !== 3 || !segments){
      return null;
    }
    const data = view(bytes);
    const names = ['x', 'primaryY', 'secondaryY'];
    const ranges = {};
    const discontinuities=extractAxisDiscontinuities(outer)||{};
    for(let index = 0; index < names.length; index += 1){
      const summary = summaries[index];
      const segment = segments.get(index * 3);
      if(!segment || segment.size < 70){
        return null;
      }
      // Native 8-case conflict experiments: settings +4 controls activation;
      // summary +40 can disagree, survive native save and remain ineffective.
      // Only this measured local profile has independent authority evidence.
      const activeSettings = settings.length === 3 && settings[index].size === 68 && segment.size === 134
        ? settings[index] : null;
      const rangeMode = data.getUint16(activeSettings ? activeSettings.start + 4 : summary.start + 40, true);
      if((!activeSettings && (rangeMode & ~0x1C) !== 0) || ![0, 12].includes(rangeMode & 12)){
        return null;
      }
      const min = data.getFloat64(segment.start + 2, true);
      const max = data.getFloat64(segment.start + 10, true);
      const majorTickInterval = data.getFloat64(segment.start + 54, true);
      const tickStart = data.getFloat64(segment.start + 62, true);
      if(!Number.isFinite(min) || !Number.isFinite(max) || min >= max
        || !Number.isFinite(majorTickInterval) || majorTickInterval <= 0
        || !Number.isFinite(tickStart)){
        return null;
      }
      const discontinuity=discontinuities[names[index]];
      ranges[names[index]] = {
        manual: (rangeMode & 12) === 12,
        min,
        max:discontinuity?.segments.at(-1).end??max,
        majorTickInterval,
        tickStart
      };
    }
    return ranges;
  }

  // Independent Prism 10 native renders (C-02, 14 Dec 2026) establish this
  // lattice only for continuous linear primary-Y axes with both bounds fixed
  // and automatic major spacing. The stored interval is a preference, not
  // an explicit setting. The saved start is not the automatic lattice origin.
  function decodeMajorTickSpacing(range, axisRole, data, settings, segment, extent, scale){
    if(!['x', 'primaryY'].includes(axisRole) || settings?.size !== 68 || segment?.size !== 134
      || range?.manual !== true || scale?.type !== 'linear'
      || data.getUint16(settings.start + 4, true) !== 12
      || (data.getUint16(segment.start + 26, true) & 0x7000) !== 0
      || extent?.min !== range.min || extent?.max !== range.max || extent.consistency){
      return null;
    }
    const flags = data.getUint16(settings.start + 6, true);
    // X is qualified only for the fixed, zero-origin decimal lattice.
    if (axisRole === 'x') return flags === 1 && range.min === 0 && range.tickStart === 0 ? { mode: 'explicit' } : null;
    if(flags === 1) return { mode: 'explicit' };
    if(flags !== 0 && flags !== 16) return null;
    const span = range.max - range.min;
    const storedStep = range.majorTickInterval;
    if(!Number.isFinite(span) || span <= 0 || !Number.isFinite(storedStep) || storedStep <= 0) return null;
    const divisions = span / storedStep;
    // Generate decimal 1/2/5 values rather than accumulating binary products.
    const candidates = value => {
      const exponent = Math.floor(Math.log10(value));
      return [exponent - 1, exponent, exponent + 1].flatMap(power =>
        [1, 2, 5].map(factor => Number(factor + 'e' + power)))
        .filter(step => Number.isFinite(step) && step > 0);
    };
    const retainStored = divisions >= 2 && divisions <= 5 && candidates(storedStep).includes(storedStep);
    const target = span / 5;
    if(!Number.isFinite(target) || target <= 0) return null;
    const step = retainStored ? storedStep : candidates(target).find(value => value >= target);
    // Do not admit coordinates that cannot express distinct integer lattice
    // indices. These extreme profiles have not been independently qualified.
    if(!Number.isFinite(step) || !Number.isSafeInteger(Math.ceil(range.min / step))
      || !Number.isSafeInteger(Math.floor(range.max / step))) return null;
    return { mode: 'automatic', observation: { tickInterval: step, tickStart: 0 } };
  }

  // Desktop vector sweeps show a stored explicit count above nine is
  // clamped during native rendering. Admit only exact visual equivalents.
  function isFullMinorTickCount(value) {
    return Number.isInteger(value) && value >= 1 && value <= 9;
  }

  // Keep the native automatic authority distinct from its saved count.
  // Measured continuous decimal profiles with explicit major spacing:
  // primary Y and fixed zero-origin X (automatic or explicit).
  // Numeric decoding and inverse
  // eligibility retain their existing independent contracts.
  function decodeMinorTickDensity(outer, axisRole, range, majorTickSpacing, segments, numberFormat){
    if(!['x', 'primaryY'].includes(axisRole) || majorTickSpacing?.mode !== 'explicit'
      || numberFormat?.notation !== 'decimal') return null;
    const index = axisRole === 'x' ? 0 : 3;
    const mode = locateAxisModeRecord(outer, index);
    if ([4, 5].includes(mode?.flags)) {
      // A paired explicit stroke is independent of minor density authority.
      // Desktop interval edits and reopening verify both modes.
      const width = locateAxisThicknessRecords(outer);
      const pairedMode = locateAxisModeRecord(outer, index === 0 ? 3 : 0);
      if (![4, 5].includes(pairedMode?.flags) || !width || width.points <= 0
        || width.records.some(record => record.legacy)) return null;
    } else if (![6, 7].includes(mode?.flags)) return null;
    const segment = segments.get(index);
    const data = view(outer.bytes);
    if(data.getUint16(segment.start + 26, true) !== 0) return null;
    if([1, 2].some(offset => {
      const continuation = segments.get(index + offset);
      return continuation?.size !== 134 || data.getFloat64(continuation.start + 18, true) !== 0;
    })) return null;
    const originIndex = range.tickStart / range.majorTickInterval;
    if(!Number.isSafeInteger(Math.round(originIndex))
      || Math.abs(originIndex - Math.round(originIndex)) > 1e-10) return null;
    const first = Math.ceil(range.min / range.majorTickInterval);
    const last = Math.floor(range.max / range.majorTickInterval);
    if(!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first > 8190) return null;
    const intervals = data.getUint16(segment.start + 52, true);
    if ((mode.flags & 1) === 0) {
      const stored = intervals - 1;
      if (stored < 1 || stored > 12) return null;
      // The desktop engine retains the encoded count but clips the rendered
      // lattice at nine. Only the effective count belongs to graph controls.
      const subdivisions = Math.min(stored, 9);
      return { mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions,
        ...(stored !== subdivisions ? { storedSubdivisions: stored } : {}) };
    }
    if(![0, 5, 10].includes(intervals) || data.getUint16(segment.start + 30, true) === 0) return null;
    return { mode: 'automatic', spacing: 'equal', extent: 'full',
      storedSubdivisions: intervals === 0 ? 0 : intervals - 1 };
  }

  function extractAxisSemantics(outer){
    const summaries = outer.records.filter(record => record.type === 0x0017 && record.size === 60);
    const byIndex = axisSegmentsByRole(outer);
    if(summaries.length !== 3 || !byIndex) return null;
    const data = view(outer.bytes);
    const names = ['x', 'primaryY', 'secondaryY'];
    const decodedAxes = extractAxes(outer) || {};
    const scales = extractAxisScales(outer) || {};
    const ranges = extractAxisRanges(outer) || {};
    const numberFormats = extractAxisNumberFormats(outer) || {};
    return Object.fromEntries(names.map((axisRole, index) => {
      const summary = summaries[index];
      const firstSegment = byIndex.get(index * 3);
      const scaleRecord = outer.records.filter(record => record.type === 0x00A5)[index] || null;
      const nativeSegmentIds = [0, 1, 2].map(offset =>
        data.getUint16(byIndex.get(index * 3 + offset).start, true));
      const decoded = decodedAxes[axisRole] || {};
      const majorTickSpacing = decodeMajorTickSpacing(ranges[axisRole], axisRole, data,
        scaleRecord, firstSegment, decoded, scales[axisRole]);
      const minorTickDensity = decodeMinorTickDensity(outer, axisRole, ranges[axisRole],
        majorTickSpacing, byIndex, numberFormats[axisRole]);
      return [axisRole, {
        axisRole, nativeSummaryRecord: { offset: summary.offset, size: summary.size },
        nativeSegmentIds,
        dataExtent: { min: data.getFloat64(summary.start, true), max: data.getFloat64(summary.start + 8, true) },
        drawnAxisExtent: { min: data.getFloat64(summary.start + 16, true), max: data.getFloat64(summary.start + 24, true) },
        segmentDomain: { min: data.getFloat64(firstSegment.start + 2, true), max: data.getFloat64(firstSegment.start + 10, true) },
        ...(ranges[axisRole] ? { tickStart: ranges[axisRole].tickStart, tickInterval: ranges[axisRole].majorTickInterval,
          mode: ranges[axisRole].manual ? 'manual' : 'automatic' } : {}),
        ...(majorTickSpacing ? { majorTickSpacing } : {}),
        ...(minorTickDensity ? { minorTickDensity } : {}),
        ...(scaleRecord?.size === 68 && firstSegment?.size === 134 ? {
          rangeModeSource: { recordType: '0x00A5', payloadDisplacement: 4,
            rawFlags: data.getUint16(scaleRecord.start + 4, true),
            legacySummaryFlags: data.getUint16(summary.start + 40, true),
            controlBitsAgree: (data.getUint16(scaleRecord.start + 4, true) & 12) === (data.getUint16(summary.start + 40, true) & 12) }
        } : {}),
        ...(scaleRecord?.size === 32 ? {
          scale: { type: 'linear', code: 0, provenance: 'legacy-assumption', writability: 'read-only' }
        } : scaleRecord?.size === 68 ? (() => {
          const code = data.getUint16(scaleRecord.start + 64, true);
          const mirror = data.getUint16(scaleRecord.start + 66, true);
          return { scale: code === mirror && [0, 1, 2].includes(code)
            ? { ...(scales[axisRole] || { type: 'unknown', code }), provenance: 'native-mirrored' }
            : { type: 'unknown', code, mirroredCode: mirror, provenance: 'conflicting-mirrors',
              conflict: { reason: 'scale-code-mismatch' }, writability: 'read-only' } };
        })() : (scales[axisRole] ? { scale: { ...scales[axisRole], provenance: 'native-mirrored' } } : {})),
        ...(decoded.consistency ? { consistency: decoded.consistency } : {}),
        unknownFlags: data.getUint16(summary.start + 40, true)
      }];
    }));
  }

  function extractAxisScales(outer){
    const { bytes, records } = outer;
    const axisRecords = records.filter(record => record.type === 0x00A5);
    if(axisRecords.length !== 3 || axisRecords.some(record => ![32, 66, 68].includes(record.size))){
      return null;
    }
    const data = view(bytes);
    const scales = {};
    const names = ['x', 'primaryY', 'secondaryY'];
    const legacy = axisRecords.every(record => record.size === 32);
    if(legacy){
      // Prism 5/6 PZFX stores each scale code in its graph-level axis summary,
      // not in the shorter 0x00A5 axis record used by later files.
      const summaries = graphChildren(outer).filter(record => record.type === 0x0017 && record.size === 60);
      if(summaries.length !== 3 || !axisSegmentsByRole(outer)) return null;
      for(let index = 0; index < names.length; index += 1){
        const code = data.getUint16(summaries[index].start + 46, true);
        if(code === 0){
          scales[names[index]] = { type: 'linear', code };
        }else if(code === 1 || code === 2){
          scales[names[index]] = { type: 'log', base: code === 1 ? 10 : 2, code };
        }
      }
      return scales;
    }
    for(let index = 0; index < names.length; index += 1){
      const record = axisRecords[index];
      if(record.size !== 68){
        return null;
      }
      const baseCode = data.getUint16(record.start + 64, true);
      const mirroredBaseCode = data.getUint16(record.start + 66, true);
      if((baseCode !== 0 && baseCode !== 1 && baseCode !== 2)
        || mirroredBaseCode !== baseCode){
        continue;
      }
      scales[names[index]] = baseCode === 0
        ? { type: 'linear', code: baseCode }
        : { type: 'log', base: baseCode === 1 ? 10 : 2, code: baseCode };
    }
    return scales;
  }

  function extractAxisNumberFormats(outer){
    const segments = axisSegmentsByRole(outer);
    if(!segments) return null;
    const data = view(outer.bytes);
    const scales = extractAxisScales(outer) || {};
    const formats = {};
    ['x', 'primaryY', 'secondaryY'].forEach((axis, index) => {
      const segment = segments.get(index * 3);
      if(!segment || ![122, 134].includes(segment.size)) return;
      const code = data.getUint16(segment.start + 84, true);
      // Native code 2 displays 10^x on a *linear* axis of log10-transformed
      // observations. This changes tick labels only, not source coordinates,
      // fitted models, or the axis spacing. Verified against the original
      // Prism rich-XY graph's saved binary and its native rendered reference.
      const notation = ({ 0: 'decimal', 1: 'scientific' })[code]
        || (code === 2 && scales[axis]?.type === 'linear' ? 'power10' : null)
        || (code === 3 && scales[axis]?.type === 'log' ? 'logarithm' : null);
      if(notation) formats[axis] = { notation, code };
    });
    // An unknown format on one axis must not erase decoded sibling axes.
    return Object.keys(formats).length ? formats : null;
  }

  function extractAxisGeometry(outer){
    const { bytes } = outer;
    const byIndex = axisSegmentsByRole(outer);
    if(!byIndex){
      return null;
    }
    const data = view(bytes);
    const readLength = index => {
      const segment = byIndex.get(index);
      return segment && segment.size >= 32 ? data.getUint16(segment.start + 30, true) : null;
    };
    const discontinuities=extractAxisDiscontinuities(outer)||{};
    const x = discontinuities.x?.storedUnits??readLength(0);
    const y = discontinuities.primaryY?.storedUnits??readLength(3);
    const secondaryY = discontinuities.secondaryY?.storedUnits??readLength(6);
    if(!x || !y || !secondaryY){
      return null;
    }
      // Controlled Prism saves establish 600 stored units per inch.
    const toCm = units => Number((units * 2.54 / GRAPHICS_UNITS_PER_INCH).toFixed(2));
    const toCssPixels = units => Number((units * CSS_PIXELS_PER_INCH / GRAPHICS_UNITS_PER_INCH).toFixed(4));
    return {
      x: { storedUnits: x, approximateCm: toCm(x), cssPixelsAt96Dpi: toCssPixels(x) },
      y: { storedUnits: y, approximateCm: toCm(y), cssPixelsAt96Dpi: toCssPixels(y) },
      secondaryY: { storedUnits: secondaryY, approximateCm: toCm(secondaryY), cssPixelsAt96Dpi: toCssPixels(secondaryY) }
    };
  }

  function extractGraphFrameGeometry(graphObjectTree, axisGeometry){
    const objects = Array.isArray(graphObjectTree?.objects) ? graphObjectTree.objects : [];
    const frame = objects.find(object => Number(object?.kindCode) === 10
      && object?.geometry?.unit === 'unknown-native-integers'
      && Array.isArray(object.geometry.rectTuple)
      && object.geometry.rectTuple.length >= 3);
    const tuples = frame?.geometry?.rectTuple || [];
    const asRect = tuple => {
      if(!Array.isArray(tuple) || tuple.length !== 4 || tuple.some(value => !Number.isFinite(Number(value)))){
        return null;
      }
      const left = Number(tuple[0]);
      const top = Number(tuple[1]);
      const right = Number(tuple[2]);
      const bottom = Number(tuple[3]);
      if(!(right > left) || !(bottom > top)) return null;
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    };
    const outer = asRect(tuples[0]);
    const inner = asRect(tuples[1]);
    const plot = asRect(tuples[2]);
    if(!outer || !inner || !plot) return null;
    const xUnits = Number(axisGeometry?.x?.storedUnits);
    const yUnits = Number(axisGeometry?.y?.storedUnits);
    const xPixels = Number(axisGeometry?.x?.cssPixelsAt96Dpi);
    const yPixels = Number(axisGeometry?.y?.cssPixelsAt96Dpi);
    if(!(xUnits > 0) || !(yUnits > 0) || !(xPixels > 0) || !(yPixels > 0)) return null;
    const scaleX = xPixels / xUnits;
    const scaleY = yPixels / yUnits;
    const plotWidth = plot.width * scaleX;
    const plotHeight = plot.height * scaleY;
    // The object tree uses a native coordinate system. Only expose it as a
    // frame model when its plot rectangle cross-checks the decoded axis sizes.
    if(Math.abs(plotWidth - xPixels) > 2 || Math.abs(plotHeight - yPixels) > 2) return null;
    const relative = rect => ({
      x: Number(((rect.left - outer.left) * scaleX).toFixed(4)),
      y: Number(((rect.top - outer.top) * scaleY).toFixed(4)),
      width: Number((rect.width * scaleX).toFixed(4)),
      height: Number((rect.height * scaleY).toFixed(4))
    });
    const outerPx = relative(outer);
    const innerPx = relative(inner);
    // The drawing rectangle cross-references the axis and supplies its
    // origin, but is a cached drawing bound, not the physical axis length.
    // Native rendering and the axis editor use the axis record's extent.
    // Keep the native rectangle in the object tree for reciprocal patches.
    const plotPx = { ...relative(plot), width: xPixels, height: yPixels };
    const legendObject = objects.find(object => Number(object?.kindCode) === 12
      && object?.geometry?.unit === 'unknown-native-integers'
      && Array.isArray(object.geometry.rectTuple)
      && object.geometry.rectTuple.length >= 1);
    const legendRect = asRect(legendObject?.geometry?.rectTuple?.[0]);
    const legendPx = legendRect ? relative(legendRect) : null;
    return {
      source: '0x8020/0x00DB-kind-10',
      confidence: 'axis-cross-referenced',
      unit: 'css-pixels-at-96-dpi',
      nativeScale: { x: scaleX, y: scaleY },
      outer: outerPx,
      inner: innerPx,
      plot: plotPx,
      legend: legendPx ? {
        ...legendPx,
        gapX: Number((legendPx.x - plotPx.x - plotPx.width).toFixed(4)),
        offsetY: Number((legendPx.y - plotPx.y).toFixed(4)),
        objectKind: Number(legendObject.kindCode)
      } : null,
      insets: {
        top: plotPx.y,
        right: Math.max(0, outerPx.width - plotPx.x - plotPx.width),
        bottom: Math.max(0, outerPx.height - plotPx.y - plotPx.height),
        left: plotPx.x
      },
      objectKind: Number(frame.kindCode)
    };
  }

  function tickTextFields(outer, index, segment){
    if (!segment || ![122,134].includes(segment.size)) return null;
    const field = (offset,type) => {
      const location = nativeScalarField(segment,offset,type);
      return {...location,value:readNativeScalar(outer.bytes,location)};
    };
    return {
      fontFamily:field(34,'uint32'),fontSize:field(38,'uint32'),
      fontWeight:field(42,'uint16'),
      fontSizeSetting:locateAxisFontSizeSetting(outer,index)
    };
  }

  function extractAxisTextStyles(outer){
    const segments = axisSegmentsByRole(outer);
    if (!segments) return null;
    const readStyle = index => {
      const fields = tickTextFields(outer,index,segments.get(index));
      if (!fields) return null;
      // The local mode child is the current size authority where verified.
      // Older records retain their nominal segment size for import.
      const fontSizePt = fields.fontSizeSetting?.value ?? fields.fontSize.value;
      const styleCode = fields.fontWeight.value;
      if (!Number.isFinite(fontSizePt) || fontSizePt < 1 || fontSizePt > 128
        || styleCode > 3) return null;
      return {fontSizePt,bold:(styleCode&1)!==0,italic:(styleCode&2)!==0};
    };
    const x=readStyle(0), y=readStyle(3);
    return x && y ? {x,y} : null;
  }

  // Typography targets active segment identity, not the representability
  // of the domain-to-drawing transform. Touching native split endpoints
  // have no removed numeric interval but still have two active styles.
  function locateAxisTypographySegments(outer,axis){
    const index=axis==='x'?0:axis==='y'?3:-1;
    const segments=axisSegmentsByRole(outer);
    if(index<0||!segments) return null;
    const data=view(outer.bytes), first=segments.get(index);
    if(!first||![122,134].includes(first.size)) return null;
    const flags=record=>data.getUint16(record.start+26,true);
    if(!(flags(first)&0x7000)) return [{index,record:first}];
    const second=segments.get(index+1), third=segments.get(index+2);
    if(!second||!third||first.size!==second.size||first.size!==third.size
      ||(flags(first)&~0x60)!==0x2000||(flags(second)&~0x60)!==0x1000
      ||flags(third)!==0||data.getFloat64(third.start+18,true)!==0) return null;
    const read=record=>({min:data.getFloat64(record.start+2,true),
      max:data.getFloat64(record.start+10,true),scale:data.getFloat64(record.start+18,true),
      length:data.getUint16(record.start+30,true),gap:data.getUint16(record.start+32,true)});
    const [a,b]=[first,second].map(read);
    if([a,b].some(seg=>![seg.min,seg.max,seg.scale].every(Number.isFinite)
      ||seg.min>=seg.max||seg.scale<=0||seg.length<=seg.gap)
      ||a.max>b.min||a.gap!==0) return null;
    return [{index,record:first},{index:index+1,record:second}];
  }

  // Resolve text through the axis mark's native drawing identity, never
  // through displayed text alone. The regular additional-mark profile
  // may include unlabeled lines; a split custom lattice instead requires
  // each mark to be understood and uniquely owned.
  function locateAxisTickTextOwners(outer,active){
    const data=view(outer.bytes),split=active.length>1;
    const pending=[];
    let texts;
    for(const {record} of active){
      const children=childrenOf(outer,record);
      const marks=children.filter(item=>item.type===0x26);
      const layouts=children.filter(item=>item.type===0xa2);
      if(!marks.length&&!layouts.length) continue;
      if(record.size!==134||marks.length!==layouts.length
        ||marks.some(item=>item.size!==34)||layouts.some(item=>item.size!==110)) return null;
      texts??=extractTexts(outer).texts;
      const compactLabel=mark=>text(outer.bytes.subarray(mark.start+10,mark.start+26),'windows-1252').split('\0',1)[0].trim();
      if(split){
        const entries=locateDiscontinuousSegmentMarks(outer,record,texts,{requireVisible:false});
        if(!entries) return null;
        // The compact label can be absent, even for an active mark. Its
        // uniquely referenced text drawing is the authoritative label.
        for(const entry of entries){
          const compact=compactLabel(entry.mark);
          if(compact&&compact!==entry.item.value.trim()) return null;
          pending.push(entry.item);
        }
      }else{
        for(let j=0;j<marks.length;j++){
          const id=data.getUint16(layouts[j].start+12,true),label=compactLabel(marks[j]);
          if(id===0xffff||!label) continue;
          const matches=texts.filter(item=>item.objectId===id&&item.role==='');
          if(matches.length!==1||matches[0].value.trim()!==label) return null;
          pending.push(matches[0]);
        }
      }
    }
    if(!pending.length) return [];
    const drawings=extractGraphObjectTree(outer).objects;
    const styles=new Set();
    for(const item of pending){
      const drawing=drawings.find(object=>object.recordOffset===item.ownerDrawingRecordOffset);
      if(drawing?.kindCode!==15||item.activeTextRunCount!==1||item.runs.length!==1
        ||styles.has(item.styleOffset)) return null;
      styles.add(item.styleOffset);
    }
    return pending;
  }

  // Mixed native segment styles do not have a single lossless ordinary
  // Graphitix style projection. Split-axis lattice labels are part of
  // that same projection and must accompany a segment typography change.
  function locateAxisTextStyleFields(outer, axis){
    const active=locateAxisTypographySegments(outer,axis);
    if(!active) return null;
    const fields=active.map(({index,record})=>tickTextFields(outer,index,record));
    if(fields.some(value=>!value)) return null;
    const labelStyles=active.length>1?locateAxisTickTextOwners(outer,active):[];
    if(!labelStyles) return null;
    const common=(key,valid=()=>true)=>{
      const values=fields.map(value=>value[key]);
      return values.every(value=>value&&valid(value.value)&&value.value===values[0].value)?values:null;
    };
    return {
      fontFamily:common('fontFamily'),
      fontWeight:common('fontWeight',value=>value>=0&&value<=3),
      fontSize:fields.map(value=>value.fontSize),
      fontSizeSetting:common('fontSizeSetting',value=>Number.isFinite(value)&&value>=1&&value<=128),
      labelStyles
    };
  }

  function findAxisStyleSections(outer){
    const { bytes, records } = outer;
    const data = view(bytes);
    const segments = axisSegmentsByRole(outer);
    if(!segments){ return null; }
    const ids = [0, 3].map(index => data.getUint16(segments.get(index).start, true));
    const groups = new Map();
    for(const axisRecord of records){
      if(axisRecord.type !== 0x8020){
        continue;
      }
      const children = childrenOf(outer, axisRecord);
      const references = children.filter(record => record.type === 0x002A && record.size === 2);
      if(references.length !== 1){ continue; }
      const axisId = data.getUint16(references[0].start, true);
      if(!ids.includes(axisId)){ continue; }
      const strokeRecords = children.filter(record => record.type === 0x0023 && [18, 26].includes(record.size)
        && data.getUint16(record.start + 10, true) === 1
        && data.getUint16(record.start, true) === data.getUint16(record.start + 14, true)
        && data.getUint16(record.start + 14, true) >= 8
        && (record.size === 18 || data.getUint32(record.start + 18, true) === 1));
      const tickRecords = children.filter(record => record.type === 0x0022 && [12, 20].includes(record.size));
      // Dataset styles also use 0x8020/0x0023 records for their borders. The
      // X and Y axis sections are the two stroke sections that also carry a
      // tick-length record; count those complete axis records rather than all
      // strokes in the graph. This keeps multi-series box/bar plots from
      // turning series borders into apparent axes.
      if(strokeRecords.length === 1 && tickRecords.length === 1){
        if(groups.has(axisId)){ return null; }
        groups.set(axisId, { nativeAxisId: axisId, drawingRecordOffset: axisRecord.offset,
          referenceRecordOffset: references[0].offset,
          strokeRecord: strokeRecords[0], tickRecord: tickRecords[0] });
      }else if(strokeRecords.length > 1 && tickRecords.length){
        return null;
      }
    }
    return groups.size === 2 ? ids.map(id => groups.get(id)) : null;
  }

  function extractAxisStyleOwners(outer){
    const grouped = findAxisStyleSections(outer);
    if(!grouped) return null;
    return grouped.map((group, index) => ({
      axis: index === 0 ? 'x' : 'primaryY',
      nativeAxisId: group.nativeAxisId,
      drawingRecordOffset: group.drawingRecordOffset,
      referenceRecordOffset: group.referenceRecordOffset,
      strokeRecordOffset: group.strokeRecord.offset,
      tickRecordOffset: group.tickRecord.offset
    }));
  }

  // The native serializer emits compressed drawing properties in drawing
  // record order. Require the complete layout, including plot-map anchors
  // and corroborating native stroke RGB, before addressing an axis leaf.
  function locateAxisStrokeColorMirrors(outer, tree){
    const groups = findAxisStyleSections(outer);
    const inherited = groups ? null : locateInheritedAxisThicknessRecords(outer);
    const array = tree instanceof Map ? tree.get('SEDObject_Array') : null;
    const objects = extractGraphObjectTree(outer).objects;
    const axes = objects.filter(object => object.kindCode === 8);
    if((!groups && !inherited) || !Array.isArray(array) || array.length !== objects.length
      || new Set(objects.map(object => object.graphOffset)).size !== 1
      || axes.length !== (inherited ? 3 : 2)
      || !objects.some(object => object.kindCode === 9)
      || objects.some((object, index) => !(array[index] instanceof Map)
        || (array[index].get('XYPlot_Map') instanceof Map) !== (object.kindCode === 9))){
      return null;
    }
    const mirrors = [];
    // In a split-X drawing group, the three axis spines inherit one stroke.
    // The compressed drawing properties remain individually authoritative for
    // rendering, so update all owned leaves and their common raw mirror.
    const owners = inherited
      ? axes.map(object => ({ drawingRecordOffset: object.recordOffset,
        strokeRecord: outer.records.find(record => record.offset === inherited.records[0].sectionOffset) }))
      : groups;
    for(const group of owners){
      const index = objects.findIndex(object => object.recordOffset === group.drawingRecordOffset
        && object.kindCode === 8);
      const leaf = array[index]?.get('PCFF_LineStyle::linecolor');
      const frameLeaf = array[index]?.get('PCFF_BorderStyle::bordercolor');
      const stroke = group.strokeRecord;
      // The ordinary global axis color controls both the axis and its frame.
      // Independently styled native frames have no lossless global projection.
      if(stroke?.size !== 26 || leaf?.type !== 1 || leaf.bytes.length !== 4 || leaf.bytes[3] !== 255
        || frameLeaf?.type !== 1 || frameLeaf.bytes.length !== 4
        || !frameLeaf.bytes.every((channel, i) => channel === leaf.bytes[i])) return null;
      const offset = stroke.start + 4;
      if(![0, 255].includes(outer.bytes[offset + 3])
        || !leaf.bytes.slice(0, 3).every((channel, i) => channel === outer.bytes[offset + i])) return null;
      mirrors.push({ offset, leaf, frameLeaf, color: colorFromRgba(leaf) });
    }
    return mirrors.every(mirror => mirror.color.hex === mirrors[0].color.hex) ? mirrors : null;
  }

  // The legacy 12-byte record has no extended flags or stored float.
  // Axis geometry and other settings still have their independent fields.
  // Only the verified 20-byte layout provides this read/write contract.
  function axisTickLengthFields(data, record){
    if(record?.type !== 0x0022 || record.size !== 20) return null;
    const start = record.start;
    const code = data.getUint16(start,true), mirror = data.getUint16(start+8,true);
    const stored = data.getFloat32(start+16,true);
    if(data.getUint16(start+2,true)!==0 || data.getUint32(start+4,true)!==0
      || data.getUint16(start+10,true)!==0 || data.getUint16(start+12,true)!==1
      || data.getUint16(start+14,true)!==0 || !Number.isFinite(stored)
      || code!==mirror || Math.abs(stored-code)>0.0001) return null;
    return {
      code: { offset: start, type: 'uint16', value: code },
      mirror: { offset: start + 8, type: 'uint16', value: mirror },
      stored: { offset: start + 16, type: 'float32', value: stored }
    };
  }

  function extractAxisTickLengths(outer){
    const { bytes } = outer;
    const data = view(bytes);
    const groups = findAxisStyleSections(outer);
    if(!groups){ return null; }
    const readTick = record => {
      const fields = axisTickLengthFields(data, record);
      if(!fields) return null;
      const code = fields.code.value, storedValue = fields.stored.value;
      if(code===0) return null;
      return {
        code,
        storedValue,
        lengthPx: code * 2 + 2,
        preset: code === 2 ? 'short' : (code === 3 ? 'normal' : '')
      };
    };
    const x = readTick(groups[0].tickRecord);
    const y = readTick(groups[1].tickRecord);
    if(!x && !y){
      return null;
    }
    return { x, y };
  }

  function readAxisStrokeRecord(outer,record){
    const data=view(outer.bytes);
    if(!record || record.type!==0x0023 || ![18,26].includes(record.size)) return null;
    const start=record.start;
    if(data.getUint16(start+10,true)!==1 || (record.size===26 && data.getUint32(start+18,true)!==1)) return null;
    const code = data.getUint16(start, true);
    const mirroredCode = data.getUint16(start + 14, true);
    const legacy = record.size === 18;
    const encodedValue = legacy ? (code - 8 + 1) * 6 : data.getFloat32(start + 22, true);
    // Prism keeps the exact fractional width in the float field and uses
    // the mirrored integer code only as a coarse record discriminator.
    // Decode the float as the source of truth, then validate that its
    // rounded point value matches the mirrored code.
    const points = encodedValue / 6 - 1;
    if(code !== mirroredCode || code < 8 || !Number.isFinite(points)
      || points < 0 || points > 65527 || code !== Math.round(points) + 8
      || !Number.isFinite(encodedValue)
      || (!legacy && Math.fround((points + 1) * 6) !== encodedValue)){
      return null;
    }
    return { code, mirroredCode, points, encodedValue, start, legacy };
  }

  function axisStrokeLocation(value,sectionOffset){
    return {
      codeOffset:value.start,
      mirroredCodeOffset:value.start+14,
      valueOffset:value.legacy?null:value.start+22,
      legacy:value.legacy,
      code:value.code,
      mirroredCode:value.mirroredCode,
      encodedValue:value.encodedValue,
      sectionOffset
    };
  }

  function locateAxisThicknessRecords(outer){
    const groups = findAxisStyleSections(outer);
    if(!groups){ return null; }
    const values = groups.map(group => readAxisStrokeRecord(outer,group.strokeRecord));
    if(values.some(value => !value)
      || values[0].points !== values[1].points
      || values[0].encodedValue !== values[1].encodedValue){
      return null;
    }
    return {
      encodedValue: values[0].encodedValue,
      points: values[0].points,
      records: values.map((value,index)=>axisStrokeLocation(value,groups[index].strokeRecord.offset))
    };
  }

  // The split-X profile stores a single common stroke on its drawing group.
  // Require all three axis objects to inherit it without local overrides.
  function readInheritedAxisStroke(outer){
    const segments=extractAxisDiscontinuities(outer);
    if(segments?.x?.segments.length!==2 || segments.primaryY || segments.secondaryY) return null;
    const groups=graphChildren(outer).filter(record=>record.type===0x8018);
    if(groups.length!==1) return null;
    const group=groups[0];
    const children=childrenOf(outer,group);
    const strokes=children.filter(record=>record.type===0x0023);
    if(strokes.length!==1 || children.filter(record=>record.type===0x0022).length!==1) return null;
    const spines=extractGraphObjectTree(outer).objects.filter(object=>object.kindCode===8);
    if(spines.length!==3) return null;
    const byOffset=new Map(children.map(record=>[record.offset,record]));
    if(spines.some(object=>{
      const record=byOffset.get(object.recordOffset);
      if(!record || record.type!==0x8020) return true;
      const local=childrenOf(outer,record);
      return local.some(child=>child.type===0x0023)
        || local.filter(child=>child.type===0x0022).length!==1;
    })) return null;
    const value=readAxisStrokeRecord(outer,strokes[0]);
    return value?{points:value.points,encodedValue:value.encodedValue,
      records:[axisStrokeLocation(value,strokes[0].offset)]}:null;
  }

  function locateInheritedAxisThicknessRecords(outer){
    const location=readInheritedAxisStroke(outer);
    const segments=axisSegmentsByRole(outer);
    if(!location||location.records[0].legacy||!segments||segments.size!==9) return null;
    // The verified explicit-width profiles have one mode record on each
    // segment, including inactive segments. The alternate high-word flag
    // in the split X layout does not change the stroke mode.
    const data=view(outer.bytes);
    for(const segment of segments.values()){
      if(segment.size!==134) return null;
      const modes=childrenOf(outer,segment).filter(r=>r.type===0xad&&r.size===41);
      if(modes.length!==1) return null;
      const at=modes[0].start;
      if(data.getUint32(at,true)!==5
        ||![46,65582].includes(data.getUint32(at+37,true))
        ||data.getUint32(at+29,true)!==0) return null;
    }
    return location;
  }

  function extractAxisThickness(outer){
    const located=locateAxisThicknessRecords(outer) || readInheritedAxisStroke(outer);
    return located ? {encodedValue:located.encodedValue,points:located.points} : null;
  }

  function hasSegmentedAxes(outer){
    const records=axisSegmentsByRole(outer);
    if(!records) return false;
    const data=view(outer.bytes);
    return [0,3,6].some(index=>{
      const record=records.get(index);
      return record?.size>=28&&(data.getUint16(record.start+26,true)&0x7000)!==0;
    });
  }

  // The measured continuous XY paint profile is narrower than the general
  // nominal tick-length and stroke decoders. Preserve those legacy fields.
  function extractCalibratedXYTickPaintProfile(outer){
    if(!outer || outer.legacyUnclosed8003 || hasSegmentedAxes(outer)) return null;
    const presentation = extractCartesianAxisPresentation(outer);
    if(!presentation || (presentation.frameStyle === 'offset' && !Number.isFinite(presentation.offset?.gapPx))) return null;
    const semantics = extractAxisSemantics(outer);
    const geometry = extractAxisGeometry(outer);
    const origins = extractAxisOrigins(outer);
    const thickness = locateAxisThicknessRecords(outer);
    const modeRecords = locateAxisThicknessModeRecords(outer);
    const lengths = extractAxisTickLengths(outer);
    if(!thickness || thickness.records.some(record => record.legacy)
      || !modeRecords || ![12, 18, 24].includes(thickness.encodedValue)
      || geometry?.secondaryY?.storedUnits !== geometry?.y?.storedUnits) return null;
    const codes = {};
    for(const [axis, role] of [['x', 'x'], ['y', 'primaryY']]){
      const state = semantics?.[role];
      const density = state?.minorTickDensity;
      const length = lengths?.[axis];
      if(state?.scale?.type !== 'linear' || state.mode !== 'manual'
        || state.majorTickSpacing?.mode !== 'explicit' || state.rangeModeSource?.controlBitsAgree !== true
        || !['automatic', 'explicit'].includes(density?.mode) || density.spacing !== 'equal' || density.extent !== 'full'
        || origins?.[role] !== 'zero' || !(geometry?.[axis]?.storedUnits > 0)
        || ![2, 3, 4, 5].includes(length?.code) || length.storedValue !== length.code) return null;
      codes[axis] = length.code;
    }
    return {strokeUnits: thickness.encodedValue, codes};
  }

  // Axis-title 0x002F is a signed placement scalar in this profile, not
  // a plot identity or a copy of the compact/expanded drawing rectangles.
  function locateAxisTitleDistance(outer, role, titles = null, tree = null){
    if(!['xLabel', 'yLabel'].includes(role)
      || !extractCalibratedXYTickPaintProfile(outer)
      || extractCartesianAxisPresentation(outer)?.frameStyle !== 'none') return null;
    const matches = (titles || extractTexts(outer).titleTextObjects).filter(item => item.role === role);
    if(matches.length !== 1) return null;
    const title = matches[0];
    if(title.activeTextRunCount !== 1 || /[\r\n]/.test(title.value)
      || (role === 'xLabel' ? (title.rotation ?? 0) !== 0 : title.rotation !== 90)) return null;
    const objects = (tree || extractGraphObjectTree(outer)).objects;
    const object = objects.find(item => item.recordOffset === title.ownerDrawingRecordOffset);
    if(object?.kindCode !== 2 || object.profile !== 'expanded-210'
      || !object.mirror?.coordinateMatch || !object.mirror?.stateMatch
      || object.nativeReferences.length !== 1 || object.nativeReferences[0].size !== 2
      || object.embeddedPlots.length) return null;
    const record = outer.records.find(item => item.offset === object.nativeReferences[0].recordOffset);
    if(!record || record.type !== 0x002F || record.size !== 2) return null;
    const field = nativeScalarField(record, 0, 'int16');
    const sign = role === 'xLabel' ? 1 : -1;
    const unit = CSS_PIXELS_PER_INCH / GRAPHICS_UNITS_PER_INCH;
    const value = { mode: 'distance', reference: role === 'xLabel' ? 'outer-edge' : 'center',
      distancePx: Number((sign * readNativeScalar(outer.bytes, field) * unit).toFixed(4)) };
    return { field, value, sign, unit };
  }

  function locateAxisNumericFields(outer){
    const segments = axisSegmentsByRole(outer);
    const summaries = outer?.records?.filter(record => record.type === 0x0017 && record.size === 60) || [];
    const styleGroups = findAxisStyleSections(outer);
    if(!segments || summaries.length !== 3 || !styleGroups || styleGroups.length !== 2){
      return null;
    }
    const byIndex = view(outer.bytes);
    if(hasSegmentedAxes(outer)) return null;
    const tickSettings = locateAxisThicknessModeRecords(outer) || [];
    const axes = {};
    [['x', 0, 0, 0], ['y', 3, 1, 1]].forEach(([name, segmentIndex, summaryIndex, styleIndex]) => {
      const segment = segments.get(segmentIndex);
      const summary = summaries[summaryIndex];
      const tick = styleGroups[styleIndex]?.tickRecord;
      if(!segment || !summary || !tick){
        return;
      }
      axes[name] = {
        geometry: { offset: segment.start + 30, type: 'uint16', value: byIndex.getUint16(segment.start + 30, true) },
        fontFamily: { offset: segment.start + 34, type: 'uint32', value: byIndex.getUint32(segment.start + 34, true) },
        fontSize: { offset: segment.start + 38, type: 'uint32', value: byIndex.getUint32(segment.start + 38, true) },
        fontSizeSetting: tickSettings.find(item => item.axisIndex === segmentIndex)?.fontSizePt || null,
        fontWeight: { offset: segment.start + 42, type: 'uint16', value: byIndex.getUint16(segment.start + 42, true) },
        numberFormat: { offset: segment.start + 84, type: 'uint16', value: byIndex.getUint16(segment.start + 84, true) },
        range: {
          mode: { offset: summary.start + 40, type: 'uint16', value: byIndex.getUint16(summary.start + 40, true) },
          min: { offset: segment.start + 2, mirrorOffset: summary.start + 16, type: 'float64', value: byIndex.getFloat64(segment.start + 2, true) },
          max: { offset: segment.start + 10, mirrorOffset: summary.start + 24, type: 'float64', value: byIndex.getFloat64(segment.start + 10, true) },
          interval: { offset: segment.start + 54, type: 'float64', value: byIndex.getFloat64(segment.start + 54, true) },
          tickStart: { offset: segment.start + 62, type: 'float64', value: byIndex.getFloat64(segment.start + 62, true) }
        },
        tickLength: axisTickLengthFields(byIndex, tick)
      };
    });
    const secondary = segments.get(6);
    if (!secondary) return null;
    const scales = outer.records.filter(record => record.type === 0x00A5 && record.size === 68);
    if (scales.length === 3) {
      [['x', 0], ['y', 1]].forEach(([axis, i]) => {
        axes[axis].range.settingsMode = { offset: scales[i].start + 4, type: 'uint16',
          value: byIndex.getUint16(scales[i].start + 4, true) };
        axes[axis].range.settingsFlags = { offset: scales[i].start + 6, type: 'uint16',
          value: byIndex.getUint16(scales[i].start + 6, true) };
        axes[axis].scale = {
          enabled: { offset: scales[i].start + 7, type: 'uint8' },
          code: { offset: scales[i].start + 64, type: 'uint16' },
          mirror: { offset: scales[i].start + 66, type: 'uint16' }
        };
      });
    }
    const frame = outer.records.filter(record => record.type === 0x00A3 && record.size === 10);
    if (frame.length === 1) {
      axes.frame = { offset: frame[0].start + 8, type: 'uint16' };
    }
    const gridRecords = outer.records.filter(record => record.type === 0x00A4 && record.size === 28);
    if (gridRecords.length === 2) {
      axes.grid = {};
      for (const record of gridRecords) {
        const code = byIndex.getUint16(record.start + 4, true);
        if (code === 8 || code === 9) {
          axes.grid[code === 8 ? 'x' : 'y'] = { offset: record.start + 18, type: 'uint16' };
        }
      }
    }
    axes.secondaryY = {
      geometry: { offset: secondary.start + 30, type: 'uint16',
        value: byIndex.getUint16(secondary.start + 30, true) }
    };
    return axes.x && axes.y ? axes : null;
  }

  // One validated native mode child owns multiple independent automatic
  // settings. Bit 0 selects automatic minor intervals; bit 1 selects
  // automatic thickness. Never clear a neighboring setting.
  function locateAxisModePayload(outer, axisIndex){
    const segment = axisSegmentsByRole(outer)?.get(axisIndex);
    if (!segment || segment.size !== 134) return null;
    const records = childrenOf(outer,segment).filter(record=>record.type===0x00AD);
    if (records.length!==1 || records[0].size!==41) return null;
    const record = records[0], data = view(outer.bytes);
    if (data.getUint32(record.start,true)!==5) return null;
    const fontSize = data.getFloat32(record.start+33,true);
    if (!Number.isFinite(fontSize) || fontSize<1 || fontSize>128) return null;
    return {segment,record,flags:data.getUint32(record.start+29,true),
      segmentFlags:data.getUint16(segment.start+26,true),
      tail:data.getUint32(record.start+37,true),
      fontSizePt:{...nativeScalarField(record,33,'float32'),value:fontSize}};
  }

  // The font-size scalar is independent of the thickness/minor-tick mode
  // profile. Native continuation and alternate-label records have the same
  // size authority but different trailing words.
  function locateAxisFontSizeSetting(outer,axisIndex){
    const payload = locateAxisModePayload(outer,axisIndex);
    if (!payload || (payload.flags&~7)!==0) return null;
    const {tail,segmentFlags,fontSizePt}=payload;
    const continuation = axisIndex%3===1 && (segmentFlags&0x7000)===0x1000;
    if (tail===46 || (tail===0 && continuation)
      || (tail===0x1002E && (segmentFlags&0x40)!==0)) return fontSizePt;
    return null;
  }

  function locateAxisModeRecord(outer, axisIndex, {allowExplicitAlternateLabels=false}={}){
    const payload = locateAxisModePayload(outer,axisIndex);
    if (!payload || (payload.flags&~7)!==0) return null;
    // The alternate-label profile is verified for an already explicit
    // stroke. Its automatic-width transition has not been established.
    const explicitAlternate = allowExplicitAlternateLabels
      && payload.tail===0x1002E && (payload.segmentFlags&0x40)!==0
      && (payload.flags&2)===0;
    if (payload.tail!==46 && !explicitAlternate) return null;
    const {record,flags,fontSizePt}=payload;
    return {axisIndex,offset:record.start+29,length:4,flags,
      fontSizePtRecord:record,fontSizePt};
  }

  function locateAxisThicknessModeRecords(outer){
    const result = [0, 3].map(index => locateAxisModeRecord(outer,index,{allowExplicitAlternateLabels:true}));
    return result.every(Boolean) ? result : null;
  }

  function readAxisFrameCode(data, records){
    if(records.length !== 1) return null;
    const { size, start } = records[0];
    return size === 10
      && data.getUint16(start, true) === 1
      && data.getUint16(start + 2, true) === 0
      && data.getUint32(start + 4, true) === 1
      ? data.getUint16(start + 8, true) : null;
  }

  // The graph flag selects offset axes; the gap itself lives on the three
  // primary axis segments. Their domain-to-drawing scale independently
  // corroborates the gap (the unused split segments have different fields).
  function locateCartesianOffsetFields(outer){
    const segments = axisSegmentsByRole(outer);
    if(!segments) return null;
    const data = view(outer.bytes);
    // The verified profile has a single active segment per axis. The other
    // segments retain a default domain but have no coordinate scale.
    if([...segments].some(([index, segment]) => index % 3 !== 0
      && (segment.size !== 134 || data.getFloat64(segment.start + 18, true) !== 0))) return null;
    const fields = [0, 3, 6].map(index => {
      const segment = segments.get(index);
      if(segment?.size !== 134) return null;
      const length = data.getUint16(segment.start + 30, true);
      const gap = data.getUint16(segment.start + 32, true);
      const span = data.getFloat64(segment.start + 10, true) - data.getFloat64(segment.start + 2, true);
      const scale = data.getFloat64(segment.start + 18, true);
      if(!(gap < length && Number.isFinite(span) && span > 0 && Number.isFinite(scale) && scale > 0)
        || Math.abs(scale - span / (length - gap)) > Math.abs(scale) * 1e-10) return null;
      return { length, gap, span, scaleOffset: segment.start + 18, gapOffset: segment.start + 32 };
    });
    if(fields.some(field => !field || field.gap !== fields[0]?.gap)) return null;
    return { fields, gap: fields[0].gap,
      gapPx: fields[0].gap * CSS_PIXELS_PER_INCH / GRAPHICS_UNITS_PER_INCH };
  }

  function readCartesianOffsetGap(outer){
    const geometry = locateCartesianOffsetFields(outer);
    return geometry?.gap > 0 ? geometry.gapPx : null;
  }

  function extractCartesianAxisPresentation(outer){
    const children = graphChildren(outer);
    const headers = children.filter(record => record.type === 0x0013);
    if(headers.length !== 1 || headers[0].size !== 48) return null;

    const { start } = headers[0];
    const data = view(outer.bytes);
    const frame = readAxisFrameCode(data, children.filter(record => record.type === 0x00A3));
    // The graph header mirrors the frame mode. Older graphs and editors can
    // populate only the legacy frame record, so keep that reader as a fallback.
    if(frame === null || frame > 2 || data.getUint16(start + 30, true) !== frame) return null;

    // Axis visibility and scale bars are independently selectable in Prism.
    const flags = outer.bytes[start + 29];
    const hideX = (flags & 0x08) !== 0;
    const hideY = (flags & 0x10) !== 0;
    if(hideX || hideY){
      const axisVisibility = hideX ? (hideY ? 'neither' : 'y') : 'x';
      const xScaleBar = hideX && (flags & 0x20) !== 0;
      const yScaleBar = hideY && (flags & 0x40) !== 0;
      return { frameStyle: 'none', axisVisibility, scaleBars: {
        enabled: xScaleBar || yScaleBar,
        ...(hideX && hideY && xScaleBar !== yScaleBar ? { axes: xScaleBar ? 'x' : 'y' } : {})
      } };
    }

    const offset = (outer.bytes[start + 28] & 0x02) !== 0;
    const inward = (outer.bytes[start + 47] & 0x08) !== 0;
    const frameStyle = frame === 2 ? (inward ? 'inward' : 'mirrored')
      : frame === 1 ? 'plain' : offset ? 'offset' : 'none';
    const gapPx = frameStyle === 'offset' ? readCartesianOffsetGap(outer) : null;
    return { frameStyle, axisVisibility: 'both',
      ...(gapPx !== null ? { offset: { mode: 'manual', gapPx } } : {}) };
  }

  function extractAxisFrameGrid(outer, tree = null){
    if(!outer?.bytes || !Array.isArray(outer.records)){
      return null;
    }
    const data = view(outer.bytes);
    const frameRecords = outer.records.filter(record => record.type === 0x00A3);
    const gridRecords = outer.records.filter(record => record.type === 0x00A4);
    const frame = readAxisFrameCode(data, frameRecords);
    const showFrame = frame === 0 || frame === 1 ? frame === 1
      : frame === 2 && extractCartesianAxisPresentation(outer)?.axisVisibility === 'both' ? true : null;
    let gridAxes = null;
    if(gridRecords.length === 2){
      const byCode = new Map();
      let valid = true;
      gridRecords.forEach(record => {
        if(![24, 28].includes(record.size)){
          valid = false;
          return;
        }
        const start = record.start;
        const code = data.getUint16(start + 4, true);
        const mirroredCode = data.getUint16(start + 20, true);
        const enabled = data.getUint16(start + 18, true);
        // The 24-byte legacy layout has no spacing float. Never read from
        // the following record while validating its unrelated fields.
        const spacing = record.size === 28 ? data.getFloat32(start + 24, true) : null;
        if(![2, 3].includes(data.getUint16(start, true))
          || data.getUint16(start + 2, true) !== 0
          || data.getUint16(start + 6, true) !== 0
          || data.getUint32(start + 8, true) !== (code === 8 ? 2 : 0)
          // Prism Save As mirrors each XY grid-line color into this COLORREF
          // field. Its upper byte is reserved; requiring the whole field to
          // stay zero makes otherwise valid recolored grids undecodable.
          || (record.size === 28 && data.getUint32(start + 12, true) > 0x00ffffff)
          || (record.size === 28 && data.getUint16(start + 16, true) !== 0)
          || (record.size === 28 && data.getUint16(start + 22, true) !== 0)
          || ![8, 9].includes(code)
          || mirroredCode !== code
          || enabled > 1
          || (record.size === 28 && (!Number.isFinite(spacing) || spacing <= 0))
          || byCode.has(code)){
          valid = false;
          return;
        }
        byCode.set(code, enabled === 1);
      });
      if(valid && byCode.size === 2 && byCode.has(8) && byCode.has(9)){
        // Controlled Prism files identify code 9 as Y-axis grid lines
        // and code 8 as X-axis grid lines. Keep the axes separate so consumers
        // with only a combined grid toggle can fail closed on asymmetric styles.
        gridAxes = { x: byCode.get(8), y: byCode.get(9) };
      }
    }
    const result = showFrame === null && !gridAxes ? {} : { showFrame, gridAxes };
    const gridLines = tree instanceof Map ? tree.get('PCFF_GridLine_Array') : null;
    if(Array.isArray(gridLines) && gridLines.length === 2){
      const colors = gridLines.map(item => colorFromRgba(item));
      if(colors.every(Boolean)){
        result.gridColors = { x: colors[0], y: colors[1] };
        if(colors[0].rgba.every((value, index) => value === colors[1].rgba[index])){
          result.gridStyle = { color: colors[0].hex,
            transparency: Number(((1 - colors[0].opacity) * 100).toFixed(2)) };
        }
      }
    }
    return Object.keys(result).length ? result : null;
  }

  function locateAxisGridColorMirrors(outer, tree){
    const gridLines = tree instanceof Map ? tree.get('PCFF_GridLine_Array') : null;
    const gridAxes = extractAxisFrameGrid(outer)?.gridAxes;
    if(!Array.isArray(gridLines) || gridLines.length !== 2 || !gridAxes
      || ![gridAxes.x, gridAxes.y].every(value => typeof value === 'boolean')) return null;
    const colors = gridLines.map(item => colorFromRgba(item));
    if(colors.some(color => !color) || !colors[0].rgba.every((value, index) => value === colors[1].rgba[index])) return null;
    const records = outer.records.filter(record => record.type === 0x00A4 && record.size === 28);
    if(records.length !== 2) return null;
    const data = view(outer.bytes);
    const rgb = colors[0].rgba[0] | (colors[0].rgba[1] << 8) | (colors[0].rgba[2] << 16);
    const byCode = new Map(records.map(record => [data.getUint16(record.start + 4, true), record]));
    if(!byCode.has(8) || !byCode.has(9) || records.some(record => data.getUint32(record.start + 12, true) !== rgb)) return null;
    return gridLines.map((leaf, index) => ({ axis: index === 0 ? 'x' : 'y', leaf,
      color: colors[index], colorOffset: byCode.get(index === 0 ? 8 : 9).start + 12 }));
  }

  function colorFromRgba(value){
    if(!value || value.type !== 1 || value.bytes?.length !== 4){
      return null;
    }
    const rgba = Array.from(value.bytes);
    return {
      rgba,
      hex: '#' + rgba.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join(''),
      opacity: Number((rgba[3] / 255).toFixed(4))
    };
  }

  function colorFromRecord(bytes, offset){
    if(!bytes || offset < 0 || offset + 4 > bytes.length){
      return null;
    }
    return colorFromRgba({ type: 1, bytes: bytes.subarray(offset, offset + 4) });
  }

  function decodeColumnBorderThicknessPoints(encodedValue){
    if(!Number.isFinite(encodedValue) || encodedValue < 0){
      return null;
    }
    if(encodedValue === 0){
      return 0;
    }
    const points = encodedValue / 6 - 1;
    return points >= 0 ? Number(points.toFixed(4)) : null;
  }

  function readSeriesBodyBorderThickness(data, style, schema){
    if(schema === 'rgba'){
      const encodedValue = data.getFloat32(style.start + 265, true);
      return { encodedValue, points: decodeColumnBorderThicknessPoints(encodedValue) };
    }
    if(schema === 'legacy'){
      // Prism 6 reads the body width from the style record. The plot
      // record's copy can differ without changing the rendered outline.
      const encodedValue = data.getUint8(style.start + 149);
      const points = encodedValue === 0 ? 0 : encodedValue === 8 ? 0.5 : encodedValue >= 9 ? encodedValue - 8 : null;
      if(points !== null) return { encodedValue, points };
    }
    return null;
  }

  function indexedSeriesRecords(records, data, outer, tables = []){
    const vectors = graphChildren(outer).filter(record => record.type === 0x0015);
    if(!records.length || vectors.length !== 1){ return null; }
    const vector = vectors[0];
    if(vector.size < 4){ return null; }
    const count = data.getUint32(vector.start, true);
    if(count > records.length || vector.size !== 4 + count * 4){ return null; }
    const ids = Array.from({ length: count }, (_, index) => data.getUint32(vector.start + 4 + index * 4, true));
    const objectIds = records.map(record => data.getUint16(record.start, true));
    if(new Set(objectIds).size !== records.length || new Set(ids).size !== count
      || ids.some(id => !objectIds.includes(id))){ return null; }
    // Plot records carry the source dataset ID directly. Resolve that foreign
    // key against the PZFX table directory before considering parallel vector
    // order: input references may also contain shared X datasets or duplicates.
    const plotDataSetIds = records.map(record => data.getUint16(record.start + 4, true));
    const graphReferences = graphInputReferences(outer);
    const positionalExclusions = count === records.length && graphReferences?.length === count
      && graphReferences.includes(0xFFFFFFFF);
    // The input vector contains dataset references, while the plot vector
    // contains drawing objects. They are not parallel: references may repeat,
    // and an identity/reference line has a plot but no source dataset.
    const sourceIds = [...new Set((graphReferences || []).filter(isSourceDataSetReference))];
    const isReference = id => id === 0xFFFF || id === 0xFFFD;
    if(sourceIds.length && records.every(record => record.type === 0x8028 && record.size === 144)
      && plotDataSetIds.every(id => sourceIds.includes(id) || isReference(id))){
      const seen = new Set();
      let referenceIndex = sourceIds.length;
      return plotDataSetIds.map((id, index) => {
        if(!ids.includes(objectIds[index])) return null;
        if(isReference(id)) return !positionalExclusions
          && data.getUint16(records[index].start + 2, true) === 0 ? referenceIndex++ : null;
        // Old graph records can retain retired plots of the same dataset.
        // The first drawing object owns its visible series; don't duplicate
        // the source data or let retired styles replace the active record.
        if(seen.has(id)) return null;
        seen.add(id);
        return sourceIds.indexOf(id);
      });
    }
    if(count !== records.length || objectIds.some(id => !ids.includes(id))) return null;
    const plotTables = !positionalExclusions && records.every(record => record.type === 0x8028 && record.size === 144)
      && plotDataSetIds.every(Number.isInteger) && new Set(plotDataSetIds).size === count
      ? tables.filter(table => Array.isArray(table.dataSets) && table.dataSets.length
        && plotDataSetIds.every(id => table.dataSets.includes(id))
        && (graphReferences || []).filter(isSourceDataSetReference).every(id => table.dataSets.includes(id))) : [];
    if(plotTables.length === 1){
      const tableDataSets = plotTables[0].dataSets;
      const activeReferences = [...new Set((graphReferences || []).filter(isSourceDataSetReference))];
      if(activeReferences.length && plotDataSetIds.every(id => activeReferences.includes(id))){
        return plotDataSetIds.map(id => activeReferences.indexOf(id));
      }
      if(!activeReferences.length){ return plotDataSetIds.map(id => tableDataSets.indexOf(id)); }
    }
    const references = graphInputReferences(outer);
    if(!references || references.length !== count){ return null; }
    let activeIndex = 0;
    const positions = new Map(ids.map((id, index) => [id, isSourceDataSetReference(references[index]) ? activeIndex++ : null]));
    const indices = records.map(record => positions.get(data.getUint16(record.start, true)));
    return positions.size === count && new Set(objectIds).size === count && objectIds.every(id => positions.has(id))
      ? indices : null;
  }

  function graphInputReferences(outer){
    const vectors = graphChildren(outer).filter(record => record.type === 0x0016);
    if(vectors.length !== 1 || vectors[0].size < 2){ return null; }
    const record = vectors[0], data = view(outer.bytes);
    const count = data.getUint16(record.start, true);
    return record.size === 2 + count * 12
      ? Array.from({ length: count }, (_, index) => data.getUint32(record.start + 2 + index * 12, true)) : null;
  }

  function isSourceDataSetReference(id){
    // -1 is an excluded slot; -3 is a generated reference/identity line.
    // Both can occur in the input vector without owning a source table.
    return id !== 0xFFFFFFFF && id !== 0xFFFFFFFD;
  }

  function sectionName(outer, section){
    const names = childrenOf(outer, section).filter(record => [0x0009, 0x1009].includes(record.type));
    if(names.length !== 1 || names[0].size > 8192){ return ''; }
    const record = names[0];
    try{
      return text(outer.bytes.subarray(record.start, record.start + record.size),
        record.type === 0x1009 ? 'utf-8' : 'windows-1252').replace(/\0$/, '');
    }catch(_err){ return ''; }
  }

  function tableDirectory(outer){
    const data = view(outer.bytes);
    return outer.records.filter(record => record.type === 0x8008 && record.depth === 1 && record.size === 2)
      .map(section => {
        const records = childrenOf(outer, section).filter(record => record.type === 0x000D);
        const columns = records.map(record => {
          const rawBytes = outer.bytes.slice(record.start, record.start + record.size);
          if(record.size < 12){ return { valid: false, size: record.size, rawBytes }; }
          const repeatCount = data.getUint32(record.start + 8, true);
          const availableEntries = Math.floor((record.size - 12) / 12);
          const expectedSize = 12 + repeatCount * 12;
          if(repeatCount < 1 || repeatCount > availableEntries || !Number.isSafeInteger(expectedSize)
            || expectedSize !== record.size){
            return { valid: false, size: record.size, repeatCount, rawBytes };
          }
          return {
            valid: true,
            index: data.getUint32(record.start, true),
            id: data.getUint32(record.start + 4, true),
            repeatCount,
            rawRepeatBytes: outer.bytes.slice(record.start + 12, record.start + record.size)
          };
        });
        const byPosition = columns.filter(column => column.valid)
          .sort((a, b) => a.index - b.index);
        // Prism retains deleted/unused dataset slots as 0xFFFFFFFF. Those
        // entries have no dataset identity, but their positions still match
        // empty YColumn elements in the PZFX table. Keep the physical slot
        // indexes separately from the compact list of live dataset IDs.
        const live = byPosition.filter(column => column.id !== 0xFFFFFFFF);
        const valid = records.length > 0 && columns.every(column => column.valid)
          && byPosition.every((column, index) => column.index === index)
          && live.length > 0 && new Set(live.map(column => column.id)).size === live.length;
        return { id: `Table${data.getUint16(section.start, true)}`, name: sectionName(outer, section),
          directoryStatus: records.length === 0 ? 'empty' : (valid ? 'valid' : 'invalid'),
          directoryColumns: columns,
          dataSets: valid ? live.map(column => column.id) : [],
          dataSetSlots: valid ? live.map(column => column.index) : [] };
      });
  }

  // Project-level dependency evidence, independent of analysis parameters.
  // Both the directory and the dataset's own 0x800f record must identify its
  // table/analysis owner. An analysis's input vector must agree with its
  // independent mirror, and result tables must point back to that analysis.
  // This is lineage only: it never authorizes an executable recipe.
  // The legacy replicated option profile is independently native-recomputed:
  // Prism uses row averages even when the paired modern file uses individuals.
  // Keep the option profiles distinct and bind each to its actual source format.
  function decodeLegacyLinearRegression(outer, section, tag, record){
    if(tag?.size !== 16 || record?.size !== 1352) return null;
    const data = view(outer.bytes), start = record.start;
    const u16 = offset => data.getUint16(start + offset, true);
    const u32 = offset => data.getUint32(start + offset, true);
    const f64 = offset => data.getFloat64(start + offset, true);
    const uniform = (from, to, value) => outer.bytes.subarray(start + from, start + to)
      .every(byte => byte === value);
    const flags = u32(0);
    const replicated = flags === 0x02006000;
    if(!replicated && ![0x10,0x10010,0x20010].includes(flags)) return null;
    const tag16 = offset => data.getUint16(tag.start + offset,true);
    if(tag16(0) !== 1 || tag16(2) !== 0 || tag16(6) !== 1
      || data.getUint32(tag.start+8,true) !== 0 || tag16(12) !== 65535
      || tag16(14) !== (replicated ? 1 : 65535)
      // The replicated profile has a distinct fixed tag field. Native
      // source/analysis identity is still resolved by reciprocal lineage.
      || tag16(4) !== (replicated ? 1 : data.getUint16(section.start,true))
      || u32(4) !== 0xb1eab0 || !uniform(8,980,0)
      || !uniform(980,984,255) || u32(984) !== 3 || !uniform(988,1060,255)
      || u32(1260) !== (replicated ? 0 : 1)
      || u32(1264) !== 0 || u32(1348) !== 0) return null;
    const unused = 65535;
    const fields = replicated
      ? [100,0,unused,unused,unused,2,4,0,6,...Array(11).fill(unused)]
      : [100,...Array(5).fill(unused),4,0,2,...Array(11).fill(unused)];
    const longFields = fields.map((value,i) => value !== unused ? value
      : (replicated || i===2 ? 0xffffffff : 0x7fffffff));
    if(fields.some((value,i) => u16(1060+2*i)!==value || u32(1268+4*i)!==longFields[i])) return null;
    const minX=f64(1116),maxX=f64(1124);
    if(!Number.isFinite(minX) || !Number.isFinite(maxX) || minX>=maxX) return null;
    const values=[0,0,minX,maxX,minX,maxX,0,0,1,1,
      ...Array(10).fill(replicated ? 0 : Number.MAX_VALUE)];
    if(values.some((value,i)=>f64(1100+8*i)!==value)) return null;
    return {
      analysisClass:'SIMPLE_LINEAR_REGRESSION',
      olsSourceDataFormat:replicated ? 'y_replicates' : 'y_single',
      parameters:{
        '@class':'AnalysisParameters',
        '$id':'analyses/simple_linear_regression/parameters.schema.json',
        version:'0.0.0',
        content:{
          data:{handleReplicatesAs:'AVERAGE'},
          model:{constrainLineToFixedPoint:false,fixedPoint:{x:0,y:0}},
          calc:{xCI:{enabled:flags!==0x20010,y:0},yCI:{enabled:flags!==0x10010,x:0},
            interpolation:false,modelComparisonTest:false,departureFromLinearityTest:false},
          graph:{residualPlot:false,regressionLineRange:{minX:{isAuto:true,value:minX},maxX:{isAuto:true,value:maxX}},
            regressionLineBands:{type:'NONE',level:95}},
          output:{significantDigitCount:4,pValueStyle:{type:'P_VALUE_STYLE_GP',decimalDigitCount:replicated ? 6 : 2}}
        }
      }
    };
  }

  function extractLegacyAnalysisLineage(outer){
    const data = view(outer.bytes);
    const sections = type => outer.records.filter(r => r.type === type && r.depth === 1 && r.size === 2);
    const fen = section => data.getUint16(section.start, true);
    const uniqueChild = (section, type) => {
      const records = childrenOf(outer, section).filter(record => record.type === type);
      return records.length === 1 ? records[0] : null;
    };
    const countedWords = record => {
      if(!record || record.size < 4) return null;
      const count = data.getUint32(record.start, true);
      return record.size === 4 + 4 * count
        ? Array.from({length:count}, (_, i) => data.getUint32(record.start + 4 + 4*i, true)) : null;
    };
    const tableSections = sections(0x8008);
    const analysisSections = sections(0x8039);
    const calculatedSections = sections(0x80e1);
    const matchingChild = (definition, calculated, type, size) => {
      const original = uniqueChild(definition, type), copy = uniqueChild(calculated, type);
      return original && copy && original.size === copy.size && (size == null || original.size === size)
        && outer.bytes.subarray(original.start, original.start + original.size)
          .every((byte, i) => byte === outer.bytes[copy.start + i]);
    };
    const inputSection = definition => {
      const sources = uniqueChild(definition, 0x3b);
      // Some legacy nonlinear fit definitions keep an empty input list. The
      // corresponding calculated record carries the actual input identities.
      // Compare both records before attributing results. This proves lineage
      // only, without using stored results or qualifying a fit recipe.
      if(sources?.size !== 4 || data.getUint32(sources.start, true) !== 0) return definition;
      const inputs = uniqueChild(definition, 0x3d), mirror = uniqueChild(definition, 0xa0);
      const tag = uniqueChild(definition, 0x3a);
      if(inputs?.size !== 2 || data.getUint16(inputs.start, true) !== 0
        || mirror?.size !== 8 || data.getUint32(mirror.start, true) !== 2
        || tag?.size !== 16 || data.getUint16(tag.start, true) !== 0
        || ![0, 5].includes(data.getUint16(tag.start + 2, true))) return definition;
      const matches = calculatedSections.filter(section => fen(section) === fen(definition));
      if(matches.length !== 1) return definition;
      const calculated = matches[0];
      const calculatedMirror = uniqueChild(calculated, 0xa0);
      if(!calculatedMirror || calculatedMirror.size < 8
        || data.getUint32(calculatedMirror.start + 4, true) !== data.getUint32(mirror.start + 4, true)
        || !matchingChild(definition, calculated, 0x3a, 16)
        || !matchingChild(definition, calculated, 0x3c)
        || !matchingChild(definition, calculated, 0x46, 1352)) return definition;
      return calculated;
    };
    const directories = tableDirectory(outer);
    const tables = directories.flatMap(directory => {
      if(directory.directoryStatus !== 'valid') return [];
      const matches = tableSections.filter(section => directory.id === `Table${fen(section)}`);
      if(matches.length !== 1) return [];
      const section = matches[0];
      const byDataset = new Map();
      for(const record of childrenOf(outer, section)){
        if(record.type !== 0x800f || record.size !== 60) continue;
        const id = data.getUint32(record.start, true);
        if(!byDataset.has(id)) byDataset.set(id, []);
        byDataset.get(id).push(record);
      }
      const owners = directory.dataSets.map(id => byDataset.get(id) || []);
      if(owners.some(records => records.length !== 1
        || data.getUint32(records[0].start + 16, true) !== fen(section))) return [];
      const analysisIds = new Set(owners.map(([record]) => data.getUint32(record.start + 12, true)));
      if(analysisIds.size !== 1) return [];
      const analysisId = [...analysisIds][0];
      return [{ id:directory.id, fenId:fen(section), name:directory.name,
        analysisId:analysisId === 0xffffffff ? null : analysisId,
        columnCount:directory.directoryColumns.length,
        datasets:directory.dataSets.map((id,i) => ({id,slot:directory.dataSetSlots[i]})) }];
    });
    const tableByFen = new Map(tables.map(table => [table.fenId, table]));
    const ownersByDataset = new Map();
    for(const table of tables){
      for(const dataset of table.datasets){
        if(!ownersByDataset.has(dataset.id)) ownersByDataset.set(dataset.id, []);
        ownersByDataset.get(dataset.id).push(table.fenId);
      }
    }
    const analyses = analysisSections.flatMap(section => {
      const id = fen(section);
      if(analysisSections.filter(candidate => fen(candidate) === id).length !== 1) return [];
      const actual = inputSection(section);
      const sources = countedWords(uniqueChild(actual, 0x3b));
      const outputs = countedWords(uniqueChild(section, 0x3c));
      const inputs = uniqueChild(actual, 0x3d);
      const mirror = uniqueChild(actual, 0xa0);
      if(!sources?.length || new Set(sources).size !== sources.length
        || sources.some(source => !tableByFen.has(source))
        || !outputs || !inputs || inputs.size < 2 || !mirror || mirror.size < 8) return [];
      const n = data.getUint16(inputs.start, true);
      if(!n || inputs.size !== 2 + 12*n || mirror.size !== 8 + 32*n
        || data.getUint32(mirror.start,true) !== 2 || data.getUint32(mirror.start+4,true) !== n) return [];
      const datasetIds = Array.from({length:n}, (_,i) => data.getUint32(inputs.start+2+12*i,true));
      if(new Set(datasetIds).size !== n || datasetIds.some((dataset,i) => {
        const owners = ownersByDataset.get(dataset) || [];
        return owners.length !== 1 || !sources.includes(owners[0])
          || dataset !== data.getUint32(mirror.start+8+32*i,true);
      }) || sources.some(source => !datasetIds.some(dataset => ownersByDataset.get(dataset)[0] === source))) return [];
      const resultFens = outputs.filter(value => value !== 0xffffffff);
      const reverse = tables.filter(table => table.analysisId === id);
      if(!resultFens.length || new Set(resultFens).size !== resultFens.length
        || resultFens.some(value => tableByFen.get(value)?.analysisId !== id)
        || reverse.length !== resultFens.length
        || reverse.some(table => !resultFens.includes(table.fenId))) return [];
      const recipe = decodeLegacyLinearRegression(outer,section,uniqueChild(section,0x3a),uniqueChild(section,0x46));
      return [{ id, title:sectionName(outer,section), sourceTableIds:sources.map(value => `Table${value}`),
        inputDatasetIds:datasetIds, resultTableIds:resultFens.map(value => `Table${value}`), ...recipe }];
    });
    return { tables, analyses, analysisDefinitionCount:analysisSections.length };
  }

  // Legacy analysis option block: paired 16/32-bit fields, fixed header,
  // and a bounded option profile verified against Prism's native conversion.
  // Unknown flags/options deliberately do not authorize a calculation.
  function decodeLegacyOrdinaryAnova(outer, record){
    if(record?.size !== 1352) return null;
    const data = view(outer.bytes), start = record.start;
    const u16 = offset => data.getUint16(start + offset, true);
    const u32 = offset => data.getUint32(start + offset, true);
    const f64 = offset => data.getFloat64(start + offset, true);
    const uniform = (from, to, value) => outer.bytes.subarray(start + from, start + to)
      .every(byte => byte === value);
    if(u32(0) !== 0x1806 || u32(4) !== 3688
      || !uniform(8, 980, 0) || !uniform(980, 1060, 255)
      || u32(1260) !== 5 || u32(1264) !== 1 || u32(1348) !== 0) return null;
    const fields = Array.from({length: 20}, (_, i) => u16(1060 + 2 * i));
    if(fields.some((value, i) => (value === 65535 ? 0xffffffff : value) !== u32(1268 + 4 * i))) return null;
    const confidence = u16(1060), methodCode = u16(1064), scopeCode = u16(1078);
    const variant = u16(1086), alpha = u16(1092), referenceSlot = u16(1066);
    const method = ({
      '1/1/0': 'TUKEY', '5/2/2': 'DUNNET', '3/1/1': 'BONFERRONI_SIDAK',
      '4/2/1': 'BONFERRONI_SIDAK'
    })[`${methodCode}/${scopeCode}/${variant}`];
    // Remaining settings are the verified ordinary, unpaired, adjusted-p
    // profile. The two observed values of the inactive option at 1140
    // produce identical active parameters on native conversion.
    // Native control selections 0, 1 and 2 independently vary both
    // control fields (1066/1080) and their 32-bit mirrors. These are source
    // column slots, not the sparse comparison directory positions.
    const expected = [confidence,4,methodCode,referenceSlot,0,1,0,0,1,scopeCode,referenceSlot,0,1,variant,65535,500,alpha,4,0,1];
    if(!method || fields.some((value,i) => value !== expected[i])
      || confidence !== 95 || alpha !== 500) return null;
    const doubles = [Number.MAX_VALUE,3,6,0,1,null,0,0,1,1,
      ...Array(10).fill(Number.MAX_VALUE)];
    if(doubles.some((value,i) => value !== null && f64(1100 + i * 8) !== value)
      || ![0,2].includes(f64(1140))) return null;
    return { design: 'ORDINARY_ANOVA', method, scope: scopeCode === 1 ? 'ALL_VS_ALL' : 'CONTROL_VS_ALL',
      significanceLevel: alpha / 10000, referenceSlot };
  }

  // Decode the project-level analysis and comparison directories before
  // splitting a PZFX template into graph sections. Never use cached results.
  function extractLegacyOneWayAnalyses(outer){
    const data = view(outer.bytes);
    const sections = type => outer.records.filter(r => r.type === type && r.depth === 1 && r.size === 2);
    const unique = (section, type) => {
      const records = childrenOf(outer, section).filter(r => r.type === type);
      return records.length === 1 ? records[0] : null;
    };
    const fen = section => data.getUint16(section.start, true);
    const definitions = sections(0x8039), calculated = sections(0x80e1);
    const tables = tableDirectory(outer);
    const tableSections = sections(0x8008);
    const results = [];
    for(const section of calculated){
      const id = fen(section);
      const mirrors = definitions.filter(item => fen(item) === id);
      if(mirrors.length !== 1 || calculated.filter(item => fen(item) === id).length !== 1) continue;
      const mirror = mirrors[0], record = unique(section, 0x46), mirrorRecord = unique(mirror, 0x46);
      const recipe = decodeLegacyOrdinaryAnova(outer, record);
      if(!recipe || mirrorRecord?.size !== record.size
        || !outer.bytes.subarray(record.start, record.start + record.size).every(
          (byte,i) => byte === outer.bytes[mirrorRecord.start + i])) continue;
      const tag = unique(section, 0x3a), mirrorTag = unique(mirror, 0x3a);
      const source = unique(section, 0x3b), inputs = unique(section, 0x3d), inputMirror = unique(section, 0xa0);
      if(tag?.size !== 16 || mirrorTag?.size !== 16
        || data.getInt16(tag.start, true) !== 19 || data.getInt16(mirrorTag.start, true) !== -19
        || data.getUint16(tag.start + 4, true) !== id || data.getUint16(mirrorTag.start + 4, true) !== id
        || source?.size !== 8 || data.getUint32(source.start, true) !== 1
        || !inputs || inputs.size < 2 || !inputMirror || inputMirror.size < 8) continue;
      const tableFen = data.getUint32(source.start + 4, true);
      const tableId = `Table${tableFen}`;
      const owners = tables.filter(table => table.id === tableId && table.directoryStatus === 'valid');
      const ownerSections = tableSections.filter(item => fen(item) === tableFen);
      if(owners.length !== 1 || ownerSections.length !== 1) continue;
      const table = owners[0], n = data.getUint16(inputs.start, true);
      if(n < 3 || n !== table.dataSets.length || !table.dataSetSlots.includes(recipe.referenceSlot)
        || inputs.size !== 2 + 12*n
        || inputMirror.size !== 8 + 32*n || data.getUint32(inputMirror.start, true) !== 2
        || data.getUint32(inputMirror.start + 4, true) !== n) continue;
      const ids = [];
      for(let i=0;i<n;i++){
        const a = inputs.start + 2 + 12*i, b = inputMirror.start + 8 + 32*i;
        const dataset = data.getUint32(a, true), flags = data.getUint32(a + 4, true);
        if(![0,1].includes(flags) || data.getUint32(a + 8, true) !== 0xffffffff
          || data.getUint32(b, true) !== dataset || data.getUint32(b + 4, true) !== flags
          || !outer.bytes.subarray(b + 8,b + 32).every(byte => byte === 255)) break;
        ids.push(dataset);
      }
      if(ids.length !== n || ids.some((dataset,i) => dataset !== table.dataSets[i])) continue;
      const directory = unique(ownerSections[0], 0x200c);
      if(!directory || directory.size < 24) continue;
      const d = directory.start, count = data.getUint32(d + 8, true);
      if(data.getUint32(d,true) !== 24 || data.getUint32(d + 4,true) !== tableFen
        || data.getUint32(d + 12,true) !== 0 || data.getUint32(d + 20,true) !== 12
        || count < n || directory.size !== 24 + count*12) continue;
      const comparisonIds = [];
      for(let i=0;i<count;i++){
        const offset = d + 24 + i*12;
        if(data.getUint32(offset + 4,true) !== 0xffffffff || data.getUint32(offset + 8,true) !== 0) break;
        comparisonIds.push(data.getUint32(offset,true));
      }
      if(comparisonIds.length !== count || new Set(comparisonIds).size !== count
        || !ids.every(dataset => comparisonIds.includes(dataset))) continue;
      // Directory slots can include deleted datasets. Map to physical XML
      // columns through live dataset identity, not the compact list index.
      results.push({ fenId: id, title: sectionName(outer, section), tableId, tableName: table.name,
        datasetIds: ids, sourceSlots: table.dataSetSlots.slice(), comparisonSlots: comparisonIds.map(dataset => {
          const index = ids.indexOf(dataset);
          return index < 0 ? -1 : table.dataSetSlots[index];
        }), recipe, recordOffset: record.offset });
    }
    return results;
  }

  function graphSourceReferences(outer){
    const vectors = graphChildren(outer).filter(record => record.type === 0x0016);
    if(!vectors.length){ return { status: 'absent', ids: [], datasets: [] }; }
    const references = graphInputReferences(outer);
    if(!references){ return { status: 'invalid', ids: [], datasets: [] }; }
    const ids = references.filter(isSourceDataSetReference);
    return { status: ids.length ? 'present' : 'empty', ids,
      datasets: [...new Set(ids)].map(id => ({ id })) };
  }

  function associateGraphSource(sourceReferences, tables){
    const references = Array.isArray(sourceReferences?.ids) ? sourceReferences.ids : [];
    const uniqueReferences = [...new Set(references)];
    if(!references.length){
      const reason = sourceReferences?.status === 'absent'
        ? 'source-references-absent'
        : (sourceReferences?.status === 'empty' ? 'source-references-empty' : 'source-references-invalid');
      return { status: 'unresolved', reason };
    }
    // A graph may plot only a subset of a table's datasets. Dataset identity
    // still resolves to the source table; duplicate references and unused
    // columns do not change which table owns those datasets.
    const matches = tables.filter(table => Array.isArray(table.dataSets) && table.dataSets.length
      && uniqueReferences.every(id => table.dataSets.includes(id)));
    if(matches.length !== 1){
      return { status: 'unresolved', reason: 'source-references-unmapped' };
    }
    const table = matches[0];
    // Graph input IDs identify live datasets, but XML YColumn selection uses
    // physical directory slots. A live dataset after vacant slots cannot be
    // addressed by its index in the compact live-ID list.
    const columnIndices = uniqueReferences.map(id => {
      const liveIndex = table.dataSets.indexOf(id);
      return Array.isArray(table.dataSetSlots) ? table.dataSetSlots[liveIndex] : liveIndex;
    });
    return { status: 'matched', tableId: table.id, tableName: table.name, columnIndices };
  }

  function seriesStyleSchema(record, plot, data){
    if(record.type !== 0x009C){ return ''; }
    if(record.size === 177){ return 'legacy'; }
    if(record.size === 249){ return 'rgba-short'; }
    // PZFX property-tree plots omit the eight-byte native suffix used by the
    // equivalent 313-byte record. All style fields consumed below precede it.
    if(record.size === 305){ return 'rgba'; }
    // The 317-byte variant appends a 32-bit dataset reference to the
    // 313-byte layout. Zero is a valid source ID; generated references
    // (-1 and -3) can use sign-extended 16-bit IDs in the plot header.
    if(record.size === 317){
      const id = data.getUint16(plot.start + 4, true);
      const reference = data.getUint32(record.start + 313, true);
      return reference === id
        || (id === 0xFFFF && reference === 0xFFFFFFFF)
        || (id === 0xFFFD && reference === 0xFFFFFFFD) ? 'rgba' : '';
    }
    // The 321-byte variant has a further zero trailing word.
    if(record.size === 313 || (record.size === 321 && data.getUint32(record.start + 317, true) === 0)){ return 'rgba'; }
    return '';
  }

  function seriesRecords(outer, tables = tableDirectory(outer)){
    const data = view(outer.bytes);
    const plots = outer.records.filter(record => record.type === 0x8028);
    if(!plots.length || plots.some(record => record.size !== 144)){ return null; }
    const indices = indexedSeriesRecords(plots, data, outer, tables);
    if(!indices){ return null; }
    const entries = plots.map((plot, index) => {
      const styles = childrenOf(outer, plot).filter(record => record.type === 0x009C && record.size !== 4);
      const style = styles.length === 1 ? styles[0] : null;
      return { plot, style, schema: style ? seriesStyleSchema(style, plot, data) : '', dataSetIndex: indices[index],
        plotObjectId: data.getUint16(plot.start, true) };
    });
    return entries;
  }

  function seriesStyleRecordSizes(outer){
    return outer.records.filter(record => record.type === 0x8028)
      .flatMap(plot => childrenOf(outer, plot).filter(record => record.type === 0x009C)
        .map(record => record.size));
  }

  // Shared raw RGBA / legacy COLORREF locations in the verified plot
  // profile. The inverse codec uses this same table for every paint edit.
  const seriesColorMirrors = Object.freeze(Object.fromEntries([
    ['connectlinecolor', 205, 68], ['fillcolor', 209, 72],
    ['bordercolor', 213, null], ['BarBoxBordercolor', 217, 76],
    ['patterncolor', 221, 80], ['errorcolor', 225, 84],
    ['symbolcolor', 229, 88], ['symbolBorderColor', 233, null]
  ].map(([key, styleOffset, plotOffset]) => [key, Object.freeze({ styleOffset, plotOffset })])));

  // Marker-size storage is determined by the verified 0x009c profile.
  // Legacy/short records end before the explicit float; their compact
  // byte is authoritative. Never read a field from the following record.
  function seriesSymbolSizeFields(data, record, schema){
    const symbolSize = { offset: record.start + 81, length: 1,
      value: data.getUint8(record.start + 81) };
    const explicitSymbolSize = schema === 'rgba'
      ? { offset: record.start + 289, length: 4, value: data.getFloat32(record.start + 289, true) }
      : null;
    // Prism may recalculate the compact byte when saving. The positive
    // explicit value retains the user choice in the extended profile.
    const choice = explicitSymbolSize?.value;
    return { symbolSize, explicitSymbolSize,
      effectiveSymbolSize: { value: Number.isFinite(choice) && choice > 0 ? choice : symbolSize.value } };
  }

  function extractSeriesStyles(outer, rootTree, tables = tableDirectory(outer)){
    const entries = seriesRecords(outer, tables);
    if(!entries){ return null; }
    const objectArray = rootTree instanceof Map ? rootTree.get('SEDObject_Array') : null;
    const plottedObjects = Array.isArray(objectArray) ? objectArray.filter(item => item instanceof Map
      && item.get('XYPlot_Map') instanceof Map) : [];
    if(rootTree && plottedObjects.length !== entries.length){ return null; }
    const data = view(outer.bytes);
    const result = [];
    for(const [index, entry] of entries.entries()){
      const { plot, style, schema, dataSetIndex, plotObjectId } = entry;
      if(dataSetIndex === null || !schema){ continue; }
      const properties = plottedObjects[index]?.get('XYPlot_Map');
      const start = style.start;
      const shapeA = outer.bytes[start + 34];
      const shapeB = outer.bytes[start + 109];
      const size = seriesSymbolSizeFields(data, style, schema).effectiveSymbolSize.value;
      if(shapeA !== shapeB || size > 32){ return null; }
      const basicOutline = shapeA >= 6 && shapeA <= 10;
      const centered = ({ 30: 'circle-dot', 36: 'square-dot', 31: 'circle-cross' })[shapeA];
      const symbolOutlined = basicOutline || !!centered;
      const baseShape = basicOutline ? shapeA - 5 : shapeA;
      const shape = ({ 1: 'square', 2: 'triangle-up', 3: 'triangle-down',
        4: 'diamond', 5: 'circle', 11: 'cross', 12: 'plus', 13: 'asterisk', 22: 'star' })[baseShape] || centered || '';
      const symbolBorderCode = outer.bytes[start + 157];
      const symbolBorderPoints = !shape ? null : !symbolOutlined ? 0 : symbolBorderCode === 7 ? 0.25
        : (symbolBorderCode === 8 ? 0.5 : (symbolBorderCode >= 9 && symbolBorderCode <= 136 ? symbolBorderCode - 8 : null));
      const color = key => {
        const { styleOffset: rgbaOffset, plotOffset: legacyOffset } = seriesColorMirrors[key];
        if(properties){ return colorFromRgba(properties.get(`PCFF_Plot::${key}`)); }
        if(schema === 'rgba'){ return colorFromRecord(outer.bytes, start + rgbaOffset); }
        if(schema === 'rgba-short'){ return null; }
        if(legacyOffset == null){ return null; }
        const offset = plot.start + legacyOffset;
        // Legacy COLORREF's high byte is reserved/system-color flags, not alpha.
        // Resolve literal RGB only; an unknown palette entry stays unsupported.
        return outer.bytes[offset + 3] === 0
          ? colorFromRgba({ type: 1, bytes: new Uint8Array([...outer.bytes.subarray(offset, offset + 3), 255]) }) : null;
      };
      const borderColor = color('BarBoxBordercolor');
      const symbolColor = color('symbolcolor')
        || (symbolOutlined ? { rgba: [255, 255, 255, 0], hex: '#ffffff', opacity: 0 } : null);
      const symbolBorderColor = color('symbolBorderColor')
        || (symbolOutlined ? borderColor : (schema === 'legacy' ? borderColor : symbolColor));
      const nativeFill = color('fillcolor');
      const fillColor = nativeFill || { rgba: [255, 255, 255, 0], hex: '#ffffff', opacity: 0 };
      const fillOffsets = seriesColorMirrors.fillcolor;
      const verifiedFill = !!(properties && schema === 'rgba' && nativeFill?.rgba?.length === 4
        && nativeFill.rgba.every((value, i) => outer.bytes[start + fillOffsets.styleOffset + i] === value)
        && nativeFill.rgba.slice(0, 3).every((value, i) => outer.bytes[plot.start + fillOffsets.plotOffset + i] === value)
        && outer.bytes[plot.start + fillOffsets.plotOffset + 3] === 0);
      result.push({
        dataSetIndex, plotObjectId, symbolSize: size, symbolVisible: shapeA !== 0 && size > 0, shape, shapeCode: shapeA, symbolOutlined,
        ...(schema === 'rgba' ? { fillPattern: {
          nativeCode: data.getUint16(start + 85, true),
          legacyCode: data.getUint16(plot.start + 96, true),
          valueSource: '0x009c+85', visibility: 'requires-native-plot-fill-mode',
          mode: data.getUint16(start + 85, true) === 20 ? 'solid'
            : data.getUint16(start + 85, true) >= 1 && data.getUint16(start + 85, true) <= 19 ? 'pattern' : 'unknown'
        } } : {}),
        symbolBorderThickness: { encodedValue: symbolBorderCode, points: symbolBorderPoints },
        fillColor,
        ...(verifiedFill ? { fillColorMirrorsAgree: true } : {}),
        patternColor: color('patterncolor'),
        borderColor,
        borderThickness: readSeriesBodyBorderThickness(data, style, schema),
        symbolColor,
        symbolBorderColor,
        errorColor: color('errorcolor'),
        lineColor: color('connectlinecolor'),
        barBoxBorderColor: borderColor,
        plotLineThicknessCode: outer.bytes[plot.start + 92],
        plotLineThickness: readSeriesStrokeWidth(data, plot, style, 'line'),
        errorBarThicknessCode: outer.bytes[plot.start + 122],
        errorBarThickness: readSeriesStrokeWidth(data, plot, style, 'error'),
        lineThickness: null
      });
    }
    return result;
  }

  function locateSeriesStrokeWidth(outer, index, kind){
    const entries = seriesRecords(outer);
    const matches = entries?.filter(entry => entry.dataSetIndex === index) || [];
    return matches.length === 1 ? readSeriesStrokeWidth(view(outer.bytes), matches[0].plot, matches[0].style, kind) : null;
  }

  function locateSeriesFillPatternFields(outer){
    if(!outer?.bytes || !Array.isArray(outer.records)) return null;
    const entries = seriesRecords(outer);
    if(!entries) return null;
    const data = view(outer.bytes);
    return entries.filter(entry => entry.schema === 'rgba').map(({plot,style,plotObjectId,dataSetIndex}) => ({
      plotObjectId,dataSetIndex,profile:'rgba-pattern-85/96',
      modern:{offset:style.start+85,recordOffset:style.offset,recordType:'0x009c',recordSize:style.size,
        width:2,value:data.getUint16(style.start+85,true)},
      legacy:{offset:plot.start+96,recordOffset:plot.offset,recordType:'0x8028',recordSize:plot.size,
        width:2,value:data.getUint16(plot.start+96,true)}
    }));
  }

  function locateSeriesStyleFields(outer){
    if(!outer?.bytes || !Array.isArray(outer.records)) return null;
    const data = view(outer.bytes);
    const entries = seriesRecords(outer)?.filter(entry => entry.dataSetIndex !== null);
    if(!entries?.length || entries.some(entry => entry.schema !== 'rgba')){ return null; }
    const styleRecords = entries.map(entry => entry.style);
    const plotRecords = entries.map(entry => entry.plot);
    const plotIndices = entries.map(entry => entry.dataSetIndex);
    const plotRecordByIndex = new Map(plotRecords.map((record, index) => [plotIndices[index], record]));
    const result = {};
    styleRecords.forEach((record, index) => {
      const dataSetIndex = plotIndices[index];
      const plotRecord = plotRecordByIndex.get(dataSetIndex);
      if(!plotRecord) return;
      if(!Number.isInteger(dataSetIndex) || dataSetIndex < 0 || result[dataSetIndex]) return;
      const start = record.start;
      const markerSize = seriesSymbolSizeFields(data, record, 'rgba');
      result[dataSetIndex] = {
        dataSetIndex,
        fillColor: { offset: start + 209, length: 4,
          color: colorFromRecord(outer.bytes, start + 209) },
        patternColor: { offset: start + 221, length: 4,
          color: colorFromRecord(outer.bytes, start + 221) },
        plotFillColor: { offset: plotRecord.start + 72, length: 4 },
        plotPatternColor: { offset: plotRecord.start + 80, length: 4 },
        plotRecordStart: plotRecord.start,
        styleRecordStart: start,
        borderColor: { offset: start + 217, length: 4,
          color: colorFromRecord(outer.bytes, start + 217) },
        ...markerSize,
        shape: { firstOffset: start + 34, secondOffset: start + 109, length: 1,
          code: outer.bytes[start + 34], mirroredCode: outer.bytes[start + 109] },
        borderThickness: { offset: start + 265, length: 4,
          encodedValue: data.getFloat32(start + 265, true),
          points: decodeColumnBorderThicknessPoints(data.getFloat32(start + 265, true)) },
        lineThicknessCode: { offset: plotRecord.start + 92, length: 1,
          value: outer.bytes[plotRecord.start + 92] },
        errorBarThicknessCode: { offset: plotRecord.start + 122, length: 1,
          value: outer.bytes[plotRecord.start + 122] }
      };
    });
    return Object.keys(result).length === styleRecords.length ? result : null;
  }

  // Desktop Open/Save As/reopen vectors establish this bounded physical
  // marker profile. The positive explicit float owns the size; the two
  // compact bytes are resolved mirrors. Never convert an automatic choice
  // or a connected series whose line width depends on that choice.
  function extractCalibratedXYMarkerProfile(outer){
    if(!outer || outer.legacyUnclosed8003 || hasSegmentedAxes(outer)) return null;
    const presentation = extractCartesianAxisPresentation(outer);
    if(presentation?.frameStyle !== 'none' || presentation.axisVisibility !== 'both') return null;
    const scales = extractAxisScales(outer);
    const geometry = extractAxisGeometry(outer);
    if(scales?.x?.type !== 'linear' || scales?.primaryY?.type !== 'linear'
      || !(geometry?.x?.storedUnits > 0) || !(geometry?.y?.storedUnits > 0)
      || geometry.secondaryY?.storedUnits !== geometry.y.storedUnits) return null;
    const tree = extractGraphObjectTree(outer);
    if(!extractGraphFrameGeometry(tree,geometry)) return null;
    const family = extractGraphFamilyEvidence(outer);
    if(family?.family !== 'series'
      || !family.evidence?.objectKinds?.every(kind=>[2,8,9,10,12].includes(kind))) return null;
    const styles = extractSeriesStyles(outer,null);
    const raw = locateSeriesStyleFields(outer);
    const modes = extractSeriesPlotModes(outer);
    const connections = extractSeriesConnections(outer);
    if(!styles?.length || !raw || styles.length !== Object.keys(raw).length
      || modes?.length !== styles.length || connections?.length !== styles.length
      || extractObservationPresentation(outer)?.length !== 0) return null;
    const connected = connections.every(item=>item.connectLines === true);
    if(!connected && !(styles.length === 1 && connections[0].connectLines === false)) return null;
    const series = [];
    for(const style of styles){
      const {dataSetIndex,plotObjectId,shapeCode} = style;
      const fields = raw[dataSetIndex];
      const mode = modes.find(item=>item.dataSetIndex === dataSetIndex && item.plotObjectId === plotObjectId);
      const connection = connections.find(item=>item.dataSetIndex === dataSetIndex && item.plotObjectId === plotObjectId);
      const nominal = fields?.explicitSymbolSize?.value;
      if(!fields || view(outer.bytes).getUint16(fields.plotRecordStart,true) !== plotObjectId
        || !connection || mode?.mode !== 0 || mode.presentationCode !== 2
        || mode.xyPresentation !== 'mean' || mode.xyUncertaintyVisible !== false || mode.areaProfile
        || !style.symbolVisible || style.symbolOutlined || !(connected ? [1,2,5] : [5]).includes(shapeCode)
        || ![3,6,10].includes(nominal) || fields.symbolSize.value !== nominal
        || outer.bytes[fields.plotRecordStart+62] !== nominal
        || (connected && (style.plotLineThickness?.mode !== 'explicit' || !(style.plotLineThickness.points > 0)))) return null;
      series.push({dataSetIndex,plotObjectId,nominal});
    }
    return {component:connected?'line':'scatter',series};
  }

  function locateSeriesPlotColorFields(outer, rootTree, propertyBytes){
    const objectArray = rootTree instanceof Map ? rootTree.get('SEDObject_Array') : null;
    if(!outer?.bytes || !Array.isArray(outer.records) || !Array.isArray(objectArray)
      || !(propertyBytes instanceof Uint8Array)) return null;
    const plottedObjects = objectArray.filter(item => item instanceof Map
      && item.get('XYPlot_Map') instanceof Map);
    const entries = seriesRecords(outer);
    if(!entries || entries.some(entry => entry.schema !== 'rgba') || plottedObjects.length !== entries.length){ return null; }
    const result = {};
    for(let index = 0; index < plottedObjects.length; index += 1){
      const dataSetIndex = entries[index].dataSetIndex;
      if(dataSetIndex === null){ continue; }
      if(!Number.isInteger(dataSetIndex) || dataSetIndex < 0 || result[dataSetIndex]) return null;
      const plot = plottedObjects[index].get('XYPlot_Map');
      const locate = key => {
        const field = plot.get(`PCFF_Plot::${key}`);
        if(field?.type !== 1 || field.bytes?.length !== 4) return null;
        const offset = field.bytes.byteOffset - propertyBytes.byteOffset;
        if(!Number.isSafeInteger(offset) || offset < 0 || offset + 4 > propertyBytes.length) return null;
        return { offset, color: colorFromRgba(field) };
      };
      const colors = {};
      ['fillcolor', 'patterncolor', 'BarBoxBordercolor', 'bordercolor', 'errorcolor',
        'connectlinecolor', 'symbolcolor', 'symbolBorderColor'].forEach(key => {
        const field = locate(key);
        if(field) colors[key] = field;
      });
      result[dataSetIndex] = { dataSetIndex, colors };
    }
    return result;
  }

  function extractPieSlices(rootTree){
    const objectArray = rootTree instanceof Map ? rootTree.get('SEDObject_Array') : null;
    if(!Array.isArray(objectArray)){
      return null;
    }
    const sliceArrays = [];
    objectArray.forEach(item => {
      const plot = item instanceof Map ? item.get('XYPlot_Map') : null;
      const slices = plot instanceof Map ? plot.get('PCFF_PieSlice_Array') : null;
      if(Array.isArray(slices) && slices.length){
        sliceArrays.push(slices);
      }
    });
    if(sliceArrays.length !== 1){
      return null;
    }
    const result = sliceArrays[0].map((slice, index) => ({
      index,
      fillColor: colorFromRgba(slice instanceof Map ? slice.get('PCFF_PieSlice::fillcolor') : null)
    }));
    return result.every(item => item.fillColor) ? result : null;
  }

  // Prism 10 radial plot settings and their rendered width mirrors. The
  // automatic bits are independent of visibility, and must not be inferred
  // from the dormant legacy float at +36.
  function locatePieBorderFields(outer){
    const records = outer.records.filter(record => record.type === 0x80D6);
    if(records.length !== 1 || records[0].size !== 612) return null;
    const start = records[0].start;
    const data = view(outer.bytes);
    const flagsOffset = start + 16;
    const modeOffset = start + 588;
    const flags = data.getUint32(flagsOffset, true);
    const mode = data.getUint32(modeOffset, true);
    if((flags & ~15) !== 0 || (mode & ~3) !== 0) return null;
    const border = (mask, presetOffset, storedOffset) => {
      const code = data.getUint32(presetOffset, true);
      const stored = data.getFloat32(storedOffset, true);
      const points = code === 8 ? 0.5 : code - 8;
      if(code < 8 || points > 128 || stored !== (code - 7) * 6) return null;
      return { mask, presetOffset, storedOffset, enabled: (flags & mask) !== 0,
        automatic: (mode & mask) !== 0, code, points };
    };
    const inner = border(2, start + 48, start + 596);
    const outerBorder = border(1, start + 40, start + 592);
    return inner && outerBorder ? { flagsOffset, modeOffset, flags, mode, inner, outer: outerBorder } : null;
  }

  function extractPieBorder(outer, rootTree){
    const objectArray = rootTree instanceof Map ? rootTree.get('SEDObject_Array') : null;
    if(!Array.isArray(objectArray)){
      return null;
    }
    const piePlots = objectArray.map(item => item instanceof Map ? item.get('XYPlot_Map') : null)
      .filter(plot => plot instanceof Map && Array.isArray(plot.get('PCFF_PieSlice_Array')));
    const fields = locatePieBorderFields(outer);
    if(piePlots.length !== 1 || !fields) return null;
    const innerColor = colorFromRgba(piePlots[0].get('PCFF_PiePlotData::clInnerBorderColor'));
    const outerColor = colorFromRgba(piePlots[0].get('PCFF_PiePlotData::clOuterBorderColor'));
    if(!innerColor || !outerColor){
      return null;
    }
    const describe = (field, color) => ({
      enabled: field.enabled,
      color,
      thickness: { encodedValue: field.code, points: field.points, automatic: field.automatic }
    });
    return { inner: describe(fields.inner, innerColor), outer: describe(fields.outer, outerColor) };
  }

  function extractPieDisplayFlags(outer){
    const records = outer.records.filter(record => record.type === 0x80D6 && record.size >= 44);
    if(records.length !== 1){
      return null;
    }
    const flags = view(outer.bytes).getUint32(records[0].start + 16, true);
    if((flags & ~15) !== 0){
      return null;
    }
    return {
      titleVisible: (flags & 4) !== 0,
      totalVisible: (flags & 8) !== 0,
      outerBorderEnabled: (flags & 1) !== 0
    };
  }

  function extractSeriesPlotModes(outer, tables = tableDirectory(outer), { partial = false } = {}){
    const records = outer.records.filter(record => record.type === 0x8028);
    if(!records.length || records.some(record => record.size !== 144)){
      return null;
    }
    const data = view(outer.bytes);
    const indices = indexedSeriesRecords(records, data, outer, tables);
    if(!indices){ return null; }
    // Native 0x0013 graph-header values are not stable presentation codes:
    // different Prism projects use different tuples for the same XY display.
    // Associate each plot with its own validated 0x009c style instead.
    const stylesByPlot = new Map((seriesRecords(outer, tables) || [])
      .map(entry => [entry.plot.offset, entry]));
    const columnSignature = columnPlotSignature(outer)?.join(',');
    const areaHeaders = outer.records.filter(record => record.type === 0x009e && record.size === 142);
    const areaHeader = columnSignature === '0,0,0,4' && areaHeaders.length === 1
      && [50, 74, 124].every(offset => data.getUint16(areaHeaders[0].start + offset, true) === 4);
    const flippedColumnSummary = ['3,3,3,6', '3,3,3,14'].includes(columnSignature);
    const verticalColumnStrip = columnSignature === '3,3,3,1';
    const valueScale = verticalColumnStrip ? extractAxisScales(outer)?.primaryY : null;
    const result = [];
    for(let index = 0; index < records.length; index += 1){
      if(indices[index] === null){ continue; }
      const record = records[index];
      const mode = data.getUint16(record.start + 10, true);
      const presentationCode = data.getUint16(record.start + 110, true);
      const presentationFlags = data.getUint16(record.start + 112, true);
      const errorCode = data.getUint16(record.start + 12, true);
      const errorDirectionCode = data.getUint16(record.start + 8, true);
      // Unknown values change the observation/summary meaning. Do not let a
      // recognizable header authorize a graph when its plot is undecodable.
      if(![0, 1, 4].includes(mode) || ![2, 3, 4, 5].includes(presentationCode)
        || ![0, 1, 2, 3, 4, 7].includes(errorCode)){
        if(partial) continue;
        return null;
      }
      const drawFlags = outer.bytes[record.start + 58];
      const drawFlagsWord = data.getUint16(record.start + 58, true);
      // Bit 0 is independent of the summary selector in verified Column
      // Strip profiles. Admit only observed scale/summary combinations.
      const summaryCandidate = mode === 1 && presentationCode === 2
        && (presentationFlags & ~0x21) === 0x0800
        ? decodeColumnIndividualSummary(errorCode, presentationFlags,
          flippedColumnSummary ? outer.bytes[record.start + 59] & 0x7f : outer.bytes[record.start + 59], drawFlags)
        : null;
      const verifiedAlternateSummary = verticalColumnStrip && errorDirectionCode === 2
        && columnIndividualSummarySupportsAlternateFlag(summaryCandidate, valueScale);
      const columnSummary = !(presentationFlags & 1) || verifiedAlternateSummary ? summaryCandidate : null;
      // Column bars with observations and ordinary Column/Grouped bars
      // share the per-plot summary encoding. Grouped records additionally
      // set drawing bit 1; orientation is stored in bit 15. The graph-wide
      // selector is not authoritative for an individual plot.
      const styleEntry = stylesByPlot.get(record.offset);
      const style = styleEntry?.schema ? styleEntry.style : null;
      // Center-only native bars use presentation 3, not 5. Their center
      // selectors are the same as the uncertainty-bearing Bar profiles.
      // Require the witnessed Column or Grouped body, direction and flags;
      // presentation 3 alone also occurs in non-summary and Strip plots.
      const centerOnlyBar = presentationCode === 3 && errorCode === 0
        && styleEntry?.schema === 'rgba' && style?.size === 313
        && outer.bytes[style.start + 67] === outer.bytes[style.start + 297]
        && outer.bytes[record.start + 14] === 2 && outer.bytes[record.start + 19] === 1
        && outer.bytes[record.start + 64] === 0
        && ((columnSignature === '5,5,5,3' && outer.bytes[style.start + 67] === 5
          && errorDirectionCode === 0 && (presentationFlags & ~0x20) === 0x0800
          && [12, 0x040c].includes(drawFlagsWord))
          || (columnSignature === '1,1,1,1' && outer.bytes[style.start + 67] === 1
            && errorDirectionCode === 2 && (presentationFlags & ~0x20) === 0
            && [14, 0x040e].includes(drawFlagsWord)));
      const barSummary = mode === 1 && ([2, 5].includes(presentationCode) || centerOnlyBar)
        && (presentationFlags & ~0x0821) === 0
        ? decodeColumnIndividualSummary(errorCode, presentationFlags,
          outer.bytes[record.start + 59] & 0x7f, drawFlags & ~2)
        : null;
      // The independently Prism-authored rainbow Grouped individual-value
      // graphs (both standalone and merged projects) encode horizontal mean
      // overlays with mode 0 / presentation 3 / flags 0x0841. Their ordinary
      // series records differ in drawFlags (8 or 12), but *all* series show
      // mean lines. This is distinct from the verified older mode-1 median
      // and no-summary signatures, and from grouped bars (flags 0x0041).
      // Only the grouped Strip projection may consume this summary receipt.
      const groupedMean = mode === 0 && presentationCode === 3
        && presentationFlags === 0x0841 && errorCode === 0
        && (drawFlags === 8 || drawFlags === 12);
      // The older mode-1 interleaved Grouped Strip profile uses a visible
      // center line without the median bit or a filled bar body. The plot
      // and the independent source-backed style must agree.
      const legacyGroupedMean = columnSignature === '1,1,1,1'
        && mode === 1 && presentationCode === 3 && presentationFlags === 0
        && errorCode === 0 && errorDirectionCode === 0 && drawFlagsWord === 14
        && outer.bytes[record.start + 14] === 2 && outer.bytes[record.start + 19] === 1
        && styleEntry?.schema === 'rgba' && style
        && outer.bytes[style.start + 67] === 3 && outer.bytes[style.start + 297] === 3
        && (outer.bytes[style.start + 15] & 0x10) === 0
        && outer.bytes[record.start + 64] === 0;
      const groupedSummary = groupedMean || legacyGroupedMean ? 'mean-point'
        : mode === 1 && presentationCode === 3 && errorCode === 0
          ? (((outer.bytes[record.start + 14] === 0 && outer.bytes[record.start + 19] === 0)
            // Native PZFX Save As retains the median drawing flag but
            // serializes the error-control defaults as 2/1.
            || (outer.bytes[record.start + 14] === 2 && outer.bytes[record.start + 19] === 1
              && presentationFlags === 0 && errorDirectionCode === 0
              && (drawFlagsWord & 0x7fff) === 0x040e))
            && (data.getUint16(record.start + 58, true) & 0x404) === 0x404 ? 'median-point'
            : (outer.bytes[record.start + 14] === 2 && outer.bytes[record.start + 19] === 1
              && (data.getUint16(record.start + 58, true) & 0x404) === 0 ? 'none' : null)) : null;
      const individualValues = (drawFlags & 0x10) !== 0;
      // The validated RGBA style stores the individual-value connection
      // target at +12 (0: means, 1: replicates) and the active connection
      // flag at +8. The flag must agree with the plot's +64 snapshot.
      // Keep categorical/unknown style layouts out of this XY projection.
      const xyStyle = mode === 0 && presentationCode === 2 && individualValues
        && styleEntry?.schema === 'rgba' && style
        && outer.bytes[style.start + 67] === 0 && outer.bytes[style.start + 297] === 0;
      const connectionFlag = outer.bytes[record.start + 64];
      const connectionTarget = xyStyle && [0, 1].includes(connectionFlag)
        && data.getUint32(style.start + 8, true) === connectionFlag
        ? outer.bytes[style.start + 12] : null;
      const xyIndividualConnection = connectionTarget === 0 ? 'means'
        : (connectionTarget === 1 ? 'replicates' : null);
      // Native legacy Save As can normalize a hidden XY summary to a mean-only
      // drawing while retaining its error metric and both visibility mirrors.
      const ordinaryXYErrorProfile = [1, 2, 3].includes(errorCode)
        && errorDirectionCode === 2 && drawFlagsWord === 14 && connectionFlag === 0
        && outer.bytes[record.start + 14] === 2 && outer.bytes[record.start + 19] === 1
        && styleEntry?.schema === 'rgba' && style?.size === 313
        && [67, 113, 193, 297].every(offset => outer.bytes[style.start + offset] === 0);
      const retainedXYUncertainty = ordinaryXYErrorProfile && mode === 0 && presentationCode === 2
        && presentationFlags === 0x4000 && outer.bytes[style.start + 71] === 0;
      const verifiedXYUncertaintyProfile = retainedXYUncertainty
        || (ordinaryXYErrorProfile && mode === 1 && presentationCode === 4
          && ((presentationFlags === 0 && outer.bytes[style.start + 71] === 1)
            || (presentationFlags === 0x4000 && outer.bytes[style.start + 71] === 0)));
      const xyPresentation = retainedXYUncertainty ? ['mean-sd', 'mean-sem', 'mean-ci'][errorCode - 1]
        : presentationCode === 2 ? (individualValues ? 'individual' : 'mean')
        : presentationCode === 4 && errorCode === 1 ? 'mean-sd'
        : presentationCode === 4 && errorCode === 2 ? 'mean-sem'
        : presentationCode === 4 && errorCode === 3 ? 'mean-ci'
        : presentationCode === 4 && errorCode === 4 ? 'mean-range' : null;
      // In the RGBA XY mean-error profile Prism draws uncertainty from the
      // style byte. The header bit is a mirror and may disagree on old files.
      const uncertaintyStyle = mode === 1 && styleEntry?.schema === 'rgba' && style?.size > 71
        ? outer.bytes[style.start + 71] : null;
      const xyUncertaintyVisible = presentationCode === 2 ? false
        : (presentationCode === 4 && errorCode >= 1 && errorCode <= 4
          ? ([0, 1].includes(uncertaintyStyle) ? uncertaintyStyle === 1 : (presentationFlags & 0x4000) === 0)
          : null);
      // Body selectors distinguish native presentations that otherwise
      // share the same family, marker visibility and connection records.
      const rgbaBody = styleEntry?.schema === 'rgba' && style?.size >= 298
        && outer.bytes[style.start + 67] === outer.bytes[style.start + 297];
      const bodyCode = rgbaBody ? outer.bytes[style.start + 67] : null;
      const bodySelector = rgbaBody && outer.bytes[style.start + 113] === outer.bytes[style.start + 193]
        ? outer.bytes[style.start + 113] : null;
      const rangeBody = bodyCode === 4 && [24, 105, 125].every(offset => outer.bytes[style.start + offset] === 255);
      // Body activation and supported appearance are separate. A native
      // Area with an unqualified appearance must not fall through to Line.
      // The graph/body signature and per-plot activation bit are independent
      // of the connecting stroke, error metric and dormant fill paint.
      const areaActive = areaHeader && (drawFlagsWord & 0x0800) !== 0;
      const areaStyle = areaActive && bodyCode === 0 && style?.size === 313
        && errorDirectionCode === 2 && [34, 109].every(offset => outer.bytes[style.start + offset] === 0)
        && data.getUint32(style.start + 8, true) === connectionFlag;
      const areaProfile = areaStyle && mode === 0 && presentationCode === 2
        && presentationFlags === 0x0840 && errorCode === 0 && drawFlagsWord === 0x0800
        && bodySelector === 0 && connectionFlag === 0 && outer.bytes[style.start + 71] === 0
        && data.getUint16(style.start + 85, true) === 20 && data.getUint16(record.start + 96, true) === 16
        ? 'solid-fill-only'
        : areaStyle && mode === 0 && presentationCode === 2
          && presentationFlags === 0x0800 && errorCode === 0 && drawFlagsWord === 0x0808
          && bodySelector === 0 && connectionFlag === 1 && outer.bytes[style.start + 71] === 0
          && data.getUint16(style.start + 85, true) === 0 && data.getUint16(record.start + 96, true) === 0
          ? 'solid-fill-with-line'
        : areaStyle && mode === 1 && presentationCode === 4 && presentationFlags === 0
          && errorCode === 1 && drawFlagsWord === 0x080e && bodySelector === 25 && connectionFlag === 1
          && outer.bytes[style.start + 71] === 1
          && data.getUint16(style.start + 85, true) === 0 && data.getUint16(record.start + 96, true) === 0
          ? 'solid-fill-with-sd' : null;
      const xyBody = areaActive ? 'area' : bodyCode === 0 && mode === 1 && presentationCode === 4
        ? (bodySelector === 20 && connectionFlag === 0 && outer.bytes[style.start + 34] === 0
          && outer.bytes[style.start + 109] === 0 ? 'spikes'
          : bodySelector === 25 && connectionFlag === 1 && (drawFlagsWord & 0x0800) !== 0 ? 'area' : null)
        : null;
      result.push({
        dataSetIndex: indices[index], plotObjectId: data.getUint16(record.start, true), mode, presentationCode, presentationFlags,
        ...(rangeBody ? { rangeBody: true } : {}),
        ...(xyBody ? { xyBody } : {}),
        ...(areaProfile ? { areaProfile } : {}),
        categoryPosition: data.getUint16(record.start + 24, true),
        errorCode, errorDirectionCode, drawFlags, drawFlagsWord, individualValues, groupedSummary, columnSummary, barSummary,
        xyPresentation, xyUncertaintyVisible,
        ...(retainedXYUncertainty ? { retainedXYUncertainty: true } : {}),
        ...(verifiedXYUncertaintyProfile ? { verifiedXYUncertaintyProfile: true } : {}),
        ...(xyIndividualConnection ? { xyIndividualConnection } : {})
      });
    }
    return result;
  }

  // Native Column Strip presentation selector and per-plot summary fields.
  // The graph-header byte at 0x0013 +26 is contextual, not a summary selector:
  // independent Prism render/reopen probes preserve it across summary changes.
  const columnIndividualSummaries = Object.freeze(Object.fromEntries([
    ['mean-point', 132, 0, 0, 0, 12, [0]],
    ['mean-sd', 133, 1, 0, 0, 12, [0, 1]],
    ['mean-sem', 134, 2, 0, 0, 12, [0]],
    ['mean-ci', 135, 3, 0, 0, 12],
    ['mean-range', 136, 4, 0, 0, 12],
    ['geo-mean', 137, 0, 32, 0, 12],
    ['geo-mean-ci', 138, 3, 32, 0, 12, [1]],
    ['geo-mean-gsd', 139, 1, 32, 0, 12],
    ['median-point', 140, 0, 0, 4, 12, [1]],
    ['median-ci', 141, 7, 0, 4, 12],
    ['median-range', 142, 4, 0, 4, 12],
    ['median-iqr', 143, 3, 0, 4, 12],
    ['none', 144, 0, 0, 0, 8, [0, 1]]
  ].map(([name, presentationCode, errorCode, flags, centerFlags, drawFlags, alternateScaleCodes = []]) =>
    [name, Object.freeze({ presentationCode, errorCode, flags, centerFlags, drawFlags,
      alternateScaleCodes: Object.freeze(alternateScaleCodes) })])));

  function columnIndividualSummarySupportsAlternateFlag(summary, scale){
    return columnIndividualSummaries[summary]?.alternateScaleCodes.includes(scale?.code) === true;
  }

  function decodeColumnIndividualSummary(errorCode, flags, centerFlags, drawFlags){
    return Object.entries(columnIndividualSummaries).find(([, mode]) => mode.errorCode === errorCode
      && mode.flags === (flags & 32) && mode.centerFlags === centerFlags && mode.drawFlags === drawFlags)?.[0] || null;
  }

  // The graph-level identity setting, not its generated plot style, is
  // the effective authority. A dormant generated plot can remain in the
  // file; an enable bit without that object does not draw an identity line.
  const identityPatterns = Object.freeze(['solid','dashed','dotted']);

  function locateIdentityReferenceFields(outer,tables=tableDirectory(outer)){
    const header=graphChildren(outer).filter(r=>r.type===0x0013&&r.size===48);
    const settings=graphChildren(outer).filter(r=>r.type===0x009E&&r.size===142);
    if(header.length!==1||settings.length!==1) return null;
    const data=view(outer.bytes),h=header[0].start,record=settings[0];
    if(data.getUint16(h+14,true)!==0||data.getUint16(h+38,true)!==0
      ||data.getUint16(h+42,true)!==1||data.getUint32(record.start,true)!==18
      ||data.getUint32(record.start+4,true)!==1) return null;
    const fields={
      enabled:nativeScalarField(record,98,'uint32'),
      width:nativeScalarField(record,102,'float32'),
      pattern:nativeScalarField(record,106,'uint32'),
      rgba:nativeScalarField(record,110,'uint32')
    };
    const enabled=readNativeScalar(outer.bytes,fields.enabled);
    const width=decodeNativeStrokePreset(readNativeScalar(outer.bytes,fields.width));
    const pattern=identityPatterns[readNativeScalar(outer.bytes,fields.pattern)];
    const paint=colorFromRecord(outer.bytes,fields.rgba.offset);
    if(![0,1].includes(enabled)||!width||!pattern||!paint) return null;
    const entries=seriesRecords(outer,tables);
    if(!entries) return null;
    // Structural profiles independently witnessed by the 313- and 317-byte
    // generated identity objects. Do not use any editable paint attributes
    // (including the generated object's stale width/pattern/color) as identity.
    const matches=entries.filter(({plot,style,schema,dataSetIndex})=>{
      if(dataSetIndex!==null||schema!=='rgba'||![313,317].includes(style?.size)) return false;
      const p=plot.start,s=style.start;
      if(data.getUint16(p+4,true)!==0xffff||data.getUint16(p+6,true)!==1
        ||data.getUint16(p+8,true)!==2||data.getUint16(p+62,true)!==4
        ||data.getUint16(p+64,true)!==1||![25,26].includes(data.getUint32(s,true))
        ||outer.bytes[s+34]!==0||outer.bytes[s+109]!==0) return false;
      // The generated identity object also occurs with the final layout bit set (native ROC).
      const layout=[14,18,58,66].map(offset=>data.getUint16(p+offset,true));
      if(![[0,0,137,0],[0,0,137,1],[2,256,139,1]].some(profile=>profile.every((v,i)=>v===layout[i]))) return false;
      const children=childrenOf(outer,plot);
      return children.length===2&&children.some(r=>r.type===0x29&&r.size===4&&data.getUint32(r.start,true)===0);
    });
    if(matches.length!==1) return null;
    const plotObjectId=matches[0].plotObjectId;
    return {fields,enabled:enabled===1,plotObjectId,paint,
      value:{plotObjectId,slope:1,intercept:0,lineColor:paint.hex,
        lineThicknessCode:width.code,lineThicknessPoints:width.points,
        linePattern:pattern,lineTransparency:(1-paint.opacity)*100}};
  }

  function extractGraphPlotOccurrences(outer, tables = tableDirectory(outer)){
    const entries = seriesRecords(outer, tables);
    if(!entries) return null;
    const data = view(outer.bytes);
    // An undecoded generated plot does not erase the independent receipt
    // for a different, source-backed plot. Full graph admission remains
    // separate from these object-local facts.
    const modes = extractSeriesPlotModes(outer, tables, { partial: true });
    const connections = extractSeriesConnections(outer, tables);
    const styles = extractSeriesStyles(outer, null, tables);
    const indexed = records => new Map((Array.isArray(records) ? records : [])
      .filter(record => Number.isInteger(record.plotObjectId))
      .map(record => [record.plotObjectId, record]));
    const modeById = indexed(modes);
    const connectionById = indexed(connections);
    const styleById = indexed(styles);
    return entries.map(({ plot, dataSetIndex, plotObjectId }) => {
      const nativeDataSetId = data.getUint16(plot.start + 4, true);
      const mode = modeById.get(plotObjectId);
      const connection = connectionById.get(plotObjectId);
      const style = styleById.get(plotObjectId);
      // Native confidence-band regression curve profile (144-byte plot).
      // This is a generated drawing receipt, NOT an observation mode.
      // Only a verified analysis-result lineage and matching recipe may
      // interpret it; ordinary source plots remain undecodable in mode 3.
      const generatedCurveBand = Number.isInteger(dataSetIndex)
        && nativeDataSetId !== 0xffff && nativeDataSetId !== 0xfffd
        && data.getUint16(plot.start + 8, true) === 2
        && data.getUint16(plot.start + 10, true) === 3
        && data.getUint16(plot.start + 12, true) === 3
        && data.getUint16(plot.start + 58, true) === 136
        && data.getUint16(plot.start + 110, true) === 4
        && data.getUint16(plot.start + 112, true) === 0x0801
        && connection?.connectLines === true && style?.symbolVisible === false;
      return Object.freeze({
        ...(generatedCurveBand ? { generatedCurveBand: true } : {}),
        plotObjectId, dataSetIndex: Number.isInteger(dataSetIndex) ? dataSetIndex : null,
        nativeDataSetId,
        role: nativeDataSetId === 0xffff || nativeDataSetId === 0xfffd
          ? 'reference' : (Number.isInteger(dataSetIndex) ? 'dataset' : 'unresolved'),
        recordOffset: plot.offset, recordSize: plot.size,
        mode: mode?.mode ?? null, presentationCode: mode?.presentationCode ?? null,
        presentationFlags: mode?.presentationFlags ?? null, errorCode: mode?.errorCode ?? null,
        drawFlags: mode?.drawFlags ?? null,
        connectLines: connection?.connectLines ?? null,
        symbolVisible: style?.symbolVisible ?? null,
        shapeCode: style?.shapeCode ?? null
      });
    });
  }

  function extractSeriesConnections(outer, tables = tableDirectory(outer)){
    const records = outer.records.filter(record => record.type === 0x8028);
    if(!records.length || records.some(record => record.size !== 144)){
      return null;
    }
    const data = view(outer.bytes);
    const indices = indexedSeriesRecords(records, data, outer, tables);
    if(!indices){ return null; }
    const result = [];
    for(let index = 0; index < records.length; index += 1){
      if(indices[index] === null){ continue; }
      // Paired Prism saves change this byte for each dataset when line
      // connections are toggled, while the XY table and dataset IDs stay fixed.
      const value = outer.bytes[records[index].start + 64];
      if(value !== 0 && value !== 1){
        return null;
      }
      result.push({ dataSetIndex: indices[index], plotObjectId: data.getUint16(records[index].start, true), connectLines: value === 1 });
    }
    return result;
  }

  function columnPlotSignature(outer){
    const records = outer.records.filter(record => record.type === 0x0013);
    if(records.length !== 1 || records[0].size !== 48){
      return null;
    }
    const data = view(outer.bytes);
    const record = records[0];
    return [14, 38, 40, 42].map(offset => data.getUint16(record.start + offset, true));
  }

  function completeSeriesIndices(records, count){
    return records.length === count
      && new Set(records.map(record => record.dataSetIndex)).size === count
      && records.every(record => Number.isInteger(record.dataSetIndex)
        && record.dataSetIndex >= 0 && record.dataSetIndex < count);
  }

  // The grouped point body has an orientation code and an independent
  // point-family mirror, unlike Column's identical pair of body codes.
  const CATEGORICAL_POINT_PROFILES=Object.freeze({
    '7,7,7,5':{flipAxes:false,code:7},
    '7,7,7,10':{flipAxes:true,code:7},
    '1,1,1,38':{flipAxes:false,code:1,groupLayout:'interleaved'},
    '1,1,1,45':{flipAxes:false,code:1,groupLayout:'separated'},
    '2,2,2,39':{flipAxes:true,code:2,groupLayout:'interleaved'},
    '2,2,2,46':{flipAxes:true,code:2,groupLayout:'separated'},
    '1,1,1,47':{flipAxes:false,code:1,groupLayout:'superimposed'},
    '2,2,2,48':{flipAxes:true,code:2,groupLayout:'superimposed'},
    '1,1,1,49':{flipAxes:false,code:1,groupLayout:'superimposed',connected:true},
    '2,2,2,50':{flipAxes:true,code:2,groupLayout:'superimposed',connected:true}
  });
  function categoricalPointProfile(signature){
    return signature ? CATEGORICAL_POINT_PROFILES[signature.join(',')] || null : null;
  }

  function seriesBodyEvidence(outer){
    const entries = seriesRecords(outer)?.filter(entry => entry.dataSetIndex !== null);
    if(!entries?.length) return { status: 'unavailable', families: [] };
    const families = [];
    let incomplete = false;
    const signature = columnPlotSignature(outer);
    const matchedColumn = signature && [8, 8, 8].every((value, index) => signature[index] === value)
      && [4, 9].includes(signature[3]);
    const pointProfile=categoricalPointProfile(signature);
    for(const { style, schema } of entries){
      if(!style || !schema){ incomplete = true; continue; }
      const code = outer.bytes[style.start + 67];
      const pointBody=pointProfile && code===pointProfile.code;
      const family = code === 8 && matchedColumn ? 'strip'
        : pointBody ? 'point' : SERIES_GRAPH_FAMILIES[code];
      const mirror=pointBody ? 7 : code;
      if(!family || (style.size > 297 && outer.bytes[style.start + 297] !== mirror)){
        return { status: 'invalid', families: [] };
      }
      families.push(family);
    }
    const distinct = [...new Set(families)];
    return { status: !distinct.length ? 'unavailable'
      : incomplete ? 'partial' : distinct.length === 1 ? 'verified' : 'mixed',
    families: distinct };
  }

  function seriesGraphFamily(outer){
    const evidence = seriesBodyEvidence(outer);
    return evidence.status === 'verified' ? evidence.families[0] : '';
  }

  // The same 0x0013 subtype occurs in several Prism graph families. Decode
  // categorical arrangement separately from graph family and from the actual
  // source-backed 0x8028 plot modes. These are three independent authorities:
  // header -> layout/orientation; 0x009c -> mark family; 0x8028 -> drawing mode.
  // Reference objects and retired plot occurrences are excluded by the shared
  // source/plot identity decoder (extractSeriesPlotModes + seriesGraphFamily).
  const GROUPED_LAYOUTS = Object.freeze({
    '1,1,1,1': Object.freeze({ groupLayout: 'interleaved', flipAxes: false }),
    '1,1,1,3': Object.freeze({ groupLayout: 'separated', flipAxes: false }),
    '1,1,1,2': Object.freeze({ groupLayout: 'stacked', flipAxes: false }),
    // Independently authored separated Box body (modern and PZFX).
    '1,1,1,41': Object.freeze({ groupLayout: 'separated', flipAxes: false, family: 'box' }),
    '2,2,2,42': Object.freeze({ groupLayout: 'separated', flipAxes: true, family: 'box', readerOnly: true }),
    '1,1,1,60': Object.freeze({ groupLayout: 'separated', flipAxes: false, family: 'violin', readerOnly: true }),
    '2,2,2,60': Object.freeze({ groupLayout: 'separated', flipAxes: true, family: 'violin', readerOnly: true }),
    '2,2,2,59': Object.freeze({ groupLayout: 'interleaved', flipAxes: true, family: 'violin', readerOnly: true }),
    '2,2,2,6': Object.freeze({ groupLayout: 'interleaved', flipAxes: true }),
    '2,2,2,8': Object.freeze({ groupLayout: 'separated', flipAxes: true }),
    '2,2,2,7': Object.freeze({ groupLayout: 'stacked', flipAxes: true }),
    // Existing independently decoded grouped profile (legacy Prism atlas).
    '1,1,1,59': Object.freeze({ groupLayout: 'interleaved', flipAxes: false })
  });

  function groupedLayoutStyleEvidence(outer, arrangement, family){
    if(!arrangement || arrangement.readerOnly || (arrangement.family && arrangement.family !== family)
      || !['bar', 'strip', 'box'].includes(family)) return null;
    const plots = outer.records.filter(record => record.type === 0x8028);
    const modes = extractSeriesPlotModes(outer) || [];
    const entries = seriesRecords(outer)?.filter(entry => entry.dataSetIndex !== null) || [];
    // Native two- and three-series references establish the same anchor/
    // follower arrangement pattern. Require one contiguous, unambiguous
    // occurrence for every source series before interpreting that pattern.
    const count = modes.length;
    if(![2, 3].includes(count) || plots.length !== count
      || (count === 3 && !['bar', 'box'].includes(family))
      || plots.some(record => record.size !== 144)
      || !completeSeriesIndices(modes, count) || !completeSeriesIndices(entries, count)
      || entries.some(entry => entry.style?.size !== 313 || entry.schema !== 'rgba')) return null;
    const codes = Array(count);
    for(const entry of entries) codes[entry.dataSetIndex] = outer.bytes[entry.style.start + 32];
    // Native grouped median summaries and median points use the ordinary draw
    // code 14 plus one additional, independently stored 0x0400 flag. Accept
    // that bit only for the witnessed two-series, interleaved Bar profile.
    const signature = columnPlotSignature(outer)?.join(',');
    const groupedMedianDrawFlag = family === 'bar' && count === 2
      && signature === '1,1,1,1'
      && modes.every(mode => mode.mode === 1 && mode.drawFlagsWord === 0x040e
        && mode.errorDirectionCode === 2
        && ((mode.presentationCode === 5 && [3, 4, 7].includes(mode.errorCode))
          || (mode.presentationCode === 3 && mode.errorCode === 0)));
    const drawCode = mode => groupedMedianDrawFlag ? 14 : mode.drawFlagsWord & 0x7fff;
    const profileMatches = family === 'bar'
      ? modes.every(mode => isNativeBarSummaryPlot(mode, drawCode(mode)))
      : family === 'box' ? modes.every(mode => mode.mode === 0 && mode.presentationCode === 3
        && [0, 0x0040].includes(mode.presentationFlags) && mode.errorCode === 0 && drawCode(mode) === 10)
      : modes.every(mode => mode.mode === 1 && mode.presentationCode === 3
        && mode.groupedSummary === 'median-point' && drawCode(mode) === 0x040e)
        || (modes.every(mode => mode.mode === 1 && mode.presentationCode === 5
          && mode.errorCode === 1 && mode.errorDirectionCode === 2 && drawCode(mode) === 14)
          && entries.every(entry => (outer.bytes[entry.style.start + 15] & 0x10) !== 0));
    if(!profileMatches || modes.some(mode => ((mode.drawFlagsWord & 0x8000) !== 0) !== arrangement.flipAxes)) return null;
    const followerCode = codes[1];
    if(codes[0] !== 0 || !codes.slice(1).every(code => code === followerCode)) return null;
    const groupLayout = ['separated', 'interleaved', 'stacked'][followerCode];
    if(!groupLayout || (groupLayout === 'stacked' && family !== 'bar')) return null;
    return {
      groupLayout, flipAxes: arrangement.flipAxes, styleCodes: codes,
      ...(groupedMedianDrawFlag ? { groupedMedianDrawFlag: true } : {}),
      styleFields: entries.map(entry => ({ dataSetIndex: entry.dataSetIndex,
        offset: entry.style.start + 32, value: outer.bytes[entry.style.start + 32] }))
    };
  }

  function locateGroupedLayoutStyleFields(outer){
    if(!outer?.bytes || !Array.isArray(outer.records)) return null;
    const signature = columnPlotSignature(outer);
    const arrangement = signature && GROUPED_LAYOUTS[signature.join(',')];
    const family = seriesGraphFamily(outer);
    const evidence = groupedLayoutStyleEvidence(outer, arrangement, family);
    return evidence ? { ...evidence, family, signature } : null;
  }

  // Grouped bar plots can contain either uncertainty summaries (presentation
  // 5) or single entered values (presentation 3), independently per series.
  // Prism also uses *no-summary* bar encodings with drawing codes 8 and 10.
  // Both are used by genuine Prism-authored Grouped bars; neither code alone
  // establishes a Bar family, so require independent family, layout, and the
  // matching per-series presentation/summary fields.
  // The caller independently verifies the native Bar style family and the
  // grouped arrangement; table cardinality must never decide graph family.
  function isNativeBarSummaryPlot(plot, drawingCode){
    if(plot.mode !== 1) return false;
    if(drawingCode === 12 || drawingCode === 14){
      return (plot.presentationCode === 5 && [0, 1, 2, 3, 4, 7].includes(plot.errorCode))
        || (plot.presentationCode === 3 && plot.errorCode === 0);
    }
    return (drawingCode === 8 || drawingCode === 10) && plot.presentationCode === 3
      && plot.errorCode === 0 && plot.presentationFlags === 0x0801
      && plot.groupedSummary === 'none';
  }

  // The witnessed raw superimposed Strip reuses the stacked graph header.
  // Three independent subtype mirrors (27), the Strip body, every physical
  // follower arrangement (3), and the median/observation mode resolve it.
  function extractGroupedSuperimposedStrip(outer,signature,modes){
    const count=modes.length;
    const entries=(seriesRecords(outer)||[]).filter(entry=>entry.dataSetIndex!==null);
    const connections=extractSeriesConnections(outer)||[];
    const styles=extractSeriesStyles(outer)||[];
    const mirror=outer.records.filter(record=>record.type===0x009e&&record.size===142);
    const data=view(outer.bytes);
    if(signature.join(',')!=='1,1,1,2'||count<2||mirror.length!==1
      ||![50,74,124].every(offset=>data.getUint16(mirror[0].start+offset,true)===27)
      ||!completeSeriesIndices(modes,count)||!completeSeriesIndices(entries,count)
      ||!completeSeriesIndices(connections,count)||!completeSeriesIndices(styles,count)
      ||!modes.every(mode=>mode.mode===1&&mode.presentationCode===3&&mode.presentationFlags===0
        &&mode.errorCode===0&&mode.errorDirectionCode===0&&mode.drawFlagsWord===0x040e
        &&mode.groupedSummary==='median-point')
      ||!entries.every(({plot,style,schema,dataSetIndex,plotObjectId})=>
        schema==='rgba'&&style?.size===313
        &&outer.bytes[style.start+67]===3&&outer.bytes[style.start+297]===3
        &&outer.bytes[style.start+113]===24&&(outer.bytes[style.start+15]&0x10)===0
        &&outer.bytes[style.start+32]===(dataSetIndex===0?0:3)
        &&data.getUint32(style.start+8,true)===0&&data.getUint8(plot.start+64)===0
        &&modes.some(mode=>mode.dataSetIndex===dataSetIndex&&mode.plotObjectId===plotObjectId)
        &&connections.some(c=>c.dataSetIndex===dataSetIndex&&c.plotObjectId===plotObjectId&&!c.connectLines)
        &&styles.some(s=>s.dataSetIndex===dataSetIndex&&s.plotObjectId===plotObjectId&&s.symbolVisible&&s.shape))) return null;
    return {graphType:'strip',flipAxes:false,groupLayout:'superimposed',signature,
      presentation:'grouped-superimposed-individual-values-with-medians'};
  }

  function extractGroupedColumnGraphPresentation(outer, signature){
    if(!signature || outer.records.some(record => record.type === 0x80D6)) return null;
    const headerArrangement = GROUPED_LAYOUTS[signature.join(',')];
    if(!headerArrangement) return null;
    const family = seriesGraphFamily(outer);
    const modes = extractSeriesPlotModes(outer);
    if(!family || !modes?.length || (headerArrangement.family && headerArrangement.family !== family)) return null;
    if(family==='strip'&&signature.join(',')==='1,1,1,2'){
      return extractGroupedSuperimposedStrip(outer,signature,modes);
    }
    const styleEvidence = groupedLayoutStyleEvidence(outer, headerArrangement, family);
    const arrangement = styleEvidence
      ? { ...headerArrangement, groupLayout: styleEvidence.groupLayout }
      : headerArrangement;
    const matchesOrientation = modes.every(mode => ((mode.drawFlagsWord & 0x8000) !== 0) === arrangement.flipAxes);
    if(!matchesOrientation) return null;
    const drawCode = mode => styleEvidence?.groupedMedianDrawFlag
      ? 14 : mode.drawFlagsWord & 0x7fff;
    const barSummaries = modes.every(mode => isNativeBarSummaryPlot(mode, drawCode(mode)));
    const barObservations = modes.every(mode => mode.mode === 0
      && mode.presentationCode === 3 && [0x000a, 0x040e].includes(drawCode(mode)));
    // Native Save As preserves the rendered horizontal grouped entered-value
    // bars while normalizing 0x840a / flags 0 to 0x840e / flags 0x0040.
    // Require complete independent body/arrangement and connection evidence
    // for the older profile; the extra drawing bit alone proves nothing.
    const legacyBarObservations = family === 'bar' && signature.join(',') === '2,2,2,6'
      && modes.every(mode => mode.mode === 0 && mode.presentationCode === 3
        && mode.presentationFlags === 0 && mode.errorCode === 0
        && mode.errorDirectionCode === 0 && drawCode(mode) === 0x040a)
      && (() => {
        const entries = (seriesRecords(outer) || []).filter(entry => entry.dataSetIndex !== null)
          .sort((a,b) => a.dataSetIndex - b.dataSetIndex);
        const connections = extractSeriesConnections(outer);
        const count = modes.length;
        return count >= 2 && completeSeriesIndices(modes,count) && completeSeriesIndices(entries,count)
          && completeSeriesIndices(connections || [],count)
          && connections.every(item => item.connectLines === false)
          && entries.every((entry,index) => entry.schema === 'rgba' && entry.style?.size === 313
            && outer.bytes[entry.style.start + 32] === (index === 0 ? 0 : 1));
      })();
    const stripObservations = modes.every(mode => mode.presentationCode === 3
      && ((mode.mode === 1 && [8, 10, 12, 14, 0x040e].includes(drawCode(mode)))
        || (mode.mode === 0 && [8, 10, 12, 14, 0x040c, 0x040e].includes(drawCode(mode)))));
    const result = (graphType, extras = {}) => ({
      graphType, flipAxes: arrangement.flipAxes,
      groupLayout: arrangement.groupLayout, signature, ...extras
    });
    // The existing Box rendering engine stacks bar summaries only. Avoid
    // silently mapping a stacked Strip/Box/Violin to a different graph.
    if(arrangement.groupLayout === 'stacked' && family !== 'bar') return null;
    if(family === 'bar' && (barSummaries
      || ((barObservations || legacyBarObservations) && arrangement.groupLayout !== 'stacked'))) return result('bar', { pointMode: 'none' });
    if(family === 'strip' && barSummaries && arrangement.groupLayout !== 'stacked'){
      // Prism keeps its point-family body when points are superimposed on
      // summary bars. Validate all native plots as one presentation, not a
      // mixture of a point-only and a bar-only series.
      const drawCodes = new Set(modes.map(drawCode));
      // No-summary draw codes 8/10 do not establish point overlays in a Strip
      // body. Never infer a points-plus-bars presentation from them.
      if(drawCodes.size !== 1 || drawCodes.has(8) || drawCodes.has(10)) return null;
      const withErrors = modes.every(mode => mode.errorCode === 1 && mode.errorDirectionCode === 2);
      if(drawCodes.has(12)){
        const styles = extractSeriesStyles(outer);
        if(!withErrors || styles?.length !== modes.length
          || !styles.every(style => style.symbolVisible === true)) return null;
      }
      const data = view(outer.bytes);
      const sourcePlots = new Set(modes.map(mode => mode.plotObjectId));
      const styles = (seriesRecords(outer) || []).filter(entry => sourcePlots.has(entry.plotObjectId));
      if(styles.length !== modes.length || styles.some(entry => entry.schema !== 'rgba')) return null;
      // Native readback verified the independent bar-body switch on Strip styles.
      const bodyVisibility = new Set(styles.map(entry => (data.getUint8(entry.style.start + 15) & 0x10) !== 0));
      if(bodyVisibility.size !== 1) return null;
      if(bodyVisibility.has(false)){
        if(withErrors) return result('strip', { presentation: 'grouped-individual-values-with-mean-sd' });
        if(modes.every(mode => mode.groupedSummary === 'mean-point')){
          const symbols = extractSeriesStyles(outer);
          if(symbols?.length === modes.length && symbols.every(style => style.symbolVisible === true)){
            return result('strip', { presentation: 'grouped-individual-values-with-mean-lines' });
          }
        }
        return null;
      }
      return result('bar', {
        pointMode: 'overlay',
        presentation: withErrors ? 'grouped-individual-values-with-mean-sd-bars'
          : 'grouped-points-with-bars'
      });
    }
    if(family === 'strip' && stripObservations && arrangement.groupLayout !== 'stacked'){
      return result('strip');
    }
    if((family === 'box' || family === 'violin')
      && modes.every(mode => mode.mode === 0 && mode.presentationCode === 3)){
      // The specialized native distribution headers are corroborated by
      // complete source-backed styles, including the separated all-zero
      // arrangement and the interleaved anchor/follower pattern. Keep
      // reader admission independent of the narrower certified writer.
      const entries = seriesRecords(outer)?.filter(entry => entry.dataSetIndex !== null) || [];
      const codes = entries.slice().sort((a,b) => a.dataSetIndex - b.dataSetIndex)
        .map(entry => entry.schema === 'rgba' ? outer.bytes[entry.style.start + 32] : null);
      const distributionLayout = modes.length >= 2
        && completeSeriesIndices(modes, modes.length)
        && completeSeriesIndices(entries, modes.length)
        && entries.every(entry => entry.schema === 'rgba' && entry.style?.size === 313)
        && modes.every(mode => mode.errorCode === 0
          && [0, 0x0040].includes(mode.presentationFlags)
          && [10, 0x040e].includes(drawCode(mode)))
        && codes[0] === 0
        && codes.slice(1).every(code => code === (arrangement.groupLayout === 'separated' ? 0 : 1));
      if(headerArrangement.readerOnly) return distributionLayout ? result(family) : null;
      if(arrangement.groupLayout === 'interleaved' || (family === 'box' && styleEvidence?.groupLayout === 'separated')
        || (headerArrangement.family === family && arrangement.groupLayout === 'separated' && distributionLayout)){
        return result(family);
      }
    }
    return null;
  }

  // Only the witnessed uniform solid connection profile maps to the
  // ordinary graph-wide summary connection style. The native connection
  // switches, color mirrors and explicit width must independently agree.
  function uniformSummaryConnectionStyle(outer,entries,styles,enabled){
    const data=view(outer.bytes),first=styles?.[0];
    const color=first?.lineColor,points=first?.plotLineThickness?.points;
    if(!color || color.opacity!==1 || first.plotLineThickness?.mode!=='explicit'
      || !Number.isFinite(points) || entries.length!==styles.length) return null;
    const {styleOffset,plotOffset}=seriesColorMirrors.connectlinecolor;
    if(!entries.every(({plot,style,plotObjectId,dataSetIndex})=>{
      const item=styles.find(s=>s.plotObjectId===plotObjectId&&s.dataSetIndex===dataSetIndex);
      return item?.lineColor?.hex===color.hex && item.lineColor.opacity===color.opacity
        && item.plotLineThickness?.mode==='explicit' && item.plotLineThickness.points===points
        && data.getUint32(style.start+8,true)===Number(enabled)
        && data.getUint16(plot.start+94,true)===10
        && data.getUint16(style.start+149,true)===10
        && color.rgba.every((v,i)=>outer.bytes[style.start+styleOffset+i]===v)
        && color.rgba.slice(0,3).every((v,i)=>outer.bytes[plot.start+plotOffset+i]===v)
        && outer.bytes[plot.start+plotOffset+3]===0;
    })) return null;
    return {color:color.hex,points,opacity:1,pattern:'solid'};
  }

  function extractCategoricalPointPresentation(outer,signature,profile,rootTree=null){
    const {flipAxes,groupLayout}=profile;
    const modes=extractSeriesPlotModes(outer),styles=extractSeriesStyles(outer,rootTree);
    const connections=extractSeriesConnections(outer),count=modes?.length || 0;
    if(!count || seriesGraphFamily(outer)!=='point'
      || !completeSeriesIndices(modes,count) || !completeSeriesIndices(styles||[],count)
      || !completeSeriesIndices(connections||[],count)
      || !modes.every(item=>item.mode===1 && item.presentationCode===(groupLayout?5:4)
        && item.presentationFlags===(groupLayout?0:0x0800) && item.errorCode===1
        && item.errorDirectionCode===2
        && item.drawFlagsWord===((flipAxes?0x8000:0)+(groupLayout?14:12)))
      || !styles.every(item=>item.symbolVisible===true)
      || !connections.every(item=>item.connectLines===(profile.connected===true))
      || !modes.every(item=>styles.some(style=>style.plotObjectId===item.plotObjectId
        && style.dataSetIndex===item.dataSetIndex)
        && connections.some(connection=>connection.plotObjectId===item.plotObjectId
          && connection.dataSetIndex===item.dataSetIndex))) return null;
    let summaryConnectionStyle=null;
    if(groupLayout){
      const entries=(seriesRecords(outer)||[]).filter(entry=>entry.dataSetIndex!==null);
      if(!completeSeriesIndices(entries,count)||!entries.every(entry=>
        entry.schema==='rgba' && entry.style?.size===313
        && outer.bytes[entry.style.start+67]===profile.code
        && outer.bytes[entry.style.start+297]===7
        && (outer.bytes[entry.style.start+15]&0x10)===0
        && outer.bytes[entry.style.start+32]===(entry.dataSetIndex===0?0:
          {separated:0,interleaved:1,superimposed:3}[groupLayout]))) return null;
      // Preserve the verified dormant style as ordinary owner state as well.
      // Other disconnected profiles remain readable without a writable line.
      if(groupLayout==='superimposed'){
        summaryConnectionStyle=uniformSummaryConnectionStyle(outer,entries,styles,profile.connected===true);
        if(profile.connected&&!summaryConnectionStyle) return null;
      }
    }
    return {graphType:'point',flipAxes,signature,...(groupLayout?{groupLayout}:{}),
      ...(summaryConnectionStyle?{summaryConnectionStyle,summaryConnectionEnabled:profile.connected===true}:{}),
      presentation:groupLayout?'grouped-mean-sd-points':'column-mean-sd-points'};
  }

  // The graph subtype has four independent stored mirrors. Resolve them
  // together with all physical plot switches, not from an edited UI value.
  function locateSummaryConnectionVisibility(outer,rootTree){
    const profile=extractColumnGraphPresentation(outer,rootTree);
    if(!rootTree||profile?.groupLayout!=='superimposed'||!profile.summaryConnectionStyle
      ||typeof profile.summaryConnectionEnabled!=='boolean') return null;
    const enabled=profile.summaryConnectionEnabled;
    const subtype=(profile.flipAxes?48:47)+(enabled?2:0);
    const headers=outer.records.filter(r=>r.type===0x0013&&r.size===48);
    const mirrors=outer.records.filter(r=>r.type===0x009e&&r.size===142);
    if(headers.length!==1||mirrors.length!==1) return null;
    const offsets=[headers[0].start+42,...[50,74,124].map(n=>mirrors[0].start+n)];
    const data=view(outer.bytes);
    if(!offsets.every(offset=>data.getUint16(offset,true)===subtype)) return null;
    const entries=(seriesRecords(outer)||[]).filter(entry=>entry.dataSetIndex!==null);
    if(!entries.length||!completeSeriesIndices(entries,entries.length)
      ||!entries.every(({plot,style})=>data.getUint8(plot.start+64)===Number(enabled)
        &&data.getUint32(style.start+8,true)===Number(enabled))) return null;
    return {enabled,flipAxes:profile.flipAxes,subtypeOffsets:offsets,
      plots:entries.map(({plot,style,dataSetIndex,plotObjectId})=>({
        dataSetIndex,plotObjectId,plotOffset:plot.start+64,styleOffset:style.start+8
      }))};
  }

  function extractColumnGraphPresentation(outer,rootTree=null){
    const signature = columnPlotSignature(outer);
    if(!signature){
      return null;
    }
    const matches = expected => expected.every((value, index) => signature[index] === value);
    // Controlled Prism saves identify both the column plot type and its axis
    // orientation in this typed record. Keep the two values together so a
    // horizontal graph cannot be mistaken for an unsupported graph variant.
    const known = [
      [[11, 11, 11, 17], SERIES_GRAPH_FAMILIES[11], false],
      [[11, 11, 11, 18], SERIES_GRAPH_FAMILIES[11], true],
      [[4, 4, 4, 2], SERIES_GRAPH_FAMILIES[4], false],
      [[4, 4, 4, 7], SERIES_GRAPH_FAMILIES[4], true],
      [[3, 3, 3, 1], SERIES_GRAPH_FAMILIES[3], false],
      [[3, 3, 3, 6], SERIES_GRAPH_FAMILIES[3], true],
      // Column bars with point overlays retain a Strip body code; the typed
      // Column header establishes the combined presentation in this case.
      [[3, 3, 3, 13], 'bar', false],
      [[3, 3, 3, 14], 'bar', true],
      [[5, 5, 5, 3], SERIES_GRAPH_FAMILIES[5], false],
      [[6, 6, 6, 8], SERIES_GRAPH_FAMILIES[6], true]
    ];
    const pointProfile=categoricalPointProfile(signature);
    if(pointProfile){
      return extractCategoricalPointPresentation(outer,signature,pointProfile,rootTree);
    }
    // Native matched-observation Column graph. The typed 0x0013 record and
    // all per-series plot records are required: dataset titles and source
    // column count are not evidence of subject pairing. Do not permit a
    // connection between successive drug groups.
    if(matches([8, 8, 8, 4]) || matches([8, 8, 8, 9])){
      const flipAxes = signature[3] === 9;
      const modes = extractSeriesPlotModes(outer);
      const connections = extractSeriesConnections(outer);
      const styles = extractSeriesStyles(outer);
      const count = modes?.length || 0;
      if(count >= 2 && count % 2 === 0 && connections?.length === count
        && styles?.length === count
        && modes.every(item => item.mode === 0 && item.presentationCode === 2
          && item.xyUncertaintyVisible === false && item.drawFlags === 8
          && ((item.drawFlagsWord & 0x8000) !== 0) === flipAxes)
        && connections.every((item, index) => item.connectLines === (index % 2 === 0))
        && styles.every(item => item.symbolVisible === true)){
        const connectionGroups = Array.from({ length: count / 2 }, (_, index) => [2 * index, 2 * index + 1]);
        return { graphType: 'strip', flipAxes, rowsAsObservations: true,
          connectRows: true, connectionGroups, presentation: 'matched-column-pairs', signature };
      }
      // Matched rows can also carry a bar behind each set of symbols.
      // The paired native saves keep the drawing word unchanged when bars
      // are added. Confirm the style bit and matching plot/style RGB mirrors.
      if(count >= 2 && connections?.length === count && styles?.length === count
        && seriesGraphFamily(outer) === 'strip'
        && modes.every(item => item.mode === 0 && item.presentationCode === 2
          && item.xyPresentation === 'mean' && item.xyUncertaintyVisible === false
          && [8, 10].includes(item.drawFlags)
          && ((item.drawFlagsWord & 0x8000) !== 0) === flipAxes)
        && connections.every(item => item.connectLines) && styles.every(item => item.symbolVisible === true)){
        const entries = seriesRecords(outer)?.filter(entry => entry.dataSetIndex !== null) || [];
        if(!completeSeriesIndices(entries,count) || entries.some(entry =>
          entry.schema !== 'rgba' || entry.style?.size !== 313)) return null;
        const bars = entries.map(({style, plot}) => {
          if((outer.bytes[style.start + 15] & 0x10) === 0) return false;
          return outer.bytes[style.start + 224] === 255 && outer.bytes[plot.start + 83] === 0
            && [0, 1, 2].every(i => outer.bytes[style.start + 221 + i] === outer.bytes[plot.start + 80 + i])
            ? true : null;
        });
        if(bars.every(value => value === true) && modes.every(item => item.errorCode === 0
          && [8, 10].includes(item.drawFlagsWord & 0x7fff) && [0, 0x0800].includes(item.presentationFlags))){
          return { graphType: 'bar', flipAxes, signature, pointMode: 'overlay',
            rowsAsObservations: true, connectRows: true, presentation: 'matched-column-rows-with-bars' };
        }
        if(bars.every(value => value === false) && modes.every(item => item.drawFlags === 8)){
          return { graphType: 'strip', flipAxes, signature,
            rowsAsObservations: true, connectRows: true, presentation: 'matched-column-rows' };
        }
      }
      return null;
    }
    // Native Column row-wise diverging bars. The Graphitix grouped/row-bar
    // projection handles actual signed values without synthesizing a summary.
    if(matches([2, 2, 2, 48])){
      const modes = extractSeriesPlotModes(outer);
      const connections = extractSeriesConnections(outer);
      if(modes?.length === 2 && connections?.length === 2
        && modes.every(item => item.mode === 1 && item.presentationCode === 3
          && item.errorCode === 0 && item.drawFlags === 8)
        && connections.every(item => item.connectLines === false)){
        return { graphType: 'bar', flipAxes: true, rowsAsGroups: true,
          presentation: 'diverging-row-bars', signature };
      }
      return null;
    }
    // Independently Prism-authored Column individual-values graphs in the
    // atlas use this categorical dot/mean-bar signature.  The presentation
    // lives in the native plot occurrences rather than a Box body code.
    // Require the whole verified configuration; do not generalize unknown
    // signatures to Strip merely because they have no connecting lines.
    if(matches([1, 1, 1, 2]) && seriesGraphFamily(outer) !== 'bar'){
      const modes = extractSeriesPlotModes(outer);
      const connections = extractSeriesConnections(outer);
      const styles = extractSeriesStyles(outer);
      if(modes?.length >= 2 && connections?.length === modes.length
        && styles?.length === modes.length
        && modes.every(item => item.mode === 0 && item.presentationCode === 3
          && item.errorCode === 0 && (item.drawFlags === 8 || item.drawFlags === 12))
        && modes.some(item => item.drawFlags === 12)
        && connections.every(item => item.connectLines === false)
        && styles.every(item => item.symbolVisible === true)){
        return { graphType: 'strip', flipAxes: false, signature,
          presentation: 'individual-values-with-mean-bars' };
      }
      // This header is shared with the independently witnessed Grouped
      // superimposed Strip. Resolve its body and arrangement in the grouped
      // decoder; an unmatched Column signature alone is not a rejection.
      return extractGroupedColumnGraphPresentation(outer, signature);
    }
    const match = known.find(item => matches(item[0]));
    if(match){
      const modes = extractSeriesPlotModes(outer);
      const rowsAsObservations = ['strip', 'box'].includes(match[1]) && modes?.length > 0
        && modes.every(item => item.xyPresentation === 'mean' && item.xyUncertaintyVisible === false);
      return { graphType: match[1], flipAxes: match[2], signature, rowsAsObservations };
    }
    // Prism's Column/OneWay bar display can draw each *row* independently
    // instead of summarizing the rows in a dataset. This is a graph setting,
    // not a Grouped table format. Require the concordant series records before
    // interpreting the native horizontal-bar header.
    if(matches([2, 2, 2, 8]) && seriesGraphFamily(outer) === 'bar'){
      const modes = extractSeriesPlotModes(outer);
      if(modes?.length && modes.every(item => item.mode === 1
        && item.presentationCode === 3 && item.errorCode === 0
        && item.drawFlags === 8)){
        return { graphType: 'bar', flipAxes: true, rowsAsGroups: true, signature };
      }
    }
    return extractGroupedColumnGraphPresentation(outer, signature);
  }

  function extractColumnGraphType(outer){
    return extractColumnGraphPresentation(outer)?.graphType || '';
  }

  function extractColumnFlipAxes(outer){
    const presentation = extractColumnGraphPresentation(outer);
    return presentation ? presentation.flipAxes : null;
  }

  function extractPartsOfWholeGraphType(outer){
    // The plot record identifies the shape; the graph header field can change
    // independently when Prism saves other presentation settings.
    const records = outer.records.filter(record => record.type === 0x80D6 && record.size >= 44);
    if(records.length !== 1) return '';
    const type = view(outer.bytes).getUint32(records[0].start + 20, true);
    return ({ 1: 'pie', 2: 'donut', 4: 'stacked' })[type] || '';
  }

  function extractPieStackWidthFraction(outer, sourceReferences){
    // The independently qualified vertical-slice profile has a single
    // plotted dataset and one 612-byte 0x80D6 record. Its +36 float is the
    // width authority; the neighboring integer is not a width mirror.
    if(sourceReferences?.status!=='present' || sourceReferences.ids?.length!==1) return null;
    const records=outer.records.filter(record=>record.type===0x80D6);
    if(records.length!==1 || records[0].size!==612 || extractPartsOfWholeGraphType(outer)!=='stacked') return null;
    const value=view(outer.bytes).getFloat32(records[0].start+36,true);
    return Number.isFinite(value)&&value>0&&value<=1?value:null;
  }

  // The four perceptual preset IDs were independently compared against all
  // 256 RGB samples and reciprocally edited in native Prism. This establishes
  // the palette selector only, not the reduction, range, interpolation or
  // native-copy capability. Resolve it inside its owning heatmap record.
  function extractGroupedHeatmapEvidence(outer, header){
    if(header?.presentationCode !== 40 || header.flags !== 0
      || header.familyCodes?.length !== 2 || !header.familyCodes.every(code => code === 1)) return null;
    const owners = graphChildren(outer).filter(record => record.type === 0x80f4);
    if(owners.length !== 1 || owners[0].size !== 200) return null;
    const owner = owners[0];
    const children = childrenOf(outer, owner);
    const descriptors = children.filter(record => record.type === 0x00f5);
    const selectors = children.filter(record => record.type === 0x00fe);
    if(descriptors.length !== 1 || descriptors[0].size !== 44
      || selectors.length !== 1 || selectors[0].size !== 12) return null;
    const descriptor = descriptors[0], selector = selectors[0], data = view(outer.bytes);
    // The owner reference is not a palette-mode enum. The independently
    // authored preset graphs have different references, and a selector
    // attached to the wrong graph object can fall back to another palette.
    const graph = outer.nodes.get(owner.offset)?.parent;
    const container = graphChildren(outer).filter(record => record.type === 0x8018);
    if(graph?.size !== 2 || container.length !== 1 || container[0].size !== 12) return null;
    const graphId = data.getUint16(graph.start, true);
    const objectId = data.getUint32(owner.start + 4, true);
    const objects = childrenOf(outer, container[0]).filter(record => record.type === 0x80fa && record.size === 30);
    const fields = objects.flatMap(record => childrenOf(outer, record).filter(child => child.type === 0x00f8));
    const legends = objects.flatMap(record => childrenOf(outer, record).filter(child => child.type === 0x00f9));
    const tickRecord=legends.length===1&&legends[0].size>=60?legends[0]:null;
    const legendTickCount=tickRecord?data.getUint32(tickRecord.start+56,true):0;
    if(data.getUint32(owner.start + 8, true) !== graphId
      || data.getUint32(container[0].start, true) !== graphId
      || fields.length !== 1 || fields[0].size !== 116
      || legends.length !== 1 || legends[0].size < 60
      || data.getUint32(legends[0].start+4,true)!==60
      || legends[0].size !== 60+12*data.getUint32(legends[0].start+56,true)
      || data.getUint32(fields[0].start + 4, true) !== objectId
      || data.getUint32(fields[0].start + 8, true) !== graphId
      || data.getUint32(legends[0].start + 8, true) !== objectId
      || data.getUint32(legends[0].start + 16, true) !== objectId
      || legendTickCount<2 || legendTickCount>10) return null;
    if(data.getUint32(owner.start, true) !== 4
      || data.getUint32(descriptor.start, true) !== 2
      || data.getUint32(descriptor.start + 4, true) !== descriptor.size
      || data.getUint32(descriptor.start + 8, true) !== data.getUint32(owner.start + 4, true)
      || data.getUint32(descriptor.start + 12, true) !== 0
      || data.getUint32(descriptor.start + 16, true) !== 1
      || data.getUint32(selector.start, true) !== 2
      || data.getUint32(selector.start + 4, true) !== 0) return null;
    const field = nativeScalarField(selector, 8, 'uint32');
    const code = readNativeScalar(outer.bytes, field);
    const preset = ({5:'magma',6:'inferno',7:'plasma',8:'viridis'})[code];
    const presetEvidence = preset ? { preset, code, recordOffset: selector.offset, field } : null;
    const result = { preset: presetEvidence, reduction: null };
    // Independent Format Graph edits establish the method at +76, not the
    // owner discriminator at +0 or the graph-local reference at +4.
    const methodField = nativeScalarField(owner,76,'uint32');
    const methodCode = readNativeScalar(outer.bytes,methodField);
    const method = ['mean','median','geomean','sd','sem','cv'][methodCode];
    const rows = data.getUint32(owner.start+68,true), columns = data.getUint32(owner.start+72,true);
    const rangeFlags = data.getUint32(owner.start+12,true);
    if(!method || rows < 1 || columns < 1 || (rangeFlags & ~0xc0)!==0x80709) return result;
    const range = { min:data.getFloat64(owner.start+28,true),max:data.getFloat64(owner.start+36,true),
      autoMin:!!(rangeFlags&0x40),autoMax:!!(rangeFlags&0x80) };
    if(!Number.isFinite(range.min)||!Number.isFinite(range.max)||range.min>range.max) return result;
    const axes = axisSegmentsByRole(outer);
    const x = axes?.get(0), y = axes?.get(3);
    if(x?.size!==134||y?.size!==134) return result;
    const xFlags=data.getUint16(x.start+26,true),yFlags=data.getUint16(y.start+26,true);
    const xLabelRecords=childrenOf(outer,x).filter(record=>record.type===0x88&&record.size===2);
    if(![0x100,0x300].includes(xFlags)||![0x100,0x300].includes(yFlags)||xLabelRecords.length!==1) return result;
    const labelFlags=data.getUint16(xLabelRecords[0].start,true);
    if(![0,8].includes(labelFlags)) return result;
    const axisRanges=extractAxisRanges(outer);
    if(axisRanges?.x?.min!==1||axisRanges?.x?.max!==columns
      ||axisRanges?.primaryY?.min!==1||axisRanges?.primaryY?.max!==rows) return result;
    const rangeFields={flags:nativeScalarField(owner,12,'uint32'),
      min:nativeScalarField(owner,28,'float64'),max:nativeScalarField(owner,36,'float64')};
    const majorTickModeField=nativeScalarField(fields[0],12,'uint32');
    const majorTickIntervalField=nativeScalarField(fields[0],44,'float64');
    const majorTickMode=readNativeScalar(outer.bytes,majorTickModeField);
    const majorTickInterval=readNativeScalar(outer.bytes,majorTickIntervalField);
    result.reduction={ method, methodCode, methodField, rows, columns, range, rangeFields, rangeFlags,
      legendTickCount,majorTickMode,majorTickInterval,
      majorTickIntervalSupported:[3,35].includes(majorTickMode)&&Number.isFinite(majorTickInterval)&&majorTickInterval>0,
      majorTickModeField,majorTickIntervalField,
      rowLabelMode:yFlags===0x300?'source':'ordinal',columnLabelMode:labelFlags===8?'source':'ordinal',
      labelFields:{rowLabelMode:nativeScalarField(y,26,'uint16'),columnLabelMode:nativeScalarField(xLabelRecords[0],0,'uint16')} };
    return result;
  }

  // Raw-value Heatmaps use Prism's Column storage, but their plot records are
  // only source bindings for the matrix. Admit this distinct profile from its
  // graph-local owner, selector, axes and plot shape; dataset contents and
  // titles are deliberately not classifier evidence.
  function extractRawValueHeatmapEvidence(outer, header){
    if(header?.presentationCode !== 40 || header.flags !== 16
      || header.familyCodes?.length !== 2 || !header.familyCodes.every(code => code === 1)) return null;
    const owners = graphChildren(outer).filter(record => record.type === 0x80f4);
    if(owners.length !== 1 || owners[0].size !== 200) return null;
    const owner = owners[0];
    const children = childrenOf(outer, owner);
    const descriptors = children.filter(record => record.type === 0x00f5);
    const selectors = children.filter(record => record.type === 0x00fe);
    if(descriptors.length !== 1 || descriptors[0].size !== 44
      || selectors.length !== 1 || selectors[0].size !== 12) return null;
    const descriptor = descriptors[0], selector = selectors[0], data = view(outer.bytes);
    const graph = outer.nodes.get(owner.offset)?.parent;
    const containers = graphChildren(outer).filter(record => record.type === 0x8018);
    if(graph?.size !== 2 || containers.length !== 1 || containers[0].size !== 12) return null;
    const graphId = data.getUint16(graph.start, true);
    const ownerId = data.getUint32(owner.start + 4, true);
    const objects = childrenOf(outer, containers[0]).filter(record => record.type === 0x80fa && record.size === 30);
    const fields = objects.flatMap(record => childrenOf(outer, record).filter(child => child.type === 0x00f8));
    const legends = objects.flatMap(record => childrenOf(outer, record).filter(child => child.type === 0x00f9));
    if(data.getUint32(owner.start + 8, true) !== graphId
      || data.getUint32(containers[0].start, true) !== graphId
      || fields.length !== 1 || fields[0].size !== 116
      || legends.length !== 1 || legends[0].size < 60
      || data.getUint32(legends[0].start + 4, true) !== 60
      || legends[0].size !== 60 + 12 * data.getUint32(legends[0].start + 56, true)
      || data.getUint32(fields[0].start + 4, true) !== graphId
      || data.getUint32(fields[0].start + 8, true) !== graphId
      || data.getUint32(legends[0].start + 8, true) !== graphId
      || data.getUint32(legends[0].start + 16, true) !== graphId) return null;
    if(data.getUint32(owner.start, true) !== 4
      || data.getUint32(descriptor.start, true) !== 2
      || data.getUint32(descriptor.start + 4, true) !== descriptor.size
      || data.getUint32(descriptor.start + 8, true) !== ownerId
      || data.getUint32(descriptor.start + 12, true) !== 1
      || data.getUint32(descriptor.start + 16, true) !== 0
      || data.getUint32(selector.start, true) !== 2
      || data.getUint32(selector.start + 4, true) !== 1) return null;
    const paletteField = nativeScalarField(selector, 8, 'uint32');
    const paletteCode = readNativeScalar(outer.bytes, paletteField);
    const methodField = nativeScalarField(owner, 76, 'uint32');
    const methodCode = readNativeScalar(outer.bytes, methodField);
    const rows = data.getUint32(owner.start + 68, true);
    const columns = data.getUint32(owner.start + 72, true);
    const rangeFlags = data.getUint32(owner.start + 12, true);
    const min = data.getFloat64(owner.start + 28, true);
    const max = data.getFloat64(owner.start + 36, true);
    if(paletteCode !== 1 || methodCode !== 0 || rangeFlags !== 0x8060d
      || rows < 1 || columns < 1 || !Number.isFinite(min) || !Number.isFinite(max) || min >= max) return null;
    const axes = axisSegmentsByRole(outer);
    const x = axes?.get(0), y = axes?.get(3);
    const xLabels = x ? childrenOf(outer, x).filter(record => record.type === 0x88 && record.size === 2) : [];
    const yLabels = y ? childrenOf(outer, y).filter(record => record.type === 0x88 && record.size === 2) : [];
    if(x?.size !== 134 || y?.size !== 134
      || data.getUint16(x.start + 26, true) !== 0x100
      || data.getUint16(y.start + 26, true) !== 0x100
      || xLabels.length !== 1 || data.getUint16(xLabels[0].start, true) !== 10
      || yLabels.length !== 1 || data.getUint16(yLabels[0].start, true) !== 2) return null;
    const ranges = extractAxisRanges(outer);
    if(ranges?.x?.min !== 1 || ranges.x.max !== columns
      || ranges.primaryY?.min !== 1 || ranges.primaryY.max !== rows) return null;
    const plots = extractGraphPlotOccurrences(outer, tableDirectory(outer));
    if(!Array.isArray(plots) || plots.length !== columns
      || plots.some((plot, index) => plot.role !== 'dataset' || plot.dataSetIndex !== index
        || plot.recordSize !== 144 || plot.mode !== 0 || plot.presentationCode !== 2
        || plot.presentationFlags !== 64 || plot.errorCode !== 0 || plot.drawFlags !== 0
        || plot.connectLines !== false || plot.symbolVisible !== true)
      || new Set(plots.map(plot => plot.nativeDataSetId)).size !== columns) return null;
    const frame = locateCartesianFrameResize(outer);
    const bar = outer.nodes.get(fields[0].offset)?.parent;
    if(!frame || !bar || data.getUint16(bar.start, true) !== 16) return null;
    const [frameWidth, frameHeight] = frame.units;
    const [left, top] = frame.rectTuple[2];
    const barLeft = data.getInt16(bar.start + 10, true);
    const barTop = data.getInt16(bar.start + 12, true);
    const barWidth = data.getInt16(bar.start + 14, true) - barLeft;
    const barHeight = data.getInt16(bar.start + 16, true) - barTop;
    const barGap = barLeft - left - frameWidth;
    if(frameWidth !== frameHeight || frameWidth <= 0 || barTop !== top || barGap < 0
      || barHeight !== frameHeight || barWidth <= 0
      || barWidth !== data.getUint32(fields[0].start + 92, true)
      || barHeight !== data.getUint32(fields[0].start + 96, true)) return null;
    const tickCount = data.getUint32(legends[0].start + 56, true);
    if(tickCount !== 3) return null;
    return {
      matrixExtentPt: frameWidth * 72 / GRAPHICS_UNITS_PER_INCH,
      colorBarWidthPx: barWidth * CSS_PIXELS_PER_INCH / GRAPHICS_UNITS_PER_INCH,
      colorBarGapPx: barGap * CSS_PIXELS_PER_INCH / GRAPHICS_UNITS_PER_INCH,
      rows, columns, min, max, rangeFlags, rangeFields: {
        flags: nativeScalarField(owner, 12, 'uint32'),
        min: nativeScalarField(owner, 28, 'float64'),
        max: nativeScalarField(owner, 36, 'float64')
      },
      paletteCode, paletteField, methodCode, methodField, legendTickCount: tickCount,
      rowLabelsVisible: false, columnLabelsVisible: true,
      plotObjectIds: plots.map(plot => plot.plotObjectId),
      sourceDataSetIds: plots.map(plot => plot.nativeDataSetId)
    };
  }

  function extractGraphFamilyEvidence(outer){
    const data = view(outer.bytes);
    const headers = outer.records.filter(record => record.type === 0x0013 && record.size === 48);
    const header = headers.length === 1 ? {
      familyCodes: [data.getUint16(headers[0].start + 14, true), data.getUint16(headers[0].start + 38, true)],
      presentationCode: data.getUint16(headers[0].start + 42, true),
      flags: data.getUint8(headers[0].start + 29),
      pieFlag: (data.getUint8(headers[0].start + 29) & 0x08) !== 0
    } : null;
    const objectTree = extractGraphObjectTree(outer);
    const objectKinds = Array.from(new Set(objectTree.objects.map(object => object.kindCode))).sort((a, b) => a - b);
    const plotCount = outer.records.filter(record => record.type === 0x8028).length;
    const partsOfWhole = extractPartsOfWholeGraphType(outer);
    const columnPresentation = extractColumnGraphPresentation(outer);
    const heatmap = extractGroupedHeatmapEvidence(outer,header);
    const rawValueHeatmap = extractRawValueHeatmapEvidence(outer,header);
    const evidence = {
      header, objectKinds, plotCount,
      pieObject: outer.records.some(record => record.type === 0x80D6 && record.size >= 44),
      partsOfWhole: partsOfWhole || null,
      columnPresentation: columnPresentation || null,
      heatmapPreset: heatmap?.preset || null,
      heatmapReduction: heatmap?.reduction || null,
      rawValueHeatmap: rawValueHeatmap || null
    };
    const candidates = [];
    if(evidence.pieObject && partsOfWhole) candidates.push(partsOfWhole);
    if(columnPresentation?.graphType) candidates.push(columnPresentation.graphType);
    if(rawValueHeatmap) candidates.push('heatmap');
    if(plotCount > 0 && !candidates.length) candidates.push('series');
    const distinct = Array.from(new Set(candidates));
    return {
      family: distinct.length === 1 ? distinct[0] : 'unknown',
      confidence: distinct.length === 1 ? 'compositional' : 'unresolved',
      candidates: distinct,
      evidence,
      diagnostics: distinct.length > 1 ? [{ code: 'family-evidence-conflict', candidates: distinct }] : []
    };
  }

  function extractColumnPointMode(outer, presentation = extractColumnGraphPresentation(outer),
    distribution = distributionPresentation(outer, tableDirectory(outer), presentation)){
    if(presentation?.pointMode === 'none' || presentation?.pointMode === 'overlay'){
      return presentation.pointMode;
    }
    if(presentation?.presentation === 'grouped-individual-values-with-mean-sd-bars') return 'overlay';
    const signature = columnPlotSignature(outer);
    if(signature && signature[0] === 3 && signature[1] === 3
      && signature[2] === 3 && [13, 14].includes(signature[3])){
      return 'overlay';
    }
    if(presentation?.graphType === 'bar'){
      const plots = extractSeriesPlotModes(outer) || [];
      // A witnessed Column median selector adds bit 10 to the drawing
      // word without enabling observation marks. Require the independent
      // Bar body and the decoded median summary before removing that bit.
      const medianColumn = signature?.join(',') === '5,5,5,3' && seriesGraphFamily(outer) === 'bar';
      const drawingCode = plot => medianColumn && plot.errorDirectionCode === 0
        && plot.presentationFlags === 0x0800 && plot.drawFlagsWord === 0x040c
        && ['median-point', 'median-ci', 'median-range', 'median-iqr'].includes(plot.barSummary)
        ? 12 : plot.drawFlagsWord & 0x7fff;
      if(plots.length && plots.every(plot => (plot.mode === 0 && plot.presentationCode === 3 && plot.drawFlags === 10)
        || isNativeBarSummaryPlot(plot, drawingCode(plot)))) return 'none';
      // Column summary bars can retain dormant symbol styles (including a
      // nonzero size and shape). The typed bar header and concordant plot
      // records, not those style defaults, establish absence of point marks.
      if(signature?.join(',') === '5,5,5,3' && seriesGraphFamily(outer) === 'bar'
        && completeSeriesIndices(plots, plots.length) && plots.length
        && plots.every(plot => plot.mode === 1 && plot.presentationCode === 5
          && plot.presentationFlags === 0x0801 && plot.errorCode === 1
          && [8, 40].includes(plot.drawFlagsWord))) return 'none';
    }
    const { pointModes: modes, whiskerRules } = distribution;
    if(whiskerRules.length && whiskerRules.every(item => item.outliersOnly)) return 'outliers';
    if(!modes.length || modes.some(item => typeof item.pointsVisible !== 'boolean')) return '';
    return modes.some(item => item.pointsVisible) ? 'overlay' : 'none';
  }

  function distributionPresentation(outer, tables, presentation = extractColumnGraphPresentation(outer)){
    const pointModes = [], whiskerRules = [];
    const result = { pointModes, whiskerRules };
    if(!['box', 'violin'].includes(presentation?.graphType)) return result;
    const entries = seriesRecords(outer, tables);
    if(!entries?.length || entries.some(entry => !entry.style || !entry.schema)) return result;
    const columnBox = presentation.signature?.[0] === 4;
    for(const {dataSetIndex, style, schema} of entries){
      if(!Number.isInteger(dataSetIndex)) continue;
      const selector = outer.bytes[style.start + 125];
      // Outliers are not a Boolean visibility edit. Keep the 0/6 inverse
      // unavailable for these plots, even when every series has outliers.
      pointModes.push({ dataSetIndex, code: selector,
        pointsVisible: selector === 6 ? true : (selector === 0 ? false : null) });
      if(presentation.graphType !== 'box') continue;
      const code = outer.bytes[style.start + 24];
      const mirrorCode = outer.bytes[style.start + 105];
      // Native 10.1.2 conflict probes: Column +125 controls both endpoints
      // and marks. Matching +24/+105 can retain an earlier choice on save.
      const coupled = columnBox && (style.size === 313 || style.size === 317);
      const active = coupled ? (selector === 6 ? 0 : selector) : code;
      const rule = code !== mirrorCode || code > 2 ? null
        : (active === 2 && schema === 'rgba' ? 'percentile10-90'
          : ({ 0: 'range', 1: 'iqr15' }[active] || null));
      whiskerRules.push({ dataSetIndex, code, mirrorCode, rule,
        outliersOnly: coupled && (rule === 'percentile10-90' || rule === 'iqr15') });
    }
    return result;
  }

  function extractBoxWhiskerRules(outer, tables = tableDirectory(outer)){
    return distributionPresentation(outer, tables).whiskerRules;
  }

  function extractColumnPointModes(outer, tables = tableDirectory(outer)){
    return distributionPresentation(outer, tables).pointModes;
  }

  function extractZvalFrame(outer){
    const { bytes, records } = outer;
    const items = records.filter(r => r.type === 0x0852);
    if(items.length !== 1){
      return null;
    }
    const r = items[0];
    if(r.size < 16 || tagName(bytes, r.start, 4) !== 'Zval'){
      return null;
    }
    const data = view(bytes);
    const compressed = data.getUint32(r.start + 4, true);
    const expanded = data.getUint32(r.start + 8, true);
    if(compressed > MAX_PROPERTIES || expanded > MAX_PROPERTIES || r.size !== compressed + 16
      || tagName(bytes, r.start + 12 + compressed, 4) !== 'Zend'){
      return null;
    }
    return { payload: bytes.subarray(r.start + 12, r.start + 12 + compressed), expanded };
  }

  function parsePropertyTree(bytes){
    const data = view(bytes);
    let offset = 0;
    let count = 0;
    function need(n){
      if(n < 0 || n > bytes.length - offset){
        throw new Error('Truncated Prism property tree');
      }
      const old = offset;
      offset += n;
      return old;
    }
    function marker(expected){
      const p = need(expected.length);
      if(tagName(bytes, p, expected.length) !== expected){
        throw new Error('Invalid Prism property marker');
      }
    }
    function uint32(){
      return data.getUint32(need(4), true);
    }
    function value(depth){
      if(depth > MAX_DEPTH || ++count > MAX_RECORDS){
        throw new Error('Prism property tree exceeds bounds');
      }
      marker('Mval');
      const type = uint32();
      const size = uint32();
      if(size > bytes.length - offset){
        throw new Error('Invalid Prism property value length');
      }
      const end = offset + size;
      let result;
      if(type === 5){
        result = new Map();
        while(offset < end && tagName(bytes, offset, 4) !== 'Dfin'){
          marker('Dkey');
          const keySize = uint32();
          if(keySize > 8192){
            throw new Error('Oversized Prism property key');
          }
          const key = text(bytes.subarray(need(keySize), offset));
          marker('Dval');
          if(result.has(key)){
            throw new Error('Duplicate Prism property key');
          }
          result.set(key, value(depth + 1));
        }
        marker('Dfin');
      }else if(type === 6){
        marker('Asiz');
        const length = uint32();
        if(length > MAX_RECORDS){
          throw new Error('Oversized Prism property array');
        }
        result = [];
        for(let j = 0; j < length; j += 1){
          marker('Aval');
          result.push(value(depth + 1));
        }
        marker('Afin');
      }else{
        const start = need(size);
        result = { type, bytes: bytes.subarray(start, start + size) };
      }
      if(offset !== end){
        throw new Error('Prism property length does not match its contents');
      }
      marker('Mend');
      return result;
    }
    const result = value(0);
    if(offset !== bytes.length){
      throw new Error('Trailing Prism property bytes');
    }
    return result;
  }

  // Inverse of parsePropertyTree. Unknown scalar types retain their exact
  // bytes; the serializer assigns no meaning or edit permission to them.
  function serializePropertyTree(tree){
    let count = 0;
    const encoder = new TextEncoder();
    const tag = value => encoder.encode(value);
    const integer = value => {
      const bytes = new Uint8Array(4);
      new DataView(bytes.buffer).setUint32(0, value, true);
      return bytes;
    };
    const concat = parts => {
      const length = parts.reduce((sum, part) => sum + part.length, 0);
      if(length > MAX_PROPERTIES) throw new Error('Prism property tree exceeds bounds');
      const result = new Uint8Array(length);
      let position = 0;
      for(const part of parts){ result.set(part, position); position += part.length; }
      return result;
    };
    function value(node, depth){
      if(depth > MAX_DEPTH || ++count > MAX_RECORDS) throw new Error('Prism property tree exceeds bounds');
      let type, payload;
      if(node instanceof Map){
        type = 5;
        const parts = [];
        for(const [key, child] of node){
          if(typeof key !== 'string') throw new TypeError('Prism property key must be text');
          const encoded = encoder.encode(key);
          if(encoded.length > 8192) throw new Error('Oversized Prism property key');
          parts.push(tag('Dkey'), integer(encoded.length), encoded, tag('Dval'), value(child, depth + 1));
        }
        payload = concat([...parts, tag('Dfin')]);
      }else if(Array.isArray(node)){
        type = 6;
        if(node.length > MAX_RECORDS) throw new Error('Oversized Prism property array');
        payload = concat([tag('Asiz'), integer(node.length),
          ...node.flatMap(child => [tag('Aval'), value(child, depth + 1)]), tag('Afin')]);
      }else{
        if(!node || !Number.isInteger(node.type) || node.type < 0 || node.type > 0xffffffff
          || node.type === 5 || node.type === 6 || !(node.bytes instanceof Uint8Array)){
          throw new TypeError('Invalid Prism scalar property');
        }
        type = node.type;
        payload = node.bytes;
      }
      return concat([tag('Mval'), integer(type), integer(payload.length), payload, tag('Mend')]);
    }
    return value(tree, 0);
  }

  function propertyTreeFields(tree){
    const result = [];
    const escape = key => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
    function visit(node, path, key, depth){
      if(depth > MAX_DEPTH || result.length > MAX_RECORDS) throw new Error('Prism property tree exceeds bounds');
      if(node instanceof Map){
        for(const [name, child] of node) visit(child, `${path}/${escape(name)}`, name, depth + 1);
      }else if(Array.isArray(node)){
        node.forEach((child, index) => visit(child, `${path}/${index}`, key, depth + 1));
      }else{
        if(!node || !(node.bytes instanceof Uint8Array)) throw new TypeError('Invalid Prism scalar property');
        const rgba = node.type === 1 && node.bytes.length === 4
          && (/color(?:_p6)?$/i.test(key) || key === 'PCFF_GridLine_Array')
          ? Array.from(node.bytes) : null;
        result.push({ path, nativeKey: key, nativeType: node.type,
          byteLength: node.bytes.length,
          rawHex: Array.from(node.bytes, byte => byte.toString(16).padStart(2, '0')).join(''),
          storageType: rgba ? 'rgba8' : 'opaque',
          storedValue: rgba ? { rgba, hex: '#' + rgba.map(byte => byte.toString(16).padStart(2, '0')).join(''),
            opacity: rgba[3] / 255 } : null,
          // Visibility, inheritance and mirrors are properties of the owner,
          // not of an isolated named-color leaf.
          effectiveValue: null });
      }
    }
    visit(tree, '', '', 0);
    return result;
  }

  function colorsFromTree(rootTree){
    const result = { fontColor: '', axisColor: '' };
    const textColors = [];
    const lineColors = [];
    const colors = [];
    function visit(node){
      if(node instanceof Map){
        for(const [key, value] of node){
          if(value && value.type === 1 && value.bytes?.length === 4 && /color$/i.test(key)){
            const rgba = Array.from(value.bytes);
            colors.push({ key, rgba });
            // Red, blue, 25%, and 50% transparency samples confirm RGBA
            // order and alpha scaling for PCFF_Plot::symbolcolor/errorcolor.
            if(rgba[3] === 255){
              const hex = '#' + rgba.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('');
              if(key === 'IPGAxSeg::textcolor') textColors.push(hex);
              if(key === 'PCFF_LineStyle::linecolor') lineColors.push(hex);
            }
          }
          visit(value);
        }
      }else if(Array.isArray(node)){
        node.forEach(visit);
      }
    }
    visit(rootTree);
    // The recipient's style API has one font/axis color, not one per Prism
    // segment. A majority vote would silently destroy intentional variation.
    const uniform = items => items.length && items.every(item => item === items[0]) ? items[0] : '';
    result.fontColor = uniform(textColors);
    result.axisColor = uniform(lineColors);
    result.rawNamedColors = colors;
    return result;
  }

  function locateAxisTickTextColors(outer, tree){
    const axes=tree instanceof Map?tree.get('IPGAxis_Array'):null;
    if(!axisSegmentsByRole(outer)||!Array.isArray(axes)||axes.length!==3
      ||axes.some(axis=>!Array.isArray(axis)||axis.length!==3
        ||axis.some(segment=>!(segment instanceof Map)))) return null;
    const result={};
    for(const [index,axis] of ['x','primaryY'].entries()){
      const active=locateAxisTypographySegments(outer,index===0?'x':'y');
      if(!active) continue;
      const mirrors=active.map(({index:segmentIndex,record})=>{
        const leaf=axes[index][segmentIndex%3].get('IPGAxSeg::textcolor');
        const color=colorFromRgba(leaf);
        if(color?.opacity!==1||!color.rgba.slice(0,3).every((channel,i)=>outer.bytes[record.start+44+i]===channel)) return null;
        return {leaf,color,offset:record.start+44};
      });
      if(mirrors.some(item=>!item)||mirrors.some(item=>item.color.hex!==mirrors[0].color.hex)) continue;
      const color=mirrors[0].color;
      const labelStyles=locateAxisTickTextOwners(outer,active);
      if(!labelStyles||labelStyles.some(item=>{
        const explicit=item.effectiveRuns?.[0]?.color;
        return explicit?explicit.hex!==color.hex||explicit.opacity!==1:color.hex!=='#000000';
      })) continue;
      result[axis]={...mirrors[0],mirrors,labelStyles};
    }
    return result;
  }

  // The native opaque black separator profile has independent witnesses at
  // widths 1 pt and 3 pt (Cocktail-pH-Gelation and Encaps-CTG-NoMat-FracViab).
  // Do not conflate mode-2 shaded gaps or mode-0 estimation marks with it.
  const categoricalSeparatorWidths = Object.freeze([9, 11]);
  const separatorCompanions = Object.freeze([[0xa8,32],[0xa8,32],[0xa9,44],[0xa9,44]]);
  const separatorColorKeys = Object.freeze(['fillcolor','fillcolor_p6','gridcolor','patterncolor']);

  function locateCategoricalSeparatorAxis(outer, tree, role = 0){
    const segment = axisSegmentsByRole(outer)?.get(role);
    const properties = tree?.get('IPGAxis_Array')?.[role / 3]?.[0];
    if(segment?.size !== 134 || !(properties instanceof Map)) return null;
    const children = childrenOf(outer,segment);
    const data = view(outer.bytes);
    const ticks = children.filter(r => r.type === 0x27);
    const range = extractAxisRanges(outer)?.[role === 0 ? 'x' : 'primaryY'];
    const count = ticks.length;
    const axisLength = data.getUint16(segment.start+30,true);
    if(count < 2 || !axisLength || range?.min !== 1 || range?.max !== count
      || range.majorTickInterval !== 1 || range.tickStart !== 1
      || data.getUint16(segment.start+90,true) !== count
      || ticks.some(r=>r.size!==10)) return null;
    const centers = ticks.map(r=>data.getUint16(r.start,true));
    if(centers.some((value,i)=>i && value<=centers[i-1])) return null;
    const step = (centers[count-1]-centers[0])/(count-1);
    if(centers.some((value,i)=>Math.abs(value-centers[0]-i*step)>1)) return null;
    const marks = children.filter(r => r.type === 0xf1);
    const flags = children.filter(r => r.type === 0xfc);
    const layouts = children.filter(r => r.type === 0xf2);
    const colors = properties.get('IPGAxSeg::addticks');
    const mode = data.getUint16(segment.start+88,true);
    if(marks.length !== flags.length || marks.length !== layouts.length
      || (marks.length ? mode !== 20 || !Array.isArray(colors) || colors.length !== marks.length
        : mode !== 0 || (colors !== undefined && (!Array.isArray(colors)||colors.length)))) return null;
    // The entire ordered record family is validated before granting authority.
    // Unknown drawing/mark children must remain intact, not be dropped.
    const expected = [[0x77,4],...marks.flatMap(()=>[[0xf1,34],[0xfc,12]]),
      ...ticks.map(()=>[0x27,10]),[0x85,34],[0x86,2],[0x87,2],[0x88,2],[0xad,41],
      ...(children.some(r=>r.type===0x103)?[[0x103,12]]:[]),
      ...marks.flatMap(()=>[[0xf2,110],...separatorCompanions])];
    if(children.length!==expected.length || children.some((r,i)=>r.type!==expected[i][0]||r.size!==expected[i][1])) return null;
    const close = outer.records.find(r=>r.offset>segment.offset && r.type===0x4025 && r.depth===segment.depth);
    if(!close || close.offset!==children.at(-1).start+children.at(-1).size) return null;
    const records = [];
    let offsetCorrection = null;
    for(let i=0;i<marks.length;i++){
      const mark=marks[i], flag=flags[i], layout=layouts[i];
      const m=mark.start, f=flag.start, l=layout.start;
      const ordinal=data.getFloat64(m,true), width=data.getUint32(l+28,true);
      const color=colors[i], companions=children.slice(children.indexOf(layout)+1,children.indexOf(layout)+5);
      if(!Number.isSafeInteger(ordinal) || ordinal<1 || ordinal>=count
        || records.some(item=>item.afterOrdinal===ordinal)
        || data.getUint16(m+8,true)!==1 || data.getUint32(f,true)!==1
        || data.getUint16(l,true)!==7 || data.getFloat64(l+2,true)!==ordinal
        || !categoricalSeparatorWidths.includes(width) || data.getUint32(l+70,true)!==width
        || data.getFloat32(l+90,true)!==0 || data.getFloat32(l+94,true)!==(width-7)*6
        || !(color instanceof Map) || color.size!==separatorColorKeys.length
        || separatorColorKeys.some(key=>{
          const leaf=color.get('PCFF_ATick::'+key);
          return leaf?.type!==1 || leaf.bytes?.length!==4 ||
            leaf.bytes.some((byte,index)=>byte!==(key==='gridcolor'&&index===3?16:0));
        })) return null;
      // Compare all opaque bytes with the independently observed template,
      // masking only the explicitly decoded ordinal, width and cache fields.
      const templates = categoricalSeparatorRecordPayloads(ordinal,width,0);
      const matches = (record,template,variable=[]) => {
        const raw=outer.bytes.subarray(record.start,record.start+record.size);
        return raw.length===template.length && raw.every((byte,j)=>variable.includes(j)||byte===template[j]);
      };
      if(!matches(mark,templates[0]) || !matches(flag,templates[1])
        || !matches(layout,templates[2],[102,103,104,105,106,107,108,109])
        || companions.some((record,j)=>!matches(record,templates[j+3]))) return null;
      const cached=data.getFloat64(l+102,true);
      const correction=(cached-1)*axisLength/(count-1)-centers[ordinal];
      if(!Number.isFinite(correction)||Math.abs(correction)>1) return null;
      // Native drawing cache uses the next category's stored centre; integer
      // tick records may truncate sub-unit coordinates. Retain the observed
      // source-specific correction, rather than a different graph's cache.
      if(offsetCorrection===null) offsetCorrection=correction;
      else if(Math.abs(offsetCorrection-correction)>1e-6) return null;
      records.push({afterOrdinal:ordinal,lineColor:'#000000',lineThicknessCode:width,
        linePattern:'dashed',lineTransparency:0,mark,flag,layout,companions});
    }
    return {segment,properties,children,records,ticks,centers,axisLength,count,close,
      offsetCorrection:offsetCorrection??0,mode};
  }

  // This is the native record schema for the verified profile, not a copied
  // graph or a template keyed to a filename. Only known mutable fields vary.
  function categoricalSeparatorRecordPayloads(ordinal,width,cache){
    const mark=new Uint8Array(34), flag=new Uint8Array(12), layout=new Uint8Array(110);
    const m=view(mark),f=view(flag),l=view(layout);
    m.setFloat64(0,ordinal,true);m.setUint16(8,1,true);mark[25]=0x3f;m.setUint32(26,0x22,true);
    f.setUint32(0,1,true);
    l.setUint16(0,7,true);l.setFloat64(2,ordinal,true);
    l.setUint32(12,0xffffffff,true);l.setUint32(16,20,true);
    l.setUint32(28,width,true);l.setUint32(34,1,true);
    l.setUint32(40,0xffffffff,true);l.setUint32(46,0xffffffff,true);
    l.setUint32(70,width,true);l.setUint32(78,0xffffffff,true);
    l.setFloat32(94,(width-7)*6,true);l.setFloat64(102,cache,true);
    const a8=new Uint8Array(32),a9=new Uint8Array(44);
    view(a8).setUint32(0,2,true);view(a9).setUint32(0,4,true);view(a9).setUint32(4,0xffffffff,true);
    return [mark,flag,layout,a8,a8.slice(),a9,a9.slice()];
  }

  function extractCategoricalSeparatorMarks(outer, tree, role){
    const located=locateCategoricalSeparatorAxis(outer,tree,role);
    return located?.records.map(({afterOrdinal,lineColor,lineThicknessCode,linePattern,lineTransparency})=>
      ({afterOrdinal,lineColor,lineThicknessCode,linePattern,lineTransparency})) || [];
  }

  function extractAxisPresentation(outer, tree){
    const segments = axisSegmentsByRole(outer);
    if(!segments) return null;
    const axes = tree?.get('IPGAxis_Array');
    const data = view(outer.bytes);
    const result = {};
    for(const [index, axis] of ['x', 'primaryY'].entries()){
      const segment = segments.get(index * 3);
      const properties = axes?.[index]?.[0];
      const textColor = colorFromRgba(properties?.get('IPGAxSeg::textcolor'));
      const children = childrenOf(outer, segment);
      const marks = children.filter(record => record.type === 0x0026 && record.size === 34);
      const layouts = children.filter(record => record.type === 0x00A2 && record.size === 110);
      const categoricalSeparatorMarks = children.some(record => record.type === 0xf1)
        ? extractCategoricalSeparatorMarks(outer, tree, index * 3) : [];
      const style = { textColor, ...(categoricalSeparatorMarks.length ? {categoricalSeparatorMarks} : {}) };
      result[axis] = style;
      if(!marks.length || marks.length !== layouts.length
        || layouts.some(record => data.getUint16(record.start, true) !== 7)) continue;
      const colors = properties?.get('IPGAxSeg::addticks');
      // The matching drawing record can carry a nearby cached coordinate.
      // Use the editable mark position unless Prism stored its sentinel,
      // as it does for the elapsed-time marks.
      const values = marks.map((record, i) => {
        const position = data.getFloat64(record.start, true);
        return position === Number.MAX_VALUE ? data.getFloat64(layouts[i].start + 2, true) : position;
      });
      const pairedIndex = ({ start }) => {
        const partner = data.getUint32(start + 36, true);
        return data.getUint32(start + 74, true) === partner ? partner : null;
      };
      style.marks = marks.flatMap((record, i) => {
        const mode = data.getUint16(record.start + 8, true);
        if(!(Math.abs(values[i]) < Number.MAX_VALUE)) return [];
        const start = layouts[i].start;
        const standardLine = mode === 1 && data.getUint16(start + 28, true) === 8
          && data.getUint32(start + 70, true) === 8;
        const label = text(outer.bytes.subarray(record.start + 10, record.start + 26), 'windows-1252')
          .split('\0', 1)[0].trim();
        const appearance = colors?.length === marks.length ? colors[i] : null;
        const fill = colorFromRgba(appearance?.get('PCFF_ATick::fillcolor'));
        const grid = colorFromRgba(appearance?.get('PCFF_ATick::gridcolor'));
        const dashSelector = data.getFloat32(start + 90, true);
        const dashLength = data.getFloat32(start + 94, true);
        const dashed = dashSelector === -3 && dashLength === 6;
        // Both boundaries retain the fill. Import the forward link once,
        // including when the two boundary strokes are switched off.
        const partner = pairedIndex(layouts[i]);
        const shadeEnd = layouts[partner] && pairedIndex(layouts[partner]) === i
          && values[partner] > values[i] && values[partner] < Number.MAX_VALUE
          ? values[partner] : null;
        // A shade-only boundary has no stroke in either layout mirror.
        // Require a reciprocal forward pair and identical nontransparent
        // typed fills; unrelated dormant mode-zero records stay inactive.
        const hasNoStroke = layout => data.getUint16(layout.start + 28, true) === 0
          && data.getUint32(layout.start + 70, true) === 0;
        const partnerFill = shadeEnd !== null && colors?.length === marks.length
          ? colorFromRgba(colors[partner]?.get('PCFF_ATick::fillcolor')) : null;
        const shadeOnly = mode === 0 && shadeEnd !== null && fill?.opacity > 0
          && partnerFill?.hex === fill.hex && partnerFill.opacity === fill.opacity
          && data.getUint16(marks[partner].start + 8, true) === 0
          && hasNoStroke(layouts[i]) && hasNoStroke(layouts[partner]);
        // The native solid reference-line profile stores width code 9 in
        // both mirrors, with literal RGB alongside the first one.
        const solidReference = mode === 5 && grid?.rgba?.length === 4
          && data.getUint16(start + 28, true) === 9
          && data.getUint32(start + 70, true) === 9
          && grid.rgba.slice(0, 3).every((channel, index) => outer.bytes[start + 30 + index] === channel)
          && data.getFloat32(start + 90, true) === -3
          && data.getFloat32(start + 94, true) === 12;
        // In the verified legacy black reference-mark profile, the
        // grid RGBA's final byte is 16 although the native stroke is opaque.
        // The layout's literal black RGB, matching width mirrors, active
        // mark type, opaque pattern ink and stroke profile corroborate it.
        // Do not infer this opacity convention for arbitrary colored marks.
        const ink = colorFromRgba(appearance?.get('PCFF_ATick::patterncolor'));
        const legacyDashedReference = mode === 1
          && data.getUint32(start + 28, true) === 10
          && data.getUint32(start + 70, true) === 10
          && dashSelector === -3 && dashLength === 18
          && grid?.hex === '#000000' && grid.rgba[3] === 16
          && ink?.hex === grid.hex && ink.opacity === 1;
        // Standard dashed reference marks use the same grid-color default
        // alpha byte as grid lines, not the opacity of the explicit stroke.
        // Confirm the literal RGB and both width mirrors before interpreting
        // that profile. Shade-only and custom translucent records retain their
        // independent typed color/opacity.
        const widthCode = data.getUint16(start + 28, true);
        const dashedReference = mode === 1 && widthCode >= 8 && widthCode <= 136
          && data.getUint32(start + 70, true) === widthCode
          && dashSelector === -3 && dashLength === (widthCode - 7) * 6
          && grid?.rgba?.slice(0, 3).every((channel, j) => outer.bytes[start + 30 + j] === channel);
        const opaqueDashed = dashedReference && grid.rgba[3] === 16;
        if(![1, 3].includes(mode) && !shadeOnly && !solidReference) return [];
        return [{ value: values[i], showLine: standardLine || solidReference || legacyDashedReference || dashedReference, showTick: !!label, label,
          ...(solidReference ? { lineThicknessCode: 9 } : legacyDashedReference ? { lineThicknessCode: 10 } : dashedReference ? { lineThicknessCode: widthCode } : {}),
          ...(grid ? { lineColor: grid.hex,
            lineTransparency: legacyDashedReference || opaqueDashed ? 0 : Number(((1 - grid.opacity) * 100).toFixed(4)) } : {}),
          linePattern: dashed || legacyDashedReference || dashedReference ? 'dashed' : 'solid',
          ...(shadeEnd !== null && fill ? {
            shadeEnd, shadeToNext: true, shadeColor: fill.hex, shadeOpacity: fill.opacity * 100
          } : {}) }];
      });
    }
    const strokes = findAxisStyleSections(outer)
      ?.map(({ strokeRecord }) => strokeRecord.size === 26 ? colorFromRecord(outer.bytes, strokeRecord.start + 4).hex : null);
    if(strokes?.[0] && strokes[0] === strokes[1]) result.stroke = strokes[0];
    return result;
  }

  function resolveSeriesLegendEntries(outer, tables){
    const records = outer.records.filter(record => record.type === 0x8028);
    if(!records.length || records.some(record => record.size !== 144)) return null;
    const data = view(outer.bytes);
    const indices = indexedSeriesRecords(records, data, outer, tables);
    if(!indices) return null;
    const indexByPlotId = new Map(records.map((record, index) => [data.getUint16(record.start, true), indices[index]]));
    const texts = extractTexts(outer).texts;
    const objects = [];
    // A legend graphic (kind 12) owns its text and a 0x002F reference to the
    // plotted object. Text IDs are opaque; they need not equal series index + 4.
    const graphics = outer.records.filter(record => record.type === 0x8020
      && record.size === 30 && data.getUint16(record.start, true) === 12);
    for(const graphic of graphics){
      const children = childrenOf(outer, graphic);
      const references = children.filter(record => record.type === 0x002F
        && (record.size === 2 || record.size === 6));
      const textSections = children.filter(record => [0x802B, 0x902B].includes(record.type));
      if(references.length !== 1 || textSections.length !== 1) return null;
      const reference = references[0];
      const plotId = reference.size === 2 ? data.getUint16(reference.start, true)
        : data.getUint16(reference.start, true) === data.getUint16(reference.start + 2, true)
          && data.getUint16(reference.start + 4, true) === 0
          ? data.getUint16(reference.start, true) : null;
      const dataSetIndex = plotId == null ? null : indexByPlotId.get(plotId);
      if(!Number.isInteger(dataSetIndex)) return null;
      const matches = texts.filter(item => item.role === ''
        && outer.nodes.get(item.recordOffset)?.parent?.offset === textSections[0].offset
        && item.ownerDrawingRecordOffset === graphic.offset);
      if(matches.length !== 1) return null;
      objects.push({ dataSetIndex, plotObjectId: String(plotId), label: String(matches[0].value || '').trim(),
        graphic, text: matches[0] });
    }
    return objects;
  }

  // Label identity does not depend on the layout version. Visibility and its
  // writable offsets require the independently verified modern mirror.
  function resolveSeriesLegendVisibilityRecord(outer, graphic, text, data){
    const layoutMirrors = childrenOf(outer, graphic).filter(record => record.type === 0x00DB && record.size >= 38);
    if(layoutMirrors.length !== 1) return null;
    const flagsOffset = graphic.start + 28;
    const mirrorOffset = layoutMirrors[0].start + 36;
    const flags = data.getUint16(flagsOffset, true);
    const mirrorFlags = data.getUint16(mirrorOffset, true);
    if(flags !== mirrorFlags || !text.visibilityOffsets
      || text.visibilityOffsets[0] !== flagsOffset
      || text.visibilityOffsets[1] !== mirrorOffset
      || text.visible !== ((flags & 0x0200) === 0)) return null;
    return { flagsOffset, mirrorOffset, flags, visible: text.visible };
  }

  function extractSeriesLegendObjects(outer, tables = tableDirectory(outer)){
    const entries = resolveSeriesLegendEntries(outer, tables);
    if(!entries) return null;
    const data = view(outer.bytes);
    const objects = [];
    for(const { graphic, text, ...identity } of entries){
      const visibility = resolveSeriesLegendVisibilityRecord(outer,graphic,text,data);
      if(!visibility) return null;
      objects.push({ ...identity, recordOffset: graphic.offset, ...visibility });
    }
    return objects;
  }

  // A single ordinary legend translates its existing native entries as a
  // group. Resolve entries through their plot references, not drawing order
  // alone; use the same cross-referenced frame as the importer.
  function locateDrawingCoordinates(object, records){
    if (!object?.geometry) return null;
    const parent = records.get(object.recordOffset), child = records.get(object.child.recordOffset);
    if (parent?.size !== 30 || ![210,286].includes(child?.size)) return null;
    return object.geometry.rectTuple.flat().map((value,index) => ({
      axis: index % 2, edge: index % 4 < 2 ? 'start' : 'end', value,
      fields: [nativeScalarField(parent, 2 + index * 2, 'int16'),
        nativeScalarField(child, 162 + index * 4, 'int32')]
    }));
  }

  function locateCartesianFrameResize(outer){
    const tree = extractGraphObjectTree(outer);
    const geometry = extractAxisGeometry(outer);
    const frame = extractGraphFrameGeometry(tree, geometry);
    const frames = tree.objects.filter(object => object.kindCode === 10);
    if (!frame || frames.length !== 1) return null;
    const records = new Map(outer.records.map(record => [record.offset, record]));
    const coordinates = locateDrawingCoordinates(frames[0], records);
    return coordinates ? {
      coordinates,
      units: [geometry.x.storedUnits, geometry.y.storedUnits],
      rectTuple: frames[0].geometry.rectTuple,
      plot: frame.plot
    } : null;
  }

  // A native scale bar is an axis-owned interval, not a free line. Its
  // displacement is authoritative; endpoint rectangles are drawing caches.
  function locateCartesianScaleBarPlacement(outer, tree){
    const presentation = extractCartesianAxisPresentation(outer);
    if(presentation?.axisVisibility !== 'neither' || !presentation.scaleBars?.enabled
      || presentation.scaleBars.axes || !extractCalibratedXYTickPaintProfile(outer)) return null;
    const frame = locateCartesianFrameResize(outer);
    if(!frame) return null;
    const objects = extractGraphObjectTree(outer).objects;
    const records = new Map(outer.records.map(record => [record.offset, record]));
    const collections = graphChildren(outer).filter(record => record.type === 0x8018 && record.size === 12);
    const headers = graphChildren(outer).filter(record => record.type === 0x13 && record.size === 48);
    if(collections.length !== 1 || headers.length !== 1) return null;
    const collection = collections[0], header = headers[0], data = view(outer.bytes);
    const drawingRecords = childrenOf(outer,collection).filter(record => record.type === 0x8020);
    const properties = tree instanceof Map ? tree.get('SEDObject_Array') : null;
    if(drawingRecords.length !== objects.length || data.getUint32(collection.start+4,true) !== objects.length
      || !Array.isArray(properties) || properties.length !== objects.length
      || objects.some((object,index) => drawingRecords[index].offset !== object.recordOffset
        || !(properties[index] instanceof Map)
        || (properties[index].get('XYPlot_Map') instanceof Map) !== (object.kindCode === 9))) return null;
    const origin = [frame.rectTuple[2][0],frame.rectTuple[2][1]+frame.units[1]];
    const base = [frame.rectTuple[0][0]-300,frame.rectTuple[0][3]+300];
    const spines = objects.filter(object => object.kindCode === 8);
    const explicit = objects.filter(object => object.kindCode === 3);
    if(spines.length !== 2 || ![0,2].includes(explicit.length)
      || spines.some(object => !object.geometry || object.flags !== (explicit.length ? 0x0830 : 0x30))) return null;
    const spineStrokes=spines.map(object=>childrenOf(outer,records.get(object.recordOffset))
      .filter(record=>record.type===0x23&&record.size===26));
    if(spineStrokes.some(strokes=>strokes.length!==1)) return null;
    const strokeProfile=spineStrokes.map(([record])=>outer.bytes.subarray(record.start,record.start+record.size));
    if(strokeProfile[0][12]!==0 || !strokeProfile[0].every((value,i)=>value===strokeProfile[1][i])
      || [4,5,6].some(i=>strokeProfile[0][i]!==0)) return null;
    const bars = {}, manualBars = {}, owners = {};
    const projectAnchor = anchor => ({xPx:Number(((anchor[0]-origin[0])*0.16).toFixed(8)),
      yPx:Number(((anchor[1]-origin[1])*0.16).toFixed(8))});
    for(const axis of ['x','y']){
      const index = axis === 'x' ? 0 : 1;
      const object = explicit.find(item => (item.flags & 0x3000) === (index ? 0x2000 : 0x1000));
      let anchor = base;
      if(explicit.length){
        if(!object?.geometry || object.profile !== 'expanded-210' || (object.flags & ~0x3005)
          || object.embeddedPlots.length || object.nativeReferences.length) return null;
        const parent = records.get(object.recordOffset), layout = records.get(object.child.recordOffset);
        const children = childrenOf(outer,parent);
        const schema = [[0x84,2],[0xDB,210],[0x23,26],[0x80D8,32],[0x40D8,0],[0x78,24],[0xA9,44]];
        if(children.length !== schema.length || children.some((record,i)=>record.type!==schema[i][0] || record.size!==schema[i][1])) return null;
        const shape = children.filter(record => record.type === 0x80D8 && record.size === 32);
        const stroke = children.filter(record => record.type === 0x23 && record.size === 26);
        const propertyRow = properties[objects.indexOf(object)];
        const rgba = ['PCFF_BorderStyle::bordercolor','PCFF_FillStyle::fillcolor',
          'PCFF_FillStyle::patterncolor','PCFF_FillStyle::symbolcolor','PCFF_LineStyle::linecolor'];
        // The independently authored profiles have opaque black stroke/fill
        // and a role-specific pattern leaf. Do not assign arbitrary property
        // rows by count alone or claim other paint profiles are understood.
        if(stroke.length !== 1 || propertyRow.size !== rgba.length
          || rgba.some(key => {
            const leaf = propertyRow.get(key);
            const channel = !index && key === rgba[2] ? 255 : 0;
            return leaf?.type !== 1 || leaf.bytes?.length !== 4
              || !leaf.bytes.every((value,i) => value === (i === 3 ? 255 : channel));
          }) || !strokeProfile[index].every((value,i)=>outer.bytes[stroke[0].start+i]===(i===12?3:value))) return null;
        if(shape.length !== 1 || data.getUint32(layout.start,true) !== 11
          || data.getUint32(layout.start+4,true) !== index
          || data.getUint32(shape[0].start,true) !== 2 || data.getUint32(shape[0].start+4,true) !== index
          || data.getUint32(shape[0].start+24,true) !== 2) return null;
        const vertices = childrenOf(outer,shape[0]);
        const rect = object.rectTuple[2];
        if(vertices.length !== 2 || object.rectTuple[1].some((value,i)=>value!==rect[i])
          || object.rectTuple[0].some((value,i)=>value!==rect[i]+(i<2?-72:72))
          || (index ? rect[0]!==rect[2] || rect[1]>=rect[3] : rect[1]!==rect[3] || rect[0]>=rect[2])
          || vertices.some((record,i)=>record.type!==0xD9 || record.size!==20 || data.getUint32(record.start,true)!==2
            || data.getInt32(record.start+4,true)!==rect[i*2]
            || data.getInt32(record.start+8,true)!==rect[i*2+1]
            || data.getUint32(record.start+16,true)!==0x400+i)) return null;
        const orientation = data.getUint16(parent.start+26,true);
        const offsets = [40,48,56,64,104,112,120,128];
        const delta = [data.getInt32(layout.start+40,true),data.getInt32(layout.start+44,true)];
        if(orientation!==index*2 || offsets.some(offset=>delta.some((value,i)=>data.getInt32(layout.start+offset+i*4,true)!==value))) return null;
        anchor = [rect[0],rect[index ? 3 : 1]];
        if(anchor.some((value,i)=>value!==base[i]+delta[i])) return null;
        const corners = Array.from({length:8},(_,i)=>data.getInt32(layout.start+72+i*4,true));
        const manual = corners.some(Boolean);
        if(manual){
          // Manual corners can retain the previous interval extent. Validate
          // their orientation, topology and anchored endpoint, not the length
          // of the current rendered (or cached) vertex rectangle.
          const [x0,y0,x1,y1,x2,y2,x3,y3] = corners;
          if(index ? x0!==anchor[0] || x1!==x0 || x2!==x0 || x3!==x0
            || y0!==y1 || y2!==y3 || y2!==anchor[1] || y0>=y2
            : x0!==anchor[0] || x3!==x0 || x1!==x2 || x1<=x0
              || y0!==anchor[1] || y1!==y0 || y2!==y0 || y3!==y0) return null;
          manualBars[axis] = {anchor:projectAnchor(anchor)};
        }else if(delta.some(Boolean)) return null;
        const strokeValue = readAxisStrokeRecord(outer,stroke[0]);
        if(!strokeValue || strokeValue.legacy) return null;
        owners[axis] = {object,parent,layout,vertices,stroke:stroke[0],
          strokeLocation:axisStrokeLocation(strokeValue,stroke[0].offset),orientation,delta,corners,offsets,anchor,manual};
      }
      bars[axis] = {anchor:projectAnchor(anchor)};
    }
    const close = graphChildren(outer).find(record => record.type === 0x4018 && record.offset > collection.offset);
    if(!close || close.size !== 0) return null;
    return {bars,manualBars,automaticPosition:projectAnchor(base),owners,collection,close,header,spines,frame,base,origin,properties,records};
  }

  // Grouped Heatmaps use square cells inside a fixed longest-axis extent.
  // Verify every authoritative dimension and its geometry mirrors before
  // allowing a condition-count transaction. Drawing rectangles retain their
  // original insets (including the legitimate cached frame overhang).
  function locateGroupedHeatmapShape(outer){
    const reduction = extractGraphFamilyEvidence(outer)?.evidence?.heatmapReduction;
    const frame = locateCartesianFrameResize(outer);
    const axes = locateAxisNumericFields(outer);
    if (!reduction || !frame || !axes || reduction.rows < 2 || reduction.columns < 2) return null;
    const {rows, columns} = reduction;
    const owners = graphChildren(outer).filter(record => record.type === 0x80f4 && record.size === 200);
    const headers = graphChildren(outer).filter(record => record.type === 0x13 && record.size === 48);
    const summaries = outer.records.filter(record => record.type === 0x17 && record.size === 60);
    const colorBars = outer.records.filter(record => record.type === 0xf8 && record.size === 116);
    if (owners.length !== 1 || headers.length !== 1 || summaries.length !== 3 || colorBars.length !== 1) return null;
    const owner = owners[0], header = headers[0];
    const size = frame.units[0] / columns;
    const extent = Math.max(...frame.units);
    const scalar = (record, offset, type) => nativeScalarField(record, offset, type);
    const cellFields = [scalar(owner,88,'uint32'), scalar(owner,92,'uint32'),
      scalar(owner,184,'float64'), scalar(owner,192,'float64')];
    const lengthFields = ['x','y','secondaryY'].map((axis,i) => [axes[axis].geometry,
      scalar(summaries[i],42,'uint16')]);
    lengthFields[1].push(scalar(colorBars[0],96,'uint32'));
    const ends = [scalar(header,4,'int16'), scalar(header,6,'int16')];
    const origin = frame.rectTuple[2].slice(0,2);
    const read = field => readNativeScalar(outer.bytes,field);
    if (!Number.isSafeInteger(size) || size <= 0 || frame.units[1] !== rows * size
      || cellFields.some(field => read(field) !== size)
      || lengthFields.some((fields,i) => fields.some(field => read(field) !== frame.units[Math.min(i,1)]))
      || origin.some((value,i) => read(scalar(header,i*2,'int16')) !== value
        || read(ends[i]) !== value + frame.units[i])
      || read(axes.y.range.max) !== rows
      || read({offset:axes.y.range.max.mirrorOffset,type:'float64'}) !== rows) return null;
    return {rows,columns,extent,extentPt:extent*72/GRAPHICS_UNITS_PER_INCH,size,frame,cellFields,lengthFields,ends,origin,
      rowCountField:scalar(owner,68,'uint32'), rowRangeField:axes.y.range.max};
  }

  // In the connected XY legend profile the mirrored rectangles are a
  // drawing cache, not the position command. Prism UI drag clears the
  // automatic placement bit, records the displacement twice and stores the
  // four corners of the manually positioned inner rectangle. Resolve these
  // fields through the same drawing object, never through an absolute offset.
  function locateConnectedLegendTranslation(outer, object, records){
    const parent=records.get(object.recordOffset),child=records.get(object.child.recordOffset);
    if(parent?.size!==30||child?.size!==210||object.flags!==0x0420) return null;
    const flags=childrenOf(outer,parent).filter(r=>r.type===0x84&&r.size===2);
    if(flags.length!==1) return null;
    const data=view(outer.bytes),mode=data.getUint16(flags[0].start,true);
    if(![0,0x2000].includes(mode)||data.getUint16(child.start+38,true)!==mode) return null;
    const offsets=[40,48,56,64,104,112,120,128];
    const translation=[data.getInt32(child.start+40,true),data.getInt32(child.start+44,true)];
    if(offsets.some(offset=>translation.some((value,axis)=>data.getInt32(child.start+offset+axis*4,true)!==value))) return null;
    const [left,top,right,bottom]=object.geometry.rectTuple[1];
    const corners=[left,top,right,top,right,bottom,left,bottom];
    if(mode===0x2000&&translation.some(Boolean)) return null;
    if(corners.some((value,index)=>data.getInt32(child.start+72+index*4,true)!==(mode===0x2000?0:value))) return null;
    return {mode,translation,modeFields:[nativeScalarField(flags[0],0,'uint16'),nativeScalarField(child,38,'uint16')],
      displacementFields:offsets.flatMap(offset=>[0,1].map(axis=>({axis,field:nativeScalarField(child,offset+axis*4,'int32')}))),
      cornerFields:corners.map((value,index)=>({axis:index%2,value,field:nativeScalarField(child,72+index*4,'int32')}))};
  }

  function locateLegendPlacement(outer){
    const tree = extractGraphObjectTree(outer);
    const frameGeometry = extractGraphFrameGeometry(tree, extractAxisGeometry(outer));
    const entries = extractSeriesLegendObjects(outer);
    if (!frameGeometry?.legend || !entries?.length || entries.some(entry => !entry.visible)
      || new Set(entries.map(entry => entry.plotObjectId)).size !== entries.length) return null;
    const frames = tree.objects.filter(object => object.kindCode === 10 && object.geometry);
    const legends = tree.objects.filter(object => object.kindCode === 12);
    if (frames.length !== 1 || legends.length !== entries.length) return null;
    const plot = frames[0].geometry.rectTuple[2];
    const records = new Map(outer.records.map(record => [record.offset, record]));
    const targets = legends.map(object => {
      if (!entries.some(entry => entry.recordOffset === object.recordOffset)) return null;
      return locateDrawingCoordinates(object, records);
    });
    if (targets.some(target => !target)) return null;
    const calibrated = extractCalibratedXYLegendGeometry(outer,extractCalibratedXYMarkerProfile(outer),tree,entries);
    const translations=calibrated?.sampleOrigin?legends.map(object=>locateConnectedLegendTranslation(outer,object,records)):null;
    const manualTranslation=translations?.every(item=>item&&item.mode===translations[0]?.mode
      &&item.translation.every((value,axis)=>value===translations[0].translation[axis]))?translations:null;
    const first = calibrated?.sampleOrigin || legends[0].geometry.rectTuple[0];
    const unit = CSS_PIXELS_PER_INCH / GRAPHICS_UNITS_PER_INCH;
    const toPixels = value => Number((value * unit).toFixed(4));
    return {
      fields: targets.flat(), unit,
      ...(calibrated?.sampleOrigin?{manualTranslation}:{}),
      origin: [first[0] - plot[0], first[1] - plot[1]],
      value: {
        offsetX: toPixels(first[0] - plot[0]), offsetY: toPixels(first[1] - plot[1]),
        plotWidth: frameGeometry.plot.width, plotHeight: frameGeometry.plot.height,
        ...(calibrated?.sampleOrigin ? {anchor:'sample-start'} : {})
      }
    };
  }

  // The calibrated connected XY sample references have contiguous inner
  // legend-row rectangles. Their physical center pitch, not the gap around
  // the largest marker, agrees with the independently rendered PDF samples.
  function extractCalibratedXYLegendGeometry(outer, profile, tree, entries){
    if(profile?.component!=='line' || profile.series.length<2 || entries?.length!==profile.series.length) return null;
    const ordered=entries.slice().sort((a,b)=>a.dataSetIndex-b.dataSetIndex);
    if(!ordered.every((entry,index)=>entry.visible && entry.dataSetIndex===index
      && profile.series.some(series=>series.dataSetIndex===index && String(series.plotObjectId)===entry.plotObjectId))) return null;
    const objects=tree.objects.filter(object=>object.kindCode===12);
    if(objects.length!==ordered.length) return null;
    const records=new Map(outer.records.map(record=>[record.offset,record]));
    const rows=ordered.map(entry=>objects.find(object=>object.recordOffset===entry.recordOffset));
    if(rows.some(row=>!locateDrawingCoordinates(row,records))) return null;
    const rects=rows.map(row=>row.geometry.rectTuple[1]);
    const [left,top,,bottom]=rects[0];
    const pitch=bottom-top;
    if(!(pitch>0) || rects.some((rect,index)=>rect[0]!==left || rect[1]!==top+index*pitch || rect[3]!==top+(index+1)*pitch)) return null;
    // The independently rendered connected Line profiles place the sample
    // 200 drawing units before the text rectangle (128 sample + 72 gap).
    // The row center is the sample's vertical reference, not its outer box.
    const textRects=rows.map(row=>row.geometry.rectTuple[2]);
    const textLeft=textRects[0]?.[0];
    const rowPitchPx=pitch * CSS_PIXELS_PER_INCH / GRAPHICS_UNITS_PER_INCH;
    if(!Number.isFinite(textLeft)||textRects.some((rect,index)=>!rect || rect[0]!==textLeft
      || rect[1]<rects[index][1] || rect[3]>rects[index][3] || rect[2]<=rect[0])
      || textLeft-left!==248) return {rowPitchPx};
    return {rowPitchPx,
      sampleOrigin:[textLeft-200,(top+bottom)/2]};
  }

  function seriesLegendLabelIntent(outer, {graphic,text}){
    // Explicit editing retains the custom bit even for source-equal text.
    // The independently mirrored visibility bit does not own label provenance.
    const visibility = resolveSeriesLegendVisibilityRecord(outer,graphic,text,view(outer.bytes));
    const witnessedProfile = visibility && (visibility.flags & ~0x0200) === 0x0420
      && [0,0x8000,0x8400].includes(text.objectFlags);
    return witnessedProfile ? (text.objectFlags === 0x8400 ? 'custom' : 'source') : undefined;
  }

  function locateSeriesLegendTextLayout(outer, target, labelIntent){
    const entries = resolveSeriesLegendEntries(outer,tableDirectory(outer));
    const matches = entries?.filter(item => item.dataSetIndex === target.dataSetIndex
      && item.plotObjectId === String(target.plotObjectId));
    if (matches?.length !== 1) return null;
    const entry = matches[0];
    if (!['source','custom'].includes(labelIntent)
      || seriesLegendLabelIntent(outer,entry) !== labelIntent) return null;
    const objects = extractSeriesLegendObjects(outer);
    if (!objects?.some(item => item.plotObjectId === entry.plotObjectId && item.visible)) return null;
    const layout = locateTextLayout(outer,entry.text);
    return layout ? {...layout,text:entry.text,customFlags:layout.flags} : null;
  }

  function locateSourceLegendTextLayout(outer, target){
    return locateSeriesLegendTextLayout(outer,target,'source');
  }

  function extractSeriesLegendLabels(outer, _texts, tables = tableDirectory(outer)){
    const objects = resolveSeriesLegendEntries(outer, tables);
    if(!objects) return [];
    const labelsByIndex = new Map();
    for(const item of objects){
      if(!item.label) continue;
      const labels = labelsByIndex.get(item.dataSetIndex) || [];
      const labelIntent = seriesLegendLabelIntent(outer,item);
      labels.push({ label:item.label, plotObjectId:item.plotObjectId,
        ...(labelIntent ? {labelIntent} : {}) });
      labelsByIndex.set(item.dataSetIndex, labels);
    }
    return Array.from(labelsByIndex, ([dataSetIndex, labels]) => ({ dataSetIndex, labels }))
      .filter(item => item.labels.length === 1)
      .map(item => ({ dataSetIndex: item.dataSetIndex, ...item.labels[0] }))
      .sort((left, right) => left.dataSetIndex - right.dataSetIndex);
  }

  function extractSeriesLegendVisibility(outer, tables = tableDirectory(outer)){
    const objects = extractSeriesLegendObjects(outer, tables);
    if(!objects) return null;
    if(!objects.length) return false;
    const values = new Set(objects.map(item => item.visible));
    return values.size === 1 ? objects[0].visible : null;
  }

  function extractSeriesGraphLegendControlCandidate(outer, graphFamilyEvidence){
    if(graphFamilyEvidence?.family !== 'series' || graphFamilyEvidence?.confidence !== 'compositional'){
      return null;
    }
    const headers = graphChildren(outer).filter(record => record.type === 0x13);
    if(!headers.length) return null;
    if(headers.length !== 1 || headers[0].size !== 48) return { status: 'unresolved', reason: 'header-shape' };
    const header = headers[0];
    const flags = view(outer.bytes).getUint16(header.start + 26, true);
    // Keep the candidate separate from item visibility. Only a higher-level
    // native graph plan with a verified analysis family may interpret it.
    return { status: 'candidate', recordOffset: header.offset, flags };
  }

  // SG03: record-anchored evidence for fields ALREADY decoded above. This is
  // not another semantic decoder or a write map. Every offset is bounded by a
  // parser-verified record, and no native byte buffer escapes this module.
  function extractFieldOrigins(outer, decoded, tables){
    const data = view(outer.bytes);
    const width = { u8: 1, u16: 2, u32: 4, f32: 4, f64: 8 };
    const locate = (record, displacement, encoding) => {
      const length = width[encoding];
      if(!record || !length || !Number.isInteger(displacement) || displacement < 0
        || displacement + length > record.size) return null;
      const position = record.start + displacement;
      const value = encoding === 'u8' ? data.getUint8(position)
        : encoding === 'u16' ? data.getUint16(position, true)
        : encoding === 'u32' ? data.getUint32(position, true)
        : encoding === 'f32' ? data.getFloat32(position, true)
        : data.getFloat64(position, true);
      return Number.isFinite(value) ? {
        recordType: '0x' + record.type.toString(16).padStart(4, '0'),
        recordOffset: record.offset, recordSize: record.size,
        payloadOffset: position, byteWidth: length,
        encoding: encoding + '-le', observedValue: value
      } : null;
    };
    const axes = {};
    const segments = axisSegmentsByRole(outer);
    const tickSettings = locateAxisThicknessModeRecords(outer) || [];
    const summaries = outer.records.filter(record => record.type === 0x0017 && record.size === 60);
    const scales = outer.records.filter(record => record.type === 0x00A5);
    const names = ['x', 'primaryY', 'secondaryY'];
    if(segments && summaries.length === 3){
      for(let index = 0; index < 3; index += 1){
        const name = names[index];
        const segment = segments.get(index * 3);
        const summary = summaries[index];
        if(!segment) continue;
        const values = decoded.axisRanges?.[name];
        const discontinuity=decoded.axisDiscontinuities?.[name];
        const style = decoded.axisTextStyles?.[name === 'primaryY' ? 'y' : name];
        const tickSetting = tickSettings.find(item => item.axisIndex === index * 3);
        const scale = decoded.axisScales?.[name];
        const numberFormat = decoded.axisNumberFormats?.[name];
        const scaleRecord = scales.length === 3 ? scales[index] : null;
        const activeRangeSettings = scaleRecord?.size === 68 && segment.size === 134 ? scaleRecord : null;
        const range = values ? {
          mode: { primary: locate(activeRangeSettings || summary, activeRangeSettings ? 4 : 40, 'u16'),
            ...(activeRangeSettings ? { legacyMirror: locate(summary, 40, 'u16') } : {}) },
          min: { primary: locate(segment, 2, 'f64'), mirror: locate(summary, 16, 'f64') },
          max: { primary: locate(discontinuity?segments.get(index*3+1):segment, 10, 'f64'), mirror: locate(summary, 24, 'f64') },
          majorTickInterval: { primary: locate(segment, 54, 'f64') },
          tickStart: { primary: locate(segment, 62, 'f64') }
        } : null;
        const scaleSources = scale && scaleRecord?.size === 68 ? {
          code: { primary: locate(scaleRecord, 64, 'u16'), mirror: locate(scaleRecord, 66, 'u16') }
        } : null;
        axes[name] = {
          range, scale: scaleSources,
          majorTickSpacing: decoded.axisSemantics?.[name]?.majorTickSpacing
            ? { mode: { primary: locate(activeRangeSettings, 6, 'u16') } } : null,
          geometry: decoded.axisGeometry?.[name === 'primaryY' ? 'y' : name]?.storedUnits != null
            ? { storedUnits: { primary: discontinuity?locate(summary,42,'u16'):locate(segment,30,'u16') } } : null,
          numberFormat: numberFormat && [122, 134].includes(segment.size)
            ? { code: { primary: locate(segment, 84, 'u16') } } : null,
          tickTypography: segment.size >= 46
            ? { fontId: { primary: locate(segment, 34, 'u32') },
              ...(style && tickSetting ? { fontSizePt: { primary: locate(tickSetting.fontSizePtRecord, 33, 'f32') },
                fontSizeMirrorPt: { primary: locate(segment, 38, 'u32') },
                bold: { primary: locate(segment, 42, 'u16') },
                italic: { primary: locate(segment, 42, 'u16') } } : {}) } : null
        };
      }
    }
    // Plot style records are resolved by the existing seriesRecords source
    // association. Raw RGBA/Zval colors deliberately have NO claimed origin:
    // the active color may come from the compressed property tree instead.
    const series = [];
    const entries = seriesRecords(outer, tables);
    if(entries && Array.isArray(decoded.seriesStyles)){
      for(const entry of entries){
        if(entry.dataSetIndex === null || !entry.style || !entry.schema) continue;
        series.push({ dataSetIndex: entry.dataSetIndex, plotObjectId: entry.plotObjectId,
          symbolSize: { primary: locate(entry.style, 81, 'u8') },
          shapeCode: { primary: locate(entry.style, 34, 'u8'),
            mirror: locate(entry.style, 109, 'u8') } });
      }
    }
    const frameGrid = { showFrame: null, gridAxes: {} };
    if(typeof decoded.axisFrameGrid?.showFrame === 'boolean'){
      const records = outer.records.filter(record => record.type === 0x00A3 && record.size === 10);
      if(records.length === 1) frameGrid.showFrame = {
        primary: locate(records[0], 8, 'u16') };
    }
    if(decoded.axisFrameGrid?.gridAxes){
      const records = outer.records.filter(record => record.type === 0x00A4
        && [24, 28].includes(record.size));
      const byCode = new Map();
      for(const record of records){
        const code = data.getUint16(record.start + 4, true);
        if(![8, 9].includes(code) || byCode.has(code)){
          byCode.clear();
          break;
        }
        byCode.set(code, record);
      }
      if(records.length === 2 && byCode.size === 2){
        for(const [axis, code] of [['x', 8], ['y', 9]]){
          frameGrid.gridAxes[axis] = { primary: locate(byCode.get(code), 18, 'u16') };
        }
      }
    }
    return { axes, seriesStyles: series, frameGrid };
  }

  // The generic origin flag is not authoritative for this segmented
  // profile. Require the exact cached plot and all three rendered spines
  // to agree with the independently decoded segment lengths and gap.
  function resolveSegmentedLowerOrigins(tree,discontinuities,geometry){
    const x=discontinuities?.x;
    if(x?.segments?.length!==2||discontinuities.primaryY) return false;
    const rects=kind=>tree.objects.filter(object=>object.kindCode===kind
      &&object.geometry?.unit==='unknown-native-integers').map(object=>object.geometry.rectTuple?.[2]);
    const frames=rects(10),spines=rects(8);
    if(frames.length!==1||spines.length!==3
      ||[...frames,...spines].some(rect=>rect?.length!==4||!rect.every(Number.isFinite))) return false;
    const [left,top,right,bottom]=frames[0];
    const yLength=geometry?.y?.storedUnits;
    const [first,second]=x.segments;
    const firstEnd=left+first.lengthWeight;
    const secondStart=right-second.lengthWeight;
    const y=top+yLength;
    if(right-left!==x.storedUnits||!Number.isFinite(yLength)||yLength<=0
      ||Math.abs(bottom-y)>12||Math.abs(secondStart-firstEnd-first.gapAfterPx*GRAPHICS_UNITS_PER_INCH/CSS_PIXELS_PER_INCH)>1e-8) return false;
    // The thin rectangles include the stroke width on their bottom/right
    // side. The start and end along each spine are exact native units.
    const horizontal=(a,b)=>spines.some(([l,t,r,d])=>l===a&&r===b&&t===y&&d>=t&&d-t<=12);
    const vertical=spines.some(([l,t,r,d])=>l===left&&t===top&&d===y&&r>=l&&r-l<=12);
    return horizontal(left,firstEnd)&&horizontal(secondStart,right)&&vertical;
  }

  function extractAxisOrigins(outer,placementOnly){
    const settings = outer.records.filter(record => record.type === 0x00A5);
    if(settings.length !== 3 || settings.some(record => record.size !== 68)) return null;
    const segments = axisSegmentsByRole(outer);
    if(!segments || [0, 3, 6].some(index => segments.get(index)?.size !== 134)) return null;
    const data = view(outer.bytes);
    // This is the intercept on each coordinate dimension: Y controls the
    // horizontal axis, X the vertical axis. Keep dynamic minimum semantics.
    const origins=Object.fromEntries(['x', 'primaryY', 'secondaryY'].map((axis, index) => [axis,
      (data.getUint16(settings[index].start + 4, true) & 0x10) ? 'minimum' : 'zero']));
    if(placementOnly){
      origins.x='minimum';
      origins.primaryY='minimum';
    }
    return origins;
  }

  function extractObservationPresentation(outer, tables = tableDirectory(outer)){
    const plots = seriesRecords(outer, tables) || [];
    const known = new Set(plots.filter(plot => Number.isInteger(plot.dataSetIndex)).map(plot => plot.plotObjectId));
    const labelDefaults = new Map(plots.map(plot => [plot.plotObjectId,
      (outer.bytes[plot.plot.start + 113] & 0x80) !== 0]));
    const labelOverrides = new Map();
    const data = view(outer.bytes);
    const observations = new Map();
    const rowFor = (plotObjectId, sourceRow) => {
      if(!observations.has(plotObjectId)) observations.set(plotObjectId, new Map());
      const rows = observations.get(plotObjectId);
      if(!rows.has(sourceRow)) rows.set(sourceRow, { sourceRowId: sourceRow + 1 });
      return rows.get(sourceRow);
    };
    const geometry = extractAxisGeometry(outer);
    const width = geometry?.x?.storedUnits;
    const height = geometry?.y?.storedUnits;
    // Point overrides may follow the cached label list in the file. Resolve
    // activation first; cached text rectangles never imply visible labels.
    const presentationRecords = outer.records.filter(record => record.type === 0x00AE)
      .concat(outer.records.filter(record => record.type === 0x009D));
    for(const record of presentationRecords){
      if(record.type === 0x00AE && record.size >= 12){
        const plotId = data.getUint32(record.start, true);
        const count = data.getUint32(record.start + 4, true);
        const stride = data.getUint32(record.start + 8, true);
        if(!known.has(plotId)) continue;
        if(stride !== 249 || record.size !== 12 + count * stride){
          labelOverrides.set(plotId, null);
          continue;
        }
        const visibility = new Map();
        for(let index = 0; index < count; index++){
          const start = record.start + 12 + index * stride;
          visibility.set(data.getUint32(start + 8, true), (outer.bytes[start + 35] & 0x80) !== 0);
          const rgba = Array.from(outer.bytes.subarray(start + 165, start + 169));
          // Zero alpha is the inherited-style sentinel in this row profile.
          // The RGBA channel is authoritative over the legacy COLORREF mirror.
          if(rgba[3] !== 0) rowFor(plotId, data.getUint32(start + 8, true)).markerRGBA = rgba;
        }
        labelOverrides.set(plotId, visibility);
      }
      if(record.type === 0x009D && record.size >= 56){
        const plotId = data.getUint32(record.start + 8, true);
        const count = data.getUint32(record.start + 16, true);
        if(!known.has(plotId) || record.size !== 56 + count * 32) continue;
        const fontRecord = outer.records.find(item => item.type === 0x209D && item.size === 12
          && data.getUint32(item.start + 8, true) === plotId);
        const fontSizePt = data.getUint32(record.start + 40, true);
        const fontAgrees = fontRecord && data.getFloat32(fontRecord.start + 4, true) === fontSizePt
          && fontSizePt > 0 && fontSizePt <= 512;
        for(let index = 0; index < count; index++){
          const start = record.start + 56 + index * 32;
          const overrides = labelOverrides.get(plotId);
          const visible = labelDefaults.get(plotId) === true && overrides !== null
            && (overrides?.get(index) ?? true);
          const label = { visible, textSource: 'row-title', sourceRowCount: count };
          if(fontAgrees) label.fontSizePt = fontSizePt;
          if(width > 0 && height > 0){
            label.relX = data.getInt32(start + 4, true) / width;
            label.relY = 1 - (data.getInt32(start + 8, true) + data.getInt32(start + 16, true)) / (2 * height);
          }
          // Entries follow source rows. +20 is a label-object sequence, not
          // a source row reference (native mutation leaves the row unchanged).
          rowFor(plotId, index).label = label;
        }
      }
    }
    return [...observations].map(([plotObjectId, rows]) => ({ plotObjectId, observations: [...rows.values()] }));
  }

  async function inspectGraph(outer, inflate, tables = [], fonts = null){
    if(!tables.length){ tables = tableDirectory(outer); }
    const titles = extractTexts(outer);
    const fontDirectory = Array.isArray(fonts) ? fonts : templateFontDirectory(outer);
    const resolvedTextFonts = resolveTextFontReferences(titles.texts, fontDirectory);
    const resolvedTextByObject = new Map(resolvedTextFonts.map(item => [item.objectId, item]));
    const fontDirectorySource = Array.isArray(fonts) ? 'document-font-table' : 'template-font-directory';
    const attachResolvedRuns = item => {
      const resolvedRuns = (resolvedTextByObject.get(item.objectId)?.runs || []).map(run => ({
        ...run, fontDirectorySource
      }));
      return { ...item, fontDirectorySource, resolvedRuns, ...projectSymbolText(item.value, resolvedRuns, item) };
    };
    const legendPlotsByText = new Map((resolveSeriesLegendEntries(outer, tables) || [])
      .map(entry => [entry.text.recordOffset, entry.plotObjectId]));
    titles.texts = titles.texts.map(item => ({
      ...attachResolvedRuns(item),
      ...(legendPlotsByText.has(item.recordOffset)
        ? { legendPlotObjectId: legendPlotsByText.get(item.recordOffset) } : {})
    }));
    titles.titleTextObjects = titles.titleTextObjects.map(attachResolvedRuns);
    const displayLabels = { ...titles.labels };
    for(const role of Object.keys(displayLabels)){
      const matches = titles.texts.filter(item => item.role === role);
      if(matches.length === 1) displayLabels[role] = matches[0].displayValue;
    }
    const axes = extractAxes(outer);
    const axisRanges = extractAxisRanges(outer);
    const axisMinorTicks = extractAxisMinorTicks(outer);
    const axisDiscontinuities = extractAxisDiscontinuities(outer);
    extractDiscontinuousAxisMarks(outer,axisDiscontinuities,titles.texts);
    const axisGeometry = extractAxisGeometry(outer);
    const axisScales = extractAxisScales(outer);
    const axisSemantics = extractAxisSemantics(outer);
    const axisNumberFormats = extractAxisNumberFormats(outer);
    const sourceReferences = graphSourceReferences(outer);
    const graphObjectTree = extractGraphObjectTree(outer);
    const comparisonTable = extractComparisonTable(outer);
    const axisOriginPlacementOnly=resolveSegmentedLowerOrigins(graphObjectTree,axisDiscontinuities,axisGeometry);
    const graphFamilyEvidence = extractGraphFamilyEvidence(outer);
    const seriesGraphLegendControlCandidate = extractSeriesGraphLegendControlCandidate(outer, graphFamilyEvidence);
    const bodyEvidence = seriesBodyEvidence(outer);
    const pieDisplayFlags = extractPieDisplayFlags(outer);
    const columnPresentation = extractColumnGraphPresentation(outer);
    const distribution = distributionPresentation(outer, tables, columnPresentation);
    const graphSection = outer.records.find(record => record.type === 0x8012 && record.depth === 1);
    const markerProfile = extractCalibratedXYMarkerProfile(outer);
    const legendObjects = extractSeriesLegendObjects(outer, tables);
    const info = {
      sheetName: graphSection ? sectionName(outer, graphSection) : '',
      labels: titles.labels, displayLabels, textObjects: titles.texts,
      titleTextObjects: titles.titleTextObjects,
      graphTitleVisible: pieDisplayFlags?.titleVisible
        ?? titles.texts.find(item => item.role === 'title')?.visible
        ?? null,
      pieDisplayFlags,
      seriesLegendLabels: extractSeriesLegendLabels(outer, titles.texts, tables),
      seriesLegendObjects: legendObjects?.map(({dataSetIndex,plotObjectId,visible})=>({dataSetIndex,plotObjectId,visible})) ?? null,
      legendVisible: extractSeriesLegendVisibility(outer, tables),
      seriesGraphLegendControlCandidate,
      axes, axisRanges, axisMinorTicks, axisDiscontinuities, axisScales, axisSemantics, axisNumberFormats,
      axisOrigins: extractAxisOrigins(outer,axisOriginPlacementOnly),
      axisOriginPlacementOnly,
      observationPresentation: extractObservationPresentation(outer, tables),
      recordCount: outer.records.length,
      graphObjectTree: graphObjectTree.objects,
      graphFenId: graphSection?.size === 2 ? view(outer.bytes).getUint16(graphSection.start,true) : null,
      comparisonTable,
      comparisonPresentation: extractComparisonPresentation(outer, graphObjectTree.objects, comparisonTable),
      graphObjectDiagnostics: graphObjectTree.diagnostics,
      graphFamilyEvidence,
      // Existing 0x009c body-family decoder supplies independent evidence
      // against header-only Column type detection; no second parser is used.
      seriesBodyEvidence: bodyEvidence,
      seriesBodyFamily: bodyEvidence.status === 'verified' ? bodyEvidence.families[0] : '',
      legacyUnclosed8003: outer.legacyUnclosed8003,
      colors: { fontColor: '', axisColor: '' },
      axisGeometry,
      graphFrameGeometry: extractGraphFrameGeometry(graphObjectTree, axisGeometry),
      axisTextStyles: extractAxisTextStyles(outer),
      axisFontReferences: extractAxisFontReferences(outer, fontDirectory).map(item => ({
        ...item, fontDirectorySource
      })),
      axisTickLengths: extractAxisTickLengths(outer),
      calibratedXYTickPaintProfile: extractCalibratedXYTickPaintProfile(outer),
      calibratedXYMarkerProfile: markerProfile,
      calibratedXYLegendGeometry: extractCalibratedXYLegendGeometry(outer,markerProfile,graphObjectTree,legendObjects),
      axisTitlePositions: Object.fromEntries(['xLabel', 'yLabel'].flatMap(role => {
        const located = locateAxisTitleDistance(outer, role, titles.titleTextObjects, graphObjectTree);
        return located ? [[role, located.value]] : [];
      })),
      axisThickness: extractAxisThickness(outer),
      axisFrameGrid: extractAxisFrameGrid(outer),
      cartesianAxisPresentation: extractCartesianAxisPresentation(outer),
      axisStyleOwners: extractAxisStyleOwners(outer),
      seriesStyles: extractSeriesStyles(outer, null, tables),
      seriesPlotModes: extractSeriesPlotModes(outer, tables),
      individuallyDecodedPlotModes: extractSeriesPlotModes(outer, tables, {partial:true}),
      plotOccurrences: extractGraphPlotOccurrences(outer, tables),
      seriesConnections: extractSeriesConnections(outer, tables),
      sourceReferences,
      columnGraphType: columnPresentation?.graphType || '',
      columnGroupLayout: columnPresentation?.groupLayout || null,
      columnFlipAxes: columnPresentation ? columnPresentation.flipAxes : null,
      columnRowsAsGroups: columnPresentation?.rowsAsGroups === true,
      categoricalRowsAsObservations: columnPresentation?.rowsAsObservations === true,
      connectRows: columnPresentation?.connectRows === true,
      columnConnectionGroups: columnPresentation?.connectionGroups || null,
      columnSummaryConnectionStyle: null,
      columnSummaryConnectionEnabled: false,
      nativeGraphPresentation: columnPresentation?.presentation || null,
      partsOfWholeGraphType: extractPartsOfWholeGraphType(outer),
      pieStackWidthFraction: extractPieStackWidthFraction(outer,sourceReferences),
      columnPointMode: extractColumnPointMode(outer, columnPresentation, distribution),
      columnPointModes: distribution.pointModes,
      boxWhiskerRules: distribution.whiskerRules,
      seriesStyleRecordSizes: seriesStyleRecordSizes(outer)
    };
    info.sourceReferences.datasets.forEach(source => {
      const owners = tables.filter(table => table.dataSets.includes(source.id));
      if(owners.length === 1){ source.tableId = owners[0].id; source.tableName = owners[0].name; }
    });
    const sourceCount = new Set(sourceReferences.ids).size;
    const referenceIndices = new Set((seriesRecords(outer, tables) || [])
      .filter(entry => Number.isInteger(entry.dataSetIndex) && entry.dataSetIndex >= sourceCount)
      .map(entry => entry.dataSetIndex));
    info.referenceSeriesIndexes = [...referenceIndices];
    const frame = extractZvalFrame(outer);
    // Absence is valid for old PCFF files. Presence with malformed framing
    // is corruption: accepting titles in that situation would apply partial
    // metadata from a damaged graph.
    if(!frame && outer.records.some(record => record.type === 0x0852)){
      throw new Error('Invalid Prism Zval record');
    }
    let axisProperties = null;
    if(frame && typeof inflate === 'function'){
      const data = await inflate(frame.payload, frame.expanded);
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      if(bytes.length !== frame.expanded){
        throw new Error('Prism property decompressed size differs from its header');
      }
      const tree = parsePropertyTree(bytes);
      axisProperties = tree;
      info.colors = colorsFromTree(tree);
      const placement = locateCartesianScaleBarPlacement(outer,tree);
      if(placement){
        info.cartesianAxisPresentation = {...info.cartesianAxisPresentation, scaleBars:{
          ...info.cartesianAxisPresentation.scaleBars, automaticPosition:placement.automaticPosition,
          ...(Object.keys(placement.manualBars).length ? {bars:placement.manualBars} : {})
        }};
      }
      info.seriesStyles = extractSeriesStyles(outer, tree, tables);
      if(columnPresentation?.summaryConnectionStyle){
        const verified=extractColumnGraphPresentation(outer,tree);
        info.columnSummaryConnectionStyle=verified?.summaryConnectionStyle||null;
        info.columnSummaryConnectionEnabled=verified?.summaryConnectionEnabled===true;
      }
      info.pieSlices = extractPieSlices(tree);
      info.pieBorder = extractPieBorder(outer, tree);
    }
    if(columnPresentation?.summaryConnectionEnabled===true && !info.columnSummaryConnectionStyle){
      info.columnGraphType='';
      info.columnGroupLayout=null;
      info.nativeGraphPresentation=null;
    }
    const identity=locateIdentityReferenceFields(outer,tables);
    info.identityReferencePlotId=identity?.plotObjectId??null;
    info.equationLines=identity?.enabled?[identity.value]:[];
    info.axisFrameGrid = extractAxisFrameGrid(outer, axisProperties);
    info.axisPresentation = extractAxisPresentation(outer, axisProperties);
    info.fieldOrigins = extractFieldOrigins(outer, info, tables);
    info.coverage = {
      titles: info.titleTextObjects.length === 3 ? 'decoded' : 'unresolved',
      axes: info.axisGeometry && info.axisRanges ? 'decoded' : 'partial',
      series: info.seriesStyles ? 'decoded' : 'unsupported',
      richText: info.textObjects.some(item => item.runs.length > 1) ? 'runs-decoded' : 'not-present',
      styleSchema: frame ? 'property-tree' : (info.seriesStyles ? 'record-colors' : 'unsupported'),
      fields: Object.fromEntries(['axisGeometry', 'axisRanges', 'axisScales', 'axisNumberFormats',
        'axisMinorTicks', 'axisDiscontinuities', 'axisTextStyles', 'axisTickLengths', 'axisThickness', 'axisFrameGrid', 'seriesStyles',
        'seriesConnections', 'graphObjectTree', 'graphFrameGeometry', 'axisSemantics', 'graphFamilyEvidence']
        .map(field => [field, info[field] == null ? 'unsupported' : 'decoded']))
    };
    info.coverage.fields.graphTitleVisibility = info.graphTitleVisible == null ? 'unsupported' : 'decoded';
    info.coverage.fields.seriesLegendLabels = info.seriesLegendLabels.length
      ? 'decoded' : (info.seriesStyles?.length ? 'unresolved' : 'not-present');
    const series = info.seriesStyles;
    const expectedSeriesCount = seriesRecords(outer, tables)?.filter(entry => entry.dataSetIndex !== null).length;
    const seriesCoverage = series?.length
      ? (series.length === expectedSeriesCount ? 'decoded' : 'partial') : 'unsupported';
    info.coverage.series = seriesCoverage;
    info.coverage.fields.seriesStyles = seriesCoverage;
    if(series?.length){
      const complete = seriesCoverage === 'decoded';
      info.coverage.fields.markerShapes = complete && series.every(item => item.shape
        || (item.shapeCode === 0 && item.symbolVisible === false)) ? 'decoded' : 'partial';
      info.coverage.fields.markerColors = complete && series.every(item => item.symbolColor) ? 'decoded' : 'partial';
      info.coverage.fields.markerBorders = complete && series.every(item => !item.symbolOutlined
        || (item.symbolBorderColor && item.symbolBorderThickness?.points != null)) ? 'decoded' : 'partial';
      info.coverage.fields.bodyBorders = complete && series.every(item => item.borderColor && item.borderThickness?.points != null)
        ? 'decoded' : 'partial';
    }
    if(tables.length){ info.sourceAssociation = associateGraphSource(sourceReferences, tables); }
    return info;
  }

  async function inspect(buffer, inflate, tables = [], fonts = null){
    const outer = parseOuter(buffer);
    return outer ? inspectGraph(outer, inflate, tables, fonts) : null;
  }

  // A PZFX template may contain several graph sections and a shared table
  // directory. The isolated binary uses the same graph representation as a
  // .prism graph member; retain its original section coordinates for writing.
  function extractTemplateGraphs(buffer){
    const outer = parseOuter(buffer);
    if(!outer) return [];
    const sections = outer.records.filter(record => record.type === 0x8012 && record.depth === 1);
    if(sections.length <= 1){
      return sections.length ? [{ bytes: new Uint8Array(outer.bytes), start: 0, end: outer.bytes.length,
        prefixLength: 0, whole: true }] : [];
    }
    const root = outer.records[0];
    if(root?.type !== 0x8001){
      return [];
    }
    const rootEnd = root.start + root.size;
    const rootPrefix = outer.bytes.subarray(0, rootEnd);
    const graphs = [];
    for(const section of sections){
      const sectionIndex = outer.records.indexOf(section);
      const close = outer.records.slice(sectionIndex + 1).find(record =>
        record.type === 0x4012 && record.depth === section.depth);
      if(!close){
        return [];
      }
      const sectionBytes = outer.bytes.subarray(section.offset, close.offset + 2);
      const isolated = new Uint8Array(rootPrefix.length + sectionBytes.length + 2);
      isolated.set(rootPrefix, 0);
      isolated.set(sectionBytes, rootPrefix.length);
      isolated.set([0x01, 0x40], rootPrefix.length + sectionBytes.length);
      graphs.push({ bytes: isolated, start: section.offset, end: close.offset + 2,
        prefixLength: rootPrefix.length, whole: false });
    }
    return graphs;
  }

  function replaceTemplateGraph(buffer, graphIndex, replacement){
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const graphs = extractTemplateGraphs(bytes);
    const graph = graphs[graphIndex];
    if(!graph) throw new Error('PZFX graph locator is invalid.');
    const next = replacement instanceof Uint8Array ? replacement : new Uint8Array(replacement);
    if(!parseOuter(next)) throw new Error('Replacement graph binary is invalid.');
    if(graph.whole) return new Uint8Array(next);
    const prefix = graph.prefixLength;
    if(next.length < prefix + 2 || graph.bytes.subarray(0, prefix).some((value, index) => next[index] !== value)
      || next[next.length - 2] !== 0x01 || next[next.length - 1] !== 0x40){
      throw new Error('Replacement graph changed its template envelope.');
    }
    const body = next.subarray(prefix, next.length - 2);
    const result = new Uint8Array(graph.start + body.length + bytes.length - graph.end);
    result.set(bytes.subarray(0, graph.start));
    result.set(body, graph.start);
    result.set(bytes.subarray(graph.end), graph.start + body.length);
    if(extractTemplateGraphs(result).length !== graphs.length) throw new Error('PZFX graph replacement changed template structure.');
    return result;
  }

  async function inspectAll(buffer, inflate, fonts = null){
    const outer = parseOuter(buffer);
    if(!outer) return [];
    const tables = tableDirectory(outer);
    const graphInfos = [];
    for(const graph of extractTemplateGraphs(outer.bytes)){
      const info = await inspectGraph(parseOuter(graph.bytes), inflate, tables, fonts);
      if(info) graphInfos.push(info);
    }
    return graphInfos;
  }

  const api = Object.freeze({ readNativeScalar, encodeNativeScalar, nativeScalarField, nativeStrokePreset, decodeNativeStrokePreset, locateIdentityReferenceFields, identityPatterns, parseOuter, serializeOuter, parseFontTable, serializeFontTable, appendFontFamilies, parseTextStyle, serializeTextStyle, templateFontDirectory, resolveTextFontReferences, projectSymbolText, extractAxisFontReferences, tableDirectory, axisSegmentsByRole, extractTexts, locateTitleTextLayout, extractAxes, extractAxisRanges, extractAxisMinorTicks, locateAxisMinorTickFields, isFullMinorTickCount, extractAxisDiscontinuities, locateAxisDiscontinuityFields, hasSegmentedAxes, extractAxisSemantics, extractAxisScales, extractAxisNumberFormats, extractAxisGeometry,
    extractAxisTextStyles, locateAxisTextStyleFields, extractAxisTickLengths, extractCalibratedXYTickPaintProfile, locateAxisTitleDistance, extractAxisOrigins, extractAxisPresentation, extractObservationPresentation,
    locateCategoricalSeparatorAxis, categoricalSeparatorRecordPayloads, categoricalSeparatorWidths, extractAxisThickness, locateAxisThicknessRecords, locateInheritedAxisThicknessRecords, locateAxisThicknessModeRecords, locateAxisNumericFields, locateAxisStrokeColorMirrors, locateAxisTickTextColors, locateAxisGridColorMirrors, extractAxisFrameGrid, extractCartesianAxisPresentation, locateCartesianOffsetFields, extractZvalFrame, parsePropertyTree, serializePropertyTree, propertyTreeFields, colorsFromTree,
    extractGraphObjectTree, extractGraphFamilyEvidence, extractComparisonTable, extractComparisonPresentation, extractLegacyOneWayAnalyses,
    extractLegacyAnalysisLineage,
    extractSeriesStyles, locateSeriesStrokeWidth, locateSeriesFillPatternFields, locateSeriesStyleFields, extractCalibratedXYMarkerProfile, locateSeriesPlotColorFields, extractPieSlices, extractPieBorder, locatePieBorderFields, extractSeriesPlotModes, extractSeriesConnections, extractGraphPlotOccurrences,
    extractColumnGraphPresentation, extractColumnGraphType, extractColumnFlipAxes, locateGroupedLayoutStyleFields, locateSummaryConnectionVisibility, seriesColorMirrors, columnIndividualSummaries, columnIndividualSummarySupportsAlternateFlag,
    extractPartsOfWholeGraphType, extractColumnPointMode, extractColumnPointModes, extractBoxWhiskerRules,
    extractSeriesLegendLabels, extractSeriesLegendVisibility, extractSeriesLegendObjects, locateSeriesLegendTextLayout, locateSourceLegendTextLayout, locateLegendPlacement, locateCartesianFrameResize, locateCartesianScaleBarPlacement, locateGroupedHeatmapShape,
    selectGraphForTable, extractTemplateGraphs, replaceTemplateGraph, inspect, inspectAll });
  if(typeof module !== 'undefined' && module.exports){
    module.exports = api;
  }
  if(root.Shared){
    root.Shared.prismBinary = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
