const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function expectAll(source, patterns, label) {
  patterns.forEach(pattern => {
    if (!pattern.test(source)) {
      throw new Error(`${label}: missing ${String(pattern)}`);
    }
  });
}

function expectNone(source, patterns, label) {
  patterns.forEach(pattern => {
    if (pattern.test(source)) {
      throw new Error(`${label}: forbidden ${String(pattern)}`);
    }
  });
}

describe('cross-component statistics ownership normalization', () => {
  test('PCA carries one explicit owner through summary/results capture and restore', () => {
    const source = read('js/components/pca.js');
    expectAll(source, [
      /function resolvePcaStatsPanelContext\(options = \{\}\)/,
      /canUseLiveProjection = !session \|\| isPcaSessionActiveForModuleState\(session\)/,
      /summaryTarget: resolveTarget\('statsSummary', 'pcaStatsSummary'\)/,
      /resultsTarget: resolveTarget\('statsResults', 'pcaStatsResults'\)/,
      /if\(!context\.canUseLiveProjection\)\{\s*return previous;/,
      /setPcaStatsPanelResultsState\(durable, context\.session, \{ mirrorActive: false \}\)/,
      /function ensurePcaReportHost\(session = null\)[\s\S]{0,420}const target = context\.resultsTarget;[\s\S]{0,420}reporting\.ensureReportHost\(target,/ ,
      /captureStatsPanelForOwner:/,
      /restoreStatsPanelForOwner:/
    ], 'PCA');
  });

  test('Heatmap, Histogram, and Surface make durable stats models authoritative over cached stats DOM', () => {
    const heatmap = read('js/components/heatmap.js');
    expectAll(heatmap, [
      /function resolveHeatmapStatsPanelContext\(session = null\)/,
      /context\.canUseLiveProjection \? state\.statsPanelModel : null/,
      /heatmapStatsPanelModelHasContent\(captured\) \? captured : previous/,
      /durableStatsModel = normalizeHeatmapStatsPanelModel/,
      /restoreHeatmapStatsPanelModel\(durableStatsModel, restoreSession, \{/,
      /else if\(cache\.stats\)\{\s*restoredStats = restoreChildren\(stats, cache\.stats\)/,
      /captureStatsPanelForOwner:/,
      /restoreStatsPanelForOwner:/
    ], 'Heatmap');
    expectNone(heatmap, [
      /capturePanelModel\(state\.statsEl\)/
    ], 'Heatmap');

    const hist = read('js/components/hist.js');
    expectAll(hist, [
      /function resolveHistStatsPanelContext\(session = null\)/,
      /context\.canUseLiveProjection \? state\.lastStatsPanelModel : null/,
      /histStatsPanelModelHasContent\(captured\)\s*\? \{ \.\.\.captured, analysisSignature: previous\.analysisSignature \|\| '' \}\s*: previous/,
      /durableStatsModel = normalizeHistStatsPanelModel/,
      /restoreHistStatsPanelModel\(durableStatsModel, owner\)/,
      /else if\(cache\.stats\)\{\s*restoredStats = restoreChildren\(stats, cache\.stats\)/,
      /captureStatsPanelForOwner:/,
      /restoreStatsPanelForOwner:/
    ], 'Histogram');

    const surface = read('js/components/surface.js');
    expectAll(surface, [
      /function resolveSurfaceStatsPanelContext\(session = null\)/,
      /context\.canUseLiveProjection \? state\.statsPanelModel : null/,
      /surfaceStatsPanelModelHasContent\(captured\) \? captured : previous/,
      /const durableStatsModel = surfaceStatsPanelModelHasContent\(payloadStatsModel\)/,
      /restoreSurfaceStatsPanelModel\(durableStatsModel, cacheSession, \{/,
      /else if\(cache\.stats\)\{\s*restoredStats = restoreChildren\(state\.statsEl, cache\.stats\)/,
      /captureStatsPanelForOwner:/,
      /restoreStatsPanelForOwner:/
    ], 'Surface');
    expectNone(surface, [
      /capturePanelModel\(state\.statsEl\)/
    ], 'Surface');
  });

  test('Survival owns all four panels, preserves detached Cox reporting, and persists advisor mutations', () => {
    const source = read('js/components/survival.js');
    expectAll(source, [
      /function resolveSurvivalStatsPanelContext\(session = null\)/,
      /summary: resolveTarget\('statsSummary', 'survivalStatsSummary'\)/,
      /logRank: resolveTarget\('statsLogRank', 'survivalStatsLogRank'\)/,
      /hazardRatios: resolveTarget\('statsHazardRatios', 'survivalStatsHazardRatios'\)/,
      /cox: resolveTarget\('statsCox', 'survivalStatsCox'\)/,
      /attachToTarget: false/,
      /context\.canUseLiveProjection \? state\.statsPanelModels : null/,
      /if\(!context\.canUseLiveProjection\)\{\s*return false;/,
      /function persistSurvivalStatsTabState/,
      /persistOwnedUserState\?\.\(\s*'survival'/,
      /persistSurvivalStatsTabState\('survival-stats-advisor-toggle', advisorSession\)/,
      /commit:recommendation=>commitSurvivalScientificSettings\(advisorSession,\{[\s\S]{0,300}'survival-advisor-apply',\{lastApplied:/,
      /captureStatsPanelForOwner:/,
      /restoreStatsPanelForOwner:/
    ], 'Survival');
    const commit = source.match(/function commitSurvivalScientificSettings[\s\S]*?function invalidateSurvivalStats/)?.[0] || '';
    expectAll(commit, [
      /if\(!isSurvivalSessionActive\(owner\)\) return false;/,
      /statsCalculation\.commitSettings\('survival',owner,\{/,
      /isLive:\(\)=>getSurvivalSession\(owner\.tabId,\{reason\},\{create:false\}\)===owner/,
      /configChange:\{\.\.\.patch,\.\.\.\(applyingAdvice\?\{advisor:\{lastApplied\}\}:\{\}\)\}/,
      /invalidateSurvivalStats\(owner,\{settingsPrepared:true\}\)/,
      /afterCommit\(\)\{scheduleSurvivalDrawForSession\(owner,/
    ], 'Survival scientific settings');
  });

  test('Pie separates owner settings/advisor/results and never projects an inactive runtime owner', () => {
    const source = read('js/components/pie.js');
    expectAll(source, [
      /function resolvePieStatsOwnerContext\(session = null\)/,
      /stats: normalizePieStatsSettings\(src\.stats \|\| \{\}\)/,
      /advisor: normalizePieAdvisorState\(source\.advisor \|\| \{\}\)/,
      /function createDefaultPieResultsState\(source = \{\}\)[\s\S]{0,180}statsDataModel:[\s\S]{0,180}statsPanelModel:/,
      /const ownerSettings = normalizePieStatsSettings\(context\.owner\?\.state\?\.stats \|\| \{\}\)/,
      /context\.owner\.state\.stats = settings;/,
      /context\.owner\.advisor = advisor;/,
      /statsPanelModel: panelModel/,
      /if\(context\.owner && !context\.canUseLiveProjection\)\{\s*return false;/,
      /if\(!isPieSessionActive\(applySession\)\)[\s\S]{0,900}inactive runtime snapshot stored without active projection/ ,
      /rememberPieStatsState\('advanced-toggle', \{ syncControls: false, session: ownerSession \}\)/,
      /rememberPieStatsState\('pie-advisor-toggle', \{ syncControls: false, session: advisorSession \}\)/,
      /commit:recommendation=>commitPieScientificSettings\(advisorSession,recommendation\.apply,'pie-advisor-apply',\{applyingAdvice:true\}\)/,
      /const rememberOptions = \{\s*syncControls: false, session: statsSession,\s*allowDuringPayload: options\.restoring === true,\s*persist: options\.restoring !== true\s*\}/,
      /rememberPieStatsState\('pie-stats-compute-success', rememberOptions\)/,
      /exportPieStatsConfig\(ownerSession\)/
    ], 'Pie');
    const commit = source.match(/function commitPieScientificSettings[\s\S]*?function primePieStatsComputation/)?.[0] || '';
    expectAll(commit, [
      /if\(!isPieSessionActive\(owner\)\) return false;/,
      /statsCalculation\.commitSettings\('pie',owner,\{/,
      /isLive:\(\)=>getPieSession\(owner\.tabId,\{reason\},\{create:false\}\)===owner/,
      /configChange:\{stats:recipe,\.\.\.legacyColumns\(recipe\)\}/,
      /applyPieStatsConfig\(prepared\.payload\.config\.stats,owner\)/,
      /requestPieStatsContextRefresh\(reason,\{session:owner,settingsPrepared:true,hadResults,persist:false\}\)/
    ], 'Pie scientific settings');
    expectNone(source, [
      /function createDefaultPieDurableState\(source = \{\}\)[\s\S]{0,1200}statsDataModel:/,
      /rememberPieStatsState\('advanced-toggle', \{ syncControls: false \}\)/
    ], 'Pie');
  });

  test('Venn significance capture cannot pull GO/STRING/significance state from the active sibling', () => {
    const source = read('js/components/venn.js');
    expectAll(source, [
      /function resolveVennSignificancePanelContext\(session = null\)/,
      /context\.canUseLiveProjection \? state\.analysis\.significancePanelModel : null/,
      /vennSignificancePanelModelHasContent\(captured\) \? captured : previous/,
      /if\(owner\?\.tabId && !isVennSessionActiveForModuleState\(owner\)\)\{\s*return createDefaultVennResultsState\(owner\.results \|\| \{\}\);/,
      /captureStatsPanelForOwner:/,
      /restoreStatsPanelForOwner:/
    ], 'Venn');
  });

  test('Box background statistics survive deactivation without gaining permission to touch sibling DOM', () => {
    const source = read('js/components/box.js');
    expectAll(source, [
      /function resolveBoxStatsPanelContext\(session = null\)/,
      /canUseLiveProjection = !!owner && isBoxSessionActiveForModuleState\(owner\)/,
      /createAsyncScope\('box-stats'\)/,
      /const isCurrentStatsComputationOwner = \(\) => \{/ ,
      /runtime\.ownerTabId = statsSession\?\.tabId \|\| null/ ,
      /commitBoxMaterializedStatsModel\(statsSession, model, context, publicationOwner,/,
      /captureBoxStatsPanelModel\(owner\)/,
      /publishBoxStatsResultPayload\(owner, receipt, serializeBoxStatsResultPayload\(results\),/,
      /currentContext\.signature === context\.signature/,
      /Number\(currentContext\.version\) === Number\(context\.version\)/,
      /const storeDeferredStatsModel = model => \{/ ,
      /publicationApi\?\.captureDerivedPublicationOwner\?\.\(computationOwnerTabId\)/,
      /if\(!owner \|\| !receipt \|\| receipt\.tab\.id !== owner\.tabId/,
      /global\.Main\.session\.publishDerivedTabPayload\(receipt, fields,/,
      /publishBoxStatsResultPayload\(owner, publicationOwner, serializeBoxDeferredStatsResult\(deferred\),/,
      /commitBoxMaterializedStatsModel\(owner, model, context, receipt,/,
      /function materializeDeferredBoxStatsModel/,
      /expectedVersion = Number\(results\.deferredContextVersion\) \|\| 0/,
      /contextDrifted = \(expectedSignature && context\.signature !== expectedSignature\)/,
      /box\.__statsAsyncScope = statsAsyncScope/,
      /box stats computation retained for inactive owner/
    ], 'Box');
    expectNone(source, [
      /const ownerMatchesActive =/,
      /captureBoxStatsPanelModel\(previous\.panelModel\)(?!,)/
    ], 'Box');
  });

  test('Scatter background statistics commit to their owner and preserve owner-local regression metadata', () => {
    const source = read('js/components/scatter.js');
    expectAll(source, [
      /function resolveScatterStatsPanelContext\(session = null\)/,
      /createAsyncScope\('scatter-stats'\)/,
      /function prepareScatterComputedStats\(session, context, completed, meta = \{\}\)/,
      /function runScatterStatsWorker\(payload, session = null\)[\s\S]{0,420}tabId = owner\?\.tabId \|\| null/,
      /markScatterRenderRuntimeDirty\(targetSession, 'scatter-payload-data-load'\)/,
      /setScatterSessionViewState\(targetSession, createScatterOwnedViewStateFromMirrors\(\)/,
      /useLivePanel === false[\s\S]{0,180}existing\.panelModel/,
      /lastRegressionSummary: cloneSimple\(completed\.lastRegressionSummary\)/,
      /function persistScatterDerivedStatsToOwnerPayload/,
      /publicationApi\?\.captureDerivedPublicationOwner\?\.\(statsSession\.tabId,\s*\{scope:context\.graphType==='scatter'\?'xy-fit':'all'\}\)/,
      /captureXYPredictionPublication\(\{\s*owner:statsSession,componentKey:'scatter',sourceEvidence:predictionContext\.sourceEvidence/,
      /if\(!owner \|\| !receipt \|\| receipt\.tab\.id !== owner\.tabId\) return false;/,
      /global\.Main\.session\.publishDerivedTabPayload\(receipt, \{\s*\x27config\.stats\.resultsModel\x27:/,
      /persistScatterDerivedStatsToOwnerPayload\(statsSession, publicationOwner, committedStats, 'scatter-stats-compute-finished', \{[\s\S]{0,1800}installAcceptedOwner\(\)\{[\s\S]{0,1000}setScatterSessionStatsState\(statsSession,committedStats,/,
      /projectAcceptedOwner\(\)\{\s*if\(ownerActive&&context\.graphType==='scatter'\)\{\s*restoreScatterStatsPanelModel\(committedStats\.panelModel,statsSession\)/,
      /scatter\.__statsAsyncScope = statsAsyncScope/,
      /scatter stats computation retained for inactive owner|scatter stats worker stored for inactive owner/
    ], 'Scatter');
    const prediction = read('js/shared/statsInference.js');
    expectAll(prediction, [
      /const receipt=api\.captureDerivedPublicationOwner\(tab,\{scope:'xy-prediction'\}\)/,
      /api\.isDerivedPublicationCurrent\(receipt\)/,
      /samePredictionSource\(readXYPredictionSourceEvidence\(tab\),evidence\)/,
      /isFitCurrent\(owner\)===true/
    ], 'Shared XY prediction publication');
    expectNone(source, [
      /isSessionMetaCurrent\([^\n]*statsSessionMeta/
    ], 'Scatter');
  });
});
