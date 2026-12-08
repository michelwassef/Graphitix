'use strict';
// Read-only Prism ZIP analysis-lineage inventory. Never infers graph/analysis
// ancestry by title or graph ordinal; only explicit native dataset UID links
// establish provenance. Does NOT rewrite analysis results or source projects.
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require(path.join(__dirname, '..', 'libs/jszip.min.js'));

function datasetIds(table) {
  return [table?.rowTitlesDataSet, table?.xDataSet, ...(Array.isArray(table?.dataSets) ? table.dataSets : [])]
    .filter(id => typeof id === 'string' && id.length);
}
function distinct(values) { return [...new Set(values)]; }
async function inventory(bytes, fileName = '') {
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  async function json(member) {
    const entry = zip.file(member);
    if (!entry) throw new Error(`Missing Prism member ${member}`);
    return JSON.parse(await entry.async('string'));
  }
  const document = await json('document.json');
  const sourceSheets = new Map();
  const allSheetNames = Object.keys(zip.files).filter(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name));
  for (const member of allSheetNames) {
    const sheet = await json(member);
    const id = member.split('/')[2];
    sourceSheets.set(id, { id, title: sheet.title || '', format: sheet.table?.format || '', datasets: datasetIds(sheet.table) });
  }
  const analyses = [];
  const resultUidToAnalysis = new Map();
  const analysisIds = Array.isArray(document.sheets?.analyses) ? document.sheets.analyses : [];
  for (const analysisId of analysisIds) {
    const analysis = await json(`analyses/${analysisId}/sheet.json`);
    const paramsMember = `analyses/${analysisId}/parameters.json`;
    const parameters = zip.file(paramsMember) ? await json(paramsMember) : null;
    const sources = distinct((analysis.inputDataSets || []).map(item => item?.uid).filter(Boolean));
    const sourceSheetIds = distinct((analysis.inputSheets || []).map(item => item?.uid).filter(Boolean));
    const views = [];
    for (const declared of analysis.resultSheets || []) {
      const uid = declared.uid;
      const detail = await json(`analyses/${analysisId}/result_sheets/${uid}.json`);
      const sheet = sourceSheets.get(detail.dataSheet);
      if (!sheet) throw new Error(`Analysis ${analysisId} refers to missing result sheet ${detail.dataSheet}`);
      for (const dataset of sheet.datasets) {
        const existing = resultUidToAnalysis.get(dataset);
        if (existing && existing.analysisId !== analysisId) {
          throw new Error(`Two analyses claim the same result dataset ${dataset}`);
        }
        resultUidToAnalysis.set(dataset, { analysisId, resultViewId: uid, sheetId: detail.dataSheet });
      }
      views.push({ viewId: uid, title: declared.title || detail.name || '', sheetId: detail.dataSheet,
        graphId: detail.graphId, datasetIds: sheet.datasets.slice() });
    }
    analyses.push({ id: analysisId, title: analysis.title || '', class: analysis.analysisClass || '',
      isCalculated: analysis.isCalculated === true,
      inputDatasetIds: sources, inputSheetIds: sourceSheetIds,
      resultViews: views,
      parametersSchema: parameters?.$id || '',
      heatMapRequested: parameters?.content?.graph?.heatMap === true });
  }
  const graphIds = Array.isArray(document.sheets?.graphs) ? document.sheets.graphs : [];
  const graphs = [];
  for (const graphId of graphIds) {
    const graph = await json(`graphs/${graphId}/sheet.json`);
    const inputs = distinct(graph.inputDataSets || []);
    const resultOrigins = distinct(inputs.map(id => resultUidToAnalysis.get(id)?.analysisId).filter(Boolean));
    const allReferencesMapped = inputs.length > 0 && inputs.every(id => resultUidToAnalysis.has(id));
    const mixedProvenance = resultOrigins.length > 1
      || (resultOrigins.length && !allReferencesMapped);
    graphs.push({ id: graphId, title: graph.title || '', inputDatasetIds: inputs,
      nativeAnalysisIds: resultOrigins, isAnalysisResultGraph: allReferencesMapped && resultOrigins.length === 1,
      ambiguousOrMixedSources: !!mixedProvenance });
  }
  const sourceDataSheetIds = Array.isArray(document.sheets?.data) ? document.sheets.data : [];
  const sourceDataSheets = sourceDataSheetIds.map(id => sourceSheets.get(id)).filter(Boolean);
  const analysisBySourceSheet = sourceDataSheets.map(sheet => ({
    sheetId: sheet.id, title: sheet.title, format: sheet.format,
    dependentAnalysisIds: analyses.filter(analysis => analysis.inputSheetIds.includes(sheet.id)
      || analysis.inputDatasetIds.some(id => sheet.datasets.includes(id))).map(analysis => analysis.id)
  }));
  return { fileName, analysisCount: analyses.length, graphCount: graphs.length,
    sourceDataSheets: analysisBySourceSheet, analyses, graphs };
}
async function main() {
  const input = process.argv[2];
  const output = process.argv[3];
  if (!input) throw new Error('Usage: node scripts/audit-prism-analysis-lineage.cjs <input.prism|folder> [output.json]');
  const files = fs.statSync(input).isDirectory()
    ? fs.readdirSync(input).filter(name => name.toLowerCase().endsWith('.prism')).map(name => path.join(input, name))
    : [input];
  const results = [];
  for (const file of files) {
    results.push(await inventory(fs.readFileSync(file), path.basename(file)));
  }
  const report = { schemaVersion: 1, files: results };
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (output) fs.writeFileSync(output, serialized);
  else process.stdout.write(serialized);
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { inventory };
