'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const binary = global.Shared.prismBinary;
const analyses = global.Shared.prismAnalyses;

async function inspect(file, options) {
  const { result, errors } = await inspectFile(file, options);
  assert.deepEqual(errors, []);
  assert.ok(result);
  return result;
}

async function legacyBytes(file) {
  const xml = new JSDOM(await fs.readFile(file, 'utf8'), { contentType: 'text/xml' });
  try {
    const template = xml.window.document.querySelector('Template');
    assert.ok(template);
    return global.pako.inflate(Buffer.from(template.textContent, 'base64'));
  } finally { xml.window.close(); }
}

async function main() {
  const [legacy, modern, evidence, twoSample] = process.argv.slice(2);
  assert.ok(legacy && modern, 'Usage: node scripts/test-prism-comparison-ownership.cjs <Ak-Gels.pzfx> <KET.prism> [evidence-directory] [two-sample.prism]');
  const ket = await inspect(modern);
  assert.equal(ket.prismPreferredAnalysis.settings.statsPostHoc, 'dunnettTest');
  assert.equal(ket.prismStyle.comparisonPresentation.showSignificanceBars, true);
  const bytes = await legacyBytes(legacy);
  const outer = binary.parseOuter(bytes);
  const decoded = binary.extractLegacyOneWayAnalyses(outer);
  assert.equal(decoded.length, 2);
  assert.deepEqual(decoded.map(a => a.comparisonSlots), [[0,1,2],[0,1,-1,-1,2]]);
  assert.ok(decoded.every(a => a.recipe.method === 'TUKEY'));
  const parameters = outer.records.find(r => r.type === 0x46 && r.size === 1352);
  assert.ok(parameters);
  const damaged = bytes.slice();
  damaged[parameters.start + 1064] ^= 1;
  assert.equal(binary.extractLegacyOneWayAnalyses(binary.parseOuter(damaged)).length, 1);
  const initial = await inspect(legacy);
  assert.equal(initial.prismImportViews.length, 3);
  for(const view of initial.prismImportViews) {
    const graph = await inspect(legacy, { prismTableId: view.tableId, prismGraphId: view.graphId });
    const preferred = graph.prismPreferredAnalysis;
    assert.equal(preferred.settings.statsPostHoc, 'tukey');
    assert.equal(preferred.nativeDescriptor.sourceTable.sheetId, view.tableId);
    assert.deepEqual(graph.prismStyle.comparisonPresentation, { showSignificanceBars: true, significanceLabelMode: 'stars' });
    const recovered = analyses.parameterOnlyDefinition({nativeDescriptor: JSON.parse(JSON.stringify(preferred.nativeDescriptor))});
    assert.equal(recovered.settings.statsPostHoc, 'tukey');
    const nativeGraph = {fenID: 1, inputDataSets: preferred.datasetIds};
    const pairs = [[0,1],[0,2],[1,2]].map(sourceColumns => ({
      analysisFenId: preferred.nativeDescriptor.sheet.fenID, sourceColumns
    }));
    const presentation = {status:'decoded', graphFenId:1, labelMode:'stars', pairs};
    assert.ok(analyses.projectComparisonPresentation(presentation, nativeGraph, preferred));
    assert.equal(analyses.projectComparisonPresentation({...presentation, pairs:pairs.slice(0,2)}, nativeGraph, preferred), null);
    assert.equal(analyses.projectComparisonPresentation({...presentation, pairs:[pairs[0],pairs[0],pairs[2]]}, nativeGraph, preferred), null);
    assert.equal(analyses.projectComparisonPresentation({...presentation, graphFenId:2}, nativeGraph, preferred), null);
    assert.equal(analyses.projectComparisonPresentation(presentation, {...nativeGraph, inputDataSets:[]}, preferred), null);
  }
  if(evidence) {
    for(const [name, referenceSlot] of [['dunnett-reference.pzfx',0],
      ['dunnett-second-reference.pzfx',1],['dunnett-third-reference.pzfx',2]]) {
      const probe = await legacyBytes(path.join(evidence,name));
      const recipes = binary.extractLegacyOneWayAnalyses(binary.parseOuter(probe));
      assert.ok(recipes.length, name);
      assert.ok(recipes.every(a => a.recipe.method === 'DUNNET' && a.recipe.referenceSlot === referenceSlot), name);
    }
    for(const name of ['alpha-001.pzfx','no-adjusted-report.pzfx']) {
      const probe = await legacyBytes(path.join(evidence,name));
      assert.deepEqual(binary.extractLegacyOneWayAnalyses(binary.parseOuter(probe)), []);
    }
  }
  if(twoSample) {
    const initial = await inspect(twoSample);
    assert.equal(initial.prismImportViews.length, 3);
    const expected = new Map([[1,'UNPAIRED_T_TEST'],[3,'UNPAIRED_T_TEST'],[5,'MANN_WHITNEY_TEST']]);
    for(const view of initial.prismImportViews) {
      const graph = await inspect(twoSample, {prismTableId:view.tableId, prismGraphId:view.graphId});
      const definition = graph.prismPreferredAnalysis;
      assert.ok(definition);
      assert.equal(definition.analysisClass,'T_TESTS_AND_NONPARAMETRIC');
      assert.equal(definition.experimentalDesign,expected.get(definition.nativeDescriptor.sheet.fenID));
      assert.ok(graph.prismAnalyses.length > 1, 'Graph-linked selection must disambiguate sibling analyses');
      assert.deepEqual(graph.prismStyle.comparisonPresentation,{showSignificanceBars:true,significanceLabelMode:'stars'});
      const presentation = graph.prismGraphBinary.comparisonPresentation;
      const nativeGraph = {fenID:presentation.graphFenId,inputDataSets:definition.datasetIds};
      assert.ok(analyses.projectComparisonPresentation(presentation,nativeGraph,definition));
      assert.equal(analyses.projectComparisonPresentation({...presentation,pairs:[]},nativeGraph,definition),null);
      assert.equal(analyses.projectComparisonPresentation({...presentation,pairs:[{...presentation.pairs[0],analysisFenId:99}]},nativeGraph,definition),null);
      assert.equal(analyses.projectComparisonPresentation(presentation,nativeGraph,{...definition,sourceColumnIndexes:[0,0]}),null);
      assert.equal(analyses.projectComparisonPresentation(presentation,{...nativeGraph,inputDataSets:definition.datasetIds.slice(0,1)},definition),null);
      assert.equal(analyses.projectComparisonPresentation(presentation,nativeGraph,{...definition,settings:{...definition.settings,statsMode:'reference'}}),null);
    }
    console.log('PASS native two-sample graph-linked admission and invalid ownership rejection');
  }
  console.log('PASS native Dunnett selection, legacy Tukey source/slot identity, parameter recovery, invalid records and incomplete comparison family rejection');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
