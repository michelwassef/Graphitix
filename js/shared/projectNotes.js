/* Plain project information model and source-preserving Prism adapters. */
(function(root){
  'use strict';
  const Shared = root.Shared = root.Shared || {};
  const clone = value => JSON.parse(JSON.stringify(value));
  const text = value => value == null ? '' : typeof value === 'object' ? String(value.string || '') : String(value);
  const children = (node, name) => Array.from(node?.children || []).filter(child => child.localName === name);
  const child = (node, name) => children(node, name)[0];
  const xmlText = node => {
    if (!node) return '';
    const read = item => item.nodeType === 3 || item.nodeType === 4
      ? (item.nodeValue.trim() || !/[\r\n]/.test(item.nodeValue) ? item.nodeValue : '')
      : item.localName === 'BR' ? '\n' : Array.from(item.childNodes || []).map(read).join('');
    return read(node).replace(/\r\n?/g, '\n');
  };
  // Native formatting remains provenance until the ordinary Notes model can
  // represent it. Report the omission; never expose native markup as HTML.
  const archiveHasFormatting = value => value != null && typeof value === 'object'
    && (value.version !== 1 || !Array.isArray(value.formatting) || value.formatting.length > 0);
  const xmlHasFormatting = (node, exclude = []) => Array.from(node?.children || [])
    .some(item => !exclude.includes(item.localName)
      && (item.localName !== 'BR' || item.attributes.length > 0 || item.childNodes.length > 0));
  const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const xmlLines = value => escape(value).replace(/\r\n?|\n/g, '<BR/>');
  function element(node, name, content){
    const namespace = node.namespaceURI ? ` xmlns="${escape(node.namespaceURI).replace(/"/g, '&quot;')}"` : '';
    return `<${name}${namespace}>${content}</${name}>`;
  }
  const nativeFieldId = index => `native:${index}`;
  function createField(name = '', value = ''){
    const bytes = root.crypto.getRandomValues(new Uint8Array(16));
    return { id: `new:${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`, name, value };
  }
  function normalizeField(field){
    return { ...(field.id != null ? { id: String(field.id) } : {}),
      name: text(field.name), value: text(field.value) };
  }
  function normalize(sections){
    if (!Array.isArray(sections)) return [];
    return sections.map(section => ({
      id: String(section.id), title: String(section.title || 'Project details'),
      kind: section.kind === 'table' ? 'table' : 'project',
      ...(section.open === true ? { open: true } : {}),
      ...(section.tableId ? { tableId: String(section.tableId) } : {}),
      ...(section.nativeFormattingOmitted === true ? { nativeFormattingOmitted: true } : {}),
      notes: text(section.notes).replace(/\r\n?/g, '\n'),
      fields: (Array.isArray(section.fields) ? section.fields : []).map(normalizeField)
    }));
  }
  function readXml(doc){
    const project = Array.from(doc.getElementsByTagName('*')).find(node => node.localName === 'GraphPadPrismFile');
    if (!project) return [];
    const infos = children(project, 'Info').map(info => ({
      id: info.getAttribute('ID'), title: xmlText(child(info, 'Title')), kind: 'project',
      notes: xmlText(child(info, 'Notes')),
      nativeFormattingOmitted: [child(info, 'Title'), child(info, 'Notes'),
        ...children(info, 'Constant').flatMap(field => [child(field, 'Name'), child(field, 'Value')])]
        .some(node => xmlHasFormatting(node)),
      fields: children(info, 'Constant').map((field, index) => ({ id: nativeFieldId(index),
        name: xmlText(child(field, 'Name')), value: xmlText(child(field, 'Value')) }))
    }));
    for (const table of Array.from(project.children).filter(node => ['Table', 'Table1024', 'HugeTable'].includes(node.localName))) {
      children(table, 'FloatingNote').forEach(note => infos.push({
        id: `${table.getAttribute('ID')}/${note.getAttribute('ID')}`, tableId: table.getAttribute('ID'),
        title: 'Source table notes', kind: 'table', nativeFormattingOmitted: xmlHasFormatting(note, ['WebLink']),
        notes: Array.from(note.childNodes)
          .filter(node => node.localName !== 'WebLink').map(xmlText).join(''), fields: []
      }));
    }
    return normalize(infos);
  }
  async function readArchive(zip){
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const sections = [];
    for (const id of document.sheets?.info || []) {
      const file = zip.file(`info/${id}/sheet.json`);
      if (!file) continue;
      const sheet = JSON.parse(await file.async('string'));
      const fields = (sheet.constants || []).map((field, index) => ({ id: nativeFieldId(index), name: text(field.name),
        value: text(field.name) === 'Experiment Date' && sheet.experimentDate ? sheet.experimentDate : text(field.value) }));
      while (fields.length && !fields.at(-1).name && !fields.at(-1).value) fields.pop();
      const nativeFormattingOmitted = [sheet.title, sheet.notesText,
        ...(sheet.constants || []).flatMap(field => [field.name, field.value])].some(archiveHasFormatting);
      sections.push({ id, title: text(sheet.title), notes: text(sheet.notesText), fields, nativeFormattingOmitted });
    }
    for (const name of Object.keys(zip.files).filter(name => /^data\/sheets\/[^/]+\/floating_notes\/[^/]+\.json$/.test(name))) {
      const sheet = JSON.parse(await zip.file(name).async('string'));
      const tableId = name.split('/')[2];
      sections.push({ id: name, tableId, title: 'Source table notes', kind: 'table', notes: text(sheet.text),
        fields: [], nativeFormattingOmitted: archiveHasFormatting(sheet.text) });
    }
    return normalize(sections);
  }
  function formattingLimitations(sections){
    return normalize(sections).filter(section => section.nativeFormattingOmitted)
      .map(section => `${section.title}: native note or information-field formatting is not reproduced in the plain-text import. Original formatting is retained in the source; mixed-format edits cannot be exported yet.`);
  }
  function populatedFields(fields){
    const result = fields.slice();
    while (result.length && !result.at(-1).name && !result.at(-1).value) result.pop();
    return result;
  }
  function comparable(sections, includeIdentity){
    return normalize(sections).map(({ open: _open, nativeFormattingOmitted: _omitted, ...section }) => ({
      ...section, fields: populatedFields(section.fields).map(field =>
        includeIdentity ? field : { name: field.name, value: field.value })
    }));
  }
  function changed(current, baseline){
    return JSON.stringify(comparable(current, true)) !== JSON.stringify(comparable(baseline, true));
  }
  // Native files do not persist Graphitix field IDs. Reimport of an exported
  // copy establishes a new set of source-local identities.
  function sameNativeContent(a, b){
    return JSON.stringify(comparable(a, false)) === JSON.stringify(comparable(b, false));
  }

  // Old archives carry no native field identity. Only unchanged field
  // sequences can acquire original slot identities; edited old sequences
  // remain untouched and explicitly nonrepresentable for native export.
  function migrateUnchangedFieldIdentities(descriptor){
    const baseline = descriptor.baselineProjectNotes;
    const current = descriptor.projectNotes;
    if (!Array.isArray(baseline) || !Array.isArray(current)) return;
    for (const section of baseline) {
      const matches = current.filter(item => item.id === section.id);
      if (matches.length !== 1 || baseline.filter(item => item.id === section.id).length !== 1) continue;
      const fields = section.fields;
      const target = matches[0].fields;
      if (!Array.isArray(fields) || !Array.isArray(target)
        || fields.some(field => field.id != null) || target.some(field => field.id != null)
        || JSON.stringify(fields.map(normalizeField)) !== JSON.stringify(target.map(normalizeField))) continue;
      fields.forEach((field, index) => {
        field.id = nativeFieldId(index);
        target[index].id = field.id;
      });
    }
  }

  function planFields(section, baseline){
    if (JSON.stringify(populatedFields(section.fields)) === JSON.stringify(populatedFields(baseline.fields))) return null;
    const fields = section.fields.slice();
    // A blank new trailing row is editor capacity, but a retained native
    // field cleared by the user remains an original record.
    while (fields.length && !fields.at(-1).name && !fields.at(-1).value
      && !/^native:/.test(fields.at(-1).id || '')) fields.pop();
    const previous = baseline.fields;
    // A pre-identity archive cannot prove which native constant survives a
    // structural edit. Preserve its .graph state; never infer by label/slot.
    if (previous.some((field, index) => field.id !== nativeFieldId(index))) {
      throw new Error('Prism information field identity is missing in this older workspace. Reimport the source before exporting field edits.');
    }
    const originals = new Map(previous.map((field, index) => [field.id, { field, index }]));
    const seen = new Set();
    const planned = fields.map(field => {
      if (!field.id || seen.has(field.id) || (!originals.has(field.id) && !/^new:[0-9a-f]{32}$/i.test(field.id))) {
        throw new Error('Prism information field identity is missing or ambiguous.');
      }
      seen.add(field.id);
      const original = originals.get(field.id) || null;
      for (const key of ['name', 'value']) {
        if (!original || field[key] !== original.field[key]) requireUnicodeScalarText(field[key]);
      }
      return { field, original };
    });
    // The date is a special native field with a separate modern date mirror.
    // Other constants may have duplicate names and arbitrary order.
    const date = previous.find(field => field.name === 'Experiment Date');
    const dates = planned.filter(entry => entry.field.name === 'Experiment Date');
    if ((date && (dates.length !== 1 || dates[0].field.id !== date.id || planned.indexOf(dates[0]) !== previous.indexOf(date)))
      || (!date && dates.length)) {
      throw new Error('Changing the native Experiment Date field identity or position is not supported.');
    }
    return planned;
  }
  // Prism's PZFX loader reconstructs the six reserved fields by name
  // and coalesces duplicate names. XML order alone is not write authority.
  const pzfxReservedFields = Object.freeze([
    'Experiment Date', 'Experiment ID', 'Notebook ID', 'Project', 'Experimenter', 'Protocol'
  ]);
  function requirePzfxFieldRepresentation(planned, baseline){
    const previous = baseline.fields;
    const validReserved = pzfxReservedFields.every((name, index) =>
      previous[index]?.name === name && planned[index]?.field.name === name
      && planned[index]?.original?.index === index);
    if (!validReserved) {
      throw new Error('Prism PZFX restores reserved information fields on opening. Their names, identities and order must remain unchanged; save as .graph to retain the edit.');
    }
    const names = planned.map(({ field }) => field.name.trim().toLowerCase());
    if (names.some(name => !name) || new Set(names).size !== names.length) {
      throw new Error('Prism PZFX merges duplicate information-field names on opening. Use unique, nonempty names or save as .graph.');
    }
    // Existing custom fields may have their values edited; unique new
    // fields may be appended. Other custom structural operations require
    // native-open certification, not just XML readback.
    if (previous.some((field, index) =>
      planned[index]?.original?.index !== index || planned[index]?.field.name !== field.name)) {
      throw new Error('Prism PZFX custom information-field removal, renaming or reordering is not yet certified. Save as .graph to retain the edit.');
    }
  }

  function fromHtml(html){
    const doc = new root.DOMParser().parseFromString('', 'text/html');
    const fragment = doc.createElement('template');
    fragment.innerHTML = String(html || '');
    // The existing inverse supports plain text and browser line-break
    // structure only. An allowlist prevents unknown formatting, images,
    // lists, links or styled spans from being silently flattened.
    const blocks = ['P', 'DIV'];
    const plainTags = new Set([...blocks, 'BR', 'SPAN']);
    const validate = node => {
      if (node.nodeType === 3) return;
      if (node.nodeType !== 1 || node.namespaceURI !== 'http://www.w3.org/1999/xhtml'
        || !plainTags.has(node.nodeName) || node.attributes.length) {
        throw new Error('Prism cannot save note formatting changes yet. Save as .graph to retain them.');
      }
      Array.from(node.childNodes).forEach(validate);
    };
    Array.from(fragment.content.childNodes).forEach(validate);
    const readChildren = node => {
      let value = '';
      for (const child of node.childNodes) {
        if (blocks.includes(child.nodeName) && value && !value.endsWith('\n')) value += '\n';
        value += read(child);
      }
      return value;
    };
    const read = node => {
      if (node.nodeType === 3) return node.nodeValue;
      if (node.nodeName === 'BR') return '\n';
      return readChildren(node) + (blocks.includes(node.nodeName) ? '\n' : '');
    };
    const value = readChildren(fragment.content).replace(/\r\n?/g, '\n');
    return blocks.includes(fragment.content.lastChild?.nodeName) ? value.replace(/\n$/, '') : value;
  }
  function prepareSave(descriptor, bindings){
    const effective = clone(descriptor);
    const edits = new Map();
    const projected = bindings.map(entry => {
      const binding = entry.binding;
      if (!binding.infoNoteId || typeof binding.infoNoteBaselineHtml !== 'string') return entry;
      if (binding.sourceId !== descriptor.sourceId) throw new Error('Prism project notes belong to another source.');
      const html = String(entry.tab.payload?.config?.notes?.text || '');
      if (html !== binding.infoNoteBaselineHtml) {
        const value = fromHtml(html);
        const baseline = fromHtml(binding.infoNoteBaselineHtml);
        if (value !== baseline) {
          if (edits.has(binding.infoNoteId) && edits.get(binding.infoNoteId) !== value) {
            throw new Error('Several graph tabs contain conflicting edits to the same Prism project note.');
          }
          edits.set(binding.infoNoteId, value);
        }
      }
      const tab = clone(entry.tab);
      tab.payload.config.notes.text = binding.infoNoteBaselineHtml;
      return { ...entry, tab };
    });
    for (const [id, value] of edits) {
      const note = effective.projectNotes?.find(section => section.id === id);
      if (!note) throw new Error('The Prism project note identity is missing.');
      const original = effective.baselineProjectNotes?.find(section => section.id === id);
      if (original && note.notes !== original.notes && note.notes !== value) {
        throw new Error('Conflicting edits to the same Prism project note in Project Info and graph Notes.');
      }
      note.notes = value;
    }
    return { descriptor: effective, bindings: projected };
  }
  function unsupportedNoteFormatting(){
    return new Error('Prism cannot safely edit this native note formatting. Save as .graph to retain the edit.');
  }

  function requireUnicodeScalarText(value){
    const points = Array.from(value);
    if (points.some(point => /^[\uD800-\uDFFF]$/u.test(point))) {
      throw new Error('Prism cannot export invalid Unicode text (unpaired surrogate). Save as .graph to retain the edit.');
    }
    return points.length;
  }

  function validateSectionText(section, baseline){
    for (const key of ['title', 'notes']) {
      if (section[key] !== baseline[key]) requireUnicodeScalarText(section[key]);
    }
  }

  function replaceArchiveText(source, value){
    if (typeof source === 'string') return value;
    if (source == null) return { string: value, version: 1, formatting: [] };
    if (source.version !== 1 || typeof source.string !== 'string' || !Array.isArray(source.formatting)) {
      throw unsupportedNoteFormatting();
    }
    const runs = source.formatting;
    if (!runs.length) return { ...source, string: value };
    // Authored Unicode-rich notes prove inclusive Unicode scalar offsets:
    // an astral character occupies one position, a combining mark its own.
    // A uniform whole-text run can be resized without assigning mixed ink.
    const sourceLength = requireUnicodeScalarText(source.string);
    const nextLength = requireUnicodeScalarText(value);
    const range = length => length === 1 ? '0' : `0~${length - 1}`;
    if (runs.length !== 1 || !sourceLength
      || (runs[0]?.range !== range(sourceLength)
        && !(sourceLength === 1 && runs[0]?.range === '0~0'))) throw unsupportedNoteFormatting();
    const string = source.string.includes('\r') && !source.string.includes('\n')
      ? value.replace(/\n/g, '\r') : value;
    return { ...source, string,
      formatting: nextLength ? [{ ...runs[0], range: range(nextLength) }] : [] };
  }

  function appendXmlLines(node, value){
    value.split('\n').forEach((line, index) => {
      if (index) node.appendChild(node.ownerDocument.createElementNS(node.namespaceURI, 'BR'));
      node.appendChild(node.ownerDocument.createTextNode(line));
    });
  }

  function replaceUniformXmlText(node, value, { exclude = [] } = {}){
    // Accept plain text/BR or one Font enclosing the entire text. Preserve
    // native wrapper attributes; refuse all mixed or unknown markup.
    const content = Array.from(node.childNodes).filter(item => !exclude.includes(item.localName));
    const isPlain = items => items.every(item => item.nodeType === 3 || item.nodeType === 4
      || (item.localName === 'BR' && item.namespaceURI === node.namespaceURI && !item.attributes.length && !item.childNodes.length));
    const copy = node.cloneNode(false);
    if (isPlain(content)) {
      appendXmlLines(copy, value);
      return copy;
    }
    const elements = content.filter(item => item.nodeType === 1);
    const font = elements.length === 1 && elements[0].localName === 'Font' ? elements[0] : null;
    if (!font || content.some(item => item !== font && (item.nodeType !== 3 || item.nodeValue.trim()))
      || !isPlain(Array.from(font.childNodes))) throw unsupportedNoteFormatting();
    const wrapper = font.cloneNode(false);
    appendXmlLines(wrapper, value);
    copy.appendChild(wrapper);
    return copy;
  }

  function serializeXml(node){
    return new root.XMLSerializer().serializeToString(node);
  }

  async function archivePatches(zip, current, baseline){
    const beforeSections = normalize(baseline), nextSections = normalize(current);
    if (nextSections.length !== beforeSections.length || nextSections.some((section, index) => section.id !== beforeSections[index].id)) {
      throw new Error('Prism information sheet identities changed.');
    }
    const patches = [];
    for (const [index, section] of nextSections.entries()) {
      if (!changed([section], [beforeSections[index]])) continue;
      validateSectionText(section, beforeSections[index]);
      const name = section.kind === 'table' ? section.id : `info/${section.id}/sheet.json`;
      const before = new Uint8Array(await zip.file(name).async('uint8array'));
      const sheet = JSON.parse(new TextDecoder().decode(before));
      if (section.kind === 'table') sheet.text = replaceArchiveText(sheet.text, section.notes);
      else {
        if (section.title !== beforeSections[index].title) {
          if (typeof sheet.title !== 'string') throw unsupportedNoteFormatting();
          sheet.title = section.title;
        }
        if (section.notes !== beforeSections[index].notes) sheet.notesText = replaceArchiveText(sheet.notesText, section.notes);
        const planned = planFields(section, beforeSections[index]);
        if (planned) {
          const constants = sheet.constants || [];
          sheet.constants = planned.map(({ field, original }) => {
            if (!original) return { name: field.name, value: field.value };
            const native = constants[original.index];
            if (!native) throw new Error('Prism information field source record is missing.');
            const next = clone(native);
            if (field.name !== original.field.name) next.name = replaceArchiveText(native.name, field.name);
            if (field.value !== original.field.value) next.value = replaceArchiveText(native.value, field.value);
            return next;
          });
          sheet.constants.push(...constants.slice(beforeSections[index].fields.length));
          const date = planned.find(entry => entry.field.name === 'Experiment Date');
          if (date && date.field.value !== date.original.field.value) {
            const value = date.field.value;
            if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use an ISO date for the Prism experiment date.');
            if (value) sheet.experimentDate = value;
            else delete sheet.experimentDate;
          }
        }
      }
      patches.push({ kind: 'project-notes', name, before, after: new TextEncoder().encode(JSON.stringify(sheet)) });
    }
    return patches;
  }
  function writeXml(transport, current, baseline){
    const beforeSections = normalize(baseline), nextSections = normalize(current);
    if (nextSections.length !== beforeSections.length || nextSections.some((section, index) => section.id !== beforeSections[index].id)) {
      throw new Error('Prism information sheet identities changed.');
    }
    for (const [index, section] of nextSections.entries()) {
      if (!changed([section], [beforeSections[index]])) continue;
      validateSectionText(section, beforeSections[index]);
      if (section.kind === 'table') {
        const [tableId, noteId] = section.id.split('/');
        const note = children(transport.table(tableId), 'FloatingNote').find(node => node.getAttribute('ID') === noteId);
        if (!note) throw new Error('Prism table note identity is missing.');
        const projected = replaceUniformXmlText(note, section.notes, { exclude: ['WebLink'] });
        const links = children(note, 'WebLink').map(link => transport.markup(link)).join('');
        transport.replaceChildren(note, links + Array.from(projected.childNodes).map(serializeXml).join(''));
      } else {
        const info = Array.from(transport.doc.getElementsByTagName('*')).find(node => node.localName === 'Info' && node.getAttribute('ID') === section.id);
        if (!info) throw new Error('Prism information sheet is missing.');
        const constants = children(info, 'Constant');
        const title = child(info, 'Title'), note = child(info, 'Notes');
        const before = beforeSections[index];
        const titleMarkup = title && section.title === before.title ? transport.markup(title)
          : title ? serializeXml(replaceUniformXmlText(title, section.title)) : element(info, 'Title', escape(section.title));
        const notesMarkup = note && section.notes === before.notes ? transport.markup(note)
          : note ? serializeXml(replaceUniformXmlText(note, section.notes)) : element(info, 'Notes', xmlLines(section.notes));
        const planned = planFields(section, before);
        if (planned) requirePzfxFieldRepresentation(planned, before);
        const fieldsMarkup = planned ? planned.map(({ field, original }) => {
          if (!original) return element(info, 'Constant', `<Name>${escape(field.name)}</Name><Value>${escape(field.value)}</Value>`);
          const constant = constants[original.index];
          if (!constant) throw new Error('Prism information field source record is missing.');
          if (field.name === original.field.name && field.value === original.field.value) return transport.markup(constant);
          const nameNode = child(constant, 'Name'), valueNode = child(constant, 'Value');
          const next = constant.cloneNode(true);
          if (field.name !== original.field.name) {
            if (!nameNode) throw new Error('Prism constant name is missing.');
            next.replaceChild(replaceUniformXmlText(nameNode, field.name), child(next, 'Name'));
          }
          if (field.value !== original.field.value) {
            if (!valueNode) throw new Error('Prism constant value is missing.');
            next.replaceChild(replaceUniformXmlText(valueNode, field.value), child(next, 'Value'));
          }
          return serializeXml(next);
        }).concat(constants.slice(before.fields.length).map(node => transport.markup(node))) : null;
        let constantIndex = 0;
        const content = Array.from(info.childNodes).map(node => {
          if (node === title) return titleMarkup;
          if (node === note) return notesMarkup;
          if (node.nodeType === 1 && node.localName === 'Constant' && fieldsMarkup) {
            const markup = fieldsMarkup[constantIndex++] || '';
            return node === constants.at(-1) ? markup + fieldsMarkup.slice(constantIndex).join('') : markup;
          }
          return node.nodeType === 1 ? transport.markup(node) : serializeXml(node);
        }).join('');
        transport.replaceChildren(info,
          (!title && section.title !== before.title ? titleMarkup : '')
          + (!note && section.notes !== before.notes ? notesMarkup : '')
          + content + (!constants.length && fieldsMarkup ? fieldsMarkup.join('') : ''));
      }
    }
  }
  Shared.projectNotes = { normalize, createField, migrateUnchangedFieldIdentities, formattingLimitations, changed, sameNativeContent, readXml, readArchive, archivePatches, writeXml, prepareSave, fromHtml, toHtml: xmlLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = Shared.projectNotes;
})(typeof window !== 'undefined' ? window : globalThis);
