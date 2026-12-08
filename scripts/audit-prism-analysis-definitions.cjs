'use strict';
// Read-only: inventory native Prism statistical definitions without running or
// applying any analyses to an active Graphitix tab. Input binding uses UUIDs.
const fs = require('node:fs');
const JSZip = require('../libs/jszip.min.js');
const prismAnalyses = require('../js/shared/prismAnalyses.js');

async function inventory(file) {
  const zip=await JSZip.loadAsync(fs.readFileSync(file));
  const read=async name=>{
    const entry=zip.file(name);
    return entry ? JSON.parse(await entry.async('string')) : null;
  };
  const document=await read('document.json');
  if(!Array.isArray(document?.sheets?.analyses)) throw Error('Missing Prism analysis inventory');
  const sources=new Map(await Promise.all((document?.sheets?.data || []).map(async id=>[
    id,await read(`data/sheets/${id}/sheet.json`)
  ])));
  const readText = async name => zip.file(name)
    ? zip.file(name).async('string') : null;
  const definitions = await prismAnalyses.discover({ document, sourceSheets: sources, readJson: read, readText });
  const analyses = definitions.map(definition => {
    const summary = prismAnalyses.summarizeNativeAnalysis(definition);
    const descriptor = definition.nativeDescriptor || {};
    const sheet = descriptor.sheet || {};
    const content = descriptor.parameters?.content || {};
    return {
      id: summary.id,
      title: summary.title,
      class: summary.analysisClass,
      schema: summary.parameterSchema,
      design: content.experimentalDesign ?? null,
      sourceSheetIds: summary.sourceSheetIds,
      datasetIds: summary.datasetIds,
      sourceTableFormats: summary.sourceSheetIds.map(id => sources.get(id)?.table?.format || null),
      engine: summary.engine,
      settings: summary.settings,
      settingsMappingVerified: !!definition.settings,
      autoApplied: false,
      status: summary.status,
      reason: summary.reason,
      parameterFieldCount: summary.parameterFieldCount,
      resultFieldCount: summary.resultFieldCount,
      resultValueFieldCount: summary.resultValueFieldCount,
      resultViewCount: summary.resultViewCount,
      resultViewDataCount: summary.resultViewDataCount,
      nativeResultStatus: summary.nativeResultStatus,
      cachedResultsAvailable: ['stored-result-fields', 'stored-result-view-data']
        .includes(summary.nativeResultStatus),
      nativeUid: String(definition.nativeDescriptor?.uid || sheet.uid || '')
    };
  });
  return {file,analyses};
}
if(require.main===module){
  const files=process.argv.slice(2);
  if(!files.length){console.error('Usage: node scripts/audit-prism-analysis-definitions.cjs file.prism [other.prism]');process.exit(2);}
  Promise.all(files.map(inventory)).then(x=>console.log(JSON.stringify(x,null,2)))
    .catch(e=>{console.error(e.stack);process.exitCode=1;});
}
module.exports={inventory};
