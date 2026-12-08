(function installPrismDerivedHeatmap(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const asId = value => String(value?.uid ?? value ?? '').trim();
  const oneToOne = (left, right) => Array.isArray(left) && Array.isArray(right)
    && left.length > 1 && left.length === right.length
    && left.every((uid, index) => asId(uid) && asId(uid) === asId(right[index]))
    && new Set(left.map(asId)).size === left.length;

  // The only job of this discovery is to link the saved graph ID to the
  // original observations and *parameters*. Neither results.json nor native
  // derived CSVs may be read, even to decide which graph to show.
  async function discover({ document, graphs, sourceSheets, readJson, titleForSet, index = null }){
    const output = [];
    const graphList = Array.isArray(graphs) ? graphs : [];
    for(const analysisId of document?.sheets?.analyses || []){
      const indexed = index?.analysesByUid?.get(String(analysisId)) || null;
      const sheet = indexed?.raw || await readJson(`analyses/${analysisId}/sheet.json`);
      if(sheet?.analysisClass !== 'CORRELATION') continue;
      const parameters = indexed?.parameters || await readJson(`analyses/${analysisId}/parameters.json`);
      // The same native recipe contract owns import and parameter inverses.
      // Keep lazy resolution for the standalone parameter-only discovery tools.
      const analyses = Shared.prismAnalyses || (typeof require === 'function' ? require('./prismAnalyses.js') : null);
      const recipe = analyses?.decodeCorrelationRecipe(parameters);
      if(sheet.isAllDataAnalyzed !== true || !recipe) continue;
      const sourceDatasetIds = indexed?.inputRefs?.map(ref => asId(ref.uid)).filter(Boolean)
        || (sheet.inputDataSets || []).map(asId).filter(Boolean);
      if(sourceDatasetIds.length < 2) continue;
      const nativeInputSheets = (sheet.inputSheets || []).map(asId);
      if(nativeInputSheets.length !== 1 || !nativeInputSheets[0]) continue;
      const sources = Array.from(sourceSheets || []).filter(([sheetId, source]) =>
        String(sheetId) === nativeInputSheets[0]
        && source?.table?.format === 'column'
        && oneToOne(source.table.dataSets, sourceDatasetIds));
      if(sources.length !== 1) continue;
      const [sourceSheetId] = sources[0];
      const labels = await Promise.all(sourceDatasetIds.map(titleForSet));
      if(labels.some(label => !String(label || '').trim()) || new Set(labels).size !== labels.length) continue;
      for(const ref of sheet.resultSheets || []){
        const resultUid = asId(ref);
        const resultView = index?.resultViewsByUid?.get(resultUid)?.raw
          || await readJson(`analyses/${analysisId}/result_sheets/${resultUid}.json`);
        const resultSheetId = asId(resultView?.dataSheet);
        if(!resultSheetId) continue;
        const resultSheet = index?.sheetsByUid?.get(resultSheetId)?.raw
          || await readJson(`data/sheets/${resultSheetId}/sheet.json`);
        const resultDatasetIds = resultSheet?.table?.dataSets;
        if(resultSheet?.table?.format !== 'view'
          || !Array.isArray(resultDatasetIds)
          || resultDatasetIds.length !== sourceDatasetIds.length) continue;
        // Graph input IDs are retained as identities, NEVER as numeric values.
        for(const graph of graphList.filter(g => oneToOne(g.inputDataSets, resultDatasetIds))){
          output.push({ graphId: asId(graph.id || graph.uid), graphTitle: String(graph.title || ''),
            analysisId: asId(analysisId), sourceSheetId, resultSheetId,
            resultTableId: asId(resultSheet.table.uid), resultViewId: resultUid,
            ...recipe,
            rowLabels: labels.slice(), columnLabels: labels.slice(),
            computation: 'graphitix-from-original-observations' });
        }
      }
    }
    return output;
  }
  Shared.prismDerivedHeatmap = Object.freeze({ discover });
  if(typeof module !== 'undefined' && module.exports) module.exports = Shared.prismDerivedHeatmap;
})(typeof window !== 'undefined' ? window : globalThis);
