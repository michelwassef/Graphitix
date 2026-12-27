(function(global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const api = Shared.prismWriter = Shared.prismWriter || {};
  const symbolGeometry = Shared.symbolGeometry || (typeof require === 'function' ? require('./symbolGeometry.js') : null);
  const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
  const MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;
  const MAX_ENTRIES = 10000;
  const MAX_JSON_BYTES = 8 * 1024 * 1024;
  const BINARY_LIMIT = 32 * 1024 * 1024;
  const FONT_TABLE_MEMBER = 'misc/used_fonts.bin';
  const prismWriteContract = Shared.prismCapabilities?.contract;
  if (!prismWriteContract) throw new Error('Prism capability registry must load before prismWriter.js.');
  const prismSourceModel = Shared.prismSourceModel || (typeof require === 'function'
    ? require('./prismSourceModel.js') : null);
  const UTF8 = new TextDecoder('utf-8', { fatal: true });
  // Native CSV decoding strips the BOM once in the shared source parser.
  const CSV_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const { parseNativeCsvRecords, serializeCsvRecords, createNativeCsvCellWriter, nativeReplicateBounds } = prismSourceModel;
  const sourceIndexCache = new WeakMap();
  const sourceIndexFingerprintCache = new Map();
  const zipMemberCache = new WeakMap();
  const MAX_SOURCE_INDEX_CACHE_ENTRIES = 8;
  const SOURCE_INDEX_PARSER_SCHEMA_VERSION = 1;
  let sourceIndexBuildCount = 0;

  function bytesOf(value) {
    if (value instanceof Uint8Array) return value;
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return new Uint8Array(value);
  }

  function readZipInventory(source) {
    const bytes = bytesOf(source);
    if (!bytes.length || bytes.length > MAX_ARCHIVE_BYTES) throw new Error('Prism project exceeds the supported save size.');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const minEocd = Math.max(0, bytes.length - 22 - 0xffff);
    let eocd = -1;
    for (let offset = bytes.length - 22; offset >= minEocd; offset -= 1) {
      if (view.getUint32(offset, true) === 0x06054b50
        && offset + 22 + view.getUint16(offset + 20, true) === bytes.length) {
        eocd = offset;
        break;
      }
    }
    if (eocd < 0) throw new Error('Prism project ZIP directory is invalid.');
    const disk = view.getUint16(eocd + 4, true);
    const centralDisk = view.getUint16(eocd + 6, true);
    const diskEntries = view.getUint16(eocd + 8, true);
    const entryCount = view.getUint16(eocd + 10, true);
    const centralSize = view.getUint32(eocd + 12, true);
    const centralOffset = view.getUint32(eocd + 16, true);
    if (disk || centralDisk || diskEntries !== entryCount || !entryCount
      || entryCount > MAX_ENTRIES || entryCount === 0xffff
      || centralSize === 0xffffffff || centralOffset === 0xffffffff
      || centralOffset + centralSize !== eocd) {
      throw new Error('This Prism project uses ZIP features that are not supported for source-preserving edits.');
    }
    const entries = [];
    const names = new Set();
    let offset = centralOffset;
    let totalUncompressed = 0;
    for (let index = 0; index < entryCount; index += 1) {
      if (offset + 46 > eocd || view.getUint32(offset, true) !== 0x02014b50) {
        throw new Error('Prism project contains a damaged ZIP member directory.');
      }
      const flags = view.getUint16(offset + 8, true);
      const method = view.getUint16(offset + 10, true);
      const crc32 = view.getUint32(offset + 16, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const uncompressedSize = view.getUint32(offset + 24, true);
      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const startDisk = view.getUint16(offset + 34, true);
      const localOffset = view.getUint32(offset + 42, true);
      const centralEnd = offset + 46 + nameLength + extraLength + commentLength;
      if (centralEnd > eocd || startDisk || compressedSize === 0xffffffff
        || uncompressedSize === 0xffffffff || localOffset === 0xffffffff
        || (method !== 0 && method !== 8)
        || (flags & ~(0x0006 | 0x0008 | 0x0800)) !== 0) {
        throw new Error('This Prism project uses encrypted, streamed, or unsupported ZIP members.');
      }
      // Preserve valid opaque ZIP extras and comments byte-for-byte. ZIP64 is
      // excluded because this writer only supports 32-bit ZIP offsets/sizes.
      const centralExtraStart = offset + 46 + nameLength;
      const centralNameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength);
      let name;
      try { name = UTF8.decode(centralNameBytes); }
      catch (_error) { throw new Error('This Prism project has a file name that cannot be preserved safely.'); }
      validateExtraFields(bytes.subarray(centralExtraStart, centralExtraStart + extraLength), name);
      const parts = name.replace(/\\/g, '/').split('/');
      if (!name || name.startsWith('/') || name.includes('\0')
        || parts.some(part => part === '..' || part === '.')) {
        throw new Error('This Prism project contains an unsafe ZIP member name.');
      }
      if (names.has(name)) throw new Error(`This Prism project contains a duplicate ZIP member: ${name}.`);
      names.add(name);
      if (localOffset + 30 > centralOffset || localOffset + 30 > bytes.length) {
        throw new Error(`Prism ZIP member framing is invalid: ${name}.`);
      }
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      if (view.getUint32(localOffset, true) !== 0x04034b50
        || view.getUint16(localOffset + 6, true) !== flags
        || view.getUint16(localOffset + 8, true) !== method
        || (flags & 0x0008) === 0 && (view.getUint32(localOffset + 14, true) !== crc32
          || view.getUint32(localOffset + 18, true) !== compressedSize
          || view.getUint32(localOffset + 22, true) !== uncompressedSize)
        || (flags & 0x0008) !== 0 && (
          ![0, crc32].includes(view.getUint32(localOffset + 14, true))
          || ![0, compressedSize].includes(view.getUint32(localOffset + 18, true))
          || ![0, uncompressedSize].includes(view.getUint32(localOffset + 22, true))
        )
        || localNameLength !== nameLength
        || localOffset + 30 + localNameLength + localExtraLength > centralOffset
        || !bytesEqual(
          bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength),
          centralNameBytes
        )) {
        throw new Error(`Prism ZIP member framing is invalid: ${name}.`);
      }
      const localExtraStart = localOffset + 30 + localNameLength;
      const localExtraFields = validateExtraFields(
        bytes.subarray(localExtraStart, localExtraStart + localExtraLength), name,
        { allowLocalZip64Sizes: true }
      );
      const localZip64Field = localExtraFields.find(field => field.identifier === 0x0001) || null;
      if (localZip64Field) {
        if (localZip64Field.size !== 16) {
          throw new Error(`Prism ZIP64 member metadata has an unsupported shape: ${name}.`);
        }
        const localZip64Offset = localExtraStart + localZip64Field.dataOffset;
        const localZip64 = new DataView(bytes.buffer, bytes.byteOffset + localZip64Offset, 16);
        if (localZip64.getUint32(0, true) !== uncompressedSize || localZip64.getUint32(4, true) !== 0
          || localZip64.getUint32(8, true) !== compressedSize || localZip64.getUint32(12, true) !== 0) {
          throw new Error(`Prism ZIP64 member metadata disagrees with its directory record: ${name}.`);
        }
      }
      const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataOffset + compressedSize;
      if (dataEnd > centralOffset) throw new Error(`Prism ZIP member exceeds its data area: ${name}.`);
      let descriptorOffset = dataEnd;
      let descriptorLength = 0;
      let descriptorHasSignature = false;
      if (flags & 0x0008) {
        if (descriptorOffset + 12 > centralOffset) {
          throw new Error(`Prism ZIP data descriptor is truncated: ${name}.`);
        }
        descriptorHasSignature = view.getUint32(descriptorOffset, true) === 0x08074b50;
        if (descriptorHasSignature) descriptorOffset += 4;
        if (descriptorOffset + 12 > centralOffset
          || view.getUint32(descriptorOffset, true) !== crc32
          || view.getUint32(descriptorOffset + 4, true) !== compressedSize
          || view.getUint32(descriptorOffset + 8, true) !== uncompressedSize) {
          throw new Error(`Prism ZIP data descriptor is invalid: ${name}.`);
        }
        descriptorLength = descriptorOffset - dataEnd + 12;
      }
      totalUncompressed += uncompressedSize;
      if (!Number.isSafeInteger(totalUncompressed) || totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
        throw new Error('Prism project expands beyond the supported save limit.');
      }
      entries.push({
        name, flags, method, crc32, compressedSize, uncompressedSize, localOffset,
        dataOffset, dataEnd, localRecordEnd: dataEnd + descriptorLength,
        descriptorLength, descriptorHasSignature,
        localHeaderLength: 30 + localNameLength + localExtraLength,
        localZip64Offset: localZip64Field ? localExtraStart + localZip64Field.dataOffset : null,
        centralRecordStart: offset,
        centralRecordLength: 46 + nameLength + extraLength + commentLength
      });
      offset = centralEnd;
    }
    if (offset !== eocd) throw new Error('Prism project ZIP directory has trailing records.');
    const byOffset = entries.slice().sort((a, b) => a.localOffset - b.localOffset);
    for (let index = 1; index < byOffset.length; index += 1) {
      if (byOffset[index - 1].localRecordEnd > byOffset[index].localOffset) {
        throw new Error('Prism project ZIP members overlap.');
      }
    }
    return { bytes, entries, names, totalUncompressed, centralOffset, centralSize, eocdOffset: eocd };
  }

  function validateExtraFields(extraBytes, memberName, options = {}) {
    let offset = 0;
    const fields = [];
    while (offset < extraBytes.length) {
      if (offset + 4 > extraBytes.length) {
        throw new Error(`Prism ZIP extension metadata is malformed: ${memberName}.`);
      }
      const header = new DataView(extraBytes.buffer, extraBytes.byteOffset + offset, extraBytes.byteLength - offset);
      const identifier = header.getUint16(0, true);
      const size = header.getUint16(2, true);
      if (offset + 4 + size > extraBytes.length
        || (identifier === 0x0001 && (!options.allowLocalZip64Sizes || size !== 16
          || fields.some(field => field.identifier === 0x0001)))) {
        throw new Error(`Prism ZIP extension metadata is unsupported: ${memberName}.`);
      }
      fields.push({ identifier, size, dataOffset: offset + 4 });
      offset += 4 + size;
    }
    return fields;
  }

  async function ensureZip() {
    if (global.JSZip) return global.JSZip;
    if (typeof Shared.lazyZip === 'function') return Shared.lazyZip();
    throw new Error('Prism ZIP reader is unavailable.');
  }

  async function loadArchive(source) {
    const inventory = readZipInventory(source);
    const Zip = await ensureZip();
    const zip = await Zip.loadAsync(inventory.bytes, { checkCRC32: true, createFolders: false });
    const names = Object.keys(zip.files);
    if (names.length !== inventory.entries.length
      || names.some(name => !inventory.names.has(name))
      || inventory.entries.some(entry => !zip.files[entry.name])) {
      throw new Error('Prism project ZIP inventory changed during validation.');
    }
    return { inventory, zip, Zip };
  }

  async function memberBytes(zip, name, limit = MAX_JSON_BYTES) {
    let members = zipMemberCache.get(zip);
    if (!members) {
      members = new Map();
      zipMemberCache.set(zip, members);
    }
    if (!members.has(name)) {
      const entry = zip.file(name);
      if (!entry) throw new Error(`Prism project is missing ${name}.`);
      members.set(name, entry.async('uint8array'));
    }
    const bytes = await members.get(name);
    if (bytes.byteLength > limit) throw new Error(`Prism project member exceeds its save limit: ${name}.`);
    return bytes;
  }

  function nativeContextKind(name) {
    if (name === 'misc/used_fonts.bin') return 'font-table';
    if (/^layouts\/[^/]+\/data\.bin$/.test(name)) return 'layout-sheet';
    if (/^graphs\/[^/]+\/data\.bin$/.test(name)) return 'graph-sheet';
    return null;
  }

  async function inspectNativeContextSignatures(source) {
    const { zip, inventory } = await loadArchive(source);
    const members = [];
    for (const entry of inventory.entries) {
      const kind = nativeContextKind(entry.name);
      if (!kind) continue;
      const bytes = await memberBytes(zip, entry.name, BINARY_LIMIT);
      members.push({
        name: entry.name,
        kind,
        parser: kind === 'graph-sheet' ? 'prismBinary' : 'opaque-retained',
        byteLength: bytes.byteLength,
        signatureHex: Array.from(bytes.subarray(0, 16), value => value.toString(16).padStart(2, '0')).join(''),
        sha256: await Shared.prismDocument.sha256(bytes)
      });
    }
    return { schemaVersion: 1, members };
  }

  function parseJson(bytes, name) {
    try { return JSON.parse(UTF8.decode(bytes)); }
    catch (_error) { throw new Error(`Prism project metadata is invalid: ${name}.`); }
  }

  async function inspectSource(source) {
    const { inventory, zip, Zip } = await loadArchive(source);
    const document = parseJson(await memberBytes(zip, 'document.json'), 'document.json');
    const formatVersion = String(document.formatVersion || '');
    const prismVersion = String(document.modifiedBy?.version || document.createdBy?.version || '');
    const prismPlatform = String(document.modifiedBy?.platform || document.createdBy?.platform || '');
    let identityError = null;
    let graphIds = [],dataIds=[];
    try {
      graphIds = prismSourceModel.declaredSheetIds(document, 'graphs');
      dataIds=prismSourceModel.declaredSheetIds(document, 'data');
      prismSourceModel.declaredSheetIds(document, 'analyses');
    } catch (error) {
      identityError = error.message;
    }
    // Experimental writeback is gated by the structural record locators and
    // exact per-graph binary hash, not by the authoring application build.
    // Unknown layouts fail at patchAxisNumericFields before any write.
    const profileSupported = !identityError && Shared.prismCapabilities.isSupportedProfile({ formatVersion, prismVersion, prismPlatform })
      && (graphIds.length > 0 || dataIds.length > 0)
      && Boolean(prismVersion) && Boolean(prismPlatform);
    return {
      inventory,
      formatVersion,
      prismVersion,
      prismPlatform,
      graphIds,
      identityError,
      profileSupported,
      profileId: profileSupported ? `prism-${prismPlatform}-format-${formatVersion}` : null,
      document,
      Zip,
      zip
    };
  }

  function equalIds(left, right) {
    return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length && left.every((value, index) => String(value) === String(right[index]));
  }

  function snapshotTabId(tab) {
    return String(tab?.runtimeTabId || tab?.id || '');
  }

  async function archiveSourceIndex(zip, document, sourceHash = '', serializerProfile = '') {
    if(!prismSourceModel?.buildModernIndex || !zip) return null;
    const fingerprint = String(sourceHash || '').toLowerCase();
    const cache = fingerprint ? sourceIndexFingerprintCache : sourceIndexCache;
    const cacheKey = fingerprint
      ? `${fingerprint}|${SOURCE_INDEX_PARSER_SCHEMA_VERSION}|${String(serializerProfile || 'prism-source-index-v1')}`
      : zip;
    if(!cache.has(cacheKey)){
      sourceIndexBuildCount += 1;
      const build = (async () => {
        const dataSheets = new Map();
        for(const name of Object.keys(zip.files || {})){
          const match = /^data\/sheets\/([^/]+)\/sheet\.json$/.exec(name);
          if(!match) continue;
          try{ dataSheets.set(match[1], parseJson(await memberBytes(zip, name), name)); }
          catch(_error){ /* the index records the missing metadata as unresolved */ }
        }
        const graphs = new Map();
        for(const id of Array.isArray(document?.sheets?.graphs) ? document.sheets.graphs : []){
          const name = `graphs/${id}/sheet.json`;
          try{ graphs.set(String(id), { ...(parseJson(await memberBytes(zip, name), name) || {}), id: String(id) }); }
          catch(_error){ /* graphIdentity performs the authoritative member check */ }
        }
        return prismSourceModel.buildModernIndex({
          document, sourceHash: fingerprint, parserSchemaVersion: SOURCE_INDEX_PARSER_SCHEMA_VERSION,
          serializerProfile: String(serializerProfile || 'prism-source-index-v1'), dataSheets, graphs,
          additionalDataSheetIds: Array.from(dataSheets.keys()),
          readJson: async path => parseJson(await memberBytes(zip, path), path)
        });
      })();
      cache.set(cacheKey, build);
      if (fingerprint && sourceIndexFingerprintCache.size > MAX_SOURCE_INDEX_CACHE_ENTRIES) {
        const oldest = sourceIndexFingerprintCache.keys().next().value;
        if (oldest && oldest !== fingerprint) sourceIndexFingerprintCache.delete(oldest);
      }
    }
    const index = cache.get(cacheKey);
    // The fingerprint-qualified index is also the index for this exact
    // parsed archive. Field and table locators must not rebuild it.
    if (fingerprint) sourceIndexCache.set(zip,index);
    return index;
  }

  function hasDeclaredGraphSource(document, binding, graphId = binding?.graphId) {
    return Boolean(graphId && binding?.dataSheetId
      && prismSourceModel.resolveUniqueSheet(document.sheets?.graphs, id => String(id) === String(graphId))
      && prismSourceModel.resolveUniqueSheet(document.sheets?.data, id => String(id) === String(binding.dataSheetId)));
  }

  async function sourceTableIdentity(zip,document,binding){
    const tableName=`data/sheets/${binding.dataSheetId}/sheet.json`;
    const tableSheet=parseJson(await memberBytes(zip,tableName),tableName);
    const index=await archiveSourceIndex(zip,document);
    const table=prismSourceModel.resolveEditableSourceTable(index,binding);
    if(!table||!prismSourceModel.resolveUniqueSheet(document.sheets?.data,id=>String(id)===String(binding.dataSheetId))
      ||String(tableSheet.uid||'')!==String(binding.dataSheetId)
      ||String(tableSheet.table?.uid||'')!==String(binding.tableId)
      ||!equalIds(tableSheet.table?.dataSets,binding.datasetIds)
      ||String(tableSheet.table.xDataSet||'')!==String(binding.xDatasetId||'')
      ||String(tableSheet.table.rowTitlesDataSet||'')!==String(binding.rowTitlesDatasetId||'')){
      throw new Error('Prism editable source-table identity no longer matches the imported source.');
    }
    return {tableSheet, document};
  }

  async function graphIdentity(zip, document, binding, graphId) {
    const graphName = `graphs/${graphId}/sheet.json`;
    const graphSheet = parseJson(await memberBytes(zip, graphName), graphName);
    const tableName = `data/sheets/${binding.dataSheetId}/sheet.json`;
    const tableSheet = parseJson(await memberBytes(zip, tableName), tableName);
    if (!hasDeclaredGraphSource(document, binding, graphId)
      || String(graphSheet.uid || '') !== graphId
      || String(tableSheet.uid || '') !== String(binding.dataSheetId)
      || String(tableSheet.table?.uid || '') !== String(binding.tableId)
      || !equalIds(graphSheet.inputDataSets, binding.graphDatasetIds)
      || !equalIds(tableSheet.table?.dataSets, binding.datasetIds)) {
      throw new Error(`Prism graph/table IDs no longer match the imported tab (${graphId}).`);
    }
    const sourceIndex = await archiveSourceIndex(zip, document);
    let transformPlan = null, summaryPlotIndices = null, summaryPlan = null;
    if(sourceIndex && prismSourceModel?.resolveGraphInputs){
      const resolution = prismSourceModel.resolveGraphInputs(sourceIndex, graphId);
      if(resolution.unknownInputIndexes.length){
        throw new Error(`Prism graph inputs are unresolved (${graphId}).`);
      }
      const tableInputIds = new Set([...(binding.datasetIds || []), binding.xDatasetId,
        binding.rowTitlesDatasetId].filter(Boolean).map(String));
      const spansRawTable = resolution.inputs.some(input => {
        if(!input.datasetUid || tableInputIds.has(String(input.datasetUid))) return false;
        const dataset = sourceIndex.datasetsByUid.get(String(input.datasetUid));
        return (dataset?.owners || []).some(owner => !owner.derived
          && String(owner.tableUid) !== String(binding.tableId));
      });
      if (binding.derivedTransform) {
        const binary = await memberBytes(zip, `graphs/${graphId}/data.bin`, BINARY_LIMIT);
        const info = await Shared.prismBinary.inspect(binary, data => (global.pako || globalThis.pako).inflate(data));
        transformPlan = analysisCodec()?.planNativeXTransformGraph(sourceIndex, graphId, info);
        if (!transformPlan || transformPlan.sourceTableUid !== binding.tableId
          || transformPlan.sourceSheetId !== binding.dataSheetId
          || transformPlan.transformAnalysisId !== binding.derivedTransform.analysisId
          || binding.derivedTransform.graphId !== graphId
          || !equalIds(transformPlan.observedSourceDatasetIds, binding.viewDatasetIds)
          || !equalIds(transformPlan.omittedPlotIds, binding.derivedTransform.omittedPlotIds)) {
          throw new Error('Prism transformed graph lineage no longer matches its imported source.');
        }
      }
      if (binding.sourceComputation && Shared.linkedDatasets.isSummaryProjection(binding.sourceProjection)) {
        const binary = await memberBytes(zip,`graphs/${graphId}/data.bin`,BINARY_LIMIT);
        const info = await Shared.prismBinary.inspect(binary,data=>(global.pako||globalThis.pako).inflate(data));
        const plan = summaryPlan = analysisCodec()?.planNativeSummaryXGraph(sourceIndex,graphId,info);
        if (!plan || plan.sourceSheetId !== binding.dataSheetId
          || !equalIds(plan.sourceDatasetIds,binding.viewDatasetIds)) {
          throw new Error('Prism transformed summary graph lineage no longer matches its imported source.');
        }
        const plots = prismSourceModel.resolveGraphPlotOccurrences(sourceIndex,graphId,info);
        const ordered = plots.occurrences.slice().sort((a,b)=>a.dataSetIndex-b.dataSetIndex);
        if (plots.status !== 'complete' || !equalIds(ordered.map(plot=>plot.plotObjectId),binding.graphPlotIds)) {
          throw new Error('Prism transformed summary plot identities differ from the imported graph.');
        }
        summaryPlotIndices = plan.plotIds.map(id=>binding.graphPlotIds.indexOf(String(id)));
        if (summaryPlotIndices.some(index=>index<0)||new Set(summaryPlotIndices).size!==plan.sourceDatasetIds.length) {
          throw new Error('Prism transformed summary observations have ambiguous graph ownership.');
        }
      }
      if(spansRawTable || (resolution.sourceTableOwners.length === 1
        && !resolution.sourceTableOwners.includes(String(binding.tableId)))){
        throw new Error(`Prism graph inputs span a different native source table (${graphId}).`);
      }
    }
    // Graph-associated data can use Prism-derived dataset identifiers. The
    // importer has already proven this graph/table association; require both
    // member identities to remain exact, not raw dataset-ID containment.
    return { graphSheet, tableSheet, sourceIndex, transformPlan, summaryPlan, summaryPlotIndices,
      formatVersion:document.formatVersion,binaryName: `graphs/${graphId}/data.bin` };
  }

  function normalizedTableCell(value) {
    return value == null ? '' : String(value);
  }

  function sourceRowForProjectedIndex(binding, dataRowIndex, originalRowCount) {
    const mappedRows = binding?.sourceCellMap?.dataRows;
    if (!Array.isArray(mappedRows)) return dataRowIndex;
    if (dataRowIndex < mappedRows.length) {
      const sourceRow = mappedRows[dataRowIndex]?.sourceRow;
      if (Number.isSafeInteger(sourceRow) && sourceRow >= 0) return sourceRow;
      throw new Error('The imported table row has no source-cell mapping for Prism save.');
    }
    return originalRowCount + dataRowIndex - mappedRows.length;
  }

  function encodeUtf8(text) {
    return new TextEncoder().encode(String(text));
  }

  function addMemberPatch(patches, patch) {
    const existing = patches.find(item => item.name === patch.name);
    if (!existing) {
      patches.push(patch);
      return true;
    }
    if (!bytesEqual(existing.after, patch.after)) return false;
    const graphIds = new Set([...(existing.graphIds || [existing.graphId]), ...(patch.graphIds || [patch.graphId])]
      .filter(Boolean).map(String));
    existing.graphIds = [...graphIds];
    return true;
  }

  // The source CSV stores row titles, X columns, then Y datasets. The
  // Graphitix projection may hide row titles (and reorder Y series), so
  // projected column positions must never be used as physical CSV offsets.
  // This layout is shared by the column and general table adapters.
  function physicalPrismColumnLayout(table, numberOfColumns, dataFormat = table.dataFormat) {
    const shape = prismSourceModel.describeTableDataFormat(dataFormat);
    // Fixed native formats define physical Y width by roles, not replicatesCount.
    const yWidth = shape.kind === 'raw-replicates' ? Number(table.replicatesCount) : shape.columnRoles.length;
    if (!Number.isInteger(yWidth) || yWidth < 1
      || !Number.isInteger(numberOfColumns) || numberOfColumns < 1 || yWidth > numberOfColumns) {
      throw new Error('Invalid Prism physical table dimensions.');
    }
    const entries = [];
    const starts = new Map();
    let position = 0;
    function add(id, role, width) {
      if (id == null || id === '') return;
      const identity = String(id);
      if (starts.has(identity) || !Number.isInteger(width) || width < 1) {
        throw new Error('Prism physical dataset identity or width is inconsistent.');
      }
      starts.set(identity, position);
      entries.push({ id: identity, role, start: position, width });
      position += width;
    }
    add(table.rowTitlesDataSet, 'row-title', 1);
    add(table.xDataSet, 'x', 1);
    if (!Array.isArray(table.dataSets)) throw new Error('Prism Y datasets are missing.');
    for (const id of table.dataSets) add(id, 'y', yWidth);
    if (position !== numberOfColumns) {
      throw new Error('Prism physical column mapping is inconsistent.');
    }
    return { columns: position, starts, entries, yWidth };
  }

  async function buildColumnTablePatches(zip, binding, tab, identity, graphId, structure=null) {
    const table = identity.tableSheet?.table || {};
    const tableType = String(table.format || binding.tableType || '').toLowerCase();
    const dataFormat = String(table.dataFormat || binding.dataFormat || '').toLowerCase();
    if (binding.sourceProjection || tableType !== 'column' || dataFormat !== 'y_single') {
      return buildMappedTablePatches(zip, binding, tab, identity, graphId, structure);
    }
    const datasetIds = Array.isArray(table.dataSets) ? table.dataSets.map(String) : [];
    const projectedIds = Array.isArray(binding.viewDatasetIds) && binding.viewDatasetIds.length
      ? binding.viewDatasetIds.map(String) : datasetIds;
    const expectedIds = Array.isArray(binding.datasetIds) ? binding.datasetIds.map(String) : [];
    const datasetIndexById = new Map(datasetIds.map((id, index) => [id, index]));
    if (!datasetIds.length || !equalIds(datasetIds, expectedIds)
      || new Set(projectedIds).size !== projectedIds.length
      || projectedIds.some(id => !datasetIndexById.has(id))) {
      throw new Error('Prism column dataset order no longer matches the imported table.');
    }
    const projectedIndexes = projectedIds.map(id => datasetIndexById.get(id));
    const csvName = `data/tables/${binding.tableId}/data.csv`;
    const contentName = `data/tables/${binding.tableId}/content.json`;
    const csvBefore = await memberBytes(zip, csvName, MAX_UNCOMPRESSED_BYTES);
    const csvText = CSV_UTF8.decode(csvBefore);
    const records = parseNativeCsvRecords(csvText, true);
    const contentBefore = await memberBytes(zip, contentName, MAX_JSON_BYTES);
    const content = parseJson(contentBefore, contentName);
    if (!records.length || Number(content.numberOfRows) !== records.length) {
      throw new Error('Prism table row or column metadata does not match its source CSV.');
    }
    // The row-title column is a separate physical dataset, even when it is
    // not shown in the editable Graphitix matrix. Keep its bytes untouched.
    const physical = physicalPrismColumnLayout(table, Number(content.numberOfColumns), dataFormat);
    if (table.xDataSet || physical.entries.filter(entry => entry.role === 'y').length !== datasetIds.length) {
      throw new Error('Prism column storage contains an unexpected dataset role.');
    }
    const physicalIndexes = projectedIds.map(id => physical.starts.get(id));
    const tableData = tab?.payload?.data;
    if (!Array.isArray(tableData) || !Array.isArray(tableData[0])
      || tableData[0].length !== projectedIds.length) {
      throw new Error('The imported table data does not match the Prism column table.');
    }
    const setModels = [];
    for (const datasetId of datasetIds) {
      const name = `data/sets/${datasetId}.json`;
      const bytes = await memberBytes(zip, name, MAX_JSON_BYTES);
      const model = parseJson(bytes, name);
      if (String(model.uid || '') !== datasetId || !Array.isArray(model.replicates)
        || model.replicates.length !== 1) {
        throw new Error(`Prism dataset metadata is not a single numeric column: ${datasetId}.`);
      }
      setModels.push({ name, before: bytes, model });
    }
    for (const record of records) {
      if (record.cells.length > physical.columns) {
        throw new Error('Prism column CSV contains unexpected extra fields.');
      }
    }

    const touchedColumns = new Set();
    const touchedTitles = new Set();
    const writeCell = createNativeCsvCellWriter(records, physical.columns);
    for (let column = 0; column < projectedIds.length; column += 1) {
      const sourceIndex = projectedIndexes[column];
      const title = normalizedTableCell(tableData[0][column]);
      const sourceTitle = normalizedTableCell(setModels[sourceIndex].model.title);
      if (title !== sourceTitle && title !== prismSourceModel.normalizeDisplayText(sourceTitle)) {
        if (typeof tableData[0][column] !== 'string') {
          throw new Error(`Prism dataset title ${column + 1} must remain text.`);
        }
        setModels[sourceIndex].model.title = tableData[0][column];
        touchedTitles.add(sourceIndex);
      }
    }
    const originalRows = records.length;
    let rowCount = originalRows;
    for (let rowIndex = 1; rowIndex < tableData.length; rowIndex += 1) {
      const row = Array.isArray(tableData[rowIndex]) ? tableData[rowIndex] : [];
      if (row.length > projectedIds.length && row.slice(projectedIds.length).some(value => normalizedTableCell(value) !== '')) {
        throw new Error('Prism table edits cannot add or move columns.');
      }
      for (let column = 0; column < projectedIds.length; column += 1) {
        const sourceIndex = projectedIndexes[column];
        const physicalIndex = physicalIndexes[column];
        const sourceRow = sourceRowForProjectedIndex(binding, rowIndex - 1, originalRows);
        if(writeCell(sourceRow, physicalIndex, 0, 1, row[column])){
          touchedColumns.add(sourceIndex);
          rowCount = Math.max(rowCount, sourceRow + 1);
        }
      }
    }
    if (!touchedColumns.size && !touchedTitles.size) return { patches: [], changedDatasetIds: [] };

    const csvAfterText = serializeCsvRecords(records, csvText, csvBefore);
    const patches = [];
    if (touchedColumns.size) {
      patches.push({
        kind: 'table-data', graphId, graphIds: [graphId], tableId: binding.tableId,
        name: csvName, before: csvBefore, after: encodeUtf8(csvAfterText), ranges: []
      });
    }

    if (rowCount !== Number(content.numberOfRows)) {
      content.numberOfRows = rowCount;
      patches.push({ kind: 'table-data', graphId, graphIds: [graphId], tableId: binding.tableId,
        name: contentName, before: contentBefore,
        after: encodeUtf8(`${JSON.stringify(content, null, 4)}\n`), ranges: [] });
    }
    for (const column of new Set([...touchedColumns, ...touchedTitles])) {
      const set = setModels[column];
      if (touchedColumns.has(column)) {
        const physicalIndex = physical.starts.get(datasetIds[column]);
        Object.assign(set.model.replicates[0], nativeReplicateBounds(records, physicalIndex));
      }
      if (!sameStyleValue(parseJson(set.before, set.name), set.model)) {
        patches.push({ kind: 'table-data', graphId, graphIds: [graphId], tableId: binding.tableId,
          name: set.name, before: set.before,
          after: encodeUtf8(`${JSON.stringify(set.model, null, '\t')}\n`), ranges: [] });
      }
    }
    return { patches, changedDatasetIds: [...new Set([...touchedColumns, ...touchedTitles])].map(index => datasetIds[index]) };
  }

  async function buildMappedTablePatches(zip, binding, tab, identity, graphId, structure=null) {
    const table = identity.tableSheet.table;
    const type = String(table.format || '').toLowerCase();
    const entered = Shared.prismDocument.isSummaryWritebackBinding(binding);
    if (!prismSourceModel.supportsEditableSourceFormat(type,table.dataFormat)
      || (entered ? table.dataFormat !== binding.dataFormat || type !== binding.tableType
        : !['y_single', 'y_replicates'].includes(String(table.dataFormat || '')))) {
      throw new Error('This source table needs an inverse data/dependency adapter before its values can be changed.');
    }
    const csvName = `data/tables/${binding.tableId}/data.csv`;
    const contentName = `data/tables/${binding.tableId}/content.json`;
    const csvBefore = await memberBytes(zip, csvName, MAX_UNCOMPRESSED_BYTES);
    const csvText = CSV_UTF8.decode(csvBefore);
    let records = parseNativeCsvRecords(csvText, true);
    const originalRows = records.length;
    const sourceCells = records.map(record => record.cells.slice());
    const contentBefore = await memberBytes(zip, contentName, MAX_JSON_BYTES);
    const content = parseJson(contentBefore, contentName);
    if (Number(content.numberOfRows) !== originalRows || !Number.isInteger(content.numberOfColumns)
      || content.numberOfColumns < 1 || content.numberOfColumns > 10000) throw new Error('Prism table storage is inconsistent.');
    const models = [];
    async function addSet(id, count, role) {
      if (!id) return null;
      const name = `data/sets/${id}.json`;
      const before = await memberBytes(zip, name, MAX_JSON_BYTES);
      const model = parseJson(before, name);
      if (model.uid !== id) throw new Error('Prism dataset identity changed.');
      const descriptors = prismSourceModel.readReplicateMetadata(model, count);
      if (descriptors.some(value => value == null)) {
        throw new Error('Prism replicate metadata does not cover its columns.');
      }
      const replicates = descriptors.map(value => ({ ...value }));
      const start = physical.starts.get(String(id));
      if (start !== models.reduce((sum, item) => sum + item.replicates.length, 0)) {
        throw new Error('Prism physical dataset order no longer matches its source table.');
      }
      const set = { id, name, before, model, replicates, start, role, touched: new Set(), titleChanged: false };
      models.push(set);
      return set;
    }
    const physical = physicalPrismColumnLayout(table, content.numberOfColumns);
    const count = physical.yWidth;
    const rowTitles = await addSet(table.rowTitlesDataSet, 1, 'text');
    const xSet = await addSet(table.xDataSet, 1, 'number');
    const allSeries = [];
    const sourceDatasetIds = table.dataSets.map(String);
    for (const id of sourceDatasetIds) allSeries.push(await addSet(id, count, 'number'));
    const projectedIds = Array.isArray(binding.viewDatasetIds) && binding.viewDatasetIds.length
      ? binding.viewDatasetIds.map(String) : sourceDatasetIds;
    const sourceIndexById = new Map(sourceDatasetIds.map((id, index) => [id, index]));
    if (new Set(projectedIds).size !== projectedIds.length
      || projectedIds.some(id => !sourceIndexById.has(id))) {
      throw new Error('Prism graph view dataset mapping no longer matches its source table.');
    }
    const series = projectedIds.map(id => allSeries[sourceIndexById.get(id)]);
    const columns = physical.columns;
    if(structure){
      if(type!=='grouped'||!binding.sourceProjection||structure.nativeRows.length!==structure.sourceRows.length
        ||structure.metadata.length!==models.length) throw new Error('Invalid grouped physical structure plan.');
      records=structure.sourceRows.map(index=>index===null?{cells:Array(columns).fill(''),raw:null,ending:''}:records[index]);
      if(records.some(record=>!record)) throw new Error('Grouped physical row identity is unavailable.');
    }
    const writeCell = createNativeCsvCellWriter(records, columns);
    if (entered) {
      const format=prismSourceModel.fixedMeanSummaryFormat(table.dataFormat);
      const roles = [...(rowTitles ? ['label'] : []), ...(xSet ? ['x'] : []),
        ...allSeries.flatMap(() => format.columnRoles)];
      const labelProfile = !rowTitles || (rowTitles.id === binding.rowTitlesDatasetId
        && rowTitles.model.format === 'text' && rowTitles.replicates.length === 1
        && prismSourceModel.isFixedSummaryRowLabelMetadata(table.dataFormat,
          rowTitles.replicates[0].valueType, rowTitles.replicates[0].commonAttributes));
      const numericXY = type !== 'xy' || (labelProfile && xSet && xSet.id === binding.xDatasetId
        && table.xDataSetFormat === 'y_single' && xSet.model.format === 'y_single'
        && xSet.replicates.length === 1 && xSet.replicates[0].valueType === 'real'
        && xSet.replicates[0].commonAttributes?.includes('NUMERIC')
        && (xSet.replicates[0].commonAttributes.every(flag => ['NUMERIC', 'NOTCONV'].includes(flag))
          || (rowTitles && prismSourceModel.isLegacySummaryNumericXMask({
            values: sourceCells.map(row => row[xSet.start]), table, dataset: xSet.model,
            replicate: xSet.replicates[0], commonFlags: xSet.replicates[0].commonAttributes,
            documentFormatVersion: identity.document?.formatVersion,
            prismVersion: identity.document?.modifiedBy?.version || identity.document?.createdBy?.version
          }))));
      if (!numericXY || roles.length !== columns
        || allSeries.some(set => set.model.format !== table.dataFormat || set.replicates.some((rep, i) =>
          !prismSourceModel.isFixedMeanRoleMetadata(format.columnRoles[i],rep.valueType,rep.commonAttributes)))) {
        throw new Error('Entered-summary writeback requires unchanged native dataset metadata.');
      }
      Shared.prismDocument.validateFixedSummaryWriteback(binding, tab, roles, originalRows);
      const formattedX = type === 'xy' && !rowTitles && xSet.replicates[0].cellAttributes?.some(
        cell => cell.attributes?.includes('SCI_NOTATION'));
      if (formattedX && (!binding.sourceTableOnly || !prismSourceModel.isUnlabelledSummaryFormattedX({
        values: sourceCells.map(row => row[xSet.start]), table, dataset: xSet.model,
        replicate: xSet.replicates[0], documentFormatVersion: identity.document?.formatVersion,
        prismVersion: identity.document?.modifiedBy?.version || identity.document?.createdBy?.version
      }))) throw new Error('Unqualified native summary X formatting.');
      if (type === 'xy' && (rowTitles || formattedX)) {
        const source = tab.linkedSourceData;
        const immutableSets = rowTitles ? [rowTitles, xSet] : [xSet];
        if (immutableSets.some(set => source[0][set.start] !== binding.sourceHeader?.[set.start]
          || sourceCells.some((cells, row) => normalizedTableCell(cells[set.start])
            !== normalizedTableCell(source[row + 1][set.start])))) {
          throw new Error(rowTitles ? 'Labelled entered-summary writeback requires unchanged row labels and X values.'
            : 'Formatted entered-summary writeback requires unchanged X values.');
        }
      }
    }
    if (records.some(row => row.cells.length > columns)) throw new Error('Prism physical column mapping is inconsistent.');
    const data = tab.payload.data;
    if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('Prism table data is unavailable.');
    function title(set, value, fallback = '') {
      if (!set || value == null) return;
      if (typeof value !== 'string') throw new Error('Prism dataset titles must be text.');
      const sourceTitle = String(set.model.title || fallback);
      if (value !== sourceTitle && value !== prismSourceModel.normalizeDisplayText(sourceTitle)) {
        set.model.title = value;
        set.titleChanged = true;
      }
    }
    function value(set, replicate, sourceRow, raw) {
      if (!set) {
        if (normalizedTableCell(raw) !== '') throw new Error('This label/expected column has no corresponding Prism dataset.');
        return;
      }
      if(writeCell(sourceRow, set.start, replicate, set.replicates.length, raw, set.role)){
        set.touched.add(replicate);
      }
    }
    const row = index => Array.isArray(data[index]) ? data[index] : [];
    let expectedColumns;
    if (binding.sourceProjection && Array.isArray(tab.linkedSourceData)) {
      const source = tab.linkedSourceData;
      if (!source.length || source.some(values => !Array.isArray(values) || values.length !== columns)) {
        throw new Error('Canonical Prism source columns no longer match their native datasets.');
      }
      const projection = tab.dataBindings?.[0]?.projection || binding.sourceProjection;
      Shared.prismDocument.validateSourceViewCells(binding,tab);
      const requestedRows = structure?structure.nativeRows.length:source.length - 1;
      for (const set of models) {
        const baselineTitle = binding.sourceHeader?.[set.start];
        if (baselineTitle != null ? source[0][set.start] !== baselineTitle : set.id !== binding.rowTitlesDatasetId) {
          title(set, source[0][set.start]);
        }
        for (let rep = 0; rep < set.replicates.length; rep++) {
          for (let sourceRow = 0; sourceRow < requestedRows; sourceRow++) {
            value(set, rep, sourceRow, structure?structure.nativeRows[sourceRow].cells[set.start+rep]:source[sourceRow + 1][set.start + rep]);
          }
          if (structure||requestedRows !== originalRows) set.touched.add(rep);
        }
      }
      while (records.length < requestedRows) records.push({ cells: Array(columns).fill(''), raw: null, ending: '' });
      records.splice(requestedRows);
      expectedColumns = Math.max(0, ...projection.cells.map(cells => cells.length));
    } else if (binding.sourceProjection) {
      const projection = binding.sourceProjection;
      if (projection.version !== 1 || projection.width !== columns || !Array.isArray(projection.cells)) {
        throw new Error('Prism source projection no longer matches the native table.');
      }
      expectedColumns = Math.max(0, ...projection.cells.map(cells => cells.length));
      projection.cells.forEach((cells, viewRow) => cells.forEach((index, viewCol) => {
        const requested = row(viewRow)[viewCol] ?? '';
        if (index === null) {
          if (normalizedTableCell(requested) !== normalizedTableCell(projection.local[viewRow][viewCol])) {
            throw new Error('A graph-local column has no corresponding native Prism dataset.');
          }
          return;
        }
        const sourceRow = Math.floor(index / columns), sourceCol = index % columns;
        const set = models.find(item => sourceCol >= item.start && sourceCol < item.start + item.replicates.length);
        if (!Number.isSafeInteger(index) || index < 0 || !set || sourceRow > originalRows) {
          throw new Error('Invalid Prism source-cell projection.');
        }
        if (sourceRow === 0) title(set, requested);
        else value(set, sourceCol - set.start, sourceRow - 1, requested);
      }));
      if (data.slice(projection.cells.length).some(cells => cells.some(cell => normalizedTableCell(cell) !== ''))) {
        throw new Error('New observations need an extended native Prism source projection.');
      }
    } else if (type === 'xy') {
      const projection = tab.payload.config?.prismGraphPresentation;
      const categorical = binding.component === 'box';
      const prefix = categorical ? (rowTitles ? 2 : 1) : (binding.component === 'scatter' ? 2 : 1);
      if (categorical && (!projection || projection.version !== 1 || projection.kind !== 'xy-row-means'
        || projection.xColumn !== prefix - 1
        || JSON.stringify(projection.seriesColumns) !== JSON.stringify(series.map((_, group) =>
          Array.from({ length: count }, (_, rep) => prefix + group * count + rep))))) {
        throw new Error('Prism categorical XY storage projection does not match its source datasets.');
      }
      expectedColumns = prefix + series.length * count;
      title(xSet, row(0)[prefix - 1], 'X');
      series.forEach((set, index) => {
        const header = row(0)[prefix + index * count];
        title(set, count > 1 && binding.component === 'line' ? String(header ?? '').replace(/ Rep 1$/, '') : header);
        if (categorical) for (let rep = 1; rep < count; rep++) {
          const title = row(0)[prefix + index * count + rep];
          const sourceTitle = JSON.parse(UTF8.decode(set.before)).title;
          if (title !== `${header} Rep ${rep + 1}` && title !== `${sourceTitle} Rep ${rep + 1}`) {
            throw new Error('Prism replicate columns do not have independent dataset titles.');
          }
        }
      });
      for (let index = 0; index < Math.max(originalRows, data.length - 1); index += 1) {
        const sourceRow = sourceRowForProjectedIndex(binding, index, originalRows);
        if (prefix === 2) value(rowTitles, 0, sourceRow, row(index + 1)[0]);
        value(xSet, 0, sourceRow, row(index + 1)[prefix - 1]);
        series.forEach((set, group) => { for (let rep = 0; rep < count; rep += 1) value(set, rep, sourceRow, row(index + 1)[prefix + group * count + rep]); });
      }
    } else if (type === 'parts_of_whole') {
      if (data.slice(originalRows + 1).some(values => Array.isArray(values) && values.some(cell => normalizedTableCell(cell) !== ''))) {
        throw new Error('Adding Pie categories requires extending the native Prism slice structure.');
      }
      expectedColumns = 1 + Math.max(2, series.length);
      title(rowTitles, row(0)[0], 'Category');
      series.forEach((set, index) => title(set, row(0)[index + 1]));
      for (let index = 0; index < Math.max(originalRows, data.length - 1); index += 1) {
        const sourceRow = sourceRowForProjectedIndex(binding, index, originalRows);
        value(rowTitles, 0, sourceRow, row(index + 1)[0]);
        series.forEach((set, group) => value(set, 0, sourceRow, row(index + 1)[group + 1]));
        if (series.length < 2) value(null, 0, index, row(index + 1)[2]);
      }
    } else if (type === 'grouped') {
      const activeRows = Array.isArray(binding.sourceCellMap?.conditionRows)
        ? binding.sourceCellMap.conditionRows.slice()
        : Array.from({ length: originalRows }, (_, index) => index).filter(index =>
          series.some(set => set.replicates.some((_, rep) => normalizedTableCell(records[index].cells[set.start + rep]) !== '')));
      const grouped = activeRows.length > 1;
      const headerRows = grouped ? 2 : 1;
      const rowForReplicate = new Map();
      const mappedDataRows = binding.sourceCellMap?.dataRows;
      if (Array.isArray(mappedDataRows)) {
        mappedDataRows.forEach((mapped, dataIndex) => {
          if (Number.isSafeInteger(mapped?.replicateIndex) && mapped.replicateIndex >= 0) {
            rowForReplicate.set(mapped.replicateIndex, dataIndex + headerRows);
          }
        });
      } else {
        for (let replicate = 0; replicate < count; replicate += 1) rowForReplicate.set(replicate, replicate + headerRows);
      }
      expectedColumns = series.length * (grouped ? activeRows.length : 1);
      series.forEach((set, group) => {
        title(set, row(0)[group * (grouped ? activeRows.length : 1)]);
        activeRows.forEach((sourceRow, condition) => {
          const column = grouped ? group * activeRows.length + condition : group;
          if (grouped && rowTitles) value(rowTitles, 0, sourceRow, row(1)[column]);
          for (let rep = 0; rep < count; rep += 1) {
            const dataRow = rowForReplicate.get(rep);
            value(set, rep, sourceRow, dataRow == null ? '' : row(dataRow)[column]);
          }
        });
      });
      if (data.slice(count + (grouped ? 2 : 1)).some(values => Array.isArray(values) && values.some(cell => normalizedTableCell(cell) !== ''))) {
        throw new Error('Adding grouped replicates requires extending the Prism dataset structure.');
      }
    } else {
      expectedColumns = series.length;
      series.forEach((set, group) => title(set, row(0)[group]));
      const mappedDataRows = binding.sourceCellMap?.dataRows;
      if (Array.isArray(mappedDataRows)) {
        mappedDataRows.forEach((mapped, dataIndex) => {
          if (!Number.isSafeInteger(mapped?.sourceRow) || !Number.isSafeInteger(mapped?.replicateIndex)) {
            throw new Error('The imported replicate row has no source-cell mapping for Prism save.');
          }
          series.forEach((set, group) => value(set, mapped.replicateIndex, mapped.sourceRow,
            row(dataIndex + 1)[group]));
        });
      } else {
        series.forEach((set, group) => {
          for (let rep = 0; rep < count; rep += 1) for (let index = 0; index < originalRows; index += 1) {
            value(set, rep, index, row(1 + rep * originalRows + index)[group]);
          }
        });
      }
      const representedRows = Array.isArray(mappedDataRows) ? mappedDataRows.length : count * originalRows;
      if (data.slice(1 + representedRows).some(values => Array.isArray(values) && values.some(cell => normalizedTableCell(cell) !== ''))) {
        throw new Error('Adding flattened replicates requires extending the Prism dataset structure.');
      }
    }
    if (data.some(values => Array.isArray(values) && values.slice(expectedColumns).some(cell => normalizedTableCell(cell) !== ''))) {
      throw new Error('Prism table edits cannot add or move source dataset columns.');
    }
    if(structure&&!sameStyleValue(records.map(record=>record.cells),structure.nativeRows.map(record=>record.cells))){
      throw new Error('Grouped physical source differs from its verified structure plan.');
    }
    if (!models.some(set => set.touched.size || set.titleChanged)) return { patches: [], changedDatasetIds: [] };
    const patches = [];
    const patch = (name, before, after) => patches.push({ kind: 'table-data', graphId, graphIds: [graphId], tableId: binding.tableId,
      name, before, after: encodeUtf8(after), ranges: [] });
    if (models.some(set => set.touched.size)) {
      const after = serializeCsvRecords(records, csvText, csvBefore);
      patch(csvName, csvBefore, after);
    }
    if (records.length !== originalRows) {
      content.numberOfRows = records.length;
      patch(contentName, contentBefore, `${JSON.stringify(content, null, 4)}\n`);
    }
    const changedSets = models.filter(set => set.touched.size || set.titleChanged);
    for (const set of changedSets) {
      if(structure){
        const effect=structure.metadata.find(item=>item.name===set.name);
        if(!effect||!bytesEqual(effect.before,set.before)) throw new Error('Grouped physical dataset baseline changed.');
        const planned=prismSourceModel.readReplicateMetadata(effect.dataset,set.replicates.length);
        if(planned.some((rep,index)=>{
          const bounds=nativeReplicateBounds(records,set.start+index);
          return !rep||rep.firstRow!==bounds.firstRow||rep.lastRow!==bounds.lastRow;
        })) throw new Error('Grouped physical replicate bounds differ from the verified plan.');
        set.model=effect.dataset;
      }else if (set.touched.size) {
        for (const rep of set.touched) {
          Object.assign(set.replicates[rep], nativeReplicateBounds(records, set.start + rep));
        }
        // Preserve compact native replicate ranges when their decoded
        // metadata is unchanged. Cell edits do not imply metadata edits.
        const original = prismSourceModel.readReplicateMetadata(set.model, set.replicates.length);
        if (!sameStyleValue(original, set.replicates)) {
          set.model.replicates = set.replicates;
          delete set.model['replicate ranges'];
        }
      }
      if (!sameStyleValue(parseJson(set.before, set.name), set.model)) {
        patch(set.name, set.before, `${JSON.stringify(set.model, null, '\t')}\n`);
      }
    }
    return { patches, changedDatasetIds: changedSets.map(set => set.id) };
  }

  function bytesEqual(left, right) {
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
    return true;
  }

  function concatenate(chunks, length) {
    const output = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (offset !== length) throw new Error('Prism ZIP candidate length calculation failed.');
    return output;
  }

  function patchUint32(bytes, offset, value) {
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
      throw new Error('Prism candidate exceeds the supported ZIP size limit.');
    }
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, true);
  }

  async function encodeZipPayload(bytes, method, Zip) {
    const archive = new Zip();
    archive.file('candidate.bin', bytesOf(bytes), {
      binary: true,
      compression: method === 0 ? 'STORE' : 'DEFLATE',
      compressionOptions: method === 8 ? { level: 6 } : undefined,
      createFolders: false
    });
    const generated = await archive.generateAsync({ type: 'uint8array', compression: 'STORE' });
    const inventory = readZipInventory(generated);
    const entry = inventory.entries[0];
    if (!entry || entry.method !== method) throw new Error('Prism candidate compression method changed.');
    return {
      compressed: generated.subarray(entry.dataOffset, entry.dataEnd),
      crc32: entry.crc32,
      compressedSize: entry.compressedSize,
      uncompressedSize: entry.uncompressedSize
    };
  }

  function permitsAbsentAnalysisTransition(transition){
    if(transition?.allowAbsentResultCache!==true||transition.obsoleteMembers.length!==0) return false;
    // Fully invalidated repeat profiles are explicit, not a general
    // relaxation of cache completeness. Source-only repeats have no
    // analysis member mutation; the canonical CSV is the sole cause.
    if(transition.sourceOnly===true) return transition.sourceDataChanged===false
      &&transition.materializedCachePolicy==='retain'
      &&transition.methodChanged===false&&transition.removesEstimation===false
      &&transition.jsonChanges.length===0&&transition.cacheMembers.length===2
      &&((transition.resultSchema==='analyses/two_sample_tests/results.schema.json'
        &&['UNPAIRED_T_TEST','WELCH_T_TEST','PAIRED_T_TEST','MANN_WHITNEY_TEST'].includes(transition.design)
        &&transition.inputDatasetUids.length===2
        &&transition.retainedResultTableIds.length===(transition.design==='MANN_WHITNEY_TEST'?1:2))
      ||(transition.resultSchema==='analyses/one_way_anova/results.schema.json'
        &&['ORDINARY_ANOVA','FRIEDMAN_TEST','REPEATED_MEASURES_ANOVA','BROWN_FORSYTHE_ANOVA'].includes(transition.design)
        &&transition.inputDatasetUids.length===3&&transition.retainedResultTableIds.length===2));
    return transition.parameterOnly===true
      && !!transition.frequencyGraphId && transition.sourceOnly===false
      && transition.materializedCachePolicy==='remove'
      && transition.resultSchema==='analyses/frequency_distribution/results.schema.json';
  }

  // The qualified band-only native profile has no binary parameter cache.
  // Recheck the exact policy and physical absence at compilation AND ZIP
  // assembly, independently of the recipe planner's member enumeration.
  function validTransitionParameterCachePolicy(t,hasMember){
    const prefix='analyses/'+t.analysisId+'/',member=prefix+'parameters.dt';
    if(t.parameterCachePolicy===undefined||t.parameterCachePolicy==='remove-owned-binary-parameters')
      return t.cacheMembers.includes(member);
    if(t.parameterCachePolicy!=='require-absent-binary-parameters'||hasMember(member)
      ||!t.olsGraphId||t.parameterOnly!==true||t.sourceOnly!==false||t.sourceDataChanged!==false
      ||t.resultSchema!=='analyses/simple_linear_regression/results.schema.json'
      ||t.materializedCachePolicy!=='remove'||t.retainedResultTableIds.length!==2
      ||t.jsonChanges.length!==1||t.obsoleteMembers.length) return false;
    const change=t.jsonChanges[0],origin=change.before?.content?.graph?.regressionLineBands,
      target=change.after?.content?.graph?.regressionLineBands;
    if(change.name!==prefix+'parameters.json'||origin?.type!=='CONFIDENCE'||target?.type!=='CONFIDENCE'
      ||![90,95].includes(origin.level)||![90,95].includes(target.level)||origin.level===target.level) return false;
    const expected=JSON.parse(JSON.stringify(change.before));
    expected.content.graph.regressionLineBands.level=target.level;
    return sameStyleValue(expected,change.after)&&equalIds(t.cacheMembers,[prefix+'results.json',
      ...t.retainedResultTableIds.flatMap(id=>['content.json','data.csv','data.dt'].map(name=>'data/tables/'+id+'/'+name))]);
  }

  function archivePatchOperations(inventory,patches) {
    const byName=new Map(),removed=new Set();
    const names=new Set(inventory.entries.map(entry=>entry.name));
    for(const patch of patches){
      if(!patch?.name||byName.has(patch.name)||!names.has(patch.name)){
        throw new Error('Prism archive patch has a duplicate or missing member.');
      }
      byName.set(patch.name,patch);
      if(patch.kind==='analysis-transition'){
        const t=patch.transition;
        const replace=t?.jsonChanges?.find(item=>item.name===patch.name);
        const remove=[...(t?.cacheMembers||[]),...(t?.obsoleteMembers||[])].includes(patch.name);
        if(!t||t.analysisId!==patch.analysisId||!patch.graphIds?.length
          ||!!replace===remove||remove!==(patch.after===null)
          ||replace&&!bytesEqual(patch.after,encodeUtf8(JSON.stringify(replace.after,null,2)))){
          throw new Error('Invalid owned native analysis transition member.');
        }
        if(remove) removed.add(patch.name);
      }else if(patch.kind==='analysis-result-invalidation'){
        const id=String(patch.analysisId||'');
        if(!id||patch.name!==`analyses/${id}/results.json`||patch.after!==null){
          throw new Error('Prism result-cache removal is not owned by an analysis.');
        }
        removed.add(patch.name);
      }else if(patch.kind==='analysis-parameter-cache-invalidation'){
        const id=String(patch.analysisId||'');
        if(!id||patch.name!==`analyses/${id}/parameters.dt`||patch.after!==null){
          throw new Error('Prism binary parameter-cache removal is not owned by an analysis.');
        }
        removed.add(patch.name);
      }else if(patch.kind==='analysis-materialized-invalidation'){
        const id=String(patch.resultTableId||'');
        if(!id||id===patch.tableId||!['content.json','data.csv','data.dt'].some(
          member=>patch.name===`data/tables/${id}/${member}`)||patch.after!==null){
          throw new Error('Prism materialized result removal has no owned table.');
        }
        removed.add(patch.name);
      }else if(!ArrayBuffer.isView(patch.after) || Object.prototype.toString.call(patch.after) !== '[object Uint8Array]'){
        throw new Error('Prism archive replacement has no encoded bytes.');
      }
    }
    for(const patch of patches){
      if(patch.kind!=='analysis-transition') continue;
      const t=patch.transition;
      // Derive the cache state again from the input ZIP inventory. A
      // fully absent qualified cache needs no deletion operations; a
      // partially populated cache cannot masquerade as an absent one.
      const state=classifyOwnedCacheMembers(t.cacheMembers,name=>names.has(name));
      const absent=state==='absent'&&t.cacheState==='absent'&&permitsAbsentAnalysisTransition(t);
      const complete=state==='complete'&&(t.cacheState===undefined||t.cacheState==='complete');
      const expected=[...t.jsonChanges.map(item=>item.name),...(absent?[]:t.cacheMembers),...t.obsoleteMembers];
      const cause=t.sourceDataCause;
      const csv=cause&&byName.get(cause.dataMember);
      const sourceOnly=t.sourceOnly===true, combined=t.sourceDataChanged===true;
      const sourceCauseValid=(sourceOnly||combined)&&cause&&csv?.kind==='table-data'
        &&csv.tableId===t.sourceTableId&&cause.dataMember==='data/tables/'+t.sourceTableId+'/data.csv'
        &&equalIds(csv.graphIds,patch.graphIds)&&!bytesEqual(csv.before,csv.after)
        &&t.obsoleteMembers.length===0
        &&(!sourceOnly||t.jsonChanges.length===0);
      if((!complete&&!absent)||new Set(expected).size!==expected.length
        ||new Set(t.cacheMembers).size!==t.cacheMembers.length
        ||((sourceOnly||combined)?!sourceCauseValid:!!cause)
        ||(!sourceOnly&&(t.parameterOnly
          ?t.jsonChanges.length!==1||t.obsoleteMembers.length!==0
            ||!expected.includes('analyses/'+patch.analysisId+'/parameters.json')
          :!expected.includes('analyses/'+patch.analysisId+'/sheet.json')))
        ||!t.cacheMembers.includes('analyses/'+patch.analysisId+'/results.json')
        ||!validTransitionParameterCachePolicy(t,name=>names.has(name))
        ||expected.some(name=>byName.get(name)?.transition!==t
          ||byName.get(name)?.kind!=='analysis-transition'
          ||byName.get(name)?.analysisId!==patch.analysisId
          ||!equalIds(byName.get(name)?.graphIds,patch.graphIds))){
        throw new Error('Incomplete owned native analysis transition.');
      }
    }
    for(const name of removed){
      const removal=byName.get(name);
      if(removal.kind==='analysis-transition') continue;
      if(removal.kind==='analysis-materialized-invalidation'){
        const result=byName.get(`analyses/${removal.analysisId}/results.json`);
        if(result?.kind!=='analysis-result-invalidation'||(!result.dataMember && !result.resizeMember)
          ||result.resizeMember!==removal.resizeMember
          ||result.dataMember!==removal.dataMember||result.tableId!==removal.tableId
          ||!equalIds(result.graphIds,removal.graphIds)
          ||!result.resultTableIds?.includes(removal.resultTableId)
          ||!['content.json','data.csv','data.dt'].every(member=>{
            const part=byName.get(`data/tables/${removal.resultTableId}/${member}`);
            return part?.kind==='analysis-materialized-invalidation'&&part.analysisId===removal.analysisId;
          })) {
          throw new Error('Prism materialized result removal requires its complete owned cache transaction.');
        }
        continue;
      }
      const pair=byName.get(`analyses/${removal.analysisId}/parameters.json`);
      if(removal.kind==='analysis-parameter-cache-invalidation'){
        if(pair?.kind!=='analysis-parameters'||pair.analysisId!==removal.analysisId
          ||pair.parameterCachePolicy!=='remove-owned-binary-parameters'
          ||!equalIds(pair.graphIds,removal.graphIds)||!pair.graphIds.length){
          throw new Error('Prism parameter-cache invalidation requires its owned parameter replacement.');
        }
        continue;
      }
      if(Object.hasOwn(removal,'resultTableIds')){
        const ids=removal.resultTableIds;
        if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length
          ||ids.some(id=>!id||id===removal.tableId||!['content.json','data.csv','data.dt'].every(member=>{
            const part=byName.get('data/tables/'+id+'/'+member);
            return part?.kind==='analysis-materialized-invalidation'
              &&part.analysisId===removal.analysisId&&part.resultTableId===id
              &&part.tableId===removal.tableId&&part.dataMember===removal.dataMember
              &&part.sourceEffect===removal.sourceEffect&&equalIds(part.graphIds,removal.graphIds);
          }))){
          throw new Error('Prism result-cache removal requires every declared materialized cache member.');
        }
      }
      const table = removal.dataMember && byName.get(removal.dataMember);
      const parameterCause = pair?.kind === 'analysis-parameters' && pair.analysisId === removal.analysisId
        && pair.graphIds.length && (removal.dataMember
          ? pair.graphIds.every(id=>removal.graphIds.includes(id))
          : equalIds(pair.graphIds,removal.graphIds));
      const toggle=table?.sourceEffect==='single-cell-exclusion-toggle'
        &&removal.sourceEffect===table.sourceEffect&&removal.resultTableIds?.length===2
        &&parseJson(removal.before,removal.name)?.$id==='analyses/frequency_distribution/results.schema.json'
        &&prismSourceModel.classifyNativeSingleColumnExclusionEffect(parseJson(table.before,table.name),parseJson(table.after,table.name));
      const dataCause = table?.kind === 'table-data' && table.tableId === removal.tableId
        && (toggle?table.name==='data/sets/'+toggle.datasetId+'.json':
          !table.sourceEffect&&!removal.sourceEffect&&table.name==='data/tables/'+removal.tableId+'/data.csv')
        && equalIds(table.graphIds, removal.graphIds)
        && !bytesEqual(table.before, table.after);
      const graph = removal.resizeMember && byName.get(removal.resizeMember);
      const resizeCause = graph?.kind==='graph' && graph.component==='hist'
        && equalIds([graph.graphId],removal.graphIds) && graph.name==='graphs/'+graph.graphId+'/data.bin'
        && removal.resultTableIds?.length===2 && !removal.dataMember
        && parseJson(removal.before,removal.name)?.$id==='analyses/frequency_distribution/results.schema.json'
        && graph.edits.some(edit=>Shared.prismDocument.isAxisLengthPath(edit.path) && /x$/i.test(edit.path))
        && !bytesEqual(graph.before,graph.after);
      if ((!parameterCause && !dataCause && !resizeCause) || (pair && !parameterCause)
        || (removal.dataMember && !dataCause)) {
        throw new Error('Prism result-cache invalidation requires its owned parameter or source-data replacement.');
      }
    }
    for(const patch of patches){
      if(patch.kind!=='analysis-parameters') continue;
      const prefix='analyses/'+patch.analysisId+'/';
      const cacheMembers=parameterResultCacheMembers(patch.analysisId,patch.parameterCachePolicy);
      const repeat=patch.correlationRepeat;
      const state=cacheMembers?classifyParameterCacheMembers(cacheMembers,name=>names.has(name),!!repeat):'incomplete';
      const absent=state==='absent'&&patch.resultCacheState==='absent'
        &&patch.parameterCachePolicy==='remove-owned-binary-parameters';
      const complete=state==='complete'&&patch.resultCacheState==='present'
        &&cacheMembers.every(name=>removed.has(name));
      const ids=repeat?.retainedResultTableIds;
      const origin=repeat&&analysisCodec().decodeCorrelationRecipe(parseJson(patch.before,patch.name));
      const repeatSource=repeat&&byName.get('data/tables/'+repeat.sourceTableId+'/data.csv');
      const partial=state==='result-only-absent'&&patch.resultCacheState==='result-only-absent'
        &&patch.parameterCachePolicy==='remove-owned-binary-parameters'
        &&origin?.confidenceLevel===95&&origin.method===patch.expected?.method
        &&(repeatSource?.kind==='table-data'
          ? patch.expected.confidenceLevel===0.99&&equalIds(repeatSource.graphIds,patch.graphIds)
            &&!bytesEqual(repeatSource.before,repeatSource.after)
          : !repeatSource&&patch.expected.confidenceLevel===0.9)
        &&repeat.sourceTableId&&Array.isArray(ids)&&ids.length===(origin.method==='spearman'?5:4)
        &&new Set(ids).size===ids.length&&ids.every(id=>id&&id!==repeat.sourceTableId
          &&['content.json','data.csv','data.dt'].every(member=>{
            const name='data/tables/'+id+'/'+member;return names.has(name)&&!byName.has(name);
          }))
        &&removed.has(cacheMembers[1]);
      if(patch.name!==prefix+'parameters.json'||(!absent&&!complete&&!partial)){
        throw new Error('Prism analysis parameter replacement requires its cache invalidation.');
      }
    }
    return {byName,removed};
  }

  async function buildRawCandidate(inventory, patches, Zip) {
    const source = inventory.bytes;
    const {byName:patchByName,removed}=archivePatchOperations(inventory,patches);
    const encoded = new Map();
    for (const patch of patches) {
      const sourceEntry = inventory.entries.find(entry => entry.name === patch.name);
      if (!sourceEntry) throw new Error(`Prism patch target is missing: ${patch.name}.`);
      if(!removed.has(patch.name)) encoded.set(patch.name, await encodeZipPayload(patch.after, sourceEntry.method, Zip));
    }

    const locals = inventory.entries.slice().sort((left, right) => left.localOffset - right.localOffset);
    const localChunks = [];
    const newLocalOffsets = new Map();
    let sourceCursor = 0;
    let outputLength = 0;
    for (const entry of locals) {
      const gap = source.subarray(sourceCursor, entry.localOffset);
      localChunks.push(gap);
      outputLength += gap.byteLength;
      if(removed.has(entry.name)){sourceCursor=entry.localRecordEnd;continue;}
      newLocalOffsets.set(entry.name, outputLength);
      const patch = patchByName.get(entry.name);
      if (!patch) {
        const originalRecord = source.subarray(entry.localOffset, entry.localRecordEnd);
        localChunks.push(originalRecord);
        outputLength += originalRecord.byteLength;
      } else {
        const values = encoded.get(entry.name);
        const header = new Uint8Array(source.subarray(entry.localOffset, entry.dataOffset));
        const descriptor = entry.descriptorLength
          ? new Uint8Array(source.subarray(entry.dataEnd, entry.localRecordEnd))
          : null;
        if (!entry.descriptorLength) {
          patchUint32(header, 14, values.crc32);
          patchUint32(header, 18, values.compressedSize);
          patchUint32(header, 22, values.uncompressedSize);
        } else {
          const descriptorValueOffset = entry.descriptorHasSignature ? 4 : 0;
          patchUint32(descriptor, descriptorValueOffset, values.crc32);
          patchUint32(descriptor, descriptorValueOffset + 4, values.compressedSize);
          patchUint32(descriptor, descriptorValueOffset + 8, values.uncompressedSize);
        }
        if (entry.localZip64Offset != null) {
          const relativeOffset = entry.localZip64Offset - entry.localOffset;
          patchUint32(header, relativeOffset, values.uncompressedSize);
          patchUint32(header, relativeOffset + 4, 0);
          patchUint32(header, relativeOffset + 8, values.compressedSize);
          patchUint32(header, relativeOffset + 12, 0);
        }
        localChunks.push(header, values.compressed);
        if (descriptor) localChunks.push(descriptor);
        outputLength += header.byteLength + values.compressed.byteLength + (descriptor?.byteLength || 0);
      }
      sourceCursor = entry.localRecordEnd;
    }
    const beforeCentral = source.subarray(sourceCursor, inventory.centralOffset);
    localChunks.push(beforeCentral);
    outputLength += beforeCentral.byteLength;
    const newCentralOffset = outputLength;

    const centralChunks = [];
    let centralOutputLength = 0;
    for (const entry of inventory.entries) {
      if(removed.has(entry.name)) continue;
      const start = entry.centralRecordStart;
      const central = new Uint8Array(source.subarray(start, start + entry.centralRecordLength));
      patchUint32(central, 42, newLocalOffsets.get(entry.name));
      const patch = patchByName.get(entry.name);
      if (patch) {
        const values = encoded.get(entry.name);
        patchUint32(central, 16, values.crc32);
        patchUint32(central, 20, values.compressedSize);
        patchUint32(central, 24, values.uncompressedSize);
      }
      centralChunks.push(central);
      centralOutputLength += central.byteLength;
    }
    const originalEocd = source.subarray(inventory.eocdOffset);
    const eocd = new Uint8Array(originalEocd);
    if(removed.size){
      const counts=new DataView(eocd.buffer,eocd.byteOffset,eocd.byteLength);
      const count=inventory.entries.length-removed.size;
      counts.setUint16(8,count,true);counts.setUint16(10,count,true);
    }
    patchUint32(eocd, 12, centralOutputLength);
    patchUint32(eocd, 16, newCentralOffset);
    return concatenate([...localChunks, ...centralChunks, eocd],
      outputLength + centralOutputLength + eocd.byteLength);
  }

  function assertPreservedZipMetadata(before, after, patches) {
    const {byName,removed}=archivePatchOperations(before,patches);
    const patchedNames=new Set(byName.keys());
    const remaining=before.entries.filter(entry=>!removed.has(entry.name));
    if (remaining.length !== after.entries.length
      || remaining.some((entry, index) => {
        const candidate = after.entries[index];
        return !candidate || candidate.name !== entry.name || candidate.flags !== entry.flags
          || candidate.method !== entry.method || candidate.localHeaderLength !== entry.localHeaderLength
          || candidate.centralRecordLength !== entry.centralRecordLength
          || candidate.descriptorLength !== entry.descriptorLength
          || candidate.descriptorHasSignature !== entry.descriptorHasSignature;
      })) {
      throw new Error('Prism candidate changed ZIP member identity or metadata framing.');
    }
    // The preceding framing check proves the same ordered member identities.
    // Avoid a quadratic search through the inventory for large projects.
    for (const [index,entry] of remaining.entries()) {
      const next = after.entries[index];
      const originalLocal = new Uint8Array(before.bytes.subarray(entry.localOffset, entry.dataOffset));
      const nextLocal = new Uint8Array(after.bytes.subarray(next.localOffset, next.dataOffset));
      const originalCentral = new Uint8Array(before.bytes.subarray(
        entry.centralRecordStart, entry.centralRecordStart + entry.centralRecordLength
      ));
      const nextCentral = new Uint8Array(after.bytes.subarray(
        next.centralRecordStart, next.centralRecordStart + next.centralRecordLength
      ));
      if (patchedNames.has(entry.name)) {
        [14, 18, 22].forEach(offset => originalLocal.fill(0, offset, offset + 4));
        [14, 18, 22].forEach(offset => nextLocal.fill(0, offset, offset + 4));
        if (entry.localZip64Offset != null) {
          const relativeOffset = entry.localZip64Offset - entry.localOffset;
          [relativeOffset, relativeOffset + 4, relativeOffset + 8, relativeOffset + 12].forEach(offset => {
            originalLocal.fill(0, offset, offset + 4);
            nextLocal.fill(0, offset, offset + 4);
          });
        }
        [16, 20, 24].forEach(offset => originalCentral.fill(0, offset, offset + 4));
        [16, 20, 24].forEach(offset => nextCentral.fill(0, offset, offset + 4));
      }
      originalCentral.fill(0, 42, 46);
      nextCentral.fill(0, 42, 46);
      if (!bytesEqual(originalLocal, nextLocal) || !bytesEqual(originalCentral, nextCentral)) {
        throw new Error(`Prism candidate changed source ZIP metadata: ${entry.name}.`);
      }
      if(!patchedNames.has(entry.name)&&!bytesEqual(
        before.bytes.subarray(entry.localOffset,entry.localRecordEnd),
        after.bytes.subarray(next.localOffset,next.localRecordEnd))){
        throw new Error(`Prism candidate changed an untouched local ZIP record: ${entry.name}.`);
      }
      if (entry.descriptorLength && patchedNames.has(entry.name)) {
        const oldDescriptor = before.bytes.subarray(entry.dataEnd, entry.localRecordEnd);
        const newDescriptor = after.bytes.subarray(next.dataEnd, next.localRecordEnd);
        const patchFields = entry.descriptorHasSignature ? 4 : 0;
        const oldNormalized = new Uint8Array(oldDescriptor);
        const newNormalized = new Uint8Array(newDescriptor);
        [patchFields, patchFields + 4, patchFields + 8].forEach(offset => {
          oldNormalized.fill(0, offset, offset + 4);
          newNormalized.fill(0, offset, offset + 4);
        });
        if (!bytesEqual(oldNormalized, newNormalized)) {
          throw new Error(`Prism candidate changed ZIP data-descriptor metadata: ${entry.name}.`);
        }
      }
    }
  }

  function ensureOnlyPatchRanges(before, after, ranges) {
    // Ranges use the input coordinates of this codec stage. Several text
    // replacements may resize independently, even when their total delta is 0.
    const resized = ranges.filter(range => Number.isSafeInteger(range.beforeLength)
      || Number.isSafeInteger(range.afterLength)).sort((a, b) => a.offset - b.offset);
    let previousEnd = 0;
    let delta = 0;
    for (const range of resized) {
      if (![range.offset, range.beforeLength, range.afterLength].every(Number.isSafeInteger)
        || range.offset < previousEnd || range.beforeLength < 0 || range.afterLength < 0
        || range.offset + range.beforeLength > before.length) {
        throw new Error('Prism writer produced an invalid variable-size record range.');
      }
      previousEnd = range.offset + range.beforeLength;
      delta += range.afterLength - range.beforeLength;
    }
    if (before.length + delta !== after.length) throw new Error('Prism graph size disagrees with its located records.');
    const allowed = new Uint8Array(before.length);
    for (const range of ranges) {
      if (resized.includes(range)) continue;
      if (!Number.isSafeInteger(range.offset) || !Number.isSafeInteger(range.length)
        || range.offset < 0 || range.length < 0 || range.offset + range.length > before.length) {
        throw new Error('Prism writer produced an invalid byte range.');
      }
      allowed.fill(1, range.offset, range.offset + range.length);
    }
    let start = 0;
    let shift = 0;
    for (const range of [...resized, { offset: before.length, beforeLength: 0, afterLength: 0 }]) {
      for (let index = start; index < range.offset; index += 1) {
        if (!allowed[index] && before[index] !== after[index + shift]) {
          throw new Error('Prism writer changed bytes outside its located fields.');
        }
      }
      start = range.offset + range.beforeLength;
      shift += range.afterLength - range.beforeLength;
    }
  }

  async function readGraphBaselineBytes(entry, options, cache) {
    const binding = entry.binding;
    const graphId = String(binding?.graphId || '');
    if (!graphId) return null;
    let baseline = cache.get(graphId);
    if (!baseline) {
      try {
        const bytes = options.transport ? options.transport.readGraph(graphId)
          : await (async () => {
            const identity = await graphIdentity(options.zip, options.document, binding, graphId);
            return memberBytes(options.zip, identity.binaryName, BINARY_LIMIT);
          })();
        const hash = await Shared.prismDocument.sha256(bytes);
        const expectedHash = String(binding.savebackProof?.prismGraphBinaryHash || '').toLowerCase();
        if (!expectedHash || hash !== expectedHash) return null;
        baseline = { bytes, hash };
        cache.set(graphId, baseline);
      } catch (_error) {
        return null;
      }
    }
    return baseline.bytes;
  }

  async function readGraphNumericBaseline(entry, path, options, cache) {
    const binding = entry.binding;
    const bytes = await readGraphBaselineBytes(entry, options, cache);
    if (!bytes) return { found: false };
    const field = Shared.prismDocument.classifyPrismWritePath(path);
    if (field?.scope !== 'graph' || typeof Shared.prismCodec[field.baselineReader] !== 'function') {
      return { found: false };
    }
    if(field.writer==='patchCategoricalSeparators'){
      const context=await graphSeriesStyleContext(entry,options,cache);
      return context ? Shared.prismCodec[field.baselineReader](context.bytes,path,context.styleOptions) : {found:false};
    }
    return Shared.prismCodec[field.baselineReader](bytes, path, {
      component: binding.component, fontTable: options.fontTable,
      sourceFormat: binding.sourceFormat, formatVersion: options.document?.formatVersion
    });
  }

  async function graphSeriesStyleContext(entry, options, cache) {
    const binding = entry.binding;
    const bytes = await readGraphBaselineBytes(entry, options, cache);
    if (!bytes) return null;
    const cached = cache.get(String(binding.graphId));
    if (!cached.styleOptions) {
      if (options.transport) cached.styleOptions = await pzfxGraphStyleOptions(options.transport, entry);
      else {
        const identity = await graphIdentity(options.zip, options.document, binding, binding.graphId);
        cached.styleOptions = await graphStyleOptions(options.zip, identity, entry);
      }
    }
    return { bytes, styleOptions: cached.styleOptions };
  }

  function categoricalGraphStyleOptions(entry, tableFormat) {
    const payload = entry.tab.payload;
    const presentation = { data: payload?.data, exclusions: payload?.exclusions, config: payload?.config };
    if (entry.binding.component !== 'box') return { groupedConditionCount: 1 };
    if (tableFormat === 'column') return { groupedConditionCount: 1, columnPresentation: presentation };
    if (tableFormat !== 'grouped') return { groupedConditionCount: 1 };
    return {
      groupedPresentation: presentation,
      // Graphitix projects one column per group/condition; observations run
      // down the rows. This control counts conditions, not observations.
      groupedConditionCount: payload?.config?.tableFormat === 'grouped'
        ? payload.config.grouped?.replicatesPerGroup : 1
    };
  }

  // Typed XY blocks have their own role-qualified header coordinates. Do
  // not reuse raw replicate positions for aliases in either transport.
  function xySeriesHeader(entry, index, replicateCount) {
    const payload = entry.tab.payload;
    if (payload?.config?.inputData) {
      const reader = Shared.summaryData.createSourceReader(payload.config.inputData, payload.data[0]?.length);
      return payload.data[0]?.[reader.blocks[index]?.firstColumn];
    }
    const header = payload?.data?.[0]?.[(entry.binding.component === 'scatter' ? 2 : 1) + index * replicateCount];
    return typeof header === 'string' && replicateCount > 1 && entry.binding.component === 'line'
      ? header.replace(/ Rep 1$/, '') : header;
  }

  function scatterGroupLabelsFollowXYSource(entry, styleOptions) {
    const binding = entry.binding;
    const payload = entry.tab.payload;
    const config = payload?.config;
    const current = config?.groupLabels;
    const sourceCount = styleOptions?.sourceDatasetIds?.length;
    if(binding.component !== 'scatter' || binding.tableType !== 'xy' || config?.inputData
      || !Array.isArray(config?.prismDatasetIds) || !Array.isArray(current)
      || !Array.isArray(styleOptions?.sourceDatasetIds) || !Array.isArray(styleOptions?.seriesLabels)
      || !Array.isArray(payload?.data?.[0]) || !Number.isInteger(sourceCount) || sourceCount < 1
      || config.prismDatasetIds.length !== sourceCount || current.length !== sourceCount
      || styleOptions.seriesLabels.length < sourceCount || !Array.isArray(styleOptions.renamedLabels)
      || styleOptions.renamedLabels.length < 1) return false;
    if(config.prismDatasetIds.some((id, index) => String(id) !== String(styleOptions.sourceDatasetIds[index]))) return false;
    const headerOffset = 2;
    const headerCount = payload.data[0].length - headerOffset;
    if(headerCount < sourceCount || headerCount % sourceCount !== 0) return false;
    const replicates = headerCount / sourceCount;
    const labels = styleOptions.seriesLabels.slice(0, sourceCount).map(item => String(item.label || '').trim());
    const nextHeaders = Array.from({length: sourceCount}, (_, index) =>
      String(xySeriesHeader(entry, index, replicates) || '').trim());
    const sameLabels = (left, right) => left.length === right.length
      && left.every((label, index) => typeof label === 'string' && label.trim() === right[index]);
    return labels.every(Boolean) && sameLabels(current, nextHeaders);
  }

  // Ordinary summary Scatter/Line series are keyed by typed block
  // position, not by the editable dataset display label.
  function summaryGroupIndices(entry,seriesIndices){
    const payload=entry.tab.payload,binding=entry.binding;
    if(!['scatter','line'].includes(binding.component)
      || !Shared.linkedDatasets?.isSummaryProjection(binding.sourceProjection)) return null;
    const reader=Shared.summaryData.createSourceReader(payload.config.inputData,payload.data[0]?.length);
    if(!reader||reader.blocks.length!==seriesIndices.length
      || seriesIndices.some(index=>!Number.isInteger(index)||index<0)
      || new Set(seriesIndices).size!==seriesIndices.length) return null;
    return seriesIndices.slice();
  }

  // Raw XY style slots follow physical response groups. Bind each visible
  // source to its native graph target through the retained dataset and plot
  // identities; never infer the relation from labels or array position.
  function rawXYGroupTargets(entry,seriesIndices,sourceIds){
    const binding=entry.binding,config=entry.tab.payload?.config||{};
    if(!['line','scatter'].includes(binding.component)||binding.tableType!=='xy'
      ||config.inputData||Shared.linkedDatasets?.isSummaryProjection(binding.sourceProjection)) return null;
    const records=Shared.datasetPresentation?.normalize(config.prismDatasetPresentation);
    const datasetIds=config.prismDatasetIds;
    if(!records||!Array.isArray(datasetIds)||records.length!==datasetIds.length
      ||!Array.isArray(sourceIds)||sourceIds.length!==seriesIndices.length
      ||records.some((record,index)=>record.role!=='dataset-series'||record.order!==index
        ||record.sourceId==null||String(record.sourceId)!==String(datasetIds[index])
        ||record.plotObjectId==null)
      ||new Set(records.map(record=>record.sourceId)).size!==records.length
      ||new Set(records.map(record=>record.plotObjectId)).size!==records.length
      ||new Set(sourceIds.map(String)).size!==sourceIds.length
      ||new Set(seriesIndices).size!==seriesIndices.length) return null;
    const bySource=new Map(records.map(record=>[record.sourceId,record]));
    const targets=[];
    for(let sourceIndex=0;sourceIndex<sourceIds.length;sourceIndex+=1){
      const sourceId=String(sourceIds[sourceIndex]);
      const record=bySource.get(sourceId),nativeIndex=seriesIndices[sourceIndex];
      if(!record||!Number.isInteger(nativeIndex)||nativeIndex<0) return null;
      targets.push({groupIndex:record.order,sourceIndex,nativeIndex,sourceId,
        plotObjectId:record.plotObjectId});
    }
    return targets;
  }

  async function pzfxGraphStyleOptions(transport, entry) {
    const binding = entry.binding;
    const graphOuter = Shared.prismBinary.parseOuter(transport.readGraph(binding.graphId));
    const fontTable = { fonts: Shared.prismBinary.templateFontDirectory(graphOuter) };
    const table = transport.table(binding.tableId);
    const children = (node, name) => Array.from(node?.children || []).filter(child => child.localName === name);
    const datasets = children(table, 'YColumn').filter(column => children(column, 'Subcolumn').length);
    if (datasets.length !== binding.datasetIds.length) throw new Error('PZFX dataset identity no longer matches its source table.');
    const selected = binding.viewDatasetIds?.length ? binding.viewDatasetIds : binding.datasetIds;
    const seriesIndices = selected.map(id => binding.graphDatasetIds.indexOf(id));
    if (seriesIndices.some(index => index < 0)) throw new Error('PZFX graph dataset mapping is incomplete.');
    const seriesLabels = selected.map((id, index) => {
      const sourceIndex = binding.datasetIds.indexOf(id);
      if (sourceIndex < 0) throw new Error('PZFX source dataset is missing.');
      return { label: children(datasets[sourceIndex], 'Title')[0]?.textContent?.trim() || `Y${sourceIndex + 1}`,
        index: seriesIndices[index] };
    });
    const labels = children(table, 'RowTitlesColumn')[0];
    const values = labels ? children(children(labels, 'Subcolumn')[0], 'd') : [];
    const sliceLabels = values.map((node, index) => ({ label: String(node.textContent || '').trim(), index }));
    const renamedLabels = [];
    if ((binding.tableType === 'xy' && ['line', 'scatter'].includes(binding.component))
      || (binding.tableType === 'column' && binding.component === 'line')) {
      const count = binding.dataFormat === 'y_replicates' ? Math.max(1, Number(table.getAttribute('Replicates')) || 1) : 1;
      seriesLabels.slice().forEach((item, index) => {
        const next = String(xySeriesHeader(entry, index, count) ?? '').trim();
        if (next && next !== item.label) {
          if (seriesLabels.some(other => other.label === next && other.index !== item.index)) throw new Error('PZFX dataset labels are ambiguous.');
          seriesLabels.push({ label: next, index: item.index });
          renamedLabels.push(item.label);
        }
      });
    }
    if (binding.component === 'pie' && !sliceLabels.length) {
      (entry.tab.payload?.data || []).slice(1).forEach((row, index) => {
        const label = String(row?.[0] ?? '').trim();
        if (label) sliceLabels.push({ label, index });
      });
    }
    if (binding.component === 'pie') sliceLabels.slice().forEach(item => {
      const next = String(entry.tab.payload?.data?.[item.index + 1]?.[0] ?? '').trim();
      if (next && next !== item.label) {
        if (sliceLabels.some(other => other.label === next && other.index !== item.index)) throw new Error('PZFX slice labels are ambiguous.');
        sliceLabels.push({ label: next, index: item.index });
      }
    });
    let survivalStrokeProperty;
    if (binding.component === 'survival') {
      const info = await Shared.prismBinary.inspect(transport.readGraph(binding.graphId), data => (global.pako || globalThis.pako).inflate(data));
      const styles = info?.seriesStyles || [];
      survivalStrokeProperty = styles.length > 1 && new Set(styles.map(style => style.lineColor?.hex)).size === 1
        && new Set(styles.map(style => style.barBoxBorderColor?.hex)).size > 1 ? 'BarBoxBordercolor' : 'connectlinecolor';
    }
    return { sourceFormat: 'pzfx', component: binding.component, graphType: entry.tab.payload?.config?.graphType,
      ...categoricalGraphStyleOptions(entry, binding.tableType),
      tableFormat: binding.tableType, dataFormat: binding.dataFormat, seriesIndices, seriesLabels, renamedLabels, sliceLabels,
      summaryGroupIndices:summaryGroupIndices(entry,seriesIndices),
      xyGroupTargets:rawXYGroupTargets(entry,seriesIndices,selected.map(String)),
      graphDatasetIds: binding.graphDatasetIds.map(String), sourceDatasetIds: selected.map(String),
      plotStyles: entry.tab.payload?.config?.plotStyles || {},
      plotOccurrences: entry.tab.payload?.config?.prismDatasetPresentation || [], survivalStrokeProperty, fontTable };
  }

  // These fields address graph-owned native records, not plotted series.
  function isGraphOwnedStylePath(path,component) {
    return path === '/payload/config/axis/color'
      || /^\/payload\/config\/fontStyles\/(x|y)Tick\/fill$/.test(path)
      || /^\/payload\/config\/gridStyle\/(color|transparency)$/.test(path)
      || (component==='heatmap' && (/^\/payload\/config\/colors\/(?:palette|scale\/(?:min|max))$/.test(path)
        || path==='/payload/config/matrixAppearance/colorBarTickCount'
        || path==='/payload/config/matrixExtentPt'
        || /^\/dataBindings\/0\/computed\/(?:method|rowLabelMode|columnLabelMode|conditionCount)$/.test(path)));
  }

  function graphOwnedStyleOptions(entry, sourceFormat, tableFormat, dataFormat) {
    return { sourceFormat, component: entry.binding.component,
      graphType: entry.tab.payload?.config?.graphType, tableFormat, dataFormat,
      ...(entry.binding.component==='heatmap'
        ? {heatmapTickCount:entry.tab.payload?.config?.matrixAppearance?.colorBarTickCount??null} : {}),
      ...(entry.binding.sourceComputation?.kind==='grouped-cell-reduction'
        ? { groupedReductionDomain:Shared.linkedDatasets.groupedReductionDomain(entry.tab.payload.data) } : {}) };
  }

  function needsSeriesStyleOptions(editGroups,component) {
    return editGroups.has('patchCategoricalSeparators')
      || editGroups.has('patchLegendTextFields')
      || (editGroups.get('patchGraphStyleFields') || []).some(edit => !isGraphOwnedStylePath(edit.path,component));
  }

  function hasPhysicalMarkerProof(entry) {
    return Shared.prismDocument.matchesSavebackFingerprint(entry.binding.savebackProof,
      '/payload/config/markerSizePolicy', 'fixed');
  }

  function snapshotOwnerSource(tab) {
    const view=tab.dataBindings?.[0],projection=view?.projection;
    return {sourceEvidence:Shared.linkedDatasets.sourceAxes.resolveOwner(tab.payload,view,{
      id:tab.datasetId,revision:Number.isSafeInteger(tab.linkedDatasetRevision)?tab.linkedDatasetRevision:0,
      cells:tab.linkedSourceData,rowIds:projection?.sourceRowIds??tab.linkedSourceRows?.ids,
      columnIds:projection?.sourceColumnIds??tab.linkedSourceColumns?.ids})};
  }

  function resolveBoundSummaryPlotOwners(entry,identity,originalRows){
    const {binding,tab} = entry;
    const physical = physicalPrismColumnLayout(identity.tableSheet.table,binding.sourceProjection.width);
    const roles = prismSourceModel.fixedMeanSummaryFormat(binding.dataFormat).columnRoles;
    const columns = physical.entries.flatMap(set=>Array.from({length:set.width},(_,index)=>({
      datasetUid:set.id,role:set.role,summaryRole:set.role==='y'?roles[index]:null
    })));
    Shared.prismDocument.validateFixedSummaryWriteback(binding,tab,
      columns.map(column=>column.role==='row-title'?'label':column.summaryRole||column.role),originalRows);
    const baseline = binding.savebackProof.styleFields['/payload/config/prismDatasetPresentation'];
    const presentation = tab.payload.config.prismDatasetPresentation;
    const admitted = prismSourceModel.bindSummaryXYPlotOwners(binding,snapshotOwnerSource(tab),baseline,tab.payload.config.inputData,columns);
    if(!admitted || !Array.isArray(presentation) || presentation.length !== admitted.length
      || admitted.some(record=>!baseline.some(item=>item.sourceId===record.sourceId
        && item.plotObjectId===record.plotObjectId && item.sourceDatasetId===record.sourceDatasetId)
        || presentation.filter(item=>item.sourceId===record.sourceId && item.plotObjectId===record.plotObjectId
          && item.sourceDatasetId===record.sourceDatasetId).length!==1)) return null;
    return admitted;
  }

  async function resolveBoundCustomLegendTargets(zip,identity,entry,info,binary){
    const {binding,tab} = entry;
    if(!tab.payload.config?.legendText || identity.formatVersion !== '1-2-0' || binding.component !== 'scatter'
      || binding.tableType !== 'xy' || binding.dataFormat !== 'y_sd_n'
      || !Shared.prismDocument.isSummaryWritebackBinding(binding)
      || binding.sourceComputation || binding.derivedTransform || binding.derivedFrequency
      || !identity.sourceIndex) return null;
    const model = Shared.datasetPresentation.legendOccurrences;
    const preferences = model.normalizeText(tab.payload.config?.legendText);
    if(!preferences || !Object.values(preferences).some(value=>value.mode==='custom')) return null;
    const content = parseJson(await memberBytes(zip,`data/tables/${binding.tableId}/content.json`,MAX_JSON_BYTES));
    if(!Number.isSafeInteger(content.numberOfRows) || content.numberOfColumns !== binding.sourceProjection.width) return null;
    const admitted = resolveBoundSummaryPlotOwners(entry,identity,content.numberOfRows);
    const plots = prismSourceModel.resolveGraphPlotOccurrences(identity.sourceIndex,binding.graphId,info);
    if(!admitted || plots.status !== 'complete') return null;
    const reader = Shared.prismBinary, outer = reader.parseOuter(binary);
    const targets = {};
    for(const record of admitted){
      const key = model.key({datasetId:record.sourceDatasetId},record);
      if(preferences[key]?.mode !== 'custom') continue;
      const matches = plots.occurrences.filter(plot=>plot.datasetUid===record.sourceId
        && String(plot.plotObjectId)===record.plotObjectId && plot.status==='native-id-verified'
        && plot.sourceRole==='source' && plot.upstreamSourceTables.length===1
        && plot.upstreamSourceTables[0]===binding.tableId);
      if(matches.length!==1) continue;
      const target = {dataSetIndex:matches[0].dataSetIndex,plotObjectId:record.plotObjectId};
      const layout = reader.locateSeriesLegendTextLayout(outer,target,'custom');
      if(layout && record.legendLabel===layout.text.value) targets[key] = target;
    }
    return targets;
  }

  function resolveBoundLegendTargets(entry, info, graphIds) {
    const {binding,tab} = entry;
    const proof = binding.savebackProof;
    const baseline = proof?.styleFields?.['/payload/config/prismDatasetPresentation'];
    const current = tab.payload?.config?.prismDatasetPresentation;
    if(!Array.isArray(baseline) || !baseline.length || !baseline.every(record=>record.sourceDatasetId)
      || !Array.isArray(current) || current.length !== baseline.length
      || info.calibratedXYMarkerProfile?.component !== 'line'
      || graphIds.length !== binding.graphDatasetIds?.length
      || graphIds.some((id,index)=>id !== binding.graphDatasetIds[index])) return null;
    const admitted=prismSourceModel.bindDirectXYLegendOccurrences(binding,snapshotOwnerSource(tab),
      baseline,info.seriesLegendObjects);
    if(!admitted) return null;
    const model=Shared.datasetPresentation.legendOccurrences;
    const targets={};
    for(const record of admitted.records){
      const matches=baseline.filter(item=>item.sourceId===record.sourceId && item.plotObjectId===record.plotObjectId);
      const live=current.filter(item=>item.sourceId===record.sourceId && item.plotObjectId===record.plotObjectId);
      if(matches.length!==1 || live.length!==1 || matches[0].sourceDatasetId!==record.sourceDatasetId
        || live[0].sourceDatasetId!==record.sourceDatasetId) return null;
      const id=model.key({datasetId:record.sourceDatasetId},record);
      const path='/payload/config/legendMembership/'+id.replace(/~/g,'~0').replace(/\//g,'~1');
      const original=proof.styleFields[path];
      // Automatic and explicit visible have the same native flag. Hidden
      // must match the retained source; absent is not an existing object.
      if(admitted.membership?.[id]==='hidden' ? original!=='hidden' : original!=null && original!=='visible') return null;
      targets[id]={dataSetIndex:graphIds.indexOf(record.sourceId),plotObjectId:record.plotObjectId};
    }
    return targets;
  }

  async function readGraphSeriesStyleBaseline(entry, path, options, cache) {
    if (isGraphOwnedStylePath(path,entry.binding.component)) {
      const bytes = await readGraphBaselineBytes(entry, options, cache);
      if (!bytes) return { found: false };
      const binding = entry.binding;
      const table = options.transport ? null
        : (await graphIdentity(options.zip, options.document, binding, binding.graphId)).tableSheet.table;
      return Shared.prismCodec.readGraphStyleBaseline(bytes, path,
        graphOwnedStyleOptions(entry, options.transport ? 'pzfx' : 'prism',
          table?.format || binding.tableType, table?.dataFormat || binding.dataFormat));
    }
    const context = await graphSeriesStyleContext(entry, options, cache);
    return context ? Shared.prismCodec.readGraphStyleBaseline(context.bytes, path, context.styleOptions) : { found: false };
  }

  async function graphStyleOptions(zip, identity, entry) {
    const table = identity.tableSheet.table;
    const allSourceIds = table.dataSets.map(String);
    const sourceIds = Array.isArray(entry.binding.viewDatasetIds) && entry.binding.viewDatasetIds.length
      ? entry.binding.viewDatasetIds.map(String) : allSourceIds;
    if (new Set(sourceIds).size !== sourceIds.length || sourceIds.some(id => !allSourceIds.includes(id))) {
      throw new Error('Prism graph view dataset mapping no longer matches its source table.');
    }
    const binary = await memberBytes(zip, identity.binaryName, BINARY_LIMIT);
    const info = await Shared.prismBinary.inspect(binary, data => (global.pako || globalThis.pako).inflate(data));
    const active = prismSourceModel.resolveGraphRecordInputs(info, identity.graphSheet);
    if(!active) throw new Error('Prism graph input positions are ambiguous.');
    const graphIds = active.map(input=>input.id);
    // Repeated sheet references can have a smaller active binary vector.
    // Verify that vector against physical UUID/FEN ownership before writing.
    if(graphIds.length !== identity.graphSheet.inputDataSets.length){
      const plots = prismSourceModel.resolveGraphPlotOccurrences(identity.sourceIndex,entry.binding.graphId,info);
      if(plots.status !== 'complete') throw new Error('Prism repeated graph references have no verified native plot mapping.');
    }
    const readSet = async id => parseJson(await memberBytes(zip, `data/sets/${id}.json`, MAX_JSON_BYTES), id);
    const sourceSets = await Promise.all(sourceIds.map(readSet));
    const graphSets = await Promise.all(graphIds.map(readSet));
    const seriesIndices = sourceIds.map((id, index) => {
      if (identity.summaryPlotIndices) return identity.summaryPlotIndices[index];
      if (identity.transformPlan) {
        const plan = identity.transformPlan;
        const sourceIndex = plan.observedSourceDatasetIds.indexOf(id);
        const resultId = plan.observedResultDatasetIds[sourceIndex];
        const graphIndex = graphIds.indexOf(resultId);
        if (sourceIndex < 0 || graphIndex < 0 || graphIds.lastIndexOf(resultId) !== graphIndex
          || String(entry.binding.graphPlotIds?.[graphIndex]) !== plan.observedPlotIds[sourceIndex]) {
          throw new Error('Prism transformed plot identity no longer matches its source projection.');
        }
        return graphIndex;
      }
      const direct = graphIds.indexOf(id);
      if (direct >= 0) return direct;
      const title = String(sourceSets[index].title || '').trim();
      const matches = graphSets.map((item, position) => String(item.title || '').trim() === title ? position : -1)
        .filter(position => position >= 0);
      if (matches.length !== 1) throw new Error('Prism derived dataset identity is ambiguous.');
      return matches[0];
    });
    const sliceLabels = [];
    if (entry.binding.component === 'pie' && table.rowTitlesDataSet) {
      const rows = parseNativeCsvRecords(CSV_UTF8.decode(await memberBytes(zip, `data/tables/${entry.binding.tableId}/data.csv`, MAX_UNCOMPRESSED_BYTES)));
      rows.forEach((row, index) => sliceLabels.push({ label: String(row.cells[0] || '').trim(), index }));
    }
    let survivalStrokeProperty;
    if (entry.binding.component === 'survival') {
      const styles = info?.seriesStyles || [];
      survivalStrokeProperty = styles.length > 1 && new Set(styles.map(style => style.lineColor?.hex)).size === 1
        && new Set(styles.map(style => style.barBoxBorderColor?.hex)).size > 1
        ? 'BarBoxBordercolor' : 'connectlinecolor';
    }
    const seriesLabels = sourceSets.map((item, index) => ({ label: String(item.title || '').trim(), index: seriesIndices[index] }));
    const renamedLabels = [];
    const component = entry.binding.component;
    const data = entry.tab.payload?.data;
    function alias(collection, original, label) {
      if (typeof label !== 'string' || label.trim() === original.label) return;
      const current = label.trim();
      if (collection.some(item => item.label === current && item.index !== original.index)) {
        throw new Error('Renamed Prism datasets have conflicting style identities.');
      }
      if (!collection.some(item => item.label === current && item.index === original.index)) collection.push({ label: current, index: original.index });
      renamedLabels.push(original.label);
    }
    if ((table.format === 'xy' && ['line', 'scatter'].includes(component))
      || (table.format === 'column' && component === 'line')) {
      const count = table.dataFormat === 'y_replicates' ? Number(table.replicatesCount) : 1;
      seriesLabels.slice().forEach((item, index) => {
        alias(seriesLabels, item, xySeriesHeader(entry, index, count));
      });
    }
    if (component === 'pie') sliceLabels.slice().forEach((item, index) => alias(sliceLabels, item, data?.[index + 1]?.[0]));
    const physicalMarkerSize = hasPhysicalMarkerProof(entry);
    if(physicalMarkerSize && (identity.formatVersion !== '1-2-0' || table.format !== 'xy'
      || table.dataFormat !== 'y_single' || entry.tab.payload?.config?.markerSizePolicy !== 'fixed'
      || identity.transformPlan || identity.summaryPlan || sourceIds.length !== graphIds.length
      || !sourceIds.every(id=>graphIds.includes(id)))){
      throw new Error('Prism physical marker size requires its original calibrated source-only XY profile.');
    }
    return { sourceFormat: 'prism', component, graphType: entry.tab.payload?.config?.graphType, tableFormat: table.format, dataFormat: table.dataFormat,
      physicalMarkerSize,
      legendOccurrenceTargets:resolveBoundLegendTargets(entry,info,graphIds),
      legendTextTargets:await resolveBoundCustomLegendTargets(zip,identity,entry,info,binary),
      ...categoricalGraphStyleOptions(entry, table.format),
      seriesIndices, seriesLabels, renamedLabels, sliceLabels,
      summaryGroupIndices:summaryGroupIndices(entry,seriesIndices),
      xyGroupTargets:rawXYGroupTargets(entry,seriesIndices,sourceIds),
      graphDatasetIds: graphIds, sourceDatasetIds: sourceIds,
      plotStyles: entry.tab.payload?.config?.plotStyles || {},
      plotOccurrences: entry.tab.payload?.config?.prismDatasetPresentation || [], survivalStrokeProperty };
  }

  async function readGraphTextBaseline(entry, path, options, cache) {
    const bytes = await readGraphBaselineBytes(entry, options, cache);
    const fontTable = options.fontTable || (options.transport && bytes
      ? { fonts: Shared.prismBinary.templateFontDirectory(Shared.prismBinary.parseOuter(bytes)) } : null);
    return bytes ? Shared.prismCodec.readTextBaseline(bytes, path, { fontTable }) : { found: false };
  }

  function sameStyleValue(left, right) {
    if (Object.is(left, right)) return true;
    if (typeof left === 'string' && typeof right === 'string'
      && /^(?:#|rgba?\()/i.test(left) && /^(?:#|rgba?\()/i.test(right)) {
      return Shared.prismCodec.sameColor(left, right);
    }
    if (typeof left === 'number' || typeof right === 'number') {
      const numeric = value => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '')
        && Number.isFinite(Number(value));
      return numeric(left) && numeric(right) && Math.abs(Number(left) - Number(right)) <= 0.001;
    }
    return JSON.stringify(left) === JSON.stringify(right);
  }

  const LEGEND_PLACEMENT_PATH = '/payload/config/labelPositions/legend';
  const SCALE_BAR_PLACEMENT_PATH = '/payload/config/axisPresentation2d/scaleBars/bars';

  function projectLegendPlacement(entry, position, { resized = false, baseline } = {}) {
    const data = entry.tab.layout?.svgBox?.dataset;
    const rect = ['X','Y','Width','Height'].map(key => Number(data?.['cartesianPlot' + key]));
    const [x,y,plotWidth,plotHeight] = rect;
    const owner = snapshotTabId(entry.tab);
    if (!data || !owner || String(data.workspaceTabId || data.tabId || '') !== owner
      || data.cartesianOrientation !== 'normal'
      || !rect.every(Number.isFinite) || !(plotWidth > 0) || !(plotHeight > 0)
      || Number(data.cartesianPlotTranslationX || 0) !== 0 || Number(data.cartesianPlotTranslationY || 0) !== 0) {
      throw new Error('Prism legend placement needs a current, owner-bound Cartesian plot position.');
    }
    const offsetX = Number(data.cartesianLegendOffsetX), offsetY = Number(data.cartesianLegendOffsetY);
    if(baseline?.anchor==='sample-start'){
      const sampleX=Number(data.cartesianLegendSampleOffsetX),sampleY=Number(data.cartesianLegendSampleOffsetY);
      if(!Number.isFinite(sampleX)||!Number.isFinite(sampleY)) throw new Error('Prism legend placement requires its current rendered sample anchor.');
      return {offsetX:sampleX,offsetY:sampleY,plotWidth,plotHeight,anchor:'sample-start'};
    }
    if (Number.isFinite(offsetX) && Number.isFinite(offsetY)) return {offsetX,offsetY,plotWidth,plotHeight};
    if (resized) throw new Error('Prism combined resizing requires the current owned rendered legend position.');
    if (position == null) return null;
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)
      || position.anchor !== 'right-reserve' || !Number.isFinite(position.relX) || !Number.isFinite(position.relY)
      || Math.abs(position.y - y - position.relY * plotHeight) > 0.01) {
      throw new Error('Prism legend placement needs a current, owner-bound Cartesian plot position.');
    }
    return {offsetX:position.x - x,offsetY:position.y - y,plotWidth,plotHeight};
  }

  function nativeFontToggleValue(path, value) {
    // The shared font toolbar removes a toggle's token when it is switched off.
    // Prism text and tick styles store the off state as an explicit value.
    if (value != null || !path.startsWith('/payload/config/fontStyles/')) return value;
    if (path.endsWith('/fontWeight')) return '400';
    if (path.endsWith('/fontStyle')) return 'normal';
    return value;
  }

  function groupGraphEditsByWriter(edits) {
    const grouped = new Map();
    for (const edit of edits) {
      const field = Shared.prismDocument.classifyPrismWritePath(edit?.path);
      if (!field || field.scope !== 'graph' || typeof Shared.prismCodec[field.writer] !== 'function') {
        throw new Error(`Prism has no declared graph writer for ${String(edit?.path || '(unknown field)')}.`);
      }
      if (!grouped.has(field.writer)) grouped.set(field.writer, []);
      grouped.get(field.writer).push(edit);
    }
    return grouped;
  }

  function groupNativeGraphChanges(changes) {
    const groups = new Map();
    const graphChanges = changes.filter(item => prismWriteContract.stateChangeReasons.graph.includes(item.reason));
    for (const change of changes) {
      for (const dependency of change.sourceLegendRenames || []) graphChanges.push(dependency);
    }
    for (const change of graphChanges) {
      const { tabId, graphId, expectedGraphBinaryHash } = change;
      if (!graphId || !expectedGraphBinaryHash) throw new Error('Prism graph operation has no verified owner baseline.');
      const group = groups.get(graphId) || { tabId, graphId, expectedGraphBinaryHash, edits: [] };
      if (group.tabId !== tabId || group.expectedGraphBinaryHash !== expectedGraphBinaryHash) {
        throw new Error('Prism graph baseline hashes or owners conflict.');
      }
      if(change.physicalTickPaint){
        if(group.physicalTickPaint && !sameStyleValue(group.physicalTickPaint, change.physicalTickPaint)){
          throw new Error('Prism physical tick paint owners conflict.');
        }
        group.physicalTickPaint = change.physicalTickPaint;
      }
      const edits = change.reason === 'axis-thickness'
        ? [{ path: '/payload/config/axis/strokeWidth', value: Shared.prismCapabilities.strokeWidthToCssPixels(change.points) }]
        : change.edits || [];
      if(change.legendEdits?.length){
        if(group.legendEdits) throw new Error('Prism inherited legend dependencies conflict.');
        group.legendEdits = change.legendEdits;
      }
      for (const edit of edits) {
        const previous = group.edits.find(item => item.path === edit.path);
        if (previous) {
          if (!sameStyleValue(previous.value, edit.value) || !sameStyleValue(previous.baseline, edit.baseline)
            || previous.minorDensityAuthority !== edit.minorDensityAuthority) {
            throw new Error('Prism graph edits conflict: ' + edit.path);
          }
        } else group.edits.push(edit);
      }
      groups.set(graphId, group);
    }
    return groups;
  }

  function runGraphWriteStage(edits, write) {
    try {
      return write();
    } catch (error) {
      const paths = new Set(edits.map(edit => edit.path));
      const specific = Array.isArray(error.nativePaths)
        ? error.nativePaths.filter(path => paths.has(path)) : [];
      error.nativePaths = specific.length ? specific : [...paths];
      throw error;
    }
  }

  function patchGraphFields(binary, edits, options = {}) {
    const grouped = groupGraphEditsByWriter(edits);
    let after = new Uint8Array(binary);
    const ranges = [];
    let points = null;
    const committedGeometry = new Map();
    const geometryOptions = {component:options.component,fontTable:options.fontTable,
      sourceFormat:options.styleOptions?.sourceFormat,formatVersion:options.formatVersion};
    const reader=Shared.prismBinary;
    const sourceOuter=reader.parseOuter(after);
    const explicitScaleBars=sourceOuter&&reader.extractGraphObjectTree(sourceOuter).objects.some(object=>
      object.kindCode===3&&(object.flags&0x3000)!==0);
    if(explicitScaleBars){
      const baseline=Shared.prismCodec.readNativeFieldBaseline(after,SCALE_BAR_PLACEMENT_PATH,geometryOptions);
      if(!baseline.found)throw new Error('Prism explicit scale-bar ownership is not verified.');
      committedGeometry.set(SCALE_BAR_PLACEMENT_PATH,baseline.value);
    }
    // Axis settings and typed drawing geometry share an immutable source
    // baseline and one explicit dependency transaction. Other codecs run
    // only after that transaction produces coherent geometry.
    const axisEdits = grouped.get('patchAxisNumericFields') || [];
    const nativeEdits = grouped.get('patchNativeFieldContracts') || [];
    if (axisEdits.length || nativeEdits.length) {
      const patch = runGraphWriteStage([...axisEdits,...nativeEdits], () =>
        Shared.prismCodec.patchGraphGeometryFields(after, axisEdits, nativeEdits, geometryOptions));
      ensureOnlyPatchRanges(after, patch.after, patch.ranges);
      after = patch.after;
      ranges.push(...patch.ranges);
      points = patch.points;
      for(const path of [LEGEND_PLACEMENT_PATH,SCALE_BAR_PLACEMENT_PATH]){
        if(!nativeEdits.some(edit=>edit.path===path))continue;
        const baseline=Shared.prismCodec.readNativeFieldBaseline(after,path,geometryOptions);
        if(!baseline.found)throw new Error('Prism committed drawing geometry is unavailable: '+path);
        committedGeometry.set(path,baseline.value);
      }
    }
    for (const writer of new Set(prismWriteContract.fields.map(field => field.writer))) {
      if (writer === 'patchAxisNumericFields' || writer === 'patchNativeFieldContracts') continue;
      const fieldEdits = grouped.get(writer);
      if (!fieldEdits?.length) continue;
      const patch = runGraphWriteStage(fieldEdits, () => {
        if (writer === 'patchAxisAdditionalTicks') {
          return Shared.prismCodec.patchAxisAdditionalTicks(after, fieldEdits, {component:options.component});
        }
        if (writer === 'patchCategoricalSeparators') {
          return Shared.prismCodec.patchCategoricalSeparators(after,fieldEdits,options.styleOptions||{});
        }
        if (writer === 'patchGraphStyleFields') {
          return Shared.prismCodec.patchGraphStyleFields(after,fieldEdits,options.styleOptions||{});
        }
        if (writer === 'patchLegendTextFields') {
          return Shared.prismCodec.patchLegendTextFields(after,fieldEdits,options.styleOptions||{});
        }
        if (writer === 'patchTextFields') {
          return Shared.prismCodec.patchTextFields(after,fieldEdits,{fontTable:options.fontTable});
        }
        throw new Error(`Prism graph writer ${writer} is not registered.`);
      });
      ensureOnlyPatchRanges(after, patch.after, patch.ranges);
      after = patch.after;
      ranges.push(...patch.ranges);
      if (patch.points != null) points = patch.points;
    }
    if(options.legendEdits?.length){
      const patch = Shared.prismCodec.patchSourceLegendLabels(after,options.legendEdits);
      ensureOnlyPatchRanges(after,patch.after,patch.ranges);
      after = patch.after;
      ranges.push(...patch.ranges);
    }
    for(const [path,value] of committedGeometry){
      const final=Shared.prismCodec.readNativeFieldBaseline(after,path,geometryOptions);
      if(!final.found||!sameStyleValue(final.value,value)){
        throw new Error('Prism later graph edits changed committed drawing geometry: '+path);
      }
    }
    if(options.physicalTickPaint){
      const reader = Shared.prismBinary;
      const actual = reader.extractCalibratedXYTickPaintProfile(reader.parseOuter(after));
      if(!sameStyleValue(actual, options.physicalTickPaint)){
        throw new Error('Prism candidate cannot retain its calibrated physical XY tick appearance.');
      }
    }
    if(options.styleOptions?.physicalMarkerSize){
      const reader = Shared.prismBinary;
      if(reader.extractCalibratedXYMarkerProfile(reader.parseOuter(after))?.component !== options.styleOptions.component){
        throw new Error('Prism candidate cannot retain its calibrated physical XY marker profile.');
      }
    }
    return { after, ranges, points };
  }

  function verifyGraphCandidate(actual, patch, fontTable) {
    // Re-run the field writer on the candidate itself. Every supported
    // field must be idempotent: subsequent application of the same requested
    // values must leave the Prism graph binary byte-for-byte unchanged.
    const replayEdits = patch.edits.map(edit => {
      const field = Shared.prismDocument.classifyPrismWritePath(edit.path);
      if (field?.writer === 'patchTextFields' || field?.writer === 'patchLegendTextFields') return { ...edit, baseline: edit.value };
      if (field?.writer === 'patchAxisNumericFields' && edit.path.endsWith('/fontFamily')) {
        return { ...edit, baseline: edit.value };
      }
      if(field?.writer==='patchCategoricalSeparators'){
        const baseline=Shared.prismCodec.readCategoricalSeparatorsBaseline(actual,edit.path,patch.styleOptions);
        if(!baseline.found)throw new Error('Prism separator candidate has no verified baseline.');
        return {...edit,baseline:baseline.value};
      }
      if (field?.writer === 'patchAxisAdditionalTicks') {
        const baseline = Shared.prismCodec.readAxisAdditionalTicksBaseline(actual, edit.path, {
          component: patch.component
        });
        return { ...edit, baseline: baseline.found ? baseline.value : edit.baseline };
      }
      if (field?.writer === 'patchGraphStyleFields') {
        const baseline = Shared.prismCodec.readGraphStyleBaseline(actual, edit.path, patch.styleOptions);
        return { ...edit, baseline: baseline.found ? baseline.value : edit.value };
      }
      return { path: edit.path, value: edit.value,
        ...(['automatic', 'full'].includes(edit.minorDensityAuthority) ? { minorDensityAuthority: edit.minorDensityAuthority } : {}) };
    });
    const verifiedBytes = patchGraphFields(actual, replayEdits, {
      component: patch.component, styleOptions: patch.styleOptions, fontTable,
      physicalTickPaint: patch.physicalTickPaint, formatVersion: patch.formatVersion,
      legendEdits: patch.legendEdits?.map(edit => ({...edit,baseline:edit.value}))
    }).after;
    if (!bytesEqual(verifiedBytes, actual)) {
      throw new Error(`Prism candidate settings are not stable after readback: ${patch.name || patch.graphId}.`);
    }
  }

  function effectiveDatasetStyle(config, component, key, label = key) {
    if (component === 'line') {
      const style = config.seriesStyles?.[key] || config.seriesStyles?.[label] || {};
      const paint = symbolGeometry.resolvePaint(style,config,config.alpha,'markerAlpha');
      return {
        markerFillAlpha:1-paint.fillOpacity, markerOutlineAlpha:1-paint.strokeOpacity,
        lineStroke: style.lineStroke || config.labelColors?.[key] || config.labelColors?.[label] || config.border,
        markerFill: style.markerFill || style.fill || config.labelColors?.[key] || config.labelColors?.[label] || config.fill,
        markerStroke: style.markerStroke || style.stroke || style.borderColor || config.border,
        lineAlpha: style.lineAlpha ?? style.alpha ?? config.alpha,
        markerAlpha: style.markerAlpha ?? style.alpha ?? config.alpha,
        dotSize: style.dotSize ?? config.dotSize
      };
    }
    const style = config.labelStyles?.[key] || config.labelStyles?.[label] || {};
    const paint = symbolGeometry.resolvePaint(style,config,config.alpha);
    return { markerFillAlpha:1-paint.fillOpacity, markerOutlineAlpha:1-paint.strokeOpacity, fill: style.fill || config.labelColors?.[key] || config.labelColors?.[label] || config.fill,
      borderColor: style.borderColor || config.border, borderWidth: style.borderWidth ?? config.borderWidth,
      alpha: style.alpha ?? config.alpha,
      size: style.size ?? config.dotSize };
  }

  // Global controls and local overrides describe a single rendered series.
  // Resolve its ordinary owner key in the same source-index space as the
  // inverse. Display labels are fallbacks, not identities for typed blocks.
  function effectiveSeriesStyleTargets(config, component, context) {
    const styles = component === 'line' ? config.seriesStyles : config.labelStyles;
    const {seriesIndices, seriesLabels, renamedLabels, summaryGroupIndices,xyGroupTargets,
      sourceDatasetIds, plotOccurrences} = context;
    return seriesIndices.map((nativeIndex, sourceIndex) => {
      const labels = seriesLabels.filter(item => item.index === nativeIndex && !renamedLabels.includes(item.label));
      if (labels.length !== 1) throw new Error('Prism global style has ambiguous series labels.');
      const label = labels[0].label;
      if (summaryGroupIndices) return { key: 'group:' + sourceIndex, label };
      const groupTarget=xyGroupTargets?.find(target=>target.sourceIndex===sourceIndex);
      if(groupTarget) return {key:'group:'+groupTarget.groupIndex,label};
      const plots = (plotOccurrences || []).filter(record =>
        record.index === sourceIndex && String(record.sourceId ?? record.dataSetId) === String(sourceDatasetIds[sourceIndex])
        && record.plotObjectId != null);
      const keys = plots.map(record => 'plot:' + record.plotObjectId).filter(key => Object.hasOwn(styles || {}, key));
      if (keys.length > 1) throw new Error('Prism global style has ambiguous plot occurrences.');
      if (keys.length === 1) return { key: keys[0], label };
      if (Object.hasOwn(styles || {}, 'group:' + sourceIndex)) {
        throw new Error('Prism global style has no verified group-slot mapping.');
      }
      return { key: label, label };
    });
  }

  async function verifyDistributionSummaryEdit(entry, edit, options, cache) {
    const config = entry.tab.payload.config;
    if (entry.binding.component !== 'box' || !['box', 'violin'].includes(config?.graphType)) return;
    const indexed = /^\/payload\/config\/summaryStyles\/(\d+)\/(color|thickness)$/.exec(edit.path);
    const occurrence = /^\/payload\/config\/plotStyles\/(plot:[^/]+)\/summaryStyle\/(color|thickness)$/.exec(edit.path);
    if (!indexed && !occurrence) return;
    const field = (indexed || occurrence)[2] === 'color' ? 'borderColor' : 'thickness';
    // Both projections alias the native body field. A summary-only edit
    // must not change that body, including when addressed by occurrence.
    const bodyPath = occurrence
      ? `/payload/config/plotStyles/${occurrence[1]}/traceShapeStyle/${field}`
      : `/payload/config/shapeStyles/${indexed[1]}/${field}`;
    let body = Shared.prismDocument.readJsonPointer({ payload: entry.tab.payload }, bodyPath);
    if (indexed && body == null && field === 'borderColor') body = config.borderColors?.[Number(indexed[1])];
    if (body == null) {
      const source = await readGraphSeriesStyleBaseline(entry, bodyPath, options, cache);
      body = source.found ? source.value : null;
    }
    if (body == null || !sameStyleValue(body, edit.value)) {
      throw new Error('Independent distribution summary styling requires a separate Prism encoder.');
    }
  }

  function escapeJsonPointerSegment(value) {
    return String(value).replace(/~/g, '~0').replace(/\//g, '~1');
  }

  async function collectGlobalBoxFillPatternEdits(entry, path, stylePaths, options, cache) {
    const match = /^\/payload\/config\/shapeGlobalStyle\/(fillPattern|fillPatternColor)$/.exec(path);
    if (!match) return null;
    if (entry.binding.component !== 'box' || entry.binding.tableType !== 'column'
      || !['bar', 'box'].includes(entry.tab.payload.config?.graphType)) {
      throw new Error('Global Prism fill patterns are only mapped for ordinary Column Bar and Box graphs.');
    }
    const field = match[1];
    const config = entry.tab.payload.config || {};
    const requested = Shared.prismDocument.readJsonPointer({ payload: entry.tab.payload }, path);
    if (field === 'fillPattern' && !/^(?:solid|prism-(?:0[1-9]|1[0-9]))$/.test(String(requested || ''))) {
      throw new Error('The global Prism fill preset is not recognized.');
    }
    if (field === 'fillPatternColor' && !/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(requested || ''))
      && !/^rgba?\(/i.test(String(requested || ''))) {
      throw new Error('The global Prism pattern ink is not a concrete color.');
    }
    const context = await graphSeriesStyleContext(entry, options, cache);
    if (!context) throw new Error('The original Prism plot identity is unavailable for global fill styling.');
    const { styleOptions } = context;
    const locators = Shared.prismBinary.locateSeriesFillPatternFields(Shared.prismBinary.parseOuter(context.bytes));
    const graphIds = (styleOptions.graphDatasetIds || []).map(String);
    const sourceIds = (styleOptions.sourceDatasetIds || []).map(String);
    const occurrences = Array.isArray(styleOptions.plotOccurrences) ? styleOptions.plotOccurrences : [];
    if (!locators?.length || locators.length !== graphIds.length) {
      throw new Error('The native Column plot occurrence map is incomplete.');
    }
    const duplicateSourceIds = new Set(graphIds.filter((id, index) => graphIds.indexOf(id) !== index));
    const projection = {
      payload: entry.tab.payload,
      layout: entry.tab.layout,
      metadata: { title: entry.tab.title, type: entry.tab.type, uiState: entry.tab.uiState }
    };
    const edits = [];
    for (const native of locators) {
      const nativeIndex = native.dataSetIndex;
      const sourceId = graphIds[nativeIndex];
      if (!sourceId || String(native.plotObjectId) === '') throw new Error('A native plot has no retained source identity.');
      const matches = occurrences.filter(item => String(item?.plotObjectId ?? '') === String(native.plotObjectId));
      if (matches.length !== 1) throw new Error('A global style cannot resolve a unique retained plot occurrence.');
      const occurrence = matches[0];
      const occurrenceSource = String(occurrence.sourceId ?? occurrence.dataSetId ?? '');
      if (!occurrenceSource || occurrenceSource !== sourceId || !sourceIds.includes(sourceId)) {
        throw new Error('A global style plot does not join to its retained source dataset.');
      }
      if (duplicateSourceIds.has(sourceId)) {
        if (occurrence.index !== nativeIndex) throw new Error('Repeated source plots require their exact native occurrence index.');
      } else if (!Number.isInteger(occurrence.index) || sourceIds[occurrence.index] !== sourceId
        || styleOptions.seriesIndices?.[occurrence.index] !== nativeIndex) {
        throw new Error('The retained source order does not match the native plot occurrence.');
      }
      const plotObjectId = String(native.plotObjectId);
      const plotKey = `plot:${plotObjectId}`;
      const plotPath = `/payload/config/plotStyles/${escapeJsonPointerSegment(plotKey)}/traceShapeStyle/${field}`;
      const indexedPath = `/payload/config/shapeStyles/${occurrence.index}/${field}`;
      const changedAliases = [plotPath, indexedPath].filter(candidate => stylePaths.includes(candidate));
      for (const aliasPath of changedAliases) {
        const aliasValue = Shared.prismDocument.readJsonPointer(projection, aliasPath);
        if (!sameStyleValue(aliasValue, requested)) {
          throw new Error('Global and per-plot fill-style edits request different native values.');
        }
      }
      if (duplicateSourceIds.has(sourceId) && changedAliases.includes(indexedPath)) {
        throw new Error('Indexed fill styles cannot identify repeated native plots safely.');
      }
      if (changedAliases.length) continue;
      const indexedStyle = config.shapeStyles?.[occurrence.index];
      const plotStyle = config.plotStyles?.[plotKey]?.traceShapeStyle;
      // A local shape object shadows the global base in Box rendering. An
      // explicit field override on the native plot has the same precedence.
      if ((indexedStyle && typeof indexedStyle === 'object')
        || (plotStyle && Object.prototype.hasOwnProperty.call(plotStyle, field))) continue;
      const baseline = await readGraphSeriesStyleBaseline(entry, plotPath, options, cache);
      if (!baseline.found) throw new Error(`Native global style baseline is unavailable: ${plotPath}.`);
      if (!sameStyleValue(requested, baseline.value)) edits.push({ path: plotPath, value: requested, baseline: baseline.value });
    }
    return edits;
  }

  // Resolve a Box paint edit through the ordinary global/indexed/plot
  // precedence, and write exactly one value per uniquely bound native series.
  // Distinct grouped conditions must agree because Prism shares their paint.
  async function collectBoxMarkerPaintEdits(entry, stylePaths, options, cache, groupedCount) {
    if(entry.binding.component !== 'box') return null;
    const pattern = /^\/payload\/config\/(?:pointGlobalStyle|pointStyles\/(\d+)|plotStyles\/(plot:[^/]+)\/pointStyle)\/(markerFillAlpha|markerOutlineAlpha)$/;
    const paths = stylePaths.map(path => ({path, match:pattern.exec(path)})).filter(item => item.match);
    if(!paths.length) return null;
    const context = await graphSeriesStyleContext(entry, options, cache);
    if(!context) throw new Error('Native Box marker paint source is unavailable.');
    const {styleOptions} = context;
    const {sourceDatasetIds,graphDatasetIds,seriesIndices} = styleOptions;
    const locators = Shared.prismBinary.locateSeriesFillPatternFields(Shared.prismBinary.parseOuter(context.bytes));
    // Preserve the existing explicitly identified occurrence writer for
    // repeated-source graphs. Global fan-out or inheritance cannot use an
    // ambiguous index mapping; those edits must remain blocked.
    if(Array.isArray(graphDatasetIds) && new Set(graphDatasetIds).size !== graphDatasetIds.length
      && paths.every(({path,match}) => match[2] && Shared.prismDocument.readJsonPointer({payload:entry.tab.payload},path) != null)){
      return null;
    }
    if(!Array.isArray(sourceDatasetIds) || !sourceDatasetIds.length || !Array.isArray(graphDatasetIds)
      || !Array.isArray(seriesIndices) || seriesIndices.length !== sourceDatasetIds.length
      || new Set(sourceDatasetIds).size !== sourceDatasetIds.length || new Set(graphDatasetIds).size !== graphDatasetIds.length
      || new Set(seriesIndices).size !== seriesIndices.length || !locators
      || seriesIndices.some((index,i) => !Number.isInteger(index) || graphDatasetIds[index] !== sourceDatasetIds[i]
        || locators.filter(r => r.dataSetIndex === index).length !== 1)){
      throw new Error('Box marker paint requires a unique native source-plot mapping.');
    }
    const config = entry.tab.payload.config;
    const targets = seriesIndices.map((nativeIndex, sourceIndex) => {
      const plot = locators.find(record => record.dataSetIndex === nativeIndex);
      const key = `plot:${plot.plotObjectId}`;
      const local = config.plotStyles?.[key];
      const occurrences = (styleOptions.plotOccurrences || []).filter(record => String(record.plotObjectId) === String(plot.plotObjectId));
      if((local || occurrences.length) && (occurrences.length !== 1
        || occurrences[0].index !== sourceIndex
        || String(occurrences[0].sourceId ?? occurrences[0].dataSetId) !== sourceDatasetIds[sourceIndex]
        || (local && String(local.sourceId ?? local.dataSetId) !== sourceDatasetIds[sourceIndex]))){
        throw new Error('Box marker paint plot identity is not verified.');
      }
      return {sourceIndex,key,local:local?.pointStyle || local?.point || {}};
    });
    const affected = new Map();
    for(const {match} of paths){
      const [,index,plotKey,field] = match;
      const selection = index != null
        ? targets.filter(item => item.sourceIndex === Math.floor(Number(index)/groupedCount))
        : plotKey ? targets.filter(item => item.key === plotKey) : targets;
      if(!selection.length) throw new Error('Box marker paint edit has no native series.');
      for(const target of selection) affected.set(`${target.sourceIndex}/${field}`,{target,field});
    }
    const edits = [];
    for(const {target,field} of affected.values()){
      const values = Array.from({length:groupedCount},(_,condition) => {
        const index = target.sourceIndex*groupedCount + condition;
        const paint = symbolGeometry.resolveBoxPointPaint({
          ...config.pointGlobalStyle, ...config.pointStyles?.[index], ...target.local
        });
        return 1-(field === 'markerFillAlpha' ? paint.fillOpacity : paint.strokeOpacity);
      });
      if(!values.every(value => sameStyleValue(value,values[0]))){
        throw new Error('Prism shares marker paint across conditions. Apply the same style to the whole group before saving to Prism.');
      }
      const path = `/payload/config/pointStyles/${target.sourceIndex*groupedCount}/${field}`;
      const baseline = await readGraphSeriesStyleBaseline(entry,path,options,cache);
      if(!baseline.found) throw new Error(`Native marker paint baseline is unavailable: ${path}.`);
      if(!sameStyleValue(values[0],baseline.value)) edits.push({path, value:values[0], baseline:baseline.value});
    }
    return {edits, paths:new Set(paths.map(item=>item.path))};
  }

  // A single disconnected XY plot has one native size. Scatter's manual
  // input and its captured display value are coupled ordinary owner fields,
  // not independent native edits. Adaptive mode has no qualified inverse.
  async function collectPhysicalScatterSizeEdit(entry, stylePaths, options, cache) {
    const rawPath = '/payload/config/dotSizeOverrideRaw';
    const sizePath = '/payload/config/dotSize';
    const paths = stylePaths.filter(path => path === rawPath || path === sizePath
      || /^\/payload\/config\/labelStyles\/[^/]+\/size$/.test(path));
    if(!paths.length) return null;
    if(entry.binding.component !== 'scatter' || !hasPhysicalMarkerProof(entry)) {
      if(paths.includes(rawPath)) throw new Error('Prism manual marker size requires a qualified physical Scatter profile.');
      return null;
    }
    const context = await graphSeriesStyleContext(entry, options, cache);
    const config = entry.tab.payload.config;
    const proof = entry.binding.savebackProof;
    if(!context?.styleOptions.physicalMarkerSize || context.styleOptions.seriesIndices.length !== 1
      || config.dotSizeOverrideEnabled !== true
      || !Shared.prismDocument.matchesSavebackFingerprint(proof, '/payload/config/dotSizeOverrideEnabled', true)) {
      throw new Error('Prism physical Scatter size requires its original single manual-size owner.');
    }
    const [{key,label}] = effectiveSeriesStyleTargets(config, 'scatter', context.styleOptions);
    const path = `/payload/config/labelStyles/${escapeJsonPointerSegment(key)}/size`;
    const source = await readGraphSeriesStyleBaseline(entry, path, options, cache);
    const value = Number(config.dotSizeOverrideRaw);
    const invert = Shared.prismCapabilities.invertCalibratedXYMarkerRadius;
    const matchesOriginal = field => Shared.prismDocument.matchesSavebackFingerprint(proof, field, source.value)
      || Shared.prismDocument.matchesSavebackFingerprint(proof, field, String(source.value));
    if(!source.found || !matchesOriginal(rawPath) || !matchesOriginal(sizePath)
      || invert(value) == null || value !== Number(config.dotSize)
      || value !== Number(effectiveDatasetStyle(config, 'scatter', key, label).size)
      || paths.some(item => item !== rawPath && item !== sizePath && item !== path)) {
      throw new Error('Prism physical Scatter marker size must be one exactly representable manual size.');
    }
    return { paths: new Set(paths), edits: value === source.value ? [] : [{path, value, baseline:source.value}] };
  }

  async function collectGraphStyleEdits(entry, stylePaths, options, cache, proofFields = entry.binding?.savebackProof?.styleFields || {}) {
    const projection = {
      payload: entry.tab.payload,
      layout: entry.tab.layout,
      metadata: { title: entry.tab.title, type: entry.tab.type, uiState: entry.tab.uiState }
    };
    const groupedCount = entry.binding.component === 'box' && entry.binding.tableType === 'grouped'
      && entry.tab.payload.config?.tableFormat === 'grouped'
      ? Math.max(1, Number(entry.tab.payload.config.grouped?.replicatesPerGroup) || 1) : 1;
    const boxMarkerPaint = await collectBoxMarkerPaintEdits(entry, stylePaths, options, cache, groupedCount);
    const scatterSize = await collectPhysicalScatterSizeEdit(entry, stylePaths, options, cache);
    // Native grouped series share one style across all conditions. A local
    // condition override remains valid in .graph, but must never silently
    // overwrite its siblings when writing the original Prism series.
    for (const path of stylePaths) {
      const match = /^\/payload\/config\/(pointStyles|shapeStyles|summaryStyles)\/(\d+)\/([^/]+)$/.exec(path);
      if (!match || groupedCount === 1 || boxMarkerPaint?.paths.has(path)) continue;
      const first = Math.floor(Number(match[2]) / groupedCount) * groupedCount;
      const values = [];
      for (let offset = 0; offset < groupedCount; offset += 1) {
        const sibling = `/payload/config/${match[1]}/${first + offset}/${match[3]}`;
        let value = Shared.prismDocument.readJsonPointer(projection, sibling);
        if (value == null) {
          const baseline = await readGraphSeriesStyleBaseline(entry, sibling, options, cache);
          value = baseline.found ? baseline.value : null;
        }
        values.push(value);
      }
      if (!values.every(value => sameStyleValue(value, values[0]))) {
        throw new Error('Prism shares this style across conditions. Apply the same style to the whole group before saving to Prism.');
      }
    }
    const edits = [...(boxMarkerPaint?.edits || []), ...(scatterSize?.edits || [])];
    // Native parts-of-whole vertical slices encode chart type and direction
    // together. There is no independent writable stack-direction field.
    const pieTypePath = '/payload/config/chartType';
    const pieOrderPath = '/payload/config/stackOrder';
    if (entry.binding.component === 'pie' && stylePaths.some(path => path === pieTypePath || path === pieOrderPath)) {
      const config = projection.payload.config;
      const value = String(config?.chartType || '').toLowerCase();
      const source = await readGraphSeriesStyleBaseline(entry, pieTypePath, options, cache);
      if (!source.found) throw new Error('Prism Pie graph-type baseline is unavailable.');
      if (!['pie', 'donut', 'stacked'].includes(value)) throw new Error('The Prism proportion graph type is not recognized.');
      if (value === 'stacked' && config.stackOrder !== 'top-down') {
        throw new Error('Native vertical slices require top-to-bottom stacking.');
      }
      if (value !== 'stacked' && stylePaths.includes(pieOrderPath) && source.value === value) {
        throw new Error('Native radial graphs cannot store a separate inactive stack order.');
      }
      if (!sameStyleValue(source.value, value)) edits.push({ path: pieTypePath, value, baseline: source.value });
    }
    for (const path of stylePaths) {
      if (entry.binding.component === 'pie' && (path === pieTypePath || path === pieOrderPath)) continue;
      if(boxMarkerPaint?.paths.has(path)) continue;
      if(scatterSize?.paths.has(path)) continue;
      if(path.startsWith('/payload/config/legendText/')){
        const value = Shared.prismDocument.readJsonPointer(projection,path);
        const context = await graphSeriesStyleContext(entry,options,cache);
        const source = context && Shared.prismCodec.readLegendTextBaseline(context.bytes,path,context.styleOptions);
        if(!source?.found || value?.mode !== 'custom'){
          throw new Error('Prism legend text requires an existing qualified custom occurrence; mode conversion is not supported.');
        }
        if(!sameStyleValue(source.value,value)) edits.push({path,value,baseline:source.value});
        continue;
      }
      if(path.startsWith('/payload/config/legendMembership/')){
        const config=projection.payload.config;
        if(config.showLegend!==true || stylePaths.includes('/payload/config/showLegend')){
          throw new Error('Prism cannot independently encode the graph-wide legend switch and occurrence membership.');
        }
        const state=Shared.prismDocument.readJsonPointer(projection,path);
        if(state!=null && !['visible','hidden'].includes(state)){
          throw new Error('Prism selective visibility requires an existing legend object; absent or unresolved entries are not writable.');
        }
        const source=await readGraphSeriesStyleBaseline(entry,path,options,cache);
        if(!source.found || typeof source.value!=='boolean') throw new Error('Prism legend occurrence has no verified source identity.');
        const value=state!=='hidden';
        if(source.value!==value) edits.push({path,value,baseline:source.value});
        continue;
      }
      if(path==='/payload/config/showLegend' && proofFields['/payload/config/prismDatasetPresentation']?.some(record=>record.sourceDatasetId)){
        throw new Error('This Prism profile stores individual legend flags, not an independent graph-wide legend switch.');
      }
      if(path==='/payload/config/pointPlot/connectSummaries'){
        const config=projection.payload.config;
        const value=config?.pointPlot?.connectSummaries===true;
        const source=await readGraphSeriesStyleBaseline(entry,path,options,cache);
        if(!source.found) throw new Error('Prism summary connection visibility has no verified native baseline.');
        // An older disconnected archive may lack the dormant native paint.
        // Never enable a line that would use different ordinary defaults.
        const style=config.pointPlot?.connectionStyle;
        if(!style||style.opacity!==1||style.pattern!=='solid'){
          throw new Error('Prism summary connection visibility requires explicit uniform opaque solid connection styling.');
        }
        for(const field of ['color','thickness']){
          const stylePath='/payload/config/pointPlot/connectionStyle/'+field;
          const original=await readGraphSeriesStyleBaseline(entry,stylePath,options,cache);
          if(!original.found||style[field]==null
            ||(!sameStyleValue(style[field],original.value)&&!stylePaths.includes(stylePath))){
            throw new Error('Prism summary connection visibility must preserve the owned line style.');
          }
        }
        if(value!==source.value) edits.push({path,value,baseline:source.value});
        continue;
      }
      const globalPatternEdits = await collectGlobalBoxFillPatternEdits(entry, path, stylePaths, options, cache);
      if (globalPatternEdits) {
        edits.push(...globalPatternEdits);
        continue;
      }
      const globalBoxStyle = /^\/payload\/config\/(shapeGlobalStyle|summaryGlobalStyle)(?:\/|$)/.exec(path);
      if (globalBoxStyle && entry.binding.component === 'box') {
        const config = entry.tab.payload.config;
        const shape = globalBoxStyle[1] === 'shapeGlobalStyle';
        const locals = shape ? config.shapeStyles : config.summaryStyles;
        const fields = shape ? ['fill', 'borderColor', 'thickness'] : ['color', 'thickness'];
        const count = (entry.binding.viewDatasetIds?.length || entry.binding.datasetIds.length) * groupedCount;
        // A complete local object shadows the global object in Box's renderer.
        // Type presets clear old globals, while their explicit styles carry
        // every visible field through the ordinary per-series/type adapter.
        if (count > 0 && Array.from({ length: count }, (_, index) => index)
          .every(index => fields.every(field => locals?.[index]?.[field] != null))) continue;
        throw new Error('This Box global style still supplies a visible dataset field and needs an explicit native projection.');
      }
      if (path === '/payload/config/errorMode' && entry.binding.component === 'box'
        && entry.binding.tableType === 'grouped' && entry.tab.payload.config?.graphType === 'bar') {
        const value = entry.tab.payload.config.errorMode;
        if (!['upper', 'both'].includes(value)) throw new Error('This Prism error-bar direction is not supported.');
        const source = await readGraphSeriesStyleBaseline(entry, path, options, cache);
        if (!source.found) throw new Error('The Prism error-bar presentation is not recognized.');
        if (!sameStyleValue(source.value, value)) edits.push({ path, value, baseline: source.value });
        continue;
      }
      if (entry.binding.component === 'pie'
        && ['/payload/config/borderColor', '/payload/config/borderWidth',
          '/payload/config/outerBorderEnabled', '/payload/config/outerBorderColor', '/payload/config/outerBorderWidth'].includes(path)) {
        const value = Shared.prismDocument.readJsonPointer(projection, path);
        const source = await readGraphSeriesStyleBaseline(entry, path, options, cache);
        if (!source.found) throw new Error(`Prism Pie baseline is unavailable for ${path}.`);
        if (!sameStyleValue(source.value, value)) edits.push({ path, value, baseline: source.value });
        continue;
      }
      if (path === '/payload/config/barSummary') {
        const value = projection.payload?.config?.barSummary;
        const source = await readGraphSeriesStyleBaseline(entry, path, options, cache);
        if (!source.found) throw new Error('This Prism raw Bar uncertainty profile cannot be written.');
        if (source.value !== value) edits.push({ path, value, baseline: source.value });
        continue;
      }
      if (path === '/payload/config/individualSummary') {
        const value = projection.payload?.config?.individualSummary;
        const source = await readGraphSeriesStyleBaseline(entry, path, options, cache);
        if (!source.found || !Object.hasOwn(Shared.prismBinary.columnIndividualSummaries, value)) {
          throw new Error('This Prism individual-value summary cannot be written.');
        }
        if (source.value !== value) edits.push({ path, value, baseline: source.value });
        continue;
      }
      if (path === '/payload/config/graphType') {
        if (entry.binding.component !== 'box') throw new Error('This Prism graph type cannot be changed yet.');
        const value = String(projection.payload?.config?.graphType || '').toLowerCase();
        const source = await readGraphSeriesStyleBaseline(entry, path, options, cache);
        if (!source.found) throw new Error('The original Prism graph type is not recognized.');
        if (source.value !== value) edits.push({ path, value, baseline: source.value });
        continue;
      }
      if (path === '/payload/config/flipAxes') {
        if (entry.binding.component !== 'box' || String(entry.binding.tableType || '').toLowerCase() !== 'column') {
          throw new Error('Prism axis orientation is only mapped for Column graphs.');
        }
        const value = projection.payload?.config?.flipAxes === true;
        const source = await readGraphSeriesStyleBaseline(entry, path, options, cache);
        if (!source.found || typeof source.value !== 'boolean') {
          throw new Error('The original Prism axis orientation is not recognized.');
        }
        if (source.value !== value) edits.push({ path, value, baseline: source.value });
        continue;
      }
      const datasetPresentation = /^\/payload\/config\/prismDatasetPresentation(?:\/(\d+)\/(connectLines|xyPresentation|individualConnection|uncertaintyVisible|symbolsVisible|pointsVisible))?$/.exec(path);
      if(datasetPresentation){
        const field = datasetPresentation[2];
        const index = datasetPresentation[1] == null ? null : Number(datasetPresentation[1]);
        if(field && !['xyPresentation', 'individualConnection', 'connectLines', 'uncertaintyVisible'].includes(field)){
          throw new Error('This Prism XY plot setting has no validated save mapping.');
        }
        const config = entry.tab.payload.config || {};
        const records = Array.isArray(config.prismDatasetPresentation) ? config.prismDatasetPresentation : [];
        const sourceIds = Array.isArray(entry.binding.viewDatasetIds) && entry.binding.viewDatasetIds.length
          ? entry.binding.viewDatasetIds : entry.binding.datasetIds;
        const count = sourceIds.length;
        if(!['scatter', 'line'].includes(entry.binding.component) || records.length !== count){
          throw new Error('The Prism dataset presentation must identify each source dataset.');
        }
        const indexes = index == null ? records.map((_record, recordIndex) => recordIndex) : [index];
        const baselineRecords = entry.binding.savebackProof?.styleFields?.['/payload/config/prismDatasetPresentation'];
        const presentationModel = Shared.datasetPresentation || (typeof require === 'function' ? require('./datasetPresentation.js') : null);
        for (const recordIndex of indexes) {
          if(!Number.isInteger(recordIndex) || recordIndex < 0 || recordIndex >= records.length){
            throw new Error('The Prism dataset presentation index is out of range.');
          }
          // The proof treats arrays as a single value. Identify the edited
          // plot field before falling back to the XY display-mode mapping.
          const record = Shared.prismDocument.canonicalJsonValue(records[recordIndex]);
          const prior = baselineRecords?.[recordIndex];
          if (!field && (!Array.isArray(baselineRecords) || baselineRecords.length !== records.length
            || !prior || typeof prior !== 'object' || !record || typeof record !== 'object')) {
            throw new Error('The original Prism dataset presentation proof is unavailable.');
          }
          const changedKeys = field ? [] : Object.keys({ ...prior, ...record }).filter(key =>
            JSON.stringify(prior[key]) !== JSON.stringify(record[key]));
          if (!field && !changedKeys.length) continue;
          const presentationChanged = field === 'xyPresentation'
            || (!field && prior && record?.xyPresentation !== prior.xyPresentation);
          const connectionChanged = field === 'individualConnection'
            || (!field && prior && record?.individualConnection !== prior.individualConnection);
          const linesChanged = field === 'connectLines'
            || (!field && prior && record?.connectLines !== prior.connectLines);
          const uncertaintyChanged = field === 'uncertaintyVisible'
            || (!field && prior && record?.uncertaintyVisible !== prior.uncertaintyVisible);
          if(connectionChanged && linesChanged){
            throw new Error('Prism individual connection edits must change one native setting at a time.');
          }
          const activatingConnection = !field && entry.binding.component === 'line'
            && presentationChanged && connectionChanged && !linesChanged
            && prior.xyPresentation === 'mean-sd' && prior.individualConnection == null
            && prior.uncertaintyVisible === true && prior.connectLines === true
            && record.xyPresentation === 'individual' && record.connectLines === true
            && ['means', 'replicates'].includes(record.individualConnection)
            && record.uncertaintyVisible === false;
          const changedField = activatingConnection ? null : connectionChanged ? 'individualConnection'
            : linesChanged ? 'connectLines' : uncertaintyChanged && !presentationChanged ? 'uncertaintyVisible' : null;
          const coupledVisibility = presentationChanged && !changedField && typeof record.uncertaintyVisible === 'boolean';
          if(coupledVisibility && record.uncertaintyVisible !== presentationModel.xyModeHasUncertainty(record.xyPresentation)){
            throw new Error('Prism display mode edits require its corresponding native uncertainty visibility.');
          }
          if(!field && changedKeys.some(key =>
            key !== (changedField || 'xyPresentation') && !(coupledVisibility && key === 'uncertaintyVisible')
            && !(activatingConnection && key === 'individualConnection'))){
            throw new Error('Prism plot setting edits must preserve the rest of the plot presentation.');
          }
          const sourceId = records[recordIndex]?.sourceId || records[recordIndex]?.dataSetId
            || config.prismDatasetIds?.[recordIndex] || null;
          if((changedField || activatingConnection) && sourceId == null){
            throw new Error('The Prism XY plot setting requires a source dataset identity.');
          }
          const nativeIndex = sourceId == null ? recordIndex : sourceIds.findIndex(id => String(id) === String(sourceId));
          if(nativeIndex < 0){
            throw new Error('The Prism dataset presentation source identity is not present in the original graph.');
          }
          const fields = activatingConnection ? ['xyPresentation', 'individualConnection']
            : [changedField || 'xyPresentation'];
          for (const requestedField of fields) {
            const value = record?.[requestedField];
            const booleanField = requestedField === 'connectLines' || requestedField === 'uncertaintyVisible';
            if(value == null || (booleanField && typeof value !== 'boolean')){
              throw new Error(requestedField === 'individualConnection'
                ? 'The Prism individual connection target is not recognized.'
                : (booleanField ? 'The Prism XY plot visibility is not recognized.'
                  : 'The Prism XY display mode is not recognized.'));
            }
            const nativePath = requestedField === 'xyPresentation'
              ? `/payload/config/prismXYPresentation/${nativeIndex}`
              : `/payload/config/prismDatasetPresentation/${nativeIndex}/${requestedField}`;
            const baseline = await readGraphSeriesStyleBaseline(entry, nativePath, options, cache);
            const activates = activatingConnection && requestedField === 'individualConnection';
            if(!baseline.found || (activates ? baseline.value !== null : baseline.value == null)
              || (booleanField && typeof baseline.value !== 'boolean')
              || (activatingConnection && requestedField === 'xyPresentation' && baseline.value !== prior.xyPresentation)){
              throw new Error('The original Prism XY presentation is not recognized.');
            }
            if(!sameStyleValue(value, baseline.value)) edits.push({ path: nativePath, value, baseline: baseline.value });
          }
        }
        continue;
      }
      const presentationIndex = /^\/payload\/config\/prismXYPresentation\/(\d+)$/.exec(path);
      if (path === '/payload/config/prismXYPresentation' || presentationIndex) {
        const config = entry.tab.payload.config;
        const modes = config.prismXYPresentation;
        const viewCount = Array.isArray(entry.binding.viewDatasetIds) && entry.binding.viewDatasetIds.length
          ? entry.binding.viewDatasetIds.length : entry.binding.datasetIds.length;
        if (!['scatter', 'line'].includes(entry.binding.component)
          || !Array.isArray(modes) || modes.length !== viewCount) {
          throw new Error('The Prism XY presentation must identify each source dataset.');
        }
        if (presentationIndex) {
          const index = Number(presentationIndex[1]);
          if (index >= modes.length) throw new Error('The Prism XY presentation dataset index is out of range.');
          const baseline = await readGraphSeriesStyleBaseline(entry, path, options, cache);
          if (!baseline.found || !baseline.value) throw new Error('The original Prism XY presentation is not recognized.');
          if (!sameStyleValue(modes[index], baseline.value)) edits.push({ path, value: modes[index], baseline: baseline.value });
        } else {
          for (let index = 0; index < modes.length; index += 1) {
            const fieldPath = `${path}/${index}`;
            const baseline = await readGraphSeriesStyleBaseline(entry, fieldPath, options, cache);
            if (!baseline.found || !baseline.value) throw new Error('The original Prism XY presentation is not recognized.');
            if (!sameStyleValue(modes[index], baseline.value)) edits.push({ path: fieldPath, value: modes[index], baseline: baseline.value });
          }
        }
        continue;
      }
      if (/^\/payload\/config\/(?:showErrorBars|showGroupedReplicatePoints)$/.test(path)) {
        const hasPresentationEdit = stylePaths.some(fieldPath => (
          /^\/payload\/config\/prismXYPresentation(?:\/\d+)?$/.test(fieldPath)
          || /^\/payload\/config\/prismDatasetPresentation(?:\/\d+\/xyPresentation)?$/.test(fieldPath)
        ));
        if (!hasPresentationEdit) {
          throw new Error('Scatter display controls changed without a matching per-dataset presentation.');
        }
        continue;
      }
      if (path === '/payload/config/uncertaintyDisplay') {
          const hasPresentationEdit = entry.binding.component === 'line'
          && stylePaths.some(fieldPath => /^\/payload\/config\/(?:prismXYPresentation(?:\/\d+)?|prismDatasetPresentation(?:\/\d+\/individualConnection)?)$/.test(fieldPath));
        if (!hasPresentationEdit) {
          throw new Error('Line uncertainty display changed without a matching per-dataset presentation.');
        }
        continue;
      }
      const hiddenShape = /^\/payload\/config\/shapeStyles\/(\d+)\/(?:fill|borderColor|thickness)$/.exec(path);
      if (hiddenShape && entry.binding.component === 'box' && entry.tab.payload.config?.graphType === 'strip'
        && Shared.prismDocument.readJsonPointer(projection, path) == null) {
        const index = Number(hiddenShape[1]);
        const point = entry.tab.payload.config?.pointStyles?.[index];
        const summary = entry.tab.payload.config?.summaryStyles?.[index];
        if (point?.fill && (point.stroke || point.borderColor) && summary?.color) continue;
        throw new Error('The Strip graph still depends on the removed Box style.');
      }
      if (/^\/payload\/config\/(?:dotSize|alpha|markerFillAlpha|markerOutlineAlpha|fill|border|borderWidth)$/.test(path)) {
        const component = entry.binding.component;
        if (component === 'box' && path === '/payload/config/borderWidth') {
          const config = entry.tab.payload.config;
          if (entry.binding.tableType === 'grouped' && ['bar', 'box', 'violin'].includes(config.graphType)
            && stylePaths.includes('/payload/config/graphType')) continue;
          const count = Array.isArray(entry.binding.viewDatasetIds) && entry.binding.viewDatasetIds.length
            ? entry.binding.viewDatasetIds.length : entry.binding.datasetIds.length;
          const explicit = Array.from({ length: count }, (_, index) => {
            const point = config.pointStyles?.[index];
            const summary = config.summaryStyles?.[index];
            const shape = config.shapeStyles?.[index];
            return point && (point.borderWidth != null || point.strokeWidth != null)
              && summary?.thickness != null
              && (!['box', 'violin'].includes(config.graphType) || shape?.thickness != null);
          });
          if (explicit.every(Boolean)) continue;
          throw new Error('The Box default border is used by a dataset and cannot yet be translated.');
        }
        if (!['line', 'scatter'].includes(component)) throw new Error('Global styles require a component-specific projection.');
        const config = entry.tab.payload.config;
        const field = path.split('/').pop();
        if (field === 'borderWidth' && component !== 'scatter') throw new Error('This global Prism width needs a component-specific projection.');
        // Defaults and dataset overrides describe one rendered style. Expand
        // global changes through the same override precedence as the renderer;
        // never replace an explicit dataset setting with a global fallback.
        const context = await graphSeriesStyleContext(entry, options, cache);
        if (!context) throw new Error('Prism global style source is unavailable.');
        const targets = effectiveSeriesStyleTargets(config, component, context.styleOptions);
        for (const { key: styleKey, label } of targets) {
          const effective = effectiveDatasetStyle(config, component, styleKey, label);
          const attributes = component === 'line'
            ? { alpha: ['lineAlpha', 'markerAlpha'], dotSize: ['dotSize'], fill: ['markerFill'], border: ['lineStroke', 'markerStroke'] }
            : { alpha: ['alpha'], dotSize: ['size'], fill: ['fill'], border: ['borderColor'], borderWidth: ['borderWidth'] };
          const mappedAttributes = ['markerFillAlpha','markerOutlineAlpha'].includes(field) ? [field] : attributes[field];
          const values = Object.fromEntries(mappedAttributes.map(attribute => [attribute, effective[attribute]]));
          for (const [attribute, value] of Object.entries(values)) {
            const key = styleKey.replace(/~/g, '~0').replace(/\//g, '~1');
            const fieldPath = `/payload/config/${component === 'line' ? 'seriesStyles' : 'labelStyles'}/${key}/${attribute}`;
            const baseline = await readGraphSeriesStyleBaseline(entry, fieldPath, options, cache);
            if (!baseline.found || value == null) throw new Error(`Prism global style has no dataset baseline: ${fieldPath}.`);
            const normalized = ['dotSize', 'size', 'alpha', 'lineAlpha', 'markerAlpha', 'markerFillAlpha','markerOutlineAlpha','borderWidth'].includes(attribute) ? Number(value) : value;
            if (!sameStyleValue(normalized, baseline.value)) edits.push({ path: fieldPath, value: normalized, baseline: baseline.value });
          }
        }
        continue;
      }
      if (/^\/payload\/config\/(?:colors|borderColors|groupShapes)$/.test(path)) {
        const current = Shared.prismDocument.readJsonPointer(projection, path);
        const baseline = proofFields[path];
        if (current && typeof current === 'object' && !Array.isArray(current)) continue;
        if (!Array.isArray(current)) {
          throw new Error(`Imported Prism style array is unavailable: ${path}.`);
        }
        const count = Math.max(current.length, Array.isArray(baseline) ? baseline.length : 0);
        for (let index = 0; index < count; index += 1) {
          const value = current[index] ?? null;
          const original = Array.isArray(baseline) && index < baseline.length ? baseline[index] : undefined;
          if (original !== undefined && sameStyleValue(value, original)) continue;
          const fieldPath = `${path}/${index}`;
          const decoded = await readGraphSeriesStyleBaseline(entry, fieldPath, options, cache);
          const sourceBaseline = decoded.found ? decoded.value : original;
          if (sourceBaseline === undefined || value === null) {
            throw new Error(`Prism dataset style baseline is unavailable: ${fieldPath}.`);
          }
          if (sameStyleValue(value, sourceBaseline)) continue;
          edits.push({ path: fieldPath, value, baseline: sourceBaseline });
        }
        continue;
      }
      let value = Shared.prismDocument.readJsonPointer(projection, path);
      const proofBaseline = Object.prototype.hasOwnProperty.call(proofFields, path) ? proofFields[path] : undefined;
      if (proofBaseline !== undefined && sameStyleValue(value, proofBaseline)) continue;
      const decoded = await readGraphSeriesStyleBaseline(entry, path, options, cache);
      if (value == null) {
        const label = path.split('/')[4]?.replace(/~1/g, '/').replace(/~0/g, '~');
        const renamed = cache.get(String(entry.binding.graphId))?.styleOptions?.renamedLabels || [];
        if (renamed.includes(label)) continue;
      }
      if (value == null) {
        const parts = path.split('/').map(value => value.replace(/~1/g, '/').replace(/~0/g, '~'));
        if (['seriesStyles', 'labelStyles'].includes(parts[3]) && ['line', 'scatter'].includes(entry.binding.component)) {
          const attribute = parts[3] === 'seriesStyles' ? ({ fill: 'markerFill', stroke: 'markerStroke', borderColor: 'markerStroke' }[parts[5]] || parts[5]) : parts[5];
          value = effectiveDatasetStyle(entry.tab.payload.config, entry.binding.component, parts[4])[attribute];
        }
      }
      const baseline = decoded.found ? decoded.value : proofBaseline;
      if (baseline === undefined || value == null) {
        throw new Error(`Prism dataset style baseline is unavailable: ${path}.`);
      }
      if (sameStyleValue(value, baseline)) continue;
      edits.push({ path, value, baseline });
    }
    for (const edit of edits) await verifyDistributionSummaryEdit(entry, edit, options, cache);
    return edits;
  }

  // An edited ordinary Box recipe is resolved against immutable native
  // identities, not against the imported display labels or cached results.
  async function collectAnalysisTransition(entry,options,sourceGroup){
    const {binding,tab}=entry, proof=binding.savebackProof, c=tab.payload?.config;
    const failure=message=>({tabId:snapshotTabId(tab),graphId:binding.graphId||'',
      reason:'unsupported-source-state-changed',paths:['/payload/config/prismAnalysisEdit'],guidance:message});
    if(binding.component!=='box'||tab.type!=='box'||tab.payload?.type!=='box'
      ||binding.sourceFormat!=='prism'||!options.zip||proof?.schemaVersion!==7
      ||!sourceGroup?.editableEntries.includes(entry)
      ||binding.sourceTableOnly||binding.retentionOnly||binding.tableRetentionOnly){
      return [failure('Edited native analysis requires a verified canonical source and graph owner.')];
    }
    const compare=await Shared.prismDocument.compareSavebackProof(proof,tab.payload,tab.layout,
      {title:tab.title,type:tab.type,uiState:tab.uiState});
    const owner=Shared.prismCapabilities.getAnalysisOwnerContract(binding.component);
    const sourceDataChanged=sourceGroup.changed===true;
    if(!owner?.transitionPathsByClass||options.document.formatVersion!==owner.formatVersion
      ||(sourceDataChanged&&!owner.allowSourceEdits)
      ||(compare.reason!=='unsupported-source-state-changed'&&compare.valid!==true)){
      return [failure('This analysis transition cannot yet be combined with other native changes.')];
    }
    const index=await archiveSourceIndex(options.zip,options.document);
    const id=c.prismImportedAnalysisId, analysis=index.analysesByUid.get(id);
    const bridge=c.prismAnalysisBridge, codec=analysisCodec();
    const intent=codec.normalizeAnalysisEditIntent(c.prismAnalysisEdit,bridge);
    const table=prismSourceModel.resolveEditableSourceTable(index,binding);
    if(!intent||intent.analysisId!==id||!analysis||!table
      ||!sameStyleValue(bridge.nativeDescriptor?.sheet,analysis.raw)
      ||!sameStyleValue(bridge.nativeDescriptor?.parameters,analysis.parameters)
      ||!equalIds(bridge.datasetIds,analysis.inputDatasetUids)
      ||!equalIds(binding.viewDatasetIds,binding.datasetIds)
      ||!equalIds(analysis.inputSheets,[binding.dataSheetId])){
      return [failure('Edited native analysis identity or source baseline is unresolved.')];
    }
    const paths=owner.transitionPathsByClass[analysis.analysisClass];
    if(!paths||(sourceDataChanged&&!['T_TESTS_AND_NONPARAMETRIC','ONE_WAY_ANOVA'].includes(analysis.analysisClass))
      ||compare.changedPaths.some(path=>!paths.includes(path)&&!(sourceDataChanged&&path==='/payload/data'))){
      return [failure('Edited native analysis class or combined state is not qualified.')];
    }
    const decoded=codec.readAnalysisOwnerTransition(analysis,binding,tab.payload,{table,index});
    if(!decoded.request) return [failure(decoded.reason)];
    const {inputDatasetUids,design}=decoded.request;
    const originalDesign=analysis.parameters.content.experimentalDesign;
    if(sourceDataChanged&&analysis.analysisClass==='T_TESTS_AND_NONPARAMETRIC'
      &&(originalDesign==='MANN_WHITNEY_TEST'||design==='MANN_WHITNEY_TEST'
      ||(design===originalDesign&&equalIds(inputDatasetUids,analysis.inputDatasetUids)))){
      return [failure('Combined source and recipe edits require a qualified retained-estimation transition.')];
    }
    const changes=[];
    if(sourceDataChanged) changes.push({tabId:snapshotTabId(tab),graphId:binding.graphId,
      reason:'table-data',expectedGraphBinaryHash:proof.prismGraphBinaryHash,paths:[]});
    if(compare.localPaths.length) changes.push({tabId:snapshotTabId(tab),graphId:binding.graphId,
      reason:'graphitix-local-differences',paths:[],localPaths:compare.localPaths});
    if(decoded.unchanged===true||(!decoded.request.comparison&&equalIds(inputDatasetUids,analysis.inputDatasetUids)
      &&design===analysis.parameters.content.experimentalDesign)){
      if(compare.changedPaths.includes('/payload/config/stats/resamplingMode'))
        return [failure('This statistical calibration change has no native inverse.')];
      return changes;
    }
    changes.push({tabId:snapshotTabId(tab),graphId:binding.graphId,analysisId:id,
      reason:'analysis-transition',expectedGraphBinaryHash:proof.prismGraphBinaryHash,
      sourceDataChanged,request:{...decoded.request,sourceDataChanged},paths:[],edits:compare.changedPaths.filter(path=>path.startsWith('/payload/config/stats/'))
        .map(path=>({path,value:Shared.prismDocument.readJsonPointer({payload:tab.payload},path)}))});
    return changes;
  }

  // Resolve the ordinary mixed-lineage OLS owner once for all qualified
  // parameter edits, with exact native descriptor and physical roles.
  function resolveOlsOwnerRecipe(index,entry,kind){
    const {binding,tab}=entry,codec=analysisCodec(),payload=tab.payload;
    const field=binding.component==='scatter'?'stats':binding.component==='line'?'regression':null;
    const bridges=payload?.config?.prismAnalysisBridges;
    if(!field||binding.component!==tab.type||binding.component!==payload?.type
      ||!Array.isArray(bridges)||bridges.length!==1||binding.sourceFormat!=='prism'
      ||binding.sourceTableOnly||binding.retentionOnly||binding.tableRetentionOnly
      ||!binding.graphId||binding.tableType!=='xy'
      ||binding.dataFormat!==(kind==='prediction'?'y_single':'y_replicates')) return null;
    const bridge=codec.parameterOnlyBridge(bridges[0]);
    const analysis=index.analysesByUid.get(bridge?.analysisId);
    if(!analysis||analysis.analysisClass!=='SIMPLE_LINEAR_REGRESSION'
      ||!sameStyleValue(bridge.nativeDescriptor.parameters,analysis.parameters)
      ||!sameStyleValue(bridge.nativeDescriptor.sheet,analysis.raw)
      ||!equalIds(analysis.inputSheets,[binding.dataSheetId])
      ||!equalIds(analysis.inputDatasetUids,binding.datasetIds)
      ||!equalIds(binding.viewDatasetIds,binding.datasetIds)) return null;
    const options={component:binding.component,rows:payload.data,sourceBinding:binding,
      exclusions:payload.exclusions};
    return {bridge,analysis,options,field};
  }

  function resolveOlsTransitionRecipe(index,entry,kind){
    const owner=resolveOlsOwnerRecipe(index,entry,kind);
    if(!owner) return null;
    const {bridge,analysis,options,field}=owner;
    const codec=analysisCodec(),payload=entry.tab.payload;
    if(kind==='curve-confidence'){
      const origin=codec.planNativeXYLinearRegression([bridge],options);
      const settings=payload.config.regression?.curveConfidenceLevel;
      const edit=codec.planNativeOlsCurveConfidenceParameterEdit([bridge],options,settings);
      return origin&&edit?.changed?{bridge,analysis,options,origin:origin.controls.curveConfidenceLevel,settings,edit}:null;
    }
    const origin=codec.planNativeXYLinearRegression([bridge],{...options,predictionReportImport:true});
    const settings=payload.config[field]?.predictionSettings;
    const edit=codec.planNativeLinearPredictionParameterEdit([bridge],options,settings);
    return origin?.predictionSettings&&edit?.changed?{bridge,analysis,options,origin:origin.predictionSettings,settings,edit}:null;
  }

  async function collectOlsTransition(entry,options,group,comparison){
    const {binding,tab}=entry,proof=binding.savebackProof;
    const field=binding.component==='scatter'?'stats':binding.component==='line'?'regression':null;
    const path='/payload/config/'+field+'/predictionSettings';
    if(!field) return null;
    const prediction=comparison.changedPaths?.some(key=>key===path||key.startsWith(path+'/'));
    const band=comparison.changedPaths?.some(key=>key==='/payload/config/regression/curveConfidenceLevel');
    if(!prediction&&!band) return null;
    const kind=prediction?'prediction':'curve-confidence';
    const failure=guidance=>[{tabId:snapshotTabId(tab),graphId:binding.graphId,
      reason:'unsupported-source-state-changed',paths:comparison.changedPaths,guidance}];
    if(!options.zip||proof?.schemaVersion!==7||!group?.editableEntries.includes(entry)||group.changed
      ||binding.prismProfile?.formatVersion!==options.document.formatVersion)
      return failure('OLS parameter edits require unchanged canonical native observations and a complete graph baseline.');
    const index=await archiveSourceIndex(options.zip,options.document);
    const recipe=resolveOlsTransitionRecipe(index,entry,kind);
    if(!recipe) return failure('These OLS settings have no qualified native parameter inverse.');
    const verified=prediction?await Shared.prismDocument.verifyXYPredictionRecipeTransition(proof,tab.payload,tab.layout,
      {title:tab.title,type:tab.type,uiState:tab.uiState},recipe.origin,comparison):
      Shared.prismDocument.verifyXYCurveConfidenceRecipeTransition(proof,tab.payload,recipe.origin,comparison);
    if(!verified) return failure('OLS report or other owner state is not verified. Recalculate, or reimport to establish the current baseline.');
    const view=tab.dataBindings?.[0],projection=view?.projection;
    const evidence=Shared.linkedDatasets.sourceAxes.resolveOwner(tab.payload,view,{
      id:tab.datasetId,revision:Number.isSafeInteger(tab.linkedDatasetRevision)?tab.linkedDatasetRevision:0,
      cells:tab.linkedSourceData,rowIds:projection?.sourceRowIds??tab.linkedSourceRows?.ids,
      columnIds:projection?.sourceColumnIds??tab.linkedSourceColumns?.ids});
    const reportVerified=evidence&&(prediction?
      analysisCodec().verifyNativeLinearPredictionReport(recipe.bridge,recipe.options,verified.settings,
        verified.view.summary.report,evidence):
      analysisCodec().verifyNativeOlsCurveConfidenceReport(recipe.bridge,recipe.options,verified.settings,tab.payload));
    if(!reportVerified)
      return failure('OLS report does not match an independent computation from native observations.');
    const changes=[];
    if(verified.localPaths.length) changes.push({tabId:snapshotTabId(tab),graphId:binding.graphId,
      reason:'graphitix-local-differences',paths:[],localPaths:verified.localPaths});
    changes.push({tabId:snapshotTabId(tab),graphId:binding.graphId,analysisId:recipe.analysis.uid,
      reason:'analysis-transition',expectedGraphBinaryHash:proof.prismGraphBinaryHash,
      sourceDataChanged:false,request:prediction?{predictionSettings:verified.settings}:{curveConfidenceLevel:verified.settings},paths:[],
      edits:[{path:verified.path,value:verified.settings,baseline:recipe.origin}]});
    return changes;
  }

  function validMinorPolicyCount(value) {
    return value === 'auto' || Shared.prismBinary.isFullMinorTickCount(value);
  }

  async function planNativeMinorDensity(entry, comparison, options, cache, axis, pathFor, touches, count) {
    const bytes = await readGraphBaselineBytes(entry, options, cache);
    const outer = bytes && Shared.prismBinary.parseOuter(bytes);
    const role = axis === 'x' ? 'x' : 'primaryY';
    const density = outer && Shared.prismBinary.extractAxisSemantics(outer)?.[role]?.minorTickDensity;
    if (!density) return null;
    const baseline = density.mode === 'automatic' ? 'auto' : density.subdivisions;
    const countPath = pathFor('minorTickSubdivisions');
    if (entry.binding.savebackProof.numericFields[countPath] !== baseline) return null;
    const intervalPath = pathFor('tickInterval');
    const suffix = axis.toUpperCase();
    const dependencies = [intervalPath, ...['tickStart', 'tickOriginPolicy', 'autoRangeHint', 'notation',
        'manualMin', 'manualMax', 'logEnabled', 'logBase'].map(pathFor),
      '/payload/config/axis/brokenAxis', `/payload/config/axis/${axis}Min`, `/payload/config/axis/${axis}Max`,
      `/payload/config/${axis}Min`, `/payload/config/${axis}Max`, '/payload/config/logScale', '/payload/config/logBase',
      `/payload/config/log${suffix}`, `/payload/config/logBase${suffix}`, '/payload/config/flipAxes',
      '/payload/config/logDisplayPolicy', `/payload/config/logPlusOne${suffix}`, '/payload/config/logPlusOne'];
    const changedDependencies = dependencies.filter(touches);
    const range = Shared.prismBinary.extractAxisRanges(outer)?.[role];
    if (touches(countPath)) {
      // X automatic density is read-qualified only; preserve its original
      // authority without granting an unverified mode transition.
      if (axis === 'x' && (density.mode === 'automatic' || count === 'auto')) return null;
      if (changedDependencies.length || !comparison.numericPaths?.includes(countPath)) return null;
      return { countEdit: { path: countPath, baseline, value: count, minorDensityAuthority: 'full' } };
    }
    const independentInterval = axis === 'y' && range?.tickStart === range?.min && changedDependencies.length === 1
      && changedDependencies[0] === intervalPath && comparison.numericPaths?.includes(intervalPath);
    if (!changedDependencies.length || independentInterval) {
      return { intervalPath: independentInterval && density.mode === 'automatic' ? intervalPath : null };
    }
    return null;
  }

  function hasNativeMinorPolicyBaseline(proof, pathFor) {
    return proof?.numericFields?.[pathFor('minorTicks')] === true
      && validMinorPolicyCount(proof.numericFields[pathFor('minorTickSubdivisions')])
      && proof.numericFields[pathFor('minorTickSpacing')] === 'equal'
      && Shared.prismDocument.matchesSavebackFingerprint(proof, pathFor('minorTickExtent'), 'full');
  }

  // Verify original native policy and ordinary owner proof before admitting
  // an unchanged policy, a count-mode command, or a dependent interval edit.
  // Legacy numeric projections do not gain the full-edge policy authority.
  async function collectMinorPolicyPlan(entry, comparison, options, cache) {
    const { binding, tab } = entry;
    const config = tab.payload?.config || {};
    const axisConfig = config.axis || {};
    const nested = binding.component === 'box';
    const proof = binding.savebackProof;
    const changed = comparison.allChangedPaths;
    const touches = path => changed?.some(key => key === path || key.startsWith(path + '/') || path.startsWith(key + '/'));
    const blocked = [];
    let intervalPath = null;
    const countEdits = [];
    for (const axis of ['x', 'y']) {
      const suffix = axis.toUpperCase();
      const field = key => nested ? axisConfig[key]?.[axis] : axisConfig[key + suffix];
      const pathFor = key => '/payload/config/axis/' + key + (nested ? '/' + axis : suffix);
      const fixedPolicy = { minorTicks: true, minorTickSpacing: 'equal', minorTickExtent: 'full' };
      const fixedPaths = Object.keys(fixedPolicy).map(pathFor);
      const policyPaths = [...fixedPaths, pathFor('minorTickSubdivisions')];
      const baselinePolicy = hasNativeMinorPolicyBaseline(proof, pathFor);
      const active = (!nested || axis === (config.flipAxes ? 'x' : 'y'))
        && (binding.component !== 'pie' || (config.chartType === 'stacked' && axis === 'y'));
      const count = field('minorTickSubdivisions');
      const requested = active && field('minorTicks') === true ? [
        ...(count === 'auto' ? [pathFor('minorTickSubdivisions')] : []),
        ...(field('minorTickExtent') === 'full' ? [pathFor('minorTickExtent')] : [])
      ] : [];
      if (!requested.length && !baselinePolicy) continue;
      const qualifiedComponent = axis === 'x' ? ['line', 'scatter'].includes(binding.component)
        : ['line', 'scatter', 'box'].includes(binding.component);
      if (active && baselinePolicy && Array.isArray(changed) && qualifiedComponent
        && validMinorPolicyCount(count)
        && Object.entries(fixedPolicy).every(([key, value]) => field(key) === value)
        && !fixedPaths.some(touches)) {
        const plan = await planNativeMinorDensity(entry, comparison, options, cache, axis, pathFor, touches, count);
        if (plan) {
          if (plan.intervalPath) intervalPath = plan.intervalPath;
          if (plan.countEdit) countEdits.push(plan.countEdit);
          continue;
        }
      }
      blocked.push(...(requested.length ? requested : policyPaths.filter(touches)));
      if (!requested.length && !policyPaths.some(touches)) blocked.push(pathFor('minorTickSubdivisions'));
    }
    return { blocked: [...new Set(blocked)], intervalPath, countEdits };
  }

  // The ordinary baseline identifies the projection version without changing
  // historical archive proofs. Re-derive it from the exact retained graph;
  // do not infer native authority from a user-selected Edge reference.
  async function planCalibratedXYTickPaint(entry, options, cache) {
    const {binding, tab} = entry;
    if(!['line', 'scatter'].includes(binding.component)) return null;
    const proof = binding.savebackProof;
    const config = tab.payload?.config?.axis || {};
    const pathFor = field => '/payload/config/axis/' + field;
    const baselineEdge = ['X', 'Y'].some(axis =>
      Shared.prismDocument.matchesSavebackFingerprint(proof, pathFor('tickLengthReference' + axis), 'edge'));
    if(!baselineEdge) return null;
    const paths = ['X', 'Y'].flatMap(axis =>
      ['majorTickLength', 'minorTickLengthPercent', 'minorTickStroke', 'tickLengthReference'].map(field => pathFor(field + axis)));
    const failure = guidance => ({blocked: paths, guidance});
    if(proof?.schemaVersion !== 7 || binding.sourceFormat !== 'prism' || options.document?.formatVersion !== '1-2-0'){
      return failure('Physical XY tick appearance requires the calibrated native source and current owner proof.');
    }
    const bytes = await readGraphBaselineBytes(entry, options, cache);
    const reader = Shared.prismBinary;
    const native = bytes && reader.extractCalibratedXYTickPaintProfile(reader.parseOuter(bytes));
    const expected = Shared.prismCapabilities.projectCalibratedXYTickPaint(native);
    if(!expected || !Shared.prismDocument.matchesSavebackFingerprint(proof, pathFor('strokeWidth'), expected.strokeWidth)){
      return failure('The physical XY stroke baseline is not verified.');
    }
    const capabilities = Shared.prismCapabilities;
    const widthPath = pathFor('strokeWidth');
    const points = capabilities.invertCalibratedXYStrokeWidth(config.strokeWidth);
    if(points === null) return {blocked: [widthPath], guidance: 'Physical XY axis width must be exactly representable by a calibrated even-unit native stroke.'};
    const target = { strokeUnits: (points + 1) * 6, codes: {} };
    const translations = { [widthPath]: capabilities.strokeWidthToCssPixels(points) };
    const coupledPaths = [];
    for(const axis of ['x', 'y']){
      const suffix = axis.toUpperCase();
      const fields = Object.keys(expected[axis]);
      if(!fields.every(field => Shared.prismDocument.matchesSavebackFingerprint(proof,
        pathFor(field + suffix), expected[axis][field]))){
        return failure('The physical XY tick baseline is not verified.');
      }
      // Length and minor percentage are one native code. An ordinary edit
      // must specify the exact representable pair; never snap either field.
      const code = [2, 3, 4, 5].find(candidate => {
        const paint = capabilities.projectCalibratedXYTickPaint({strokeUnits: target.strokeUnits,
          codes: {x: candidate, y: candidate}})[axis];
        return fields.every(field => config[field + suffix] === paint[field]);
      });
      if(code === undefined) return failure('Physical tick appearance requires a representable native length and minor percentage pair.');
      target.codes[axis] = code;
      translations[pathFor('majorTickLength' + suffix)] = 2 * code + 2;
      coupledPaths.push(pathFor('minorTickLengthPercent' + suffix));
    }
    // Independent native policy/geometry codecs still own their respective
    // admission rules. Verify the complete physical projection on their
    // actual final candidate instead of guessing at dependent paths.
    return {target, translations, coupledPaths};
  }

  async function collectStateChanges(bindings, options = {}) {
    const changes = [];
    const legacyAxisBaselines = new Map();
    const numericBaselineCache = new Map();
    const seriesStyleBaselineCache = new Map();
    for (const entry of bindings) {
      const binding = entry.binding;
      const proof = binding?.savebackProof;
      const sourceGroup = options.sourceGroups?.get(binding?.tableId);
      const sourceProof = sourceGroup?.entries.includes(entry) ? sourceGroup.proof : null;
      if(entry.tab.payload?.config?.prismAnalysisEdit != null){
        changes.push(...await collectAnalysisTransition(entry,options,sourceGroup));
        continue;
      }
      const sourceRole = Shared.prismDocument.nativeSourceRole(binding,entry.tab.dataBindings?.[0]);
      const computed = sourceRole === 'computed-primary';
      const sourceChanged = !!sourceProof && sourceGroup.changed;
      const retainedMatrixChanged = binding.retainedSourceMatrixHash
        && (!Array.isArray(entry.tab.linkedSourceData)
          || await Shared.prismDocument.sourceMatrixHash(entry.tab.linkedSourceData)!==binding.retainedSourceMatrixHash);
      if (binding.retentionOnly) {
        const retained = await Shared.prismDocument.compareRetentionProof(options.descriptor,binding,entry.tab);
        if (!retained.valid || sourceChanged || sourceGroup?.changed || retainedMatrixChanged) {
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'unsupported-source-state-changed',paths:retained.changedPaths?.length
              ? retained.changedPaths : sourceChanged || sourceGroup?.changed || retainedMatrixChanged ? ['/payload/data'] : [],
            guidance:retained.reason==='missing-preservation-baseline'
              ? 'This retained tab has no original preservation baseline. Reimport the Prism project.'
              : 'An unsupported retained native object has changed; save as .graph to preserve its edits.'});
        } else if (retained.localPaths?.length) {
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'graphitix-local-differences',paths:[],localPaths:retained.localPaths});
        }
        continue;
      }
      if(binding.sourceComputation?.kind==='grouped-cell-reduction'){
        const comparison=await Shared.prismDocument.compareSavebackProof(proof,entry.tab.payload,entry.tab.layout,
          {title:entry.tab.title,type:entry.tab.type,uiState:entry.tab.uiState});
        const tickCountPath='/payload/config/matrixAppearance/colorBarTickCount';
        const supportedPaths=new Set(['/payload/config/colors/palette',
          '/payload/config/colors/scale/min','/payload/config/colors/scale/max','/payload/config/matrixExtentPt',tickCountPath]);
        const recipeMatches=Shared.prismDocument.matchesGroupedReductionRecipe(binding,entry.tab);
        const sourceEffect=sourceGroup?.groupedSourceEffect;
        const colors=entry.tab.payload.config?.colors;
        const fixedTickCount=entry.tab.payload.config?.matrixAppearance?.colorBarTickCount;
        const automaticRange=colors?.scale?.min==null||colors?.scale?.max==null;
        const changedRangePaths=(comparison.changedPaths||[]).filter(path=>
          path==='/payload/config/colors/scale/min'||path==='/payload/config/colors/scale/max');
        if(Number.isInteger(fixedTickCount)&&changedRangePaths.length){
          const nativeTickCount=await readGraphSeriesStyleBaseline(entry,tickCountPath,options,seriesStyleBaselineCache);
          const min=colors?.scale?.min,max=colors?.scale?.max;
          const fullyAutomaticRange=min==null&&max==null;
          const fullyManualRange=Number.isFinite(min)&&Number.isFinite(max)&&min<max;
          if(fixedTickCount!==3||!nativeTickCount.found||nativeTickCount.value!==3
            ||(!fullyAutomaticRange&&!fullyManualRange)){
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'unsupported-source-state-changed',paths:[...changedRangePaths,tickCountPath],
              displayPaths:['quantitative color range','color-bar tick count'],
              guidance:'A changed range can retain fixed ticks only for the verified three-label automatic or fully manual range. Set ticks to Auto or save as .graph.'});
            continue;
          }
        }
        if(comparison.changedPaths?.includes(tickCountPath)){
          const nativeTickCount=await readGraphSeriesStyleBaseline(entry,tickCountPath,options,seriesStyleBaselineCache);
          if(!Number.isInteger(fixedTickCount)||!nativeTickCount.found||nativeTickCount.value!==fixedTickCount){
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'unsupported-source-state-changed',paths:[tickCountPath],
              guidance:'A Prism copy can preserve only its existing color-bar tick count. Choose that count or save as .graph.'});
            continue;
          }
        }
        if(Number.isInteger(fixedTickCount)&&automaticRange&&(sourceEffect||!recipeMatches)){
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'unsupported-source-state-changed',paths:['/payload/config/matrixAppearance/colorBarTickCount'],
            guidance:'This automatic grouped Heatmap range cannot be copied with a fixed color-bar tick count. Set Color bar tick count to Auto first.'});
          continue;
        }
        const sourceVerified=!!sourceProof && sourceGroup.verifiedDerivedEntries.includes(entry)
          && ((!sourceChanged&&!retainedMatrixChanged&&!sourceGroup.exclusionEffect)||!!sourceEffect);
        let transition=null;
        if(sourceVerified&&(!recipeMatches||sourceEffect)&&options.zip){
          const nativeRecipe={};
          for(const key of ['method','rowLabelMode','columnLabelMode']){
            const path='/dataBindings/0/computed/'+key;
            const baseline=await readGraphSeriesStyleBaseline(entry,path,options,seriesStyleBaselineCache);
            if(baseline.found) nativeRecipe[key]=baseline.value;
          }
          transition=await Shared.prismDocument.verifyGroupedReductionRecipeTransition(binding,entry.tab,nativeRecipe,sourceEffect);
        }
        const generatedPaths=new Set(transition?['/payload/data','/payload/dataViews/views']:[]);
        if(!sourceVerified || ((!recipeMatches||sourceEffect)&&!transition) || !comparison.allChangedPaths
          || (!comparison.valid&&!transition)
          || comparison.changedPaths.some(path=>!supportedPaths.has(path)&&!generatedPaths.has(path))){
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'unsupported-source-state-changed',paths:[...new Set([
              ...(comparison.changedPaths||[]),...(!recipeMatches?['/dataBindings/0/computed']:[]),
              ...(!sourceProof||sourceChanged||retainedMatrixChanged?['/payload/data']:[]),
              ...(sourceGroup?.exclusionEffect?['/payload/exclusions']:[])])],
            guidance:'Native grouped Heatmap copy requires a verified recipe, quantitative style or complete source dependency transaction.'});
          continue;
        }
        if(comparison.localPaths?.length) changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
          reason:'graphitix-local-differences',paths:[],localPaths:comparison.localPaths});
        {
          const edits=[...(transition?.edits||[])];
          for(const path of comparison.changedPaths.filter(path=>supportedPaths.has(path))){
            const source=await readGraphSeriesStyleBaseline(entry,path,options,seriesStyleBaselineCache);
            if(!source.found) throw new Error(`Prism grouped Heatmap baseline is unavailable for ${path}.`);
            const value=Shared.prismDocument.readJsonPointer({payload:entry.tab.payload},path);
            edits.push({path,value,baseline:source.value});
          }
          if(sourceEffect){
            const shape=sourceEffect.shapeEdits.get(entry);
            if(shape) edits.push(shape);
            const range=sourceEffect.ranges.get(entry);
            const domain=Shared.linkedDatasets.groupedReductionDomain(entry.tab.payload.data);
            if(!range||!domain) throw new Error('Grouped source has no verified native reduction range.');
            for(const [key,auto] of [['min','autoMin'],['max','autoMax']]){
              const path='/payload/config/colors/scale/'+key;
              if(range[auto]&&range[key]!==domain[key]&&!edits.some(edit=>edit.path===path)){
                // Refresh the native resolved bound without changing the
                // ordinary automatic endpoint policy.
                edits.push({path,baseline:null,value:null});
              }
            }
          }
          if(edits.length) changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'decoded-fields',expectedGraphBinaryHash:proof.prismGraphBinaryHash,paths:[],
            edits});
        }
        continue;
      }
      let geometryComparison;
      if (sourceRole === 'dependent-raw') {
        const comparison = await Shared.prismDocument.compareSavebackProof(proof,entry.tab.payload,entry.tab.layout,
          {title:entry.tab.title,type:entry.tab.type,uiState:entry.tab.uiState});
        const verifiedSourceEdit = (sourceChanged||!!sourceGroup?.exclusionEffect) && sourceGroup?.verifiedFrequencyEntries?.includes(entry);
        const unchangedNative = !sourceChanged && !retainedMatrixChanged
          && comparison.valid && comparison.changedPaths?.every(Shared.prismDocument.isAxisLengthPath);
        let verified=verifiedSourceEdit?sourceGroup.frequencyRecipeTransitions.get(entry):null;
        if(!sourceChanged&&!retainedMatrixChanged&&sourceProof
          && options.zip&&Shared.prismDocument.isFrequencySourceCopyCandidate(binding,entry.tab.dataBindings?.[0])
          && comparison.changedPaths?.some(path=>path.startsWith('/payload/config/frequency/'))){
          const index=await archiveSourceIndex(options.zip,options.document);
          const origin=resolveFrequencyRecipeOrigin(index,binding);
          if(origin) verified=await Shared.prismDocument.verifyFrequencyRecipeTransition(proof,entry.tab.payload,entry.tab.layout,
            {title:entry.tab.title,type:entry.tab.type,uiState:entry.tab.uiState},origin.frequencySettings);
        }
        if(!verified && !verifiedSourceEdit && !unchangedNative){
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'unsupported-source-state-changed',paths:comparison.changedPaths?.length
              ? comparison.changedPaths : sourceChanged || retainedMatrixChanged ? ['/payload/data'] : [],
            guidance:'Native frequency copy requires a verified observation or recipe transition and unchanged unsupported graph settings.'});
          continue;
        }
        const localPaths = verified?.localPaths ?? comparison.localPaths;
        if(localPaths?.length) changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
          reason:'graphitix-local-differences',paths:[],localPaths});
        if(verifiedSourceEdit) changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
          reason:'table-data',expectedGraphBinaryHash:proof.prismGraphBinaryHash,paths:[]});
        if(verified?.edits.length) changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
          analysisId:binding.derivedFrequency.analysisId,
          reason:'analysis-transition',expectedGraphBinaryHash:proof.prismGraphBinaryHash,
          sourceDataChanged:!!verifiedSourceEdit,request:{graphId:binding.graphId,frequencySettings:verified.target,
            domain:verified.domain,sourceDataChanged:!!verifiedSourceEdit},paths:[],edits:verified.edits});
        // Only the graph edits remain. Use the same physical baseline,
        // legend projection and paired-axis codec as every Cartesian owner.
        const lengths = comparison.numericPaths.filter(Shared.prismDocument.isAxisLengthPath);
        if(!lengths.length) continue;
        geometryComparison = { ...comparison, changedPaths:lengths, numericPaths:lengths,
          unrelatedPaths:comparison.unrelatedPaths.filter(Shared.prismDocument.isAxisLengthPath),
          dataPaths:[], analysisPaths:[], localPaths:[] };
      }
      if(binding.sourceTableOnly&&(!sourceProof||computed||!Array.isArray(entry.tab.linkedSourceData))){
        changes.push({tabId:snapshotTabId(entry.tab),graphId:'',reason:'missing-baseline-proof',paths:['/payload/data']});
        continue;
      }
      if (binding.sourceTableOnly) {
        // A data-only owner has no native graph or native analysis settings.
        // Its canonical source proof, not a rendered graph snapshot, owns data.
        changes.push({tabId:snapshotTabId(entry.tab),graphId:'',reason:'graphitix-local-differences',
          paths:[],localPaths:['/payload/config','/payload/stats','/layout'],
          guidance:'This source table has no native graph. Graphitix graph and analysis settings remain local to the .graph file.'});
        if (sourceChanged) changes.push({tabId:snapshotTabId(entry.tab),graphId:'',reason:'table-data',paths:[]});
        continue;
      }
      const structuralEffect = sourceGroup?.groupedSourceEffect;
      const groupedConditionTransform = structuralEffect?.structural && structuralEffect.source === entry
        ? structuralEffect.conditionTransform : null;
      const comparison = geometryComparison || await Shared.prismDocument.compareSavebackProof(
        proof, entry.tab.payload, entry.tab.layout,
        { title: entry.tab.title, type: entry.tab.type, uiState: entry.tab.uiState },
        { groupedConditionTransform }
      );
      // Automatic count and extended edge intervals are ordinary owner
      // preferences, not yet qualified native inverse encodings. In
      // particular, never turn an automatic count into a fixed native count.
      const axisConfig = entry.tab.payload?.config?.axis || {};
      const nestedMinorAxis = binding.component === 'box';
      const originPolicyPaths = ['x','y'].flatMap(axis => {
        const policy = nestedMinorAxis ? axisConfig.tickOriginPolicy?.[axis] : axisConfig['tickOriginPolicy'+axis.toUpperCase()];
        return policy==null ? [] : ['/payload/config/axis/tickOriginPolicy'+(nestedMinorAxis?'/'+axis:axis.toUpperCase())];
      });
      if(originPolicyPaths.length){
        changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
          reason:'unsupported-source-state-changed',paths:originPolicyPaths,
          guidance:'Automatic tick alignment requires a verified native inverse. Save as .graph to retain this ordinary graph setting.'});
        continue;
      }
      const physicalTickPaint = await planCalibratedXYTickPaint(entry, options, numericBaselineCache);
      if(physicalTickPaint?.blocked){
        changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
          reason:'unsupported-source-state-changed',paths:physicalTickPaint.blocked,guidance:physicalTickPaint.guidance});
        continue;
      }
      const minorPolicy = await collectMinorPolicyPlan(entry, comparison, options, numericBaselineCache);
      if(minorPolicy.blocked.length){
        changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
          reason:'unsupported-source-state-changed',paths:minorPolicy.blocked,
          guidance:'Automatic minor tick count and partial edge intervals require a verified native inverse. Save as .graph to retain these ordinary graph settings.'});
        continue;
      }
      // Unlike ordinary cached automatic bounds, a verified spacing-only
      // observation is necessary to reproduce the manually bounded native
      // scene. A data/bound/interval edit may retire it. Do not silently
      // discard that display difference as derived-transient at export.
      const changedSpacingHints = (comparison.derivedPaths || []).filter(path =>
        /^\/payload\/config\/axis\/autoRangeHint(?:Y|\/y)(?:\/|$)/.test(path));
      if(changedSpacingHints.length){
        const bytes = await readGraphBaselineBytes(entry, options, numericBaselineCache);
        const outer = bytes && Shared.prismBinary.parseOuter(bytes);
        if(outer && Shared.prismBinary.extractAxisSemantics(outer)?.primaryY?.majorTickSpacing?.mode === 'automatic'){
          const axis = entry.tab.payload?.config?.axis;
          const nested = binding.component === 'box';
          const intervalPath = nested ? '/payload/config/axis/tickInterval/y' : '/payload/config/axis/tickIntervalY';
          const interval = nested ? axis?.tickInterval?.y : axis?.tickIntervalY;
          const start = nested ? axis?.tickStart?.y : axis?.tickStartY;
          const hint = nested ? axis?.autoRangeHint?.y : axis?.autoRangeHintY;
          // Retirement is a consequence of the ordinary interval command,
          // not an independently writable native cache mutation. The codec
          // separately verifies the original profile and lattice alignment.
          const explicitTransition = (comparison.numericPaths || []).includes(intervalPath)
            && Number.isFinite(interval) && interval > 0 && start === null && hint === null
            && ['line', 'scatter', 'box', 'survival'].includes(binding.component)
            && !(nested && entry.tab.payload.config.flipAxes);
          if(!explicitTransition){
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'unsupported-source-state-changed',paths:changedSpacingHints,
              guidance:'The original automatic major tick observation changed. Save as .graph until its native axis inverse is qualified.'});
            continue;
          }
        }
      }
      const olsTransition=await collectOlsTransition(entry,options,sourceGroup,comparison);
      if(olsTransition){changes.push(...olsTransition);continue;}
      if(binding?.component === 'line' && entry.tab.payload?.config?.uncertaintyDisplay === 'band'
        && comparison.changedPaths?.includes('/payload/config/uncertaintyDisplay')){
        changes.push({
          tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
          reason: 'unsupported-source-state-changed',
          paths: ['/payload/config/uncertaintyDisplay'],
          guidance: 'Graphitix shaded uncertainty bands do not have a verified equivalent Prism encoding. Save as .graph, or restore the original uncertainty presentation before exporting a Prism copy.'
        });
        continue;
      }
      // Line retains grouped-mode labels while displaying a single table. In
      // that mode the table headers, not those inactive labels, own names.
      // ROC exposes a class/score projection of its original column table.
      // Its data diff is a source change only after canonical ownership and
      // cell projection have been validated by validateSourceTableOwners.
      // The row chart projects the same checked observations as the frequency
      // owner. Only the complete frequency transaction may write their table.
      const verifiedRowSource = binding.component === 'hist' && sourceRole === 'raw-primary'
        && entry.tab.payload?.config?.seriesLayout?.bars?.basis === 'rows'
        && sourceChanged && sourceGroup.editableEntries.includes(entry)
        && sourceGroup.verifiedFrequencyEntries.length === 1 && comparison.primaryViewUnchanged
        && comparison.changedPaths.every(path=>path==='/payload/data'||Shared.prismDocument.isAxisLengthPath(path));
      const verifiedRocSource = binding.component === 'roc' && binding.sourceFormat === 'prism'
        && proof?.schemaVersion === 7 && sourceChanged && sourceGroup.editableEntries.includes(entry);
      const verifiedCorrelationSource=binding.component==='heatmap'&&binding.sourceFormat==='prism'
        &&proof?.schemaVersion===7&&sourceChanged&&sourceGroup.editableEntries.includes(entry)
        &&typeof proof.verifiedPrimaryViewDefinitionHash==='string'
        &&!comparison.changedPaths?.includes('/payload/dataViews/views')
        &&global.Components?.heatmap?.verifySavedRawCorrelationViews?.(entry.tab.payload,entry.tab.uiState?.table)?.length===1;
      // This proof belongs to this exact captured owner entry in the current
      // native change plan. Source invalidation can reuse it without running
      // the full ordinary correlation calculation a second time.
      if(verifiedCorrelationSource) options.verifiedCorrelationSources.add(entry);
      const groupedSourceEffect=sourceGroup?.groupedSourceEffect;
      const verifiedGroupedSource=groupedSourceEffect?.source===entry;
      let scatterGroupLabelsFollowSource = false;
      if(binding.component === 'scatter' && sourceChanged
        && comparison.unrelatedPaths?.includes('/payload/config/groupLabels')){
        const context = await graphSeriesStyleContext(entry, options, seriesStyleBaselineCache);
        scatterGroupLabelsFollowSource = !!context && scatterGroupLabelsFollowXYSource(entry, context.styleOptions);
      }
      const unrelatedPaths = (comparison.unrelatedPaths || []).filter(path =>
        !physicalTickPaint?.coupledPaths.includes(path)
        && !(verifiedGroupedSource&&groupedSourceEffect.sourcePaths.includes(path))
        && !(entry.binding.component === 'line' && entry.tab.payload?.config?.tableFormat === 'single'
          && path === '/payload/config/groupLabels')
        && !(scatterGroupLabelsFollowSource && path === '/payload/config/groupLabels')
        && !((verifiedRocSource||verifiedCorrelationSource||verifiedRowSource) && path === '/payload/data'));
      if (comparison.localPaths?.length) {
        changes.push({
          tabId: snapshotTabId(entry.tab), graphId: binding?.graphId || '',
          reason: 'graphitix-local-differences', paths: [],
          localPaths: comparison.localPaths,
          guidance: 'These settings remain local to the Graphitix .graph file.'
        });
      }
      if (!comparison.valid && (comparison.reason !== 'unsupported-source-state-changed' || unrelatedPaths.length)) {
        const paths = unrelatedPaths.length ? unrelatedPaths : (comparison.changedPaths || []);
        changes.push({
          tabId: snapshotTabId(entry.tab),
          graphId: binding?.graphId || '',
          reason: comparison.reason,
          paths: paths.length ? paths : ['axis thickness baseline or saved tab state']
        });
        continue;
      }
      if (proof?.schemaVersion === 6 || proof?.schemaVersion === 7) {
        const numericPaths = (comparison.numericPaths || []).filter(path => !(entry.binding.component === 'pie'
          && entry.tab.payload?.config?.chartType !== 'stacked'
          && /^\/layout\/svgBox\/dataset\/cartesianAxisLength[XY]$/.test(path)));
        const stylePaths = comparison.stylePaths || [];
        const textPaths = comparison.textPaths || [];
        const derivedConsequence = computed && sourceChanged && sourceGroup.verifiedDerivedEntries.includes(entry);
        // A verified recomputation is not a second source-data mutation.
        const dataPaths = derivedConsequence ? [] : (comparison.dataPaths || []);
        const analysisPaths=comparison.analysisPaths||[];
        const retainedSummaryConsequence = derivedConsequence && binding.dataFormat === 'y_sd_n'
          && Shared.linkedDatasets.isSummaryProjection(binding.sourceProjection)
          && sourceGroup.editableEntries.some(item => item.binding.sourceTableOnly
            && Shared.prismDocument.isSummaryWritebackBinding(item.binding));
        if (binding.tableRetentionOnly && !retainedSummaryConsequence && (dataPaths.length || sourceChanged || retainedMatrixChanged)) {
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'unsupported-source-state-changed',paths:['/payload/data'],
            guidance:'This original table has no certified native data inverse. Graph appearance can be saved independently while its source remains unchanged.'});
          continue;
        }
        if (computed && dataPaths.length) {
          changes.push({
            tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
            reason: 'unsupported-source-state-changed', paths: [...dataPaths, ...analysisPaths],
            guidance: 'Computed graph data and analysis changes require a verified native dependency transaction. Graph appearance can be saved independently.'
          });
          continue;
        }
        if(analysisPaths.length){
          const owner = Shared.prismCapabilities.getAnalysisOwnerContract(binding.component);
          if(!owner||binding.component!==entry.tab.type||binding.component!==entry.tab.payload?.type
            || binding.sourceFormat!=='prism'||!options.zip||proof.schemaVersion!==7
            || (owner.requireCanonicalSource && (!sourceProof || !sourceGroup?.editableEntries.includes(entry)))
            || (binding.component==='heatmap' && sourceChanged && !verifiedCorrelationSource)
            || (owner.requireUnchangedCanonicalSource && (!sourceProof || sourceChanged
              || !sourceGroup?.editableEntries.includes(entry)))
            || ((dataPaths.length||sourceChanged)&&(!owner.allowSourceEdits
              || !sourceGroup?.editableEntries.includes(entry)))){
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'unsupported-source-state-changed',paths:analysisPaths,
              guidance:'Analysis writeback requires a qualified analysis owner and canonical source observations.'});
            continue;
          }
          if(Object.entries(owner.fixedControls).some(([path,value]) =>
            !Object.is(Shared.prismDocument.readJsonPointer({payload:entry.tab.payload},path),value))){
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'unsupported-source-state-changed',paths:analysisPaths,
              guidance:'The ordinary analysis controls no longer match the qualified native recipe.'});
            continue;
          }
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'analysis-parameters',expectedGraphBinaryHash:proof.prismGraphBinaryHash,
            edits:analysisPaths.map(path=>({path,value:Shared.prismDocument.readJsonPointer({payload:entry.tab.payload},path)})),
            paths:[]});
        }
        let styleEdits = [];
        if (stylePaths.length) {
          try {
            styleEdits = await collectGraphStyleEdits(entry, stylePaths, options, seriesStyleBaselineCache, comparison.baselineStyleFields);
          } catch (error) {
            changes.push({
              tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
              reason: 'missing-series-style-baseline',
              paths: stylePaths, guidance: error?.message || String(error)
            });
            continue;
          }
        }
        const textEdits = [];
        for (const path of textPaths) {
          const value = nativeFontToggleValue(path, Shared.prismDocument.readJsonPointer({
            payload: entry.tab.payload, layout: entry.tab.layout,
            metadata: { title: entry.tab.title, type: entry.tab.type, uiState: entry.tab.uiState }
          }, path));
          const decoded = await readGraphTextBaseline(entry, path, options, numericBaselineCache);
          const baseline = decoded.found ? decoded.value : proof.textFields?.[path];
          if (baseline === undefined) {
            changes.push({
              tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
              reason: 'missing-text-baseline', paths: [path]
            });
            continue;
          }
          if (sameStyleValue(value, baseline)) continue;
          textEdits.push({ path, value, baseline });
        }
        const offsetGapPath = '/payload/config/axisPresentation2d/offset/gapPx';
        const framePath = '/payload/config/axisPresentation2d/frameStyle';
        const presentation = entry.tab.payload?.config?.axisPresentation2d;
        const independentScaleBarPath = '/payload/config/axisPresentation2d/scaleBars/axes';
        if(numericPaths.includes(independentScaleBarPath) && presentation?.scaleBars?.enabled
          && presentation.scaleBars.endCaps !== false){
          changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
            reason:'unsupported-source-state-changed',paths:[independentScaleBarPath],
            guidance:'The verified independent native scale bars are uncapped.'});
          continue;
        }
        const minorPath = Shared.prismCapabilities.parseMinorTickPath;
        const minorAxes = new Set(numericPaths.map(minorPath).filter(Boolean).map(item=>item.axis));
        const xyGridPath = path => path === '/payload/config/showGrid'
          || /^\/payload\/config\/axis\/gridAxes(?:\/[xy])?$/.test(path);
        const xyGridChanged = ['scatter', 'line'].includes(binding.component) && numericPaths.some(xyGridPath);
        const numericEdits = numericPaths.filter(path => path !== offsetGapPath && !minorPath(path)
          && !(xyGridChanged && xyGridPath(path))).map(path => ({
            path,
            ...(path === minorPolicy.intervalPath ? { minorDensityAuthority: 'automatic' } : {}),
            value: nativeFontToggleValue(path, Shared.prismDocument.readSavebackNumericValue({
              payload: entry.tab.payload, layout: entry.tab.layout,
              metadata: { title: entry.tab.title, type: entry.tab.type, uiState: entry.tab.uiState }
            }, path))
          }));
        // Translate only the verified physical projection into the existing
        // numeric codec's historical representation before baseline checks.
        if(physicalTickPaint){
          for(const edit of numericEdits){
            if(Object.hasOwn(physicalTickPaint.translations, edit.path)) edit.value = physicalTickPaint.translations[edit.path];
          }
        }
        if (xyGridChanged) {
          const config = entry.tab.payload.config;
          const gridAxes = config.axis?.gridAxes;
          const projection = Shared.prismSemanticProjection || (typeof require === 'function'
            ? require('./prismSemanticProjection.js') : null);
          const normalized = projection?.normalizeXYGridAxes(gridAxes);
          if (typeof config.showGrid !== 'boolean' || !projection
            || (gridAxes != null && (!normalized || Object.keys(gridAxes).length !== 2))) {
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'unsupported-source-state-changed',paths:numericPaths.filter(xyGridPath),
              guidance:'Prism XY grid visibility requires a valid ordinary owner state.'});
            continue;
          }
          const effective = projection.resolveXYGridAxes({showGrid:config.showGrid,gridAxes:normalized});
          const gridEdits = [];
          for (const axis of ['x', 'y']) {
            const path = '/payload/config/axis/gridAxes/' + axis;
            const baseline = await readGraphNumericBaseline(entry,path,options,numericBaselineCache);
            gridEdits.push({path,value:effective[axis],baseline});
          }
          if (gridEdits.some(edit => !edit.baseline.found)) {
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'missing-numeric-baseline',paths:gridEdits.filter(edit => !edit.baseline.found).map(edit => edit.path),
              guidance:'Prism XY grid visibility record is not verified.'});
            continue;
          }
          numericEdits.push(...gridEdits.map(edit => ({...edit,baseline:edit.baseline.value})));
        }
        // Frame and gap are one native operation. The ordinary automatic
        // preference projects to a concrete gap, while inactive gaps stay
        // local to the Graphitix owner.
        if (presentation?.frameStyle === 'offset'
          && (numericPaths.includes(framePath) || numericPaths.includes(offsetGapPath)
            || comparison.localPaths?.includes('/payload/config/axisPresentation2d/offset/mode'))) {
          numericEdits.push({ path: offsetGapPath,
            value: Shared.cartesianAxisPresentation.resolveOffsetGapPx(presentation) });
        } else if (numericPaths.includes(offsetGapPath) && !numericPaths.includes(framePath)) {
          changes.push({ tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
            reason: 'graphitix-local-differences', paths: [], localPaths: [offsetGapPath],
            guidance: 'Inactive axis gap settings remain local to the Graphitix .graph file.' });
        }
        numericEdits.push(...minorPolicy.countEdits);
        const fullPolicyAxes = new Set(minorPolicy.countEdits.map(edit => minorPath(edit.path).axis));
        for(const axis of minorAxes){
          if (fullPolicyAxes.has(axis)) continue;
          const cfg = entry.tab.payload.config;
          const state = cfg.axis || {};
          const component = entry.binding.component;
          const categorical = component === 'box' && axis !== (cfg.flipAxes ? 'x' : 'y')
            || component === 'pie' && (cfg.chartType !== 'stacked' || axis !== 'y');
          if(categorical){
            changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'graphitix-local-differences',paths:[],localPaths:numericPaths.filter(path=>minorPath(path)?.axis===axis),
              guidance:'Minor tick settings for an inactive numeric axis stay in the Graphitix .graph file.'});
            continue;
          }
          const pathFor = field => '/payload/config/axis/'+field+(component === 'box' ? '/'+axis : axis.toUpperCase());
          const valueFor = field => Shared.prismDocument.readJsonPointer({payload:entry.tab.payload},pathFor(field));
          const enabled = valueFor('minorTicks') === true;
          numericEdits.push({path:pathFor('minorTicks'), value:enabled});
          if(!enabled){
            const dormant = numericPaths.filter(path=>minorPath(path)?.axis===axis && minorPath(path)?.field!=='minorTicks');
            if(dormant.length) changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
              reason:'graphitix-local-differences',paths:[],localPaths:dormant,
              guidance:'Disabled minor tick count and spacing remain local to the Graphitix .graph file.'});
            continue;
          }
          const count = valueFor('minorTickSubdivisions');
          const preference = valueFor('minorTickSpacing');
          const notation = component === 'box' ? state.notation?.[axis] : state['notation'+axis.toUpperCase()];
          const log = component === 'box' ? cfg.logScale === true : cfg['log'+axis.toUpperCase()] === true;
          // Auto is a Graphitix presentation preference, not a Prism enum.
          // Resolve it from this owner, not the previously imported binary.
          const spacing = preference === 'logarithmic' || preference === 'equal' ? preference
            : preference === 'auto' ? (log || notation === 'power10' ? 'logarithmic' : 'equal')
            : log ? 'logarithmic' : 'equal';
          const legacyCount = preference == null && log
            ? (Number(component === 'box' ? cfg.logBase : cfg['logBase'+axis.toUpperCase()]) || 10) - 2
            : count;
          numericEdits.push({path:pathFor('minorTickSubdivisions'),value:legacyCount},
            {path:pathFor('minorTickSpacing'),value:spacing});
        }
        const resized = numericEdits.some(edit => Shared.prismDocument.isAxisLengthPath(edit.path));
        // Resizing also moves a legend anchored to the plot's right reserve,
        // even if its stored drag controls have not been edited.
        if (resized && !numericEdits.some(edit => edit.path === LEGEND_PLACEMENT_PATH)) {
          const baseline = await readGraphNumericBaseline(entry, LEGEND_PLACEMENT_PATH, options, numericBaselineCache);
          if (baseline.found && entry.tab.payload?.config?.showLegend !== false) {
            numericEdits.push({path:LEGEND_PLACEMENT_PATH,value:entry.tab.payload?.config?.labelPositions?.legend});
          }
        }
        for (const edit of numericEdits) {
          // Full-edge policy has already verified the semantic owner baseline;
          // the historical numeric reader exposes only the cached count.
          if (edit.minorDensityAuthority === 'full') continue;
          const sourceBaseline = await readGraphNumericBaseline(entry, edit.path, options, numericBaselineCache);
          if (edit.path === LEGEND_PLACEMENT_PATH) {
            if (!sourceBaseline.found) {
              changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
                reason:'unsupported-source-state-changed',paths:[edit.path],
                guidance:'Prism legend placement requires existing, identity-resolved visible native legend entries.'});
              continue;
            }
            try {
              edit.value = projectLegendPlacement(entry, edit.value, {resized,baseline:sourceBaseline.value}) ?? sourceBaseline.value;
            } catch (error) {
              changes.push({tabId:snapshotTabId(entry.tab),graphId:binding.graphId,
                reason:'unsupported-source-state-changed',paths:[edit.path],guidance:error.message});
            }
          }
          if (sourceBaseline.found) edit.baseline = sourceBaseline.value;
          else if (Object.prototype.hasOwnProperty.call(proof.numericFields || {}, edit.path)) {
            edit.baseline = proof.numericFields[edit.path];
          }
        }
        const unresolved = numericEdits.find(edit => !Object.prototype.hasOwnProperty.call(proof.numericFields || {}, edit.path)
          && !Object.prototype.hasOwnProperty.call(edit, 'baseline'));
        if (unresolved) {
          changes.push({
            tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
            reason: 'missing-numeric-baseline',
            expectedGraphBinaryHash: proof.prismGraphBinaryHash,
            edits: numericEdits, paths: [unresolved.path]
          });
          continue;
        }
        const edits = numericEdits.filter(edit => !sameStyleValue(edit.value, edit.baseline));
        if (edits.length) {
          changes.push({
            tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
            reason: styleEdits.length || textEdits.length ? 'decoded-fields' : 'axis-numeric',
            expectedGraphBinaryHash: proof.prismGraphBinaryHash,
            edits: [...edits, ...styleEdits, ...textEdits], paths: [],
            ...(physicalTickPaint ? { physicalTickPaint: physicalTickPaint.target } : {})
          });
        } else if (styleEdits.length || textEdits.length) {
          changes.push({
            tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
            reason: 'decoded-fields',
            expectedGraphBinaryHash: proof.prismGraphBinaryHash,
            edits: [...styleEdits, ...textEdits], paths: [],
            ...(physicalTickPaint ? { physicalTickPaint: physicalTickPaint.target } : {})
          });
        }
        if (!geometryComparison && (dataPaths.length || (sourceChanged&&!computed) || verifiedGroupedSource)) {
          changes.push({
            tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
            reason: 'table-data', expectedGraphBinaryHash: proof.prismGraphBinaryHash,
            paths: []
          });
        }
        continue;
      }
      const legacyAxisBaseline = comparison.legacyAxisThicknessBaseline === true;
      if (legacyAxisBaseline && !comparison.changedPaths.includes('/payload/config/axis/strokeWidth')) continue;
      if (proof.axisThicknessSupported === false && !legacyAxisBaseline) continue;
      let baselinePx = Number(proof.axisThicknessPx);
      let baselinePoints = Number(proof.prismAxisThicknessPoints);
      let expectedGraphBinaryHash = proof.prismGraphBinaryHash;
      if (legacyAxisBaseline && (!Number.isFinite(baselinePoints) || !expectedGraphBinaryHash)) {
        const graphId = String(binding?.graphId || '');
        let legacyBaseline = legacyAxisBaselines.get(graphId);
        if (!legacyBaseline) {
          try {
            const identity = await graphIdentity(options.zip, options.document, binding, graphId);
            const graphBytes = await memberBytes(options.zip, identity.binaryName, BINARY_LIMIT);
            const decoded = Shared.prismBinary.extractAxisThickness(Shared.prismBinary.parseOuter(graphBytes));
            if (decoded) {
              legacyBaseline = {
                points: decoded.points,
                graphBinaryHash: await Shared.prismDocument.sha256(graphBytes)
              };
              legacyAxisBaselines.set(graphId, legacyBaseline);
            }
          } catch (_error) {
            legacyBaseline = null;
          }
        }
        if (legacyBaseline) {
          baselinePoints = legacyBaseline.points;
          expectedGraphBinaryHash = legacyBaseline.graphBinaryHash;
          baselinePx = Shared.prismCapabilities.strokeWidthToCssPixels(baselinePoints);
        }
      }
      const currentPx = Number(comparison.axisThicknessPx);
      if (Number.isFinite(baselinePx) && Math.abs(currentPx - baselinePx) <= 0.001) continue;
      const currentPoints = Shared.prismCodec.pointsForGraphitixPixels(currentPx);
      if (!Number.isFinite(baselinePx) || !Number.isFinite(baselinePoints)) {
        changes.push({ tabId: snapshotTabId(entry.tab), graphId: binding.graphId, reason: 'missing-axis-baseline', paths: ['axis thickness'] });
        continue;
      }
      if (!currentPoints) {
        const thicknessProfile = Shared.prismCodec.capabilities.axisThickness;
        const calibration = thicknessProfile.importCalibration;
        const pointRange = thicknessProfile.pointRange;
        changes.push({
          tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
          reason: 'axis-thickness-out-of-range',
          paths: [`axis thickness (${currentPx}px) maps outside the encodable Prism range`],
          guidance: `The measured mapping is ${calibration.slope} × Prism pt + ${calibration.intercept} px, with a supported encoding range of ${pointRange.min}–${pointRange.max} pt.`
        });
        continue;
      }
      if (currentPoints === baselinePoints) {
        changes.push({
          tabId: snapshotTabId(entry.tab), graphId: binding.graphId,
          reason: 'axis-thickness-not-representable',
          paths: [`axis thickness (${currentPx}px) differs from its imported Prism value but maps to the same ${baselinePoints} pt value`]
        });
        continue;
      }
      changes.push({
        tabId: snapshotTabId(entry.tab),
        graphId: binding.graphId,
        reason: 'axis-thickness',
        points: currentPoints,
        baselinePoints,
        expectedGraphBinaryHash,
        paths: []
      });
    }
    return changes;
  }

  // Canonical source owners have already been checked as a group. Keep
  // legacy graph-scoped mutations separate until a verified migration
  // can establish their canonical source baselines.
  function groupCanonicalTableChanges(bindings, changes, sourceGroups) {
    const grouped = new Map(), result = [];
    for (const change of changes) {
      if (change.reason !== 'table-data') { result.push(change); continue; }
      const entry = bindings.find(item => snapshotTabId(item.tab) === change.tabId
        && item.binding?.graphId === change.graphId);
      if (!entry) throw new Error('Prism save could not identify the changed table owner.');
      const group = sourceGroups.get(entry.binding.tableId);
      if (!group?.entries.includes(entry)) { result.push(change); continue; }
      if (!group.editableEntries.includes(entry)) throw new Error('Native table write requires an editable original source.');
      if (grouped.has(entry.binding.tableId)) continue;
      for (const owner of group.editableEntries) {
        Shared.prismDocument.validateSourceViewCells(owner.binding,owner.tab);
        if (Shared.prismDocument.isSummaryWritebackBinding(owner.binding)) {
          Shared.prismDocument.validateFixedSummaryWriteback(owner.binding,owner.tab,
            owner.binding.sourceProjection.summaryRoles,group.proof.rowCount-1);
        }
      }
      const operation = {...change,tableId:entry.binding.tableId,
        ownerTabIds:group.entries.map(owner => snapshotTabId(owner.tab)),
        graphIds:[...new Set(group.entries.map(owner => owner.binding.graphId).filter(Boolean))]};
      grouped.set(operation.tableId,operation);
      result.push(operation);
    }
    return result;
  }

  function resolveFrequencyRecipeOrigin(index,binding){
    const plan=analysisCodec()?.planNativeFrequencyRecipeCache(index,binding.graphId);
    const relation=binding.derivedFrequency;
    if(!plan||!relation||plan.analysisId!==relation.analysisId||plan.resultDatasetId!==relation.resultDatasetId
      ||plan.sourceTableUid!==binding.tableId||plan.sourceSheetId!==binding.dataSheetId
      ||!equalIds(plan.sourceDatasetIds,relation.sourceDatasetIds)) return null;
    return plan;
  }

  // The ordinary transposed owner supplies the condition identities. The
  // retained native matrix authenticates their original physical roles;
  // unrepresented table capacity is never a computed condition.
  async function planGroupedConditionStructure(zip,group,source,physical,originalData){
    const {binding,tab}=source,model=Shared.linkedDatasets,doc=Shared.prismDocument;
    const baseline=binding.sourceProjection,view=tab.dataBindings[0],projection=view.projection;
    const rowIds=tab.linkedSourceRows?.ids,columnIds=tab.linkedSourceColumns?.ids;
    const originalIds=baseline.sourceRowIds;
    const series=physical.entries.filter(column=>column.role==='y');
    const count=series.length,width=physical.columns;
    const oldSpan=baseline.cells[0].length/count;
    const current=tab.linkedSourceData.map(row=>row.map(normalizedTableCell));
    const span=tab.payload.config.grouped.replicatesPerGroup;
    if(!rowIds||!columnIds||!originalIds||!Number.isSafeInteger(oldSpan)||oldSpan<2||span<2
      ||rowIds[0]!==originalIds[0]||current[0][0]!==group.sourceHeader[0]) return null;
    const before={cells:originalData,rowIds:originalIds,columnIds};
    const after={cells:current,rowIds,columnIds,revision:tab.linkedSourceRevision};
    const sourceGroups=(matrix)=>series.map(column=>matrix[0][column.start]);
    const sourceConditions=(matrix,span)=>matrix.slice(1,span+1).map(row=>row[0]);
    const originPayload={type:'box',data:model.projectData(originalData,baseline),config:{tableFormat:'grouped',
      grouped:{replicatesPerGroup:oldSpan,groups:sourceGroups(originalData),conditions:sourceConditions(originalData,oldSpan)}}};
    const oldLayout=model.describeProjectedGroupedConditions(originPayload,{projection:baseline},before);
    const layout=model.describeProjectedGroupedConditions(tab.payload,view,after);
    const ownsEveryColumn=layout=>layout&&layout.groups.length===count&&layout.groups.every((g,i)=>
      g.column===series[i].start&&g.columns.length===series[i].width);
    if(!ownsEveryColumn(oldLayout)||!ownsEveryColumn(layout)) return null;
    const originalIndex=new Map(originalIds.map((id,i)=>[id,i]));
    const retained=rowIds.filter(id=>originalIndex.has(id));
    if(!equalIds(retained,originalIds.filter(id=>rowIds.includes(id)))) return null;
    // Reuse the ordinary structural projection without confusing a composed
    // observation edit with the physical row splice itself.
    const structural=model.projectGroupedConditions(originPayload,{projection:baseline},before,{...after,
      cells:rowIds.map((id,i)=>originalData[originalIndex.get(id)]??current[i])});
    if(!structural||!sameStyleValue(structural.binding.projection,projection)) return null;
    const originGroups=sourceGroups(originalData),targetGroups=sourceGroups(current);
    const originConditions=sourceConditions(originalData,oldSpan),targetConditions=sourceConditions(current,span);
    const label=value=>typeof value==='string'&&prismSourceModel.normalizeDisplayText(value)===value;
    if(![...originGroups,...targetGroups].every(value=>label(value)&&value.length)
      ||![...originConditions,...targetConditions].every(label)
      ||!equalIds(tab.payload.config.grouped.groups,targetGroups)||!equalIds(tab.payload.config.grouped.conditions,targetConditions)
      ||current[span].every(value=>value==='')) return null;
    // Prism retains physical capacity on deletion. Preserve the canonical
    // occupied rows and their spare suffix, then pad only the native CSV.
    const nativeRows=current.slice(1).map(cells=>({cells:cells.slice()}));
    const sourceRows=rowIds.slice(1).map(id=>originalIndex.has(id)?originalIndex.get(id)-1:null);
    while(nativeRows.length<originalData.length-1){nativeRows.push({cells:Array(width).fill('')});sourceRows.push(null);}
    const oldRows=originalData.slice(1).map(cells=>({cells}));
    const mask=tab.payload.exclusions;
    if(!Array.isArray(mask?.cells)||mask.rows?.length||mask.cols?.length) return null;
    const requested=new Set();
    for(const cell of mask.cells){
      if(!Array.isArray(cell)||cell.length!==2||!cell.every(Number.isSafeInteger)
        ||cell[0]<2||cell[0]>=projection.cells.length||cell[1]<0||cell[1]>=count*span
        ||requested.has(cell.join(':'))) return null;
      requested.add(cell.join(':'));
    }
    const metadata=[],oldLogicalMask={rows:[],cols:[],cells:[]};
    for(const column of physical.entries){
      const name=`data/sets/${column.id}.json`;
      const bytes=await memberBytes(zip,name),dataset=parseJson(bytes,name);
      if(dataset.uid!==column.id) return null;
      const g=series.indexOf(column),rows=Array.from({length:column.width},()=>[]);
      if(g>=0){
        if(prismSourceModel.normalizeDisplayText(dataset.title)!==originGroups[g]
          ||originalData[0].slice(column.start,column.start+column.width).some(value=>value!==originGroups[g])
          ||current[0].slice(column.start,column.start+column.width).some(value=>value!==targetGroups[g])) return null;
        for(let rep=0;rep<column.width;rep++) for(let r=0;r<span;r++){
          const value=current[r+1][column.start+rep];
          if(value!==''&&(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)||!Number.isFinite(Number(value)))) return null;
          if(requested.has(`${rep+2}:${g*span+r}`)) rows[rep].push(r);
        }
      }
      const plan=prismSourceModel.planGroupedReplicateStructure(dataset,column.width,{
        before:oldRows,after:nativeRows,sourceRows,start:column.start,role:column.role,targetExclusions:rows});
      if(!plan) return null;
      if(g>=0){
        if(originGroups[g]!==targetGroups[g]) plan.dataset.title=targetGroups[g];
        plan.origin.forEach((rows,rep)=>rows.forEach(row=>{
          if(row>=oldSpan) throw new Error('Native exclusion lies outside its occupied condition roles.');
          oldLogicalMask.cells.push([rep+2,g*oldSpan+row]);
        }));
      }
      metadata.push({name,before:bytes,dataset:plan.dataset});
    }
    oldLogicalMask.cells.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    originPayload.exclusions=oldLogicalMask;
    const proof=binding.savebackProof;
    if(!doc.matchesSavebackFingerprint(proof,'/payload/config/grouped/replicatesPerGroup',oldSpan)
      ||!doc.matchesSavebackFingerprint(proof,'/payload/config/grouped/groups',originGroups)
      ||!doc.matchesSavebackFingerprint(proof,'/payload/config/grouped/conditions',originConditions)
      ||['rows','cols','cells'].some(key=>!doc.matchesSavebackFingerprint(proof,'/payload/exclusions/'+key,oldLogicalMask[key]))) return null;
    const key=view.groupedReductionOwnerKey;
    const origin=model.describeGroupedReduction({...before,revision:0},originPayload,key,baseline);
    const target=model.describeGroupedReduction(after,tab.payload,key,projection);
    const sourcePaths=['/payload/config/grouped/replicatesPerGroup','/payload/config/grouped/groups',
      '/payload/config/grouped/conditions','/payload/exclusions/cells'];
    // The full imported statistics selection is an ordinary source-column
    // selection, not another native analysis. Recognize its exact structural
    // remap only; arbitrary analysis settings remain protected by the diff.
    const selectedPath='/payload/config/stats/selectedColumns';
    const originalSelection=Array.from({length:oldSpan*count},(_,index)=>index);
    const expectedSelection=structural.transform.references(originalSelection,'box.selectedColumns',
      col=>[col],(_col,[mapped])=>mapped).sort((a,b)=>a-b);
    if(doc.matchesSavebackFingerprint(proof,selectedPath,originalSelection)
      &&sameStyleValue(tab.payload.config.stats?.selectedColumns,expectedSelection)) sourcePaths.push(selectedPath);
    return {structural:true,originalData,source,metadata,nativeRows,sourceRows,
      conditionTransform:structural.transform,
      sourcePaths,
      changedDatasetIds:physical.entries.map(column=>column.id),sourceTransition:{origin,target}};
  }

  // Authenticate the original physical matrix and the complete dependency
  // closure before admitting grouped source transactions.
  async function qualifyGroupedSourceEffect(zip,document,index,group){
    if(group.editableEntries.length!==1||!group.verifiedDerivedEntries.length) return null;
    const source=group.editableEntries[0],binding=source.binding;
    const derived=group.verifiedDerivedEntries;
    if(binding.tableType!=='grouped'||binding.dataFormat!=='y_replicates'
      ||group.entries.length!==derived.length+1||derived.some(entry=>
        entry.binding.sourceComputation?.kind!=='grouped-cell-reduction'||entry.binding.retentionOnly)) return null;
    const {tableSheet}=await sourceTableIdentity(zip,document,binding);
    const table=tableSheet.table;
    if(table.xDataSet||!table.rowTitlesDataSet) return null;
    const prefix=`data/tables/${binding.tableId}/`;
    const records=parseNativeCsvRecords(CSV_UTF8.decode(await memberBytes(zip,prefix+'data.csv',MAX_UNCOMPRESSED_BYTES)));
    const content=parseJson(await memberBytes(zip,prefix+'content.json'),prefix+'content.json');
    const physical=physicalPrismColumnLayout(table,Number(content.numberOfColumns));
    const current=source.tab.linkedSourceData;
    if(records.length!==Number(content.numberOfRows)||records.length!==group.proof.rowCount-1
      ||physical.columns!==group.proof.width||(!group.structuralRows&&current.length!==group.proof.rowCount)
      ||current.some(row=>row.length!==physical.columns)||records.some(row=>row.cells.length!==physical.columns)) return null;
    const originalData=[group.sourceHeader,...records.map(row=>row.cells)];
    if(await Shared.prismDocument.sourceMatrixHash(originalData)!==group.proof.matrixHash) return null;
    if(group.structuralRows){
      const effect=await planGroupedConditionStructure(zip,group,source,physical,originalData);
      return effect&&verifyGroupedGraphClosure(zip,document,index,group,effect);
    }
    const after=current.slice(1).map(row=>({cells:row.map(normalizedTableCell)}));
    const series=physical.entries.filter(column=>column.role==='y');
    const projection=source.tab.dataBindings[0].projection;
    const rowIds=source.tab.linkedSourceRows?.ids,columnIds=source.tab.linkedSourceColumns?.ids;
    const span=records.length,width=physical.columns;
    const grouped=source.tab.payload.config.grouped;
    if(!rowIds||!columnIds||grouped.replicatesPerGroup!==span
      ||series.length!==grouped.groups.length||projection.cells.length!==physical.yWidth+2
      ||projection.cells.some(row=>row.length!==series.length*span)) return null;
    const origin={groups:[],conditions:records.map(row=>row.cells[0]),mask:{rows:[],cols:[],cells:[]}};
    const target={groups:[],conditions:after.map(row=>row.cells[0]),mask:{rows:[],cols:[],cells:[]}};
    if(current[0][0]!==group.sourceHeader[0]) return null;
    const changedIds=new Set(),metadata=[];
    const mask=source.tab.payload.exclusions;
    if(!Array.isArray(mask?.cells)||mask.rows?.length||mask.cols?.length) return null;
    const requested=new Set();
    for(const cell of mask.cells){
      if(!Array.isArray(cell)||cell.length!==2||!cell.every(Number.isSafeInteger)
        ||cell[0]<2||cell[0]>=projection.cells.length||cell[1]<0||cell[1]>=series.length*span) return null;
      const key=cell.join(':');
      if(requested.has(key)) return null;
      requested.add(key);
    }
    const oldLogicalMask={rows:[],cols:[],cells:[]};
    const newLogicalMask={rows:[],cols:[],cells:[]};
    const validLabel=value=>typeof value==='string'&&value.length>0&&prismSourceModel.normalizeDisplayText(value)===value;
    if(!origin.conditions.every(validLabel)||!target.conditions.every(validLabel)) return null;
    if(!equalIds(origin.conditions,target.conditions)) changedIds.add(table.rowTitlesDataSet);
    for(const [g,column] of series.entries()){
      const name=`data/sets/${column.id}.json`;
      const before=await memberBytes(zip,name),dataset=parseJson(before,name);
      const oldTitle=group.sourceHeader[column.start],newTitle=current[0][column.start];
      if(dataset.uid!==column.id||prismSourceModel.normalizeDisplayText(dataset.title)!==oldTitle
        ||!validLabel(oldTitle)||!validLabel(newTitle)
        ||group.sourceHeader.slice(column.start,column.start+column.width).some(value=>value!==oldTitle)
        ||current[0].slice(column.start,column.start+column.width).some(value=>value!==newTitle)) return null;
      origin.groups.push(oldTitle); target.groups.push(newTitle);
      if(oldTitle!==newTitle) changedIds.add(column.id);
      const rows=Array.from({length:column.width},()=>[]);
      const oldRows=prismSourceModel.readGroupedReplicateExclusions(dataset,column.width,span);
      if(!oldRows) return null;
      for(let rep=0;rep<column.width;rep++) for(let r=0;r<span;r++){
        const c=column.start+rep,viewRow=rep+2,viewCol=g*span+r;
        if(projection.cells[viewRow][viewCol]!==(r+1)*width+c
          ||projection.cells[1][viewCol]!==(r+1)*width
          ||projection.cells[0][g*span]!==column.start) return null;
        const a=records[r].cells[c],b=after[r].cells[c];
        if(a!==b){
          if(!a.trim()||!b.trim()||!Number.isFinite(Number(a))||!Number.isFinite(Number(b))) return null;
          changedIds.add(column.id);
        }
        if(oldRows[rep].includes(r)) oldLogicalMask.cells.push([viewRow,viewCol]);
        if(requested.has(`${viewRow}:${viewCol}`)){
          if(!b.trim()||!Number.isFinite(Number(b))) return null;
          rows[rep].push(r); newLogicalMask.cells.push([viewRow,viewCol]);
        }
      }
      const plan=prismSourceModel.planGroupedReplicateExclusions(dataset,column.width,span,rows);
      if(!plan) return null;
      if(plan.changed){
        changedIds.add(column.id);
        metadata.push({name,before,dataset:plan.dataset});
      }
    }
    const order=(a,b)=>a[0]-b[0]||a[1]-b[1];
    for(const [state,logical] of [[origin,oldLogicalMask],[target,newLogicalMask]]){
      logical.cells.sort(order);
      state.mask.cells=logical.cells.map(([r,c])=>{
        const index=projection.cells[r][c];
        return [rowIds[Math.floor(index/width)],columnIds[index%width]];
      });
    }
    const proof=binding.savebackProof,doc=Shared.prismDocument;
    if(!equalIds(grouped.groups,target.groups)||!equalIds(grouped.conditions,target.conditions)
      ||!doc.matchesSavebackFingerprint(proof,'/payload/config/grouped/groups',origin.groups)
      ||!doc.matchesSavebackFingerprint(proof,'/payload/config/grouped/conditions',origin.conditions)
      ||['rows','cols','cells'].some(key=>!doc.matchesSavebackFingerprint(proof,'/payload/exclusions/'+key,oldLogicalMask[key]))) return null;
    if(!changedIds.size) return null;
    const sourcePaths=[];
    if(!equalIds(origin.groups,target.groups)) sourcePaths.push('/payload/config/grouped/groups');
    if(!equalIds(origin.conditions,target.conditions)) sourcePaths.push('/payload/config/grouped/conditions');
    if(metadata.length) sourcePaths.push('/payload/exclusions/cells');
    const effect={originalData,source,sourcePaths,metadata,changedDatasetIds:[...changedIds],sourceTransition:{origin,target}};
    return verifyGroupedGraphClosure(zip,document,index,group,effect);
  }

  async function verifyGroupedGraphClosure(zip,document,index,group,effect){
    const {source,originalData,changedDatasetIds}=effect,binding=source.binding;
    const impact=prismSourceModel.dependencyImpact(index,{datasetIds:changedDatasetIds});
    const graphIds=group.entries.map(entry=>entry.binding.graphId);
    if(impact.potentiallyStaleAnalysisIds.length||graphIds.some(id=>!id)
      ||new Set(graphIds).size!==graphIds.length
      ||!equalIds([...graphIds].sort(),[...impact.graphIds].sort())) return null;
    const ranges=new Map(),shapeEdits=new Map();
    const model=Shared.linkedDatasets;
    for(const entry of group.entries){
      const owner=entry.binding;
      const identity=await graphIdentity(zip,document,owner,owner.graphId);
      const bytes=await memberBytes(zip,identity.binaryName,BINARY_LIMIT);
      if(await Shared.prismDocument.sha256(bytes)!==owner.savebackProof?.prismGraphBinaryHash) return null;
      if(entry===source) continue;
      const resolution=prismSourceModel.resolveGraphInputs(index,owner.graphId);
      if(resolution.status!=='resolved'||!equalIds(resolution.sourceTableOwners,[binding.tableId])
        ||!equalIds(resolution.orderedDatasetUids,binding.datasetIds)
        ||!resolution.inputs.every(input=>input.role==='source'&&input.tableUid===binding.tableId)) return null;
      const reader=Shared.prismBinary;
      const evidence=reader.extractGraphFamilyEvidence(reader.parseOuter(bytes)).evidence;
      const native=evidence.heatmapReduction;
      if(!native||!evidence.heatmapPreset) return null;
      const original=model.computePrimaryData(originalData,owner.sourceComputation);
      const domain=model.groupedReductionDomain(original);
      const near=(a,b)=>Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(a),Math.abs(b));
      if(!domain||original.length!==native.rows+1||original.some(row=>row.length!==native.columns+1)
        ||(native.range.autoMin&&!near(domain.min,native.range.min))
        ||(native.range.autoMax&&!near(domain.max,native.range.max))
        ||!await Shared.prismDocument.verifyGroupedReductionRecipeTransition(owner,entry.tab,native,effect)) return null;
      if(effect.structural&&effect.sourceTransition.target.conditions.length!==native.rows){
        const shape=reader.locateGroupedHeatmapShape(reader.parseOuter(bytes));
        const rows=effect.sourceTransition.target.conditions.length;
        // The geometry codec verifies the final composed extent and row count.
        // Neither intermediate dimension needs to divide the original extent.
        if(!shape) return null;
        shapeEdits.set(entry,{path:'/dataBindings/0/computed/conditionCount',baseline:native.rows,value:rows});
      }
      ranges.set(entry,native.range);
    }
    return {...effect,ranges,shapeEdits};
  }

  // Qualify source effects before collecting graph edits.
  // This is a separate effect from a changed source matrix: only a complete
  // physical mapping and independently verified owner may authorize it.
  async function qualifyNativeFixedShapeSourceEffects(zip,document,index,groups){
    if(document.formatVersion!=='1-2-0') return;
    for(const group of groups.values()){
      const groupedOwner=group.editableEntries.find(entry=>entry.binding.tableType==='grouped'&&entry.binding.dataFormat==='y_replicates');
      if(group.changed&&groupedOwner){
        const impact=prismSourceModel.dependencyImpact(index,{datasetIds:groupedOwner.binding.datasetIds});
        const represented=new Set(group.entries.map(entry=>entry.binding.graphId));
        for(const graphId of impact.graphIds){
          if(represented.has(graphId)) continue;
          const bytes=await memberBytes(zip,`graphs/${graphId}/data.bin`,BINARY_LIMIT);
          const reader=Shared.prismBinary;
          if(reader.extractGraphFamilyEvidence(reader.parseOuter(bytes)).evidence.heatmapReduction){
            throw new Error('Changed grouped source has an unrepresented native Heatmap dependency.');
          }
        }
      }
      if(group.verifiedDerivedEntries.some(entry=>entry.binding.sourceComputation?.kind==='grouped-cell-reduction')){
        group.groupedSourceEffect=await qualifyGroupedSourceEffect(zip,document,index,group);
        continue;
      }
      if(group.changed||group.entries.length!==1||group.proof.width!==1) continue;
      const entry=group.entries[0],binding=entry.binding;
      if(!Shared.prismDocument.isFrequencySourceCopyCandidate(binding,entry.tab.dataBindings?.[0])) continue;
      const table=index.tablesByUid.get(binding.tableId)?.raw;
      if(table?.format!=='column'||table.dataFormat!=='y_single'||table.xDataSet||table.rowTitlesDataSet
        ||table.dataSets?.length!==1||!equalIds(table.dataSets,binding.datasetIds)) continue;
      const name='data/sets/'+table.dataSets[0]+'.json';
      const before=await memberBytes(zip,name),dataset=parseJson(before,name);
      if(dataset.uid!==table.dataSets[0]) continue;
      const origin=prismSourceModel.readNativeSingleColumnExclusionRows(dataset);
      if(!origin) continue;
      const target=await Shared.prismDocument.verifySingleColumnExclusionOwner(entry,group,origin);
      if(!target) continue;
      const effect=prismSourceModel.planNativeSingleColumnExclusionEffect(dataset,target);
      if(!effect) continue;
      const csvName='data/tables/'+binding.tableId+'/data.csv';
      const contentName='data/tables/'+binding.tableId+'/content.json';
      const rows=parseNativeCsvRecords(CSV_UTF8.decode(await memberBytes(zip,csvName,MAX_UNCOMPRESSED_BYTES)));
      const content=parseJson(await memberBytes(zip,contentName),contentName);
      if(rows.length!==group.proof.rowCount-1||Number(content.numberOfRows)!==rows.length
        ||Number(content.numberOfColumns)!==1||dataset.replicates[0].lastRow!==rows.length-1
        ||rows.some((row,i)=>row.cells.length!==1||String(row.cells[0]).trim()===''
          ||!Number.isFinite(Number(row.cells[0]))||String(row.cells[0])!==String(entry.tab.linkedSourceData[i+1]?.[0]))) continue;
      group.exclusionEffect={effect,name,before,after:encodeUtf8(JSON.stringify(effect.dataset,null,2))};
      group.editableEntries.push(entry);
      group.verifiedFrequencyEntries.push(entry);
    }
  }

  async function planFrequencySourceTransaction(zip,document,group){
    const owners = group?.verifiedFrequencyEntries || [];
    if(owners.length !== 1 || (!group.changed&&!group.exclusionEffect)) return null;
    const entry = owners[0],binding = entry.binding;
    const identity = await graphIdentity(zip,document,binding,binding.graphId);
    const plan=resolveFrequencyRecipeOrigin(identity.sourceIndex,binding);
    if(!plan||await Shared.prismDocument.sha256(await memberBytes(zip,identity.binaryName,BINARY_LIMIT))
        !== binding.savebackProof.prismGraphBinaryHash) return null;
    const verifiedOwners = new Set([...group.editableEntries,...group.verifiedDerivedEntries]);
    if(group.entries.some(owner=>!verifiedOwners.has(owner))) return null;
    return plan;
  }

  async function planSummaryLegendRenames(zip,document,bindings,sourceGroup,sourceIndex,tableId,renames){
    const fail = detail => { throw new Error('Entered-summary XY dataset renames require qualified native legend dependency updates (' + detail + '). Save as .graph.'); };
    if (!sourceIndex) fail('missing native source index');
    const impact = prismSourceModel.dependencyImpact(sourceIndex,{datasetIds:[...renames.keys()]});
    if (!impact.graphIds.length && !impact.analysisIds.length) return [];
    if (document.formatVersion !== '1-2-0' || impact.analysisIds.length || !sourceGroup?.proof) fail('unqualified source or analysis closure');
    const result = [];
    for (const graphId of impact.graphIds) {
      const matches = bindings.filter(entry => entry.binding?.graphId === graphId);
      if (matches.length !== 1) fail('missing or ambiguous dependent graph owner');
      const entry = matches[0], binding = entry.binding;
      if (!sourceGroup.editableEntries.includes(entry) || binding.tableId !== tableId
        || !Shared.prismDocument.isSummaryWritebackBinding(binding)
        || binding.derivedTransform || binding.sourceComputation) fail('unqualified dependent source role');
      const identity = await graphIdentity(zip,document,binding,graphId);
      const presentation = entry.tab.payload.config.prismDatasetPresentation;
      const admitted = resolveBoundSummaryPlotOwners(entry,identity,sourceGroup.proof.rowCount-1);
      if(!admitted) fail('unresolved ordinary plot owner');
      const binary = await memberBytes(zip,identity.binaryName,BINARY_LIMIT);
      const hash = await Shared.prismDocument.sha256(binary);
      if (hash !== binding.savebackProof?.prismGraphBinaryHash?.toLowerCase()) fail('dependent graph baseline changed');
      const reader = Shared.prismBinary;
      const info = await reader.inspect(binary,data => (global.pako || globalThis.pako).inflate(data));
      const plots = prismSourceModel.resolveGraphPlotOccurrences(sourceIndex,graphId,info);
      if (plots.status !== 'complete') fail('unresolved native plot identities');
      const outer = reader.parseOuter(binary);
      const labels = reader.extractSeriesLegendLabels(outer);
      const legendEdits = [];
      const affected = plots.occurrences.filter(plot => renames.has(plot.datasetUid));
      if (!affected.length) fail('unresolved affected plots');
      for (const plot of affected) {
        if (plot.status !== 'native-id-verified' || plot.sourceRole !== 'source'
          || plot.upstreamSourceTables.length !== 1 || plot.upstreamSourceTables[0] !== tableId) fail('plot source lineage changed');
        const target = {dataSetIndex:plot.dataSetIndex,plotObjectId:String(plot.plotObjectId)};
        const records = labels.filter(label => label.dataSetIndex === target.dataSetIndex
          && label.plotObjectId === target.plotObjectId);
        if (records.length !== 1 || !records[0].labelIntent) fail('unqualified legend provenance');
        const current = Array.isArray(presentation) ? presentation.filter(record =>
          record.sourceId === plot.datasetUid && String(record.plotObjectId) === target.plotObjectId) : [];
        if (current.length !== 1) fail('unresolved ordinary plot owner');
        const model = Shared.datasetPresentation.legendOccurrences;
        const key = model.key({datasetId:current[0].sourceDatasetId},current[0]);
        if(!key) fail('unresolved ordinary occurrence identity');
        const prefs = Object.entries(model.normalizeText(entry.tab.payload.config.legendText) || {});
        const explicit = prefs.filter(([id]) => {
          const token = model.parse(id);
          return token[2] === plot.datasetUid && token[3] === target.plotObjectId;
        });
        if (explicit.length > 1 || (explicit.length && (explicit[0][0] !== key
          || explicit[0][1].mode !== records[0].labelIntent))) {
          fail('ordinary legend mode change has no qualified native inverse');
        }
        if (records[0].labelIntent === 'custom') {
          if (current[0].legendLabel !== records[0].label
            || (explicit.length && explicit[0][1].text !== records[0].label)) fail('ordinary custom legend text changed');
          continue;
        }
        if (current[0].legendLabel) fail('ordinary legend override changed');
        const layout = reader.locateSourceLegendTextLayout(outer,target);
        if (!layout) fail('inherited text layout is unavailable');
        const value = renames.get(plot.datasetUid);
        if (layout.text.value !== value) legendEdits.push({...target,baseline:layout.text.value,value});
      }
      if (legendEdits.length) {
        // Validate the entire physical edit set before admitting the table.
        const patch = Shared.prismCodec.patchSourceLegendLabels(binary,legendEdits);
        ensureOnlyPatchRanges(binary,patch.after,patch.ranges);
        result.push({tabId:snapshotTabId(entry.tab),graphId,expectedGraphBinaryHash:hash,legendEdits});
      }
    }
    return result;
  }

  async function planModernTablePatches(zip, document, bindings, stateChanges, sourceGroups, sourceIndex) {
    const tablePatches = [];
    const failures = [];
    for (const change of stateChanges.filter(item => item.reason === 'table-data')) {
      const entry = bindings.find(item => snapshotTabId(item.tab) === change.tabId
        && item.binding?.graphId === change.graphId);
      if (!entry) throw new Error('Prism save could not identify the changed table owner.');
      try {
        const sourceGroup = sourceGroups.get(entry.binding.tableId);
        const sourceRole = Shared.prismDocument.nativeSourceRole(entry.binding,entry.tab.dataBindings?.[0]);
        if(sourceGroup?.verifiedFrequencyEntries?.length){
          const plan = await planFrequencySourceTransaction(zip,document,sourceGroup);
          if(!plan) throw new Error('Native frequency graph/result dependencies do not match the verified source owner.');
          change.frequencySourcePlan = plan;
        }
        if(sourceRole !== 'raw-primary' && !(sourceRole === 'dependent-raw' && change.frequencySourcePlan
          && sourceGroup.verifiedFrequencyEntries.includes(entry))){
          throw new Error('Computed or unqualified dependent native data cannot be written as source observations.');
        }
        const sourceProof = sourceGroup?.editableEntries.includes(entry) ? sourceGroup.proof : null;
        const identity = await sourceTableIdentity(zip,document,entry.binding);
        const { format, dataFormat } = identity.tableSheet.table;
        const profile = prismWriteContract.profile;
        if (!profile.tableFormatVersions.includes(document.formatVersion)
          && !profile.additionalRawTableProfiles[document.formatVersion]?.includes(`${format}/${dataFormat}`)) {
          throw new Error('Prism source-data writeback has not been qualified for this container/table format.');
        }
        // Legacy graph-scoped baselines remain valid, but only a real
        // source proof may authorize a graph-independent table edit.
        if(!sourceProof){
          const graph=await graphIdentity(zip,document,entry.binding,change.graphId);
          const graphHash=await Shared.prismDocument.sha256(await memberBytes(zip,graph.binaryName,BINARY_LIMIT));
          if(!change.expectedGraphBinaryHash||graphHash!==String(change.expectedGraphBinaryHash).toLowerCase()){
            throw new Error(`Prism graph binary no longer matches its imported baseline (${change.graphId}).`);
          }
        }
        const exclusion=sourceGroup?.exclusionEffect;
        const groupedEffect=sourceGroup?.groupedSourceEffect;
        const { patches: memberPatches, changedDatasetIds: changedIds } = exclusion
          ? {patches:[{kind:'table-data',tableId:entry.binding.tableId,graphIds:[change.graphId],
            name:exclusion.name,before:exclusion.before,after:exclusion.after,sourceEffect:exclusion.effect.kind}],
            changedDatasetIds:[exclusion.effect.datasetId]}
          : await buildColumnTablePatches(zip, entry.binding, entry.tab, identity, change.graphId,
            groupedEffect?.structural&&groupedEffect.source===entry?groupedEffect:null);
        if(groupedEffect?.source===entry){
          for(const effect of groupedEffect.structural?[]:groupedEffect.metadata){
            const existing=memberPatches.find(patch=>patch.name===effect.name);
            const target=existing?parseJson(existing.after,existing.name):effect.dataset;
            if(existing){
              // Fixed-shape observation replacements preserve replicate
              // bounds. Apply the independently proven exclusion metadata
              // to the same dataset object as any title edit.
              if(!sameStyleValue(prismSourceModel.readReplicateMetadata(target,Number(identity.tableSheet.table.replicatesCount)),
                prismSourceModel.readReplicateMetadata(parseJson(effect.before,effect.name),Number(identity.tableSheet.table.replicatesCount)))){
                throw new Error('Grouped source exclusion cannot compose with changed replicate bounds.');
              }
              delete target.replicates;
              delete target['replicate ranges'];
              if(effect.dataset.replicates) target.replicates=effect.dataset.replicates;
              else target['replicate ranges']=effect.dataset['replicate ranges'];
              existing.after=encodeUtf8(JSON.stringify(target,null,'\t')+'\n');
            }else memberPatches.push({kind:'table-data',tableId:entry.binding.tableId,graphIds:[change.graphId],
              name:effect.name,before:effect.before,after:encodeUtf8(JSON.stringify(target,null,'\t')+'\n'),ranges:[]});
          }
          for(const id of groupedEffect.changedDatasetIds) if(!changedIds.includes(id)) changedIds.push(id);
        }
        // Resolve every dependent graph before admitting a source rename.
        if(format === 'xy' && dataFormat === 'y_sd_n'){
          const renames = new Map(memberPatches.flatMap(patch => {
            const match = /^data\/sets\/([^/]+)\.json$/.exec(patch.name);
            if(!match) return [];
            const before = parseJson(patch.before,patch.name).title;
            const after = parseJson(patch.after,patch.name).title;
            return before !== after ? [[match[1],after]] : [];
          }));
          if(renames.size){
            change.sourceLegendRenames = await planSummaryLegendRenames(zip,document,bindings,sourceGroup,sourceIndex,entry.binding.tableId,renames);
          }
        }
        // Physical observation attribution is independent of whether the
        // corresponding dataset's metadata actually requires a rewrite.
        const allIds = [...entry.binding.datasetIds, entry.binding.xDatasetId, entry.binding.rowTitlesDatasetId].filter(Boolean);
        const sharedAxisChanged = changedIds.some(id => id === entry.binding.xDatasetId || id === entry.binding.rowTitlesDatasetId);
        change.changedDatasetIds = sharedAxisChanged || memberPatches.some(patch => patch.name.endsWith('/content.json'))
          ? allIds : changedIds;
        if (memberPatches.length && !change.changedDatasetIds.length) throw new Error('Missing changed native dataset identities.');
        for (const patch of memberPatches) {
          if (change.graphIds) patch.graphIds = change.graphIds.slice();
          if (!addMemberPatch(tablePatches, patch)) {
            throw new Error(`Separate Graphitix tabs contain conflicting edits to Prism table ${patch.tableId}.`);
          }
        }
      } catch (error) {
        failures.push({ ...change, reason: 'table-data-unrepresentable',
          paths: ['/payload/data'], guidance: error?.message || String(error) });
      }
    }
    return { tablePatches, failures };
  }

  function analysisCodec(){
    return Shared.prismAnalyses||(typeof require==='function'?require('./prismAnalyses.js'):null);
  }

  async function analysisMemberPatches(zip,index,analysis,edits,graphIds,correlationRepeat=null){
    const codec=analysisCodec();
    if(!codec||!analysis||analysis.raw?.isCalculated!==true||analysis.uid!==analysis.locator
      || !graphIds.length) throw new Error('Prism analysis owner or calculated cache is unresolved.');
    const impact=prismSourceModel.dependencyImpact(index,{analysisIds:[analysis.uid]});
    if(impact.potentiallyStaleAnalysisIds.length!==1||impact.potentiallyStaleAnalysisIds[0]!==analysis.uid){
      throw new Error('Prism analysis has uncertified downstream analysis dependencies.');
    }
    const plan=codec.planAnalysisParameterFields(analysis,edits);
    if(!plan.changed) return [];
    if(plan.cachePolicy!=='remove-owned-json-result') throw new Error('Prism analysis cache policy is unsupported.');
    const prefix=`analyses/${analysis.uid}/`;
    const parameterName=prefix+'parameters.json',resultName=prefix+'results.json';
    const before=await memberBytes(zip,parameterName);
    const cache=await api.inspectOwnedAnalysisParameterCache(zip,{
      analysisId:analysis.uid,resultSchema:plan.resultSchema,parameterCachePolicy:plan.parameterCachePolicy,
      allowResultOnlyInvalidated:!!correlationRepeat
    });
    const previouslyInvalidated=cache.state==='absent'&&plan.allowAbsentResultCache===true
      && plan.parameterCachePolicy==='remove-owned-binary-parameters';
    const resultOnlyInvalidated=cache.state==='result-only-absent'&&!!correlationRepeat;
    if(resultOnlyInvalidated){
      const retained=await api.inspectOwnedAnalysisCache(zip,{
        analysisId:analysis.uid,sourceTableId:correlationRepeat.sourceTableId,
        resultSchema:plan.resultSchema,resultTableIds:correlationRepeat.retainedResultTableIds,
        materializedPolicy:'retain',retainParameterCache:true
      });
      if(retained.state!=='absent') throw new Error('Correlation repeated parameter edit lacks its complete retained result views.');
    }
    if(cache.state!=='complete'&&!previouslyInvalidated&&!resultOnlyInvalidated){
      throw new Error('Native analysis parameter/result cache is not complete under the qualified policy: '+cache.state+'.');
    }
    const resultBefore=cache.resultBefore;
    const sheet=parseJson(await memberBytes(zip,prefix+'sheet.json'),prefix+'sheet.json');
    if(sheet.uid!==analysis.uid||sheet.analysisClass!==analysis.analysisClass||sheet.isCalculated!==true
      || !sameStyleValue(parseJson(before,parameterName),analysis.parameters)){
      throw new Error('Prism analysis archive identity or cache schema differs from its source.');
    }
    const after=encodeUtf8(JSON.stringify(plan.parameters,null,2));
    const patches=[{kind:'analysis-parameters',name:parameterName,analysisId:analysis.uid,graphIds,
      before,after,expected:plan.expected,parameterCachePolicy:plan.parameterCachePolicy,
      resultCacheState:previouslyInvalidated?'absent':resultOnlyInvalidated?'result-only-absent':'present',
      ...(resultOnlyInvalidated?{correlationRepeat}:{} )}];
    if(resultBefore!==null) patches.push({kind:'analysis-result-invalidation',name:resultName,analysisId:analysis.uid,graphIds,
      before:resultBefore,after:null});
    if(!previouslyInvalidated&&plan.parameterCachePolicy==='remove-owned-binary-parameters'){
      const name=prefix+'parameters.dt';
      patches.push({kind:'analysis-parameter-cache-invalidation',name,
        analysisId:analysis.uid,graphIds,before:await memberBytes(zip,name),after:null});
    }
    return patches;
  }

  async function analysisTransitionMemberPatches(zip,index,document,entry,change,bindings){
    const binding=entry.binding;
    const analysis=index.analysesByUid.get(change.analysisId);
    const table=prismSourceModel.resolveEditableSourceTable(index,binding);
    const identity=await graphIdentity(zip,document,binding,change.graphId);
    const dependentGraphs=prismSourceModel.dependencyImpact(index,{analysisIds:[change.analysisId]}).graphIds;
    if(await Shared.prismDocument.sha256(await memberBytes(zip,identity.binaryName,BINARY_LIMIT))!==change.expectedGraphBinaryHash
      ||bindings.some(other=>other!==entry&&(other.binding?.tableId===binding.tableId
        ||dependentGraphs.includes(other.binding?.graphId)))){
      throw new Error('Edited native analysis has competing owners or an invalid graph baseline.');
    }
    let planned;
    if(change.request?.predictionSettings||Object.hasOwn(change.request||{},'curveConfidenceLevel')){
      const prediction=!!change.request.predictionSettings;
      const recipe=resolveOlsTransitionRecipe(index,entry,prediction?'prediction':'curve-confidence');
      const target=prediction?change.request.predictionSettings:change.request.curveConfidenceLevel;
      if(!recipe||recipe.analysis!==analysis||!sameStyleValue(recipe.settings,target)
        ||change.sourceDataChanged||change.sourceDataCause)
        throw new Error('Native OLS owner or source transition is not qualified.');
      const binaryInfo=await Shared.prismBinary.inspect(await memberBytes(zip,identity.binaryName,BINARY_LIMIT),
        data=>(global.pako||globalThis.pako).inflate(data));
      const context={index,graphId:change.graphId,binaryInfo,
        parameterCachePresent:!!zip.file('analyses/'+analysis.uid+'/parameters.dt')};
      planned=prediction?analysisCodec().planNativeLinearPredictionCacheTransition(analysis,table,context,recipe.edit):
        analysisCodec().planNativeOlsCurveConfidenceCacheTransition(analysis,table,context,recipe.edit);
    }else planned=analysisCodec().planAnalysisOwnerTransition(analysis,table,index,document,change.request);
    if(!planned||(planned.sourceOnly||planned.sourceDataChanged)!==!!change.sourceDataCause) throw new Error('Native input, method, source or output transition is not qualified.');
    const transition=change.sourceDataCause?{...planned,sourceDataCause:change.sourceDataCause}:planned;
    // PCFF comparison rows are an independent dependency channel, even
    // when no corresponding bracket is visible. Preserve the stricter
    // presentation guard until the affected native graph inverse is qualified.
    if(Object.keys(document.sheets||{}).some(key=>!['data','graphs','analyses','info'].includes(key))){
      throw new Error('Native analysis edits with layouts or unknown sheet consumers are not qualified.');
    }
    for(const [id,graph] of index.graphsByUidOrLocator){
      if(id!==graph.locator||id===transition.graphId) continue;
      const bytes=await memberBytes(zip,'graphs/'+id+'/data.bin',BINARY_LIMIT);
      const info=await Shared.prismBinary.inspect(bytes,data=>(global.pako||globalThis.pako).inflate(data));
      const comparison=info?.comparisonPresentation;
      const dependencies=prismSourceModel.resolveGraphComparisonDependencies(index,id,info);
      if(dependencies.status==='unresolved'||dependencies.analysisUids.includes(analysis.uid)
        ||(comparison&&comparison.status!=='decoded')){
        throw new Error('A native graph comparison depends on the edited analysis or has unresolved identity.');
      }
    }
    if(transition.graphId&&bindings.some(other=>other.binding?.graphId===transition.graphId)){
      throw new Error('The affected native result graph has an independent workspace owner.');
    }
    if(!validTransitionParameterCachePolicy(transition,name=>!!zip.file(name)))
      throw new Error('Native analysis parameter-cache policy is not qualified.');
    const cache=await api.inspectOwnedAnalysisCache(zip,{
      analysisId:transition.analysisId,sourceTableId:transition.sourceTableId,
      resultSchema:transition.resultSchema,resultTableIds:transition.retainedResultTableIds,
      materializedPolicy:transition.materializedCachePolicy,
      removeParameterCache:transition.parameterCachePolicy!=='require-absent-binary-parameters'
    });
    // Only the independently qualified planner can admit a repeated
    // transaction from an entirely absent cache. Retain the full member
    // contract for assembly and semantic readback in both states.
    if((cache.state!=='complete'&&!(cache.state==='absent'&&permitsAbsentAnalysisTransition(transition)))
      ||!equalIds(cache.cacheMembers,transition.cacheMembers)){
      throw new Error('Native analysis cache is not complete under the qualified transition policy: '+cache.state+'.');
    }
    const common={kind:'analysis-transition',analysisId:analysis.uid,graphIds:[change.graphId],
      transition:{...transition,cacheState:cache.state}};
    const patches=[];
    for(const item of transition.jsonChanges){
      const before=await memberBytes(zip,item.name);
      if(!sameStyleValue(parseJson(before,item.name),item.before)) throw new Error('Native transition metadata baseline changed: '+item.name);
      patches.push({...common,name:item.name,before,after:encodeUtf8(JSON.stringify(item.after,null,2))});
    }
    const cacheRemovals=cache.state==='complete'?transition.cacheMembers:[];
    for(const name of [...cacheRemovals,...transition.obsoleteMembers]){
      const before=await memberBytes(zip,name,name.endsWith('.bin')||name.endsWith('.dt')?BINARY_LIMIT:MAX_JSON_BYTES);
      patches.push({...common,name,before,after:null});
    }
    return patches;
  }

  async function planModernAnalysisPatches(zip,document,index,bindings,stateChanges){
    const patches=[],failures=[],claimed=new Set();
    const changes=stateChanges.filter(change=>prismWriteContract.stateChangeReasons.analysis.includes(change.reason));
    for(const change of changes){
      try{
        const entry=bindings.find(candidate=>snapshotTabId(candidate.tab)===change.tabId
          && candidate.binding?.graphId===change.graphId);
        if(change.reason==='analysis-transition'){
          // Combined source/recipe edits are admitted only when the canonical
          // physical CSV change and the complete dependency closure are known.
          if(change.sourceDataChanged) continue;
          if(!entry||claimed.has(change.analysisId)) throw new Error('Conflicting native analysis edit owner.');
          const planned=await analysisTransitionMemberPatches(zip,index,document,entry,change,bindings);
          patches.push(...planned); claimed.add(change.analysisId); continue;
        }
        const owner=Shared.prismCapabilities.getAnalysisOwnerContract(entry?.binding?.component);
        if(!entry||!owner||!Object.keys(owner.fields).length||document.formatVersion!==owner.formatVersion
          || entry.binding.component!==entry.tab.type||entry.binding.component!==entry.tab.payload?.type){
          throw new Error('Prism analysis owner profile is unsupported.');
        }
        const identity=await graphIdentity(zip,document,entry.binding,change.graphId);
        const bytes=await memberBytes(zip,identity.binaryName,BINARY_LIMIT);
        if(await Shared.prismDocument.sha256(bytes)!==change.expectedGraphBinaryHash){
          throw new Error('Prism analysis graph baseline differs from its retained source.');
        }
        const lineage=prismSourceModel.resolveGraphLineage(index,change.graphId);
        const id=lineage.analysisUids[0],analysis=index.analysesByUid.get(id);
        if(lineage.status!=='analysis-derived'||lineage.analysisUids.length!==1||lineage.inputs.length!==owner.graphInputCount(analysis?.inputDatasetUids?.length || 0)
          || lineage.sourceTableOwners.length!==1||lineage.sourceTableOwners[0]!==entry.binding.tableId
          || analysis?.analysisClass!==owner.analysisClass||!equalIds(analysis.inputDatasetUids,entry.binding.datasetIds)
          || !equalIds(analysis.inputSheets,[entry.binding.dataSheetId])
          || !equalIds(identity.graphSheet.inputDataSets,lineage.inputs.map(input=>input.datasetUid))){
          throw new Error('Prism analysis lineage is not uniquely resolved.');
        }
        const dependentGraphs=prismSourceModel.dependencyImpact(index,{analysisIds:[id]}).graphIds;
        if(!equalIds(dependentGraphs,[change.graphId])
          || !analysisCodec().validateAnalysisParameterOwner(analysis,{index,binding:entry.binding,
            graphSheet:identity.graphSheet,lineage,payload:entry.tab.payload})){
          throw new Error('Prism analysis result ownership or complete graph closure is not qualified.');
        }
        if(claimed.has(id)||bindings.some(other=>other!==entry
          && dependentGraphs.includes(other.binding?.graphId))){
          throw new Error('Independent Graphitix tabs share this native analysis; reconcile owners before writeback.');
        }
        claimed.add(id);
        const source=analysisCodec().readAnalysisParameterFields(analysis);
        if(!source) throw new Error('Prism analysis parameters are not decoded.');
        for(const [field,value] of Object.entries(source.values)){
          const path=owner.fields[field];
          if(!path||!Shared.prismDocument.matchesAnalysisBaseline(entry.binding.savebackProof,path,
            Shared.prismCapabilities.analysisValueForOwner(owner,field,value),entry.binding.component)){
            throw new Error('Prism analysis settings differ from the imported owner baseline.');
          }
        }
        const edits=change.edits.map(edit=>{
          const field=Object.keys(owner.fields).find(key=>owner.fields[key]===edit.path);
          if(!field||!Object.hasOwn(source.values,field)
            || (owner.writableFields && !owner.writableFields.includes(field))) {
            throw new Error('Prism analysis field does not belong to this writable owner.');
          }
          return {field,value:Shared.prismCapabilities.analysisValueForCodec(owner,field,edit.value),
            baseline:source.values[field]};
        });
        let correlationRepeat=null;
        if(analysis.analysisClass==='CORRELATION'&&source.values.confidenceLevel===0.95
          &&edits.length===1&&edits[0].field==='confidenceLevel'){
          const hasSourceEdit=stateChanges.some(item=>item.reason==='table-data'
            &&item.tabId===change.tabId&&item.graphId===change.graphId);
          const target=edits[0].value;
          if((!hasSourceEdit&&target===0.9)||(hasSourceEdit&&target===0.99)){
            const table=prismSourceModel.resolveEditableSourceTable(index,entry.binding);
            const contract=analysisCodec().planSourceDataCache(analysis,table,{index,graphId:change.graphId,
              document,binding:entry.binding,payload:entry.tab.payload});
            if(contract?.correlationSourceRecipe) correlationRepeat={sourceTableId:table.uid,
              retainedResultTableIds:contract.retainedResultTableIds};
          }
        }
        const planned=await analysisMemberPatches(zip,index,analysis,edits,[change.graphId],correlationRepeat);
        change.analysisId=id;
        change.edits=change.edits.map((edit,i)=>({...edit,
          baseline:Shared.prismCapabilities.analysisValueForOwner(owner,edits[i].field,edits[i].baseline)}));
        patches.push(...planned);
      }catch(error){
        failures.push({...change,reason:'analysis-parameters-unrepresentable',
          paths:change.edits.map(edit=>edit.path),guidance:error.message});
      }
    }
    return {patches,failures};
  }

  function nativeAnalysisDependencyBlocks(sourceIndex, bindings, stateChanges) {
    if(!sourceIndex || typeof prismSourceModel?.dependencyImpact !== 'function') return [];
    const blocks = [];
    for(const change of stateChanges.filter(item => item.reason === 'table-data')){
      const entry = bindings.find(candidate => snapshotTabId(candidate.tab) === change.tabId
        && String(candidate.binding?.graphId || '') === String(change.graphId || ''));
      if(!entry) continue;
      const binding = entry.binding || {};
      const datasetIds = change.changedDatasetIds ?? [...(binding.datasetIds || []), binding.xDatasetId, binding.rowTitlesDatasetId]
        .filter(Boolean).map(String);
      const impact = prismSourceModel.dependencyImpact(sourceIndex, { datasetIds });
      if(!impact.potentiallyStaleAnalysisIds.length) continue;
      blocks.push({
        tabId: change.tabId, graphId: change.graphId,
        reason: 'native-analysis-dependency-stale',
        paths: ['/payload/data'],
        impactedAnalyses: impact.potentiallyStaleAnalysisIds,
        invalidatedResultViews: impact.invalidatedResultViewIds,
        invalidatedDatasets: impact.invalidatedDatasetIds,
        guidance: 'Changed source data feeds a stored native analysis; save as .graph until native recalculation is certified.'
      });
    }
    return blocks;
  }

  // A verified materialized analysis is a dependency consequence, not a
  // second editable table. Remove only its owned cached storage and result
  // JSON; the original native recipe, result views and dataset IDs remain.
  // Prism regenerates these values on activation from the edited source.
  async function validateOwnedMaterializedStorage(zip,tableId){
    const names=['content.json','data.csv','data.dt'].map(member=>'data/tables/'+tableId+'/'+member);
    if(names.some(name=>!zip.file(name))) return null;
    const content=parseJson(await memberBytes(zip,names[0]),names[0]);
    if(!content||typeof content!=='object'||Array.isArray(content)
      ||content.$id!=='sheets/data_sheet/data_table/data_table_storage.schema.json'
      ||content.version!==1||!Number.isSafeInteger(content.numberOfRows)||content.numberOfRows<0
      ||!Number.isSafeInteger(content.numberOfColumns)||content.numberOfColumns<1) return null;
    return names;
  }

  // Classify presence independently of permission to invalidate. The same
  // exact member group is authoritative at planning and archive assembly.
  function classifyOwnedCacheMembers(cacheMembers, hasMember){
    const present = cacheMembers.filter(hasMember).length;
    return present === 0 ? 'absent' : present === cacheMembers.length ? 'complete' : 'incomplete';
  }

  // A result-only invalidation is a directional state, not generic
  // acceptance of a partially missing parameter/result group.
  function classifyParameterCacheMembers(cacheMembers,hasMember,allowResultOnlyInvalidated=false){
    const state=classifyOwnedCacheMembers(cacheMembers,hasMember);
    return state==='incomplete'&&allowResultOnlyInvalidated&&cacheMembers.length===2
      &&!hasMember(cacheMembers[0])&&hasMember(cacheMembers[1])?'result-only-absent':state;
  }

  function parameterResultCacheMembers(analysisId, parameterCachePolicy){
    if(!analysisId || ![null,'remove-owned-binary-parameters'].includes(parameterCachePolicy)) return null;
    const prefix = 'analyses/'+analysisId+'/';
    return [prefix+'results.json',...(parameterCachePolicy === 'remove-owned-binary-parameters'
      ? [prefix+'parameters.dt'] : [])];
  }

  // Older qualified parameter-only profiles retain all materialized tables.
  // Their result-schema check remains distinct from the stronger, typed
  // result envelope required by full materialized-cache transitions.
  api.inspectOwnedAnalysisParameterCache = async function inspectOwnedAnalysisParameterCache(zip,{
    analysisId,resultSchema,parameterCachePolicy=null,allowResultOnlyInvalidated=false
  }){
    const cacheMembers = parameterResultCacheMembers(analysisId,parameterCachePolicy);
    if(!cacheMembers || !resultSchema) return {state:'incomplete',cacheMembers:[]};
    const state=classifyParameterCacheMembers(cacheMembers,name=>!!zip.file(name),
      allowResultOnlyInvalidated&&resultSchema==='analyses/correlation/results.schema.json'
        &&parameterCachePolicy==='remove-owned-binary-parameters');
    if(state !== 'complete') return {state,cacheMembers,resultBefore:null};
    const resultBefore = await memberBytes(zip,cacheMembers[0]);
    const result = parseJson(resultBefore,cacheMembers[0]);
    if(!result || typeof result !== 'object' || Array.isArray(result) || result.$id !== resultSchema){
      return {state:'incomplete',cacheMembers,resultBefore:null};
    }
    return {state,cacheMembers,resultBefore};
  };

  // Inspect the exact, already-owned cache set. A result-only inverse
  // retains materialized storage; a full materialized inverse removes it.
  // The parameter binary is part of the group only for transitions that
  // invalidate it. Absence and partial deletion have different meanings.
  api.inspectOwnedAnalysisCache=async function inspectOwnedAnalysisCache(zip,{
    analysisId,sourceTableId,resultSchema,resultTableIds,materializedPolicy,
    removeParameterCache=false,retainParameterCache=false,allowLegacyStub=false
  }){
    const invalid={state:'incomplete',cacheMembers:[]};
    if(!analysisId||!sourceTableId||!resultSchema||!['retain','remove'].includes(materializedPolicy)
      ||(removeParameterCache&&retainParameterCache)
      ||!Array.isArray(resultTableIds)||!resultTableIds.length
      ||new Set(resultTableIds).size!==resultTableIds.length
      ||resultTableIds.some(id=>!id||id===sourceTableId)) return invalid;
    const prefix='analyses/'+analysisId+'/';
    const resultName=prefix+'results.json';
    const tables=resultTableIds.map(tableId=>({tableId,names:['content.json','data.csv','data.dt']
      .map(member=>'data/tables/'+tableId+'/'+member)}));
    const cacheMembers=[resultName,...(removeParameterCache?[prefix+'parameters.dt']:[]),
      ...(materializedPolicy==='remove'?tables.flatMap(table=>table.names):[])];
    const state=classifyOwnedCacheMembers(cacheMembers,name=>!!zip.file(name));
    // Required retained binary storage is independent of invalidatable members.
    if(state==='incomplete'||(retainParameterCache&&!zip.file(prefix+'parameters.dt')))
      return {...invalid,cacheMembers};
    // Retained storage is required even if every invalidatable member is absent.
    if(state==='complete'||materializedPolicy==='retain'){
      for(const {tableId} of tables){
        if(!await validateOwnedMaterializedStorage(zip,tableId)) return {...invalid,cacheMembers};
      }
    }
    if(state==='absent') return {state,cacheMembers,resultName,tables};
    const resultBefore=await memberBytes(zip,resultName);
    const result=parseJson(resultBefore,resultName);
    if(!result||typeof result!=='object'||Array.isArray(result)) return {...invalid,cacheMembers};
    const calculated=result.$id===resultSchema&&result.version==='0.0.0'&&result.content?.status?.error==='VALID';
    const stub=allowLegacyStub&&Object.keys(result).length===1;
    if(result['@class']!=='AnalysisResults'||(!calculated&&!stub)) return {...invalid,cacheMembers};
    return {state:'complete',cacheMembers,resultName,resultBefore,tables};
  };

  async function planOwnedMaterializedCachePatches(zip,cause,{resultSchema,resultTableIds,allowLegacyStub=false,allowAbsent=false}) {
    const cache=await api.inspectOwnedAnalysisCache(zip,{
      analysisId:cause.analysisId,sourceTableId:cause.tableId,resultSchema,resultTableIds,
      materializedPolicy:'remove',allowLegacyStub
    });
    if(cache.state==='absent'&&allowAbsent) return [];
    if(cache.state!=='complete') return null;
    const planned=[{kind:'analysis-result-invalidation',name:cache.resultName,...cause,
      resultTableIds,before:cache.resultBefore,after:null}];
    for(const {tableId,names} of cache.tables){
      for(const name of names) planned.push({kind:'analysis-materialized-invalidation',name,...cause,
        resultTableId:tableId,before:await memberBytes(zip,name,MAX_UNCOMPRESSED_BYTES),after:null});
    }
    return planned;
  }

  async function planMaterializedDependencyInvalidations(zip,document,index,bindings,block,entry,group,csv,yOnly,analysisPatches) {
    const table=index.tablesByUid.get(entry.binding.tableId);
    if(!group?.changed||!group.verifiedDerivedEntries.length||table?.kind!=='source'
      ||table.raw?.format!=='xy'||table.raw.dataFormat!=='y_replicates'
      ||!table.raw.xDataSet||table.raw.rowTitlesDataSet
      ||block.impactedAnalyses.length<1||block.impactedAnalyses.length>2) return null;
    const impacted=block.impactedAnalyses;
    const transformIds=impacted.filter(id=>index.analysesByUid.get(id)?.analysisClass==='TRNSFORM');
    if(transformIds.length!==1||analysisPatches.some(patch=>impacted.includes(patch.analysisId))) return null;
    const root=transformIds[0],rootImpact=prismSourceModel.dependencyImpact(index,{analysisIds:[root]});
    if(rootImpact.potentiallyStaleAnalysisIds.length!==impacted.length
      ||!impacted.every(id=>rootImpact.potentiallyStaleAnalysisIds.includes(id))) return null;
    // The tested native nonlinear chain is stable on Y changes. Its X
    // change witnesses regenerate correct values but change native graph
    // bounds on reopening. Do not certify that geometry profile yet.
    if(impacted.length===2&&!yOnly) return null;
    // The full physical dependency closure includes unresolved consumers
    // of result X/row-title storage, not just verified Y-series lineage.
    const dependentGraphs=rootImpact.graphIds;
    const verifiedOwners=new Set([...group.editableEntries,...group.verifiedDerivedEntries]);
    if(!dependentGraphs.length||bindings.some(other=>other!==entry&&!verifiedOwners.has(other)
      &&(other.binding?.tableId===entry.binding.tableId||dependentGraphs.includes(other.binding?.graphId)))) return null;
    for(const graphId of dependentGraphs){
      const owner=group.verifiedDerivedEntries.find(item=>item.binding.graphId===graphId);
      if(!owner||!owner.binding.derivedTransform) return null;
      const identity=await graphIdentity(zip,document,owner.binding,graphId);
      const plan=identity.transformPlan;
      if(!plan||plan.transformAnalysisId!==root||plan.transform?.target!=='x'
        ||plan.transform.transformSpec?.type!=='log'||plan.transform.transformSpec.base!==10
        ||plan.transform.transformSpec.pseudoCount!==0||plan.transform.operations?.length
        ||!equalIds(plan.observedSourceDatasetIds,table.raw.dataSets)
        ||!equalIds([root,...plan.omittedAnalysisIds],impacted)
        ||(impacted.length===2&&(!plan.fitRecipe||plan.fitRecipe.analysisId!==impacted[1]
          ||plan.fitRecipe.modelId!=='doseResponse4pl'))) return null;
    }
    const planned=[];
    let cacheState=null;
    for(const id of impacted){
      const analysis=index.analysesByUid.get(id),isTransform=id===root;
      if(!analysis||analysis.uid!==analysis.locator||analysis.raw?.isCalculated!==true
        ||analysis.raw.isAllDataAnalyzed!==true||analysis.parameters?.version!=='0.0.0'
        ||analysis.parameters?.['@class']!=='AnalysisParameters'
        ||analysis.analysisClass!==(isTransform?'TRNSFORM':'NONLINEAR_REGRESSION')) return null;
      const schema=isTransform?'transform':'nonlinear_regression';
      const expectedViews=isTransform?[['Transformed data',0,'y_replicates']]
        :[['Table of results',1,'text'],['Curve',2,'y_single'],['Curve',3,'y_single']];
      const resultTables=[...index.tablesByUid.values()].filter(t=>t.originAnalysisUid===id);
      if(resultTables.length!==expectedViews.length||analysis.resultViews.length!==expectedViews.length) return null;
      const tables=[];
      for(const [name,viewIdx,format] of expectedViews){
        const views=analysis.resultViews.filter(v=>v.raw?.name===name&&v.raw.viewIdx===viewIdx
          &&v.raw.uid===v.uid&&v.declaration?.uid===v.uid&&v.declaration.title===name);
        const matches=resultTables.filter(t=>t.sheetUid===views[0]?.raw.dataSheet);
        if(views.length!==1||matches.length!==1) return null;
        const t=matches[0];
        if(t.kind!=='derived'||t.raw?.format!=='view'||t.raw.dataFormat!==format
          ||t.uid===table.uid||!t.raw.dataSets.every(uid=>analysis.resultDatasetUids.includes(uid))) return null;
        tables.push(t);
      }
      if(new Set(tables.map(t=>t.uid)).size!==tables.length) return null;
      const cause={analysisId:id,graphIds:csv.graphIds.slice(),tableId:csv.tableId,dataMember:csv.name};
      const patches=await planOwnedMaterializedCachePatches(zip,cause,{
        resultSchema:'analyses/'+schema+'/results.schema.json',resultTableIds:tables.map(t=>t.uid),
        allowAbsent:true
      });
      if(!patches) return null;
      // A repeated source transaction may reuse an entirely invalidated
      // dependency chain. Do not mix a fresh cache from one analysis with
      // an absent cache from another; the native witness is chain-wide.
      const state=patches.length?'complete':'absent';
      if(cacheState!==null&&cacheState!==state) return null;
      cacheState=state;
      planned.push(...patches);
    }
    return planned;
  }

  async function planSummaryFitCacheInvalidations(zip, document, index, bindings, entry, group, block, csv, before, after, existing) {
    const binding = entry.binding;
    const roles = binding.sourceProjection?.summaryRoles;
    if (!binding.sourceTableOnly || binding.dataFormat !== 'y_sd_n' || binding.tableType !== 'xy'
      || !group?.changed || group.editableEntries.length !== 1 || group.editableEntries[0] !== entry
      || !group.verifiedDerivedEntries.length || block.impactedAnalyses.length !== 2
      || existing.some(patch => block.impactedAnalyses.includes(patch.analysisId))
      || !Array.isArray(roles)
      || before.some((row, i) => row.cells.length !== roles.length
        || row.cells.some((value, j) => value !== after[i].cells[j] && roles[j] !== 'mean'))) return null;
    const [root, fit] = block.impactedAnalyses.map(id => index.analysesByUid.get(id));
    if (root?.analysisClass !== 'TRNSFORM' || fit?.analysisClass !== 'NONLINEAR_REGRESSION'
      || !equalIds(root.inputSheets, [binding.dataSheetId])
      || !equalIds(root.inputDatasetUids, binding.datasetIds)
      || !equalIds(prismSourceModel.dependencyImpact(index, { analysisIds: [root.uid] }).potentiallyStaleAnalysisIds,
        block.impactedAnalyses)) return null;

    // The source is shared, but every native graph owns its exact projection.
    // A verified visible subset is never authority for a different graph or
    // for an incomplete dependency closure.
    const owners = new Map(group.verifiedDerivedEntries.map(owner => [owner.binding.graphId, owner]));
    const verifiedOwners = new Set([entry, ...group.verifiedDerivedEntries]);
    if (owners.size !== group.verifiedDerivedEntries.length || owners.has('')
      || bindings.some(other => other.binding?.tableId === binding.tableId && !verifiedOwners.has(other))) return null;
    const impact = prismSourceModel.dependencyImpact(index, {
      datasetIds: [...binding.datasetIds, binding.xDatasetId, binding.rowTitlesDatasetId].filter(Boolean),
      analysisIds: block.impactedAnalyses
    });
    const referencedGraphs = new Set(impact.graphIds);
    const dependentGraphs = document.sheets.graphs.filter(id => {
      const lineage = prismSourceModel.resolveGraphLineage(index, id);
      return referencedGraphs.has(id) || lineage.sourceTableOwners.includes(binding.tableId)
        || lineage.analysisUids.some(uid => block.impactedAnalyses.includes(uid));
    });
    if (dependentGraphs.length !== owners.size || dependentGraphs.some(id => !owners.has(id))
      || csv.graphIds.length !== owners.size || csv.graphIds.some(id => !owners.has(id))) return null;
    for (const [graphId, owner] of owners) {
      const lineage = prismSourceModel.resolveGraphLineage(index, graphId);
      if (!equalIds(lineage.sourceTableOwners, [binding.tableId])) return null;
      const { summaryPlan } = await graphIdentity(zip, document, owner.binding, graphId);
      if (!summaryPlan || summaryPlan.sourceSheetId !== binding.dataSheetId
        || summaryPlan.transform?.target !== 'x' || summaryPlan.transform.transformSpec?.type !== 'log'
        || summaryPlan.transform.transformSpec.base !== 10 || summaryPlan.transform.transformSpec.pseudoCount !== 0) return null;
      // The dependency closure belongs to the source, not to an individual
      // plot. A graph may display the transformed observations alone or a
      // verified subset of fitted curves. Verify its exact dependency prefix
      // and the ordered result-to-input associations independently.
      const expectedAnalyses = summaryPlan.fit ? [root.uid, fit.uid] : [root.uid];
      if (!equalIds(lineage.analysisUids, expectedAnalyses)) return null;
      if (summaryPlan.fit) {
        const { fitCurveBindings, curvePlotIds, plotIds } = summaryPlan;
        if (summaryPlan.fit.analysisId !== fit.uid || !Array.isArray(fitCurveBindings)
          || !Array.isArray(curvePlotIds) || !curvePlotIds.length
          || fitCurveBindings.length !== plotIds.length
          || !equalIds(fitCurveBindings.map(item => item.sourcePlotId), plotIds)) return null;
        const visibleCurves = fitCurveBindings.map(item => item.curvePlotId).filter(id => id !== null);
        if (new Set(visibleCurves).size !== visibleCurves.length
          || !equalIds(visibleCurves.slice().sort(), curvePlotIds.slice().sort())) return null;
      } else if (summaryPlan.curvePlotIds?.length || summaryPlan.fitCurveBindings?.length) return null;
    }
    const patches = [];
    for (const [analysis, family] of [[root, 'transform'], [fit, 'nonlinear_regression']]) {
      const name = `analyses/${analysis.uid}/results.json`;
      if (analysis.uid !== analysis.locator || !zip.file(name)) return null;
      const bytes = await memberBytes(zip, name);
      const result = parseJson(bytes, name);
      const stub = analysis.raw.isCalculated === false && Object.keys(result).length === 1
        && ![...index.tablesByUid.values()].some(table => table.originAnalysisUid === analysis.uid
          && ['content.json', 'data.csv', 'data.dt'].some(member => zip.file(`data/tables/${table.uid}/${member}`)));
      const calculated = analysis.raw.isCalculated === true
        && result.$id === `analyses/${family}/results.schema.json`
        && result.version === '0.0.0' && result.content?.status?.error === 'VALID';
      if (result['@class'] !== 'AnalysisResults' || (!stub && !calculated)) return null;
      patches.push({ kind: 'analysis-result-invalidation', name, analysisId: analysis.uid,
        graphIds: csv.graphIds.slice(), tableId: csv.tableId, dataMember: csv.name, before: bytes, after: null });
    }
    return patches;
  }

  // A fixed-shape terminal clear changes the occupied replicate extent,
  // not the table dimensions or any other dataset metadata. Validate the
  // complete metadata inverse against the original physical CSV.
  function verifiesTerminalClearMetadata(table,patches,before,after){
    const raw=table?.raw;
    if(raw?.format!=='column'||raw.dataFormat!=='y_single'||raw.xDataSet||raw.rowTitlesDataSet
      ||raw.dataSets?.length!==1||patches.length!==1) return false;
    const id=raw.dataSets[0],patch=patches[0];
    if(patch.name!=='data/sets/'+id+'.json') return false;
    const origin=parseJson(patch.before,patch.name),target=parseJson(patch.after,patch.name);
    const rep=origin?.replicates?.[0];
    if(origin?.uid!==id||origin.replicates?.length!==1||origin['replicate ranges']!=null
      ||rep?.valueType!=='real'||!equalIds(rep.commonAttributes,['NUMERIC'])
      ||Object.keys(rep).some(key=>!['@class','valueType','commonAttributes','decimalsLength','significantDigitsCount','firstRow','lastRow'].includes(key))) return false;
    const originalBounds=nativeReplicateBounds(before,0),targetBounds=nativeReplicateBounds(after,0);
    if(rep.firstRow!==originalBounds.firstRow||rep.lastRow!==originalBounds.lastRow
      ||targetBounds.firstRow!==originalBounds.firstRow||targetBounds.lastRow!==originalBounds.lastRow-1) return false;
    Object.assign(rep,targetBounds);
    return sameStyleValue(origin,target);
  }

  async function planDataCacheInvalidations(zip, document, index, bindings, changes, tablePatches, analysisPatches, sourceGroups, verifiedCorrelationSources) {
    const blocked = nativeAnalysisDependencyBlocks(index, bindings, changes);
    const remaining = [], qualifiedAnalysisIds = new Set();
    const compiledCombinedChanges=new Set();
    for (const block of blocked) {
      const entry = bindings.find(item => snapshotTabId(item.tab) === block.tabId
        && item.binding?.graphId === block.graphId);
      const binding = entry?.binding;
      const change = changes.find(item => item.reason === 'table-data' && item.tabId === block.tabId
        && item.graphId === block.graphId);
      const table = index.tablesByUid.get(binding?.tableId);
      const dataMember = `data/tables/${binding?.tableId}/data.csv`;
      const own = tablePatches.filter(patch => patch.tableId === binding?.tableId);
      const csv = own.find(patch => patch.name === dataMember);
      const group = sourceGroups.get(binding?.tableId);
      const verifiedOwners = new Set([...(group?.editableEntries || []),...(group?.verifiedDerivedEntries || [])]);
      const exclusion=group?.exclusionEffect;
      const sourcePatch=csv||(!csv&&exclusion&&own.length===1?own[0]:null);
      if (!change || !sourcePatch || document.formatVersion !== '1-2-0'
        || !equalIds(sourcePatch.graphIds, change.graphIds || [block.graphId])
        || !change.changedDatasetIds?.length) {
        remaining.push(block);
        continue;
      }
      const before=parseNativeCsvRecords(CSV_UTF8.decode(csv?csv.before:await memberBytes(zip,dataMember,MAX_UNCOMPRESSED_BYTES)));
      const after=csv?parseNativeCsvRecords(CSV_UTF8.decode(csv.after)):before;
      const toggle=!csv&&exclusion&&prismSourceModel.classifyNativeSingleColumnExclusionEffect(
        parseJson(sourcePatch.before,sourcePatch.name),parseJson(sourcePatch.after,sourcePatch.name));
      const effect=csv?prismSourceModel.classifyFixedShapeNumericSourceEdit(before,after):toggle?.kind;
      const metadataPatches=own.filter(patch=>patch!==csv);
      const terminalClear=effect==='terminal-numeric-clear';
      const metadataValid=toggle?sourcePatch.name===exclusion.name&&toggle.datasetId===exclusion.effect.datasetId
        &&sourcePatch.sourceEffect===toggle.kind
        :terminalClear?verifiesTerminalClearMetadata(table,metadataPatches,before,after):
        metadataPatches.every(patch=>/^data\/sets\/[^/]+\.json$/.test(patch.name)
          &&sameStyleValue(parseJson(patch.before,patch.name),parseJson(patch.after,patch.name)));
      // Classifying a physical effect does not authorize it for every
      // dependent analysis. Other families retain their numeric-only gate.
      if(!effect||!metadataValid||((terminalClear||toggle)&&!change.frequencySourcePlan)){
        remaining.push(block);
        continue;
      }
      if(change.frequencySourcePlan){
        const plan = change.frequencySourcePlan;
        const existing = analysisPatches.some(patch=>block.impactedAnalyses.includes(patch.analysisId));
        const affected = new Set(plan.affectedGraphIds);
        const independent = bindings.some(other=>!verifiedOwners.has(other)
          && (other.binding?.tableId === binding.tableId || affected.has(other.binding?.graphId)));
        // Verify the domain from the actual physical CSV members, not
        // a graph-local display table or a cached result. Range-changing
        // edits need an automatic-parameter reconciliation transaction.
        const model=Shared.histFrequencyModel;
        const matrix=(rows,excluded=[])=>[binding.sourceHeader,...rows.map(row=>row.cells)
          .filter((_,i)=>!excluded.includes(i))];
        const original=matrix(before,toggle?.originRows);
        const edited=matrix(after,toggle?.targetRows);
        const observationCountDelta=toggle?toggle.originRows.length-toggle.targetRows.length:terminalClear?-1:0;
        const domainStable=model?.preservesFrequencySourceDomain(original,edited,plan,{observationCountDelta});
        if(existing || independent || !domainStable || !equalIds(block.impactedAnalyses,[plan.analysisId])
          || !equalIds(change.changedDatasetIds,plan.sourceDatasetIds)){
          remaining.push(block);
          continue;
        }
        const deferred=changes.filter(item=>item.reason==='analysis-transition'&&item.sourceDataChanged
          &&item.analysisId===plan.analysisId&&item.tabId===block.tabId&&item.graphId===block.graphId);
        const ownerChange=group.frequencyRecipeTransitions.get(entry);
        const verified=ownerChange?.edits.length?ownerChange:null;
        if(verified||deferred.length){
          if(terminalClear||toggle){remaining.push(block);continue;}
          const domain=model.describeAutoFrequencyDomain(original);
          if(!verified||deferred.length!==1||!equalIds(csv.graphIds,[block.graphId])
            ||!sameStyleValue(verified.domain,domain)
            ||!sameStyleValue(verified.target,deferred[0].request.frequencySettings)){
            remaining.push(block);continue;
          }
          try{
            const patches=await analysisTransitionMemberPatches(zip,index,document,entry,{
              ...deferred[0],request:{...deferred[0].request,domain,sourceDataChanged:true},sourceDataCause:{dataMember}
            },bindings);
            analysisPatches.push(...patches);
            qualifiedAnalysisIds.add(plan.analysisId);
            compiledCombinedChanges.add(deferred[0]);
          }catch(error){remaining.push({...block,guidance:error.message});}
          continue;
        }
        const cause={analysisId:plan.analysisId,graphIds:sourcePatch.graphIds.slice(),tableId:sourcePatch.tableId,
          dataMember:sourcePatch.name,...(toggle?{sourceEffect:toggle.kind}:{})};
        const patches = await planOwnedMaterializedCachePatches(zip,cause,plan);
        if(!patches){ remaining.push(block); continue; }
        analysisPatches.push(...patches);
        qualifiedAnalysisIds.add(plan.analysisId);
        continue;
      }
      const summary = await planSummaryFitCacheInvalidations(zip, document, index, bindings, entry,
        group, block, csv, before, after, analysisPatches);
      if (summary) {
        analysisPatches.push(...summary);
        block.impactedAnalyses.forEach(id=>qualifiedAnalysisIds.add(id));
        continue;
      }
      // The physical table encoder already attributed changed source
      // datasets, expanding shared X/row-title edits to every input. Never
      // infer a physical role from a CSV or editor column position here.
      const yOnly=table?.raw?.format==='xy' && !!table.raw.xDataSet
        && Array.isArray(table.raw.dataSets)
        && change.changedDatasetIds.every(id=>table.raw.dataSets.includes(id));
      const materialized=await planMaterializedDependencyInvalidations(zip,document,index,bindings,block,
        entry,group,csv,yOnly,analysisPatches);
      if(materialized){
        analysisPatches.push(...materialized);
        block.impactedAnalyses.forEach(id=>qualifiedAnalysisIds.add(id));
        continue;
      }
      // Identity-bound raw analysis owners share the transition's result
      // ownership and complete two-cache invalidation. The cause is the
      // canonical CSV, not a synthetic parameter edit. Keep separately
      // qualified older source profiles without an imported analysis owner.
      const singleAnalysis=block.impactedAnalyses.length===1
        ? index.analysesByUid.get(block.impactedAnalyses[0]):null;
      const privateOneWayOwner=singleAnalysis?.analysisClass==='ONE_WAY_ANOVA'
        &&entry?.tab?.payload?.config?.prismImportedAnalysisId===singleAnalysis.uid
        &&table?.format==='column'&&table.raw?.dataFormat==='y_single'
        &&table.raw.dataSets?.length===4;
      if(singleAnalysis&&(singleAnalysis.analysisClass==='T_TESTS_AND_NONPARAMETRIC'||privateOneWayOwner)){
        const analysis=singleAnalysis,id=analysis.uid;
        const deferred=changes.filter(item=>item.reason==='analysis-transition'&&item.sourceDataChanged
          &&item.analysisId===id&&item.tabId===block.tabId&&item.graphId===block.graphId);
        const combined=deferred.length===1;
        const c=entry?.tab?.payload?.config,bridge=c?.prismAnalysisBridge;
        const proof=binding?.savebackProof,codec=analysisCodec();
        if(!group?.changed||!group.editableEntries.includes(entry)||binding.component!=='box'
          ||proof?.schemaVersion!==7||!equalIds(csv.graphIds,[block.graphId])
          ||analysisPatches.some(patch=>patch.analysisId===id)
          ||deferred.length>1||(!combined&&c?.prismAnalysisEdit!=null)||c?.prismImportedAnalysisId!==id
          ||!sameStyleValue(bridge?.nativeDescriptor?.sheet,analysis.raw)
          ||!sameStyleValue(bridge?.nativeDescriptor?.parameters,analysis.parameters)
          ||!equalIds(bridge?.datasetIds,analysis.inputDatasetUids)
          ||!equalIds(binding.viewDatasetIds,binding.datasetIds)
          ||!equalIds(analysis.inputSheets,[binding.dataSheetId])
          ||!change.changedDatasetIds.every(uid=>analysis.inputDatasetUids.includes(uid))){
          remaining.push(block);continue;
        }
        const decoded=codec.readAnalysisOwnerTransition(analysis,binding,entry.tab.payload,{table,index});
        if(!decoded.request
          ||(combined&&privateOneWayOwner&&!sameStyleValue(decoded.request.comparison,deferred[0].request.comparison))
          ||(!combined&&privateOneWayOwner&&decoded.unchanged!==true)
          ||(combined? !equalIds(decoded.request.inputDatasetUids,deferred[0].request.inputDatasetUids)
            ||decoded.request.design!==deferred[0].request.design
            ||!change.changedDatasetIds.every(uid=>decoded.request.inputDatasetUids.includes(uid))
            : decoded.request.design!==analysis.parameters.content.experimentalDesign
              ||!equalIds(decoded.request.inputDatasetUids,analysis.inputDatasetUids))){
          remaining.push(block);continue;
        }
        try{
          const patches=await analysisTransitionMemberPatches(zip,index,document,entry,{
            analysisId:id,graphId:block.graphId,expectedGraphBinaryHash:proof.prismGraphBinaryHash,
            request:{...decoded.request,sourceOnly:!combined,sourceDataChanged:combined},sourceDataCause:{dataMember}
          },bindings);
          analysisPatches.push(...patches);
          qualifiedAnalysisIds.add(id);
          if(combined) compiledCombinedChanges.add(deferred[0]);
        }catch(error){
          remaining.push({...block,guidance:error.message});
        }
        continue;
      }
      const planned = [];
      let qualifiedAnalyses=0;
      for (const id of block.impactedAnalyses) {
        const analysis = index.analysesByUid.get(id);
        let graphContext = ['ONE_WAY_ANOVA','COLUMN_STATISTICS','CORRELATION'].includes(analysis?.analysisClass)
          ? {index,graphId:block.graphId,document,binding,payload:entry.tab.payload} : null;
        if ((['NONLINEAR_REGRESSION','SIMPLE_LINEAR_REGRESSION'].includes(analysis?.analysisClass) && yOnly)
          ||analysis?.analysisClass==='SURVIVAL') {
          const binary = await memberBytes(zip, `graphs/${block.graphId}/data.bin`, BINARY_LIMIT);
          const binaryInfo = await Shared.prismBinary.inspect(binary, data => (global.pako || globalThis.pako).inflate(data));
          graphContext = { index, graphId: block.graphId, document, binaryInfo };
          if(analysis.analysisClass==='SIMPLE_LINEAR_REGRESSION') Object.assign(graphContext,{
            parameterCachePresent:!!zip.file('analyses/'+id+'/parameters.dt'),
            beforeRows:before.map(row=>row.cells),afterRows:after.map(row=>row.cells)
          });
        }
        const ols=graphContext&&analysis?.analysisClass==='SIMPLE_LINEAR_REGRESSION'
          ? analysisCodec()?.planNativeOlsSourceCache(analysis,table,graphContext) : null;
        const contract=ols||analysisCodec()?.planSourceDataCache(analysis,table,graphContext);
        const schema=contract?.resultSchema;
        if(contract?.survivalPhysicalIds){
          // A time-X edit conservatively impacts every physical role.
          // Verify actual observations and unchanged group/label identity.
          if(binding.component!=='survival'||!group?.changed||!equalIds(csv.graphIds,[block.graphId])
            ||block.impactedAnalyses.length!==1
            ||!analysisCodec().validatesSurvivalSourceEdit(before.map(r=>r.cells),after.map(r=>r.cells))) break;
        }
        if(contract?.correlationSourceRecipe){
          if(binding.component!=='heatmap'||!group?.changed||!equalIds(csv.graphIds,[block.graphId])
            ||block.impactedAnalyses.length!==1||before.length!==after.length
            ||!before.every(r=>r.cells.length===5)||!after.every(r=>r.cells.length===5)
            ||!verifiedCorrelationSources.has(entry)) break;
        }
        if(contract?.columnStatisticsRecipe){
          const projected=binding.viewDatasetIds || binding.datasetIds;
          const recipe={...contract.columnStatisticsRecipe,
            sourceColumnIndexes:contract.columnStatisticsRecipe.datasetIds.map(uid=>projected.indexOf(uid))};
          if(binding.component!=='box' || recipe.sourceColumnIndexes.some(i=>i<0)
            || !Shared.prismDocument.verifySavedColumnStatisticsViews(entry.tab.payload,
              {uiState:entry.tab.uiState},recipe).length) break;
        }
        const impact = prismSourceModel.dependencyImpact(index,{analysisIds:[id]});
        const prefix = `analyses/${id}/`, resultName = prefix + 'results.json';
        const independent = bindings.some(other => other !== entry && !verifiedOwners.has(other)
          && (other.binding?.tableId === binding?.tableId
            || impact.graphIds.includes(other.binding?.graphId)));
        if (!schema || independent || analysis.uid !== analysis.locator
          || impact.potentiallyStaleAnalysisIds.length !== 1 || impact.potentiallyStaleAnalysisIds[0] !== id
          || !change.changedDatasetIds.every(datasetId => (contract?.survivalPhysicalIds||analysis.inputDatasetUids).includes(datasetId))
          || (!ols && !zip.file(resultName) && contract?.allowAbsentResultCache!==true)) break;
        const existing=analysisPatches.filter(patch=>patch.analysisId===id);
        if(ols){
          if(existing.length||!group?.changed||!equalIds(csv.graphIds,[block.graphId])
            ||block.impactedAnalyses.length!==1) break;
          if(ols.connectedConfidenceLevel){
            const recipe=resolveOlsOwnerRecipe(index,entry,'curve-confidence');
            const payload=entry.tab.payload;
            if(binding.component!=='line'||binding.savebackProof?.schemaVersion!==7
              ||!group.editableEntries.includes(entry)||recipe?.analysis.uid!==id
              ||payload.config.regression?.curveConfidenceLevel!==ols.connectedConfidenceLevel
              ||!analysisCodec().verifyNativeOlsCurveConfidenceReport(recipe.bridge,recipe.options,
                ols.connectedConfidenceLevel,payload)) break;
          }
          const cause={analysisId:id,graphIds:csv.graphIds.slice(),tableId:csv.tableId,dataMember};
          const patches=await planOwnedMaterializedCachePatches(zip,cause,ols);
          if(!patches) break;
          planned.push(...patches);
          qualifiedAnalyses++;
          continue;
        }
        const parameterPatch=existing.find(patch=>patch.kind==='analysis-parameters');
        const removal=existing.find(patch=>patch.kind==='analysis-result-invalidation');
        // A combined recipe/source edit must independently qualify both
        // inverses and target the very same original result cache. Correlation
        // additionally requires the exact binary parameter-cache removal.
        const correlation=contract.correlationSourceRecipe;
        const correlationChanged=!!correlation&&contract.correlationTargetConfidence!==correlation.confidenceLevel;
        const parameterCacheRemoval=existing.find(patch=>patch.kind==='analysis-parameter-cache-invalidation');
        const correlationState=correlation&&classifyParameterCacheMembers(
          parameterResultCacheMembers(id,'remove-owned-binary-parameters'),name=>!!zip.file(name),true);
        if(correlation&&!contract.correlationCacheStates.includes(correlationState)) break;
        const resultPresent=correlationState==='complete';
        const parameterPresent=resultPresent||correlationState==='result-only-absent';
        const correlationCombined=correlationChanged&&existing.length===1+Number(resultPresent)+Number(parameterPresent)
          && parameterPatch?.parameterCachePolicy==='remove-owned-binary-parameters'
          && parameterPatch.expected?.confidenceLevel===contract.correlationTargetConfidence/100
          && parameterPatch.expected?.method===correlation.method
          && parameterPatch.resultCacheState===(resultPresent?'present':correlationState)
          && (parameterPresent?parameterCacheRemoval?.name===prefix+'parameters.dt'
            &&equalIds(parameterCacheRemoval.graphIds,parameterPatch.graphIds):!parameterCacheRemoval)
          && (resultPresent?!!removal:!removal);
        const rocCombined=analysis.analysisClass==='ROC_CURVE'&&existing.length===2;
        if(correlationChanged&&!correlationCombined) break;
        if(existing.length && (!group?.changed || !(rocCombined||correlationCombined)
          || !parameterPatch || (rocCombined&&!removal)
          || (removal&&(removal.dataMember||removal.name!==resultName
            ||!equalIds(parameterPatch.graphIds,removal.graphIds)))
          || parameterPatch.graphIds.length!==1
          || !equalIds(parameterPatch.graphIds,csv.graphIds))) break;
        const sheet = parseJson(await memberBytes(zip,prefix+'sheet.json'),prefix+'sheet.json');
        if(sheet.uid!==id||sheet.analysisClass!==analysis.analysisClass||sheet.isCalculated!==true) break;
        // Modern typed result-only profiles share the owned-cache inspector
        // with materialized transitions. Cache state does not grant permission.
        const typedResult=['NONLINEAR_REGRESSION','COLUMN_STATISTICS','SURVIVAL','CORRELATION']
          .includes(analysis.analysisClass);
        let cacheState,resultBefore;
        if(typedResult&&contract.retainedResultTableIds){
          const cache=await api.inspectOwnedAnalysisCache(zip,{
            analysisId:id,sourceTableId:csv.tableId,resultSchema:schema,
            resultTableIds:contract.retainedResultTableIds,materializedPolicy:'retain',
            retainParameterCache:contract.retainParameterCache===true
          });
          if(cache.state==='incomplete') break;
          cacheState=cache.state;resultBefore=cache.resultBefore;
        }else{
          // Preserve separately qualified older result-envelope profiles.
          if(contract.retainedResultTableIds){
            const retained=await Promise.all(contract.retainedResultTableIds.map(tableId=>validateOwnedMaterializedStorage(zip,tableId)));
            if(retained.some(names=>!names)) break;
          }
          cacheState=zip.file(resultName)?'complete':'absent';
          if(cacheState==='complete'){
            resultBefore=await memberBytes(zip,resultName);
            const result=parseJson(resultBefore,resultName);
            if(result?.$id!==schema || (typedResult
              && (result['@class']!=='AnalysisResults'||result.version!=='0.0.0'
                ||result.content?.status?.error!=='VALID'))) break;
          }
        }
        if(cacheState==='absent'){
          if(contract.allowAbsentResultCache!==true||(existing.length&&!correlationCombined)||!group?.changed
            ||!equalIds(csv.graphIds,[block.graphId])||block.impactedAnalyses.length!==1
            ||!contract.retainedResultTableIds?.length) break;
          qualifiedAnalyses++;
          continue;
        }
        if(removal && !bytesEqual(removal.before,resultBefore)) break;
        planned.push({kind:'analysis-result-invalidation',name:resultName,analysisId:id,
          graphIds:csv.graphIds.slice(),tableId:csv.tableId,dataMember,before:resultBefore,after:null});
        qualifiedAnalyses++;
      }
      if (qualifiedAnalyses !== block.impactedAnalyses.length) remaining.push(block);
      else {
        block.impactedAnalyses.forEach(id=>qualifiedAnalysisIds.add(id));
        for(const patch of planned){
          const index=analysisPatches.findIndex(existing=>existing.name===patch.name);
          if(index<0) analysisPatches.push(patch);
          else analysisPatches[index]=patch;
        }
      }
    }
    // Analysis invalidation is not evidence that a specific recipe edit
    // was compiled. Require completion of the exact deferred owner request,
    // not merely a matching analysis UUID from another dependency path.
    for(const change of changes.filter(item=>item.reason==='analysis-transition'&&item.sourceDataChanged)){
      if(!compiledCombinedChanges.has(change)) remaining.push({tabId:change.tabId,graphId:change.graphId,
        reason:'unsupported-source-state-changed',paths:['/payload/data',...changePaths(change)],
        guidance:'The combined source and analysis edit has no qualified canonical dependency transaction for this owner.'});
    }
    return {failures:remaining,qualifiedAnalysisIds:[...qualifiedAnalysisIds]};
  }

  const LOCAL_ONLY_CHANGE_REASON = 'graphitix-local-differences';
  function savePolicyFor(changes, hasNativeWrite = false) {
    const hasLocal = changes.some(change => change.reason === LOCAL_ONLY_CHANGE_REASON);
    if (!hasLocal) return 'exact-native-save';
    return hasNativeWrite || changes.some(change => !isNonBlockingStateChange(change))
      ? 'native-save-with-local-differences' : 'no-native-change-with-local-differences';
  }

  function isNonBlockingStateChange(change) {
    return change?.reason === LOCAL_ONLY_CHANGE_REASON;
  }

  function changePaths(change) {
    const paths = Array.isArray(change?.paths) ? change.paths.filter(Boolean) : [];
    if (paths.length) return paths;
    return Array.isArray(change?.edits) ? change.edits.map(edit => edit?.path).filter(Boolean) : [];
  }

  async function validateNativeSourceGroups(descriptor,bindings,index=null){
    const groups=await Shared.prismDocument.validateSourceTableOwners(descriptor,bindings,{
      frequencyOriginFor:index?binding=>resolveFrequencyRecipeOrigin(index,binding):null,
      allowGroupedStructural:!!index
    });
    if(bindings.some(entry=>!entry.binding?.graphId&&!entry.binding?.retentionOnly
      &&(!entry.binding?.sourceTableOnly||!groups.get(entry.binding.tableId)?.editableEntries.includes(entry)))){
      throw new Error('A native source-only view has no complete independent table baseline. Reimport the source project.');
    }
    return groups;
  }

  async function buildNativeChangePlan(options = {}, tablePatches = [], analysisPatches = [], validatedSourceGroups = null) {
    const source = bytesOf(options.sourceBytes);
    const sourceHash = String(options.sourceHash || await Shared.prismDocument.sha256(source)).toLowerCase();
    const sourceGroups=validatedSourceGroups||await validateNativeSourceGroups(
      options.descriptor,options.bindings||[],options.sourceIndex);
    // Only the current planning invocation owns this evidence set. Do not
    // retain results across owner snapshots, preflight calls or workspace tabs.
    const verifiedCorrelationSources=new Set();
    if(options.sourceFormat==='prism'&&options.collectOptions?.zip&&options.sourceIndex){
      await qualifyNativeFixedShapeSourceEffects(options.collectOptions.zip,options.collectOptions.document,options.sourceIndex,sourceGroups);
    }
    if([...sourceGroups.values()].some(group=>group.structuralRows&&!group.groupedSourceEffect?.structural)){
      throw new Error('Native grouped condition structure has no verified complete source and graph dependency transaction.');
    }
    let stateChanges = await collectStateChanges(options.bindings || [],
      {...options.collectOptions,descriptor:options.descriptor,sourceGroups,verifiedCorrelationSources});
    stateChanges = groupCanonicalTableChanges(options.bindings || [],stateChanges,sourceGroups);
    if (options.sourceFormat === 'prism' && options.collectOptions?.zip) {
      const planned = await planModernTablePatches(options.collectOptions.zip, options.collectOptions.document,
        options.bindings || [], stateChanges,sourceGroups,options.sourceIndex);
      tablePatches.push(...planned.tablePatches);
      stateChanges.push(...planned.failures);
    }
    let qualifiedSourceCacheAnalyses=[];
    if (options.sourceFormat === 'prism' && options.sourceIndex) {
      const analysisPlan=await planModernAnalysisPatches(options.collectOptions.zip,options.collectOptions.document,
        options.sourceIndex,options.bindings||[],stateChanges);
      analysisPatches.push(...analysisPlan.patches);
      stateChanges.push(...analysisPlan.failures);
      const cachePlan=await planDataCacheInvalidations(options.collectOptions.zip, options.collectOptions.document,
        options.sourceIndex, options.bindings || [], stateChanges, tablePatches, analysisPatches,sourceGroups,verifiedCorrelationSources);
      stateChanges.push(...cachePlan.failures);
      qualifiedSourceCacheAnalyses=cachePlan.qualifiedAnalysisIds;
    }
    const owners = (options.bindings || []).map(entry => ({
      tabId: snapshotTabId(entry.tab),
      tabRevision: Number(entry.tab?.userRevision ?? entry.tab?.revision ?? 0),
      graphId: String(entry.binding?.graphId || ''),
      datasetIds: [...new Set([...(entry.binding?.datasetIds || []), entry.binding?.xDatasetId,
        entry.binding?.rowTitlesDatasetId].filter(Boolean).map(String))],
      baselineProof: entry.binding?.savebackProof || entry.binding?.retentionProof?.state || null,
      sourceTableOnly: entry.binding?.sourceTableOnly === true,
      cacheIdentity: {
        sourceHash,
        parserSchemaVersion: SOURCE_INDEX_PARSER_SCHEMA_VERSION,
        serializerProfile: String(options.serializerProfile || prismWriteContract.profile?.id || 'prism-writer-v1'),
        ownerTabId: snapshotTabId(entry.tab) || null,
        tabRevision: Number(entry.tab?.userRevision ?? entry.tab?.revision ?? 0)
      }
    }));
    const graphOwners = new Map();
    for (const owner of owners) {
      if (!owner.graphId) continue;
      const list = graphOwners.get(owner.graphId) || [];
      list.push(owner.tabId);
      graphOwners.set(owner.graphId, list);
    }
    const conflicts = [...graphOwners.entries()]
      .filter(([, tabIds]) => tabIds.length > 1)
      .map(([graphId, tabIds]) => ({ type: 'duplicate-graph-owner', graphId, tabIds }));
    // Schema 7 is the first proof with independent native/local authorities.
    // Old .graph archives can still save native-only edits, but any combined
    // transaction must fail closed until reimport establishes the new proof.
    const localChanges = stateChanges.filter(change => isNonBlockingStateChange(change));
    const writesNative = stateChanges.some(change => !isNonBlockingStateChange(change))
      || Shared.projectNotes?.changed(options.descriptor?.projectNotes,
        options.descriptor?.baselineProjectNotes) === true;
    const legacyMixedOwners = localChanges.filter(change => {
      const owner = owners.find(item => item.tabId === change.tabId && item.graphId === String(change.graphId || ''));
      return !owner?.sourceTableOnly && owner?.baselineProof?.schemaVersion !== 7;
    });
    if (writesNative && legacyMixedOwners.length) {
      conflicts.push({ type: 'native-and-local-differences',
        paths: legacyMixedOwners.flatMap(change => change.localPaths || []),
        guidance: 'Reimport this Prism project to establish independent native and Graphitix-local baselines.' });
    }
    const invalidatedAnalyses = stateChanges.filter(change => change.reason === 'native-analysis-dependency-stale')
      .flatMap(change => change.impactedAnalyses);
    invalidatedAnalyses.push(...qualifiedSourceCacheAnalyses);
    invalidatedAnalyses.push(...analysisPatches.filter(patch=>patch.kind==='analysis-transition'||patch.kind==='analysis-result-invalidation'
      || (patch.kind==='analysis-parameters'&&['absent','result-only-absent'].includes(patch.resultCacheState))).map(patch=>patch.analysisId));
    const plannedChanges = stateChanges.map(change => {
      const paths = changePaths(change);
      const component = (options.bindings || []).find(entry => snapshotTabId(entry.tab)===change.tabId
        && entry.binding?.graphId===change.graphId)?.binding?.component;
      const dispositions = paths.map(path => ({ path,
        ...Shared.prismDocument.classifyPrismSavePath(path,component) }));
      return {
        tabId: String(change.tabId || ''), graphId: String(change.graphId || ''),
        ...(change.tableId ? {tableId:change.tableId,ownerTabIds:change.ownerTabIds,graphIds:change.graphIds} : {}),
        reason: String(change.reason || ''), paths,
        ...(change.analysisId?{analysisId:change.analysisId}:{}),
        disposition: dispositions,
        dependencyIds: change.changedDatasetIds ?? owners.find(owner => owner.tabId === String(change.tabId || '')
          && owner.graphId === String(change.graphId || ''))?.datasetIds ?? [],
        expectedGraphBinaryHash: change.expectedGraphBinaryHash || null,
        ...(change.sourceLegendRenames?.length ? {sourceLegendRenames:change.sourceLegendRenames} : {}),
        requested: (change.edits || []).map(edit => ({ path: edit.path, value: edit.value })),
        baseline: (change.edits || []).map(edit => ({ path: edit.path, value: edit.baseline }))
      };
    });
    const expectedReadback = plannedChanges.flatMap(change => change.requested.map(edit => ({
      tabId: change.tabId, graphId: change.graphId, path: edit.path, value: edit.value
    })));
    return {
      schemaVersion: 1,
      sourceHash,
      sourceFormat: String(options.sourceFormat || ''),
      sourceGeneration: Number(options.descriptor?.sourceGeneration || 0),
      parserSchemaVersion: SOURCE_INDEX_PARSER_SCHEMA_VERSION,
      serializerProfile: String(options.serializerProfile || prismWriteContract.profile?.id || 'prism-writer-v1'),
      cacheKey: {
        sourceHash,
        parserSchemaVersion: SOURCE_INDEX_PARSER_SCHEMA_VERSION,
        serializerProfile: String(options.serializerProfile || prismWriteContract.profile?.id || 'prism-writer-v1')
      },
      owners,
      verifiedDerivedViews: [...sourceGroups.values()].filter(group => group.changed)
        .flatMap(group => group.verifiedDerivedEntries.map(entry => ({
          tableId:group.proof.tableId,tabId:snapshotTabId(entry.tab),graphId:entry.binding.graphId
        }))),
      changes: plannedChanges,
      conflicts,
      invalidatedAnalyses: [...new Set(invalidatedAnalyses.map(String))],
      patchOperations: [...plannedChanges.filter(change => !isNonBlockingStateChange(change)).map(change => ({
        kind: change.reason === 'table-data' ? 'table' : prismWriteContract.stateChangeReasons.analysis.includes(change.reason)?'analysis':'graph',
        tabId: change.tabId, graphId: change.graphId, paths: change.paths,
        ...(change.tableId ? {tableId:change.tableId,ownerTabIds:change.ownerTabIds,graphIds:change.graphIds} : {}),
        ...(change.analysisId?{analysisId:change.analysisId}:{})
      })), ...analysisPatches.filter(patch => patch.kind === 'analysis-result-invalidation' && patch.dataMember)
        .map(patch => ({kind:'analysis-cache', analysisId:patch.analysisId, graphId:patch.graphIds[0], tableId:patch.tableId}))],
      untouchedMemberHashes: [],
      expectedReadback,
      stateChanges
    };
  }

  api.inspectSource = async function inspectPrismSource(sourceBytes) {
    const result = await inspectSource(sourceBytes);
    return {
      formatVersion: result.formatVersion,
      prismVersion: result.prismVersion,
      prismPlatform: result.prismPlatform,
      profileId: result.profileId,
      profileSupported: result.profileSupported,
      graphCount: result.graphIds.length,
      entryCount: result.inventory.entries.length
    };
  };

  api.inspectNativeContextSignatures = async function inspectPrismNativeContexts(sourceBytes) {
    return inspectNativeContextSignatures(sourceBytes);
  };
  api.getSourceIndexCacheStats = function getSourceIndexCacheStats() {
    return Object.freeze({
      sourceIndexBuilds: sourceIndexBuildCount,
      fingerprintEntries: sourceIndexFingerprintCache.size
    });
  };
  api.buildNativeChangePlan = (options,tablePatches,analysisPatches) => buildNativeChangePlan(options,tablePatches,analysisPatches);

  async function preflightPzfx(source, descriptor, bindings, sourceGroups) {
    const sourceHash = await Shared.prismDocument.sha256(source);
    if (sourceHash !== String(descriptor.baselineHash || '').toLowerCase()) {
      return { available: false, reason: 'The selected PZFX file differs from the retained source.' };
    }
    const transport = Shared.pzfxTransport.open(source);
    const notesChanged = Shared.projectNotes?.changed(descriptor.projectNotes, descriptor.baselineProjectNotes);
    if (notesChanged && !Shared.projectNotes.sameNativeContent(Shared.projectNotes.readXml(transport.doc), descriptor.baselineProjectNotes)) {
      throw new Error('Prism information no longer matches its imported baseline.');
    }
    const plan = await buildNativeChangePlan({ sourceBytes: source, sourceHash,
      sourceFormat: 'pzfx', serializerProfile: 'pzfx-transport-v1', descriptor, bindings,
      collectOptions: { transport } }, [], [], sourceGroups);
    const changes = plan.stateChanges;
    if (plan.conflicts.length) {
      return { available: false, savePolicy: 'blocked-unsupported',
        reason: 'PZFX save cannot apply this owner change plan safely.', changes, plan };
    }
    const blocked = changes.filter(change => !isNonBlockingStateChange(change)
      && !prismWriteContract.stateChangeReasons.writable.includes(change.reason));
    if (blocked.length) return { available: false, savePolicy: 'blocked-unsupported',
      reason: 'PZFX save contains unsupported changes.', changes, plan };
    const patches = [];
    const graphGroups = groupNativeGraphChanges(changes);
    if (Shared.projectNotes?.changed(descriptor.projectNotes, descriptor.baselineProjectNotes)) {
      Shared.projectNotes.writeXml(transport, descriptor.projectNotes, descriptor.baselineProjectNotes);
      patches.push({ kind: 'project-notes', graphIds: bindings.map(entry => entry.binding.graphId) });
    }
    for (const change of graphGroups.values()) {
      const entry = bindings.find(item => snapshotTabId(item.tab) === change.tabId && item.binding.graphId === change.graphId);
      if (!entry) throw new Error('PZFX graph owner is missing.');
      const before = transport.readGraph(change.graphId);
      if (await Shared.prismDocument.sha256(before) !== String(change.expectedGraphBinaryHash || '').toLowerCase()) {
        throw new Error('PZFX graph no longer matches its imported baseline.');
      }
      const editGroups=groupGraphEditsByWriter(change.edits);
      const styleOptions = needsSeriesStyleOptions(editGroups,entry.binding.component)
        ? await pzfxGraphStyleOptions(transport, entry)
        : graphOwnedStyleOptions(entry, 'pzfx', entry.binding.tableType, entry.binding.dataFormat);
      const fontTable = styleOptions.fontTable || { fonts: Shared.prismBinary.templateFontDirectory(Shared.prismBinary.parseOuter(before)) };
      const patched = patchGraphFields(before, change.edits, { component: entry.binding.component,
        styleOptions, fontTable });
      if (bytesEqual(before, patched.after)) throw new Error('The requested change is not representable by the Prism numeric records.');
      transport.writeGraph(change.graphId, patched.after);
      patches.push({ kind: 'graph', graphId: change.graphId, graphIds: [change.graphId], before,
        after: patched.after, ranges: patched.ranges, points: patched.points, edits: change.edits,
        component: entry.binding.component, styleOptions });
    }
    const tableGroups = new Map();
    for (const change of changes.filter(item => item.reason === 'table-data')) {
      const entry = bindings.find(item => snapshotTabId(item.tab) === change.tabId && item.binding.graphId === change.graphId);
      if (!entry) throw new Error('PZFX table owner is missing.');
      const trial = Shared.pzfxTransport.open(source);
      trial.writeTable(entry.binding, entry.tab);
      const bytes = trial.render();
      const previous = tableGroups.get(entry.binding.tableId);
      if (previous && !bytesEqual(previous.bytes, bytes)) throw new Error('PZFX linked graph tables contain conflicting edits.');
      const graphIds = change.graphIds || [change.graphId];
      if (previous) previous.graphIds.push(...graphIds);
      else tableGroups.set(entry.binding.tableId, { entry, bytes, graphIds });
    }
    for (const group of tableGroups.values()) {
      if (!bytesEqual(group.bytes, source)) {
        transport.writeTable(group.entry.binding, group.entry.tab);
        patches.push({ kind: 'table-data', tableId:group.entry.binding.tableId,
          graphId: group.graphIds[0] || '', graphIds: group.graphIds });
      }
    }
    if (!patches.length) return { available: true, status: 'no-change',
      savePolicy: savePolicyFor(changes), candidateBytes: source, sourceHash, patches, stateChanges: changes, plan };
    const candidateBytes = transport.render();
    const reopened = Shared.pzfxTransport.open(candidateBytes);
    if (notesChanged && !Shared.projectNotes.sameNativeContent(Shared.projectNotes.readXml(reopened.doc), descriptor.projectNotes)) {
      throw new Error('PZFX information failed candidate verification.');
    }
    for (const patch of patches.filter(item => item.kind === 'graph')) {
      const actual = reopened.readGraph(patch.graphId);
      if (!bytesEqual(actual, patch.after)) throw new Error('PZFX graph failed candidate verification.');
      const fontTable = { fonts: Shared.prismBinary.templateFontDirectory(Shared.prismBinary.parseOuter(actual)) };
      verifyGraphCandidate(actual, patch, fontTable);
    }
    for (const [tableId, group] of tableGroups) {
      const expected = Shared.pzfxTransport.open(group.bytes).table(tableId);
      if (!reopened.table(tableId).isEqualNode(expected)) throw new Error('PZFX table failed candidate verification.');
    }
    return { available: true, status: 'ready', savePolicy: savePolicyFor(changes, true), candidateBytes, sourceHash,
      candidateHash: await Shared.prismDocument.sha256(candidateBytes), patches,
      graphIds: [...new Set(patches.flatMap(patch => patch.graphIds))], stateChanges: changes, plan };
  }

  api.preflight = async function preflight(options = {}) {
    if (Shared.projectNotes && options.bindings?.some(entry => entry.binding?.infoNoteId)) {
      try { options = { ...options, ...Shared.projectNotes.prepareSave(options.descriptor, options.bindings) }; }
      catch (error) { return { available: false, reason: error.message }; }
    }
    const source = bytesOf(options.sourceBytes);
    const bindings = Array.isArray(options.bindings) ? options.bindings : [];
    if (!bindings.length) return { available: false, reason: 'No linked Prism graph is included.' };
    const tabIds = bindings.map(entry => snapshotTabId(entry?.tab));
    if (tabIds.some(id => !id) || new Set(tabIds).size !== tabIds.length) {
      return { available: false, reason: 'Prism save requires unique workspace tab owners.' };
    }
    // Several Graphitix tabs may independently import the same Prism graph.
    // The source archive still contains just one graph binary. Writing each
    // separately would overwrite one tab's edits with another's, or fail only
    // after constructing a candidate. An explicit per-graph ownership decision
    // is required before writeback can support this case.
    const graphIds = bindings.map(entry => String(entry?.binding?.graphId || '')).filter(Boolean);
    if (new Set(graphIds).size !== graphIds.length) {
      return { available: false, reason: 'Multiple Graphitix tabs refer to the same Prism graph. Prism save cannot reconcile independent graph edits into one original graph; save as .graph or unlink duplicate owners.' };
    }
    // Import and export may run in different browser sessions. Ensure the
    // shared compression dependency before decoding any retained graph.
    try {
      if (!Shared.lazyPako && typeof require === 'function') require('./loaders.js');
      await Shared.lazyPako();
    } catch (error) {
      return { available: false, reason: `Prism compression support could not be loaded: ${error.message}` };
    }
    if (options.descriptor?.sourceFormat === 'pzfx') {
      try {
        const sourceGroups=await validateNativeSourceGroups(options.descriptor,bindings);
        return {...await preflightPzfx(source,options.descriptor,bindings,sourceGroups),projectNotes:options.descriptor.projectNotes};
      }
      catch (error) { return { available: false, reason: `PZFX save could not be verified: ${error.message}` }; }
    }
    const profile = await inspectSource(source);
    if (!profile.profileSupported) {
      return { available: false, reason: profile.identityError || `Prism writer does not recognize the project structure (${profile.formatVersion}).` };
    }
    if (bindings.some(entry => entry.binding?.retentionOnly
      ? !(entry.binding.graphId
        ? prismSourceModel.resolveUniqueSheet(profile.document.sheets?.graphs,id=>String(id)===String(entry.binding.graphId))
        : prismSourceModel.resolveUniqueSheet(profile.document.sheets?.data,id=>String(id)===String(entry.binding.dataSheetId)))
      : entry.binding?.sourceTableOnly
      ? !prismSourceModel.resolveUniqueSheet(profile.document.sheets?.data,id=>String(id)===String(entry.binding.dataSheetId))
      : !hasDeclaredGraphSource(profile.document, entry.binding))) {
      return { available: false, reason: 'Prism save requires uniquely declared graph and data-sheet identities.' };
    }
    const descriptor = options.descriptor || {};
    const sourceHash = await Shared.prismDocument.sha256(source);
    if (sourceHash !== String(descriptor.baselineHash || '').toLowerCase()) {
      return { available: false, reason: 'The selected Prism file differs from the retained source. Reload or relink the exact baseline before saving.' };
    }
    // inspectSource already performed full inventory and CRC verification.
    // Use that exact parsed archive for the entire owner transaction.
    const { zip } = profile;
    const fontTableBefore = zip.file(FONT_TABLE_MEMBER) ? await memberBytes(zip, FONT_TABLE_MEMBER, BINARY_LIMIT) : null;
    const originalFontTable = fontTableBefore && Shared.prismBinary.parseFontTable(fontTableBefore);
    const serializerProfile = profile.profileId || prismWriteContract.profile?.id || 'prism-source-index-v1';
    const sourceIndex = await archiveSourceIndex(zip, profile.document, sourceHash, serializerProfile);
    let sourceGroups;
    try{sourceGroups=await validateNativeSourceGroups(descriptor,bindings,sourceIndex);}
    catch(error){return {available:false,reason:error.message};}
    const tablePatches = [],analysisPatches=[];
    let plan;
    try {
      plan = await buildNativeChangePlan({ sourceBytes: source, sourceHash,
        sourceFormat: 'prism', serializerProfile, descriptor, bindings,
        collectOptions: { zip, document: profile.document, fontTable: originalFontTable }, sourceIndex }, tablePatches,analysisPatches,sourceGroups);
    } catch (error) {
      return {available:false,reason:`Prism native change plan could not be verified: ${error.message}`};
    }
    const stateChanges = plan.stateChanges;
    if (plan.conflicts.length) {
      return { available: false, savePolicy: 'blocked-unsupported',
        reason: 'Prism save cannot apply this owner change plan safely.', changes: stateChanges, plan };
    }
    const writableReasons = new Set(prismWriteContract.stateChangeReasons.writable);
    const blocked = stateChanges.filter(change => !isNonBlockingStateChange(change)
      && !writableReasons.has(change.reason));
    if (blocked.length) {
      const tableFailure = blocked.find(change => change.reason === 'table-data-unrepresentable');
      return {
        available: false,
        savePolicy: 'blocked-unsupported',
        reason: tableFailure ? `Prism table data could not be saved safely: ${tableFailure.guidance}`
          : 'Prism save is blocked because this import includes unsupported or nonrepresentable changes.',
        changes: stateChanges, plan
      };
    }
    const patches = [];
    
    let grouped;
    try { grouped = groupNativeGraphChanges(stateChanges); }
    catch (error) { return { available: false, reason: error.message, changes: stateChanges, plan }; }
    const fontChanges = [...grouped.values()].flatMap(change => change.edits
      .filter(edit => edit.path.endsWith('/fontFamily')).map(edit => ({ ...edit, graphId: change.graphId })));
    let fontTable;
    try {
      fontTable = Shared.prismBinary.appendFontFamilies(originalFontTable, fontChanges.map(edit => edit.value));
      if (fontTable !== originalFontTable) {
        if (profile.prismPlatform !== 'Win') throw new Error('This Prism platform has no verified font directory writer.');
        const after = Shared.prismBinary.serializeFontTable(fontTable);
        if (after.length > BINARY_LIMIT) throw new Error('Prism font directory exceeds the supported size.');
        patches.push({ kind: 'font-table', name: FONT_TABLE_MEMBER, before: fontTableBefore, after,
          graphIds: [...new Set(fontChanges.map(edit => edit.graphId))] });
      }
    } catch (error) {
      return { available: false, savePolicy: 'blocked-unsupported',
        reason: `Prism cannot update this document font directory: ${error.message}`,
        changes: [{ reason: 'unsupported-font-directory', paths: fontChanges.map(edit => edit.path) }], plan };
    }
    for (const change of grouped.values()) {
      const entry = bindings.find(item => snapshotTabId(item.tab) === change.tabId
        && item.binding?.graphId === change.graphId);
      if (!entry) return { available: false, reason: 'Prism save could not identify the changed graph owner.', changes: [change] };
      const binding = entry.binding;
      const identity = await graphIdentity(zip, profile.document, binding, change.graphId);
      const before = await memberBytes(zip, identity.binaryName, BINARY_LIMIT);
      const binaryHash = await Shared.prismDocument.sha256(before);
      if (!change.expectedGraphBinaryHash || binaryHash !== String(change.expectedGraphBinaryHash).toLowerCase()) {
        return { available: false, reason: `Prism graph binary no longer matches its imported baseline (${change.graphId}).`, changes: [change] };
      }
      let patched;
      let styleOptions;
      try {
        const editGroups = groupGraphEditsByWriter(change.edits);
        styleOptions = needsSeriesStyleOptions(editGroups,binding.component) || hasPhysicalMarkerProof(entry)
          ? await graphStyleOptions(zip, identity, entry)
          : graphOwnedStyleOptions(entry, 'prism', identity.tableSheet.table.format, identity.tableSheet.table.dataFormat);
        patched = patchGraphFields(before, change.edits, { component: binding.component, styleOptions, fontTable,
          physicalTickPaint: change.physicalTickPaint, formatVersion: profile.document.formatVersion,
          legendEdits:change.legendEdits });
        if (bytesEqual(before, patched.after)) {
          throw new Error('The requested change is not representable by the Prism numeric records.');
        }
      } catch (error) {
        return {
          available: false,
          reason: `Prism cannot write this graph setting without losing information: ${error.message}`,
          changes: [{ ...change, paths: error.nativePaths ?? change.edits.map(edit => edit.path), guidance: error.message }]
        };
      }
      patches.push({ kind: 'graph', graphId: change.graphId, graphIds: [change.graphId], name: identity.binaryName, before,
        after: patched.after, ranges: patched.ranges, points: patched.points,
        lengthChanged: patched.after.length !== before.length,
        edits: change.edits, legendEdits:change.legendEdits, component: binding.component,
        graphType: entry.tab.payload?.config?.graphType, styleOptions,
        physicalTickPaint: change.physicalTickPaint, formatVersion: profile.document.formatVersion });
    }
    patches.push(...tablePatches,...analysisPatches);
    // Prism materializes categorical positions with the frequency result.
    // Rebuild its entire owned cache when the X pitch changes, even when
    // the observations and recipe have not changed.
    for(const graph of patches.filter(p=>p.kind==='graph' && p.component==='hist')){
      const binding=bindings.find(entry=>entry.binding.graphId===graph.graphId)?.binding;
      const analysisId=binding?.derivedFrequency?.analysisId;
      if(!analysisId || !graph.edits.some(edit=>Shared.prismDocument.isAxisLengthPath(edit.path) && /x$/i.test(edit.path))
        || patches.some(p=>p.kind==='analysis-result-invalidation' && p.analysisId===analysisId)) continue;
      const origin=resolveFrequencyRecipeOrigin(await archiveSourceIndex(zip,profile.document),binding);
      const invalidations=origin && await planOwnedMaterializedCachePatches(zip,{
        analysisId,graphIds:[graph.graphId],tableId:binding.tableId,resizeMember:graph.name
      },origin);
      if(!invalidations) return {available:false,reason:'Cannot verify native frequency result ownership for resizing.'};
      patches.push(...invalidations);
    }
    if (Shared.projectNotes?.changed(descriptor.projectNotes, descriptor.baselineProjectNotes)) {
      if (!Shared.projectNotes.sameNativeContent(await Shared.projectNotes.readArchive(zip), descriptor.baselineProjectNotes)) {
        return { available: false, reason: 'Prism information no longer matches its imported baseline.' };
      }
      try {
        patches.push(...(await Shared.projectNotes.archivePatches(zip, descriptor.projectNotes, descriptor.baselineProjectNotes))
          .map(patch => ({ ...patch, graphIds: bindings.map(entry => entry.binding.graphId) })));
      } catch (error) {
        return { available: false, reason: `Prism information could not be preserved: ${error.message}` };
      }
    }
    const unsupportedPaths = stateChanges.flatMap(change => change.paths || []);
    if (unsupportedPaths.length) {
      return { available: false, savePolicy: 'blocked-unsupported',
        reason: 'Prism save is blocked because this import includes unsupported or nonrepresentable changes.', changes: stateChanges, plan };
    }
    if (!patches.length) {
      return { available: true, status: 'no-change', savePolicy: savePolicyFor(stateChanges),
        candidateBytes: source, sourceHash, patches: [], stateChanges, plan };
    }
    // Rewrite only the targeted member's compressed payload and the ZIP
    // checksums/offsets that necessarily follow it. All other local and central
    // records, extras, comments, timestamps, permissions and compressed member
    // bytes stay exactly as they were in the source project.
    const sourceFiles = Object.keys(zip.files).filter(name => !zip.files[name].dir);
    const {byName:patchByName,removed}=archivePatchOperations(profile.inventory,patches);
    const retainedNames=sourceFiles.filter(name=>!removed.has(name));
    const candidate = await buildRawCandidate(profile.inventory, patches, profile.Zip);
    const output = await loadArchive(candidate);
    if (Shared.projectNotes?.changed(descriptor.projectNotes, descriptor.baselineProjectNotes)
      && !Shared.projectNotes.sameNativeContent(await Shared.projectNotes.readArchive(output.zip), descriptor.projectNotes)) {
      throw new Error('Prism information failed candidate verification.');
    }
    const outputNames = Object.keys(output.zip.files).filter(name => !output.zip.files[name].dir);
    if (outputNames.length !== retainedNames.length || retainedNames.some(name => !output.zip.file(name))
      || [...removed].some(name=>output.zip.file(name))) {
      throw new Error('Prism candidate changed the source project member set.');
    }
    assertPreservedZipMetadata(profile.inventory, output.inventory, patches);
    for (const name of retainedNames) {
      // The exact unchanged compressed record was already verified above.
      // Independently compare every decompressed member as before, but
      // retain only one pair at a time; reuse already parsed source members.
      const expected=patchByName.get(name)?.after
        || await (zipMemberCache.get(zip)?.get(name) || zip.file(name).async('uint8array'));
      const actual = await output.zip.file(name).async('uint8array');
      if (!bytesEqual(actual, expected)) {
        throw new Error(`Prism candidate did not preserve member contents: ${name}.`);
      }
    }
    const transitions=[...new Set(analysisPatches.filter(p=>p.kind==='analysis-transition').map(p=>p.transition))];
    if(transitions.length){
      const candidateDocument=parseJson(await memberBytes(output.zip,'document.json'),'document.json');
      const candidateIndex=await archiveSourceIndex(output.zip,candidateDocument);
      for(const t of transitions){
        const a=candidateIndex.analysesByUid.get(t.analysisId);
        if(!a||!equalIds(a.inputDatasetUids,t.inputDatasetUids)
          ||(t.olsGraphId
            ? a.analysisClass!=='SIMPLE_LINEAR_REGRESSION'||!sameStyleValue(a.parameters,t.olsParameters)
              ||!candidateIndex.graphsByUidOrLocator.has(t.olsGraphId)
            : t.frequencyGraphId
              ? !sameStyleValue(analysisCodec().planNativeFrequencyGraph(candidateIndex,t.frequencyGraphId)?.frequencySettings,t.frequencySettings)
              : a.parameters?.content?.experimentalDesign!==t.design)
          ||!equalIds(a.resultViewUids,t.resultViewUids)
          ||t.cacheMembers.some(name=>output.zip.file(name))
          ||t.graphId&&candidateIndex.graphsByUidOrLocator.has(t.graphId)===t.removesEstimation
          ||candidateIndex.errors.length||candidateIndex.unresolvedReferences.length){
          throw new Error('Native analysis transition failed source/recipe/output readback.');
        }
      }
    }
    const candidateFontTable = fontTable !== originalFontTable
      ? Shared.prismBinary.parseFontTable(await memberBytes(output.zip, FONT_TABLE_MEMBER, BINARY_LIMIT)) : originalFontTable;
    for (const patch of patches) {
      if(removed.has(patch.name)) continue;
      const actual = await output.zip.file(patch.name).async('uint8array');
      if (!bytesEqual(patch.after, actual)) throw new Error(`Prism candidate did not retain edited member contents: ${patch.name}.`);
      if(patch.kind==='analysis-parameters'){
        const sourceAnalysis=sourceIndex.analysesByUid.get(patch.analysisId);
        const decoded=analysisCodec().readAnalysisParameterFields({
          ...sourceAnalysis,parameters:parseJson(actual,patch.name)
        });
        if(!decoded||!sameStyleValue(decoded.values,patch.expected)
          ||output.zip.file(`analyses/${patch.analysisId}/results.json`)
           ||(patch.parameterCachePolicy==='remove-owned-binary-parameters'
             &&output.zip.file(`analyses/${patch.analysisId}/parameters.dt`))){
          throw new Error('Prism candidate analysis parameters or cache invalidation failed readback.');
        }
      }
      if (patch.kind !== 'graph') continue;
      verifyGraphCandidate(actual, patch, candidateFontTable);
    }
    return {
      available: true,
      status: 'candidate',
      savePolicy: savePolicyFor(stateChanges, true),
      candidateBytes: candidate,
      sourceHash,
      candidateHash: await Shared.prismDocument.sha256(candidate),
      projectNotes: descriptor.projectNotes,
      patches,
      graphIds: [...new Set(patches.flatMap(patch => patch.graphIds || [patch.graphId]).filter(Boolean).map(String))],
      stateChanges, plan
    };
  };

  // B2: an intentionally offline, source-bound semantic edit compiler. This
  // reuses the existing PCFF codecs and source-preserving ZIP writer; it does
  // NOT grant new production write permissions or constitute Prism E5 proof.
  // Only graph-owned fields with exact native readback are eligible. Dataset,
  // analysis and per-plot edits require a different validated owner contract.
  api.compileSemanticEditCandidate = async function compileSemanticEditCandidate({
    sourceBytes, sourceFingerprint, graphUid, expectedGraphBinaryHash,
    expectedNativeProfile, component, ownerTabId, ownerRevision, edits
  } = {}) {
    const source = bytesOf(sourceBytes || []);
    const sourceHash = await Shared.prismDocument.sha256(source);
    if (!/^[0-9a-f]{64}$/i.test(String(sourceFingerprint || ''))
      || sourceHash !== String(sourceFingerprint).toLowerCase()) {
      throw new Error('Semantic edit source fingerprint is missing or stale.');
    }
    if (!/^[0-9a-f]{64}$/i.test(String(expectedGraphBinaryHash || ''))
      || typeof ownerTabId !== 'string' || !ownerTabId.trim()
      || !Number.isSafeInteger(ownerRevision) || ownerRevision < 0) {
      throw new Error('Semantic edit requires a graph hash and explicit owning-tab revision.');
    }
    const profile = await inspectSource(source);
    // Limited to the validated Windows container and graph records.
    // Broader existing writer profiles are NOT automatically authorized here.
    if (!profile.profileSupported || profile.formatVersion !== '1-2-0'
      || profile.prismPlatform !== 'Win'
      || expectedNativeProfile !== profile.profileId) {
      throw new Error('Semantic edit native profile is unsupported or stale.');
    }
    const { zip } = profile;
    const uid = String(graphUid || '');
    if (!uid || !prismSourceModel.resolveUniqueSheet(profile.graphIds, id => id === uid)) {
      throw new Error('Semantic edit graph UID is missing or ambiguous.');
    }
    const graphSheetName = `graphs/${uid}/sheet.json`;
    const binaryName = `graphs/${uid}/data.bin`;
    const sheet = parseJson(await memberBytes(zip, graphSheetName), graphSheetName);
    if (String(sheet.uid || '') !== uid || !Array.isArray(sheet.inputDataSets)
      || !sheet.inputDataSets.length || new Set(sheet.inputDataSets.map(String)).size !== sheet.inputDataSets.length) {
      throw new Error('Semantic edit native graph identity or input references are unresolved.');
    }
    const sourceIndex = await archiveSourceIndex(zip, profile.document, sourceHash, profile.profileId);
    const nativeGraph = sourceIndex?.graphsByUidOrLocator?.get(uid);
    const resolution = prismSourceModel?.resolveGraphInputs?.(sourceIndex, uid);
    const lineage = prismSourceModel?.resolveGraphLineage?.(sourceIndex, uid);
    // Enforce the same native result-sheet provenance as the read importer.
    // Merely locating a dataset UUID is insufficient for a write candidate:
    // transformed/result datasets and unresolved multi-source graphs must
    // never be mistaken for directly owned source observations.
    if (!nativeGraph || nativeGraph.locator !== uid || !resolution || !lineage
      || resolution.status !== 'resolved' || lineage.status !== 'source'
      || lineage.sourceTableOwners.length !== 1 || lineage.analysisUids.length !== 0
      || lineage.inputs.length !== sheet.inputDataSets.length
      || !lineage.inputs.every(input => input.kind === 'source'
        && input.provenance === 'native-source-dataset-uuid')
      || !resolution.orderedDatasetUids.length
      || !resolution.inputs.every(input => input.role === 'source'
        && input.sourceEvidence === 'native-id')
      || resolution.orderedDatasetUids.length !== sheet.inputDataSets.length
      || resolution.orderedDatasetUids.some((id, index) => String(id) !== String(sheet.inputDataSets[index]))) {
      throw new Error('Semantic edit graph/table ownership is not uniquely resolved.');
    }
    const before = await memberBytes(zip, binaryName, BINARY_LIMIT);
    const binaryHash = await Shared.prismDocument.sha256(before);
    if (binaryHash !== String(expectedGraphBinaryHash).toLowerCase()) {
      throw new Error('Semantic edit graph bytes differ from the expected owner baseline.');
    }
    if (!['box', 'line', 'scatter'].includes(component)) {
      throw new Error('Semantic edit target component is unsupported.');
    }
    const graphOuter = Shared.prismBinary?.parseOuter?.(before);
    const nativeFamily = graphOuter && Shared.prismBinary?.extractGraphFamilyEvidence?.(graphOuter)?.family;
    if (!nativeFamily || nativeFamily === 'unknown'
      || (['box','bar','strip','violin'].includes(nativeFamily) && component !== 'box')
      || (nativeFamily === 'series' && component === 'box')) {
      throw new Error('Semantic edit native graph family and owner component conflict.');
    }
    if (!Array.isArray(edits) || edits.length < 2 || edits.length > 24) {
      throw new Error('Semantic edit batch requires 2–24 individually owned changes.');
    }
    const seen = new Set();
    const checked = edits.map(edit => {
      if (!edit || typeof edit.path !== 'string' || seen.has(edit.path)) {
        throw new Error('Semantic edit paths must be unique and explicit.');
      }
      seen.add(edit.path);
      const field = Shared.prismDocument.classifyPrismWritePath(edit.path);
      // Strongly bounded: no style paths through an index or display label,
      // no unknown modes, no table writes, no cached result edits.
      if (!field || !['axis-numeric', 'graph-text'].includes(field.id)
        || edit.fieldId !== field.id || edit.sourceMode !== 'explicit'
        || edit.nativeObjectOccurrenceId !== `graph:${uid}`
        || edit.expectedOwnerRevision !== ownerRevision
        || edit.expectedNativeProfile !== expectedNativeProfile
        || edit.sourceFingerprint !== sourceHash || edit.graphUid !== uid) {
        throw new Error(`Semantic edit has ambiguous owner, mode or native capability: ${edit.path}.`);
      }
      const baseline = field.id === 'graph-text'
        ? Shared.prismCodec.readTextBaseline(before, edit.path)
        : Shared.prismCodec.readAxisNumericBaseline(before, edit.path, { component });
      if (!baseline?.found || !Object.hasOwn(edit, 'oldValue')
        || !Object.hasOwn(edit, 'newValue')
        || !sameStyleValue(baseline.value, edit.oldValue)
        || sameStyleValue(baseline.value, edit.newValue)) {
        throw new Error(`Semantic edit baseline is stale or change is not representable: ${edit.path}.`);
      }
      // Existing codecs remain the only representability authority; their
      // patched bytes are independently reread below.
      return { path: edit.path, baseline: baseline.value, value: edit.newValue };
    });
    const patched = patchGraphFields(before, checked, { component });
    if (bytesEqual(before, patched.after)) throw new Error('Semantic edit produced no native change.');
    const verified = checked.map(edit => {
      const field = Shared.prismDocument.classifyPrismWritePath(edit.path);
      const read = field.id === 'graph-text'
        ? Shared.prismCodec.readTextBaseline(patched.after, edit.path)
        : Shared.prismCodec.readAxisNumericBaseline(patched.after, edit.path, { component });
      if (!read?.found || !sameStyleValue(read.value, edit.value)) {
        throw new Error(`Semantic edit failed native codec readback: ${edit.path}.`);
      }
      return { path: edit.path, fieldId: field.id, previous: edit.baseline, next: read.value };
    });
    const patches = [{ name: binaryName, before, after: patched.after, ranges: patched.ranges }];
    const candidateBytes = await buildRawCandidate(profile.inventory, patches, profile.Zip);
    const output = await loadArchive(candidateBytes);
    assertPreservedZipMetadata(profile.inventory, output.inventory, patches);
    for (const item of profile.inventory.entries) {
      if (item.isDirectory || item.name.endsWith('/')) continue;
      const expected = item.name === binaryName ? patched.after
        : await memberBytes(zip, item.name, BINARY_LIMIT);
      const actual = await memberBytes(output.zip, item.name, BINARY_LIMIT);
      if (!bytesEqual(actual, expected)) throw new Error(`Semantic candidate changed an unrelated member: ${item.name}.`);
    }
    // Idempotence of the exact requested values, including combined codecs.
    const replay = patched.after;
    const stable = patchGraphFields(replay, checked.map(edit => ({
      ...edit, baseline: edit.value
    })), { component });
    if (!bytesEqual(stable.after, replay)) throw new Error('Semantic candidate replay is not idempotent.');
    const patchPlan = Object.freeze({
      schemaVersion: 1, evidence: 'internal-native-codec-only',
      nativeCertification: 'E5-not-performed', sourceFingerprint: sourceHash,
      graphUid: uid, graphBinaryHash: binaryHash, expectedNativeProfile,
      ownerTabId, ownerRevision, component, nativeFamily,
      member: binaryName, originalMemberCount: profile.inventory.entries.length,
      changedFields: Object.freeze(verified.map(item => Object.freeze(item))),
      changedByteRanges: Object.freeze(patched.ranges.map(item => Object.freeze({ ...item })))
    });
    return { status: 'candidate-uncertified', patchPlan,
      candidateBytes, candidateFingerprint: await Shared.prismDocument.sha256(candidateBytes),
      candidateGraphBinaryHash: await Shared.prismDocument.sha256(patched.after) };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
