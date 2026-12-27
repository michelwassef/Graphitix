// Histogram component module
// Exposes: window.Components.hist = { init(root), draw(), save(), saveAs(), open() }
(function(global){
  'use strict';
  const NS='http://www.w3.org/2000/svg';
  const HIST_DEFAULT_ROWS=100;
  const HIST_DEFAULT_COLS=1;
  const HIST_AUTO_DRAW_ROW_THRESHOLD = 5000;
  const HIST_AUTO_DRAW_COL_THRESHOLD = 5000;
  const HIST_AUTO_DRAW_CELL_THRESHOLD = 50000;
  const HIST_DATA_VIEW_MAX = 12;
  const HIST_TRANSFORM_SCOPE_DEFAULT = Object.freeze({
    headerRows: 1,
    startCol: 0
  });
  let emptyPayloadTemplate = null;

  function seedHistDefaultHeaderRow(matrix){
    if(!Array.isArray(matrix) || !Array.isArray(matrix[0])){
      return matrix;
    }
    if(matrix[0].length > 0){
      matrix[0][0] = 'Values';
    }
    return matrix;
  }

  function ensureHistDefaultHeaderRow(hotInstance){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function' || typeof hot.setDataAtCell !== 'function'){
      return false;
    }
    const data = hot.getData() || [];
    const headerRow = Array.isArray(data[0]) ? data[0] : [];
    const hasBodyData = data.slice(1).some(row => Array.isArray(row) && row.some(value => value != null && String(value).trim() !== ''));
    if(hasBodyData){
      return false;
    }
    const current = headerRow[0] != null ? String(headerRow[0]).trim() : '';
    if(current){
      return false;
    }
    hot.setDataAtCell([[0, 0, 'Values']], 'hist-default-header-seed');
    return true;
  }

  function cloneSimple(value){
    if(!value) return null;
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      console.error('hist cloneSimple error', err);
      return null;
    }
  }

  const sanitizeHistDrawOptions = (options = {}, owner = {}) => (
    Shared.componentLifecycle?.sanitizeComponentDrawOptions?.('hist', options, owner) || {}
  );

  function ensureEmptyPayloadTemplate(){
    const session = getActiveHistSessionForState();
    if(emptyPayloadTemplate){
      if(session?.cache && !session.cache.emptyPayloadTemplate){
        session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
        session.updatedAt = Date.now();
      }
      return;
    }
    if(session?.cache?.emptyPayloadTemplate){
      emptyPayloadTemplate = cloneSimple(session.cache.emptyPayloadTemplate) || session.cache.emptyPayloadTemplate;
      return;
    }
    emptyPayloadTemplate = { type: 'hist', config: {} };
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
  }
  const Shared = global.Shared = global.Shared || {};
  if((typeof Shared.componentLifecycle?.createSessionShapeGuard !== 'function'
    || typeof Shared.componentLifecycle?.bindOwnerControlHandler !== 'function') && typeof require === 'function'){
    require('../shared/componentLifecycle.js');
  }
  const Components = global.Components = global.Components || {};
  const svgGeometry = Shared.svgGeometry = Shared.svgGeometry || {};

  function histDebug(message, ...rest){
    if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
      return;
    }
    if(typeof console !== 'undefined' && typeof console.debug === 'function'){
      if(rest.length){
        console.debug(message, ...rest);
      }else{
        console.debug(message);
      }
    }
  }

  if(typeof svgGeometry.buildCompoundLinePath !== 'function' && typeof require === 'function'){
    try{
      require('../shared/svgGeometry.js');
    }catch(err){
      histDebug('Debug: hist component svgGeometry helper require failed', { message: err?.message || String(err) });
    }
  }

  if(typeof Shared.componentLayout?.resolveDrawableFrame !== 'function' && typeof require === 'function'){
    try{
      require('../shared/componentLayout.js');
    }catch(err){
      histDebug('Debug: hist component componentLayout helper require failed', { message: err?.message || String(err) });
    }
  }

  const hist = Components.hist = Components.hist || {};

  function getHistRuntimeOwner(){
    return Shared.componentLifecycle?.createRuntimeOwner?.(hist, { componentKey: 'hist' }) || null;
  }

  function rememberHistOwnedRuntimeRecord(tabLike = null, snapshot = null, meta = {}){
    if(!snapshot || typeof snapshot !== 'object'){
      return null;
    }
    // Remembering exports a snapshot; only applyRuntimeState hydrates the owner.
    return getHistRuntimeOwner()?.capture(snapshot, {
      ...(meta || {}),
      tab: tabLike || meta?.tab || null,
      componentKey: 'hist',
      reason: meta?.reason || 'hist-owned-runtime-remember'
    }) || null;
  }

  function resolveHistOwnedRuntimeSnapshot(snapshot = null, meta = {}){
    const resolved = getHistRuntimeOwner()?.bind(snapshot || null, {
      ...(meta || {}),
      componentKey: 'hist',
      reason: meta?.reason || 'hist-owned-runtime-resolve'
    }) || null;
    return resolved;
  }

  function applyExistingHistOwnedRuntimeRecord(tabLike = null, meta = {}){
    const target = tabLike || meta?.tabId || null;
    const snapshot = getHistRuntimeOwner()?.bind(null, {
      ...(meta || {}),
      tab: target || meta?.tab || null,
      componentKey: 'hist',
      reason: meta?.reason || 'hist-owned-runtime-activate-apply'
    });
    if(!snapshot || typeof hist.applyRuntimeState !== 'function'){
      return false;
    }
    const session = bindHistSessionForTab(target, {
      ...(meta || {}),
      reason: meta?.reason || 'hist-owned-runtime-activate-bind'
    }, { apply: false });
    if(!session){
      return false;
    }
    return hist.applyRuntimeState(snapshot, {
      ...(meta || {}),
      tabId: session.tabId,
      reason: meta?.reason || 'hist-owned-runtime-activate-apply'
    });
  }


  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const fontControls = Shared.fontControls = Shared.fontControls || {};
  const additionalLineControls = Shared.additionalLineControls = Shared.additionalLineControls || {};
  if((typeof additionalLineControls.show !== 'function' || typeof additionalLineControls.registerAdditionalLineElement !== 'function') && typeof require === 'function'){
    try{
      require('../shared/additionalLineControls.js');
    }catch(err){
      histDebug('Debug: hist component additionalLineControls helper require failed', { message: err?.message || String(err) });
    }
  }
  let histRenderRowEl = null;
  let histRenderButtonEl = null;
  let histAutoDrawNoticeEl = null;
  let histAutoDrawManager = null;
  let scheduleDrawHistRaw = () => {};
  const exportFontStyles = (scopeId, options) => (fontControls && typeof fontControls.exportScopeStyles === 'function')
    ? fontControls.exportScopeStyles(scopeId, options)
    : null;
  const importFontStyles = (scopeId, styles, options) => {
    if(fontControls && typeof fontControls.importScopeStyles === 'function'){
      fontControls.importScopeStyles(scopeId, styles, { prune: true, ...(options || {}) });
    }
  };
  const axisControls = Shared.axisControls = Shared.axisControls || {};
  const gridControls = Shared.gridControls = Shared.gridControls || {};
  if((typeof gridControls.show !== 'function' || typeof gridControls.registerGraphElement !== 'function') && typeof require === 'function'){
    try{
      require('../shared/gridControls.js');
    }catch(err){
      histDebug('Debug: hist component gridControls helper require failed', { message: err?.message || String(err) });
    }
  }
  const notesHelper = Shared.notes = Shared.notes || {};
  if(typeof notesHelper.mountFoldable !== 'function' && typeof require === 'function'){
    try{
      require('../shared/notes.js');
    }catch(err){
      histDebug('Debug: hist component notes helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataTransformsApi = Shared.dataTransforms = Shared.dataTransforms || {};
  if(typeof dataTransformsApi.applyTransform !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataTransforms.js');
    }catch(err){
      histDebug('Debug: hist component dataTransforms helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataViewsApi = Shared.dataViews = Shared.dataViews || {};
  if(typeof dataViewsApi.createManager !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataViews.js');
    }catch(err){
      histDebug('Debug: hist component dataViews helper require failed', { message: err?.message || String(err) });
    }
  }
  hist.__installed = true;
  hist.ready = false; // set true after successful init
  if(!Shared.tableImport || typeof Shared.tableImport.openFile !== 'function'){
    histDebug('Debug: hist component awaiting Shared.tableImport helpers');
  }

  const ensureGraphViewport = Shared.graphViewport?.createEnsurer
    ? Shared.graphViewport.createEnsurer('hist')
    : (svg, options = {}) => {
      const fn = Shared.ensureGraphViewport || Shared.autoResizeSvg || global.ensureGraphViewport || global.autoResizeSvg;
      if(typeof fn === 'function'){
        fn(svg, { component: 'hist', debugLabel: 'hist-viewport-fallback', ...options });
        return;
      }
      histDebug('Debug: hist ensureGraphViewport helper missing', {
        hasShared: !!Shared,
        hasAutoResize: typeof Shared?.autoResizeSvg === 'function'
      });
    };
  histDebug('Debug: hist graph viewport helper configured', {
    hasGraphViewport: typeof Shared.graphViewport?.ensure === 'function',
    usesFactory: typeof Shared.graphViewport?.createEnsurer === 'function'
  });

  const DEFAULT_AXIS_COLOR = '#000000';
  const DEFAULT_GRID_COLOR = '#dddddd';
  const DEFAULT_MINOR_TICK_SUBDIVISIONS = Number.isFinite(chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS)
    ? chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS
    : 3;


  function createDefaultAxisSettings(){
    return {
      strokeWidth: 1,
      color: DEFAULT_AXIS_COLOR,
      x: { tickInterval: null, majorTickLength: null, labelAngle: null, minorTicks: false, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, minorTickSpacing: 'auto', notation: 'auto' },
      y: { tickInterval: null, majorTickLength: null, minorTicks: false, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, minorTickSpacing: 'auto', notation: 'auto' }
    };
  }

  function sanitizeHistAxisNotation(value){
    if(typeof chartStyle.normalizeAxisNotation === 'function'){
      return chartStyle.normalizeAxisNotation(value);
    }
    if(value === 'auto' || value === 'decimal' || value === 'scientific'){ return value; }
    return 'auto';
  }

  function writeNumericInputValue(input, value){
    if(!input){
      return;
    }
    if(value === null || value === undefined || value === ''){
      input.value = '';
      return;
    }
    const numeric = Number(value);
    input.value = Number.isFinite(numeric) ? String(numeric) : '';
  }

  function readHistAxisLimitsFromInputs(){
    const controls = normalizeHistRuntimeControls(state.runtimeControls || {});
    return {
      xMin: readNumericControlValue(controls.xMin),
      xMax: readNumericControlValue(controls.xMax),
      yMax: readNumericControlValue(controls.yMax)
    };
  }

  function readNumericControlValue(value){
    const raw = String(value ?? '').trim();
    if(!raw){
      return null;
    }
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : null;
  }

  function applyHistAxisLimitsToInputs(limits){
    const source = limits && typeof limits === 'object' ? limits : {};
    const xMinInput = getHistNodeById('histXMin');
    const xMaxInput = getHistNodeById('histXMax');
    const yMaxInput = getHistNodeById('histYMax');
    writeNumericInputValue(xMinInput, source.xMin);
    writeNumericInputValue(xMaxInput, source.xMax);
    writeNumericInputValue(yMaxInput, source.yMax);
    state.runtimeControls = normalizeHistRuntimeControls({
      ...(state.runtimeControls || {}),
      xMin: xMinInput ? xMinInput.value : source.xMin,
      xMax: xMaxInput ? xMaxInput.value : source.xMax,
      yMax: yMaxInput ? yMaxInput.value : source.yMax
    });
  }

  const DEFAULT_DISTRIBUTION_COLORS = ['#d95f02', '#1b9e77', '#7570b3', '#e7298a', '#66a61e'];

  function createDefaultDistributionSettings(){
    return {
      selections: { normal: false },
      showPdf: false,
      showCdf: false,
      alpha: 0.05
    };
  }

  const HIST_ADVISOR_QUESTIONS = Object.freeze([
    { id: 'goal', prompt: 'What do you want to learn?', options: [
      ['describe', 'Describe and plot the measurements'],
      ['fit', 'Check a normal or log-normal distribution model'],
      ['compare', 'Compare two complete distributions'],
      ['location', 'Compare group means or medians']
    ] },
    { id: 'data', prompt: 'What do the table values represent?', help: 'Use individual observations. Distribution comparisons preserve ties; normal/log-normal checks still need continuous measurements.', options: [
      ['continuous', 'Individual continuous measurements (possibly rounded)'],
      ['discrete', 'Individual numeric counts or ordered categories'],
      ['summarized', 'Bin counts, frequencies, or other summaries'],
      ['unknown', 'I am not sure']
    ] },
    { id: 'design', prompt: 'How were the observations collected?', options: [
      ['independent', 'Independent observations within each series, and independent groups'],
      ['paired', 'Independent subjects, with one measurement per subject in each paired series'],
      ['dependent', 'Repeated or clustered observations within a series'],
      ['unknown', 'I am not sure']
    ] },
    { id: 'model', prompt: 'Which model do you want to check?', options: [
      ['normal', 'Normal'],
      ['lognormal', 'Log-normal (strictly positive measurements)'],
      ['compare', 'Compare normal and log-normal fits using AICc']
    ] }
  ].map(question => Object.freeze({ ...question, options: Object.freeze(question.options.map(option => Object.freeze(option))) })));

  function createDefaultHistAdvisorState(source = {}){
    const answers = {};
    HIST_ADVISOR_QUESTIONS.forEach(question => {
      const value = source?.answers?.[question.id];
      if(question.options.some(option => option[0] === value)){ answers[question.id] = value; }
    });
    return { open: source?.open === true, answers };
  }

  // This compact, plain-data context uses the same unbinned, included source as
  // the renderer. No fitted results or p-values select an analysis branch.
  function buildHistAdvisorContext(series = []){
    const seenInSeries = new Map();
    let hasTies = false;
    const summaries = [];
    for(const entry of series){
      let n = 0;
      let withinSeriesTies = false;
      let min = Infinity;
      let max = -Infinity;
      for(const value of entry.values || []){
        if(!Number.isFinite(value)){ continue; }
        n += 1;
        min = Math.min(min, value);
        max = Math.max(max, value);
        const previousSeries = seenInSeries.get(value);
        if(previousSeries !== undefined){ hasTies = true; }
        if(previousSeries === summaries.length){ withinSeriesTies = true; }
        seenInSeries.set(value, summaries.length);
      }
      if(n){ summaries.push({ n, min, max, hasTies: withinSeriesTies }); }
    }
    return { series: summaries, hasTies };
  }

  function readHistAdvisorContext(session){
    if(!isHistSessionActiveForModuleState(session) || !session.managers.hot){ return { series: [], hasTies: false }; }
    const view = resolveHistViewContext(session.managers.hot);
    return buildHistAdvisorContext(collectHistSeries({ matrix: dataViewsApi.readAnalysisSourceMatrix(view) }));
  }

  function computeHistAdvisorRecommendation(answers, context = {}){
    const a = createDefaultHistAdvisorState({ answers }).answers;
    const series = Array.isArray(context.series) ? context.series : [];
    const result = { ready: false, summary: '', warnings: [], settings: null };
    const stop = summary => ({ ...result, summary });
    if(!a.goal){ return stop('Choose an analysis goal to receive guidance.'); }
    if(a.goal === 'location'){
      return stop('Use Distribution Charts to compare means or medians. Choose its independent-group or paired/repeated design to match your study; Histogram compares complete distributions.');
    }
    if(!series.length){ return stop('Add at least one column of individual numeric measurements. Empty and excluded observations are not analyzed.'); }
    if(a.goal === 'describe'){
      return { ...result, ready: true, summary: 'Suggested: descriptive statistics only, with fit diagnostics and distribution comparison off.', settings: { diagnosticsMode: 'off', comparisonMode: 'off' } };
    }
    if(a.data === 'summarized'){
      return stop('Use individual observations for these tests. Bin counts and frequencies must not be treated as repeated raw measurements. Generated frequency views are analyzed through their original source data.');
    }
    if(a.goal === 'compare'){
      if(!['continuous', 'discrete'].includes(a.data)){
        return stop('Confirm that the columns contain individual ordered numeric observations.');
      }
      if(a.design === 'dependent'){
        return stop('This comparison assumes independent observations and does not account for repeated or clustered data. Use a method that preserves that dependence.');
      }
      if(a.design === 'paired'){
        return stop('The independent-sample KS comparison does not account for pairing. Use a paired method that preserves subject links; Distribution Charts supports paired mean or rank comparisons.');
      }
      if(a.design !== 'independent'){
        return stop('Confirm that observations and groups are independent. The table cannot establish this.');
      }
      if(series.length !== 2){ return stop(`The two-sample Kolmogorov–Smirnov test requires exactly two non-empty included series; currently ${series.length} are available.`); }
      if(series.some(entry => entry.n < 2)){
        return stop('Each series needs at least two finite observations for a distribution comparison.');
      }
      result.ready = true;
      result.settings = { diagnosticsMode: 'off', comparisonMode: 'ks' };
      result.summary = 'Suggested: two-sample Kolmogorov–Smirnov to compare the complete ordered distributions. Exact or Monte Carlo permutation calibration preserves ties.';
      result.warnings.push('A non-significant result does not establish equivalence. This is not a dedicated test of means or medians.');
      result.warnings.push('Permutation inference assumes independent observations and exchangeable group labels under the equal-distribution null; it does not adjust for covariates or establish causation.');
      if(context.hasTies === true || series.some(entry => entry.hasTies)){
        result.warnings.push('Tied values are present. Permutation calibration preserves the observed ties; if they reflect rounding, the test compares distributions at the recorded precision.');
      }
      return result;
    }
    if(a.data === 'discrete'){
      return stop('Normal/log-normal model checks require continuous measurements. For ordered numeric counts or categories, use a method designed for discrete data.');
    }
    if(a.data !== 'continuous'){ return stop('Confirm that the source columns contain individual continuous measurements.'); }
    if(a.design === 'dependent'){
      return stop('These model checks do not account for repeated or clustered observations within a series. Use a method that preserves that dependence.');
    }
    if(!['independent', 'paired'].includes(a.design)){ return stop('Confirm independence from your study design. The table cannot establish it.'); }
    if(!a.model){ return stop('Choose the distribution model you want to check.'); }
    if(series.some(entry => entry.n < 2 || !(entry.max > entry.min))){
      return stop('Each included series needs at least two finite, non-constant measurements to estimate these distribution models.');
    }
    if(a.model !== 'normal' && series.some(entry => !(entry.min > 0))){
      return stop('Log-normal fitting and the normal/log-normal comparison require every included observation to be strictly positive. Do not discard zero or negative values to force a fit; choose Normal only if scientifically appropriate.');
    }
    if(a.model === 'compare' && series.some(entry => entry.n <= 3)){
      return stop('Normal/log-normal AICc comparison needs more than three observations per series for these two-parameter models. Choose a single model or add observations.');
    }
    result.ready = true;
    result.settings = { diagnosticsMode: { normal: 'normal-fit', lognormal: 'lognormal-fit', compare: 'normal-vs-lognormal' }[a.model], comparisonMode: 'off' };
    result.summary = a.model === 'compare'
      ? 'Suggested: normal and log-normal model comparison using AICc, with fitted-normal KS and Anderson–Darling diagnostics.'
      : `Suggested: fitted-${a.model === 'normal' ? 'normal' : 'log-normal'} KS and Anderson–Darling model diagnostics.`;
    // Fitted-parameter calibration: https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.goodness_of_fit.html
    result.warnings.push('Model-check p-values are diagnostics, not an automatic selector for later parametric or rank-based tests. A non-significant result does not prove the model is correct.');
    result.warnings.push('Bootstrap goodness-of-fit p-values use 5,000 simulations by default (minimum p ≈ 0.0002); the report shows their estimated Monte Carlo standard error.');
    if(a.design === 'paired'){ result.warnings.push('These are separate model checks for each series. A paired analysis may require checking within-pair differences instead.'); }
    if(a.model === 'compare'){ result.warnings.push('Lower AICc expresses relative support among these candidates; it does not establish that either model is adequate.'); }
    if(series.some(entry => entry.hasTies)){ result.warnings.push('Ties or measurement rounding can affect continuous-model diagnostic calibration. Interpret these p-values cautiously.'); }
    return result;
  }

  function renderHistStatsAdvisor(session){
    if(!session || !isHistSessionActiveForModuleState(session)){ return; }
    const host = getHistNodeById('histStatsAdvisor', session.tabId);
    if(!host){ return; }
    const advisor = session.advisor;
    const view = Shared.statsAdvisor.begin({
      host, component:'hist', tabId:session.tabId, advisor,
      getAdvisor:() => session.advisor,
      isActive:() => isHistSessionActiveForModuleState(session)
    });
    const current = view.isCurrent;
    const container = document.createElement('div');
    container.className = 'stats-advisor';
    container.dataset.open = advisor.open ? '1' : '0';
    const header = document.createElement('div');
    header.className = 'stats-advisor__header';
    const title = host.querySelector('#histStatsSettingsTitle');
    header.appendChild(title);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'stats-advisor__toggle';
    toggle.dataset.advisorFocus = 'toggle';
    toggle.textContent = 'Help me choose';
    toggle.setAttribute('aria-expanded', String(advisor.open));
    const bodyId = `hist-advisor-body-${session.tabId}`;
    toggle.setAttribute('aria-controls', bodyId);
    toggle.addEventListener('click', () => {
      if(!current()){ return; }
      advisor.open = !advisor.open;
      renderHistStatsAdvisor(session);
      persistHistOwnerState(null, session, 'hist-advisor-toggle');
    });
    header.appendChild(toggle);
    container.appendChild(header);
    const body = document.createElement('div');
    body.id = bodyId;
    body.className = 'stats-advisor__questions';
    body.setAttribute('role', 'region');
    body.setAttribute('aria-label', 'Statistics advisor');
    body.hidden = !advisor.open;
    if(advisor.open){
      const context = readHistAdvisorContext(session);
      const count = document.createElement('p');
      count.className = 'stats-advisor__hint';
      count.textContent = `${context.series.length} non-empty included series. Recommendations use the unbinned source observations.`;
      body.appendChild(count);
      HIST_ADVISOR_QUESTIONS.forEach(question => {
        const analyticalGoal = ['fit', 'compare'].includes(advisor.answers.goal);
        if(question.id !== 'goal' && !analyticalGoal){ return; }
        if(question.id === 'model' && advisor.answers.goal !== 'fit'){ return; }
        const fieldset = document.createElement('fieldset');
        fieldset.className = 'stats-advisor__question';
        const legend = document.createElement('legend');
        legend.textContent = question.prompt;
        fieldset.appendChild(legend);
        if(question.help){
          const help = document.createElement('p');
          help.className = 'stats-advisor__hint';
          help.textContent = question.help;
          fieldset.appendChild(help);
        }
        question.options.forEach(([value, label]) => {
          const wrap = document.createElement('label');
          wrap.className = 'stats-advisor__option';
          const input = document.createElement('input');
          input.type = 'radio';
          input.name = `hist-advisor-${session.tabId}-${question.id}`;
          input.value = value;
          input.checked = advisor.answers[question.id] === value;
          input.dataset.advisorFocus = question.id;
          input.dataset.advisorQuestion = question.id;
          input.addEventListener('change', () => {
            if(!current() || !input.checked){ return; }
            advisor.answers[question.id] = value;
            renderHistStatsAdvisor(session);
            persistHistOwnerState(null, session, 'hist-advisor-answer');
          });
          wrap.append(input, document.createTextNode(label));
          fieldset.appendChild(wrap);
        });
        body.appendChild(fieldset);
      });
      const recommendation = computeHistAdvisorRecommendation(advisor.answers, context);
      const summary = document.createElement('div');
      summary.className = 'stats-advisor__summary';
      summary.id = `${bodyId}-recommendation`;
      summary.setAttribute('role', 'status');
      const line = document.createElement('div');
      line.className = 'stats-advisor__summary-line';
      line.textContent = recommendation.summary;
      summary.appendChild(line);
      if(recommendation.warnings.length){
        const list = document.createElement('ul');
        list.className = 'stats-advisor__rationale';
        recommendation.warnings.forEach(warning => {
          const item = document.createElement('li');
          item.textContent = warning;
          list.appendChild(item);
        });
        summary.appendChild(list);
      }
      body.appendChild(summary);
      const actions = document.createElement('div');
      actions.className = 'stats-advisor__actions';
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.dataset.undoIgnore = '1';
      apply.dataset.sessionIgnoreDirty = '1';
      apply.textContent = 'Apply recommendation';
      apply.dataset.advisorFocus = 'apply';
      apply.setAttribute('aria-describedby', summary.id);
      apply.disabled = !recommendation.ready;
      apply.addEventListener('click', () => {
        view.apply({
          readContext:() => readHistAdvisorContext(session),
          decide:computeHistAdvisorRecommendation,
          refresh:() => renderHistStatsAdvisor(session),
          commit:next => commitHistScientificSettings(session,next.settings,'hist-advisor-apply')
        });
      });
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = 'Reset answers';
      reset.dataset.advisorFocus = 'reset';
      reset.addEventListener('click', () => {
        if(!current()){ return; }
        advisor.answers = {};
        renderHistStatsAdvisor(session);
        persistHistOwnerState(null, session, 'hist-advisor-reset');
      });
      actions.append(apply, reset);
      body.appendChild(actions);
    }
    container.appendChild(body);
    host.replaceChildren(container);
    view.finish(container);
  }

  function createDefaultHistStatsSettings(){
    return {
      diagnosticsMode: 'off',
      comparisonMode: 'off'
    };
  }
  function createDefaultHistRuntimeControls(){
    return {
      bins: '10',
      showGrid: false,
      showFrame: false,
      showStatsSummary: false,
      logY: false,
      xMin: '',
      xMax: '',
      yMax: '',
      legendLayout: null,
      fontSize: '12'
    };
  }

  function normalizeHistRuntimeControls(source = {}){
    const defaults = createDefaultHistRuntimeControls();
    const src = source && typeof source === 'object' ? source : {};
    return {
      bins: src.bins != null ? String(src.bins) : defaults.bins,
      showGrid: !!src.showGrid,
      showFrame: !!src.showFrame,
      axisPresentation2d: Shared.cartesianAxisPresentation.fromControls(src),
      showStatsSummary: !!src.showStatsSummary,
      logY: !!src.logY,
      xMin: src.xMin != null ? String(src.xMin) : defaults.xMin,
      xMax: src.xMax != null ? String(src.xMax) : defaults.xMax,
      yMax: src.yMax != null ? String(src.yMax) : defaults.yMax,
      fontSize: src.fontSize != null ? String(src.fontSize) : defaults.fontSize,
      legendLayout: chartStyle.normalizeLegendLayout(src.legendLayout)
    };
  }

  function getHistAxisPresentationHost(){
    return getHistNodeById('histShowFrame')?.closest('fieldset')?.querySelector('[data-cartesian-axis-presentation-host="hist"]') || null;
  }

  function setHistRuntimeControl(key, value){
    const current = normalizeHistRuntimeControls(state.runtimeControls || {});
    current[key] = value;
    state.runtimeControls = normalizeHistRuntimeControls(current);
    return state.runtimeControls;
  }

  function syncHistRuntimeControlsFromDom(){
    const current = normalizeHistRuntimeControls(state.runtimeControls || {});
    const bins = getHistNodeById('histBins');
    const showGrid = getHistNodeById('histShowGrid');
    const showFrame = getHistNodeById('histShowFrame');
    const showStatsSummary = getHistNodeById('histShowStatsSummary');
    const logY = getHistNodeById('histLogY');
    const xMin = getHistNodeById('histXMin');
    const xMax = getHistNodeById('histXMax');
    const yMax = getHistNodeById('histYMax');
    const fontSize = getHistNodeById('histFontSize');
    state.runtimeControls = normalizeHistRuntimeControls({
      ...current,
      bins: bins ? bins.value : current.bins,
      showGrid: showGrid ? !!showGrid.checked : current.showGrid,
      showFrame: showFrame ? !!showFrame.checked : current.showFrame,
      showStatsSummary: showStatsSummary ? !!showStatsSummary.checked : current.showStatsSummary,
      logY: logY ? !!logY.checked : current.logY,
      xMin: xMin ? xMin.value : current.xMin,
      xMax: xMax ? xMax.value : current.xMax,
      yMax: yMax ? yMax.value : current.yMax,
      fontSize: fontSize ? fontSize.value : current.fontSize
    });
    return state.runtimeControls;
  }


  function sanitizeHistDiagnosticsMode(value){
    return value === 'off' || value === 'normal-fit' || value === 'lognormal-fit'
      ? value
      : 'normal-vs-lognormal';
  }

  function sanitizeHistComparisonMode(value){
    return value === 'off' || value === 'none' ? 'off' : 'ks';
  }

  function mergeDistributionSelections(current, options){
    const merged = { ...current };
    options.forEach(opt => {
      if(!(opt.key in merged)){
        merged[opt.key] = false;
      }
    });
    return merged;
  }

  function getDistributionOptions(){
    const statsHelpers = Shared.stats || {};
    if(typeof statsHelpers.listContinuousDistributions === 'function'){
      try{
        const list = statsHelpers.listContinuousDistributions();
        if(Array.isArray(list) && list.length){
          return list.map((entry, index) => ({
            key: entry.key,
            label: entry.label || entry.key,
            color: entry.color || DEFAULT_DISTRIBUTION_COLORS[index % DEFAULT_DISTRIBUTION_COLORS.length]
          }));
        }
      }catch(err){
        console.warn('hist distribution list error', err);
      }
    }
    return [
      { key: 'normal', label: 'Normal', color: DEFAULT_DISTRIBUTION_COLORS[0] },
      { key: 'lognormal', label: 'Log-normal', color: DEFAULT_DISTRIBUTION_COLORS[1] },
      { key: 'exponential', label: 'Exponential', color: DEFAULT_DISTRIBUTION_COLORS[2] }
    ];
  }

  function sanitizeDistributionOptionEntry(entry, index, fallback){
    const source = entry && typeof entry === 'object' ? entry : {};
    const fallbackOption = fallback && typeof fallback === 'object' ? fallback : {};
    const fallbackKey = fallbackOption.key || `dist-${index + 1}`;
    const key = (source.key == null ? fallbackKey : String(source.key)).trim() || fallbackKey;
    const label = (source.label == null ? (fallbackOption.label || key) : String(source.label)).trim() || (fallbackOption.label || key);
    const fallbackColor = fallbackOption.color || DEFAULT_DISTRIBUTION_COLORS[index % DEFAULT_DISTRIBUTION_COLORS.length];
    const color = (typeof source.color === 'string' && source.color.trim()) ? source.color.trim() : fallbackColor;
    const strokeWidthRaw = Number(source.strokeWidth);
    const strokeWidth = Number.isFinite(strokeWidthRaw) && strokeWidthRaw > 0
      ? strokeWidthRaw
      : (Number.isFinite(Number(fallbackOption.strokeWidth)) && Number(fallbackOption.strokeWidth) > 0 ? Number(fallbackOption.strokeWidth) : undefined);
    const pattern = sanitizeHistOverlayPattern(source.pattern || fallbackOption.pattern || 'solid');
    const alphaRaw = Number(source.alpha);
    const alpha = Number.isFinite(alphaRaw)
      ? Math.max(0, Math.min(1, alphaRaw))
      : (Number.isFinite(Number(fallbackOption.alpha)) ? Math.max(0, Math.min(1, Number(fallbackOption.alpha))) : undefined);
    const out = { key, label, color };
    if(Number.isFinite(strokeWidth) && strokeWidth > 0){
      out.strokeWidth = strokeWidth;
    }
    if(pattern){
      out.pattern = pattern;
    }
    if(Number.isFinite(alpha)){
      out.alpha = alpha;
    }
    return out;
  }

  function mergeDistributionOptions(baseOptions, configured){
    const defaults = Array.isArray(baseOptions) ? baseOptions : [];
    const incoming = Array.isArray(configured) ? configured : [];
    const byKey = {};
    defaults.forEach((entry, index) => {
      const normalized = sanitizeDistributionOptionEntry(entry, index, entry);
      byKey[normalized.key] = normalized;
    });
    incoming.forEach((entry, index) => {
      const fallback = byKey[String(entry?.key || '').trim()] || defaults[index] || {};
      const normalized = sanitizeDistributionOptionEntry(entry, index, fallback);
      byKey[normalized.key] = Object.assign({}, fallback, normalized);
    });
    return Object.keys(byKey).map((key, index) => sanitizeDistributionOptionEntry(byKey[key], index, byKey[key]));
  }

  function getActiveDistributionKeys(){
    const selections = state.distributionSettings?.selections || {};
    return Object.keys(selections).filter(key => selections[key]);
  }

  const HIST_PLOT_MODE_HISTOGRAM = 'histogram';
  const HIST_PLOT_MODE_DENSITY = 'density';
  const HIST_SERIES_DISPLAY_OVERLAY = 'overlay';
  const HIST_SERIES_DISPLAY_PANELS = 'panels';
  const HIST_PANEL_ARRANGEMENT = Object.freeze({
    auto: 'auto',
    horizontal: 'horizontal',
    vertical: 'vertical',
    grid: 'grid'
  });
  const {
    HIST_FREQUENCY_TABLE_TRANSFORM,
    HIST_FREQUENCY_CREATE_MODE,
    HIST_FREQUENCY_TABULATE_MODE,
    HIST_BINNING_MODE,
    sanitizeHistFrequencyCreateMode,
    sanitizeHistFrequencyTabulateMode,
    sanitizeHistBinningMode,
    sanitizeOptionalFinite,
    sanitizePositiveFinite,
    createDefaultHistFrequencySettings,
    sanitizeHistFrequencySettings,
    getHistFrequencyMetricLabel: getHistFrequencyDefaultYLabel,
    convertHistCountToDisplay,
    computeHistAutoBinWidth,
    collectHistSeries: collectHistIncludedSeries,
    collectHistSeriesCooperatively: collectHistIncludedSeriesCooperatively,
    getHistObservationExtent,
    buildHistFrequencyModel,
    buildHistFrequencyTableViewData,
    buildHistFrequencyTableSummary,
    buildHistFrequencyTransformSpec,
    buildHistFrequencyTableViewTitle
  } = Shared.histFrequencyModel || (typeof require === 'function' ? require('../shared/histFrequencyModel.js') : null);
  const HIST_LOAD_SOURCE_DATA_VIEW_SWITCH = 'hist-data-view-switch';
  const HIST_LOAD_SOURCE_FREQUENCY_SYNC = 'hist-frequency-view-sync';
  const HIST_LOAD_SOURCE_FREQUENCY_TAB_ACTIVATE = 'hist-frequency-tab-activate';

  function normalizeHistPlotMode(value){
    return String(value || '').toLowerCase() === HIST_PLOT_MODE_DENSITY
      ? HIST_PLOT_MODE_DENSITY
      : HIST_PLOT_MODE_HISTOGRAM;
  }

  function sanitizeHistSeriesDisplay(value){
    return String(value || '').trim().toLowerCase() === HIST_SERIES_DISPLAY_PANELS
      ? HIST_SERIES_DISPLAY_PANELS
      : HIST_SERIES_DISPLAY_OVERLAY;
  }

  function sanitizeHistPanelArrangement(value){
    const normalized = String(value || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(HIST_PANEL_ARRANGEMENT, normalized)
      ? HIST_PANEL_ARRANGEMENT[normalized]
      : HIST_PANEL_ARRANGEMENT.auto;
  }

  function createDefaultHistSeriesLayout(){
    return {
      display: HIST_SERIES_DISPLAY_OVERLAY,
      arrangement: HIST_PANEL_ARRANGEMENT.auto,
      sharedY: true
    };
  }

  function normalizeHistBars(input){
    if(!['centers','rows'].includes(input?.basis)) return null;
    const percent = value => Number.isFinite(value) && value >= 0
      && value <= Shared.cartesianLayout.categoricalGroupSpacing.limits.adjacentGapPercent
      ? value : Shared.cartesianLayout.categoricalGroupSpacing.defaultAdjacentGapPercent;
    return { basis: input.basis, gap: percent(input.gap), ends: percent(input.ends),
      legend: typeof input.legend === 'string' ? input.legend.trim() : '' };
  }

  function activeHistBars(settings){
    return settings.plotMode === HIST_PLOT_MODE_DENSITY ? null : settings.seriesLayout?.bars;
  }

  function projectHistBarControls(owner){
    const bars = activeHistBars(state);
    const density = state.plotMode === HIST_PLOT_MODE_DENSITY;
    const byId = id => getHistNodeById(id, owner?.tabId);
    const basis = byId('histBarBasis');
    if(!basis) return;
    byId('histBarLayoutRow').hidden = density;
    basis.value = bars?.basis || 'intervals';
    byId('histBarSpacingRow').hidden = !bars;
    byId('histBarLegendRow').hidden = !bars || owner?.cache.legendSeriesCount !== 1
      || isHistPanelDisplayActive() || !histLegendChecked(state, 1);
    byId('histBarGap').value = bars?.gap ?? '';
    byId('histBarEnds').value = bars?.ends ?? '';
    byId('histBarLegend').value = bars?.legend || '';
    byId('histXMin').closest('.axis-row').hidden = !!bars;
    byId('histShowPdf').closest('fieldset').hidden = !!bars;
    const bins = byId('histBinsFieldset');
    bins.hidden = density || bars?.basis === 'rows';
    bins.setAttribute('aria-hidden', String(bins.hidden));
  }

  function bindHistBarControls(){
    for(const [id,key] of [['histBarBasis','basis'],['histBarGap','gap'],['histBarEnds','ends'],['histBarLegend','legend']]){
      const input = getHistNodeById(id);
      input.dataset.undoIgnore = '1';
      input.addEventListener('change', event => runHistEventOwnerCallback(event,'hist-bar-layout',({session})=>{
        const current = activeHistBars(session.state);
        const value = input.type === 'number' ? input.valueAsNumber : input.value;
        if(!input.validity.valid || (input.type === 'number' && !Number.isFinite(value))){
          projectHistBarControls(session);
          return;
        }
        const next = normalizeHistBars({ ...current, [key]: value });
        const fields = bars => ({ seriesLayout: bars ? { bars } : {} });
        const accepted = commitHistPresentation(session, 'bar-layout', {
          read: () => normalizeHistBars(session.state.seriesLayout.bars), next,
          selectConfig: config => fields(normalizeHistBars(config.seriesLayout?.bars)),
          configChange: fields(next),
          project(bars){
            session.state.seriesLayout = sanitizeHistSeriesLayout({ ...session.state.seriesLayout, bars });
            if(isHistSessionActiveForModuleState(session)){
              state.seriesLayout = sanitizeHistSeriesLayout(session.state.seriesLayout);
              projectHistBarControls(session);
            }
          }
        });
        if(!accepted) projectHistBarControls(session);
      }));
    }
  }

  function sanitizeHistSeriesLayout(source = {}){
    const defaults = createDefaultHistSeriesLayout();
    const candidate = source && typeof source === 'object' ? source : {};
    const bars = normalizeHistBars(candidate.bars);
    return {
      display: sanitizeHistSeriesDisplay(candidate.display ?? candidate.mode),
      arrangement: sanitizeHistPanelArrangement(candidate.arrangement ?? candidate.direction),
      sharedY: candidate.sharedY !== undefined ? !!candidate.sharedY : defaults.sharedY,
      ...(bars ? { bars } : {})
    };
  }

  function isHistPanelDisplayActive(seriesLayout = state.seriesLayout){
    return sanitizeHistSeriesLayout(seriesLayout).display === HIST_SERIES_DISPLAY_PANELS;
  }

  function getHistDefaultTitle(mode){
    return normalizeHistPlotMode(mode) === HIST_PLOT_MODE_DENSITY ? 'Density plot' : 'Histogram';
  }

  function getHistDefaultYLabel(mode, frequencySettings = null){
    return normalizeHistPlotMode(mode) === HIST_PLOT_MODE_DENSITY
      ? 'Density'
      : getHistFrequencyDefaultYLabel(frequencySettings || createDefaultHistFrequencySettings());
  }

  function getHistGraphLabel(mode){
    return normalizeHistPlotMode(mode) === HIST_PLOT_MODE_DENSITY ? 'Density plot' : 'Histogram';
  }

  const HIST_DEFAULT_FILL = '#0000ff';
  const HIST_DEFAULT_BORDER = '#000000';
  const HIST_DEFAULT_BORDER_WIDTH = 1;
  const HIST_RENDER_GEOMETRY_VERSION = 4;
  const HIST_DEFAULT_MULTI_SERIES_TRACE_OPACITY = 0.65;
  const HIST_DEFAULT_DENSITY_FILL_OPACITY = 0.18;
  const HIST_DEFAULT_DENSITY_SAMPLE_COUNT = 240;

  function normalizeHistTraceOpacity(value, fallback = null){
    if(value == null || value === ''){
      return fallback;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback;
  }

  function normalizeHistSeriesOpacities(value){
    if(!value || typeof value !== 'object' || Array.isArray(value)){
      return {};
    }
    return Object.entries(value).reduce((result, [seriesKey, opacity]) => {
      const key = String(seriesKey || '').trim();
      const normalized = normalizeHistTraceOpacity(opacity);
      if(key && normalized != null){
        result[key] = normalized;
      }
      return result;
    }, {});
  }

  function normalizeHistSeriesBorderWidths(value){
    if(!value || typeof value !== 'object' || Array.isArray(value)){
      return {};
    }
    return Object.entries(value).reduce((result, [seriesKey, width]) => {
      const key = String(seriesKey || '').trim();
      const numeric = Number(width);
      if(key && Number.isFinite(numeric) && numeric >= 0){
        result[key] = numeric;
      }
      return result;
    }, {});
  }


  function createDefaultHistModuleState(){
    return {
      hot: null,
      scheduleDraw: null,
      fileName: 'histogram.graph',
      plotMode: HIST_PLOT_MODE_HISTOGRAM,
      seriesLayout: createDefaultHistSeriesLayout(),
      titleText: getHistDefaultTitle(HIST_PLOT_MODE_HISTOGRAM),
      titleAuto: true,
      xLabelText: 'Value',
      yLabelText: getHistDefaultYLabel(HIST_PLOT_MODE_HISTOGRAM),
      yLabelAuto: true,
      showLegend: true,
      legendUserOverride: false,
      seriesColors: {},
      fillPatterns: {},
      barFillPattern: 'solid',
      patternColors: {},
      barPatternColor: '#000000',
      densityLineColors: {},
      traceOpacity: null,
      seriesOpacities: {},
      barFill: HIST_DEFAULT_FILL,
      barBorder: HIST_DEFAULT_BORDER,
      barBorderWidth: HIST_DEFAULT_BORDER_WIDTH,
      seriesBorderWidths: {},
      svgBox: null,
      layout: null,
      minSvgWidth: 0,
      autoDrawEnabled: true,
      autoDrawReason: null,
      autoDrawLockedByThreshold: false,
      drawPending: false,
      lastDataShape: { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: null,
      axisSettings: createDefaultAxisSettings(),
      gridStyle: null,
      frequencySettings: createDefaultHistFrequencySettings(),
      distributionSettings: createDefaultDistributionSettings(),
      distributionOptions: [],
      statsSettings: createDefaultHistStatsSettings(),
      lastStatsPanelModel: { resultsModel: null, reportModel: null },
      runtimeControls: createDefaultHistRuntimeControls(),
      notes: {
        text: '',
        open: false,
        control: null
      },
      labelPositions: {
        title: null,
        xLabel: null,
        yLabel: null,
        legend: null,
        stats: null
      },
      root: null
    };
  }

  let state = createDefaultHistModuleState();


  const histSessionsByTabId = new Map();
  // Transient visible-DOM projection bridge. Durable state belongs to the owner session map.
  let projectedHistSession = null;

  // Compatibility bridge: visible-DOM projection tab id. Delete after every projection entrypoint receives explicit owner tab metadata.
  function getHistProjectionTabId(){
    return Shared.componentLifecycle?.resolveProjectionTabId?.(hist, projectedHistSession) || String(hist.__boundTabId || projectedHistSession?.tabId || '').trim();
  }

  function getHistProjectionSession(meta = {}, options = {}){
    const tabId = getHistProjectionTabId();
    if(!tabId){ return null; }
    return getHistSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'hist-projection-session' }, { create: options.create !== false });
  }

  function normalizeHistSessionTabId(tabLike = null, meta = {}){
    const direct = typeof tabLike === 'string' || typeof tabLike === 'number' ? tabLike : null;
    const objectTabId = tabLike && typeof tabLike === 'object'
      ? (tabLike.id || tabLike.tabId || tabLike.workspaceTabId || null)
      : null;
    const resolved = direct
      || objectTabId
      || meta?.tabId
      || meta?.workspaceTabId
      || meta?.tab?.id
      || meta?.__workspaceSessionMeta?.tabId
      || Shared.workspaceTabs?.getActiveSessionInfo?.('hist')?.tabId
      || getHistProjectionTabId()
      || '';
    return String(resolved || '').trim();
  }

  function createDefaultHistStatsPanelModel(source = {}){
    return normalizeHistStatsPanelModel(source || {});
  }

  function createDefaultHistLabelsState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      title: src.title != null ? String(src.title) : getHistDefaultTitle(HIST_PLOT_MODE_HISTOGRAM),
      titleAuto: Object.prototype.hasOwnProperty.call(src, 'titleAuto') ? !!src.titleAuto : true,
      x: src.x != null ? String(src.x) : 'Value',
      y: src.y != null ? String(src.y) : getHistDefaultYLabel(HIST_PLOT_MODE_HISTOGRAM),
      yAuto: Object.prototype.hasOwnProperty.call(src, 'yAuto') ? !!src.yAuto : true,
      positions: normalizeHistLabelPositions(src.positions)
    };
  }

  function createDefaultHistColorState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      series: cloneSimple(src.series) || {},
      fillPatterns: cloneSimple(src.fillPatterns) || {},
      fillPattern: Shared.fillPatterns?.normalize(src.fillPattern) || 'solid',
      patternColors: cloneSimple(src.patternColors) || {},
      patternColor: typeof src.patternColor === 'string' ? src.patternColor : '#000000',
      densityLines: cloneSimple(src.densityLines) || {},
      traceOpacity: normalizeHistTraceOpacity(src.traceOpacity),
      seriesOpacities: normalizeHistSeriesOpacities(src.seriesOpacities),
      seriesBorderWidths: normalizeHistSeriesBorderWidths(src.seriesBorderWidths),
      fill: typeof src.fill === 'string' && src.fill.trim() ? src.fill : HIST_DEFAULT_FILL,
      border: typeof src.border === 'string' && src.border.trim() ? src.border : HIST_DEFAULT_BORDER,
      borderWidth: Number.isFinite(Number(src.borderWidth)) ? Number(src.borderWidth) : HIST_DEFAULT_BORDER_WIDTH
    };
  }

  function createDefaultHistAutoDrawState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      autoDrawEnabled: Object.prototype.hasOwnProperty.call(src, 'autoDrawEnabled') ? !!src.autoDrawEnabled : true,
      autoDrawReason: src.autoDrawReason || null,
      autoDrawLockedByThreshold: !!src.autoDrawLockedByThreshold,
      drawPending: false,
      lastDataShape: cloneSimple(src.lastDataShape) || { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: cloneSimple(src.lastAutoDrawEvaluation) || null
    };
  }

  function createDefaultHistNotesState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      text: src.text == null ? '' : String(src.text),
      open: !!src.open
    };
  }

  function createDefaultHistDurableState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    const labelsSource = src.labels && typeof src.labels === 'object'
      ? src.labels
      : {
          title: src.titleText,
          titleAuto: src.titleAuto,
          x: src.xLabelText,
          y: src.yLabelText,
          yAuto: src.yLabelAuto,
          positions: src.labelPositions
        };
    const colorSource = src.colors && typeof src.colors === 'object'
      ? src.colors
      : {
          series: src.seriesColors,
          fillPatterns: src.fillPatterns,
          fillPattern: src.fillPattern ?? src.barFillPattern,
          patternColors: src.patternColors,
          patternColor: src.patternColor ?? src.barPatternColor,
          densityLines: src.densityLineColors,
          traceOpacity: src.traceOpacity,
          seriesOpacities: src.seriesOpacities,
          seriesBorderWidths: src.seriesBorderWidths,
          fill: src.barFill,
          border: src.barBorder,
          borderWidth: src.barBorderWidth
        };
    const autoDrawSource = src.autoDraw && typeof src.autoDraw === 'object'
      ? src.autoDraw
      : src;
    return {
      plotMode: normalizeHistPlotMode(src.plotMode),
      seriesLayout: sanitizeHistSeriesLayout(src.seriesLayout || src.histogramLayout || src.panelLayout || {}),
      labels: createDefaultHistLabelsState(labelsSource),
      ...histLegendIntent(src),
      colors: createDefaultHistColorState(colorSource),
      axisSettings: cloneSimple(src.axisSettings || src.axis) || createDefaultAxisSettings(),
      gridStyle: cloneSimple(src.gridStyle) || null,
      frequencySettings: sanitizeHistFrequencySettings(src.frequencySettings || src.frequency || {}),
      distributionSettings: {
        ...createDefaultDistributionSettings(),
        ...(cloneSimple(src.distributionSettings || src.distributions || {}) || {})
      },
      distributionOptions: Array.isArray(src.distributionOptions) ? cloneSimple(src.distributionOptions) || [] : [],
      statsSettings: {
        ...createDefaultHistStatsSettings(),
        ...(src.statsSettings && typeof src.statsSettings === 'object' ? cloneSimple(src.statsSettings) || {} : {})
      },
      statsPanelModel: createDefaultHistStatsPanelModel(src.statsPanel || src.statsPanelModel || src.stats || {}),
      runtimeControls: normalizeHistRuntimeControls(src.runtimeControls || src.controls || src.config || {}),
      autoDraw: createDefaultHistAutoDrawState(autoDrawSource),
      fileName: typeof src.fileName === 'string' && src.fileName.trim() ? src.fileName : 'histogram.graph',
      minSvgWidth: Number.isFinite(Number(src.minSvgWidth)) ? Number(src.minSvgWidth) : 0,
      labelPositions: normalizeHistLabelPositions(src.labelPositions || labelsSource.positions)
    };
  }

  function createDefaultHistResultsState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      statsPanelModel: createDefaultHistStatsPanelModel(src.statsPanelModel || src.statsPanel || src.stats || {}),
      analysisModel: normalizeHistStatsAnalysisModel(src.analysisModel || src.statsAnalysis || null)
    };
  }

  function normalizeHistStatsAnalysisModel(source){
    const src = source && typeof source === 'object' ? source : null;
    const signature = typeof src?.signature === 'string' && src.signature
      ? src.signature
      : (typeof src?.analysisSignature === 'string' ? src.analysisSignature : '');
    if(!signature){ return null; }
    const diagnosticsByKey = {};
    Object.entries(src.diagnosticsByKey || {}).forEach(([key, value]) => {
      const diagnostic = value && typeof value === 'object' ? value : {};
      diagnosticsByKey[key] = {
        available: diagnostic.available === true,
        gof: cloneSimple(diagnostic.gof) || null,
        message: diagnostic.message == null ? null : String(diagnostic.message)
      };
    });
    const modelComparisonByKey = {};
    const finiteOrNull = candidate => {
      if(candidate == null || (typeof candidate === 'string' && !candidate.trim())){ return null; }
      const numeric = typeof candidate === 'number' ? candidate : Number(candidate);
      return Number.isFinite(numeric) ? numeric : null;
    };
    Object.entries(src.modelComparisonByKey || {}).forEach(([key, value]) => {
      const comparison = value && typeof value === 'object' ? value : {};
      modelComparisonByKey[key] = {
        available: comparison.available === true,
        preferred: ['lognormal','normal','tie'].includes(comparison.preferred) ? comparison.preferred : null,
        normalAicc: finiteOrNull(comparison.normalAicc),
        lognormalAicc: finiteOrNull(comparison.lognormalAicc),
        deltaAicc: finiteOrNull(comparison.deltaAicc),
        message: comparison.message == null ? null : String(comparison.message)
      };
    });
    return {
      signature,
      diagnosticsMode: sanitizeHistDiagnosticsMode(src.diagnosticsMode),
      comparisonMode: sanitizeHistComparisonMode(src.comparisonMode),
      diagnosticsByKey,
      modelComparisonByKey,
      ksResult: cloneSimple(src.ksResult) || null
    };
  }

  function normalizeHistLabelPositions(value){
    const source = value && typeof value === 'object' ? (cloneSimple(value) || {}) : {};
    return { title: null, xLabel: null, yLabel: null, legend: null, stats: null, ...source };
  }

  function getHistLabelsState(session = null){
    const owner = ensureHistSessionOwnershipShape(session || getActiveHistSessionForState());
    if(owner?.state){
      owner.state.labels = createDefaultHistLabelsState(owner.state.labels || { positions: owner.state.labelPositions });
      owner.state.labelPositions = normalizeHistLabelPositions(owner.state.labels.positions || owner.state.labelPositions);
      return owner.state.labels;
    }
    return createDefaultHistLabelsState({
      title: state.titleText,
      titleAuto: state.titleAuto,
      x: state.xLabelText,
      y: state.yLabelText,
      yAuto: state.yLabelAuto,
      positions: state.labelPositions
    });
  }

  function patchHistLabelsState(session = null, patch = {}, meta = {}){
    const owner = ensureHistSessionOwnershipShape(session || getActiveHistSessionForState());
    const current = getHistLabelsState(owner);
    const nextLabels = createDefaultHistLabelsState({
      ...current,
      ...(patch || {}),
      positions: Object.prototype.hasOwnProperty.call(patch || {}, 'positions')
        ? normalizeHistLabelPositions(patch.positions)
        : normalizeHistLabelPositions(current.positions)
    });
    if(owner?.state){
      owner.state.labels = nextLabels;
      owner.state.labelPositions = normalizeHistLabelPositions(nextLabels.positions);
      owner.updatedAt = Date.now();
      histDebug('Debug: hist labels patched to owner session', {
        tabId: owner.tabId || null,
        reason: meta?.reason || null,
        patched: Object.keys(patch || {})
      });
    }
    if(!owner || isHistSessionActiveForModuleState(owner)){
      state.titleText = nextLabels.title;
      state.titleAuto = !!nextLabels.titleAuto;
      state.xLabelText = nextLabels.x;
      state.yLabelText = nextLabels.y;
      state.yLabelAuto = !!nextLabels.yAuto;
      state.labelPositions = normalizeHistLabelPositions(nextLabels.positions);
    }
    return nextLabels;
  }

  function patchHistLabelPosition(session = null, key, value, meta = {}){
    const current = normalizeHistLabelPositions(getHistLabelsState(session)?.positions || state.labelPositions);
    const nextPositions = normalizeHistLabelPositions({ ...current, [key]: value || null });
    return patchHistLabelsState(session, { positions: nextPositions }, meta);
  }

  function bindHistInlineTextInteraction(node, ownerSession = null, kind = ''){
    const owner = ensureHistSessionOwnershipShape(ownerSession || getActiveHistSessionForState());
    if(!node || !owner || typeof Shared.makeEditable !== 'function'){ return false; }
    const normalizedKind = kind === 'title' || kind === 'x' || kind === 'y' ? kind : '';
    if(!normalizedKind){ return false; }
    node.dataset.histInlineRole = normalizedKind;
    let editInitialValue = null;
    const plotMode = normalizeHistPlotMode(owner.state?.plotMode || state.plotMode);
    const frequencySettings = sanitizeHistFrequencySettings(owner.state?.frequencySettings || state.frequencySettings || {});
    const buildPatch = value => {
      const normalized = String(value ?? '').replace(/\r\n?/g, '\n');
      return normalizedKind === 'title'
        ? { title: normalized, titleAuto: normalized === getHistDefaultTitle(plotMode) }
        : normalizedKind === 'y'
          ? { y: normalized, yAuto: normalized === getHistDefaultYLabel(plotMode, frequencySettings) }
          : { x: normalized };
    };
    const writeDraft = value => {
      const normalized = String(value ?? '').replace(/\r\n?/g, '\n');
      patchHistLabelsState(owner, buildPatch(normalized), { reason: `hist-${normalizedKind}-label-draft` });
      if(normalizedKind === 'x'){
        const sourceColumn = Number(node.dataset.histSourceColumnIndex);
        const hot = owner.managers?.hot || null;
        if(Number.isInteger(sourceColumn) && sourceColumn >= 0 && hot?.setDataAtCell){
          hot.setDataAtCell([0, sourceColumn, normalized], 'hist-x-axis-inline-draft');
        }
      }
      Shared.textBlock?.markDraftModified?.(node, owner, 'hist', `hist-${normalizedKind}-label-draft`);
      return normalized;
    };
    const apply = value => {
      const normalized = String(value ?? '').replace(/\r\n?/g, '\n');
      patchHistLabelsState(owner, buildPatch(normalized), { reason: `hist-${normalizedKind}-label-edit` });
      if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized){ node.textContent = normalized; }
      if(normalizedKind === 'x'){
        const sourceColumn = Number(node.dataset.histSourceColumnIndex);
        const hot = owner.managers?.hot || null;
        if(Number.isInteger(sourceColumn) && sourceColumn >= 0 && hot?.setDataAtCell){
          try{ hot.setDataAtCell([0, sourceColumn, normalized], 'hist-x-axis-edit'); }
          catch(err){ console.error('hist x label header sync failed', err); }
        }
      }
      scheduleHistOwnerDraw(owner, { reason: `hist-${normalizedKind}-label-edit`, renderImpact: 'layout' });
      return true;
    };
    Shared.makeEditable(node, text => {
      const labels = getHistLabelsState(owner);
      const previous = editInitialValue != null ? editInitialValue : String(labels?.[normalizedKind] ?? '');
      const nextValue = String(text ?? '').replace(/\r\n?/g, '\n');
      if(previous === nextValue){ return; }
      apply(nextValue);
      const undoKey = normalizedKind === 'title' ? 'title' : `${normalizedKind}-label`;
      recordHistChange(`hist:${undoKey}`, previous, nextValue, apply);
    }, {
      getInitialValue: () => String(getHistLabelsState(owner)?.[normalizedKind] ?? ''),
      onEditCheckpoint: (currentValue, _target, reason) => {
        const nextValue = String(currentValue ?? '').replace(/\r\n?/g, '\n');
        if(reason === 'history-restore'){
          editInitialValue = nextValue;
          return true;
        }
        const labels = getHistLabelsState(owner);
        const previous = editInitialValue != null ? editInitialValue : String(labels?.[normalizedKind] ?? '');
        if(previous === nextValue) return false;
        const undoKey = normalizedKind === 'title' ? 'title' : `${normalizedKind}-label`;
        recordHistChange(`hist:${undoKey}`, previous, nextValue, apply);
        editInitialValue = nextValue;
        return true;
      },
      onEditStart: () => { editInitialValue = String(getHistLabelsState(owner)?.[normalizedKind] ?? ''); },
      onInput: writeDraft,
      onEditEnd: (_target, finalValue) => {
        const finalText = String(finalValue ?? '').replace(/\r\n?/g, '\n');
        if(String(getHistLabelsState(owner)?.[normalizedKind] ?? '') !== finalText) writeDraft(finalText);
        editInitialValue = null;
      }
    });
    return true;
  }

  function rehydrateHistInlineTextInteractions(svg, ownerSession = null){
    const bindings = [
      ['graphTitle', 'title'],
      ['xTitle', 'x'],
      ['yTitle', 'y']
    ];
    return bindings.every(([role, kind]) => {
      const node = svg?.querySelector?.(`[data-font-role="${role}"]`) || null;
      return node ? bindHistInlineTextInteraction(node, ownerSession, kind) : true;
    });
  }

  function bindHistLegendInteractions(legend, svg, ownerSession = null, metrics = {}){
    const owner = ensureHistSessionOwnershipShape(ownerSession || getActiveHistSessionForState());
    return Shared.bindLegendDragInteraction?.(legend, svg, {
      owner,
      originX: metrics.plotRight,
      originY: metrics.marginTop,
      scaleX: metrics.legendGapPx,
      scaleY: metrics.plotHeight,
      positionAnchor: chartStyle.LEGEND_POSITION_ANCHOR,
      undoLabel: 'hist-legend-position',
      preparedPosition: true,
      onCommit: (value, dragOwner) => Shared.styleUndo.commitLegendPosition({
        owner:dragOwner,value,
        isLive:()=>histSessionsByTabId.get(dragOwner.tabId) === dragOwner,
        read:()=>getHistLabelsState(dragOwner).positions.legend,
        project:position=>patchHistLabelPosition(dragOwner,'legend',position,{reason:'hist-legend-position'}),
        redraw:reason=>scheduleHistOwnerDraw(dragOwner,{reason,renderImpact:'layout',userInitiated:true,silentOverlay:true})
      })
    }) === true;
  }

  function createDefaultHistRefs(root = null){
    return {
      root: root || null,
      tablePanel: null,
      graphPanel: null,
      panelResizer: null,
      svgBox: null,
      hotWrapper: null,
      hotContainer: null,
      plot: null,
      statsResults: null,
      renderRow: null,
      renderButton: null,
      autoDrawNotice: null,
      plotMode: null,
      showLegend: null,
      showStatsSummary: null,
      legendControl: null,
      showGrid: null,
      showFrame: null,
      logY: null,
      fontSize: null,
      fontSizeVal: null,
      bins: null,
      importButton: null,
      fileInput: null,
      notesControl: null
    };
  }

  function createHistSession({ tabId, root = null, initialState = null } = {}){
    const normalizedTabId = String(tabId || '').trim();
    const source = initialState && typeof initialState === 'object' ? initialState : {};
    const durableSource = source.state && typeof source.state === 'object' ? source.state : source;
    return {
      componentKey: 'hist',
      tabId: normalizedTabId,
      root: root || null,
      state: createDefaultHistDurableState(durableSource),
      advisor: createDefaultHistAdvisorState(source.advisor),
      results: createDefaultHistResultsState({
        statsPanelModel: durableSource.statsPanelModel || durableSource.statsPanel || source.statsPanel || source.stats,
        analysisModel: source.results?.analysisModel || durableSource.statsAnalysis || source.statsAnalysis
      }),
      refs: createDefaultHistRefs(root || null),
      cache: {
        emptyPayloadTemplate: cloneSimple(emptyPayloadTemplate) || null
      },
      listeners: new Map(),
      timers: {
        scheduleDraw: null,
        pendingDrawOptions: null
      },
      workers: new Map(),
      managers: {
        hot: null,
        autoDraw: null,
        dataViews: null,
        layout: null,
      },
      notes: createDefaultHistNotesState(source.notes || durableSource.notes || {}),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  const histSessionShapeGuard = Shared.componentLifecycle.createSessionShapeGuard({
    getOwnerKey: session => session.tabId,
    fields: [
      {
        key: 'state',
        normalize: value => createDefaultHistDurableState(value || {})
      },
      {
        key: 'advisor',
        normalize: value => createDefaultHistAdvisorState(value)
      },
      {
        key: 'results',
        normalize: (value, session) => createDefaultHistResultsState(value || {
          statsPanelModel: session.state?.statsPanelModel,
          analysisModel: session.results?.analysisModel
        })
      },
      {
        key: 'notes',
        normalize: value => createDefaultHistNotesState(value || {})
      }
    ]
  });

  function ensureHistSessionOwnershipShape(session){
    if(!session || typeof session !== 'object'){
      return null;
    }
    session.componentKey = 'hist';
    session.tabId = String(session.tabId || '').trim();
    session.root = session.root || null;
    session.refs = session.refs && typeof session.refs === 'object' ? session.refs : createDefaultHistRefs(session.root || null);
    session.refs.root = session.refs.root || session.root || null;
    session.cache = session.cache && typeof session.cache === 'object' ? session.cache : {};
    if(!Object.prototype.hasOwnProperty.call(session.cache, 'emptyPayloadTemplate')){ session.cache.emptyPayloadTemplate = null; }
    session.listeners = session.listeners instanceof Map ? session.listeners : new Map();
    session.timers = session.timers && typeof session.timers === 'object' ? session.timers : {};
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'scheduleDraw')){ session.timers.scheduleDraw = null; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'pendingDrawOptions')){ session.timers.pendingDrawOptions = null; }
    session.workers = session.workers instanceof Map ? session.workers : new Map();
    session.managers = session.managers && typeof session.managers === 'object' ? session.managers : {};
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'hot')){ session.managers.hot = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'autoDraw')){ session.managers.autoDraw = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'dataViews')){ session.managers.dataViews = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'layout')){ session.managers.layout = null; }
    histSessionShapeGuard(session);
    session.updatedAt = Number.isFinite(Number(session.updatedAt)) ? Number(session.updatedAt) : Date.now();
    return session;
  }

  function getHistSession(tabLike = null, meta = {}, options = {}){
    const tabId = normalizeHistSessionTabId(tabLike, meta);
    if(!tabId){
      return options.fallbackActive === true ? ensureHistSessionOwnershipShape(projectedHistSession) : null;
    }
    let session = histSessionsByTabId.get(tabId) || null;
    if(!session && options.create !== false){
      session = createHistSession({ tabId, root: resolveHistRoot(tabId || null) || null });
      histSessionsByTabId.set(tabId, session);
    }
    return ensureHistSessionOwnershipShape(session);
  }

  function getActiveHistSessionForState(){
    return Shared.componentLifecycle?.resolveActiveSessionForComponent?.({
      componentKey: 'hist',
      component: hist,
      projectedSession: projectedHistSession,
      getSession: getHistSession,
      ensureSession: ensureHistSessionOwnershipShape,
      create: true,
      reason: 'active-hist-session'
    }) || null;
  }

  function getHistTabIdFromTarget(target = null){
    return String(Shared.componentLifecycle?.resolveTabIdFromTarget?.(target) || '').trim();
  }

  function isHistSessionActiveForModuleState(session){
    if(!session || typeof session !== 'object' || !String(session.tabId || '').trim()){
      return false;
    }
    return Shared.componentLifecycle?.canOwnerUseLiveProjection?.('hist', session, {
      component: hist,
      projectedSession: projectedHistSession,
      session,
      root: state.root || null
    }) === true;
  }

  function isHistSessionActivationTarget(session = null){
    return Shared.componentLifecycle?.isOwnerActivationTarget?.('hist', session, { component: hist }) === true;
  }

  function getHistActiveTabId(){
    return String(Shared.componentLifecycle?.resolveActiveComponentTabId?.('hist', hist, projectedHistSession) || '').trim();
  }

  function getHistHotOwnerTabId(hotInstance){
    return String(Shared.componentLifecycle?.resolveOwnedObjectTabId?.(hotInstance, 'hist') || '').trim();
  }

  function getHistCallbackOwner(meta = {}){
    const target = meta?.target || meta?.event?.currentTarget || meta?.event?.target || null;
    const tabId = String(meta?.tabId || getHistHotOwnerTabId(meta?.hot) || getHistTabIdFromTarget(target) || getHistActiveTabId() || '').trim();
    return {
      tabId,
      session: tabId ? getHistSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'hist-callback-owner' }, { create: true }) : getActiveHistSessionForState(),
      hot: meta?.hot || null
    };
  }

  const histDataViewsManagerBelongsToSession = (manager = null, session = null) => (
    Shared.componentLifecycle?.ownedDataViewsManagerBelongsToSession?.(manager, session, 'hist', {
      ensureSession: ensureHistSessionOwnershipShape
    }) === true
  );

  function isHistCallbackOwnerActive(owner){
    const ownerTabId = String(owner?.tabId || owner?.session?.tabId || '').trim();
    if(!ownerTabId){ return false; }
    return !!owner?.session && isHistSessionActiveForModuleState(owner.session);
  }

  function runHistOwnedCallback(owner, callback, meta = {}){
    if(typeof callback !== 'function'){
      return undefined;
    }
    const resolvedOwner = owner?.session || owner?.tabId
      ? owner
      : getHistCallbackOwner(meta);
    if(!isHistCallbackOwnerActive(resolvedOwner)){
      histDebug('Debug: hist callback skipped for inactive owner', {
        ownerTabId: resolvedOwner?.tabId || null,
        activeTabId: getHistActiveTabId() || null,
        reason: meta?.reason || 'hist-owned-callback'
      });
      return undefined;
    }
    return callback(resolvedOwner);
  }

  function runHistEventOwnerCallback(event, reason, callback){
    const owner = getHistCallbackOwner({ event, target: event?.currentTarget || event?.target || null, reason });
    return runHistOwnedCallback(owner, callback, { event, reason });
  }

  function commitHistActiveStateToOwner(owner = null, meta = {}){
    const session = ensureHistSessionOwnershipShape(owner?.session || null);
    if(!session){
      return null;
    }
    return captureHistSessionStateFromActive(session, {
      ...(meta || {}),
      reason: meta?.reason || 'hist-control-owner-commit',
      captureStats: meta?.captureStats === true
    });
  }

  function persistHistOwnerState(owner = null, session = null, reason = 'hist-user-state-change'){
    const ownerSession = ensureHistSessionOwnershipShape(session || owner?.session || null);
    const tabId = String(owner?.tabId || ownerSession?.tabId || '').trim();
    if(!ownerSession || !tabId){
      return false;
    }
    return Shared.componentLifecycle?.persistOwnedUserState?.(
      'hist',
      { tabId, session: ownerSession },
      { reason }
    ) === true;
  }

  function commitHistUserStateToOwner(owner = null, meta = {}){
    const reason = meta?.reason || 'hist-user-state-change';
    const session = commitHistActiveStateToOwner(owner, { ...(meta || {}), reason });
    persistHistOwnerState(owner, session, reason);
    return session;
  }

  function commitHistOwnerHotRuntime(owner, meta = {}){
    const session = ensureHistSessionOwnershipShape(
      owner?.session
      || (owner?.tabId ? getHistSession(owner.tabId, meta, { create: false }) : null)
      || null
    );
    if(!session){
      return null;
    }
    const hot = owner?.hot || session.managers?.hot || null;
    if(hot && typeof hot.getData === 'function'){
      const hotOwner = getHistHotOwnerTabId(hot);
      if(!session.tabId || !hotOwner || hotOwner === session.tabId){
        session.managers.hot = hot;
        const manager = Shared.componentLifecycle?.refreshOwnedDataViewsManagerFromHot?.({
          hotInstance: hot,
          componentKey: 'hist',
          managerField: '__histDataViewsManager',
          manager: hot.__histDataViewsManager || session.managers.dataViews || null,
          session,
          belongsToSession: histDataViewsManagerBelongsToSession,
          reason: meta?.reason || 'hist-owner-hot-commit',
          refresh: meta.refreshDataViews === true
        });
        if(manager){
          session.managers.dataViews = manager;
        }
      }else{
        histDebug('Debug: hist owner HOT commit skipped for mismatched tab', {
          sessionTabId: session.tabId || null,
          hotOwner,
          reason: meta?.reason || 'hist-owner-hot-commit'
        });
      }
    }
    session.state.autoDraw = {
      ...createDefaultHistAutoDrawState(session.state.autoDraw || {}),
      autoDrawReason: meta?.reason || session.state.autoDraw?.autoDrawReason || null,
      drawPending: meta.drawPending === false ? false : true
    };
    session.updatedAt = Date.now();
    return session;
  }

  function markHistOwnerDrawPending(session = null, meta = {}){
    const target = ensureHistSessionOwnershipShape(session);
    if(!target){
      return false;
    }
    const pendingOptions = sanitizeHistDrawOptions({
      ...(meta || {}),
      tabId: target.tabId || undefined,
      reason: meta?.reason || 'hist-owner-draw-pending'
    }, {
      tabId: target.tabId || null,
      reason: meta?.reason || 'hist-owner-draw-pending'
    });
    target.state.drawPending = true;
    target.state.autoDraw = {
      ...createDefaultHistAutoDrawState(target.state.autoDraw || {}),
      drawPending: true,
      autoDrawReason: pendingOptions.reason || target.state.autoDraw?.autoDrawReason || null
    };
    target.timers.pendingDrawOptions = pendingOptions;
    target.updatedAt = Date.now();
    histDebug('Debug: hist draw skipped for inactive session', {
      tabId: target.tabId || null,
      reason: pendingOptions.reason || null
    });
    return true;
  }

  function scheduleHistOwnerDraw(owner, options = {}){
    const resolvedOwner = owner?.session || owner?.tabId || owner?.hot
      ? owner
      : getHistCallbackOwner({ ...(options || {}), reason: options.reason || 'hist-owner-draw' });
    const session = ensureHistSessionOwnershipShape(
      resolvedOwner?.session
      || (resolvedOwner?.tabId ? getHistSession(resolvedOwner.tabId, {
        ...(options || {}),
        tabId: resolvedOwner.tabId,
        reason: options.reason || 'hist-owner-draw'
      }, { create: false }) : null)
      || null
    );
    const tabId = String(resolvedOwner?.tabId || session?.tabId || '').trim();
    if(Shared.hot?.shouldDeferOwnerProjectionDraw?.(session || { tabId }, options)){
      return false;
    }
    if(!isHistCallbackOwnerActive({ tabId, session })){
      commitHistOwnerHotRuntime({ ...resolvedOwner, session }, {
        ...(options || {}),
        reason: options.reason || 'hist-owner-draw-inactive',
        refreshDataViews: options.refreshDataViews !== false
      });
      return false;
    }
    const sourceOptions = options && typeof options === 'object' ? sanitizeHistDrawOptions(options) : {};
    const scheduleOptions = sanitizeHistDrawOptions({
      ...sourceOptions,
      tabId: tabId || undefined,
      reason: sourceOptions.reason || 'hist-owner-draw'
    });
    if(session?.timers){
      session.timers.pendingDrawOptions = scheduleOptions;
      session.updatedAt = Date.now();
    }
    // The visible projection owns the live scheduler. The per-session timer is a
    // mirror only and may transiently lag while a payload is applied with drawing
    // muted (notably during reopen/recovery). Never let that mirror override the
    // current projection scheduler for an active owner.
    const scheduler = state.scheduleDraw;
    if(typeof scheduler !== 'function'){
      return false;
    }
    scheduler(sanitizeHistDrawOptions(scheduleOptions));
    return true;
  }

  function scheduleActiveHistDraw(options = {}){
    return scheduleHistOwnerDraw(getHistCallbackOwner({
      ...(options || {}),
      reason: options.reason || 'hist-active-draw'
    }), options);
  }

  function getHistSessionForDrawOptions(options = {}, meta = {}){
    const source = options && typeof options === 'object' ? options : {};
    const tabId = source.tabId || source.tab?.id || meta?.tabId || getHistProjectionTabId() || null;
    return tabId
      ? getHistSession(tabId, {
          ...(meta || {}),
          tabId,
          reason: meta?.reason || source.reason || 'hist-draw-session'
        }, { create: meta?.create !== false })
      : getActiveHistSessionForState();
  }




  function getHistDeactivationTabId(tab, meta = {}){
    return (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
  }

  function getHistDeactivationSession(tab, meta = {}){
    const tabId = getHistDeactivationTabId(tab, meta);
    const activeSession = getActiveHistSessionForState();
    const activeTabId = getHistProjectionTabId() || activeSession?.tabId || null;
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      return getHistSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'hist-deactivate-target-session' }, { create: false });
    }
    return activeSession || (tabId ? getHistSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'hist-deactivate-active-session' }, { create: false }) : null);
  }

  function captureHistSessionForDeactivation(tab, meta = {}){
    const tabId = getHistDeactivationTabId(tab, meta);
    const activeSession = getActiveHistSessionForState();
    const activeTabId = getHistProjectionTabId() || activeSession?.tabId || null;
    const targetSession = getHistDeactivationSession(tab, meta);
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      if(targetSession){
        targetSession.state.drawPending = false;
        targetSession.updatedAt = Date.now();
      }
      histDebug('Debug: hist inactive-tab deactivate skipped active mirror capture', {
        tabId,
        activeTabId,
        reason: meta?.reason || 'hist-deactivate'
      });
      return targetSession;
    }
    if(targetSession){
      captureHistSessionStateFromActive(targetSession, {
        reason: meta?.reason || 'hist-deactivate',
        captureStatsPanel: true
      });
    }
    return targetSession;
  }

  function syncHistSessionRefsFromActive(session = null){
    const shaped = ensureHistSessionOwnershipShape(session || projectedHistSession || getActiveHistSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isHistSessionActiveForModuleState(shaped)){
      return shaped;
    }
    const root = state.root || shaped.root || null;
    shaped.root = root;
    shaped.refs = Object.assign(createDefaultHistRefs(root || null), shaped.refs || {}, {
      root,
      tablePanel: state.layout?.elements?.tablePanel || queryHistRoot('#histTablePanel'),
      graphPanel: state.layout?.elements?.graphPanel || queryHistRoot('#histGraphPanel'),
      panelResizer: state.layout?.elements?.panelResizer || queryHistRoot('#histPanelResizer'),
      svgBox: state.svgBox || state.layout?.elements?.svgBox || queryHistRoot('#histGraphPanel .svgbox'),
      hotWrapper: state.layout?.elements?.hotWrapper || queryHistRoot('#histHotWrapper'),
      hotContainer: state.layout?.elements?.hotContainer || queryHistRoot('#histHot'),
      plot: queryHistRoot('#histPlot'),
      statsResults: queryHistRoot('#histStatsResults'),
      renderRow: histRenderRowEl || queryHistRoot('#histRenderRow'),
      renderButton: histRenderButtonEl || queryHistRoot('#histRenderButton'),
      autoDrawNotice: histAutoDrawNoticeEl || queryHistRoot('#histAutoDrawNotice'),
      plotMode: queryHistRoot('#histPlotMode'),
      seriesDisplay: queryHistRoot('#histSeriesDisplay'),
      panelArrangement: queryHistRoot('#histPanelArrangement'),
      sharedYScale: queryHistRoot('#histSharedYScale'),
      showLegend: queryHistRoot('#histShowLegend'),
      showStatsSummary: queryHistRoot('#histShowStatsSummary'),
      legendControl: queryHistRoot('#histShowLegend')?.closest?.('label') || null,
      showGrid: queryHistRoot('#histShowGrid'),
      showFrame: queryHistRoot('#histShowFrame'),
      logY: queryHistRoot('#histLogY'),
      fontSize: queryHistRoot('#histFontSize'),
      fontSizeVal: queryHistRoot('#histFontSizeVal'),
      bins: queryHistRoot('#histBins'),
      importButton: queryHistRoot('#histImport'),
      fileInput: queryHistRoot('#histFile'),
      notesControl: canUseHistNotesControl(state.notes?.control) ? state.notes.control : null
    });
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function bindHistLayoutManagerForSession(session){
    const shaped = ensureHistSessionOwnershipShape(session);
    if(!shaped){ return null; }
    const ownedLayout = Shared.componentLayout?.getOwnedLayoutFor?.('hist', { tabId: shaped.tabId }) || null;
    shaped.managers.layout = ownedLayout;
    if(!shaped.tabId || isHistSessionActiveForModuleState(shaped)){
      state.layout = ownedLayout;
    }
    return ownedLayout;
  }

  function syncHistSessionManagersFromActive(session = null){
    const shaped = ensureHistSessionOwnershipShape(session || projectedHistSession || getActiveHistSessionForState());
    if(!shaped){ return null; }
    const sessionIsActive = !shaped.tabId || isHistSessionActiveForModuleState(shaped);
    const stateHotTabId = getHistHotOwnerTabId(state.hot);
    const hotBelongsToSession = !!state.hot && (!shaped.tabId || (stateHotTabId && stateHotTabId === shaped.tabId));
    if(hotBelongsToSession){
      shaped.managers.hot = state.hot;
    }
    if(sessionIsActive){
      shaped.managers.autoDraw = histAutoDrawManager || null;
    }
    if(hotBelongsToSession){
      const manager = state.hot?.__histDataViewsManager || null;
      shaped.managers.dataViews = histDataViewsManagerBelongsToSession(manager, shaped) ? manager : shaped.managers.dataViews || null;
    }
    if(sessionIsActive){
      bindHistLayoutManagerForSession(shaped);
      shaped.timers.scheduleDraw = state.scheduleDraw || shaped.timers.scheduleDraw || null;
    }
    shaped.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || shaped.cache.emptyPayloadTemplate || null;
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function canUseHistNotesControl(noteControl){
    if(!noteControl){ return false; }
    const root = state.root || resolveHistRoot(getHistProjectionTabId() || null);
    const controlRoot = noteControl.root || null;
    if(controlRoot){
      return !!controlRoot.isConnected && (!root || root === controlRoot || root.contains?.(controlRoot));
    }
    return !!root && (!noteControl.element || root.contains?.(noteControl.element));
  }

  function captureHistNotesMirror(){
    const noteControl = canUseHistNotesControl(state.notes?.control) ? state.notes.control : null;
    const text = noteControl && typeof noteControl.getValue === 'function'
      ? noteControl.getValue()
      : (state.notes?.text || '');
    const open = noteControl && typeof noteControl.isOpen === 'function'
      ? noteControl.isOpen()
      : !!state.notes?.open;
    state.notes.text = text == null ? '' : String(text);
    state.notes.open = !!open;
    return createDefaultHistNotesState(state.notes);
  }

  function captureHistSessionStateFromActive(session = null, meta = {}){
    const shaped = ensureHistSessionOwnershipShape(session || getActiveHistSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isHistSessionActiveForModuleState(shaped)){
      shaped.updatedAt = Date.now();
      return shaped;
    }
    if(meta.syncControls !== false){
      syncHistRuntimeControlsFromDom();
    }
    const statsPanelModel = meta.captureStatsPanel === false
      ? createDefaultHistStatsPanelModel(state.lastStatsPanelModel || {})
      : createDefaultHistStatsPanelModel(captureHistStatsPanelModel(state.lastStatsPanelModel || {}, shaped));
    const labels = createDefaultHistLabelsState({
      title: state.titleText,
      titleAuto: state.titleAuto,
      x: state.xLabelText,
      y: state.yLabelText,
      yAuto: state.yLabelAuto,
      positions: state.labelPositions
    });
    const colors = createDefaultHistColorState({
      series: state.seriesColors,
      fillPatterns: state.fillPatterns,
      fillPattern: state.barFillPattern,
      patternColors: state.patternColors,
      patternColor: state.barPatternColor,
      densityLines: state.densityLineColors,
      traceOpacity: state.traceOpacity,
      seriesOpacities: state.seriesOpacities,
      seriesBorderWidths: state.seriesBorderWidths,
      fill: state.barFill,
      border: state.barBorder,
      borderWidth: state.barBorderWidth
    });
    shaped.state = createDefaultHistDurableState({
      plotMode: state.plotMode,
      seriesLayout: state.seriesLayout,
      labels,
      ...histLegendIntent(state),
      colors,
      axisSettings: state.axisSettings,
      gridStyle: state.gridStyle,
      frequencySettings: state.frequencySettings,
      distributionSettings: state.distributionSettings,
      distributionOptions: state.distributionOptions,
      statsSettings: state.statsSettings,
      statsPanelModel,
      runtimeControls: state.runtimeControls,
      autoDraw: {
        autoDrawEnabled: state.autoDrawEnabled,
        autoDrawReason: state.autoDrawReason,
        autoDrawLockedByThreshold: state.autoDrawLockedByThreshold,
        drawPending: false,
        lastDataShape: state.lastDataShape,
        lastAutoDrawEvaluation: state.lastAutoDrawEvaluation
      },
      fileName: shaped.state?.fileName || 'histogram.graph',
      minSvgWidth: state.minSvgWidth,
      labelPositions: state.labelPositions
    });
    shaped.results = createDefaultHistResultsState({
      statsPanelModel,
      analysisModel: shaped.results?.analysisModel
    });
    shaped.notes = captureHistNotesMirror();
    syncHistSessionRefsFromActive(shaped);
    syncHistSessionManagersFromActive(shaped);
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function applyHistSessionStateToActive(session = null, options = {}){
    const shaped = ensureHistSessionOwnershipShape(session || getActiveHistSessionForState());
    if(!shaped){ return false; }
    const durable = shaped.state || createDefaultHistDurableState();
    const labels = createDefaultHistLabelsState(durable.labels || {});
    const colors = createDefaultHistColorState(durable.colors || {});
    const autoDraw = createDefaultHistAutoDrawState(durable.autoDraw || {});
    state.plotMode = normalizeHistPlotMode(durable.plotMode);
    state.seriesLayout = sanitizeHistSeriesLayout(durable.seriesLayout || {});
    state.titleText = labels.title;
    state.titleAuto = !!labels.titleAuto;
    state.xLabelText = labels.x;
    state.yLabelText = labels.y;
    state.yLabelAuto = !!labels.yAuto;
    state.labelPositions = normalizeHistLabelPositions(labels.positions || durable.labelPositions);
    Object.assign(state, histLegendIntent(durable));
    state.seriesColors = cloneSimple(colors.series) || {};
    state.fillPatterns = cloneSimple(colors.fillPatterns) || {};
    state.barFillPattern = Shared.fillPatterns?.normalize(colors.fillPattern) || 'solid';
    state.patternColors = cloneSimple(colors.patternColors) || {};
    state.barPatternColor = colors.patternColor || '#000000';
    state.densityLineColors = cloneSimple(colors.densityLines) || {};
    state.traceOpacity = normalizeHistTraceOpacity(colors.traceOpacity);
    state.seriesOpacities = normalizeHistSeriesOpacities(colors.seriesOpacities);
    state.seriesBorderWidths = normalizeHistSeriesBorderWidths(colors.seriesBorderWidths);
    state.barFill = colors.fill || HIST_DEFAULT_FILL;
    state.barBorder = colors.border || HIST_DEFAULT_BORDER;
    state.barBorderWidth = Number.isFinite(Number(colors.borderWidth)) ? Number(colors.borderWidth) : HIST_DEFAULT_BORDER_WIDTH;
    state.axisSettings = cloneSimple(durable.axisSettings) || createDefaultAxisSettings();
    state.gridStyle = cloneSimple(durable.gridStyle) || null;
    state.frequencySettings = sanitizeHistFrequencySettings(durable.frequencySettings || {});
    state.distributionOptions = Array.isArray(durable.distributionOptions) && durable.distributionOptions.length
      ? cloneSimple(durable.distributionOptions) || []
      : getDistributionOptions();
    state.distributionSettings = normalizeHistDistributionSettingsForActiveMode(
      durable.distributionSettings || {},
      state.plotMode,
      state.frequencySettings
    );
    state.statsSettings = {
      ...createDefaultHistStatsSettings(),
      ...(cloneSimple(durable.statsSettings) || {})
    };
    state.lastStatsPanelModel = createDefaultHistStatsPanelModel(shaped.results?.statsPanelModel || durable.statsPanelModel || {});
    state.runtimeControls = normalizeHistRuntimeControls(durable.runtimeControls || {});
    state.autoDrawEnabled = !!autoDraw.autoDrawEnabled;
    state.autoDrawReason = autoDraw.autoDrawReason || null;
    state.autoDrawLockedByThreshold = !!autoDraw.autoDrawLockedByThreshold;
    state.drawPending = false;
    state.lastDataShape = cloneSimple(autoDraw.lastDataShape) || { rows: 0, cols: 0 };
    state.lastAutoDrawEvaluation = cloneSimple(autoDraw.lastAutoDrawEvaluation) || null;
    state.fileName = durable.fileName || 'histogram.graph';
    state.minSvgWidth = Number.isFinite(Number(durable.minSvgWidth)) ? Number(durable.minSvgWidth) : 0;
    if(options.restoreEmptyPayload !== false && shaped.cache?.emptyPayloadTemplate){
      emptyPayloadTemplate = cloneSimple(shaped.cache.emptyPayloadTemplate) || emptyPayloadTemplate;
    }
    if(!state.root && shaped.root){
      state.root = shaped.root;
    }
    state.notes.text = shaped.notes.text || '';
    state.notes.open = !!shaped.notes.open;
    if(canUseHistNotesControl(state.notes.control)){
      state.notes.control.setValue(state.notes.text);
      state.notes.control.setOpen(state.notes.open);
    }
    if(options.syncUi !== false){
      syncHistRuntimeControlsFromState();
      syncHistPlotModeControls();
      syncHistFrequencyControls();
      projectHistDistributionControlsFromState({ rebuild: false });
      syncHistStatsControls();
      restoreHistStatsPanelModel(state.lastStatsPanelModel, shaped);
    }
    shaped.updatedAt = Date.now();
    return true;
  }

  function bindHistSessionForTab(tabLike = null, meta = {}, options = {}){
    const tabId = normalizeHistSessionTabId(tabLike, meta);
    if(!tabId){ return null; }
    if(projectedHistSession && projectedHistSession.tabId && projectedHistSession.tabId !== tabId){
      captureHistSessionStateFromActive(projectedHistSession, {
        reason: meta?.reason || 'hist-session-switch-capture',
        captureStatsPanel: true
      });
    }
    const session = getHistSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'hist-session-bind' }, { create: true });
    if(!session){ return null; }
    const root = meta?.root || resolveHistRoot(tabLike || tabId || null) || session.root || null;
    session.root = root || session.root || null;
    session.refs.root = root || session.refs.root || null;
    projectedHistSession = session;
    hist.__histSessionTabId = session.tabId;
    if(options.passiveBound !== false){
      hist.__boundTabId = session.tabId;
    }
    bindHistLayoutManagerForSession(session);
    if(options.apply !== false){
      applyHistSessionStateToActive(session, { syncUi: options.syncUi !== false });
    }
    return session;
  }

  function setHistSessionStateFromRuntimeRecord(record, meta = {}){
    if(!record || typeof record !== 'object'){
      return null;
    }
    const tabId = normalizeHistSessionTabId(meta?.tab || meta?.tabId || record.tabId || null, meta);
    if(!tabId){ return null; }
    const existingSession = getHistSession(tabId, {
      ...(meta || {}),
      tabId,
      reason: meta?.reason || 'hist-session-state-from-runtime-existing'
    }, { create: false });
    const session = existingSession || getHistSession(tabId, {
      ...(meta || {}),
      tabId,
      reason: meta?.reason || 'hist-session-state-from-runtime'
    }, { create: true });
    if(!session){ return null; }
    const nextState = createDefaultHistDurableState(record.state && typeof record.state === 'object' ? record.state : record);
    if(existingSession?.state){
      // File identity is session-owned metadata. Older runtime records omit it, so
      // applying one must not silently reset a newer Save As name.
      nextState.fileName = existingSession.state.fileName || nextState.fileName;
      // Runtime records are projections and can lag behind the owner session. The
      // panel layout and legend intent are payload-backed, so a runtime replay
      // must never replace newer choices. A runtime record may seed them
      // only when no owner session exists yet.
      nextState.seriesLayout = sanitizeHistSeriesLayout(existingSession.state.seriesLayout || {});
      Object.assign(nextState, histLegendIntent(existingSession.state));
    }
    session.state = nextState;
    if(Object.prototype.hasOwnProperty.call(record, 'advisor')){
      session.advisor = createDefaultHistAdvisorState(record.advisor);
    }
    session.results = createDefaultHistResultsState({
      statsPanelModel: record.statsPanelModel || record.statsPanel || record.stats || record.state?.statsPanelModel,
      analysisModel: record.statsAnalysis || record.analysisModel || record.results?.analysisModel
    });
    session.notes = createDefaultHistNotesState(record.notes || record.state?.notes || {});
    session.updatedAt = Date.now();
    return session;
  }

  function resolveHistRoot(tabLike = null){
    const activeTabId = tabLike || getHistProjectionTabId() || null;
    return Shared.workspaceTabs?.resolveComponentRoot?.({
      tabLike: activeTabId,
      componentKey: 'hist',
      currentRoot: state.root,
      staticRootId: 'histPage'
    }) || null;
  }

  function queryHistRoot(selector, tabLike = null){
    const root = resolveHistRoot(tabLike);
    return root?.querySelector?.(selector) || null;
  }

  function getHistNodeById(id, tabLike = null){
    if(!id){
      return null;
    }
    return queryHistRoot(`#${id}`, tabLike) || null;
  }

  function resolveHistDrawableFrame(plotEl){
    const plot = plotEl || getHistNodeById('histPlot');
    const svgBox = state.svgBox
      || state.layout?.elements?.svgBox
      || plot?.closest?.('.svgbox')
      || queryHistRoot('#histGraphPanel .svgbox')
      || null;
    const frame = Shared.componentLayout?.resolveDrawableFrame?.({
      componentName: 'hist',
      plot,
      svgBox,
      graphPanel: state.layout?.elements?.graphPanel || queryHistRoot('#histGraphPanel')
    });
    if(frame){
      return frame;
    }
    return {
      width: Math.max(0, Number(plot?.clientWidth) || 0),
      height: Math.max(0, Number(plot?.clientHeight) || 0),
      rawWidth: Math.max(0, Number(plot?.clientWidth) || 0),
      rawHeight: Math.max(0, Number(plot?.clientHeight) || 0),
      constrained: false,
      source: 'plot-fallback',
      authority: 'plot-fallback',
      svgBox,
      viewport: null,
      zoomScale: 1
    };
  }

  function createImmutableHistDefaultConfig(){
    const defaultPlotMode = HIST_PLOT_MODE_HISTOGRAM;
    const frequency = createDefaultHistFrequencySettings();
    const distributionOptions = getDistributionOptions()
      .map((entry, index) => sanitizeDistributionOptionEntry(entry, index, entry));
    const defaultDistributionSettings = createDefaultDistributionSettings();
    const distributionSelections = mergeDistributionSelections(
      defaultDistributionSettings.selections,
      distributionOptions
    );
    return {
      plotMode: defaultPlotMode,
      seriesLayout: createDefaultHistSeriesLayout(),
      title: getHistDefaultTitle(defaultPlotMode),
      xLabel: 'Value',
      yLabel: getHistDefaultYLabel(defaultPlotMode, frequency),
      showLegend: true,
      legendUserOverride: false,
      seriesColors: {},
      fillPatterns: {},
      barFillPattern: 'solid',
      patternColors: {},
      barPatternColor: '#000000',
      densityLineColors: {},
      traceOpacity: null,
      seriesOpacities: {},
      seriesBorderWidths: {},
      colorScheme: Shared.colorSchemes?.getDefaultSchemeId?.('hist') || 'normal',
      fill: HIST_DEFAULT_FILL,
      border: HIST_DEFAULT_BORDER,
      borderWidth: String(HIST_DEFAULT_BORDER_WIDTH),
      bins: '10',
      frequency,
      showGrid: false,
      gridStyle: null,
      showFrame: false,
      showStatsSummary: false,
      logY: false,
      fontSize: '12',
      axis: createDefaultAxisSettings(),
      axisLimits: { xMin: null, xMax: null, yMax: null },
      distributions: {
        selected: Object.keys(distributionSelections).filter(key => distributionSelections[key]),
        showPdf: !!defaultDistributionSettings.showPdf,
        showCdf: !!defaultDistributionSettings.showCdf,
        alpha: defaultDistributionSettings.alpha,
        options: distributionOptions
      },
      stats: { ...createDefaultHistStatsSettings(), advisor: createDefaultHistAdvisorState() },
      notes: {
        text: '',
        open: false
      },
      labelPositions: {
        title: null,
        xLabel: null,
        yLabel: null,
        legend: null,
        stats: null
      }
    };
  }

  function createImmutableHistDefaultPayload(){
    const createEmpty = Shared.createEmptyData;
    const emptyData = typeof createEmpty === 'function'
      ? createEmpty(HIST_DEFAULT_ROWS, HIST_DEFAULT_COLS)
      : Array.from({ length: HIST_DEFAULT_ROWS }, () => Array(HIST_DEFAULT_COLS).fill(''));
    seedHistDefaultHeaderRow(emptyData);
    return {
      type: 'hist',
      data: emptyData,
      exclusions: [],
      filters: null,
      config: createImmutableHistDefaultConfig()
    };
  }

  function ensureHistStatsReportHost(target){
    const reporting = Shared.statsReporting;
    if(!target || !reporting || typeof reporting.ensureReportHost !== 'function'){
      return target?.__statsReportHost || null;
    }
    if(!target.__statsExtraControlFactory){
      target.__statsExtraControlFactory = context => {
        const hasPValueColumn = Array.from(context.target.querySelectorAll('table th, table [role="columnheader"]'))
          .some(header => /^(?:p|p[-\s]?value|p[-\s]?adj|adjusted p)$/i.test(String(header.textContent || '').trim()));
        if(!hasPValueColumn){ return null; }
        return reporting.createResultsHeaderControls(context.target, {
          document: context.document
        });
      };
    }
    return reporting.ensureReportHost(target, {
      id: 'histStatsReportHost',
      className: 'stats-report-host',
      attachToTarget: true,
      position: 'last'
    });
  }
  function clearHistStatsReportHost(target){
    const reporting = Shared.statsReporting;
    if(reporting && typeof reporting.clearReportHost === 'function'){
      reporting.clearReportHost(target);
    }
  }

  function normalizeHistStatsPanelModel(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    let normalized;
    if(Shared.statsReporting && typeof Shared.statsReporting.normalizeSavedPanelModel === 'function'){
      normalized = Shared.statsReporting.normalizeSavedPanelModel(src);
    }else{
      normalized = {
        resultsModel: cloneSimple(src.resultsModel) || null,
        reportModel: cloneSimple(src.reportModel) || null
      };
    }
    return {
      ...normalized,
      analysisSignature: typeof src.analysisSignature === 'string' ? src.analysisSignature : ''
    };
  }

  function invalidateHistStatsAnalysis(session = null, reason = 'settings', {settingsPrepared=false}={}){
    const owner = ensureHistSessionOwnershipShape(session || getActiveHistSessionForState());
    if(!owner){ return false; }
    if(reason === 'settings' && !settingsPrepared) Shared.componentLifecycle?.statsCalculation?.settingsChanged('hist', owner);
    Shared.jobs?.getActiveFor?.({ component: 'hist', tabId: owner.tabId, kind: 'analysis' })
      ?.cancel?.('hist-statistics-input-changed');
    owner.timers.statsCalculationToken = (Number(owner.timers.statsCalculationToken) || 0) + 1;
    cancelHistKolmogorovSmirnovWorker(owner, 'hist-statistics-input-changed');
    const stalePanel = createDefaultHistStatsPanelModel({
      resultsModel: null,
      reportModel: null,
      analysisSignature: 'stale'
    });
    owner.results = createDefaultHistResultsState({
      statsPanelModel: stalePanel,
      analysisModel: null
    });
    owner.state.statsPanelModel = stalePanel;
    owner.updatedAt = Date.now();
    if(isHistSessionActiveForModuleState(owner)){
      state.lastStatsPanelModel = createDefaultHistStatsPanelModel(stalePanel);
      const target = getHistNodeById('histStatsResults', owner.tabId);
      if(target){
        Shared.statsReporting?.markPanelStale?.(target);
        Shared.statsReporting.projectCalculationAction(getHistNodeById('histComputeStats', owner.tabId), { component: 'hist', owner, phase: 'invalidated' });
      }
      const settings = owner.state?.statsSettings || state.statsSettings;
      const hasSelectedAnalysis = sanitizeHistDiagnosticsMode(settings?.diagnosticsMode) !== 'off'
        || sanitizeHistComparisonMode(settings?.comparisonMode) !== 'off';
      const status = getHistNodeById('histStatsStatus', owner.tabId);
      if(status){
        status.textContent = hasSelectedAnalysis
          ? Shared.componentLifecycle.statsCalculation.invalidationMessage('hist', owner)
          : 'Descriptive results are available; select an optional analysis to run tests.';
      }
    }
    return true;
  }

  function commitHistScientificSettings(owner, patch, reason){
    if(!isHistSessionActiveForModuleState(owner)) return false;
    const select = settings => ({
      diagnosticsMode:sanitizeHistDiagnosticsMode(settings?.diagnosticsMode),
      comparisonMode:sanitizeHistComparisonMode(settings?.comparisonMode)
    });
    const read=()=>select(owner.state.statsSettings);
    const next=select({...read(),...patch});
    const accepted=Shared.componentLifecycle.statsCalculation.commitSettings('hist',owner,{
      read,next,isLive:()=>getHistSession(owner.tabId,{reason},{create:false})===owner,
      selectConfig:config=>({stats:select(config.stats)}),configChange:{stats:next},
      label:'hist:analysis-setting',scope:'histStats',reason,outputKeys:[],
      preparePayload(payload){
        return {...payload,config:{...payload.config,stats:{...payload.config.stats,
          analysisSignature:'stale',analysisModel:null,resultsModel:null,reportModel:null}}};
      },
      project(settings){
        owner.state.statsSettings={...settings};
        state.statsSettings={...settings};
        invalidateHistStatsAnalysis(owner,'settings',{settingsPrepared:true});
        syncHistStatsControls(collectHistSeries().length);
      },
      afterCommit(){
        if(getHistNodeById('histPlot',owner.tabId)?.querySelector('[data-hist-plot-stats="1"]')){
          scheduleHistOwnerDraw({tabId:owner.tabId,session:owner},{reason,renderImpact:'analysis'});
        }
      }
    });
    if(!accepted) syncHistStatsControls(collectHistSeries().length);
    return accepted;
  }

  Shared.componentLifecycle?.statsCalculation?.register('hist', {
    buttonId: 'histComputeStats',
    run(tabId){
      const owner = getActiveHistSessionForState();
      if(owner?.tabId !== tabId) return false;
      return calculateHistStatisticsForOwner({ tabId, session: owner });
    }
  });

  async function calculateHistStatisticsForOwner(owner){
    const tabId = String(owner?.tabId || owner?.session?.tabId || '').trim();
    const session = ensureHistSessionOwnershipShape(owner?.session || (tabId ? getHistSession(tabId, {}, { create: false }) : null));
    if(!tabId || !session || session.tabId !== tabId || !isHistCallbackOwnerActive({ tabId, session })){
      return false;
    }
    const settings = {
      diagnosticsMode: sanitizeHistDiagnosticsMode(state.statsSettings?.diagnosticsMode),
      comparisonMode: sanitizeHistComparisonMode(state.statsSettings?.comparisonMode)
    };
    if(settings.diagnosticsMode === 'off' && settings.comparisonMode === 'off'){
      return false;
    }
    session.state.statsSettings = { ...settings };
    session.updatedAt = Date.now();
    const button = getHistNodeById('histComputeStats', tabId);
    const status = getHistNodeById('histStatsStatus', tabId);
    const buttonWasDisabled = button?.disabled;
    let token = null;
    let resultPublished = false;
    let jobSettled = false;
    const job = Shared.jobs?.start?.({
      kind: 'analysis',
      component: 'hist',
      tabId,
      label: 'Calculating Histogram statistics',
      reason: 'hist-calculate-statistics',
      replaceForOwner: true,
      onCancel: ({ reason } = {}) => {
        if(token != null && session.timers.statsCalculationToken === token){
          session.timers.statsCalculationToken = token + 1;
        }
        session.timers.statsCalculationPending = false;
        cancelHistKolmogorovSmirnovWorker(session, reason || 'hist-statistics-cancelled');
        if(isHistCallbackOwnerActive({ tabId, session })){
          const currentStatus = getHistNodeById('histStatsStatus', tabId);
          const currentButton = getHistNodeById('histComputeStats', tabId);
          if(currentButton && typeof buttonWasDisabled === 'boolean'){
            currentButton.disabled = buttonWasDisabled;
          }
          if(currentStatus?.textContent?.includes('Calculating statistics')){
            currentStatus.textContent = reason === 'hist-statistics-input-changed'
              ? 'Statistics settings or data changed; calculate statistics again.'
              : 'Statistics calculation cancelled.';
          }
        }
      }
    }) || null;
    const settleJob = (method, detail) => {
      if(!job || jobSettled){ return false; }
      jobSettled = true;
      return job[method]?.(detail) === true;
    };
    token = (Number(session.timers.statsCalculationToken) || 0) + 1;
    session.timers.statsCalculationToken = token;
    session.timers.statsCalculationPending = true;
    const execution = Shared.jobs?.createExecutionContext?.({
      component: 'hist',
      tabId,
      kind: 'analysis',
      budgetMs: 10
    }) || null;
    const isCurrent = () => session.timers.statsCalculationToken === token
      && execution?.isCurrent?.() !== false
      && isHistCallbackOwnerActive({ tabId, session });
    Shared.statsReporting.projectCalculationAction(button, { component: 'hist', owner: session, disabled: true, phase: 'calculating' });
    if(status){ status.textContent = 'Calculating statistics…'; }
    let visibleSeriesCount = NaN;
    try{
      const committed = commitHistActiveStateToOwner({ ...owner, tabId, session }, {
        reason: 'hist-calculate-statistics',
        captureStatsPanel: true
      });
      if(!committed || !isCurrent()){ return false; }
      const hot = owner.hot || session.managers?.hot || state.hot;
      const viewContext = resolveHistViewContext(hot);
      const checkpoint = async () => {
        try{
          await execution?.checkpoint?.();
          return isCurrent() && !execution?.signal?.aborted;
        }catch(error){
          if(execution?.signal?.aborted || execution?.isCurrent?.() === false){ return false; }
          throw error;
        }
      };
      const series = await collectHistSeriesCooperatively({ matrix: dataViewsApi.readAnalysisSourceMatrix(viewContext), checkpoint });
      if(!series || !isCurrent()){ return false; }
      const visibleSeries = series.filter(entry => Array.isArray(entry?.values) && entry.values.some(Number.isFinite));
      visibleSeriesCount = visibleSeries.length;
      if(!visibleSeries.length || (settings.comparisonMode === 'ks' && visibleSeries.length !== 2)){
        syncHistStatsControls(visibleSeries.length);
        if(status){
          status.textContent = settings.comparisonMode === 'ks'
            ? 'The selected KS comparison requires exactly two visible series.'
            : 'Add numeric data before calculating statistics.';
        }
        return false;
      }
      const inferenceAlpha = Number(Shared.statsInference?.getAlpha?.({ tabId }));
      const alpha = Number.isFinite(inferenceAlpha) ? inferenceAlpha : 0.05;
      const signature = createHistStatsAnalysisSignature(visibleSeries, settings);
      const analysisResults = { diagnosticsByKey: {}, modelComparisonByKey: {} };
      if(settings.diagnosticsMode !== 'off'){
        const distribution = getHistDiagnosticDistribution(settings.diagnosticsMode);
        for(const entry of visibleSeries){
          if(!isCurrent()){ return false; }
          analysisResults.diagnosticsByKey[entry.key] = computeHistFitDiagnostic(entry.values, distribution, {
            alpha,
            cacheSession: session
          });
          if(settings.diagnosticsMode === 'normal-vs-lognormal'){
            analysisResults.modelComparisonByKey[entry.key] = computeHistLognormalComparison(entry.values);
          }
        }
      }
      let ksResult;
      if(settings.comparisonMode === 'ks'){
        ksResult = await computeHistKolmogorovSmirnovTwoSampleAsync(
          visibleSeries[0].values,
          visibleSeries[1].values,
          session,
          execution
        );
      }
      if(!isCurrent()){ return false; }
      analysisResults.analysisSignature = signature;
      analysisResults.diagnosticsMode = settings.diagnosticsMode;
      analysisResults.comparisonMode = settings.comparisonMode;
      analysisResults.ksResult = ksResult || null;
      const statsEntries = visibleSeries.map(entry => ({
        ...entry,
        distributionSummaries: prepareDistributionFits(entry.values).map(fit => ({ fit }))
      }));
      updateHistStats(statsEntries, session, ksResult, analysisResults);
      if(!isCurrent()){ return false; }
      const panelModel = normalizeHistStatsPanelModel({
        ...captureHistStatsPanelModel(null, session),
        analysisSignature: signature
      });
      session.results = createDefaultHistResultsState({
        statsPanelModel: panelModel,
        analysisModel: normalizeHistStatsAnalysisModel(analysisResults)
      });
      session.state.statsPanelModel = createDefaultHistStatsPanelModel(panelModel);
      session.updatedAt = Date.now();
      state.lastStatsPanelModel = createDefaultHistStatsPanelModel(panelModel);
      if(status){ status.textContent = 'Statistics calculated for the current data and settings.'; }
      persistHistOwnerState({ tabId, session }, session, 'hist-calculate-statistics');
      resultPublished = true;
      return true;
    }catch(error){
      if(isCurrent()){
        if(status){ status.textContent = `Statistics could not be calculated: ${error?.message || 'Please try again.'}`; }
        histDebug('Debug: hist statistics calculation failed', { tabId, message: error?.message || String(error) });
        session.timers.statsCalculationPending = false;
        syncHistStatsControls(visibleSeriesCount);
        settleJob('fail', error);
      }
      return false;
    }finally{
      const current = isCurrent();
      if(session.timers.statsCalculationToken === token){
        session.timers.statsCalculationPending = false;
      }
      if(current){
        syncHistStatsControls(visibleSeriesCount);
      }
      const activeJob = Shared.jobs?.getActiveFor?.({ component: 'hist', tabId, kind: 'analysis' });
      if(job && activeJob?.id === job.id){
        if(current){ settleJob('complete', { published: resultPublished }); }
        else{ settleJob('cancel', 'hist-statistics-owner-stale'); }
      }
    }
  }

  function createHistStatsSignature(entries, settings = {}, alpha = null){
    const series = Array.isArray(entries) ? entries : [];
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    const feed = value => {
      const text = String(value);
      const length = text.length;
      for(let index = 0; index < length; index += 1){
        const code = text.charCodeAt(index);
        first = Math.imul(first ^ code, 0x01000193) >>> 0;
        second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
      }
      first = Math.imul(first ^ 255, 0x01000193) >>> 0;
      second = Math.imul(second ^ 254, 0x85ebca6b) >>> 0;
    };
    feed(alpha == null ? 'hist-centered-moments-v5' : 'hist-stats-v2');
    feed(sanitizeHistDiagnosticsMode(settings.diagnosticsMode));
    feed(sanitizeHistComparisonMode(settings.comparisonMode));
    if(alpha != null){
      feed(Number.isFinite(Number(alpha)) ? Number(alpha) : 0.05);
    }
    feed(series.length);
    series.forEach(entry => {
      feed(entry?.key || '');
      feed(entry?.label || '');
      const values = Array.isArray(entry?.values) ? entry.values : [];
      feed(values.length);
      values.forEach(value => feed(Number(value)));
    });
    return `hist-stats-v1-${first.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`;
  }

  function createHistStatsAnalysisSignature(entries, settings = {}){
    return createHistStatsSignature(entries, settings, null).replace(/^hist-stats-v1-/, 'hist-stats-v4-');
  }

  function createLegacyHistStatsAnalysisSignature(entries, settings = {}, alpha = 0.05){
    return createHistStatsSignature(entries, settings, alpha);
  }

  function resolveHistStatsPanelContext(session = null){
    const owner = ensureHistSessionOwnershipShape(session || getActiveHistSessionForState());
    const canUseLiveProjection = !owner || isHistSessionActiveForModuleState(owner);
    const root = owner?.root || null;
    const belongsToOwner = node => !!node && (!root || node === root || root.contains?.(node));
    let target = null;
    if(canUseLiveProjection){
      const ownedRef = owner?.refs?.statsResults || null;
      if(belongsToOwner(ownedRef)){
        target = ownedRef;
      }else{
        const resolved = getHistNodeById('histStatsResults', owner?.tabId || null);
        target = belongsToOwner(resolved) ? resolved : null;
      }
    }
    return { owner, canUseLiveProjection, target };
  }

  function captureHistStatsPanelModel(fallback = null, session = null){
    const context = resolveHistStatsPanelContext(session);
    const previous = normalizeHistStatsPanelModel(
      fallback
      || context.owner?.results?.statsPanelModel
      || context.owner?.state?.statsPanelModel
      || (context.canUseLiveProjection ? state.lastStatsPanelModel : null)
      || {}
    );
    if(!context.target || !Shared.statsReporting || typeof Shared.statsReporting.capturePanelModel !== 'function'){
      return previous;
    }
    const captured = normalizeHistStatsPanelModel(Shared.statsReporting.capturePanelModel(context.target) || {});
    const normalized = histStatsPanelModelHasContent(captured)
      ? { ...captured, analysisSignature: previous.analysisSignature || '' }
      : previous;
    if(context.owner){
      context.owner.results = createDefaultHistResultsState({
        statsPanelModel: normalized,
        analysisModel: context.owner.results?.analysisModel
      });
      context.owner.state.statsPanelModel = createDefaultHistStatsPanelModel(normalized);
      context.owner.updatedAt = Date.now();
    }
    if(context.canUseLiveProjection){
      state.lastStatsPanelModel = createDefaultHistStatsPanelModel(normalized);
    }
    return normalized;
  }

  function histStatsPanelNodeHasStatContent(node){
    if(!node || typeof node !== 'object'){ return false; }
    if(node.kind === 'stats-report' || node.type === 'stats-table'){ return true; }
    const className = typeof node.className === 'string' ? node.className : '';
    if(/(?:^|\s)(?:stats-table-card|stats-report-panel|stats-assumption-container)(?:\s|$)/.test(className)){ return true; }
    if(node.type === 'element' && String(node.tag || '').toLowerCase() === 'table'){ return true; }
    return Array.isArray(node.children) && node.children.some(histStatsPanelNodeHasStatContent);
  }

  function histStatsPanelModelHasContent(model){
    const normalized = normalizeHistStatsPanelModel(model);
    return histStatsPanelNodeHasStatContent(normalized.resultsModel)
      || histStatsPanelNodeHasStatContent(normalized.reportModel);
  }

  function restoreHistStatsPanelModel(model, session = null){
    const context = resolveHistStatsPanelContext(session);
    const normalized = normalizeHistStatsPanelModel(model);
    if(context.owner){
      context.owner.results = createDefaultHistResultsState({
        statsPanelModel: normalized,
        analysisModel: context.owner.results?.analysisModel
      });
      context.owner.state.statsPanelModel = createDefaultHistStatsPanelModel(normalized);
      context.owner.updatedAt = Date.now();
    }
    if(!context.canUseLiveProjection){
      return false;
    }
    if(!context.target || !histStatsPanelModelHasContent(normalized) || !Shared.statsReporting || typeof Shared.statsReporting.restorePanelModel !== 'function'){
      return false;
    }
    const reportHost = ensureHistStatsReportHost(context.target);
    const restored = Shared.statsReporting.restorePanelModel(context.target, normalized, {
      ensureReportHost: reportHost ? () => reportHost : undefined,
      clearMainWhenMissing: false
    });
    state.lastStatsPanelModel = createDefaultHistStatsPanelModel(normalized);
    return !!(restored?.restoredMain || restored?.restoredReport || context.target.querySelector?.('.stats-table-card, .stats-report-panel, table'));
  }
  let histDataToolbarBound = false;
  const histDataToolbarLastActivationByTabId = new Map();
  let histFontEventBound = false;

  function scheduleHistViewRefresh(reason, extraOptions){
    const options = (extraOptions && typeof extraOptions === 'object') ? extraOptions : {};
    const nextReason = reason || options.reason || 'hist-view-refresh';
    const ownerTabId = normalizeHistSessionTabId(options.tabId || options.workspaceTabId || options.tab?.id || getHistActiveTabId() || null, {});
    const ownerSession = ownerTabId
      ? getHistSession(ownerTabId, { tabId: ownerTabId, reason: nextReason }, { create: false })
      : getActiveHistSessionForState();
    const normalizedReason = String(nextReason || '').toLowerCase();
    const passiveReason = normalizedReason.includes('restore')
      || normalizedReason.includes('payload')
      || normalizedReason.includes('programmatic')
      || normalizedReason.includes('auto')
      || normalizedReason.includes('init')
      || normalizedReason.includes('observer')
      || normalizedReason.includes('layout')
      || normalizedReason.includes('sync');
    const lifecycleMeta = {
      tabId: ownerTabId || getHistActiveTabId() || null,
      reason: nextReason,
      source: 'hist-view-refresh',
      forceDraw: options.force === true,
      userInitiated: options.userInitiated === true || (options.userInitiated !== false && !passiveReason)
    };
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('hist', lifecycleMeta)){
      histDebug('Debug: hist view refresh suppressed by lifecycle', { reason: nextReason, tabId: lifecycleMeta.tabId || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'hist', tabId: lifecycleMeta.tabId || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'hist-view-refresh' } });
      return;
    }
    const scheduleOptions = Object.assign({}, options, {
      viewOnly: true,
      renderImpact: options.renderImpact || 'layout',
      reason: nextReason,
      source: 'hist-view-refresh',
      tabId: ownerTabId || options.tabId || undefined,
      forceDraw: lifecycleMeta.forceDraw === true,
      userInitiated: lifecycleMeta.userInitiated === true
    });
    scheduleHistOwnerDraw(ownerSession || getActiveHistSessionForState(), scheduleOptions);
  }

  function isHistFontStyleEvent(detail){
    if(Shared.statsFigureSummary?.isSummaryStyleEvent?.(detail)){
      return false;
    }
    const scopeId = detail?.scopeId || null;
    const storeKey = typeof detail?.storeKey === 'string' ? detail.storeKey : '';
    return scopeId === 'hist' || storeKey.startsWith('hist::');
  }

  function ensureHistFontEventListener(){
    if(histFontEventBound || !global.document || typeof global.document.addEventListener !== 'function'){
      return;
    }
    global.document.addEventListener('fontControls:styleChanged', event => {
      const detail = event?.detail || {};
      if(!isHistFontStyleEvent(detail)){
        return;
      }
      scheduleHistViewRefresh('font-style-change', { tabId: detail.tabId || null });
    });
    histFontEventBound = true;
  }

  const histOverlayController = Shared.loadingOverlay?.createPendingController?.({
    component: 'hist',
    message: 'Rendering histogram...',
    isHeavy: Shared.loadingOverlay?.createTableHeavyPredicate?.({
      getHot: () => state.hot,
      startRow: 1,
      startCol: 0,
      rowThreshold: 5000,
      cellThreshold: 5000
    }),
    getTabId: () => getHistProjectionTabId() || null,
    getHost: () => (
      state.svgBox
      || queryHistRoot('#histGraphPanel .svgbox')
      || getHistNodeById('histGraphPanel')
    )
  });

  function markHistOverlayPending(reason){
    histOverlayController?.markPending(reason);
    histDebug('Debug: hist overlay pending flagged', { reason: reason || 'data-change' });
  }

  function queueHistOverlay(reason, options = {}){
    return histOverlayController?.queue(reason, options) || false;
  }

  function resolveHistOverlay(reason){
    histOverlayController?.resolve(reason);
  }

  function forceHistOverlay(reason, options = {}){
    return histOverlayController?.force(reason, options) || false;
  }


  function getHistFrequencyControls(){
    return {
      createMode: getHistNodeById('histFrequencyCreateMode'),
      tabulateMode: getHistNodeById('histFrequencyTabulateMode'),
      binningMode: getHistNodeById('histBinningMode'),
      binsCount: getHistNodeById('histBins'),
      binWidth: getHistNodeById('histBinWidth'),
      firstCenterAuto: getHistNodeById('histFirstBinCenterAuto'),
      firstCenter: getHistNodeById('histFirstBinCenter'),
      lastCenterAuto: getHistNodeById('histLastBinCenterAuto'),
      lastCenter: getHistNodeById('histLastBinCenter')
    };
  }

  function getHistDistributionCheckboxes(){
    const list = getHistNodeById('histDistributionList');
    if(!list || typeof list.querySelectorAll !== 'function'){
      return {};
    }
    const entries = {};
    list.querySelectorAll('input[data-dist-key]').forEach(input => {
      const key = String(input?.dataset?.distKey || '').trim();
      if(key){
        entries[key] = input;
      }
    });
    return entries;
  }

  function ensureHistDistributionOptionsForState(){
    const defaults = getDistributionOptions();
    const configured = Array.isArray(state.distributionOptions) ? state.distributionOptions : [];
    state.distributionOptions = mergeDistributionOptions(defaults, configured);
    return state.distributionOptions;
  }

  function projectHistDistributionControlsFromState(options = {}){
    if(typeof document === 'undefined'){
      return;
    }
    const distributionOptions = ensureHistDistributionOptionsForState();
    state.distributionSettings = normalizeHistDistributionSettingsForActiveMode(
      state.distributionSettings,
      state.plotMode,
      state.frequencySettings
    );
    state.distributionSettings.selections = mergeDistributionSelections(
      state.distributionSettings.selections || {},
      distributionOptions
    );

    const distListEl = getHistNodeById('histDistributionList');
    const currentInputs = getHistDistributionCheckboxes();
    const currentKeys = Object.keys(currentInputs).sort().join('|');
    const optionKeys = distributionOptions.map(opt => String(opt?.key || '')).filter(Boolean).sort().join('|');
    const shouldRebuild = !!options.rebuild || (distListEl && currentKeys !== optionKeys);

    if(distListEl && shouldRebuild){
      distListEl.innerHTML = '';
      const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
      distributionOptions.forEach(opt => {
        if(!opt?.key){
          return;
        }
        const wrapper = document.createElement('label');
        wrapper.className = 'hist-dist-option';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id = `histDist_${opt.key}`;
        input.dataset.distKey = opt.key;
        input.checked = !!state.distributionSettings.selections[opt.key];
        input.addEventListener('change', event => {
          runHistEventOwnerCallback(event, 'distribution-selection-change', owner => {
            const session = owner?.session || getActiveHistSessionForState();
            if(!session || !isHistSessionActiveForModuleState(session)){
              return;
            }
            state.distributionSettings = normalizeHistDistributionSettingsForActiveMode(
              state.distributionSettings,
              state.plotMode,
              state.frequencySettings
            );
            state.distributionSettings.selections = mergeDistributionSelections(
              state.distributionSettings.selections || {},
              state.distributionOptions || []
            );
            state.distributionSettings.selections[opt.key] = !!input.checked;
            if(debugEnabled){
              histDebug('Debug: hist distribution selection change', { key: opt.key, checked: input.checked });
            }
            projectHistDistributionControlsFromState({ rebuild: false });
            commitHistActiveStateToOwner(owner, { reason: 'distribution-selection-change' });
            scheduleHistOwnerDraw(owner, { reason: 'distribution-selection-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
          });
        });
        const swatch = document.createElement('span');
        swatch.className = 'hist-dist-swatch';
        swatch.dataset.distKey = opt.key;
        swatch.style.backgroundColor = opt.color;
        wrapper.appendChild(input);
        wrapper.appendChild(swatch);
        const text = document.createElement('span');
        text.textContent = opt.label || opt.key;
        wrapper.appendChild(text);
        distListEl.appendChild(wrapper);
      });
      if(debugEnabled){
        histDebug('Debug: hist distribution controls rebuilt from session', {
          options: distributionOptions.map(opt => opt?.key).filter(Boolean),
          selected: Object.keys(state.distributionSettings.selections || {}).filter(key => state.distributionSettings.selections[key])
        });
      }
    }

    const inputs = getHistDistributionCheckboxes();
    Object.entries(inputs).forEach(([key, input]) => {
      input.checked = !!state.distributionSettings.selections[key];
    });
    const colorByKey = {};
    distributionOptions.forEach(option => {
      if(option?.key){
        colorByKey[option.key] = option.color;
      }
    });
    distListEl?.querySelectorAll?.('.hist-dist-swatch[data-dist-key]')?.forEach(node => {
      const key = node.dataset ? node.dataset.distKey : '';
      if(key && colorByKey[key]){
        node.style.backgroundColor = colorByKey[key];
      }
    });
    const pdfInput = getHistNodeById('histShowPdf');
    const cdfInput = getHistNodeById('histShowCdf');
    if(pdfInput){
      pdfInput.checked = !!state.distributionSettings.showPdf;
    }
    if(cdfInput){
      cdfInput.checked = !!state.distributionSettings.showCdf;
    }
  }

  function normalizeHistDistributionSettingsForActiveMode(settings = state.distributionSettings, mode = state.plotMode, frequencySettings = state.frequencySettings){
    const plotMode = normalizeHistPlotMode(mode);
    const frequency = sanitizeHistFrequencySettings(frequencySettings || {});
    const options = ensureHistDistributionOptionsForState();
    const next = {
      ...createDefaultDistributionSettings(),
      ...(settings && typeof settings === 'object' ? cloneSimple(settings) || settings : {})
    };
    next.selections = mergeDistributionSelections(next.selections || {}, options);

    // PDF/CDF availability is a function of the active plot mode, not a durable
    // user preference from another tab. Keep the session state legal before
    // projecting controls so a reused same-component DOM cannot display stale
    // overlays from the previously active Histogram tab.
    if(plotMode === HIST_PLOT_MODE_DENSITY){
      next.showCdf = false;
    }else if(frequency.createMode === HIST_FREQUENCY_CREATE_MODE.cumulative){
      next.showPdf = false;
    }
    return next;
  }

  function histLegendIntent(config){
    return { showLegend: config.showLegend !== false, legendUserOverride: config.legendUserOverride === true };
  }

  // A single series starts without a legend. Explicit choices survive changes
  // in series count, and remain dormant while panels use their own titles.
  function histLegendChecked(settings, seriesCount){
    return settings.showLegend !== false && (seriesCount !== 1 || settings.legendUserOverride === true);
  }

  function projectHistLegendControl(owner, seriesCount){
    if(seriesCount !== undefined) owner.cache.legendSeriesCount = seriesCount;
    const input = getHistNodeById('histShowLegend', owner.tabId);
    if(input) input.checked = histLegendChecked(owner.state, owner.cache.legendSeriesCount);
    projectHistBarControls(owner);
  }

  function commitHistLegendVisibility(owner, visible){
    if(isHistPanelDisplayActive(owner.state.seriesLayout)) return false;
    const next = { showLegend: visible, legendUserOverride: true };
    return commitHistPresentation(owner, 'legend-visibility', {
      read: () => histLegendIntent(owner.state), next,
      selectConfig: histLegendIntent, configChange: next,
      project(intent){
        Object.assign(owner.state, intent);
        if(isHistSessionActiveForModuleState(owner)){
          Object.assign(state, intent);
          projectHistLegendControl(owner);
        }
      },
    });
  }

  function commitHistLegendLayout(owner, value){
    const next = chartStyle.normalizeLegendLayout(value);
    return commitHistPresentation(owner, 'legend-layout', {
      read: () => normalizeHistRuntimeControls(owner?.state?.runtimeControls || {}).legendLayout,
      next,
      selectConfig: config => {
        const layout = chartStyle.normalizeLegendLayout(config?.legendLayout);
        return layout ? { legendLayout: layout } : {};
      },
      configChange: next ? { legendLayout: next } : {},
      project(layout){
        const normalized = chartStyle.normalizeLegendLayout(layout);
        owner.state.runtimeControls = normalizeHistRuntimeControls({ ...(owner.state.runtimeControls || {}), legendLayout: normalized });
        owner.updatedAt = Date.now();
        if(isHistSessionActiveForModuleState(owner)){
          state.runtimeControls = normalizeHistRuntimeControls({ ...(state.runtimeControls || {}), legendLayout: normalized });
          Shared.graphPresentationToolbar?.refresh?.();
        }
      }
    });
  }

  function commitHistLabelPosition(owner, key, value){
    return commitHistPresentation(owner, key + '-position', {
      read: () => normalizeHistLabelPositions(getHistLabelsState(owner)?.positions || state.labelPositions)[key] ?? null,
      next: value,
      selectConfig: config => Object.hasOwn(config.labelPositions || {}, key)
        ? { labelPositions: { [key]: config.labelPositions[key] } } : {},
      configChange: { labelPositions: { [key]: value } },
      project(position){
        patchHistLabelPosition(owner, key, position, { reason: 'hist-' + key + '-position' });
        if(isHistSessionActiveForModuleState(owner)) Shared.graphPresentationToolbar?.refresh?.();
      }
    });
  }

  function commitHistPresentation(owner, name, fields){
    const tab = global.Main.session.getActiveTab();
    if(tab?.id !== owner.tabId) return false;
    const reason = 'hist-' + name;
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      ...fields, tab, reason, label: 'hist:' + name, scope: 'histGraphPanel',
      isLive: () => histSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => hist.getPayload({ tab, tabId: owner.tabId }),
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('hist', { tabId: owner.tabId, reason });
        if(isHistSessionActiveForModuleState(owner)){
          scheduleHistOwnerDraw({ session: owner, tabId: owner.tabId }, {
            reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true
          });
        }
      }
    });
  }

  function syncHistSeriesLayoutControls(){
    if(typeof document === 'undefined'){
      return;
    }
    const settings = sanitizeHistSeriesLayout(state.seriesLayout || {});
    state.seriesLayout = settings;
    projectHistBarControls(getActiveHistSessionForState());
    const displaySelect = getHistNodeById('histSeriesDisplay');
    const panelLayoutRow = getHistNodeById('histPanelLayoutRow');
    const arrangementControl = getHistNodeById('histPanelArrangementCtl');
    const arrangementSelect = getHistNodeById('histPanelArrangement');
    const sharedYControl = getHistNodeById('histSharedYScaleCtl');
    const sharedYInput = getHistNodeById('histSharedYScale');
    const legendInput = getHistNodeById('histShowLegend');
    const panelsActive = settings.display === HIST_SERIES_DISPLAY_PANELS;
    if(displaySelect){
      displaySelect.value = settings.display;
      displaySelect.disabled = false;
      displaySelect.title = '';
    }
    if(panelLayoutRow){
      panelLayoutRow.hidden = !panelsActive;
      panelLayoutRow.setAttribute('aria-hidden', panelsActive ? 'false' : 'true');
    }
    if(arrangementControl){
      arrangementControl.hidden = panelLayoutRow ? false : !panelsActive;
      arrangementControl.setAttribute('aria-hidden', panelsActive ? 'false' : 'true');
    }
    if(arrangementSelect){
      arrangementSelect.value = settings.arrangement;
      arrangementSelect.disabled = !panelsActive;
    }
    if(sharedYControl){
      sharedYControl.hidden = panelLayoutRow ? false : !panelsActive;
      sharedYControl.setAttribute('aria-hidden', panelsActive ? 'false' : 'true');
    }
    if(sharedYInput){
      sharedYInput.checked = settings.sharedY !== false;
      sharedYInput.disabled = !panelsActive;
    }
    if(legendInput){
      legendInput.disabled = panelsActive;
      const title = panelsActive ? 'Each panel is identified by its series title; a legend is not needed.' : '';
      legendInput.title = title;
      const label = legendInput.closest('label');
      if(label){ label.title = title; }
    }
  }

  function syncHistPlotModeControls(){
    if(typeof document === 'undefined'){
      return;
    }
    const mode = normalizeHistPlotMode(state.plotMode);
    const densityMode = mode === HIST_PLOT_MODE_DENSITY;
    const frequencySettings = sanitizeHistFrequencySettings(state.frequencySettings);
    state.distributionSettings = normalizeHistDistributionSettingsForActiveMode(state.distributionSettings, mode, frequencySettings);
    const plotModeSelect = getHistNodeById('histPlotMode');
    if(plotModeSelect && plotModeSelect.value !== mode){
      plotModeSelect.value = mode;
    }
    const binsFieldset = getHistNodeById('histBinsFieldset');
    if(binsFieldset){
      binsFieldset.hidden = densityMode;
      binsFieldset.setAttribute('aria-hidden', densityMode ? 'true' : 'false');
    }
    const histBinsInput = getHistNodeById('histBins');
    if(histBinsInput){
      const countMode = frequencySettings.binningMode === HIST_BINNING_MODE.count;
      histBinsInput.disabled = densityMode || !countMode;
    }
    const binsCountCtl = getHistNodeById('histBinsCountCtl');
    if(binsCountCtl){
      binsCountCtl.hidden = frequencySettings.binningMode !== HIST_BINNING_MODE.count;
      binsCountCtl.setAttribute('aria-hidden', binsCountCtl.hidden ? 'true' : 'false');
    }
    const binWidthCtl = getHistNodeById('histBinWidthCtl');
    if(binWidthCtl){
      binWidthCtl.hidden = frequencySettings.binningMode !== HIST_BINNING_MODE.width;
      binWidthCtl.setAttribute('aria-hidden', binWidthCtl.hidden ? 'true' : 'false');
    }
    const centerRow = getHistNodeById('histBinCentersRow');
    const showCenters = [HIST_BINNING_MODE.auto, HIST_BINNING_MODE.width].includes(frequencySettings.binningMode);
    if(centerRow){
      centerRow.hidden = !showCenters || densityMode;
      centerRow.setAttribute('aria-hidden', centerRow.hidden ? 'true' : 'false');
    }
    const firstCenterInput = getHistNodeById('histFirstBinCenter');
    const firstCenterAuto = getHistNodeById('histFirstBinCenterAuto');
    if(firstCenterInput){
      firstCenterInput.disabled = densityMode || !showCenters || !!firstCenterAuto?.checked;
    }
    const lastCenterInput = getHistNodeById('histLastBinCenter');
    const lastCenterAuto = getHistNodeById('histLastBinCenterAuto');
    if(lastCenterInput){
      lastCenterInput.disabled = densityMode || !showCenters || !!lastCenterAuto?.checked;
    }
    const cdfInput = getHistNodeById('histShowCdf');
    const pdfInput = getHistNodeById('histShowPdf');
    const cumulativeMode = frequencySettings.createMode === HIST_FREQUENCY_CREATE_MODE.cumulative;
    const disablePdf = !densityMode && cumulativeMode;
    if(pdfInput){
      pdfInput.disabled = disablePdf;
      pdfInput.checked = !!state.distributionSettings.showPdf;
      const title = disablePdf ? 'PDF overlay is disabled for cumulative frequency mode.' : '';
      pdfInput.title = title;
      const label = pdfInput.closest('label');
      if(label){
        label.title = title;
      }
    }
    if(cdfInput){
      cdfInput.disabled = densityMode;
      cdfInput.checked = !!state.distributionSettings.showCdf;
      const title = densityMode ? 'CDF overlay is only available in histogram mode.' : '';
      cdfInput.title = title;
      const label = cdfInput.closest('label');
      if(label){
        label.title = title;
      }
    }
    syncHistSeriesLayoutControls();
  }

  function syncHistFrequencyControls(){
    if(typeof document === 'undefined'){
      return;
    }
    const settings = sanitizeHistFrequencySettings(state.frequencySettings);
    state.frequencySettings = settings;
    const inputs = getHistFrequencyControls();
    if(inputs.createMode && inputs.createMode.value !== settings.createMode){
      inputs.createMode.value = settings.createMode;
    }
    if(inputs.tabulateMode && inputs.tabulateMode.value !== settings.tabulateMode){
      inputs.tabulateMode.value = settings.tabulateMode;
    }
    if(inputs.binningMode && inputs.binningMode.value !== settings.binningMode){
      inputs.binningMode.value = settings.binningMode;
    }
    if(inputs.binWidth){
      // The manual-width field remains usable when auto-binning is selected;
      // never project null into a numeric input as the literal string "null".
      inputs.binWidth.value = String(settings.manualBinWidth
        ?? sanitizePositiveFinite(inputs.binWidth.value)
        ?? 1);
    }
    if(inputs.firstCenterAuto){
      inputs.firstCenterAuto.checked = settings.firstCenterAuto !== false;
    }
    if(inputs.lastCenterAuto){
      inputs.lastCenterAuto.checked = settings.lastCenterAuto !== false;
    }
    if(inputs.firstCenter){
      inputs.firstCenter.value = settings.firstCenter == null ? '' : String(settings.firstCenter);
    }
    if(inputs.lastCenter){
      inputs.lastCenter.value = settings.lastCenter == null ? '' : String(settings.lastCenter);
    }
    syncHistPlotModeControls();
  }

  function applyHistPlotMode(mode, options = {}){
    const previousMode = normalizeHistPlotMode(state.plotMode);
    const nextMode = normalizeHistPlotMode(mode);
    state.plotMode = nextMode;
    const previousYDefault = getHistDefaultYLabel(previousMode, state.frequencySettings);
    const nextYDefault = getHistDefaultYLabel(nextMode, state.frequencySettings);
    if(options.syncDefaults !== false){
      if(state.titleAuto || state.titleText === getHistDefaultTitle(previousMode)){
        state.titleText = getHistDefaultTitle(nextMode);
        state.titleAuto = true;
      }
      if(state.yLabelAuto || state.yLabelText === previousYDefault){
        state.yLabelText = nextYDefault;
        state.yLabelAuto = true;
      }
    }
    syncHistPlotModeControls();
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      histDebug('Debug: hist plot mode applied', {
        previousMode,
        mode: nextMode,
        titleAuto: state.titleAuto,
        yLabelAuto: state.yLabelAuto
      });
    }
    if(options.schedule !== false){
      scheduleActiveHistDraw(Shared.componentLifecycle.createStructuralDrawOptions('hist-plot-mode-change'));
    }
  }

  function applyHistFrequencySettings(nextSettings, options = {}){
    const previous = sanitizeHistFrequencySettings(state.frequencySettings);
    const merged = sanitizeHistFrequencySettings({ ...previous, ...(nextSettings || {}) });
    state.frequencySettings = merged;
    if(state.yLabelAuto || state.yLabelText === getHistDefaultYLabel(state.plotMode, previous)){
      state.yLabelText = getHistDefaultYLabel(state.plotMode, merged);
      state.yLabelAuto = true;
    }
    syncHistFrequencyControls();
    if(options.schedule !== false){
      scheduleActiveHistDraw({ reason: 'hist-frequency-settings-change', renderImpact: 'analysis' });
    }
  }

  function syncHistStatsControls(seriesCount){
    if(typeof document === 'undefined'){
      return;
    }
    const diagnosticsSelect = getHistNodeById('histStatsDiagnosticsMode');
    const comparisonSelect = getHistNodeById('histStatsComparisonMode');
    const resolvedDiagnostics = sanitizeHistDiagnosticsMode(state.statsSettings?.diagnosticsMode);
    const resolvedComparison = sanitizeHistComparisonMode(state.statsSettings?.comparisonMode);
    if(diagnosticsSelect && diagnosticsSelect.value !== resolvedDiagnostics){
      diagnosticsSelect.value = resolvedDiagnostics;
    }
    if(comparisonSelect && comparisonSelect.value !== resolvedComparison){
      comparisonSelect.value = resolvedComparison;
    }
    const comparisonLabel = comparisonSelect?.closest('label') || null;
    const count = Number.isFinite(seriesCount) ? Number(seriesCount) : NaN;
    const needsTwoSeries = resolvedComparison === 'ks' && Number.isFinite(count) && count !== 2;
    const title = needsTwoSeries ? 'Kolmogorov-Smirnov comparison requires exactly two visible series.' : '';
    if(comparisonSelect){
      comparisonSelect.title = title;
    }
    if(comparisonLabel){
      comparisonLabel.title = title;
    }
    const calculateButton = getHistNodeById('histComputeStats');
    const hasSelectedAnalysis = resolvedDiagnostics !== 'off' || resolvedComparison !== 'off';
    if(calculateButton){
      const hasSeries = Number.isFinite(count) && count > 0;
      const selectionValid = resolvedComparison !== 'ks' || (Number.isFinite(count) && count === 2);
      const owner = getActiveHistSessionForState();
      const pending = owner?.timers?.statsCalculationPending === true;
      const current = !!owner?.results?.analysisModel
        && owner.results.analysisModel.signature === owner.results.statsPanelModel?.analysisSignature;
      Shared.statsReporting.projectCalculationAction(calculateButton, {
        disabled: pending || !hasSelectedAnalysis || !hasSeries || !selectionValid,
        component: 'hist', owner,
        phase: pending ? 'calculating' : current ? 'current' : undefined
      });
      calculateButton.title = !hasSelectedAnalysis
        ? 'Select diagnostics or a comparison to calculate statistics.'
        : (!hasSeries
          ? 'Add numeric data before calculating statistics.'
          : (selectionValid ? '' : title));
    }
    const status = getHistNodeById('histStatsStatus');
    if(status && !hasSelectedAnalysis){
      status.textContent = 'Descriptive results are available; select an optional analysis to run tests.';
    }
    ensureHistStatsInferenceControls()?.refresh?.();
    renderHistStatsAdvisor(getActiveHistSessionForState());
  }

  function syncHistRuntimeControlsFromState(seriesCount){
    if(typeof document === 'undefined'){
      return;
    }
    state.plotMode = normalizeHistPlotMode(state.plotMode);
    state.frequencySettings = sanitizeHistFrequencySettings(state.frequencySettings);
    state.statsSettings = {
      ...createDefaultHistStatsSettings(),
      ...(state.statsSettings && typeof state.statsSettings === 'object' ? state.statsSettings : {})
    };
    ensureHistDistributionOptionsForState();
    state.distributionSettings = normalizeHistDistributionSettingsForActiveMode(
      state.distributionSettings,
      state.plotMode,
      state.frequencySettings
    );

    const plotModeSelect = getHistNodeById('histPlotMode');
    if(plotModeSelect){
      plotModeSelect.value = state.plotMode;
    }
    const legendOwner = getActiveHistSessionForState();
    if(legendOwner) projectHistLegendControl(legendOwner);
    syncHistSeriesLayoutControls();
    const controls = normalizeHistRuntimeControls(state.runtimeControls || {});
    state.runtimeControls = controls;
    const hasControl = key => Object.prototype.hasOwnProperty.call(controls, key);
    const setChecked = (id, key) => {
      const input = getHistNodeById(id);
      if(input && hasControl(key)){
        input.checked = !!controls[key];
      }
    };
    const setValue = (id, key) => {
      const input = getHistNodeById(id);
      if(input && hasControl(key) && controls[key] != null){
        input.value = String(controls[key]);
      }
    };
    setChecked('histShowGrid', 'showGrid');
    setChecked('histShowFrame', 'showFrame');
    Shared.cartesianAxisPresentationControls.project(getHistAxisPresentationHost(), controls.axisPresentation2d, { showFrame: controls.showFrame });
    setChecked('histShowStatsSummary', 'showStatsSummary');
    setChecked('histLogY', 'logY');
    setValue('histBins', 'bins');
    setValue('histXMin', 'xMin');
    setValue('histXMax', 'xMax');
    setValue('histYMax', 'yMax');
    const fontInput = getHistNodeById('histFontSize');
    const fontLabel = getHistNodeById('histFontSizeVal');
    if(fontInput && hasControl('fontSize') && controls.fontSize != null){
      fontInput.value = String(controls.fontSize);
      if(fontInput.dataset){
        fontInput.dataset.fontBasePt = String(fontInput.value);
      }
      chartStyle.renderFontSizeLabel({ element: fontLabel, pt: Number(fontInput.value), input: fontInput, manual: true });
    }
    syncHistFrequencyControls();

    projectHistDistributionControlsFromState({ rebuild: false });
    syncHistStatsControls(seriesCount);
  }

  function ensureHistLegendControlPlacement(session = null){
    const owner = ensureHistSessionOwnershipShape(session || getActiveHistSessionForState());
    if(owner?.tabId && !isHistSessionActiveForModuleState(owner)){
      return null;
    }
    const svgBox = state.svgBox || state.layout?.elements?.svgBox || queryHistRoot('#histGraphPanel .svgbox');
    const legendControl = getHistNodeById('histShowLegend')?.closest?.('label') || null;
    if(!svgBox || !legendControl || typeof Shared.resizer?.ensureLegendControlPlacement !== 'function'){
      return null;
    }
    const menu = Shared.resizer.ensureLegendControlPlacement({
      svgBox,
      control: legendControl,
      debugLabel: 'hist-legend'
    });
    if(owner?.refs){
      owner.refs.showLegend = getHistNodeById('histShowLegend');
      owner.refs.legendControl = legendControl;
    }
    return menu;
  }

  let histNoticeBoundWidth = null;
  const syncHistAutoDrawNoticeWidth = (reason) => {
    const svgBox = state.svgBox || state.layout?.elements?.svgBox || queryHistRoot('#histGraphPanel .svgbox');
    const renderRow = histRenderRowEl || getHistNodeById('histRenderRow');
    if(!svgBox || !renderRow){
      return;
    }
    const rect = svgBox.getBoundingClientRect?.();
    const width = Math.round(rect?.width || svgBox.clientWidth || svgBox.offsetWidth || 0);
    if(!width){
      return;
    }
    const widthPx = `${width}px`;
    if(renderRow.style.maxWidth !== widthPx){
      renderRow.style.maxWidth = widthPx;
      renderRow.style.width = '100%';
    }
    if(histAutoDrawNoticeEl && histAutoDrawNoticeEl.style.maxWidth !== widthPx){
      histAutoDrawNoticeEl.style.maxWidth = widthPx;
    }
    if(histNoticeBoundWidth !== width){
      histNoticeBoundWidth = width;
      histDebug('Debug: hist auto draw notice width synced', { width, reason: reason || null });
    }
  };
  const scheduleHistNoticeWidth = (() => {
    let lastReason = 'frame';
    const debounced = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(hist, 'hist', () => syncHistAutoDrawNoticeWidth(lastReason), { reason: 'hist-notice-width' })
      : null;
    return reason => {
      lastReason = reason || 'frame';
      if(debounced){
        debounced({ tabId: getHistActiveTabId() || null, reason: 'hist-notice-width' });
        return;
      }
      syncHistAutoDrawNoticeWidth(lastReason);
    };
  })();

  function shouldSkipHistHotSchedule(scheduleMeta){
    const source = String(scheduleMeta?.source || '').trim();
    if(source === HIST_LOAD_SOURCE_FREQUENCY_SYNC || source === HIST_LOAD_SOURCE_FREQUENCY_TAB_ACTIVATE){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        histDebug('Debug: hist skipped rescheduled draw for derived grid sync', { source });
      }
      return true;
    }
    const hot = state.ensureHotForActiveTab?.() || state.hot || null;
    const hotOwner = getHistHotOwnerTabId(hot);
    const manager = hot?.__histDataViewsManager || null;
    if(hotOwner && getHistActiveTabId() && hotOwner !== getHistActiveTabId()){
      histDebug('Debug: hist skipped schedule for non-active HOT owner', {
        hotOwner,
        activeTabId: getHistActiveTabId(),
        source: source || null
      });
      return true;
    }
    const activeView = manager?.getActiveView?.() || null;
    if(isHistFrequencyTableDataView(activeView)){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        histDebug('Debug: hist skipped schedule while derived frequency tab is active', {
          source: source || null,
          reason: scheduleMeta?.reason || null,
          viewId: activeView?.id || null
        });
      }
      return true;
    }
    return false;
  }

  function activateHistDataToolbar(reason){
    const now = Date.now();
    const tabId = String(getHistActiveTabId() || 'global');
    const lastActivation = Number(histDataToolbarLastActivationByTabId.get(tabId)) || 0;
    if(now - lastActivation < 80){
      return false;
    }
    histDataToolbarLastActivationByTabId.set(tabId, now);
    const activated = !!Shared.workspaceToolbar?.activateSection?.('hist', 'Data');
    if(activated){
      histDebug('Debug: hist data toolbar activated', { reason: reason || 'unknown' });
    }
    return activated;
  }

  function ensureHistDataViewsForHot(hotInstance, options = {}){
    const owner = getHistCallbackOwner({
      hot: hotInstance,
      tabId: options.tabId || getHistHotOwnerTabId(hotInstance) || getHistActiveTabId() || null,
      reason: options.reason || 'hist-dataviews-manager'
    });
    const ownerTabId = owner.session?.tabId || owner.tabId || getHistHotOwnerTabId(hotInstance) || getHistProjectionTabId() || null;
    const hostWrapper = options.wrapper || getHistNodeById('histHotWrapper');
    const hostContainer = options.container || hotInstance?.__histHostContainer || getHistNodeById('histHot');
    const manager = Shared.componentLifecycle?.ensureOwnedDataViewsManager?.({
      hotInstance,
      componentKey: 'hist',
      managerField: '__histDataViewsManager',
      ownerTabId,
      hostContainerField: '__histHostContainer',
      wrapper: hostWrapper,
      container: hostContainer,
      createOptions: {
        componentKey: 'hist',
        maxViews: HIST_DATA_VIEW_MAX,
        initialData: hotInstance?.getData?.() || [],
        onComputedInvalidated({ affected }){
          if(!affected.some(item => item.type === HIST_FREQUENCY_TABLE_TRANSFORM)) return;
          const currentOwner = getHistCallbackOwner({
            hot: hotInstance,
            tabId: getHistHotOwnerTabId(hotInstance) || owner.tabId || null,
            reason: 'hist-computed-source-change'
          });
          if(!currentOwner?.session) return;
          if(!isHistCallbackOwnerActive(currentOwner)){
            commitHistOwnerHotRuntime(currentOwner, {
              reason: 'hist-computed-source-change-inactive',
              refreshDataViews: true, drawPending: true
            });
            return;
          }
          scheduleHistOwnerDraw(currentOwner, {
            reason: 'computed-source-change', renderImpact: 'structural'
          });
        },
        onActiveViewChanged(view, meta){
          if(!view || !hotInstance || typeof hotInstance.loadData !== 'function'){
            return;
          }
          const viewOwner = getHistCallbackOwner({
            hot: hotInstance,
            tabId: getHistHotOwnerTabId(hotInstance) || owner.tabId || null,
            reason: 'hist-dataview-switch'
          });
          if(!isHistCallbackOwnerActive(viewOwner)){
            commitHistOwnerHotRuntime(viewOwner, {
              reason: 'hist-dataview-switch-inactive',
              refreshDataViews: true
            });
            histDebug('Debug: hist DataViews activation ignored for inactive owner', {
              ownerTabId: viewOwner.tabId || null,
              activeTabId: getHistActiveTabId() || null,
              viewId: view?.id || null
            });
            return;
          }
          const isFrequencyView = isHistFrequencyTableDataView(view);
          const loadSource = isFrequencyView
            ? HIST_LOAD_SOURCE_FREQUENCY_TAB_ACTIVATE
            : HIST_LOAD_SOURCE_DATA_VIEW_SWITCH;
          Shared.dataViews.applyViewToTable(hotInstance, view, {
            loadOptions: {
              source: loadSource
            },
            suppressLoadSchedule: !isFrequencyView,
            exclusionSource: loadSource,
            filterReason: loadSource
          });
          const committedSession = commitHistOwnerHotRuntime(viewOwner, {
            reason: isFrequencyView ? 'hist-frequency-dataview-switch' : 'hist-dataview-switch',
            refreshDataViews: true,
            drawPending: !isFrequencyView
          });
          if(!isFrequencyView){
            invalidateHistStatsAnalysis(committedSession);
          }
          persistHistOwnerState(viewOwner, committedSession, isFrequencyView
            ? 'hist-frequency-dataview-switch'
            : 'hist-dataview-switch');
          if(!isFrequencyView){
            markHistOverlayPending('data-view-switch');
            scheduleHistOwnerDraw(viewOwner, {
              reason: 'data-view-switch',
              renderImpact: 'structural',
              userInitiated: String(meta?.reason || '').trim().toLowerCase() === 'tab-click'
            });
          }
        },
        onInteraction(){
          runHistOwnedCallback(owner, () => activateHistDataToolbar('data-tab-interaction'), { reason: 'data-tab-interaction' });
        }
      },
      onCreated(managerInstance){
        histDebug('Debug: hist data views manager created', {
          tabId: getHistHotOwnerTabId(hotInstance) || managerInstance?.__histTabId || null
        });
      }
    });
    if(!manager){
      return null;
    }
    const session = owner.session || getActiveHistSessionForState();
    if(session){
      session.managers.dataViews = histDataViewsManagerBelongsToSession(manager, session) ? manager : session.managers.dataViews || null;
      session.managers.hot = hotInstance || session.managers.hot || null;
      session.updatedAt = Date.now();
    }
    return manager;
  }

  function syncHistActiveDataViewFromHot(hotInstance, reason){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function'){
      return;
    }
    const hotOwner = getHistHotOwnerTabId(hot);
    const activeTabId = getHistActiveTabId();
    if(hotOwner && activeTabId && hotOwner !== activeTabId){
      histDebug('Debug: hist active DataView sync skipped for inactive HOT owner', { hotOwner, activeTabId, reason: reason || null });
      return;
    }
    Shared.componentLifecycle?.refreshOwnedDataViewsManagerFromHot?.({
      hotInstance: hot,
      componentKey: 'hist',
      managerField: '__histDataViewsManager',
      reason
    });
  }

  function isHistFrequencyTableDataView(view){
    return !!(view && view.kind === 'derived' && view.transformSpec?.type === HIST_FREQUENCY_TABLE_TRANSFORM);
  }

  function resolveHistViewContext(hotInstance){
    const hot = hotInstance || state.ensureHotForActiveTab?.() || state.hot || null;
    return dataViewsApi.resolveAnalysisSourceContext(hot, hot?.__histDataViewsManager || null, isHistFrequencyTableDataView);
  }

  function trimHistViewMatrix(matrix){
    if(!Array.isArray(matrix)){
      return [];
    }
    let rowEnd = matrix.length;
    while(rowEnd > 0){
      const row = Array.isArray(matrix[rowEnd - 1]) ? matrix[rowEnd - 1] : [];
      const hasData = row.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== '');
      if(hasData){
        break;
      }
      rowEnd -= 1;
    }
    const trimmedRows = matrix.slice(0, rowEnd).map(row => Array.isArray(row) ? row.slice() : []);
    let colEnd = 0;
    trimmedRows.forEach(row => {
      for(let col = row.length - 1; col >= 0; col -= 1){
        const cell = row[col];
        if(cell !== null && cell !== undefined && String(cell).trim() !== ''){
          colEnd = Math.max(colEnd, col + 1);
          break;
        }
      }
    });
    return trimmedRows.map(row => row.slice(0, colEnd));
  }

  function areHistViewMatricesEqual(left, right){
    const areCellsEqual = (leftValue, rightValue) => {
      if(leftValue === rightValue){
        return true;
      }
      if(Number.isNaN(leftValue) && Number.isNaN(rightValue)){
        return true;
      }
      const leftNumeric = Number(leftValue);
      const rightNumeric = Number(rightValue);
      const leftIsNumeric = Number.isFinite(leftNumeric) && String(leftValue ?? '').trim() !== '';
      const rightIsNumeric = Number.isFinite(rightNumeric) && String(rightValue ?? '').trim() !== '';
      if(leftIsNumeric && rightIsNumeric){
        return Math.abs(leftNumeric - rightNumeric) <= 1e-12;
      }
      const leftText = leftValue == null ? '' : String(leftValue).trim();
      const rightText = rightValue == null ? '' : String(rightValue).trim();
      return leftText === rightText;
    };
    const normalizedLeft = trimHistViewMatrix(left);
    const normalizedRight = trimHistViewMatrix(right);
    if(!Array.isArray(normalizedLeft) || !Array.isArray(normalizedRight) || normalizedLeft.length !== normalizedRight.length){
      return false;
    }
    for(let rowIndex = 0; rowIndex < normalizedLeft.length; rowIndex += 1){
      const leftRow = normalizedLeft[rowIndex];
      const rightRow = normalizedRight[rowIndex];
      if(!Array.isArray(leftRow) || !Array.isArray(rightRow) || leftRow.length !== rightRow.length){
        return false;
      }
      for(let colIndex = 0; colIndex < leftRow.length; colIndex += 1){
        const leftValue = leftRow[colIndex];
        const rightValue = rightRow[colIndex];
        if(!areCellsEqual(leftValue, rightValue)){
          return false;
        }
      }
    }
    return true;
  }

  function syncHistFrequencyTableDataView(model, settings, context){
    const {manager, hot, publicationOwner, sourceViewId, sourceRevision} = context;
    if(!manager || !publicationOwner) return false;
    const computationKey = 'hist:frequency-table';
    const operation = { computationKey, sourceViewId, expectedSourceRevision: sourceRevision };
    const retire = model?.type !== 'frequency';
    if(retire && !manager.getViews().some(isHistFrequencyTableDataView)){
      return true;
    }
    const data = retire ? null : buildHistFrequencyTableViewData(model);
    if(!retire && !data?.length) return false;
    const prepared = manager.prepareComputedPublication([retire ? {
      ...operation, retire: true, transformType: HIST_FREQUENCY_TABLE_TRANSFORM
    } : {
      ...operation, data, title: buildHistFrequencyTableViewTitle(settings),
      transformSpec: buildHistFrequencyTransformSpec(settings),
      summary: buildHistFrequencyTableSummary(model, settings),
      shareExclusions: false, exclusions: null, activate: false
    }]);
    if(!prepared || !global.Main.session.publishDerivedTabPayload(publicationOwner, {}, {
      computedPublication: prepared, reason: retire ? 'hist-frequency-view-remove' : 'hist-frequency-view-sync',
      acceptUnchanged: true
    })) return false;
    if(retire) return true;
    // Notification can activate another tab before the grid projection.
    if(!isHistSessionActiveForModuleState(context.drawSession)) return true;
    const published = prepared.getResult(computationKey);
    if(String(manager.getActiveViewId?.() || '') === published.id
      && hot && typeof hot.loadData === 'function'){
      const currentData = typeof hot.getData === 'function' ? hot.getData() : null;
      if(!areHistViewMatricesEqual(currentData, data)){
        hot.loadData(data, { source: HIST_LOAD_SOURCE_FREQUENCY_SYNC });
      }
      if(typeof hot.applyExclusions === 'function'){
        hot.applyExclusions(null, { silent: true, source: HIST_LOAD_SOURCE_FREQUENCY_SYNC });
      }
    }
    return true;
  }

  function applyHistTransformToNewView(transformSpec, options = {}){
    const owner = getHistCallbackOwner({ reason: options.reason || 'toolbar-transform' });
    if(!isHistCallbackOwnerActive(owner)){
      return false;
    }
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(!hot){
      return false;
    }
    const manager = ensureHistDataViewsForHot(hot, {
      wrapper: getHistNodeById('histHotWrapper'),
      container: hot.__histHostContainer || getHistNodeById('histHot')
    });
    if(!manager || typeof manager.applyTransform !== 'function'){
      console.warn('hist data transform skipped: Shared.dataViews unavailable');
      return false;
    }
    syncHistActiveDataViewFromHot(hot, 'transform-before');
    const transformRequest = {
      title: options.title,
      reason: options.reason || 'toolbar-transform',
      transformOptions: Object.assign({}, HIST_TRANSFORM_SCOPE_DEFAULT, options.transformOptions || {})
    };
    const linked = Shared.workspaceToolbar.submitLinkedTransform('hist', hot, manager, transformSpec, transformRequest);
    if(linked) return linked;
    const result = manager.applyTransform(transformSpec, transformRequest);
    if(!result?.ok){
      const message = result?.error || 'Transformation failed.';
      if(typeof global.alert === 'function'){
        global.alert(`Unable to transform data: ${message}`);
      }
      histDebug('Debug: hist transform failed', {
        message,
        transform: transformSpec?.type || null
      });
      return false;
    }
    activateHistDataToolbar('transform-applied');
    histDebug('Debug: hist transform created view', {
      title: result?.view?.title || null,
      summary: result?.result?.summary || null
    });
    return true;
  }

  function promptHistCustomExpression(){
    const toolbarApi = Shared.workspaceToolbar || null;
    const expression = String(toolbarApi?.getCustomTransformExpression?.('hist') || '').trim();
    if(expression){
      return expression;
    }
    toolbarApi?.openCustomTransformEditor?.('hist');
    if(typeof global.alert === 'function'){
      global.alert('Enter a custom transformation formula using x, then click "Apply custom".');
    }
    return null;
  }

  function applyHistTransformPipelineToNewView(transformSpecs, options = {}){
    const owner = getHistCallbackOwner({ reason: options.reason || 'toolbar-transform-pipeline' });
    if(!isHistCallbackOwnerActive(owner)){
      return false;
    }
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(!hot){
      return false;
    }
    const manager = ensureHistDataViewsForHot(hot, {
      wrapper: getHistNodeById('histHotWrapper'),
      container: hot.__histHostContainer || getHistNodeById('histHot')
    });
    if(!manager || typeof manager.applyPipeline !== 'function'){
      console.warn('hist data transform pipeline skipped: Shared.dataViews unavailable');
      return false;
    }
    const specs = Array.isArray(transformSpecs) ? transformSpecs.filter(Boolean) : [];
    if(!specs.length){
      return false;
    }
    syncHistActiveDataViewFromHot(hot, 'transform-before');
    const transformRequest = {
      title: options.title,
      reason: options.reason || 'toolbar-transform-pipeline',
      transformOptions: Object.assign({}, HIST_TRANSFORM_SCOPE_DEFAULT, options.transformOptions || {})
    };
    const linked = Shared.workspaceToolbar.submitLinkedTransform('hist', hot, manager, specs, transformRequest);
    if(linked) return linked;
    const result = manager.applyPipeline(specs, transformRequest);
    if(!result?.ok){
      const message = result?.error || 'Transformation failed.';
      if(typeof global.alert === 'function'){
        global.alert(`Unable to transform data: ${message}`);
      }
      histDebug('Debug: hist transform pipeline failed', {
        message,
        stepCount: specs.length
      });
      return false;
    }
    activateHistDataToolbar('transform-pipeline-applied');
    histDebug('Debug: hist transform pipeline created view', {
      title: result?.view?.title || null,
      stepCount: Array.isArray(result?.result?.steps) ? result.result.steps.length : specs.length
    });
    return true;
  }

  function applyHistSelectedTransforms(){
    const owner = getHistCallbackOwner({ reason: 'toolbar-transform-selected' });
    if(!isHistCallbackOwnerActive(owner)){
      return false;
    }
    const toolbarApi = Shared.workspaceToolbar || null;
    const selected = toolbarApi?.getSelectedTransforms?.('hist') || [];
    if(!Array.isArray(selected) || !selected.length){
      return false;
    }
    const resolved = [];
    for(let i = 0; i < selected.length; i += 1){
      const optionKey = selected[i];
      if(optionKey === 'custom'){
        const customExpression = promptHistCustomExpression();
        if(!customExpression){
          return false;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption('custom', customExpression);
        if(customTransform){
          resolved.push(customTransform);
        }
        continue;
      }
      const next = Shared.workspaceToolbar.resolveTransformOption(optionKey);
      if(next){
        resolved.push(next);
      }
    }
    if(!resolved.length){
      return false;
    }
    const ok = resolved.length === 1
      ? applyHistTransformToNewView(resolved[0].spec, {
        title: resolved[0].title,
        reason: 'toolbar-transform-multi-single'
      })
      : applyHistTransformPipelineToNewView(
        resolved.map(item => item.spec),
        { reason: 'toolbar-transform-multi' }
      );
    return Shared.workspaceToolbar.finishTransformSelection('hist', ok);
  }

  function bindHistDataToolbar(){
    if(histDataToolbarBound || !document){
      return;
    }
    document.addEventListener('click', event => {
      const owner = getHistCallbackOwner({ reason: 'hist-toolbar-click' });
      if(!isHistCallbackOwnerActive(owner)){
        return;
      }
      const button = Shared.workspaceToolbar.getTransformActionButton(event, 'hist');
      if(!button){
        return;
      }
      const transformSection = button.closest?.('.workspace-toolbar__section[data-transform-section="1"]');
      if(button.id === 'histTransformApplySelected'){
        applyHistSelectedTransforms();
        return;
      }
      if(button.id === 'histTransformCustomApply'){
        const customExpression = promptHistCustomExpression();
        if(!customExpression){
          return;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption('custom', customExpression);
        if(!customTransform){
          return;
        }
        if(transformSection?.dataset?.transformMultiMode === '1'){
          const selected = Shared.workspaceToolbar?.getSelectedTransforms?.('hist') || [];
          if(Array.isArray(selected) && selected.includes('custom')){
            applyHistSelectedTransforms();
          }else{
            applyHistTransformToNewView(customTransform.spec, { title: customTransform.title });
          }
          return;
        }
        applyHistTransformToNewView(customTransform.spec, { title: customTransform.title });
        return;
      }
      if(!transformSection){
        return;
      }
      if(transformSection?.dataset?.transformMultiMode === '1'){
        return;
      }
      const optionKey = String(button.dataset?.transformOption || '').trim();
      if(!optionKey){
        return;
      }
      if(optionKey === 'custom'){
        const customExpression = promptHistCustomExpression();
        if(!customExpression){
          return;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption(optionKey, customExpression);
        if(customTransform){
          applyHistTransformToNewView(customTransform.spec, { title: customTransform.title });
        }
        return;
      }
      const resolved = Shared.workspaceToolbar.resolveTransformOption(optionKey);
      if(resolved){
        applyHistTransformToNewView(resolved.spec, { title: resolved.title });
      }
    }, true);
    const wrapper = getHistNodeById('histHotWrapper');
    if(wrapper && !wrapper.__histDataToolbarFocusBound){
      wrapper.addEventListener('mousedown', () => {
        activateHistDataToolbar('table-mousedown');
      }, true);
      wrapper.__histDataToolbarFocusBound = true;
    }
    histDataToolbarBound = true;
  }

  const histUndoManager = Shared.undoManager || null;
  function recordHistChange(label, previous, next, apply){
    if(!histUndoManager || typeof histUndoManager.recordStateChange !== 'function'){
      return;
    }
    if(typeof apply !== 'function'){
      return;
    }
    const recorder = Shared.styleUndo?.recordStateChange || (opts => histUndoManager.recordStateChange(opts));
    recorder({
      manager: histUndoManager,
      label,
      scope: 'histGraphPanel',
      from: previous,
      to: next,
      apply(value){
        apply(value);
        return true;
      }
    });
  }

  function ensureAxisSettings(){
    if(!state.axisSettings || typeof state.axisSettings !== 'object'){
      state.axisSettings = createDefaultAxisSettings();
    }
    if(!state.axisSettings.x || typeof state.axisSettings.x !== 'object'){
      state.axisSettings.x = { tickInterval: null, majorTickLength: null, labelAngle: null, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, notation: 'auto' };
    }
    if(!state.axisSettings.y || typeof state.axisSettings.y !== 'object'){
      state.axisSettings.y = { tickInterval: null, majorTickLength: null, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, notation: 'auto' };
    }
    if(typeof state.axisSettings.x.minorTicks !== 'boolean'){
      state.axisSettings.x.minorTicks = false;
    }
    if(typeof state.axisSettings.y.minorTicks !== 'boolean'){
      state.axisSettings.y.minorTicks = false;
    }
    state.axisSettings.x.labelAngle = chartStyle.normalizeOptionalXAxisLabelAngle(state.axisSettings.x.labelAngle);
    state.axisSettings.x.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(state.axisSettings.x.minorTickSubdivisions);
    state.axisSettings.y.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(state.axisSettings.y.minorTickSubdivisions);
    for(const axis of ['x', 'y']) state.axisSettings[axis].minorTickSpacing = chartStyle.normalizeMinorTickSpacing(state.axisSettings[axis].minorTickSpacing);
    const strokeNumeric = Number(state.axisSettings.strokeWidth);
    state.axisSettings.strokeWidth = Number.isFinite(strokeNumeric) && strokeNumeric > 0 ? strokeNumeric : 1;
    if(typeof state.axisSettings.color !== 'string' || !state.axisSettings.color){
      state.axisSettings.color = DEFAULT_AXIS_COLOR;
    }
    state.axisSettings.x.notation = sanitizeHistAxisNotation(state.axisSettings.x.notation);
    state.axisSettings.y.notation = sanitizeHistAxisNotation(state.axisSettings.y.notation);
    return state.axisSettings;
  }

  function createDefaultGridStyle(fallbackThickness){
    const thickness = Number.isFinite(Number(fallbackThickness)) && Number(fallbackThickness) >= 0
      ? Number(fallbackThickness)
      : 1;
    return {
      color: DEFAULT_GRID_COLOR,
      thickness,
      pattern: 'solid',
      transparency: 0
    };
  }

  function sanitizeGridStyle(style, fallbackThickness){
    const fallback = createDefaultGridStyle(fallbackThickness);
    if(gridControls && typeof gridControls.sanitizeStyle === 'function'){
      return gridControls.sanitizeStyle(style, fallback);
    }
    const source = style && typeof style === 'object' ? style : {};
    const color = typeof source.color === 'string' && source.color.trim() ? source.color : fallback.color;
    const thicknessRaw = Number(source.thickness);
    const thickness = Number.isFinite(thicknessRaw) && thicknessRaw >= 0 ? thicknessRaw : fallback.thickness;
    const patternRaw = String(source.pattern || fallback.pattern || 'solid').toLowerCase();
    const pattern = (patternRaw === 'dashed' || patternRaw === 'dotted' || patternRaw === 'solid') ? patternRaw : 'solid';
    const transparencyRaw = Number(source.transparency);
    const transparency = Number.isFinite(transparencyRaw) ? Math.max(0, Math.min(100, transparencyRaw)) : fallback.transparency;
    return { color, thickness, pattern, transparency };
  }

  function ensureGridStyle(fallbackThickness){
    state.gridStyle = sanitizeGridStyle(state.gridStyle, fallbackThickness);
    return state.gridStyle;
  }

  function getGridStyle(fallbackThickness){
    return sanitizeGridStyle(ensureGridStyle(fallbackThickness), fallbackThickness);
  }

  function setGridStyle(style, fallbackThickness){
    state.gridStyle = sanitizeGridStyle(style, fallbackThickness);
  }

  function getAxisNotation(axis){
    if(axis !== 'x' && axis !== 'y'){ return 'auto'; }
    const settings = ensureAxisSettings();
    return sanitizeHistAxisNotation(settings[axis]?.notation);
  }

  function updateAxisNotation(axis, value){
    if(axis !== 'x' && axis !== 'y'){ return; }
    const settings = ensureAxisSettings();
    const nextValue = sanitizeHistAxisNotation(value);
    if(settings[axis].notation === nextValue){ return; }
    settings[axis].notation = nextValue;
    histDebug('Debug: hist axis notation updated',{ axis, notation: nextValue });
    scheduleActiveHistDraw({ reason: `hist-${axis}-axis-notation-change`, renderImpact: 'layout' });
  }

  function getAxisTickInterval(axis){
    if(axis !== 'x' && axis !== 'y'){ return null; }
    const settings = ensureAxisSettings();
    const raw = settings[axis]?.tickInterval;
    if(raw === null || raw === undefined || raw === ''){
      return null;
    }
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  }

  function updateAxisTickSetting(axis, value, owner, setting = 'interval'){
    if(!['x','y'].includes(axis) || !owner?.state?.axisSettings?.[axis]) return false;
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner.tabId);
    const reason = 'hist-axis-tick-' + setting;
    return Shared.styleUndo.commitAxisTickSetting({
      tab, axis, value, setting,
      read: () => setting === 'interval'
        ? { interval: owner.state.axisSettings[axis].tickInterval ?? null }
        : { [setting]: owner.state.axisSettings[axis][setting] ?? null },
      isLive: () => histSessionsByTabId.get(owner.tabId) === owner
        && (setting.startsWith('minor') || axis !== 'y' || !normalizeHistRuntimeControls(owner.state.runtimeControls).logY),
      captureInitialPayload: () => hist.getPayload({ tab, tabId: owner.tabId }),
      project(snapshot){
        const settings = owner.state.axisSettings;
        owner.state.axisSettings = { ...settings, [axis]: { ...settings[axis], ...(setting === 'interval' ? { tickInterval: snapshot.interval } : { [setting]: snapshot[setting] }) } };
        owner.updatedAt = Date.now();
        if(isHistSessionActiveForModuleState(owner)) state.axisSettings = cloneSimple(owner.state.axisSettings);
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('hist', { tabId: owner.tabId, reason });
        if(isHistSessionActiveForModuleState(owner)){
          scheduleHistOwnerDraw({ session: owner, tabId: owner.tabId }, {
            reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true
          });
        }
      }
    });
  }

  function getAxisMajorTickLength(axis){
    if(axis !== 'x' && axis !== 'y'){ return null; }
    const settings = ensureAxisSettings();
    const storedValue = settings[axis]?.majorTickLength;
    if(storedValue === null || storedValue === undefined || storedValue === ''){ return null; }
    const numeric = Number(storedValue);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null;
  }

  function updateAxisMajorTickLength(axis, value){
    if(axis !== 'x' && axis !== 'y'){ return; }
    const settings = ensureAxisSettings();
    const numeric = Number(value);
    const nextValue = value === null || value === undefined || value === ''
      ? null
      : (Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null);
    if(settings[axis].majorTickLength === nextValue){ return; }
    settings[axis].majorTickLength = nextValue;
    histDebug('Debug: hist major tick length updated',{ axis, majorTickLength: nextValue });
    scheduleActiveHistDraw({ reason: `hist-${axis}-major-tick-length-change`, renderImpact: 'layout' });
  }

  function getXAxisTickLabelAngle(ownerSession = null){
    const owner = ownerSession || getActiveHistSessionForState();
    if(owner && !isHistSessionActiveForModuleState(owner)){
      return chartStyle.normalizeOptionalXAxisLabelAngle(owner.state?.axisSettings?.x?.labelAngle);
    }
    return chartStyle.normalizeOptionalXAxisLabelAngle(ensureAxisSettings().x?.labelAngle);
  }

  function updateXAxisTickLabelAngle(value, ownerSession = null){
    const owner = ownerSession || getActiveHistSessionForState();
    if(owner && !isHistSessionActiveForModuleState(owner)){
      histDebug('Debug: hist x tick label angle ignored for inactive owner', { tabId: owner.tabId || null });
      return;
    }
    const settings = ensureAxisSettings();
    const nextValue = chartStyle.normalizeOptionalXAxisLabelAngle(value);
    if(settings.x.labelAngle === nextValue){ return; }
    settings.x.labelAngle = nextValue;
    if(owner?.state){
      owner.state.axisSettings = cloneSimple(settings);
      owner.updatedAt = Date.now();
    }
    histDebug('Debug: hist x tick label angle updated',{ angle: nextValue, tabId: owner?.tabId || null });
    scheduleHistViewRefresh('hist-axis-x-label-angle', { tabId: owner?.tabId || null, userInitiated: true });
  }

  function getOwnedMinorTickSettings(axis, owner){
    return owner?.state?.axisSettings?.[axis] || null;
  }

  function getAxisStrokeWidthBase(){
    return ensureAxisSettings().strokeWidth;
  }

  function syncHistAxisSettingsToOwner(reason){
    captureHistSessionStateFromActive(
      getHistProjectionSession({ reason: reason || 'hist-axis-style-change' }),
      { reason: reason || 'hist-axis-style-change', captureStatsPanel: false }
    );
  }

  function projectHistAxisStyle(attributes){
    const tabId = normalizeHistSessionTabId(getHistProjectionTabId() || getHistActiveTabId() || null, {});
    const svg = getHistNodeById('histSvg', tabId) || getHistNodeById('histSvg');
    return !!Shared.visualProjection?.apply?.(svg, {
      component: 'hist',
      channel: 'axis',
      tabId,
      attributes
    });
  }

  function updateAxisStrokeWidth(value){
    const settings = ensureAxisSettings();
    if(value === null || value === undefined || value === ''){
      settings.strokeWidth = 1;
    } else {
      const numeric = Number(value);
      settings.strokeWidth = Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
    }
    histDebug('Debug: hist axis stroke width updated',{ strokeWidth: settings.strokeWidth });
    syncHistAxisSettingsToOwner('hist-axis-stroke-width-change');
    scheduleHistViewRefresh('hist-axis-stroke-width-change', { renderImpact: 'layout' });
  }

  function getAxisColor(){
    return ensureAxisSettings().color || DEFAULT_AXIS_COLOR;
  }

  function updateAxisColor(value){
    const settings = ensureAxisSettings();
    settings.color = typeof value === 'string' && value.trim() ? value : DEFAULT_AXIS_COLOR;
    histDebug('Debug: hist axis color updated',{ color: settings.color });
    syncHistAxisSettingsToOwner('hist-axis-color-change');
    if(!projectHistAxisStyle({ stroke: settings.color })){
      scheduleHistViewRefresh('hist-axis-color-change', { renderImpact: 'paint' });
    }
  }

  function buildHistAxisControlConfig(axis, ownerSession = null, axisMeta = {}){
    const owner = ensureHistSessionOwnershipShape(ownerSession || getActiveHistSessionForState());
    const ownerControls = normalizeHistRuntimeControls(owner?.state?.runtimeControls || state.runtimeControls || {});
    const logY = Object.prototype.hasOwnProperty.call(axisMeta || {}, 'logY') ? !!axisMeta.logY : !!ownerControls.logY;
    return {
      axis,
      scopeId: 'hist',
      tabId: owner?.tabId || null,
      getTickInterval: () => owner?.state?.axisSettings?.[axis]?.tickInterval ?? null,
      getEffectiveTickInterval: () => axisMeta?.effectiveTickInterval ?? null,
      getMajorTickLength: () => getAxisMajorTickLength(axis),
      onMajorTickLengthChange: value => updateAxisMajorTickLength(axis, value),
      getTickLabelAngle: () => axis === 'x' ? getXAxisTickLabelAngle(owner) : null,
      onTickLabelAngleChange: value => { if(axis === 'x'){ updateXAxisTickLabelAngle(value, owner); } },
      isTickLabelAngleSupported: () => axis === 'x',
      isMajorTickLengthSupported: () => true,
      majorTickLengthPlaceholder: 'Auto',
      getThickness: () => getAxisStrokeWidthBase(),
      getColor: () => getAxisColor(),
      isTickIntervalEnabled: () => axis === 'y' ? !logY : !activeHistBars(owner.state),
      getTickIntervalDisabledMessage: () => axis === 'y'
        ? 'Tick interval is disabled while the Y axis uses a logarithmic scale.'
        : 'Tick interval available for numeric axes.',
      tickPlaceholder: 'Auto',
      onTickIntervalChange: value => updateAxisTickSetting(axis, value, owner),
      getMinorTicksEnabled: () => getOwnedMinorTickSettings(axis, owner)?.minorTicks === true,
      onMinorTicksChange: value => updateAxisTickSetting(axis, value, owner, 'minorTicks'),
      isMinorTicksSupported: () => axis !== 'x' || !activeHistBars(owner.state),
      getMinorTickSubdivisions: () => chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings(axis, owner)?.minorTickSubdivisions),
      onMinorTickSubdivisionsChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickSubdivisions'),
      getMinorTickExtent: () => chartStyle.normalizeMinorTickExtent(getOwnedMinorTickSettings(axis, owner)?.minorTickExtent),
      onMinorTickExtentChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickExtent'),
      getMinorTickSpacing: () => getOwnedMinorTickSettings(axis, owner)?.minorTickSpacing ?? null,
      onMinorTickSpacingChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickSpacing'),
      onThicknessChange: value => updateAxisStrokeWidth(value),
      onColorChange: value => updateAxisColor(value),
      getNotationMode: () => getAxisNotation(axis),
      onNotationChange: value => updateAxisNotation(axis, value),
      isNotationSupported: () => true
    };
  }

  function registerHistGridControlTarget(target, options){
    if(!target || !gridControls || typeof gridControls.registerGraphElement !== 'function'){
      return;
    }
    const opts = options && typeof options === 'object' ? options : {};
    const fallbackThickness = Number.isFinite(Number(opts.fallbackThickness)) ? Number(opts.fallbackThickness) : getAxisStrokeWidthBase();
    gridControls.registerGraphElement(target, {
      scopeId: 'hist',
      getVisible: () => !!getHistNodeById('histShowGrid')?.checked,
      onVisibleChange: value => {
        const input = getHistNodeById('histShowGrid');
        if(input){
          input.checked = !!value;
        }
        captureHistSessionStateFromActive(
          getHistProjectionSession({ reason: 'hist-grid-visibility-change' }),
          { reason: 'hist-grid-visibility-change', captureStatsPanel: false }
        );
        scheduleActiveHistDraw({ reason: 'hist-grid-visibility-change', renderImpact: 'paint' });
      },
      getStyle: () => getGridStyle(fallbackThickness),
      onStyleChange: style => {
        setGridStyle(style, fallbackThickness);
        captureHistSessionStateFromActive(
          getHistProjectionSession({ reason: 'hist-grid-style-change' }),
          { reason: 'hist-grid-style-change', captureStatsPanel: false }
        );
        if(!gridControls.applyStyleToTarget?.(target, getGridStyle(fallbackThickness), {
          defaults: createDefaultGridStyle(fallbackThickness)
        })){
          scheduleHistViewRefresh('hist-grid-style-change', { renderImpact: 'paint' });
        }
      },
      defaults: createDefaultGridStyle(fallbackThickness)
    });
  }

  hist.resolveTableSourceDefaults = (payload,{previousData}) =>
    chartStyle.axisTicks.planXYSourceRangeDefaults(payload,previousData,false);
  hist.matchesTableSourceDefaults = (config,expected) => chartStyle.axisTicks.matchesXYSourceRangeDefaults(config,expected);
  hist.installTableSourceDefaults = tab => {
    const owner = getHistSession(tab.id,{reason:'hist-source-range-committed'},{create:false,fallbackActive:false});
    if(!owner?.state) return;
    owner.state.axisSettings = chartStyle.axisTicks.projectXYSourceRangeDefaults(owner.state.axisSettings,tab.payload.config);
    owner.updatedAt = Date.now();
    if(isHistSessionActiveForModuleState(owner)) state.axisSettings = owner.state.axisSettings;
  };

  function applyAxisSettings(settings){
    const base = createDefaultAxisSettings();
    if(settings && typeof settings === 'object'){
      const strokeCandidate = Number(settings.strokeWidth);
      if(Number.isFinite(strokeCandidate) && strokeCandidate > 0){
        base.strokeWidth = strokeCandidate;
      }
      if(typeof settings.color === 'string' && settings.color.trim()){
        base.color = settings.color;
      }
      const xInterval = settings.tickIntervalX ?? settings.xTickInterval ?? settings?.x?.tickInterval ?? null;
      const yInterval = settings.tickIntervalY ?? settings.yTickInterval ?? settings?.y?.tickInterval ?? null;
      base.x.tickInterval = xInterval === '' ? null : xInterval;
      base.y.tickInterval = yInterval === '' ? null : yInterval;
      base.y.autoRangeHint = chartStyle.axisTicks.normalizeAutoRangeHint(settings.autoRangeHintY ?? settings.y?.autoRangeHint);
      const xMajorTickLength = settings.majorTickLengthX ?? settings.xMajorTickLength ?? settings?.x?.majorTickLength ?? null;
      const yMajorTickLength = settings.majorTickLengthY ?? settings.yMajorTickLength ?? settings?.y?.majorTickLength ?? null;
      base.x.majorTickLength = chartStyle.normalizeOptionalMajorTickLength(xMajorTickLength);
      base.x.labelAngle = chartStyle.normalizeOptionalXAxisLabelAngle(settings.xLabelAngle ?? settings.labelAngleX ?? settings?.x?.labelAngle);
      base.y.majorTickLength = chartStyle.normalizeOptionalMajorTickLength(yMajorTickLength);
      base.x.minorTicks = !!(settings.minorTicksX ?? settings.x?.minorTicks ?? false);
      base.y.minorTicks = !!(settings.minorTicksY ?? settings.y?.minorTicks ?? false);
      const xMinorSubdiv = settings.minorTickSubdivisionsX ?? settings.minorSubdivisionsX ?? settings.x?.minorTickSubdivisions ?? settings.x?.minorSubdivisions ?? null;
      const yMinorSubdiv = settings.minorTickSubdivisionsY ?? settings.minorSubdivisionsY ?? settings.y?.minorTickSubdivisions ?? settings.y?.minorSubdivisions ?? null;
      base.x.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(xMinorSubdiv);
      base.y.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(yMinorSubdiv);
      for(const axis of ['x','y']) base[axis].minorTickExtent=chartStyle.readMinorTickExtent(settings,axis);
      for(const axis of ['x', 'y']){
        const field = 'minorTickSpacing' + axis.toUpperCase();
        base[axis].minorTickSpacing = chartStyle.normalizeMinorTickSpacing(
          Object.prototype.hasOwnProperty.call(settings, field) ? settings[field] : settings[axis]?.minorTickSpacing
        );
      }
      const xNotation = settings.axisNotationX ?? settings.notationX ?? settings?.x?.notation ?? 'auto';
      const yNotation = settings.axisNotationY ?? settings.notationY ?? settings?.y?.notation ?? 'auto';
      base.x.notation = sanitizeHistAxisNotation(xNotation);
      base.y.notation = sanitizeHistAxisNotation(yNotation);
    }
    state.axisSettings = base;
    ensureAxisSettings();
    histDebug('Debug: hist axis settings applied',{ settings: state.axisSettings });
  }

  function buildManualTicks(min, max, interval){
    if(!Number.isFinite(interval) || interval <= 0){ return null; }
    if(!Number.isFinite(min) || !Number.isFinite(max)){ return null; }
    if(min === max){
      max = min + interval;
    }
    const graphMin = Math.floor(min / interval) * interval;
    const graphMax = Math.ceil(max / interval) * interval;
    const ticks = [];
    let current = graphMin;
    let guard = 0;
    while(current <= graphMax + interval * 0.25 && guard < 1000){
      ticks.push(Number.parseFloat(current.toPrecision(12)));
      current += interval;
      guard += 1;
    }
    if(!ticks.length){
      ticks.push(Number.parseFloat(graphMin.toPrecision(12)));
    }
    histDebug('Debug: hist manual ticks computed',{ interval, tickCount: ticks.length, min: graphMin, max: graphMax });
    return { min: graphMin, max: graphMax, ticks };
  }

  const markFontEditable = (node, role, key) => {
    if (!node) { return; }
    const payload = { role: role || null, key: key || role || null, text: node?.textContent || null };
    if (fontControls && typeof fontControls.markText === 'function') {
      fontControls.markText(node, { scopeId: 'hist', role, key });
    } else if (node.dataset) {
      node.dataset.fontEditable = '1';
      node.dataset.fontScope = 'hist';
      if (role) node.dataset.fontRole = role;
      if (key || role) node.dataset.fontKey = key || role;
    }
    if (!role || role.indexOf('Tick') === -1) {
      histDebug('Debug: hist markFontEditable', payload); // Debug: font target tagging summary
    }
  };

  function getHistCategoricalPalette(){
    const selectedSchemeId = Shared.colorSchemes?.getSelectedSchemeId?.('hist') || Shared.colorSchemes?.getDefaultSchemeId?.('hist') || 'normal';
    const schemes = Shared.colorSchemes?.getSchemes?.() || {};
    const scheme = schemes && typeof schemes === 'object' ? schemes[selectedSchemeId] : null;
    const categorical = Array.isArray(scheme?.categorical) && scheme.categorical.length
      ? scheme.categorical
      : (Array.isArray(Shared.palette?.DEFAULT_SCATTER_COLORS) && Shared.palette.DEFAULT_SCATTER_COLORS.length
        ? Shared.palette.DEFAULT_SCATTER_COLORS
        : ['#0000ff', '#ff0000', '#00aa00', '#ff8c00', '#800080', '#00a6d6', '#8b4513', '#ff1493', '#666666']);
    return categorical.slice();
  }

  function getHistSeriesColor(seriesKey, index){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    if(key && typeof state.seriesColors?.[key] === 'string' && state.seriesColors[key].trim()){
      return state.seriesColors[key].trim();
    }
    const palette = getHistCategoricalPalette();
    return palette[index % palette.length] || HIST_DEFAULT_FILL;
  }

  function getHistSeriesFillPattern(seriesKey){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    const stored = key ? state.fillPatterns?.[key] : null;
    return Shared.fillPatterns?.normalize(stored || state.barFillPattern) || 'solid';
  }

  function getHistSeriesPatternColor(seriesKey){
    const key=String(seriesKey == null ? '' : seriesKey).trim();
    return (key && state.patternColors?.[key]) || state.barPatternColor || '#000000';
  }

  function setHistSeriesPatternColor(seriesKey,value){
    const key=String(seriesKey == null ? '' : seriesKey).trim();
    if(!key){return;}
    state.patternColors=state.patternColors && typeof state.patternColors === 'object' ? state.patternColors : {};
    state.patternColors[key]=value;
  }

  function setHistSeriesFillPattern(seriesKey, value){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    if(!key){return;}
    state.fillPatterns = state.fillPatterns && typeof state.fillPatterns === 'object' ? state.fillPatterns : {};
    state.fillPatterns[key] = Shared.fillPatterns.normalize(value);
  }

  function setHistSeriesColor(seriesKey, color){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    const nextColor = typeof color === 'string' ? color.trim() : '';
    if(!key || !nextColor){
      return;
    }
    state.seriesColors = state.seriesColors && typeof state.seriesColors === 'object' ? state.seriesColors : {};
    state.seriesColors[key] = nextColor;
  }

  function getHistDensityLineColor(seriesKey, index, fallbackColor){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    if(key && typeof state.densityLineColors?.[key] === 'string' && state.densityLineColors[key].trim()){
      return state.densityLineColors[key].trim();
    }
    if(typeof fallbackColor === 'string' && fallbackColor.trim()){
      return fallbackColor.trim();
    }
    return getHistSeriesColor(seriesKey, index);
  }

  function setHistDensityLineColor(seriesKey, color){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    const nextColor = typeof color === 'string' ? color.trim() : '';
    if(!key || !nextColor){
      return;
    }
    state.densityLineColors = state.densityLineColors && typeof state.densityLineColors === 'object' ? state.densityLineColors : {};
    state.densityLineColors[key] = nextColor;
  }

  function getHistSeriesBorderWidth(seriesKey){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    const stored = key ? state.seriesBorderWidths?.[key] : null;
    const seriesWidth = Number(stored);
    if(stored != null && stored !== '' && Number.isFinite(seriesWidth) && seriesWidth >= 0){
      return seriesWidth;
    }
    const globalWidth = Number(state.barBorderWidth);
    return Number.isFinite(globalWidth) && globalWidth >= 0 ? globalWidth : HIST_DEFAULT_BORDER_WIDTH;
  }

  function setHistSeriesBorderWidth(seriesKey, width){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    const numeric = Number(width);
    const normalized = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
    if(!key){
      state.barBorderWidth = normalized;
      state.seriesBorderWidths = {};
      return normalized;
    }
    state.seriesBorderWidths = normalizeHistSeriesBorderWidths(state.seriesBorderWidths);
    state.seriesBorderWidths[key] = normalized;
    return normalized;
  }

  function getHistSeriesBorderWidthPx(seriesKey, styleScaleInfo){
    return chartStyle.scaleStrokeWidth(getHistSeriesBorderWidth(seriesKey), styleScaleInfo, { context: 'hist-border', min: 0 });
  }

  function getHistConfiguredTraceOpacity(seriesKey){
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    const seriesOpacity = key ? normalizeHistTraceOpacity(state.seriesOpacities?.[key]) : null;
    if(seriesOpacity != null){
      return seriesOpacity;
    }
    return normalizeHistTraceOpacity(state.traceOpacity);
  }

  function getHistTraceOpacity(seriesKey, fallback = 1){
    return getHistConfiguredTraceOpacity(seriesKey) ?? normalizeHistTraceOpacity(fallback, 1);
  }

  function setHistTraceOpacity(seriesKey, opacity){
    const normalized = normalizeHistTraceOpacity(opacity, 1);
    const key = String(seriesKey == null ? '' : seriesKey).trim();
    if(key){
      state.seriesOpacities = normalizeHistSeriesOpacities(state.seriesOpacities);
      state.seriesOpacities[key] = normalized;
      return normalized;
    }
    state.traceOpacity = normalized;
    state.seriesOpacities = {};
    return normalized;
  }

  // Uniform categories use one body width as the unit for gaps and end margins.
  // Source rows retain their positions even when a value is missing or excluded.
  function histCategoryLayout(bars, frequency, matrix, series){
    // The frequency calculation is independent of the displayed bar spacing.
    if(!bars) return null;
    const byRow = bars.basis === 'rows';
    let count = byRow ? matrix.length - 1 : frequency.centers.length;
    const numberAt = (row, column) => Shared.dataTransforms.toFiniteNumber(matrix[row]?.[column]);
    if(byRow){
      while(count > 0 && !series.some(entry => Number.isFinite(numberAt(count,entry.colIndex)))) count--;
    }
    const pitch = 1 + bars.gap / 100;
    const inset = (0.5 + bars.ends / 100) / pitch;
    const ticks = Array.from({length:count}, (_,i)=>i);
    const labels = byRow ? ticks.map(i=>i+1) : frequency.centers;
    return {
      scale: { min:-inset, max:count-1+inset, ticks, step:1 },
      labels, halfWidth:0.5 / pitch,
      series: byRow ? series.map(entry=>({key:entry.key,label:entry.label,
        values:ticks.map(i=>numberAt(i+1,entry.colIndex))})) : frequency.series
    };
  }

  function histBarGeometry(values, edges, categories, x2px, y2px, logY, yMin, borderWidthPx, base){
    const baselineY = !logY && yMin < 0 ? y2px(0) : base;
    return values.map((value,index)=>{
      const left = x2px(categories ? index - categories.halfWidth : edges[index]);
      const right = x2px(categories ? index + categories.halfWidth : edges[index+1]);
      if(!Number.isFinite(value) || value === 0 || (logY && value < 0) || !(right > left)) return {visible:false};
      const y = y2px(logY ? Math.log10(Math.max(value,yMin)) : value);
      const inset = Math.min(Math.abs(y-baselineY),borderWidthPx/2);
      return {visible:true,left,right,baselineY,topY:y+Math.sign(baselineY-y)*inset};
    });
  }

  function histTickFormatter(scale, categories, options){
    const format = chartStyle.createAxisTickFormatter(categories?.labels || scale.ticks, options);
    return categories ? index => format(categories.labels[index]) : format;
  }

  function buildHistBarFillPath(barGeometries){
    return (Array.isArray(barGeometries) ? barGeometries : [])
      .filter(bar => bar?.visible)
      .map(bar => (
        `M ${bar.left} ${bar.baselineY} `
        + `L ${bar.left} ${bar.topY} `
        + `L ${bar.right} ${bar.topY} `
        + `L ${bar.right} ${bar.baselineY} Z`
      ))
      .join(' ');
  }

  function buildHistBarBorderPath(barGeometries){
    const bars = Array.isArray(barGeometries) ? barGeometries : [];
    const outlines = [];
    const separators = [];
    let index = 0;
    while(index < bars.length){
      while(index < bars.length && !bars[index]?.visible){
        index += 1;
      }
      if(index >= bars.length){
        break;
      }
      const first = bars[index];
      const outline = [`M ${first.left} ${first.baselineY}`, `L ${first.left} ${first.topY}`];
      while(index < bars.length && bars[index]?.visible){
        const current = bars[index];
        const next = index + 1 < bars.length ? bars[index + 1] : null;
        outline.push(`L ${current.right} ${current.topY}`);
        if(next?.visible && next.left !== current.right){
          outline.push(`L ${current.right} ${current.baselineY}`);
          index += 1;
          break;
        }
        if(next?.visible){
          const shorterTop = Math.max(current.topY, next.topY);
          separators.push(`M ${current.right} ${current.baselineY} L ${current.right} ${shorterTop}`);
          if(next.topY !== current.topY){
            outline.push(`L ${current.right} ${next.topY}`);
          }
        }else{
          outline.push(`L ${current.right} ${current.baselineY}`);
        }
        index += 1;
      }
      outlines.push(outline.join(' '));
    }
    return outlines.concat(separators).join(' ');
  }

  function resolveHistIncludedSeriesMatrix(options){
    if(Array.isArray(options.matrix)) return options.matrix;
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    return hot && typeof hot.getIncludedDataMatrix === 'function'
      ? hot.getIncludedDataMatrix()
      : (Shared.hot?.getIncludedDataMatrix ? Shared.hot.getIncludedDataMatrix(hot) : []);
  }

  function collectHistSeries(options = {}){
    return collectHistIncludedSeries(resolveHistIncludedSeriesMatrix(options));
  }

  function collectHistSeriesCooperatively(options = {}){
    return collectHistIncludedSeriesCooperatively(resolveHistIncludedSeriesMatrix(options),options.checkpoint);
  }

  // Format toolbar for histogram bars
  function showHistBarFormatControls(target){
    const doc = global.document;
    if(!doc) return;
    const owner = getHistCallbackOwner({ reason: 'hist-bar-format-controls' });
    if(!isHistCallbackOwnerActive(owner)){
      return;
    }
    try{ if(typeof Shared.hideAllFormatControls === 'function') Shared.hideAllFormatControls({ force: true }); }catch(e){}
    if(Shared.symbolToolbar && typeof Shared.symbolToolbar.show === 'function'){
      const activeSeries = collectHistSeries();
      const seriesIndexByKey = new Map(activeSeries.map((entry, index) => [entry.key, index]));
      const targetSeriesKey = String(
        (typeof target?.getAttribute === 'function' ? target.getAttribute('data-series-key') : '')
        || ''
      ).trim();
      const targetSeriesLabel = String(
        (typeof target?.getAttribute === 'function' ? target.getAttribute('data-series') : '')
        || ''
      ).trim();
      const defaultScopeValue = targetSeriesKey && typeof Shared.encodeScopeValue === 'function'
        ? Shared.encodeScopeValue('series', targetSeriesKey)
        : 'global';
      const resolveBars = () => {
        const root = state.svgBox || doc;
        const nodes = Array.from(root.querySelectorAll(
          '#histSvg [data-hist-bar="1"], #histSvg .hist-bar, #histSvg [data-series-role="legend-swatch"]'
        ));
        return nodes.length ? nodes : (target ? [target] : []);
      };
      const resolveSeriesNodes = seriesKey => {
        const normalized = String(seriesKey == null ? '' : seriesKey).trim();
        if(!normalized){
          return resolveBars();
        }
        return resolveBars().filter(node => String(node?.getAttribute?.('data-series-key') || '').trim() === normalized);
      };
      const resolveSeriesDensityLineNodes = seriesKey => {
        const normalized = String(seriesKey == null ? '' : seriesKey).trim();
        const nodes = resolveSeriesNodes(normalized).filter(node => String(node?.getAttribute?.('data-series-role') || '').trim() === 'density-line');
        return nodes;
      };
      const resolveHistogramBorderNodes = seriesKey => {
        const root = state.svgBox || doc;
        const normalized = String(seriesKey == null ? '' : seriesKey).trim();
        return Array.from(root.querySelectorAll('#histSvg [data-series-role="hist-border"]'))
          .filter(node => !normalized || String(node?.getAttribute?.('data-series-key') || '').trim() === normalized);
      };
      const resolveHistogramTraceGroups = seriesKey => {
        const root = state.svgBox || doc;
        const normalized = String(seriesKey == null ? '' : seriesKey).trim();
        return Array.from(root.querySelectorAll('#histSvg [data-series-role="hist-trace"]'))
          .filter(node => !normalized || String(node?.getAttribute?.('data-series-key') || '').trim() === normalized);
      };
      const densityTraceMode = normalizeHistPlotMode(state.plotMode) === HIST_PLOT_MODE_DENSITY;
      const projectTraceBorder = (seriesKey, attributes) => {
        return !!Shared.visualProjection?.apply?.(getHistNodeById('histSvg', owner.tabId), {
          component: 'hist',
          channel: 'trace-border',
          tabId: owner.tabId,
          key: String(seriesKey == null ? '' : seriesKey).trim(),
          attributes
        });
      };
      const resolveTraceNodes = seriesKey => {
        return densityTraceMode
          ? resolveSeriesNodes(seriesKey)
          : resolveHistogramTraceGroups(seriesKey);
      };
      const resolveScopedSeriesKey = context => {
        const ctx = context && typeof context === 'object' ? context : {};
        const scope = String(ctx.scope || '').trim();
        if(scope === 'global'){
          return '';
        }
        if(scope === 'series'){
          return String(ctx.scopeDataset || '').trim() || targetSeriesKey || '';
        }
        return targetSeriesKey || '';
      };
      Shared.symbolToolbar.show({
        document: doc,
        target,
        anchorId: 'histFontHost',
        scopeId: 'hist',
        panelTitle: 'Trace',
        formClass: 'workspace-toolbar__form workspace-toolbar__form--single scatter-format-controls hist-bar-controls',
        scope: {
          label: 'Scope',
          options: [{ value: 'global', label: 'Global', disabled: false }].concat(activeSeries.map(entry => ({
            value: typeof Shared.encodeScopeValue === 'function' ? Shared.encodeScopeValue('series', entry.key) : entry.key,
            label: entry.label,
            datasetLabel: entry.label,
            scopeKind: 'series',
            scopeDataset: entry.key,
            disabled: false
          }))),
          value: defaultScopeValue
        },
        fillPattern: densityTraceMode ? null : {
          get(context){
            return getHistSeriesFillPattern(resolveScopedSeriesKey(context));
          },
          getColor(context){
            return getHistSeriesPatternColor(resolveScopedSeriesKey(context));
          },
          onColorChange(value,context){
            if(!isHistCallbackOwnerActive(owner)){return;}
            const key=resolveScopedSeriesKey(context);
            if(key){setHistSeriesPatternColor(key,value);}
            else{
              state.barPatternColor=value;
              activeSeries.forEach(entry=>setHistSeriesPatternColor(entry.key,value));
            }
            commitHistActiveStateToOwner(owner,{reason:'hist-fill-pattern-color-change'});
            scheduleHistOwnerDraw(owner,{viewOnly:true,reason:'hist-fill-pattern-color-change',renderImpact:'paint'});
          },
          onChange(value, context){
            if(!isHistCallbackOwnerActive(owner)){return;}
            const code = Shared.fillPatterns.normalize(value);
            const seriesKey = resolveScopedSeriesKey(context);
            if(seriesKey){
              setHistSeriesFillPattern(seriesKey,code);
            }else{
              state.barFillPattern = code;
              activeSeries.forEach(entry=>setHistSeriesFillPattern(entry.key,code));
            }
            commitHistActiveStateToOwner(owner,{reason:'hist-fill-pattern-change'});
            scheduleHistOwnerDraw(owner,{viewOnly:true,reason:'hist-fill-pattern-change',renderImpact:'paint'});
          }
        },
        fillShape: {
          label: 'Fill',
          showShapePicker: false,
          shapeOptions: [{ value: 'square', label: 'Square' }],
          getColor(context){
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            if(scopedSeriesKey){
              return getHistSeriesColor(scopedSeriesKey, seriesIndexByKey.get(scopedSeriesKey) || 0);
            }
            return state.barFill || target?.getAttribute?.('fill') || HIST_DEFAULT_FILL;
          },
          getShape(){
            return 'square';
          },
          onColorInput(value, context){
            if(!isHistCallbackOwnerActive(owner)){ return; }
            const nextValue = value || HIST_DEFAULT_FILL;
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            if(scopedSeriesKey){
              setHistSeriesColor(scopedSeriesKey, nextValue);
              resolveSeriesNodes(scopedSeriesKey).forEach(node => node.setAttribute('fill', nextValue));
              commitHistActiveStateToOwner(owner, { reason: 'hist-bar-fill-input' });
              return;
            }
            state.barFill = nextValue;
            activeSeries.forEach(entry => setHistSeriesColor(entry.key, nextValue));
            resolveBars().forEach(node => node.setAttribute('fill', nextValue));
            commitHistActiveStateToOwner(owner, { reason: 'hist-bar-fill-input' });
          },
          onColorChange(value, context){
            if(!isHistCallbackOwnerActive(owner)){ return; }
            const nextValue = value || HIST_DEFAULT_FILL;
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            let projectedNodes = [];
            if(scopedSeriesKey){
              setHistSeriesColor(scopedSeriesKey, nextValue);
              projectedNodes = resolveSeriesNodes(scopedSeriesKey);
            }else{
              state.barFill = nextValue;
              activeSeries.forEach(entry => setHistSeriesColor(entry.key, nextValue));
              projectedNodes = resolveBars();
            }
            projectedNodes.forEach(node => node.setAttribute('fill', nextValue));
            commitHistActiveStateToOwner(owner, { reason: 'hist-bar-fill-change' });
            if(!projectedNodes.length){
              scheduleHistOwnerDraw(owner, { viewOnly: true, reason: 'hist-bar-fill-change', renderImpact: 'paint' });
            }
          }
        },
        border: {
          label: 'Border',
          getColor(context){
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            if(densityTraceMode && scopedSeriesKey){
              const seriesIndex = seriesIndexByKey.get(scopedSeriesKey) || 0;
              return getHistDensityLineColor(scopedSeriesKey, seriesIndex, getHistSeriesColor(scopedSeriesKey, seriesIndex));
            }
            if(densityTraceMode && activeSeries.length){
              return getHistDensityLineColor(activeSeries[0].key, 0, getHistSeriesColor(activeSeries[0].key, 0));
            }
            return state.barBorder || target?.getAttribute?.('stroke') || HIST_DEFAULT_BORDER;
          },
          onColorInput(value, context){
            if(!isHistCallbackOwnerActive(owner)){ return; }
            const nextValue = value || HIST_DEFAULT_BORDER;
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            if(densityTraceMode){
              const targets = scopedSeriesKey ? [scopedSeriesKey] : activeSeries.map(entry => entry.key);
              targets.forEach(key => setHistDensityLineColor(key, nextValue));
              projectTraceBorder(scopedSeriesKey, { stroke: nextValue });
              commitHistActiveStateToOwner(owner, { reason: 'hist-bar-border-input' });
              return;
            }
            state.barBorder = nextValue;
            projectTraceBorder('', { stroke: nextValue });
            commitHistActiveStateToOwner(owner, { reason: 'hist-bar-border-input' });
          },
          onColorChange(value, context){
            if(!isHistCallbackOwnerActive(owner)){ return; }
            const nextValue = value || HIST_DEFAULT_BORDER;
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            let projectedNodes = [];
            if(densityTraceMode){
              const targets = scopedSeriesKey ? [scopedSeriesKey] : activeSeries.map(entry => entry.key);
              targets.forEach(key => setHistDensityLineColor(key, nextValue));
              projectedNodes = resolveSeriesDensityLineNodes(scopedSeriesKey);
            }else{
              state.barBorder = nextValue;
              projectedNodes = resolveHistogramBorderNodes();
            }
            const projected = projectTraceBorder(
              densityTraceMode && scopedSeriesKey ? scopedSeriesKey : '',
              { stroke: nextValue }
            );
            commitHistActiveStateToOwner(owner, { reason: 'hist-bar-border-change' });
            if(!projected || !projectedNodes.length){
              scheduleHistOwnerDraw(owner, { viewOnly: true, reason: 'hist-bar-border-change', renderImpact: 'paint' });
            }
          },
          getWidth(context){
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            const inputWidth = Number(
              scopedSeriesKey ? getHistSeriesBorderWidth(scopedSeriesKey) : state.barBorderWidth
            );
            if(Number.isFinite(inputWidth)){ return inputWidth; }
            const nodeWidth = Number(target?.getAttribute?.('stroke-width'));
            return Number.isFinite(nodeWidth) ? nodeWidth : 0;
          },
          onWidthChange(value, context){
            if(!isHistCallbackOwnerActive(owner)){ return; }
            const numeric = Number(value);
            const normalized = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
            const scopedSeriesKey = resolveScopedSeriesKey(context);
            setHistSeriesBorderWidth(scopedSeriesKey, normalized);
            const borderNodes = densityTraceMode
              ? resolveSeriesDensityLineNodes(scopedSeriesKey)
              : resolveHistogramBorderNodes(scopedSeriesKey);
            const missingSeriesBorder = normalized > 0 && (scopedSeriesKey
              ? borderNodes.length === 0
              : activeSeries.some(entry => (densityTraceMode
                  ? resolveSeriesDensityLineNodes(entry.key)
                  : resolveHistogramBorderNodes(entry.key)).length === 0));
            const projected = projectTraceBorder(scopedSeriesKey, {
              strokeWidth: normalized
            });
            commitHistActiveStateToOwner(owner, { reason: 'hist-bar-border-width-change' });
            if(!projected || !borderNodes.length || missingSeriesBorder){
              scheduleHistOwnerDraw(owner, { viewOnly: true, reason: 'hist-bar-border-width-change', renderImpact: 'paint' });
            }
          }
        },
        size: {
          enabled: false,
          get(){ return 0; },
          onChange(){ return; }
        },
        transparency: {
          label: 'Transparency',
          scale: 'percent',
          get(context){
            const scopedSeriesKey = String(context?.scope || '').trim() === 'series'
              ? (String(context?.scopeDataset || '').trim() || targetSeriesKey)
              : '';
            const configured = scopedSeriesKey
              ? normalizeHistTraceOpacity(state.seriesOpacities?.[scopedSeriesKey])
              : normalizeHistTraceOpacity(state.traceOpacity);
            if(configured != null){
              return Math.round((1 - configured) * 100);
            }
            const representative = scopedSeriesKey
              ? (resolveSeriesNodes(scopedSeriesKey)[0] || target)
              : (resolveBars()[0] || target);
            const role = String(representative?.getAttribute?.('data-series-role') || '').trim();
            const attributeName = role === 'density-line' ? 'stroke-opacity' : 'fill-opacity';
            const elementOpacity = normalizeHistTraceOpacity(representative?.getAttribute?.(attributeName), 1);
            const traceGroupOpacity = densityTraceMode
              ? 1
              : normalizeHistTraceOpacity(representative?.closest?.('[data-series-role="hist-trace"]')?.getAttribute?.('opacity'), 1);
            const renderedOpacity = elementOpacity * traceGroupOpacity;
            return Math.round((1 - renderedOpacity) * 100);
          },
          onChange(value, context){
            if(!isHistCallbackOwnerActive(owner)){ return; }
            const bounded = Math.min(100, Math.max(0, Number(value) || 0));
            const opacity = 1 - (bounded / 100);
            const scopedSeriesKey = String(context?.scope || '').trim() === 'series'
              ? (String(context?.scopeDataset || '').trim() || targetSeriesKey)
              : '';
            const nodes = resolveTraceNodes(scopedSeriesKey);
            nodes.forEach(node => {
              if(densityTraceMode){
                node.setAttribute('fill-opacity', String(opacity));
                node.setAttribute('stroke-opacity', String(opacity));
              }else{
                node.setAttribute('opacity', String(opacity));
                node.querySelectorAll('[data-series-role="hist-fill"]').forEach(fillNode => {
                  fillNode.setAttribute('fill-opacity', '1');
                });
              }
            });
            setHistTraceOpacity(scopedSeriesKey, opacity);
            commitHistActiveStateToOwner(owner, { reason: 'hist-trace-transparency-change' });
            if(!nodes.length){
              scheduleHistOwnerDraw(owner, {
                viewOnly: true,
                reason: 'hist-trace-transparency-change',
                renderImpact: 'paint',
                tabId: owner.tabId || undefined
              });
            }
          }
        }
      });
      if(targetSeriesLabel){
        histDebug('Debug: hist bar format controls opened', { series: targetSeriesLabel, seriesKey: targetSeriesKey });
      }
      return;
    }
    histDebug('Debug: hist symbol toolbar unavailable');
  }

  // Format toolbar for overlay (pdf/cdf) paths
  function showHistOverlayFormatControls(target){
    if(target && additionalLineControls && typeof additionalLineControls.show === 'function'){
      const owner = getHistCallbackOwner({ reason: 'hist-overlay-format-controls' });
      if(!isHistCallbackOwnerActive(owner)){
        return;
      }
      let distKey = target.getAttribute('data-dist') || null;
      const knownDistKeys = () => {
        const keys = new Set();
        const addKey = value => {
          const normalized = String(value == null ? '' : value).trim();
          if(normalized){
            keys.add(normalized);
          }
        };
        addKey(distKey);
        (state.distributionOptions || []).forEach(option => addKey(option?.key));
        const root = state.svgBox || global.document;
        if(root && root.querySelectorAll){
          root.querySelectorAll('.hist-overlay[data-dist]').forEach(node => addKey(node.getAttribute('data-dist')));
        }
        return Array.from(keys);
      };
      const orderedDistKeys = () => {
        const keys = knownDistKeys();
        if(!distKey){
          return keys;
        }
        return [distKey].concat(keys.filter(key => key !== distKey));
      };
      const scopeOptions = (() => {
        const options = [{ value: 'global', label: 'Global', disabled: false }];
        const keys = orderedDistKeys();
        if(keys.length){
          keys.forEach(name => {
            options.push({
              value: 'series',
              label: name,
              datasetLabel: name,
              scopeDataset: name,
              scopeKind: 'series',
              disabled: false
            });
          });
        }else{
          options.push({
            value: 'series',
            label: distKey || 'Series',
            datasetLabel: distKey || 'Series',
            scopeDataset: distKey || '',
            scopeKind: 'series',
            disabled: !distKey
          });
        }
        return options;
      })();
      const resolveTargets = scopeValue => {
        const root = state.svgBox || global.document;
        if(!root || !root.querySelectorAll){
          return target ? [target] : [];
        }
        if(scopeValue === 'series' && distKey){
          return Array.from(root.querySelectorAll(`.hist-overlay[data-dist="${distKey.replace(/"/g, '\\"')}"]`));
        }
        return Array.from(root.querySelectorAll('.hist-overlay'));
      };
      additionalLineControls.show({
        scopeId: 'hist',
        target,
        panelTitle: 'Distribution fit',
        controls: {
          showSummary: false,
          showScope: true,
          showPattern: true,





          thicknessMin: 0.2,
          thicknessStep: 0.1,
          thicknessMax: 20
        },
        scope: {
          label: 'Scope',
          options: scopeOptions,
          value: distKey ? 'series' : 'global',
          onChange(nextScope, ctx){
            if(nextScope === 'series'){
              const scopedDistKey = String(ctx?.scopeDataset || '').trim();
              if(scopedDistKey){
                distKey = scopedDistKey;
              }
            }
          }
        },
        getSummary: ctx => (ctx?.scope === 'series' && distKey) ? distKey : 'Global',
        getColor: ctx => {
          if(ctx?.scope === 'series' && distKey){
            return target.getAttribute('stroke') || state.distributionOptions?.find(o => o.key === distKey)?.color || '#d95f02';
          }
          const first = Array.isArray(state.distributionOptions) && state.distributionOptions.length ? state.distributionOptions[0] : null;
          return first?.color || target.getAttribute('stroke') || '#d95f02';
        },
        getThickness: ctx => {
          if(ctx?.scope === 'series' && distKey){
            const option = state.distributionOptions?.find(o => o.key === distKey);
            const byOption = Number(option?.strokeWidth);
            if(Number.isFinite(byOption)){ return byOption; }
          }
          const byAttr = Number(target.getAttribute('stroke-width'));
          if(Number.isFinite(byAttr)){ return byAttr; }
          return 1;
        },
        getPattern: ctx => {
          if(ctx?.scope === 'series' && distKey){
            const option = state.distributionOptions?.find(o => o.key === distKey);
            if(option?.pattern){ return sanitizeHistOverlayPattern(option.pattern); }
          }
          return inferHistOverlayPattern(target);
        },
        getTransparency: ctx => {
          let opacity = null;
          if(ctx?.scope === 'series' && distKey){
            const option = state.distributionOptions?.find(o => o.key === distKey);
            if(Number.isFinite(Number(option?.alpha))){
              opacity = Number(option.alpha);
            }
          }
          if(!Number.isFinite(opacity)){
            const byAttr = Number(target.getAttribute('stroke-opacity'));
            opacity = Number.isFinite(byAttr) ? byAttr : 1;
          }
          const bounded = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
          return Math.round((1 - bounded) * 100);
        },
        onColorInput: (value, ctx) => {
          if(!isHistCallbackOwnerActive(owner)){ return; }
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => { try{ node.setAttribute('stroke', value); }catch(e){} });
          if(scopeValue === 'series' && distKey){
            const opt = state.distributionOptions.find(o => o.key === distKey);
            if(opt){ opt.color = value; }
          }else{
            state.distributionOptions.forEach(o => { o.color = value; });
          }
          scheduleHistOwnerDraw(owner, { reason: 'hist-overlay-color-input', renderImpact: 'paint' });
        },
        onColorChange: (value, ctx) => {
          if(!isHistCallbackOwnerActive(owner)){ return; }
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => { try{ node.setAttribute('stroke', value); }catch(e){} });
          if(scopeValue === 'series' && distKey){
            const opt = state.distributionOptions.find(o => o.key === distKey);
            if(opt){ opt.color = value; }
          }else{
            state.distributionOptions.forEach(o => { o.color = value; });
          }
          scheduleHistOwnerDraw(owner, { reason: 'hist-overlay-color-change', renderImpact: 'paint' });
        },
        onThicknessChange: (value, ctx) => {
          if(!isHistCallbackOwnerActive(owner)){ return; }
          const next = Number(value);
          if(!Number.isFinite(next)){ return; }
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => { try{ node.setAttribute('stroke-width', String(next)); }catch(e){} });
          if(scopeValue === 'series' && distKey){
            const opt = state.distributionOptions.find(o => o.key === distKey);
            if(opt){ opt.strokeWidth = next; }
          }else{
            state.distributionOptions.forEach(o => { o.strokeWidth = next; });
          }
          scheduleHistOwnerDraw(owner, { reason: 'hist-overlay-thickness-change', renderImpact: 'paint' });
        },
        onPatternChange: (value, ctx) => {
          if(!isHistCallbackOwnerActive(owner)){ return; }
          const pattern = sanitizeHistOverlayPattern(value);
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => applyHistOverlayPattern(node, pattern));
          if(scopeValue === 'series' && distKey){
            const opt = state.distributionOptions.find(o => o.key === distKey);
            if(opt){ opt.pattern = pattern; }
          }else{
            state.distributionOptions.forEach(o => { o.pattern = pattern; });
          }
          scheduleHistOwnerDraw(owner, { reason: 'hist-overlay-pattern-change', renderImpact: 'paint' });
        },
        onTransparencyChange: (value, ctx) => {
          if(!isHistCallbackOwnerActive(owner)){ return; }
          const pct = Number(value);
          const bounded = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
          const opacity = 1 - (bounded / 100);
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => { try{ node.setAttribute('stroke-opacity', String(opacity)); }catch(e){} });
          if(scopeValue === 'series' && distKey){
            const opt = state.distributionOptions.find(o => o.key === distKey);
            if(opt){ opt.alpha = opacity; }
          }else{
            state.distributionOptions.forEach(o => { o.alpha = opacity; });
          }
          scheduleHistOwnerDraw(owner, { reason: 'hist-overlay-transparency-change', renderImpact: 'paint' });
        }
      });
      return;
    }
    histDebug('Debug: hist additional line controls unavailable');
  }

  function clampUnit(value){
    if(!Number.isFinite(value)) return 0;
    if(value < 0) return 0;
    if(value > 1) return 1;
    return value;
  }

  function sanitizeHistOverlayPattern(value){
    const patternRaw = String(value || 'solid').toLowerCase();
    return (patternRaw === 'dashed' || patternRaw === 'dotted' || patternRaw === 'solid') ? patternRaw : 'solid';
  }

  function histOverlayPatternToDasharray(pattern){
    const normalized = sanitizeHistOverlayPattern(pattern);
    if(normalized === 'dashed'){ return '6 3'; }
    if(normalized === 'dotted'){ return '2 3'; }
    return '';
  }

  function inferHistOverlayPattern(el){
    const dash = String(el?.getAttribute?.('stroke-dasharray') || '').trim();
    if(!dash){ return 'solid'; }
    const compact = dash.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if(compact === '6 3' || compact === '4 4'){ return 'dashed'; }
    return 'dotted';
  }

  function applyHistOverlayPattern(el, pattern){
    if(!el || !el.setAttribute){ return; }
    const dash = histOverlayPatternToDasharray(pattern);
    if(dash){
      el.setAttribute('stroke-dasharray', dash);
    }else{
      el.removeAttribute('stroke-dasharray');
    }
  }

  function prepareDistributionFits(values){
    if(!Array.isArray(values) || !values.length){
      return [];
    }
    const statsHelpers = Shared.stats || {};
    const keys = getActiveDistributionKeys();
    const results = [];
    if(!keys.length){
      return results;
    }
    const canFitViaStats = typeof statsHelpers.fitDistribution === 'function';
    const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    keys.forEach((key, index) => {
      let fitResult = null;
      if(canFitViaStats){
        try{
          fitResult = statsHelpers.fitDistribution(values, { distribution: key });
        }catch(err){
          console.error('hist fitDistribution error',{ key, message: err?.message });
        }
      }
      if((!fitResult || fitResult.valid === false || typeof fitResult.pdf !== 'function') && key === 'normal'){
        fitResult = createNormalFallbackFit(values);
      }
      if(!fitResult || typeof fitResult !== 'object'){
        fitResult = { key, label: key, valid: false, message: 'Fit unavailable' };
      }
      if(!fitResult.key){
        fitResult.key = key;
      }
      const option = state.distributionOptions.find(opt => opt.key === key);
      if(!fitResult.label){
        fitResult.label = option?.label || key;
      }
      const colorIndex = index % DEFAULT_DISTRIBUTION_COLORS.length;
      // Prefer configured option color (user choice) over fit-provided color
      fitResult.color = (option && option.color) || fitResult.color || DEFAULT_DISTRIBUTION_COLORS[colorIndex];
      fitResult.valid = fitResult.valid !== false && fitResult.params !== undefined ? true : fitResult.valid;
      // carry optional strokeWidth and alpha from configured distribution options
      if(option){
        if(Number.isFinite(Number(option.strokeWidth))){
          fitResult.strokeWidth = Number(option.strokeWidth);
        }
        if(Number.isFinite(Number(option.alpha))){
          // store as normalized 0..1
          fitResult.alpha = Math.min(1, Math.max(0, Number(option.alpha)));
        }
        fitResult.pattern = sanitizeHistOverlayPattern(option.pattern || 'solid');
      }
      results.push(fitResult);
      if(debugEnabled){
        histDebug('Debug: hist distribution fit',{ key: fitResult.key, valid: fitResult.valid !== false, message: fitResult.message || null });
      }
    });
    return results;
  }

  function createNormalFallbackFit(numericValues){
    if(!Array.isArray(numericValues) || numericValues.length < 2){
      return null;
    }
    const mean = numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length;
    const variance = numericValues.reduce((sum, value) => {
      const delta = value - mean;
      return sum + (delta * delta);
    }, 0) / Math.max(1, numericValues.length - 1);
    const sd = Math.sqrt(variance);
    if(!Number.isFinite(mean) || !Number.isFinite(sd) || sd <= 0){
      return null;
    }
    const sqrtTwoPi = Math.sqrt(2 * Math.PI);
    const sqrtTwo = Math.sqrt(2);
    const erf = (value) => {
      const sign = value < 0 ? -1 : 1;
      const x = Math.abs(value);
      const a1 = 0.254829592;
      const a2 = -0.284496736;
      const a3 = 1.421413741;
      const a4 = -1.453152027;
      const a5 = 1.061405429;
      const p = 0.3275911;
      const t = 1 / (1 + p * x);
      const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
      return sign * y;
    };
    return {
      key: 'normal',
      label: 'Normal',
      valid: true,
      params: { mean, sd },
      pdf(x){
        const z = (x - mean) / sd;
        return Math.exp(-0.5 * z * z) / (sd * sqrtTwoPi);
      },
      cdf(x){
        return 0.5 * (1 + erf((x - mean) / (sd * sqrtTwo)));
      }
    };
  }

  function computeOverlayMetrics(fits, options){
    if(!Array.isArray(fits) || !fits.length){
      return { pdfMax: 0, cdfMax: 0 };
    }
    const { xMin, xMax, binWidth, sampleCount, includePdf, includeCdf } = options || {};
    const scaleMode = normalizeHistPlotMode(options?.scaleMode) === HIST_PLOT_MODE_DENSITY ? HIST_PLOT_MODE_DENSITY : HIST_PLOT_MODE_HISTOGRAM;
    if(!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax === xMin){
      return { pdfMax: 0, cdfMax: 0 };
    }
    if(scaleMode === HIST_PLOT_MODE_HISTOGRAM && (!Number.isFinite(binWidth) || binWidth <= 0 || !Number.isFinite(sampleCount) || sampleCount <= 0)){
      return { pdfMax: 0, cdfMax: 0 };
    }
    const steps = Math.min(240, Math.max(24, Math.round((options?.plotPixels || 240) / 2)));
    const stepSize = (xMax - xMin) / Math.max(steps - 1, 1);
    let pdfMax = 0;
    let cdfMax = 0;
    for(let i=0;i<steps;i++){
      const x = xMin + stepSize * i;
      for(const fit of fits){
        if(!fit || fit.valid === false){ continue; }
        if(includePdf && typeof fit.pdf === 'function'){
          const density = fit.pdf(x);
          if(Number.isFinite(density) && density >= 0){
            const expected = scaleMode === HIST_PLOT_MODE_DENSITY
              ? density
              : density * sampleCount * binWidth;
            if(expected > pdfMax){ pdfMax = expected; }
          }
        }
        if(includeCdf && typeof fit.cdf === 'function'){
          const cumulative = clampUnit(fit.cdf(x));
          const expected = scaleMode === HIST_PLOT_MODE_DENSITY
            ? cumulative
            : cumulative * sampleCount;
          if(expected > cdfMax){ cdfMax = expected; }
        }
      }
    }
    return { pdfMax, cdfMax };
  }

  function estimateHistDensityBandwidth(sorted){
    if(!Array.isArray(sorted) || !sorted.length){
      return 1;
    }
    const n = sorted.length;
    const meanVal = sorted.reduce((acc, value) => acc + value, 0) / n;
    const variance = sorted.reduce((acc, value) => acc + Math.pow(value - meanVal, 2), 0) / (n - 1 || 1);
    const sigma = Math.sqrt(variance) || 0;
    const percentile = (p) => {
      if(!sorted.length){
        return NaN;
      }
      const pos = (sorted.length - 1) * p;
      const base = Math.floor(pos);
      const rest = pos - base;
      const baseVal = sorted[base];
      const nextVal = sorted[base + 1] !== undefined ? sorted[base + 1] : baseVal;
      return baseVal + rest * (nextVal - baseVal);
    };
    const iqrVal = percentile(0.75) - percentile(0.25);
    const scale = Math.min(sigma, iqrVal / 1.349 || Infinity) || sigma || Math.abs(sorted[0]) || 1;
    const bandwidth = 0.9 * scale * Math.pow(n, -0.2);
    const fallback = (sorted[n - 1] - sorted[0]) / (Math.sqrt(n) || 1) || 1;
    const resolved = Number.isFinite(bandwidth) && bandwidth > 0 ? bandwidth : fallback;
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      histDebug('Debug: hist density bandwidth resolved', { n, sigma, iqr: iqrVal, scale, bandwidth, fallback, resolved });
    }
    return resolved;
  }

  function computeHistDensitySeries(values, options = {}){
    const sorted = Array.isArray(values)
      ? values.filter(Number.isFinite).slice().sort((a, b) => a - b)
      : [];
    const requestedCount = Number(options.sampleCount);
    const sampleCount = Math.min(480, Math.max(64, Math.round(
      Number.isFinite(requestedCount) && requestedCount > 0
        ? requestedCount
        : HIST_DEFAULT_DENSITY_SAMPLE_COUNT
    )));
    if(!sorted.length){
      return { positions: [], densities: [], bandwidth: 1, domainMin: NaN, domainMax: NaN, peak: 0, minPositive: NaN };
    }
    const bandwidth = estimateHistDensityBandwidth(sorted);
    const dataMin = sorted[0];
    const dataMax = sorted[sorted.length - 1];
    const dataSpan = dataMax - dataMin;
    const pad = Math.max(bandwidth * 3, (Number.isFinite(dataSpan) ? dataSpan : 0) * 0.05);
    let domainMin = Number.isFinite(options.minVal) ? Number(options.minVal) : dataMin - pad;
    let domainMax = Number.isFinite(options.maxVal) ? Number(options.maxVal) : dataMax + pad;
    if(!Number.isFinite(domainMin) || !Number.isFinite(domainMax)){
      domainMin = dataMin;
      domainMax = dataMax;
    }
    if(domainMax === domainMin){
      domainMin -= 0.5;
      domainMax += 0.5;
    }

    // A uniform grid can entirely miss a narrow KDE peak when several series
    // share a much wider comparison domain. Build one deterministic hybrid grid:
    // enough uniform points to preserve the full domain, plus bandwidth-local
    // points around quantile anchors. This keeps the curve and its Y extent
    // stable across panel arrangements and graph resizing without increasing the
    // KDE bandwidth or changing the statistical estimate.
    const uniformCount = Math.max(32, Math.min(sampleCount, Math.round(sampleCount * 0.45)));
    const localBudget = Math.max(0, sampleCount - uniformCount);
    const anchorCount = Math.min(
      sorted.length,
      Math.max(1, Math.min(24, Math.floor(localBudget / 3) || 1))
    );
    let offsetsPerAnchor = anchorCount > 0 ? Math.floor(localBudget / anchorCount) : 0;
    offsetsPerAnchor = Math.max(3, Math.min(13, offsetsPerAnchor));
    if(offsetsPerAnchor % 2 === 0){
      offsetsPerAnchor -= 1;
    }

    const positionCandidates = [];
    const uniformStep = (domainMax - domainMin) / Math.max(uniformCount - 1, 1);
    for(let index = 0; index < uniformCount; index += 1){
      positionCandidates.push(domainMin + (uniformStep * index));
    }
    for(let anchorIndex = 0; anchorIndex < anchorCount; anchorIndex += 1){
      const sampleIndex = anchorCount === 1
        ? Math.floor((sorted.length - 1) / 2)
        : Math.round((anchorIndex * (sorted.length - 1)) / (anchorCount - 1));
      const anchor = sorted[sampleIndex];
      for(let offsetIndex = 0; offsetIndex < offsetsPerAnchor; offsetIndex += 1){
        const sigmaOffset = offsetsPerAnchor === 1
          ? 0
          : -3 + ((6 * offsetIndex) / (offsetsPerAnchor - 1));
        const position = anchor + (sigmaOffset * bandwidth);
        if(position >= domainMin && position <= domainMax){
          positionCandidates.push(position);
        }
      }
    }
    positionCandidates.push(domainMin, domainMax);
    positionCandidates.sort((a, b) => a - b);
    const domainSpan = Math.max(Math.abs(domainMax - domainMin), 1);
    const epsilon = domainSpan * 1e-12;
    const positions = positionCandidates.filter((position, index, source) => (
      index === 0 || Math.abs(position - source[index - 1]) > epsilon
    ));

    const densities = [];
    const denom = sorted.length * bandwidth * Math.sqrt(2 * Math.PI);
    for(let index = 0; index < positions.length; index += 1){
      const x = positions[index];
      let sum = 0;
      for(let sampleIndex = 0; sampleIndex < sorted.length; sampleIndex += 1){
        const u = (x - sorted[sampleIndex]) / bandwidth;
        sum += Math.exp(-0.5 * u * u);
      }
      densities.push(denom ? sum / denom : 0);
    }
    const peak = densities.length ? densities.reduce((max, density) => (density > max ? density : max), 0) : 0;
    const minPositive = densities.reduce((min, density) => (density > 0 && density < min ? density : min), Infinity);
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      histDebug('Debug: hist density series computed', {
        bandwidth,
        requestedSampleCount: sampleCount,
        renderedSampleCount: positions.length,
        uniformCount,
        anchorCount,
        offsetsPerAnchor,
        domainMin,
        domainMax,
        peak,
        minPositive: Number.isFinite(minPositive) ? minPositive : null
      });
    }
    return {
      positions,
      densities,
      bandwidth,
      domainMin,
      domainMax,
      peak,
      minPositive: Number.isFinite(minPositive) ? minPositive : NaN
    };
  }

  function initHot(){
    histDebug('Debug: hist initHot using shared factory', { hasFactory: typeof Shared.hot?.createStandardTable === 'function' });
    if(typeof Shared.hot?.createStandardTable !== 'function'){
      console.error('hist initHot missing Shared.hot.createStandardTable');
      return;
    }
    const data = seedHistDefaultHeaderRow(Shared.createEmptyData(HIST_DEFAULT_ROWS, HIST_DEFAULT_COLS));
    let histScheduleProxyCount = 0;
    const scheduleHistDrawProxy = scheduleMeta => {
      if(shouldSkipHistHotSchedule(scheduleMeta)){
        return;
      }
      invalidateHistStatsAnalysis(getHistProjectionSession({ reason: scheduleMeta?.source || 'hist-table-change' }), 'data');
      histScheduleProxyCount += 1;
      if(histScheduleProxyCount <= 5){
        histDebug('Debug: hist scheduleDraw proxy invoked', {
          count: histScheduleProxyCount,
          source: scheduleMeta?.source || null
        }); // Debug: table change trigger
        if(histScheduleProxyCount === 5){
          histDebug('Debug: hist scheduleDraw proxy suppressing further logs'); // Debug: proxy log suppression notice
        }
      }
      if(getHistNodeById('histStatsResults')){
        updateHistStats([]);
      }
      captureHistSessionStateFromActive(getHistProjectionSession({ reason: 'hist-projection-mutation' }), {
        reason: scheduleMeta?.source || 'hist-table-change',
        syncControls: true,
        captureStatsPanel: false
      });
      scheduleActiveHistDraw({ reason: scheduleMeta?.source || 'hist-table-change', renderImpact: 'analysis' });
    };

    const createHistTable = (container) => {
      let instance = null;
      instance = Shared.hot.createStandardTable(container, { rows: HIST_DEFAULT_ROWS, cols: HIST_DEFAULT_COLS }, scheduleHistDrawProxy, {
        debugLabel: 'hist',
        ariaLabel: 'Histogram input data table',
        data,
        firstRowClassName: 'hot-header-row htCenter',
        pinFirstRow: true,
        scheduleOnLoadData: true,
        hotOptions: {
          stretchH: 'all',
          minSpareRows: 10,
          afterChange(changes, source){
            if(changes){
              histDebug('hist afterChange', { count: changes.length, source });
              syncHistActiveDataViewFromHot(instance, 'afterChange');
            }
          },
          afterLoadData(){
            syncHistActiveDataViewFromHot(instance, 'afterLoadData');
          },
          afterSelectionEnd(){
            activateHistDataToolbar('table-selection');
          },
          afterUndo(){
            histDebug('hist undo');
          },
          afterRedo(){
            histDebug('hist redo');
          }
        }
      });
      if(instance){
        instance.__histHostContainer = container || null;
      }
      return instance;
    };
    const ensureHistHotForActiveTab = () => {
      const wrapper = getHistNodeById('histHotWrapper');
      const baseContainer = getHistNodeById('histHot');
      const tableTabId = Shared.hot?.resolveTableTabId?.({
        type: 'hist',
        component: hist,
        wrapper,
        container: baseContainer,
        reason: 'hist-ensure-hot'
      }) || null;
      if(typeof Shared.hot?.ensureTableForTab !== 'function' || !wrapper || !baseContainer){
        if(!state.hot){
          state.hot = createHistTable(baseContainer);
        }
        if(state.hot){
          state.hot.__histHostContainer = baseContainer;
          state.hot.__histTabId = tableTabId;
          ensureHistDefaultHeaderRow(state.hot);
          ensureHistDataViewsForHot(state.hot, {
            wrapper,
            container: baseContainer
          });
          syncHistActiveDataViewFromHot(state.hot, 'ensure-active-tab');
        }
        return state.hot;
      }
      const entry = Shared.hot.ensureTableForTab({
        type: 'hist',
        tabId: tableTabId,
        wrapper,
        container: baseContainer,
        createInstance: createHistTable
      });
      if(entry?.instance){
        state.hot = entry.instance;
      }
      if(state.hot){
        state.hot.__histHostContainer = entry?.container || baseContainer;
        state.hot.__histTabId = entry?.tabId || tableTabId;
        ensureHistDefaultHeaderRow(state.hot);
        ensureHistDataViewsForHot(state.hot, {
          wrapper,
          container: entry?.container || baseContainer
        });
        syncHistActiveDataViewFromHot(state.hot, 'ensure-active-tab');
      }
      return state.hot;
    };
    state.hot = ensureHistHotForActiveTab();
    state.ensureHotForActiveTab = ensureHistHotForActiveTab;
    syncHistSessionManagersFromActive();
    syncHistSessionRefsFromActive();
    bindHistDataToolbar();
  }

  const bindHistControlHandler = Shared.componentLifecycle.createOwnerControlBinder({
    componentKey: 'hist',
    resolveOwner: (event, meta) => getHistCallbackOwner({
      event,
      target: meta?.target,
      reason: meta?.reason
    }),
    isOwnerActive: isHistCallbackOwnerActive
  });

  function initControls(){
    const histPlotMode=getHistNodeById('histPlotMode'), histSeriesDisplay=getHistNodeById('histSeriesDisplay'), histPanelArrangement=getHistNodeById('histPanelArrangement'), histSharedYScale=getHistNodeById('histSharedYScale'), histShowLegend=getHistNodeById('histShowLegend'), histShowStatsSummary=getHistNodeById('histShowStatsSummary'), histBins=getHistNodeById('histBins'), histShowGrid=getHistNodeById('histShowGrid'), histShowFrame=getHistNodeById('histShowFrame'), histLogY=getHistNodeById('histLogY'), histXMin=getHistNodeById('histXMin'), histXMax=getHistNodeById('histXMax'), histYMax=getHistNodeById('histYMax'), histFontSize=getHistNodeById('histFontSize'), histFontSizeVal=getHistNodeById('histFontSizeVal');
    const histStatsDiagnosticsMode=getHistNodeById('histStatsDiagnosticsMode'), histStatsComparisonMode=getHistNodeById('histStatsComparisonMode');
    const histComputeStats=getHistNodeById('histComputeStats');
    const histFrequencyCreateMode=getHistNodeById('histFrequencyCreateMode');
    const histFrequencyTabulateMode=getHistNodeById('histFrequencyTabulateMode');
    const histBinningMode=getHistNodeById('histBinningMode');
    const histBinWidth=getHistNodeById('histBinWidth');
    const histFirstBinCenterAuto=getHistNodeById('histFirstBinCenterAuto');
    const histFirstBinCenter=getHistNodeById('histFirstBinCenter');
    const histLastBinCenterAuto=getHistNodeById('histLastBinCenterAuto');
    const histLastBinCenter=getHistNodeById('histLastBinCenter');
    if(histFontSize?.dataset){
      histFontSize.dataset.fontBasePt = String(histFontSize.value);
      histDebug('Debug: hist font size base initialized',{ value: histFontSize.value }); // Debug: initial base size
    }
    chartStyle.renderFontSizeLabel({ element: histFontSizeVal, pt: Number(histFontSize.value), input: histFontSize, manual: true });
    state.distributionOptions = getDistributionOptions();
    state.distributionSettings.selections = mergeDistributionSelections(state.distributionSettings?.selections || {}, state.distributionOptions);
    state.frequencySettings = sanitizeHistFrequencySettings(state.frequencySettings);
    state.seriesLayout = sanitizeHistSeriesLayout(state.seriesLayout || {});
    state.runtimeControls = normalizeHistRuntimeControls({
      ...(state.runtimeControls || {}),
      bins: histBins ? histBins.value : undefined,
      showGrid: histShowGrid ? !!histShowGrid.checked : undefined,
      showFrame: histShowFrame ? !!histShowFrame.checked : undefined,
      showStatsSummary: histShowStatsSummary ? !!histShowStatsSummary.checked : undefined,
      logY: histLogY ? !!histLogY.checked : undefined,
      xMin: histXMin ? histXMin.value : undefined,
      xMax: histXMax ? histXMax.value : undefined,
      yMax: histYMax ? histYMax.value : undefined,
      fontSize: histFontSize ? histFontSize.value : undefined
    });
    applyHistPlotMode(histPlotMode?.value || state.plotMode, { schedule: false, syncDefaults: false });
    syncHistFrequencyControls();

    const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    if(histPlotMode){
      histPlotMode.value = normalizeHistPlotMode(state.plotMode);
      histPlotMode.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-plot-mode-change', owner => {
          applyHistPlotMode(histPlotMode.value, { schedule: false });
          commitHistActiveStateToOwner(owner, { reason: 'hist-plot-mode-change' });
          scheduleHistOwnerDraw(owner, Shared.componentLifecycle.createStructuralDrawOptions('hist-plot-mode-change', {
            tabId: owner.tabId || undefined
          }));
        });
      });
    }
    bindHistBarControls();
    if(histSeriesDisplay){
      histSeriesDisplay.value = state.seriesLayout.display;
      histSeriesDisplay.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-series-display-change', owner => {
          state.seriesLayout = sanitizeHistSeriesLayout({
            ...state.seriesLayout,
            display: histSeriesDisplay.value
          });
          syncHistSeriesLayoutControls();
          commitHistUserStateToOwner(owner, { reason: 'hist-series-display-change' });
          scheduleHistOwnerDraw(owner, Shared.componentLifecycle.createStructuralDrawOptions('hist-series-display-change', {
            tabId: owner.tabId || undefined
          }));
        });
      });
    }
    if(histPanelArrangement){
      histPanelArrangement.value = state.seriesLayout.arrangement;
      histPanelArrangement.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-panel-arrangement-change', owner => {
          state.seriesLayout = sanitizeHistSeriesLayout({
            ...state.seriesLayout,
            arrangement: histPanelArrangement.value
          });
          syncHistSeriesLayoutControls();
          commitHistUserStateToOwner(owner, { reason: 'hist-panel-arrangement-change' });
          scheduleHistOwnerDraw(owner, Shared.componentLifecycle.createStructuralDrawOptions('hist-panel-arrangement-change', {
            tabId: owner.tabId || undefined
          }));
        });
      });
    }
    if(histSharedYScale){
      histSharedYScale.checked = state.seriesLayout.sharedY !== false;
      histSharedYScale.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-shared-y-scale-change', owner => {
          state.seriesLayout = sanitizeHistSeriesLayout({
            ...state.seriesLayout,
            sharedY: !!histSharedYScale.checked
          });
          commitHistUserStateToOwner(owner, { reason: 'hist-shared-y-scale-change' });
          scheduleHistOwnerDraw(owner, Shared.componentLifecycle.createStructuralDrawOptions('hist-shared-y-scale-change', {
            tabId: owner.tabId || undefined
          }));
        });
      });
    }
    syncHistSeriesLayoutControls();
    if(histShowLegend){
      histShowLegend.dataset.undoIgnore = '1';
      histShowLegend.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-legend-toggle', ({ session }) => {
          if(!commitHistLegendVisibility(session, histShowLegend.checked)) projectHistLegendControl(session);
        });
      });
    }
    if(histStatsDiagnosticsMode){
      histStatsDiagnosticsMode.value = sanitizeHistDiagnosticsMode(state.statsSettings?.diagnosticsMode);
      histStatsDiagnosticsMode.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-stats-diagnostics-change', owner => {
          commitHistScientificSettings(owner.session,{diagnosticsMode:histStatsDiagnosticsMode.value},'hist-stats-diagnostics-change');
        });
      });
    }
    if(histStatsComparisonMode){
      histStatsComparisonMode.value = sanitizeHistComparisonMode(state.statsSettings?.comparisonMode);
      histStatsComparisonMode.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-stats-comparison-change', owner => {
          commitHistScientificSettings(owner.session,{comparisonMode:histStatsComparisonMode.value},'hist-stats-comparison-change');
        });
      });
    }
    if(histComputeStats){
      histComputeStats.addEventListener('click', event => {
        runHistEventOwnerCallback(event, 'hist-calculate-statistics', owner => {
          calculateHistStatisticsForOwner(owner);
        });
      });
    }
    const histShowPdfInput=getHistNodeById('histShowPdf');
    const histShowCdfInput=getHistNodeById('histShowCdf');
    if(histShowPdfInput){
      histShowPdfInput.checked=!!state.distributionSettings.showPdf;
      histShowPdfInput.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'distribution-pdf-toggle', owner => {
          state.distributionSettings = normalizeHistDistributionSettingsForActiveMode({
            ...state.distributionSettings,
            showPdf: !!histShowPdfInput.checked
          }, state.plotMode, state.frequencySettings);
          histShowPdfInput.checked = !!state.distributionSettings.showPdf;
          if(debugEnabled){
            histDebug('Debug: hist showPdf toggle',{ checked: state.distributionSettings.showPdf });
          }
          commitHistActiveStateToOwner(owner, { reason: 'distribution-pdf-toggle' });
          scheduleHistOwnerDraw(owner, { reason: 'distribution-pdf-toggle', tabId: owner.tabId || undefined, renderImpact: 'paint' });
        });
      });
    }
    if(histShowCdfInput){
      histShowCdfInput.checked=!!state.distributionSettings.showCdf;
      histShowCdfInput.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'distribution-cdf-toggle', owner => {
          state.distributionSettings = normalizeHistDistributionSettingsForActiveMode({
            ...state.distributionSettings,
            showCdf: !!histShowCdfInput.checked
          }, state.plotMode, state.frequencySettings);
          histShowCdfInput.checked = !!state.distributionSettings.showCdf;
          if(debugEnabled){
            histDebug('Debug: hist showCdf toggle',{ checked: state.distributionSettings.showCdf });
          }
          commitHistActiveStateToOwner(owner, { reason: 'distribution-cdf-toggle' });
          scheduleHistOwnerDraw(owner, { reason: 'distribution-cdf-toggle', tabId: owner.tabId || undefined, renderImpact: 'paint' });
        });
      });
    }
    syncHistPlotModeControls();
    projectHistDistributionControlsFromState({ rebuild: true });
    syncHistStatsControls();
    ensureHistStatsInferenceControls();
    histFrequencyCreateMode?.addEventListener('change', event => {
      runHistEventOwnerCallback(event, 'hist-frequency-create-mode-change', owner => {
        applyHistFrequencySettings({ createMode: sanitizeHistFrequencyCreateMode(histFrequencyCreateMode.value) }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-frequency-create-mode-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    histFrequencyTabulateMode?.addEventListener('change', event => {
      runHistEventOwnerCallback(event, 'hist-frequency-tabulate-mode-change', owner => {
        applyHistFrequencySettings({ tabulateMode: sanitizeHistFrequencyTabulateMode(histFrequencyTabulateMode.value) }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-frequency-tabulate-mode-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    histBinningMode?.addEventListener('change', event => {
      runHistEventOwnerCallback(event, 'hist-binning-mode-change', owner => {
        applyHistFrequencySettings({ binningMode: sanitizeHistBinningMode(histBinningMode.value) }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-binning-mode-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    histBinWidth?.addEventListener('input', event => {
      runHistEventOwnerCallback(event, 'hist-bin-width-change', owner => {
        applyHistFrequencySettings({ manualBinWidth: sanitizePositiveFinite(histBinWidth.value) }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-bin-width-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    histFirstBinCenterAuto?.addEventListener('change', event => {
      runHistEventOwnerCallback(event, 'hist-first-center-auto-change', owner => {
        applyHistFrequencySettings({ firstCenterAuto: !!histFirstBinCenterAuto.checked }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-first-center-auto-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    histFirstBinCenter?.addEventListener('input', event => {
      runHistEventOwnerCallback(event, 'hist-first-center-change', owner => {
        applyHistFrequencySettings({ firstCenter: sanitizeOptionalFinite(histFirstBinCenter.value) }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-first-center-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    histLastBinCenterAuto?.addEventListener('change', event => {
      runHistEventOwnerCallback(event, 'hist-last-center-auto-change', owner => {
        applyHistFrequencySettings({ lastCenterAuto: !!histLastBinCenterAuto.checked }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-last-center-auto-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    histLastBinCenter?.addEventListener('input', event => {
      runHistEventOwnerCallback(event, 'hist-last-center-change', owner => {
        applyHistFrequencySettings({ lastCenter: sanitizeOptionalFinite(histLastBinCenter.value) }, { schedule: false });
        commitHistUserStateToOwner(owner, { reason: 'hist-last-center-change' });
        scheduleHistOwnerDraw(owner, { reason: 'hist-frequency-settings-change', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
      });
    });
    const bindRuntimeControl = (node, eventName, key, valueFactory, reason, renderImpact, afterUpdate) => {
      node?.addEventListener(eventName, event => {
        runHistEventOwnerCallback(event, reason, owner => {
          setHistRuntimeControl(key, valueFactory());
          if(typeof afterUpdate === 'function'){
            afterUpdate();
          }
          commitHistActiveStateToOwner(owner, { reason });
          scheduleHistOwnerDraw(owner, { reason, tabId: owner.tabId || undefined, renderImpact });
        });
      });
    };
    bindRuntimeControl(histBins, 'input', 'bins', () => histBins.value, 'hist-bins-change', 'analysis');
    bindRuntimeControl(histShowGrid, 'input', 'showGrid', () => !!histShowGrid.checked, 'hist-grid-toggle', 'paint');
    bindRuntimeControl(histShowStatsSummary, 'change', 'showStatsSummary', () => !!histShowStatsSummary.checked, 'hist-stats-summary-toggle', 'layout');
    bindRuntimeControl(histLogY, 'input', 'logY', () => !!histLogY.checked, 'hist-log-y-toggle', 'analysis');
    bindRuntimeControl(histXMin, 'input', 'xMin', () => histXMin.value, 'hist-x-min-change', 'analysis');
    bindRuntimeControl(histXMax, 'input', 'xMax', () => histXMax.value, 'hist-x-max-change', 'analysis');
    bindRuntimeControl(histYMax, 'input', 'yMax', () => histYMax.value, 'hist-y-max-change', 'analysis');
    const histAxisPresentationHost = getHistAxisPresentationHost();
    Shared.cartesianAxisPresentationControls.mount(histAxisPresentationHost);
    Shared.cartesianAxisPresentationControls.getInputs(histAxisPresentationHost).forEach(input => {
      input.dataset.undoIgnore = '1';
      input.dataset.sessionIgnoreDirty = '1';
      input.addEventListener('change', event => {
        runHistEventOwnerCallback(event, 'hist-axis-presentation', owner => {
          const ownerSession = owner?.session;
          if(!ownerSession?.state) return;
          Shared.styleUndo.commitOwnerCartesianAxisPresentation({
            owner: ownerSession, host: histAxisPresentationHost,
            readControls: () => ownerSession.state.runtimeControls,
            isLive: () => histSessionsByTabId.get(ownerSession.tabId) === ownerSession,
            isActive: () => isHistSessionActiveForModuleState(ownerSession),
            writeControls(axisPresentation2d, showFrame){
              ownerSession.state.runtimeControls = normalizeHistRuntimeControls({ ...ownerSession.state.runtimeControls, axisPresentation2d, showFrame });
              ownerSession.updatedAt = Date.now();
              if(isHistSessionActiveForModuleState(ownerSession)) state.runtimeControls = ownerSession.state.runtimeControls;
            },
            frameControl: () => getHistNodeById('histShowFrame'),
            redraw: options => scheduleHistOwnerDraw(owner, options)
          });
        });
      });
    });
    bindRuntimeControl(histShowFrame, 'change', 'showFrame', () => !!histShowFrame.checked, 'hist-frame-toggle', 'paint', () => {
      histDebug('Debug: hist showFrame change',{checked:histShowFrame.checked});
    });
    histFontSize.addEventListener('input', event => {
      runHistEventOwnerCallback(event, 'hist-font-size-change', owner => {
      setHistRuntimeControl('fontSize', histFontSize.value);
      if(histFontSize.dataset){
        histFontSize.dataset.fontBasePt = String(histFontSize.value);
        histDebug('Debug: hist font size input manual set',{ value: histFontSize.value }); // Debug: manual slider update
      }
      chartStyle.renderFontSizeLabel({ element: histFontSizeVal, pt: Number(histFontSize.value), input: histFontSize, manual: true });
      commitHistActiveStateToOwner(owner, { reason: 'hist-font-size-change' });
      scheduleHistOwnerDraw(owner, { reason: 'hist-font-size-change', tabId: owner.tabId || undefined, renderImpact: 'layout' });
      });
    });

    // Example + Import
    const exampleBtn = getHistNodeById('histLoadExample');
    const loadExampleData = event => runHistEventOwnerCallback(event, 'hist-example-load', owner => {
      const exampleRecord = Shared.exampleDatasets?.get?.('hist');
      const example = exampleRecord?.data;
      if(!Array.isArray(example)){
        console.warn('histogram example load skipped: biomedical example registry unavailable');
        return;
      }
      markHistOverlayPending('example-data');
      state.hot.loadData(example, {
        source: 'example-load',
        recordUndo: true,
        undoLabel: 'table:hist:example-load'
      });
      Shared.exampleDatasets?.applyNotesState?.(state.notes, exampleRecord);
      histDebug('biomedical histogram example loaded', { rows: example.length - 1, series: example[0].length });
      commitHistActiveStateToOwner(owner, { reason: 'hist-example-load' });
      Shared.colorSchemes?.applyToActiveTab?.('hist', Shared.colorSchemes?.getDefaultSchemeId?.('hist') || 'normal');
      scheduleHistOwnerDraw(owner, { reason: 'hist-example-load', tabId: owner.tabId || undefined, renderImpact: 'analysis' });
    });
    if(exampleBtn){
      exampleBtn.addEventListener('click', loadExampleData);
    } else {
      console.warn('hist example button missing');
    }
    const histImportBtn=getHistNodeById('histImport');
    const histFileInput=getHistNodeById('histFile');
    const tableImport = Shared.tableImport;
    const openImportPicker = () => {
      if(!histFileInput || typeof histFileInput.click !== 'function'){
        return false;
      }
      histFileInput.value = '';
      histFileInput.click();
      return true;
    };
    hist.__desktopCommandActions = {
      loadExampleData: () => {
        loadExampleData(null);
        return { status: 'handled' };
      },
      importData: () => openImportPicker()
        ? { status: 'sent' }
        : { status: 'skipped', reason: 'component-command-unavailable' }
    };
    if(histImportBtn && histFileInput){
      bindHistControlHandler(histImportBtn, 'click', 'import-table', openImportPicker);
      bindHistControlHandler(histFileInput, 'change', 'import-file', ()=>{
        const importOwner = getHistCallbackOwner({
          hot: state.hot,
          reason: 'hist-import-file'
        });
        const importHot = importOwner.hot || state.hot;
        if(!isHistCallbackOwnerActive(importOwner)){
          return;
        }
        if(!tableImport || typeof tableImport.openFile !== 'function'){
          console.warn('hist import skipped: Shared.tableImport.openFile unavailable');
          return;
        }
        const importPromise = tableImport.openFile(histFileInput, {
          hot: importHot,
          minCols: HIST_DEFAULT_COLS,
          minRows: HIST_DEFAULT_ROWS,
          importOwnerTabId: importOwner.tabId,
          scheduleDraw: () => {
            if(!isHistCallbackOwnerActive(importOwner)){
              commitHistOwnerHotRuntime(importOwner, {
                reason: 'hist-import-load-inactive',
                refreshDataViews: true
              });
              return;
            }
            commitHistOwnerHotRuntime(importOwner, {
              reason: 'hist-import-load',
              refreshDataViews: true
            });
            markHistOverlayPending('file-import');
            scheduleHistOwnerDraw(importOwner, {
              force: true,
              reason: 'import-load',
              renderImpact: 'structural',
              skipThresholdEvaluation: true,
              refreshDataViews: true
            });
          },
          debugLabel: 'hist',
          onProcessed: info => histDebug('hist data imported',{rows: info?.rows, cols: info?.cols}),
          onCompleted: () => {
            if(!isHistCallbackOwnerActive(importOwner)){
              commitHistOwnerHotRuntime(importOwner, {
                reason: 'hist-import-complete-inactive',
                refreshDataViews: true
              });
              return;
            }
            commitHistOwnerHotRuntime(importOwner, {
              reason: 'hist-import-complete',
              refreshDataViews: true
            });
            const renderReason = 'import-load';
            markHistOverlayPending(renderReason);
            forceHistOverlay(renderReason, { message: 'Rendering histogram...' });
          }
        });
        Promise.resolve(importPromise).then(result => {
          if(result){
            commitHistOwnerHotRuntime(importOwner, {
              reason: isHistCallbackOwnerActive(importOwner)
                ? 'hist-import-resolved'
                : 'hist-import-resolved-inactive',
              refreshDataViews: true
            });
          }
        }).catch(err => {
          console.error('hist import failed', err);
        });
      });
    } else {
      console.warn('hist import controls missing', {
        hasImportBtn: !!histImportBtn,
        hasFileInput: !!histFileInput
      });
    }

    if (Shared.exporter && typeof Shared.exporter.mountSvgControls === 'function') {
      Shared.exporter.mountSvgControls({
        container: getHistNodeById('histExportControls'),
        getSvg: () => getHistNodeById('histSvg'),
        fileName: 'histogram',
        contextLabel: 'hist-export',
        componentName: 'hist'
      });
      histDebug('Debug: hist export controls mounted', { hasExporter: true }); // Debug: hist export mount
    } else {
      histDebug('Debug: hist export controls unavailable', { hasExporter: !!Shared.exporter }); // Debug: hist export fallback
    }

    // File Save/Open
    function getPayload(context = {}){
      const captureContext = Shared.componentLifecycle?.resolvePayloadCaptureContext?.('hist', context, {
        component: hist,
        projectedSession: projectedHistSession,
        root: state.root || null
      }) || null;
      const requestedTabId = captureContext?.requestedTabId
        || (typeof context?.tabId === 'string' && context.tabId.trim() ? context.tabId.trim() : null);
      if(requestedTabId && captureContext?.canCaptureLive !== true){
        const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
        return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : null;
      }
      const activeSession = requestedTabId
        ? getHistSession(requestedTabId, { tabId: requestedTabId, reason: 'hist-payload-owner-session' }, { create: false })
        : getActiveHistSessionForState();
      syncHistRuntimeControlsFromDom();
      const sessionHot = activeSession?.managers?.hot || null;
      let activeHot = sessionHot
        || (captureContext?.canCaptureLive === true || !requestedTabId ? state.hot : null);
      const hotOwnerId = getHistHotOwnerTabId(activeHot);
      if(activeHot && activeSession?.tabId
        && ((hotOwnerId && hotOwnerId !== String(activeSession.tabId)) || (!sessionHot && !hotOwnerId))){
        activeHot = null;
      }
      if(!activeHot){
        const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
        return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : null;
      }
      const notesSnapshot = captureHistNotesMirror();
      const notesText = notesSnapshot.text || '';
      const notesOpen = !!notesSnapshot.open;
      const activeManager = activeSession?.managers?.dataViews || activeHot.__histDataViewsManager || null;
      const dataViewsPayload = activeManager?.serialize?.({ includeData: true }) || null;
      const includeDataViews = Shared.dataViewPersistence.shouldPersistDataViews(dataViewsPayload);
      const payloadSourceData = Shared.dataViews?.resolveRawDataForPersistence?.(dataViewsPayload, activeHot.getData())
        || activeHot.getData();
      const axisSettings = ensureAxisSettings();
      const axisLimits = readHistAxisLimitsFromInputs();
      const plotMode = normalizeHistPlotMode(state.plotMode);
      const statsPanelModel = captureHistStatsPanelModel(null, activeSession);
      if(activeSession){
        activeSession.results = createDefaultHistResultsState({
          statsPanelModel,
          analysisModel: activeSession.results?.analysisModel
        });
        activeSession.updatedAt = Date.now();
      }
      const runtimeControls = normalizeHistRuntimeControls(state.runtimeControls || {});
      const c={
        plotMode,
        seriesLayout: sanitizeHistSeriesLayout(state.seriesLayout || {}),
        title:state.titleText,
        xLabel:state.xLabelText,
        yLabel:state.yLabelText,
        ...histLegendIntent(state),
        seriesColors: state.seriesColors && typeof state.seriesColors === 'object' ? { ...state.seriesColors } : {},
        fillPatterns: state.fillPatterns && typeof state.fillPatterns === 'object' ? { ...state.fillPatterns } : {},
        fillPattern: state.barFillPattern,
        patternColors: { ...(state.patternColors || {}) },
        patternColor: state.barPatternColor,
        densityLineColors: state.densityLineColors && typeof state.densityLineColors === 'object' ? { ...state.densityLineColors } : {},
        traceOpacity: normalizeHistTraceOpacity(state.traceOpacity),
        seriesOpacities: normalizeHistSeriesOpacities(state.seriesOpacities),
        seriesBorderWidths: normalizeHistSeriesBorderWidths(state.seriesBorderWidths),
        colorScheme: Shared.colorSchemes?.getSelectedSchemeId?.('hist') || 'normal',
        fill:state.barFill,
        border:state.barBorder,
        borderWidth:state.barBorderWidth,
        bins: runtimeControls.bins,
        frequency: sanitizeHistFrequencySettings(state.frequencySettings),
        showGrid: !!runtimeControls.showGrid,
        gridStyle:getGridStyle(axisSettings.strokeWidth),
        showFrame: !!runtimeControls.showFrame,
        axisPresentation2d: runtimeControls.axisPresentation2d,
        showStatsSummary: !!runtimeControls.showStatsSummary,
        logY: !!runtimeControls.logY,
        fontSize: runtimeControls.fontSize,
        ...(runtimeControls.legendLayout ? { legendLayout: runtimeControls.legendLayout } : {}),
        fontStyles: (exportFontStyles('hist', { tabId: activeSession?.tabId || getHistProjectionTabId() || null }) || undefined),
        axis:{
          strokeWidth: axisSettings.strokeWidth,
          color: axisSettings.color,
          tickIntervalX: axisSettings.x?.tickInterval ?? null,
          tickIntervalY: axisSettings.y?.tickInterval ?? null,
          autoRangeHintY: axisSettings.y?.autoRangeHint ?? null,
          majorTickLengthX: axisSettings.x?.majorTickLength ?? null,
          majorTickLengthY: axisSettings.y?.majorTickLength ?? null,
          xLabelAngle: axisSettings.x?.labelAngle ?? null,
          minorTicksX: axisSettings.x?.minorTicks ?? false,
          minorTicksY: axisSettings.y?.minorTicks ?? false,
          ...chartStyle.serializeMinorTickExtent(axisSettings),
          minorTickSubdivisionsX: chartStyle.normalizeMinorTickCount(axisSettings.x?.minorTickSubdivisions),
          minorTickSubdivisionsY: chartStyle.normalizeMinorTickCount(axisSettings.y?.minorTickSubdivisions),
          minorTickSpacingX: chartStyle.normalizeMinorTickSpacing(axisSettings.x?.minorTickSpacing),
          minorTickSpacingY: chartStyle.normalizeMinorTickSpacing(axisSettings.y?.minorTickSpacing),
          notationX: axisSettings.x?.notation ?? 'auto',
          notationY: axisSettings.y?.notation ?? 'auto'
        },
        axisLimits,
        distributions:{
          selected:getActiveDistributionKeys(),
          showPdf:!!state.distributionSettings.showPdf,
          showCdf:!!state.distributionSettings.showCdf,
          alpha:state.distributionSettings.alpha,
          options: Array.isArray(state.distributionOptions)
            ? state.distributionOptions.map((entry, index) => sanitizeDistributionOptionEntry(entry, index, entry))
            : []
        },
        stats: {
          diagnosticsMode: sanitizeHistDiagnosticsMode(state.statsSettings?.diagnosticsMode),
          comparisonMode: sanitizeHistComparisonMode(state.statsSettings?.comparisonMode),
          advisor: createDefaultHistAdvisorState(activeSession?.advisor),
          analysisSignature: statsPanelModel.analysisSignature || '',
          analysisModel: normalizeHistStatsAnalysisModel(activeSession?.results?.analysisModel),
          resultsModel: statsPanelModel.resultsModel || null,
          reportModel: statsPanelModel.reportModel || null
        },
        notes: {
          text: notesText,
          open: notesOpen
        },
        labelPositions: state.labelPositions || null
      };
    const payload = {
        type:'hist',
        data: includeDataViews ? payloadSourceData : (Shared.hot.resolveCommittedRawPayloadMatrix(activeHot, payloadSourceData)
          || Shared.hot.trimTrailingEmptyCols(payloadSourceData)),
        exclusions: activeHot?.exportExclusions?.() || Shared.hot.exportExclusions(activeHot),
        filters: activeHot?.exportFilters?.() || Shared.hot.exportFilters(activeHot),
        dataViews: includeDataViews ? dataViewsPayload : undefined,
        activeDataViewId: includeDataViews ? (dataViewsPayload?.activeViewId || null) : undefined,
        config: c
      };
      histDebug('Debug: hist.getPayload captured state', {
        rows: payload.data?.length || 0,
        bins: c.bins,
        hasLogY: c.logY,
        axisLimits: c.axisLimits
      });
      return payload;
    }
    function applyHistPayload(payload, meta){
      const source = meta?.source || 'unknown';
      if(!payload || payload.type !== 'hist'){
        console.warn('hist payload rejected', { source, hasType: !!payload?.type });
        return false;
      }
      if(meta?.flagOverlay){
        const overlayReason = meta?.overlayReason || (typeof source === 'string' ? `payload-${source}` : 'payload');
        markHistOverlayPending(overlayReason);
      }
      const skipDraw = meta?.skipDraw === true;
      const styleOnly = meta?.styleOnly === true || meta?.colorSchemeOnly === true;
      const skipDataLoad = meta?.skipDataLoad === true || styleOnly;
      const scheduleTargetTab = meta?.tab || meta?.tabId || getHistProjectionTabId() || null;
      const hasExplicitScheduleTarget = !!(meta?.tab || meta?.tabId);
      const scheduleTargetSession = scheduleTargetTab
        ? getHistSession(scheduleTargetTab, { ...(meta || {}), reason: 'hist-payload-scheduler-owner' }, { create: false, fallbackActive: false })
        : getActiveHistSessionForState();
      const canMuteActiveScheduler = hasExplicitScheduleTarget
        ? !!(scheduleTargetSession && isHistSessionActivationTarget(scheduleTargetSession))
        : (!scheduleTargetSession || isHistSessionActivationTarget(scheduleTargetSession));
      let scheduleBackup = null;
      let mutedScheduleDraw = null;
      if(skipDraw && canMuteActiveScheduler && typeof state.scheduleDraw === 'function'){
        mutedScheduleDraw = () => {};
        scheduleBackup = state.scheduleDraw;
        state.scheduleDraw = mutedScheduleDraw;
      }
      const hot = state.ensureHotForActiveTab?.() || state.hot;
      if(hot){
        state.hot = hot;
      }
      const rawDataMatrix = Array.isArray(payload.data) ? payload.data : [];
      const serializedViews = (payload.dataViews && typeof payload.dataViews === 'object') ? payload.dataViews : null;
      const requestedActiveViewId = payload.activeDataViewId || serializedViews?.activeViewId || null;
      const dataManager = state.hot
        ? ensureHistDataViewsForHot(state.hot, {
            wrapper: getHistNodeById('histHotWrapper'),
            container: state.hot.__histHostContainer || getHistNodeById('histHot')
          })
        : null;
      if(!styleOnly && dataManager){
        if(serializedViews){
          dataManager.deserialize(serializedViews, {
            fallbackData: rawDataMatrix,
            activeViewId: requestedActiveViewId,
            silent: true,
            activate: false
          });
        }else{
          dataManager.initialize(rawDataMatrix, { rawTitle: 'Raw' });
        }
      }
      const matrixData = dataManager?.getActiveView?.()?.data;
      const dataToLoad = Array.isArray(matrixData) ? matrixData : rawDataMatrix;
      const exclusionsToApply = payload.exclusions || dataManager?.getActiveView?.()?.exclusions || null;
      const filtersToApply = payload.filters || dataManager?.getActiveView?.()?.filters || null;
      if(!skipDataLoad && state.hot && typeof state.hot.loadData === 'function'){
        state.hot.loadData(dataToLoad, { structureOperation: 'hydrate' });
        if(exclusionsToApply && typeof state.hot.applyExclusions === 'function'){
          state.hot.applyExclusions(exclusionsToApply);
        }
        if(filtersToApply && typeof state.hot.applyFilters === 'function'){
          state.hot.applyFilters(filtersToApply, { schedule: false });
        }
        syncHistActiveDataViewFromHot(state.hot, 'payload-load');
      }
      if(histAutoDrawManager && isHistCallbackOwnerActive({ session: getActiveHistSessionForState() })){
        histAutoDrawManager.evaluateThresholds({
          shape: {
            rows: Array.isArray(dataToLoad) ? dataToLoad.length : 0,
            cols: Array.isArray(dataToLoad?.[0]) ? dataToLoad[0].length : 0
          },
          reason: `hist-payload-${source}`
        });
      }
      const config = payload.config || {};
      importFontStyles('hist', config.fontStyles || null, { tabId: scheduleTargetSession?.tabId || getHistProjectionTabId() || null });
      const loadedPlotMode = normalizeHistPlotMode(config.plotMode);
      const payloadFrequencySettings = config.frequency
        ? config.frequency
        : ((config.bins !== undefined && config.bins !== null)
          ? { binningMode: HIST_BINNING_MODE.count }
          : createDefaultHistFrequencySettings());
      state.frequencySettings = sanitizeHistFrequencySettings(payloadFrequencySettings);
      state.seriesLayout = sanitizeHistSeriesLayout(config.seriesLayout || config.histogramLayout || config.panelLayout || {});
      applyHistPlotMode(loadedPlotMode, { schedule: false, syncDefaults: false });
      state.titleText = config.title || getHistDefaultTitle(loadedPlotMode);
      state.titleAuto = state.titleText === getHistDefaultTitle(loadedPlotMode);
      state.xLabelText = config.xLabel || state.xLabelText;
      state.yLabelText = config.yLabel || getHistDefaultYLabel(loadedPlotMode, state.frequencySettings);
      state.yLabelAuto = state.yLabelText === getHistDefaultYLabel(loadedPlotMode, state.frequencySettings);
      state.barFill = (typeof config.fill === 'string' && config.fill.trim()) ? config.fill : HIST_DEFAULT_FILL;
      state.barFillPattern = Shared.fillPatterns?.normalize(config.fillPattern) || 'solid';
      state.fillPatterns = cloneSimple(config.fillPatterns) || {};
      state.patternColors = cloneSimple(config.patternColors) || {};
      state.barPatternColor = config.patternColor || '#000000';
      state.barBorder = (typeof config.border === 'string' && config.border.trim()) ? config.border : HIST_DEFAULT_BORDER;
      const loadedBorderWidth = Number(config.borderWidth);
      state.barBorderWidth = Number.isFinite(loadedBorderWidth) && loadedBorderWidth >= 0
        ? loadedBorderWidth
        : HIST_DEFAULT_BORDER_WIDTH;
      const histBinsInput = getHistNodeById('histBins');
      if(histBinsInput){ histBinsInput.value = config.bins || histBinsInput.value; }
      syncHistFrequencyControls();
      Object.assign(state, histLegendIntent(config));
      syncHistSeriesLayoutControls();
      state.seriesColors = config.seriesColors && typeof config.seriesColors === 'object' ? { ...config.seriesColors } : {};
      state.densityLineColors = config.densityLineColors && typeof config.densityLineColors === 'object' ? { ...config.densityLineColors } : {};
      state.traceOpacity = normalizeHistTraceOpacity(config.traceOpacity);
      state.seriesOpacities = normalizeHistSeriesOpacities(config.seriesOpacities);
      state.seriesBorderWidths = normalizeHistSeriesBorderWidths(config.seriesBorderWidths);
      const histShowGridInput = getHistNodeById('histShowGrid');
      if(histShowGridInput){ histShowGridInput.checked = !!config.showGrid; }
      setGridStyle(config.gridStyle, config.axis?.strokeWidth);
      const histShowFrameInput = getHistNodeById('histShowFrame');
      if(histShowFrameInput){ histShowFrameInput.checked = !!config.showFrame; }
      const histShowStatsSummaryInput = getHistNodeById('histShowStatsSummary');
      if(histShowStatsSummaryInput){ histShowStatsSummaryInput.checked = !!config.showStatsSummary; }
      const histLogYInput = getHistNodeById('histLogY');
      if(histLogYInput){ histLogYInput.checked = !!config.logY; }
      applyHistAxisLimitsToInputs({
        xMin: config.axisLimits?.xMin ?? config.xMin ?? null,
        xMax: config.axisLimits?.xMax ?? config.xMax ?? null,
        yMax: config.axisLimits?.yMax ?? config.yMax ?? null
      });
      const histFontInput = getHistNodeById('histFontSize');
      const histFontSizeVal = getHistNodeById('histFontSizeVal');
      if(histFontInput){
        histFontInput.value = config.fontSize || histFontInput.value;
        if(histFontInput.dataset){
          histFontInput.dataset.fontBasePt = String(histFontInput.value);
          histDebug('Debug: hist font size base restored',{ value: histFontInput.value });
        }
        chartStyle.renderFontSizeLabel({ element: histFontSizeVal, pt: Number(histFontInput.value), input: histFontInput, manual: true });
      }
      const axisConfig = config.axis || config.axisSettings;
      if(axisConfig){
        const sourceAxis = (meta?.unmergedConfig ?? config).axis || (meta?.unmergedConfig ?? config).axisSettings || {};
      const nextAxis = { ...axisConfig };
      for(const axis of ['x', 'y']){
        nextAxis['minorTickExtent'+axis.toUpperCase()]=chartStyle.readMinorTickExtent(sourceAxis,axis);
        const field = 'minorTickSpacing' + axis.toUpperCase();
        nextAxis[field] = Object.prototype.hasOwnProperty.call(sourceAxis, field) ? sourceAxis[field]
          : sourceAxis[axis]?.minorTickSpacing ?? (styleOnly ? state.axisSettings?.[axis]?.minorTickSpacing : null);
      }
      applyAxisSettings(nextAxis);
        histDebug('Debug: hist axis settings restored',{ axis: ensureAxisSettings() });
      }
      if(!Array.isArray(state.distributionOptions) || !state.distributionOptions.length){
        state.distributionOptions = getDistributionOptions();
      }
      if(Array.isArray(config.distributions?.options) && config.distributions.options.length){
        state.distributionOptions = mergeDistributionOptions(state.distributionOptions, config.distributions.options);
      }
      const defaultSelections = mergeDistributionSelections({}, state.distributionOptions);
      if(config.distributions){
        const selections = { ...defaultSelections };
        const selectedKeys = Array.isArray(config.distributions.selected) ? config.distributions.selected : [];
        Object.keys(selections).forEach(key => {
          selections[key] = selectedKeys.includes(key);
        });
        state.distributionSettings.selections = selections;
        state.distributionSettings.showPdf = config.distributions.showPdf !== undefined ? !!config.distributions.showPdf : state.distributionSettings.showPdf;
        state.distributionSettings.showCdf = config.distributions.showCdf !== undefined ? !!config.distributions.showCdf : state.distributionSettings.showCdf;
        const alphaCandidate = Number(config.distributions.alpha);
        if(Number.isFinite(alphaCandidate) && alphaCandidate > 0){
          state.distributionSettings.alpha = alphaCandidate;
        }
      } else {
        state.distributionSettings.selections = mergeDistributionSelections(defaultSelections, state.distributionOptions);
      }
      projectHistDistributionControlsFromState({ rebuild: true });
      if(!styleOnly){
        state.statsSettings.diagnosticsMode = sanitizeHistDiagnosticsMode(config.stats?.diagnosticsMode);
        state.statsSettings.comparisonMode = sanitizeHistComparisonMode(config.stats?.comparisonMode);
        state.lastStatsPanelModel = normalizeHistStatsPanelModel(config.stats || {});
        if(scheduleTargetSession){
          scheduleTargetSession.advisor = createDefaultHistAdvisorState(config.stats?.advisor);
          scheduleTargetSession.results = createDefaultHistResultsState({
            statsPanelModel: state.lastStatsPanelModel,
            analysisModel: config.stats?.analysisModel
          });
        }
        syncHistStatsControls();
        if(histStatsPanelModelHasContent(state.lastStatsPanelModel)){
          restoreHistStatsPanelModel(state.lastStatsPanelModel, scheduleTargetSession);
        }
      }
      if(config.notes && typeof config.notes === 'object'){
        state.notes.text = config.notes.text == null ? '' : String(config.notes.text);
        state.notes.open = !!config.notes.open;
      }else if(typeof config.notes === 'string'){
        state.notes.text = config.notes;
        state.notes.open = !!state.notes.open;
      }else{
        state.notes.text = '';
        state.notes.open = false;
      }
      if(canUseHistNotesControl(state.notes.control)){
        state.notes.control.setValue(state.notes.text);
        state.notes.control.setOpen(state.notes.open);
      }
      // A payload is authoritative for label placement. Missing legacy positions
      // reset to defaults rather than inheriting the previously projected tab.
      state.labelPositions = normalizeHistLabelPositions(config.labelPositions);
      state.runtimeControls = normalizeHistRuntimeControls({ ...state.runtimeControls,
        showFrame: !!config.showFrame, axisPresentation2d: config.axisPresentation2d,
        legendLayout: config.legendLayout });
      syncHistRuntimeControlsFromDom();
      Shared.cartesianAxisPresentationControls.project(getHistAxisPresentationHost(), state.runtimeControls.axisPresentation2d,
        { showFrame: state.runtimeControls.showFrame });
      if(!skipDraw){
        scheduleActiveHistDraw({ reason: `hist-payload-${source}`, renderImpact: styleOnly ? 'layout' : 'analysis' });
      }
      // Restore the live scheduler before capturing the owner session. During
      // skipDraw restores, captureHistSessionStateFromActive() mirrors
      // state.scheduleDraw into the session. Capturing while the temporary mute is
      // installed poisons that mirror and makes the first post-restore resize a
      // no-op; Pie and Survival already restore before their owner capture.
      if(scheduleBackup && state.scheduleDraw === mutedScheduleDraw){
        state.scheduleDraw = scheduleBackup;
      }
      const hydratedOwner = captureHistSessionStateFromActive(getHistProjectionSession({ reason: 'hist-projection-mutation' }), {
        reason: `hist-payload-${source}`,
        syncControls: false,
        captureStatsPanel: false
      });
      if(hydratedOwner) projectHistLegendControl(hydratedOwner);
      const rowCount = Array.isArray(dataToLoad) ? dataToLoad.length : 0;
      histDebug('Debug: hist payload applied', { source, rows: rowCount });
      return true;
    }
    hist.getPayload = getPayload;
    {
      const tableUiHooks = Shared.hot?.makeTableUiStateHooks?.(
        () => (typeof state.ensureHotForActiveTab === 'function' ? state.ensureHotForActiveTab() : null) || state.hot,
        'hist'
      );
      hist.captureUiState = tableUiHooks ? tableUiHooks.capture : () => null;
      hist.applyUiState = tableUiHooks ? tableUiHooks.apply : () => false;
    }
    hist.captureEmptyPayloadTemplate = function captureHistEmptyPayloadTemplate(){
    const snapshot = createImmutableHistDefaultPayload();
    emptyPayloadTemplate = cloneSimple(snapshot) || snapshot;
    const session = getActiveHistSessionForState();
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
    histDebug('Debug: hist empty payload template captured', { hasTemplate: !!snapshot });
    return snapshot;
  };
  hist.restoreEmptyPayloadTemplate = function restoreHistEmptyPayloadTemplate(template, options = {}){
    if(!template || typeof template !== 'object'){
      histDebug('Debug: hist empty payload template restore skipped', { reason: 'invalid-template', options });
      return false;
    }
    emptyPayloadTemplate = cloneSimple(template);
    const session = getActiveHistSessionForState();
    if(session){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || null;
      session.updatedAt = Date.now();
    }
    histDebug('Debug: hist empty payload template restored', { hasTemplate: !!emptyPayloadTemplate, reason: options.reason || 'unspecified' });
    return !!emptyPayloadTemplate;
  };
  hist.createEmptyPayload = function createEmptyHistPayload(){
      console.debug('Debug: hist.createEmptyPayload pure factory invoked', {
        ready: !!hist.ready,
        boundTabId: getHistProjectionTabId() || null
      });
      return createImmutableHistDefaultPayload();
    };
    hist.loadFromPayload = function loadFromPayload(payload, options = {}){
      if(!applyHistPayload(payload, { source: 'payload', ...options })){
        console.warn('hist payload application failed', { source: 'payload' });
        return false;
      }
      return true;
    };
  }

  function initNotes(){
    const stack = queryHistRoot('#histGraphPanel .hist-plot-stack');
    if(!stack){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        histDebug('Debug: hist notes mount skipped (missing stack)');
      }
      return;
    }
    state.notes.control = Shared.componentLifecycle?.ensureOwnedNotesControl?.({
      componentKey: 'hist',
      ownerTabId: getHistProjectionTabId() || null,
      container: stack,
      notesState: state.notes,
      control: state.notes?.control,
      id: 'hist-notes',
      scopeId: 'hist',
      fontKey: 'notes',
      canUseControl: canUseHistNotesControl,
      unavailableMessage: 'hist notes helper unavailable',
      debugLog: histDebug,
      applyToControl: control => {
        control.setValue(state.notes.text || '');
        control.setOpen(!!state.notes.open);
      },
      onChange: value => {
        state.notes.text = value == null ? '' : String(value);
        const session = getActiveHistSessionForState();
        if(session){
          session.notes = createDefaultHistNotesState(state.notes);
          session.updatedAt = Date.now();
        }
      },
      onToggle: open => {
        state.notes.open = !!open;
        const session = getActiveHistSessionForState();
        if(session){
          session.notes = createDefaultHistNotesState(state.notes);
          session.updatedAt = Date.now();
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          histDebug('Debug: hist notes toggled', { open: state.notes.open });
        }
      },
      onReady: control => {
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          histDebug('Debug: hist notes initialized', {
            mounted: !!control,
            open: !!state.notes.open
          });
        }
      }
    }) || state.notes.control || null;
  }

  // Compute and render histogram summary statistics
  function formatNumber(value, decimals){
    const formatter = Shared.formatters?.formatFixedNumber;
    if(typeof formatter === 'function'){
      return formatter(value, { decimals, emptyValue: '-' });
    }
    const num = Number(value);
    if(!Number.isFinite(num)){
      return '-';
    }
    const places = Number.isFinite(decimals) ? decimals : 4;
    return num.toFixed(places);
  }

  function toNumericPValue(value){
    if(typeof Shared.pValueFormatter?.toNumericValue === 'function'){
      return Shared.pValueFormatter.toNumericValue(value);
    }
    if(value === null || value === undefined || typeof value === 'boolean' || typeof value === 'symbol') return NaN;
    if(typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Number)) return NaN;
    if(typeof value === 'string' && value.trim() === '') return NaN;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : NaN;
  }

  function formatPValue(value){
    const formatter = Shared.pValueFormatter?.format
      || Shared.formatters?.formatPValue
      || Shared.formatPValue;
    const scientific = Shared.statsReporting?.getPValueFormatScientific?.({
      target: getHistNodeById('histStatsResults'),
      tabId: getHistProjectionTabId() || null
    }) === true;
    if(Shared.statsReporting?.formatPValueNumber){
      return Shared.statsReporting.formatPValueNumber(value, { scientific });
    }
    if(typeof formatter === 'function'){
      return formatter(value, { scientific, forceScientific: scientific });
    }
    const numeric = toNumericPValue(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1
      ? String(numeric)
      : '\u2014';
  }

  function getHistStatsInferenceTabId(){
    return String(getHistProjectionTabId() || '').trim() || null;
  }

  function createHistComparisonInferenceSpec(){
    return Shared.statsInference?.createDecisionSpec?.({
      tabId: getHistStatsInferenceTabId(),
      method: 'none',
      criterion: 'alpha',
      valueKind: 'raw-p'
    }) || null;
  }

  function histComparisonPValueToken(value){
    const numeric = toNumericPValue(value);
    if(!Number.isFinite(numeric)){
      return '\u2014';
    }
    if(Shared.statsReporting?.pValue){
      return Shared.statsReporting.pValue(numeric, {
        fallback: String(formatPValue(numeric)),
        inference: createHistComparisonInferenceSpec() || undefined
      });
    }
    return formatPValue(numeric);
  }

  function ensureHistStatsInferenceControls(){
    const host = getHistNodeById('histStatsInferenceControls');
    const inference = Shared.statsInference;
    if(!host || !inference?.mountControls){
      return null;
    }
    if(host.__histStatsInferenceController){
      host.__histStatsInferenceController.refresh?.();
      return host.__histStatsInferenceController;
    }
    host.__histStatsInferenceController = inference.mountControls(host, {
      tabId: () => getHistStatsInferenceTabId(),
      includeOverall: () => sanitizeHistComparisonMode(state.statsSettings?.comparisonMode) === 'ks',
      includeComparisons: false,
      method: 'none',
      source: 'hist-stats-inference',
      onChange(){
        const owner = getActiveHistSessionForState();
        invalidateHistStatsAnalysis(owner);
        scheduleHistOwnerDraw(owner, {
          reason: 'hist-stats-inference-change',
          renderImpact: 'analysis',
          tabId: getHistStatsInferenceTabId() || undefined,
          userInitiated: true
        });
      }
    });
    return host.__histStatsInferenceController;
  }

  function computeHistPercentile(sorted, p){
    if(!Array.isArray(sorted) || !sorted.length){
      return NaN;
    }
    const pos = (sorted.length - 1) * p;
    const base = Math.floor(pos);
    const rest = pos - base;
    const baseVal = sorted[base];
    const nextVal = sorted[base + 1] !== undefined ? sorted[base + 1] : baseVal;
    return baseVal + rest * (nextVal - baseVal);
  }

  function computeHistSummary(values){
    const cleaned = Array.isArray(values)
      ? values.map(Number).filter(Number.isFinite).slice().sort((a, b) => a - b)
      : [];
    const n = cleaned.length;
    if(!n){
      return null;
    }
    const mean = cleaned.reduce((sum, value) => sum + value, 0) / n;
    const median = global.jStat?.median ? global.jStat.median(cleaned) : computeHistPercentile(cleaned, 0.5);
    const variance = n > 1
      ? cleaned.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / (n - 1)
      : NaN;
    const sd = Number.isFinite(variance) && variance >= 0 ? Math.sqrt(variance) : NaN;
    const sem = n > 1 && Number.isFinite(sd) ? sd / Math.sqrt(n) : NaN;
    const q1 = computeHistPercentile(cleaned, 0.25);
    const q3 = computeHistPercentile(cleaned, 0.75);
    const iqr = Number.isFinite(q1) && Number.isFinite(q3) ? q3 - q1 : NaN;
    const cv = Number.isFinite(sd) && mean !== 0 ? (sd / Math.abs(mean)) * 100 : NaN;
    let skewness = NaN;
    let kurtosis = NaN;
    if(n >= 3 && Number.isFinite(sd) && sd > 0){
      const zPowers = cleaned.map(value => (value - mean) / sd);
      const z3 = zPowers.reduce((sum, value) => sum + Math.pow(value, 3), 0);
      skewness = (n / ((n - 1) * (n - 2))) * z3;
      if(n >= 4){
        const z4 = zPowers.reduce((sum, value) => sum + Math.pow(value, 4), 0);
        kurtosis = ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * z4
          - ((3 * Math.pow(n - 1, 2)) / ((n - 2) * (n - 3)));
      }
    }
    const strictlyPositive = cleaned.every(value => value > 0);
    const geometricMean = strictlyPositive
      ? Math.exp(cleaned.reduce((sum, value) => sum + Math.log(value), 0) / n)
      : NaN;
    const harmonicMean = strictlyPositive
      ? n / cleaned.reduce((sum, value) => sum + (1 / value), 0)
      : NaN;
    return {
      values: cleaned,
      n,
      mean,
      median,
      variance,
      sd,
      sem,
      min: cleaned[0],
      q1,
      q3,
      max: cleaned[n - 1],
      iqr,
      cv,
      skewness,
      kurtosis,
      geometricMean,
      harmonicMean
    };
  }

  function getHistDiagnosticDistribution(mode){
    return mode === 'lognormal-fit' ? 'lognormal' : 'normal';
  }

  function getHistDiagnosticDistributionLabel(distribution){
    return distribution === 'lognormal' ? 'Log-normal' : 'Normal';
  }

  function getHistDiagnosticCache(session){
    if(!session?.cache || typeof session.cache !== 'object'){
      return null;
    }
    const current = session.cache.statsDiagnostics;
    if(!current || typeof current !== 'object' || Array.isArray(current)){
      session.cache.statsDiagnostics = { version: 1, entries: {} };
    }else if(!current.entries || typeof current.entries !== 'object' || Array.isArray(current.entries)){
      current.entries = {};
    }
    return session.cache.statsDiagnostics;
  }

  function createHistDiagnosticCacheKey(values, distribution, options = {}){
    if(!Array.isArray(values)){
      return null;
    }
    const parametersEstimated = options.parametersEstimated !== false;
    const requestedIterations = Number(options.iterations);
    const iterations = parametersEstimated
      ? Math.max(200, Math.min(5000, Math.round(Number.isFinite(requestedIterations) && requestedIterations > 0 ? requestedIterations : 5000)))
      : 0;
    const seed = (Number(options.seed) || 1337) >>> 0;
    try{
      return JSON.stringify({
        version: 3,
        distribution,
        parametersEstimated,
        iterations,
        seed,
        values
      });
    }catch(_err){
      return null;
    }
  }

  function cloneHistCachedGoodnessOfFit(gof){
    const cloned = cloneSimple(gof);
    if(!cloned || typeof cloned !== 'object'){
      return null;
    }
    delete cloned.fit;
    delete cloned.pdf;
    delete cloned.cdf;
    return cloned;
  }

  function applyHistGoodnessOfFitDecision(gof, alpha){
    const source = cloneSimple(gof);
    if(!source || typeof source !== 'object'){ return source; }
    const level = Number.isFinite(Number(alpha)) && Number(alpha) > 0 && Number(alpha) < 1
      ? Number(alpha)
      : 0.05;
    source.alpha = level;
    ['ks', 'ad'].forEach(key => {
      const result = source[key];
      const pValue = Number(result?.pValue);
      if(!result || !Number.isFinite(pValue)){ return; }
      const reject = pValue < level;
      source[key] = {
        ...result,
        reject,
        decision: reject ? 'Reject H₀' : 'Fail to reject H₀'
      };
    });
    return source;
  }

  function reclassifyHistStatsAnalysisModel(source, alpha){
    const model = normalizeHistStatsAnalysisModel(source);
    if(!model){ return null; }
    Object.keys(model.diagnosticsByKey).forEach(key => {
      const diagnostic = model.diagnosticsByKey[key];
      if(diagnostic?.gof){
        diagnostic.gof = applyHistGoodnessOfFitDecision(diagnostic.gof, alpha);
      }
    });
    return model;
  }

  function readHistDiagnosticCache(session, key){
    if(!key){
      return null;
    }
    const cache = getHistDiagnosticCache(session);
    const record = cache?.entries?.[key];
    if(!record || typeof record !== 'object'){
      return null;
    }
    return {
      available: record.available === true,
      gof: cloneHistCachedGoodnessOfFit(record.gof),
      message: record.message || null
    };
  }

  function writeHistDiagnosticCache(session, key, diagnostic){
    if(!key || !diagnostic){
      return;
    }
    const cache = getHistDiagnosticCache(session);
    if(!cache){
      return;
    }
    cache.entries[key] = {
      available: diagnostic.available === true,
      gof: cloneHistCachedGoodnessOfFit(diagnostic.gof),
      message: diagnostic.message || null
    };
    const keys = Object.keys(cache.entries);
    while(keys.length > 16){
      delete cache.entries[keys.shift()];
    }
  }

  function computeHistFitDiagnostic(values, distribution = 'normal', options = {}){
    const statsHelpers = Shared.stats || {};
    if(typeof statsHelpers.fitDistribution !== 'function' || typeof statsHelpers.goodnessOfFit !== 'function'){
      return null;
    }
    const distributionKey = distribution === 'lognormal' ? 'lognormal' : 'normal';
    const distributionLabel = getHistDiagnosticDistributionLabel(distributionKey);
    const fit = options?.fit && typeof options.fit === 'object'
      ? options.fit
      : statsHelpers.fitDistribution(values, { distribution: distributionKey });
    if(!fit || fit.valid === false){
      return {
        available: false,
        fit,
        gof: null,
        message: fit?.message || `${distributionLabel} fit unavailable.`
      };
    }
    const cacheSession = options?.cacheSession || null;
    const cacheKey = createHistDiagnosticCacheKey(values, distributionKey, options);
    const cached = readHistDiagnosticCache(cacheSession, cacheKey);
    if(cached){
      const alpha = Number.isFinite(options.alpha) && options.alpha > 0 && options.alpha < 1 ? Number(options.alpha) : 0.05;
      return {
        available: cached.available,
        fit,
        gof: applyHistGoodnessOfFitDecision(cached.gof, alpha),
        message: cached.message || (cached.gof?.message || (cached.available ? null : `${distributionLabel} goodness-of-fit unavailable.`))
      };
    }
    const alpha = Number.isFinite(options.alpha) && options.alpha > 0 && options.alpha < 1 ? Number(options.alpha) : 0.05;
    const gof = statsHelpers.goodnessOfFit(values, {
      distribution: distributionKey,
      fit,
      params: fit.params,
      pdf: fit.pdf,
      cdf: fit.cdf,
      alpha
    });
    const available = gof?.available === true;
    const diagnostic = {
      available,
      fit,
      gof: gof || null,
      message: available ? null : (gof?.message || `${distributionLabel} goodness-of-fit unavailable.`)
    };
    writeHistDiagnosticCache(cacheSession, cacheKey, diagnostic);
    return diagnostic;
  }

  function computeHistNormalFitDiagnostic(values, options = {}){
    return computeHistFitDiagnostic(values, 'normal', options);
  }

  function computeHistLognormalFitDiagnostic(values, options = {}){
    return computeHistFitDiagnostic(values, 'lognormal', options);
  }

  function computeHistLognormalComparison(values){
    return Shared.stats.compareNormalLognormal(values);
  }

  function computeHistKolmogorovSmirnovTwoSample(a, b){
    const nA = Array.isArray(a) ? a.filter(Number.isFinite).length : 0;
    const nB = Array.isArray(b) ? b.filter(Number.isFinite).length : 0;
    if(nA < 2 || nB < 2){
      const pooled = [
        ...(Array.isArray(a) ? a.filter(Number.isFinite) : []),
        ...(Array.isArray(b) ? b.filter(Number.isFinite) : [])
      ];
      return {
        available: false,D: NaN,p: NaN,nA,nB,method: null,
        alternative: 'two-sided',hasTies: new Set(pooled).size < pooled.length,
        message: 'Each series needs at least two finite observations for a distribution comparison.'
      };
    }
    const test = Shared.stats?.kolmogorovSmirnovTwoSample;
    if(typeof test !== 'function'){
      return {
        available: false,D: NaN,p: NaN,nA: 0,nB: 0,method: null,
        alternative: 'two-sided',hasTies: false,
        message: 'Shared two-sample Kolmogorov-Smirnov test is unavailable.'
      };
    }
    return test(a, b, { resamplingMode: 'permutation', iterations: 19999 });
  }

  const HIST_KS_SYNC_OBSERVATION_LIMIT = 40;
  const HIST_KS_SESSION_WORKER_KEY = 'distribution-comparison:ks:permutation:19999:v1';

  function normalizeHistKolmogorovSmirnovSample(values){
    if(!Array.isArray(values)){
      return [];
    }
    // Keep an immutable-by-ownership snapshot: source arrays can be edited in
    // place while a worker is running or after its result has been cached.
    return values.filter(Number.isFinite);
  }

  function histKolmogorovSmirnovSamplesMatch(record, sampleA, sampleB){
    if(!record || !Array.isArray(record.sampleA) || !Array.isArray(record.sampleB)
      || record.sampleA.length !== sampleA.length || record.sampleB.length !== sampleB.length){
      return false;
    }
    for(let index = 0; index < sampleA.length; index += 1){
      if(record.sampleA[index] !== sampleA[index]){ return false; }
    }
    for(let index = 0; index < sampleB.length; index += 1){
      if(record.sampleB[index] !== sampleB[index]){ return false; }
    }
    return true;
  }

  function validateHistKolmogorovSmirnovWorkerResult(result, sampleA, sampleB){
    if(!result || typeof result.available !== 'boolean'){
      throw new Error('Histogram statistics worker returned an invalid result.');
    }
    if(Number(result.nA) !== sampleA.length || Number(result.nB) !== sampleB.length){
      throw new Error('Histogram statistics worker returned mismatched sample counts.');
    }
    if(result.available && (
      !Number.isFinite(Number(result.D))
      || Number(result.D) < 0
      || Number(result.D) > 1
      || !Number.isFinite(Number(result.p))
      || Number(result.p) < 0
      || Number(result.p) > 1
      || typeof result.method !== 'string'
      || !result.method.trim()
    )){
      throw new Error('Histogram statistics worker returned invalid test statistics.');
    }
    if(!result.available && typeof result.message !== 'string'){
      throw new Error('Histogram statistics worker returned an invalid unavailable result.');
    }
    return result;
  }

  function cancelHistKolmogorovSmirnovWorker(session, reason = 'hist-draw-cancel'){
    const workerRecords = session?.workers;
    const record = workerRecords instanceof Map
      ? workerRecords.get(HIST_KS_SESSION_WORKER_KEY) || null
      : null;
    if(!record || record.status !== 'pending'){
      return false;
    }
    workerRecords.delete(HIST_KS_SESSION_WORKER_KEY);
    record.status = 'cancelled';
    record.task?.cancel?.(reason);
    session.updatedAt = Date.now();
    return true;
  }

  function computeHistKolmogorovSmirnovTwoSampleAsync(a, b, ownerSession, execution){
    const valuesA = normalizeHistKolmogorovSmirnovSample(a);
    const valuesB = normalizeHistKolmogorovSmirnovSample(b);
    const totalObservations = valuesA.length + valuesB.length;
    const workerApi = Shared.Workers;
    const tabId = ownerSession?.tabId || null;
    const workerRecords = ownerSession?.workers instanceof Map ? ownerSession.workers : null;
    const cachedRecord = workerRecords?.get(HIST_KS_SESSION_WORKER_KEY) || null;
    const forCurrentDraw = promise => Promise.resolve(promise).then(result => (
      execution?.isCurrent?.() === false ? null : result
    ));
    const unavailable = message => ({
      available: false,
      D: NaN,
      DTwoSided: NaN,
      DPlus: NaN,
      DMinus: NaN,
      p: NaN,
      nA: valuesA.length,
      nB: valuesB.length,
      method: null,
      methodCode: null,
      alternative: 'two-sided',
      hasTies: new Set([...valuesA, ...valuesB]).size < totalObservations,
      iterations: 0,
      seed: null,
      warning: null,
      message
    });
    if(histKolmogorovSmirnovSamplesMatch(cachedRecord, valuesA, valuesB)){
      if(cachedRecord.status === 'complete' && cachedRecord.result){
        return forCurrentDraw(cachedRecord.result);
      }
      if(cachedRecord.status === 'pending' && cachedRecord.promise){
        return forCurrentDraw(cachedRecord.promise);
      }
    }else if(cachedRecord){
      workerRecords.delete(HIST_KS_SESSION_WORKER_KEY);
      cachedRecord.task?.cancel?.('hist-distribution-comparison-input-replaced');
    }
    const useWorker = totalObservations >= 20
      && !!tabId
      && !!execution
      && typeof workerApi?.runTask === 'function'
      && (typeof workerApi.isSupported !== 'function' || workerApi.isSupported());
    if(!useWorker){
      if(totalObservations <= HIST_KS_SYNC_OBSERVATION_LIMIT){
        return Promise.resolve(computeHistKolmogorovSmirnovTwoSample(valuesA, valuesB));
      }
      return Promise.resolve(unavailable('The background statistics worker is unavailable for this sample size, so no p-value was reported.'));
    }

    if(!workerRecords){
      if(totalObservations <= HIST_KS_SYNC_OBSERVATION_LIMIT){
        return forCurrentDraw(computeHistKolmogorovSmirnovTwoSample(valuesA, valuesB));
      }
      return forCurrentDraw(unavailable('The statistics comparison could not be attached to its owning Histogram session. No p-value was reported.'));
    }

    const payload = {
      meta: { tabId, operation: 'distribution-comparison' },
      sampleA: valuesA,
      sampleB: valuesB,
      options: { resamplingMode: 'permutation', iterations: 19999 }
    };
    const workerRecord = {
      componentKey: 'hist',
      tabId,
      operation: 'distribution-comparison',
      method: 'kolmogorov-smirnov-two-sample',
      status: 'pending',
      sampleA: valuesA,
      sampleB: valuesB,
      task: null,
      promise: null,
      result: null,
      startedAt: Date.now(),
      completedAt: null
    };
    workerRecords.set(HIST_KS_SESSION_WORKER_KEY, workerRecord);
    ownerSession.updatedAt = Date.now();
    const isCurrentWorkerRecord = () => workerRecords.get(HIST_KS_SESSION_WORKER_KEY) === workerRecord;
    let task;
    try{
      task = workerApi.runTask({
        name: `hist:${tabId}:distribution-comparison`,
        cancelStrategy: 'terminate',
        url: 'js/workers/hist.worker.js',
        action: 'hist-ks-two-sample',
        payload,
        timeoutMs: 120000
      });
    }catch(error){
      task = Promise.reject(error);
    }
    workerRecord.task = task;
    const request = Promise.resolve(task).then(result => {
      validateHistKolmogorovSmirnovWorkerResult(result, valuesA, valuesB);
      if(!isCurrentWorkerRecord()){
        return null;
      }
      workerRecord.status = 'complete';
      workerRecord.result = result;
      workerRecord.task = null;
      workerRecord.promise = null;
      workerRecord.completedAt = Date.now();
      ownerSession.updatedAt = Date.now();
      return result;
    }).catch(error => {
      const timedOut = /timeout/i.test(String(error?.message || ''));
      if(!isCurrentWorkerRecord() || (workerApi.isCancellationError?.(error) && !timedOut)){
        if(isCurrentWorkerRecord()){
          workerRecords.delete(HIST_KS_SESSION_WORKER_KEY);
          ownerSession.updatedAt = Date.now();
        }
        return null;
      }
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        histDebug('Debug: hist KS worker failed', {
          tabId,
          message: error?.message || String(error)
        });
      }
      workerRecords.delete(HIST_KS_SESSION_WORKER_KEY);
      workerRecord.status = timedOut ? 'timeout' : 'error';
      workerRecord.task = null;
      workerRecord.promise = null;
      workerRecord.completedAt = Date.now();
      ownerSession.updatedAt = Date.now();
      if(totalObservations <= HIST_KS_SYNC_OBSERVATION_LIMIT){
        return forCurrentDraw(computeHistKolmogorovSmirnovTwoSample(valuesA, valuesB));
      }
      return forCurrentDraw(unavailable(timedOut
        ? 'The background distribution comparison took too long. No p-value was reported; retry with fewer observations.'
        : 'The background distribution comparison did not complete. No p-value was reported; retry the analysis.'));
    });
    workerRecord.promise = request;
    return forCurrentDraw(request);
  }

  function formatHistPExpression(value){
    const reporting = Shared.statsReporting;
    if(reporting && typeof reporting.formatPValueExpression === 'function'){
      return reporting.formatPValueExpression(value, {
        label: 'p',
        target: getHistNodeById?.('histStatsResults') || global.document?.getElementById?.('histStatsResults') || null,
        tabId: getHistProjectionTabId?.() || null
      });
    }
    const display = String(formatPValue(value));
    const match = /^(<=|>=|≤|≥|<|>)\s*(.*)$/.exec(display);
    return match ? `p ${match[1]} ${match[2]}` : `p = ${display}`;
  }

  function buildHistPlotSummaryLines(seriesEntries, options = {}){
    const series = Array.isArray(seriesEntries)
      ? seriesEntries.filter(entry => Array.isArray(entry?.values) && entry.values.some(value => Number.isFinite(Number(value))))
      : [];
    if(series.length === 1){
      const values = series[0].values.map(Number).filter(Number.isFinite);
      if(!values.length){ return []; }
      const n = values.length;
      const mean = values.reduce((sum, value) => sum + value, 0) / n;
      const variance = n > 1
        ? values.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / (n - 1)
        : NaN;
      const sd = Number.isFinite(variance) && variance >= 0 ? Math.sqrt(variance) : NaN;
      const bits = [`n = ${n}`, `Mean = ${formatNumber(mean, 3)}`];
      if(Number.isFinite(sd)){ bits.push(`SD = ${formatNumber(sd, 3)}`); }
      return [bits.join(' · ')];
    }
    const comparisonMode = Object.prototype.hasOwnProperty.call(options || {}, 'comparisonMode')
      ? sanitizeHistComparisonMode(options.comparisonMode)
      : sanitizeHistComparisonMode(state.statsSettings?.comparisonMode);
    if(series.length === 2 && comparisonMode === 'ks'){
      const result = Object.prototype.hasOwnProperty.call(options || {}, 'ksResult')
        ? options.ksResult
        : null;
      if(result?.available){
        return [`Two-sample KS: D = ${formatNumber(result.D, 3)}; ${formatHistPExpression(result.p)}`];
      }
    }
    return [];
  }

  function renderHistStatsModel(target, model, append){
    if(!target || !model){
      return;
    }
    if(Shared.statsTable && typeof Shared.statsTable.render === 'function'){
      Shared.statsTable.render({ target, append: !!append, ...model });
      return;
    }
    const table = document.createElement('table');
    table.className = 'stats-table';
    if(model.caption){
      const caption = document.createElement('caption');
      caption.textContent = model.caption;
      table.appendChild(caption);
    }
    const headerRow = document.createElement('tr');
    (model.columns || []).forEach(col => {
      const th = document.createElement('th');
      th.textContent = col.label;
      headerRow.appendChild(th);
    });
    table.appendChild(headerRow);
    (model.rows || []).forEach(row => {
      const bodyRow = document.createElement('tr');
      (model.columns || []).forEach(col => {
        const td = document.createElement('td');
        td.textContent = Array.isArray(row) ? row[col.key] : row[col.key];
        bodyRow.appendChild(td);
      });
      table.appendChild(bodyRow);
    });
    if(!append){
      clearHistStatsReportHost(target);
      target.innerHTML = '';
    }
    target.appendChild(table);
    if(Array.isArray(model.footnotes) && model.footnotes.length){
      const footnoteList = document.createElement('div');
      footnoteList.className = 'stats-table-footnotes';
      model.footnotes.forEach(note => {
        const item = document.createElement('div');
        item.className = 'stats-table-footnote';
        item.textContent = note;
        footnoteList.appendChild(item);
      });
      target.appendChild(footnoteList);
    }
  }


  function buildHistFigureSummary(summaries, options = {}){
    const entries = Array.isArray(summaries) ? summaries.filter(Boolean) : [];
    if(!entries.length){ return null; }
    const diagnosticsMode = sanitizeHistDiagnosticsMode(options.diagnosticsMode);
    const diagnosticDistribution = getHistDiagnosticDistribution(diagnosticsMode);
    const diagnosticLabel = getHistDiagnosticDistributionLabel(diagnosticDistribution);
    const diagnosticLabelLower = diagnosticLabel.toLowerCase();
    const comparisonMode = sanitizeHistComparisonMode(options.comparisonMode);
    const ksResult = options.ksResult || null;
    const graphLabel = options.graphLabel || getHistGraphLabel(state.plotMode);
    const totalObservations = entries.reduce((sum, entry) => sum + (Number(entry?.summary?.n) || 0), 0);
    const analysisRows = [{
      label:'Analysis',
      value:`${graphLabel} descriptive summary · ${entries.length} visible series · ${totalObservations} finite observations`
    }];
    if(diagnosticsMode !== 'off'){
      analysisRows.push({
        label:'Distribution diagnostics',
        value: diagnosticsMode === 'normal-vs-lognormal'
          ? 'Fitted-normal KS and Anderson–Darling goodness-of-fit; normal vs log-normal AICc model comparison'
          : `Fitted-${diagnosticLabelLower} KS and Anderson–Darling goodness-of-fit`
      });
      const diagnosticTestCount = entries.reduce((count, entry) => count + (entry?.diagnostics?.gof?.available ? 2 : 0), 0);
      if(diagnosticTestCount > 1){
        analysisRows.push({
          label:'Diagnostic p-values',
          value:`${diagnosticTestCount} goodness-of-fit p-values are reported as unadjusted model diagnostics, not as one multiplicity-controlled confirmatory family.`
        });
      }
    }
    if(comparisonMode === 'ks'){
      analysisRows.push({
        label:'Between-series test',
        value: entries.length === 2
          ? `${entries[0].label} vs ${entries[1].label}: two-sample Kolmogorov–Smirnov`
          : `Two-sample Kolmogorov–Smirnov unavailable: exactly two visible series are required (current: ${entries.length})`
      });
    }

    const diagnosticRows = [];
    if(diagnosticsMode !== 'off'){
      entries.forEach(entry => {
        const gof = entry?.diagnostics?.gof || null;
        const sampleSize = Number(entry?.summary?.n);
        const sampleSizePrefix = Number.isFinite(sampleSize)
          ? `n = ${Math.round(sampleSize)}; `
          : 'n = unavailable; ';
        if(gof?.available){
          const calibration = gof.calibration || 'goodness-of-fit calibration';
          diagnosticRows.push({
            label:`${entry.label} ${diagnosticLabelLower} fit`,
            valueParts:[
              sampleSizePrefix,
              `KS D = ${formatNumber(gof.ks?.statistic, 4)}, p = `,
              histComparisonPValueToken(gof.ks?.pValue),
              `; AD A² = ${formatNumber(gof.ad?.statistic, 4)}, p = `,
              histComparisonPValueToken(gof.ad?.pValue),
              ` (${calibration}${Number.isFinite(Number(gof.iterations)) && gof.iterations > 0 ? `; ${gof.iterations} successful simulations` : ''}; estimated Monte Carlo SE: KS ${formatNumber(gof.ks?.monteCarloSe, 4)}, AD ${formatNumber(gof.ad?.monteCarloSe, 4)})`
            ]
          });
        }else if(entry?.diagnostics?.message){
          diagnosticRows.push({
            label:`${entry.label} ${diagnosticLabelLower} fit`,
            value:`${sampleSizePrefix}${String(entry.diagnostics.message)}`
          });
        }
        if(diagnosticsMode === 'normal-vs-lognormal'){
          const comparison = entry?.modelComparison || null;
          if(comparison?.available){
            diagnosticRows.push({
              label:`${entry.label} model comparison`,
              value:`AICc normal = ${formatNumber(comparison.normalAicc, 2)}; log-normal = ${formatNumber(comparison.lognormalAicc, 2)}; ΔAICc = ${formatNumber(comparison.deltaAicc, 2)}; preferred = ${comparison.preferred === 'lognormal' ? 'log-normal' : comparison.preferred === 'tie' ? 'tie' : 'normal'}`
            });
          }else if(comparison?.message){
            diagnosticRows.push({ label:`${entry.label} model comparison`, value:String(comparison.message) });
          }
        }
      });
    }
    if(comparisonMode === 'ks' && entries.length === 2 && ksResult?.available){
      const nA = Number(ksResult.nA ?? entries[0]?.summary?.n);
      const nB = Number(ksResult.nB ?? entries[1]?.summary?.n);
      diagnosticRows.push({
        label:`${entries[0].label} vs ${entries[1].label}`,
        valueParts:[
          `${Number.isFinite(nA) && Number.isFinite(nB) ? `n = ${Math.round(nA)} vs ${Math.round(nB)}; ` : ''}two-sided two-sample KS D = ${formatNumber(ksResult.D, 4)}; p = `,
          histComparisonPValueToken(ksResult.p),
          ksResult.method ? ` (${ksResult.method})` : ''
        ]
      });
      if(ksResult.warning){
        diagnosticRows.push({
          label:'KS calibration',
          value:String(ksResult.warning)
        });
      }
    }
    if(comparisonMode === 'ks' && entries.length === 2 && ksResult && ksResult.available === false){
      diagnosticRows.push({
        label:`${entries[0].label} vs ${entries[1].label}`,
        value:String(ksResult.message || ksResult.reason || 'Two-sample Kolmogorov–Smirnov test could not be computed for these visible series.')
      });
    }
    return {
      schemaVersion:1,
      kind: diagnosticRows.some(row => /p =|KS D/.test(String(row?.value || '')) || Array.isArray(row?.valueParts)) ? 'inferential' : 'analysis',
      title: diagnosticsMode !== 'off' || (comparisonMode === 'ks' && entries.length === 2)
        ? 'Statistical analysis summary'
        : 'Analysis summary',
      sections:[
        { key:'analysis', label:'', rows:analysisRows },
        ...(diagnosticRows.length ? [{ key:'diagnostics', label:'Diagnostics / comparisons', rows:diagnosticRows }] : [])
      ]
    };
  }

  function updateHistStats(seriesEntries, ownerSession = null, preparedKsResult = undefined, analysisResults = null){
    const target = getHistNodeById('histStatsResults');
    const statsSession = ownerSession || getActiveHistSessionForState();
    const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    const graphLabel = getHistGraphLabel(state.plotMode);
    if(!target){
      if(debugEnabled){
        histDebug('Debug: hist stats target missing');
      }
      return;
    }
    ensureHistStatsReportHost(target);
    const entries = Array.isArray(seriesEntries) ? seriesEntries.filter(entry => Array.isArray(entry?.values) && entry.values.some(Number.isFinite)) : [];
    syncHistStatsControls(entries.length);
    clearHistStatsReportHost(target);
    target.innerHTML = '';
    if(!entries.length){
      target.textContent = 'No data';
      Shared.statsReporting?.markPanelCurrent?.(target);
      state.lastStatsPanelModel = { resultsModel: null, reportModel: null };
      const emptyStatsSession = getActiveHistSessionForState();
      if(emptyStatsSession){
        emptyStatsSession.results = createDefaultHistResultsState({
          statsPanelModel: state.lastStatsPanelModel,
          analysisModel: emptyStatsSession.results?.analysisModel
        });
        emptyStatsSession.state.statsPanelModel = createDefaultHistStatsPanelModel(state.lastStatsPanelModel);
        emptyStatsSession.updatedAt = Date.now();
      }
      if(debugEnabled){
        histDebug('Debug: hist stats skipped (no values)');
      }
      return;
    }
    const diagnosticsMode = sanitizeHistDiagnosticsMode(state.statsSettings?.diagnosticsMode);
    const diagnosticDistribution = getHistDiagnosticDistribution(diagnosticsMode);
    const diagnosticLabel = getHistDiagnosticDistributionLabel(diagnosticDistribution);
    const comparisonMode = sanitizeHistComparisonMode(state.statsSettings?.comparisonMode);
    const summaries = entries.map(entry => {
      const summary = computeHistSummary(entry.values);
      const bestFit = Array.isArray(entry.distributionSummaries)
        ? entry.distributionSummaries.find(candidate => candidate?.fit?.valid !== false && candidate?.fit)
        : null;
      return {
        key: entry.key,
        colIndex: entry.colIndex,
        label: entry.label || `Column ${Number(entry.colIndex) + 1}`,
        summary,
        bestFit: bestFit?.fit?.label || null,
        diagnostics: diagnosticsMode !== 'off'
          ? (analysisResults?.diagnosticsByKey?.[entry.key] || null)
          : null,
        modelComparison: diagnosticsMode === 'normal-vs-lognormal'
          ? (analysisResults?.modelComparisonByKey?.[entry.key] || null)
          : null
      };
    }).filter(entry => !!entry.summary);
    const totalObservations = summaries.reduce((sum, entry) => sum + entry.summary.n, 0);
    const descriptiveRows = summaries.map(entry => ({
      column: entry.label,
      n: entry.summary.n,
      mean: formatNumber(entry.summary.mean, 2),
      median: formatNumber(entry.summary.median, 2),
      sd: formatNumber(entry.summary.sd, 2),
      sem: formatNumber(entry.summary.sem, 2),
      variance: formatNumber(entry.summary.variance, 2),
      cv: formatNumber(entry.summary.cv, 2),
      min: formatNumber(entry.summary.min, 2),
      q1: formatNumber(entry.summary.q1, 2),
      q3: formatNumber(entry.summary.q3, 2),
      max: formatNumber(entry.summary.max, 2),
      iqr: formatNumber(entry.summary.iqr, 2)
    }));
    const shapeRows = summaries.map(entry => ({
      column: entry.label,
      skewness: formatNumber(entry.summary.skewness, 3),
      kurtosis: formatNumber(entry.summary.kurtosis, 3),
      geometricMean: formatNumber(entry.summary.geometricMean, 2),
      harmonicMean: formatNumber(entry.summary.harmonicMean, 2),
      bestFit: entry.bestFit || '\u2014'
    }));
    const bestFitFootnotes = summaries
      .filter(entry => entry.bestFit)
      .map(entry => `${entry.label}: plotted fit ${entry.bestFit}`);
    renderHistStatsModel(target, {
      caption: 'Descriptive statistics',
      section: 'descriptive',
      columns: [
        { key: 'column', label: 'Column' },
        { key: 'n', label: 'N', align: 'right' },
        { key: 'mean', label: 'Mean', align: 'right' },
        { key: 'median', label: 'Median', align: 'right' },
        { key: 'sd', label: 'SD', align: 'right' },
        { key: 'sem', label: 'SEM', align: 'right' },
        { key: 'variance', label: 'Variance', align: 'right' },
        { key: 'cv', label: 'CV (%)', align: 'right' },
        { key: 'min', label: 'Min', align: 'right' },
        { key: 'q1', label: 'Q1', align: 'right' },
        { key: 'q3', label: 'Q3', align: 'right' },
        { key: 'max', label: 'Max', align: 'right' },
        { key: 'iqr', label: 'IQR', align: 'right' }
      ],
      rows: descriptiveRows,
      footnotes: [
        'Quartiles and IQR use Hyndman–Fan type 7 (linear interpolation; plotting positions (k − 1)/(n − 1)); Prism-origin Box plots retain type 6 for compatibility.',
        ...bestFitFootnotes
      ],
      options: {
        fileName: 'histogram-stats',
        contextLabel: 'hist-stats'
      }
    }, false);
    renderHistStatsModel(target, {
      caption: 'Distribution shape',
      section: 'descriptive',
      columns: [
        { key: 'column', label: 'Column' },
        { key: 'skewness', label: 'Skewness', align: 'right' },
        { key: 'kurtosis', label: 'Excess kurtosis', align: 'right', tooltip: 'Sample excess kurtosis (0 for a normal distribution; the bias-corrected G2 convention).' },
        { key: 'geometricMean', label: 'Geometric mean', align: 'right' },
        { key: 'harmonicMean', label: 'Harmonic mean', align: 'right' },
        { key: 'bestFit', label: 'Plotted fit' }
      ],
      rows: shapeRows,
      footnotes: ['Geometric and harmonic means are shown only for strictly positive series.'],
      options: {
        fileName: 'histogram-shape-stats',
        contextLabel: 'hist-shape-stats'
      }
    }, true);
    const diagnosticRows = diagnosticsMode === 'off' || !analysisResults
      ? []
      : summaries.map(entry => ({
        column: entry.label,
        ksStatistic: formatNumber(entry.diagnostics?.gof?.ks?.statistic, 4),
        ksPValue: Shared.statsReporting?.pValue?.(entry.diagnostics?.gof?.ks?.pValue) ?? { type:'pValue', value:entry.diagnostics?.gof?.ks?.pValue },
        adStatistic: formatNumber(entry.diagnostics?.gof?.ad?.statistic, 4),
        adPValue: Shared.statsReporting?.pValue?.(entry.diagnostics?.gof?.ad?.pValue) ?? { type:'pValue', value:entry.diagnostics?.gof?.ad?.pValue },
        preferred: entry.modelComparison?.available === true
          ? (entry.modelComparison.preferred === 'lognormal' ? 'Log-normal' : (entry.modelComparison.preferred === 'normal' ? 'Normal' : entry.modelComparison.preferred === 'tie' ? 'Tie' : '\u2014'))
          : '\u2014',
        normalAicc: entry.modelComparison?.available === true ? formatNumber(entry.modelComparison.normalAicc, 2) : '\u2014',
        lognormalAicc: entry.modelComparison?.available === true ? formatNumber(entry.modelComparison.lognormalAicc, 2) : '\u2014',
        deltaAicc: entry.modelComparison?.available === true ? formatNumber(entry.modelComparison.deltaAicc, 2) : '\u2014'
      }));
    if(diagnosticRows.length){
      const diagnosticColumns = [
        { key: 'column', label: 'Column' }
      ];
      if(diagnosticsMode === 'normal-vs-lognormal'){
        diagnosticColumns.push(
          { key: 'preferred', label: 'Preferred model (AICc)' },
          { key: 'deltaAicc', label: '\u0394AICc', align: 'right' }
        );
      }
      diagnosticColumns.push(
        { key: 'ksStatistic', label: `${diagnosticLabel} KS D`, align: 'right' },
        { key: 'ksPValue', label: `${diagnosticLabel} KS p`, align: 'right' },
        { key: 'adStatistic', label: `${diagnosticLabel} AD A\u00b2`, align: 'right' },
        { key: 'adPValue', label: `${diagnosticLabel} AD p`, align: 'right' }
      );
      const diagnosticMessages = summaries
        .filter(entry => entry?.diagnostics?.message)
        .map(entry => `${entry.label}: ${entry.diagnostics.message}`);
      diagnosticMessages.push(...summaries
        .filter(entry => entry?.modelComparison?.available === false && entry.modelComparison.message)
        .map(entry => `${entry.label}: ${entry.modelComparison.message}`));
      if(diagnosticsMode === 'normal-vs-lognormal'){
        diagnosticColumns.push(
          { key: 'normalAicc', label: 'Normal AICc', align: 'right' },
          { key: 'lognormalAicc', label: 'Log-normal AICc', align: 'right' }
        );
      }
      renderHistStatsModel(target, {
        caption: diagnosticsMode === 'normal-vs-lognormal' ? 'Fit diagnostics' : `${diagnosticLabel} fit diagnostics`,
        section: 'diagnostics',
        columns: diagnosticColumns,
        rows: diagnosticRows,
        footnotes: [
          ...(diagnosticsMode === 'normal-vs-lognormal'
            ? ['The model with the lower AICc is preferred among those compared. ΔAICc below 2 offers weak separation; AICc preference does not demonstrate an absolute fit or validate distributional assumptions.']
            : diagnosticsMode === 'lognormal-fit'
              ? ['Log-normal fitting and goodness-of-fit require strictly positive observations; invalid series are reported as unavailable.']
              : []),
          ...diagnosticMessages
        ],
        options: {
          fileName: 'histogram-fit-diagnostics',
          contextLabel: 'hist-fit-diagnostics'
        }
      }, true);
    }
    let ksResult = null;
    if(comparisonMode === 'ks' && analysisResults){
      if(summaries.length === 2){
        ksResult = preparedKsResult === undefined ? null : preparedKsResult;
        if(!ksResult){
          renderHistStatsModel(target, {
            caption: 'Distribution comparison',
            section: 'comparisons',
            columns: [{ key: 'note', label: 'Note' }],
            rows: [{ note: 'Calculate statistics to run the selected distribution comparison.' }],
            options: { fileName: 'histogram-distribution-comparison', contextLabel: 'hist-distribution-comparison' }
          }, true);
        }else{
        renderHistStatsModel(target, {
          caption: 'Distribution comparison',
          section: 'comparisons',
          columns: [
            { key: 'seriesA', label: 'Series A' },
            { key: 'seriesB', label: 'Series B' },
            { key: 'd', label: 'KS D', align: 'right' },
            { key: 'p', label: 'p-value', align: 'right' },
            { key: 'method', label: 'Method' }
          ],
          rows: [{
            seriesA: summaries[0].label,
            seriesB: summaries[1].label,
            d: formatNumber(ksResult.D, 4),
            p: histComparisonPValueToken(ksResult.p),
            method: ksResult.method || (ksResult.available ? '\u2014' : 'Unavailable')
          }],
          footnotes: [
            'Two-sample KS compares the full empirical distributions, not only their means or medians.',
            'Permutation inference assumes independent observations and exchangeable group labels. Non-significance does not establish equivalence; numeric order is required.',
            ...(ksResult.message ? [ksResult.message] : [])
          ],
          options: {
            fileName: 'histogram-distribution-comparison',
            contextLabel: 'hist-distribution-comparison'
          }
        }, true);
        }
      }else{
        renderHistStatsModel(target, {
          caption: 'Distribution comparison',
          section: 'comparisons',
          columns: [{ key: 'note', label: 'Note' }],
          rows: [{ note: 'Kolmogorov-Smirnov comparison is available only when exactly two series are visible.' }],
          options: {
            fileName: 'histogram-distribution-comparison',
            contextLabel: 'hist-distribution-comparison'
          }
        }, true);
      }
    }
    if(!analysisResults && (diagnosticsMode !== 'off' || comparisonMode !== 'off')){
      const notice = document.createElement('p');
      notice.className = 'stats-analysis-prompt';
      notice.textContent = 'Calculate statistics to run the selected diagnostics or comparison.';
      target.appendChild(notice);
    }
    if(Shared.statsReporting && typeof Shared.statsReporting.appendReportPanel === 'function'){
      const methods = [
        `${graphLabel} descriptive statistics were computed for ${summaries.length} visible series spanning ${totalObservations} finite numeric observations.`,
        'Missing, blank, and non-numeric cells were excluded independently for each series before binning and summary calculation.',
        'Expanded summaries include SEM, variance, CV, IQR, skewness, kurtosis, and positive-only geometric and harmonic means.'
      ];
    if(analysisResults && diagnosticsMode === 'normal-fit'){
        methods.push('Normal fit diagnostics report KS and Anderson-Darling goodness-of-fit against the fitted normal model. Parametric-bootstrap p-values use the add-one correction, and their estimated Monte Carlo standard errors are reported.');
    }else if(analysisResults && diagnosticsMode === 'lognormal-fit'){
        methods.push('Log-normal fit diagnostics report KS and Anderson-Darling goodness-of-fit against the fitted log-normal model; non-positive observations are unavailable for this fit. Parametric-bootstrap p-values use the add-one correction, and their estimated Monte Carlo standard errors are reported.');
    }else if(analysisResults && diagnosticsMode === 'normal-vs-lognormal'){
        methods.push('Fit diagnostics report normal-model KS and Anderson-Darling results and compare normal versus log-normal fits with AICc. Parametric-bootstrap p-values use the add-one correction, and their estimated Monte Carlo standard errors are reported.');
      }
      if(analysisResults && comparisonMode === 'ks' && summaries.length === 2 && ksResult?.available){
        methods.push(`A two-sample Kolmogorov-Smirnov test compared the complete empirical distributions of the two visible series using ${ksResult.method || 'the reported calibration'}${Number.isFinite(ksResult.seed) ? ` with seed ${ksResult.seed}` : ''}; significance was interpreted at α = ${Shared.statsInference?.formatLevel?.(Shared.statsInference?.getAlpha?.({ tabId: getHistStatsInferenceTabId() })) || '0.05'}.`);
        methods.push('Permutation inference preserves ties and assumes exchangeable group labels under the equal-distribution null. It does not adjust for covariates or establish causation.');
      }
      const resultFragments = summaries.map(entry => `${entry.label}: mean = ${formatNumber(entry.summary.mean, 2)}, median = ${formatNumber(entry.summary.median, 2)}, SD = ${formatNumber(entry.summary.sd, 2)}, skewness = ${formatNumber(entry.summary.skewness, 3)}.`);
      const resultParts = resultFragments.map((text, index) => index === 0 ? text : ` ${text}`);
      if(analysisResults && comparisonMode === 'ks' && summaries.length === 2 && ksResult?.available){
        resultFragments.push(`KS D = ${formatNumber(ksResult.D, 4)}, ${formatHistPExpression(ksResult.p)} (${ksResult.method}).`);
        resultParts.push(' ', `KS D = ${formatNumber(ksResult.D, 4)}, p = `, histComparisonPValueToken(ksResult.p), '.');
      }
      Shared.statsReporting.appendReportPanel(target, {
        methodsText: methods.join(' '),
        resultsText: resultFragments.join(' '),
        resultsParts: resultParts,
        figureSummary: buildHistFigureSummary(summaries, {
          diagnosticsMode: analysisResults ? diagnosticsMode : 'off',
          comparisonMode: analysisResults ? comparisonMode : 'off',
          ksResult,
          graphLabel
        }),
        analysisSpec: {
          component: 'hist',
          n: totalObservations,
          seriesCount: summaries.length,
          diagnosticsMode,
          comparisonMode,
          bestFit: bestFitFootnotes.length ? bestFitFootnotes.join('; ') : null,
          ksStatistic: ksResult?.available ? ksResult.D : null,
          ksPValue: ksResult?.available ? ksResult.p : null,
          ksMethod: ksResult?.available ? ksResult.method : null,
          ksIterations: ksResult?.available ? ksResult.iterations : null,
          ksSeed: ksResult?.available ? ksResult.seed : null,
          inference: ksResult?.available
            ? Shared.statsInference?.createSnapshot?.({ tabId: getHistStatsInferenceTabId(), includeOverall: true, includeComparisons: false }) || null
            : null
        }
      }, { title: 'Reporting and reproducibility' });
    }
    captureHistStatsPanelModel(null, statsSession);
    if(statsSession){
      statsSession.results = createDefaultHistResultsState({
        statsPanelModel: state.lastStatsPanelModel,
        analysisModel: analysisResults?.analysisSignature
          ? normalizeHistStatsAnalysisModel(analysisResults)
          : statsSession.results?.analysisModel
      });
      statsSession.state.statsPanelModel = createDefaultHistStatsPanelModel(state.lastStatsPanelModel);
      statsSession.updatedAt = Date.now();
    }
    Shared.statsReporting?.markPanelCurrent?.(target);
    if(debugEnabled){
      histDebug('Debug: hist stats rendered', {
        summaryRows: descriptiveRows.length,
        diagnosticsMode,
        comparisonMode,
        hasKs: !!ksResult?.available
      });
    }
  }

  function resolveHistPanelGrid(seriesCount, arrangement, width, height){
    const count = Math.max(1, Math.floor(Number(seriesCount) || 1));
    const mode = sanitizeHistPanelArrangement(arrangement);
    if(mode === HIST_PANEL_ARRANGEMENT.horizontal){
      return { rows: 1, cols: count, arrangement: mode };
    }
    if(mode === HIST_PANEL_ARRANGEMENT.vertical){
      return { rows: count, cols: 1, arrangement: mode };
    }
    if(mode === HIST_PANEL_ARRANGEMENT.auto && count === 2){
      const useHorizontal = Number(width) >= Number(height) * 1.15;
      return useHorizontal
        ? { rows: 1, cols: 2, arrangement: mode }
        : { rows: 2, cols: 1, arrangement: mode };
    }
    if(count === 1){
      return { rows: 1, cols: 1, arrangement: mode };
    }
    if(mode === HIST_PANEL_ARRANGEMENT.grid){
      const cols = Math.ceil(Math.sqrt(count));
      return { rows: Math.ceil(count / cols), cols, arrangement: mode };
    }
    const safeWidth = Math.max(1, Number(width) || 1);
    const safeHeight = Math.max(1, Number(height) || 1);
    const targetCellAspect = 1.35;
    let best = null;
    for(let cols = 1; cols <= count; cols += 1){
      const rows = Math.ceil(count / cols);
      const cellAspect = (safeWidth / cols) / Math.max(safeHeight / rows, 1e-9);
      const emptyCells = (rows * cols) - count;
      const score = Math.abs(Math.log(Math.max(cellAspect, 1e-9) / targetCellAspect)) + (emptyCells * 0.08);
      if(!best || score < best.score){
        best = { rows, cols, score };
      }
    }
    return {
      rows: best?.rows || Math.ceil(Math.sqrt(count)),
      cols: best?.cols || Math.ceil(count / Math.ceil(Math.sqrt(count))),
      arrangement: mode
    };
  }

  function resolveHistPanelTrackLayout(options = {}){
    const rows = Math.max(1, Math.floor(Number(options.rows) || 1));
    const cols = Math.max(1, Math.floor(Number(options.cols) || 1));
    const contentWidth = Math.max(1, Number(options.contentWidth) || 1);
    const contentHeight = Math.max(1, Number(options.contentHeight) || 1);
    const gapX = Math.max(0, Number(options.gapX) || 0);
    const gapY = Math.max(0, Number(options.gapY) || 0);
    const originX = Number(options.originX) || 0;
    const originY = Number(options.originY) || 0;
    const fullLeftInset = Math.max(0, Number(options.fullLeftInset) || 0);
    const compactLeftInset = Math.max(0, Number(options.compactLeftInset) || 0);
    const rightInset = Math.max(0, Number(options.rightInset) || 0);
    const topInset = Math.max(0, Number(options.topInset) || 0);
    const fullBottomInset = Math.max(0, Number(options.fullBottomInset) || 0);
    const compactBottomInset = Math.max(0, Number(options.compactBottomInset) || 0);
    const sharedY = options.sharedY !== false;
    const minPlotWidth = Math.max(1, Number(options.minPlotWidth) || 10);
    const minPlotHeight = Math.max(1, Number(options.minPlotHeight) || 10);
    const preservePlotTracks = options.preservePlotTracks === true;
    const baselineFullLeftInset = Math.max(0, Number(options.baselineFullLeftInset ?? fullLeftInset) || 0);
    const requiredFullLeftInset = Math.max(baselineFullLeftInset, Number(options.requiredFullLeftInset ?? fullLeftInset) || 0);
    const baselineFullBottomInset = Math.max(0, Number(options.baselineFullBottomInset ?? fullBottomInset) || 0);
    const requiredFullBottomInset = Math.max(baselineFullBottomInset, Number(options.requiredFullBottomInset ?? fullBottomInset) || 0);

    // Panel mode owns one whole-SVG repeated-axis layout. The baseline rails are
    // the canonical geometry used to solve equal plot tracks. Measured label
    // growth is then inserted around those tracks without reducing their width
    // or height. This is deliberately different from several independent
    // Cartesian frames: shared-Y gets one outer rail, while non-shared Y gets
    // one measured rail per visible column.
    const canonicalFullLeftInset = preservePlotTracks ? baselineFullLeftInset : fullLeftInset;
    const canonicalFullBottomInset = preservePlotTracks ? baselineFullBottomInset : fullBottomInset;
    const rawColumns = Array.from({ length: cols }, (_, col) => ({
      leftInset: sharedY && col > 0 ? compactLeftInset : canonicalFullLeftInset,
      rightInset
    }));
    const availableColumnWidth = Math.max(1, contentWidth - (gapX * (cols - 1)));
    const rawHorizontalInsets = rawColumns.reduce((sum, column) => sum + column.leftInset + column.rightInset, 0);
    const horizontalInsetScale = rawHorizontalInsets > 0
      ? Math.max(0, Math.min(1, (availableColumnWidth - (cols * minPlotWidth)) / rawHorizontalInsets))
      : 1;
    const columns = rawColumns.map(column => ({
      leftInset: column.leftInset * horizontalInsetScale,
      rightInset: column.rightInset * horizontalInsetScale
    }));
    const scaledHorizontalInsets = columns.reduce((sum, column) => sum + column.leftInset + column.rightInset, 0);
    const plotWidth = Math.max(1, (availableColumnWidth - scaledHorizontalInsets) / cols);
    const measuredLeftExtra = preservePlotTracks
      ? Math.max(0, requiredFullLeftInset - baselineFullLeftInset)
      : 0;
    let nextX = originX;
    let interiorLeftExtension = 0;
    columns.forEach((column, col) => {
      const hasVisibleYRail = !sharedY || col === 0;
      const measuredRailExtra = hasVisibleYRail ? measuredLeftExtra : 0;
      // The first visible Y rail grows outward to the left. Subsequent
      // non-shared rails are interior and therefore shift this and following
      // columns to the right while leaving every plot track the same size.
      if(preservePlotTracks && col > 0 && measuredRailExtra > 0){
        nextX += measuredRailExtra;
        interiorLeftExtension += measuredRailExtra;
      }
      column.x = nextX;
      column.plotX = nextX + column.leftInset;
      column.plotWidth = plotWidth;
      column.measuredLeftExtra = measuredRailExtra;
      column.requiredLeftInset = column.leftInset + measuredRailExtra;
      column.width = column.leftInset + plotWidth + column.rightInset;
      nextX += column.width + gapX;
    });

    const rawRows = Array.from({ length: rows }, (_, row) => ({
      topInset,
      bottomInset: row === rows - 1 ? canonicalFullBottomInset : compactBottomInset
    }));
    const availableRowHeight = Math.max(1, contentHeight - (gapY * (rows - 1)));
    const rawVerticalInsets = rawRows.reduce((sum, row) => sum + row.topInset + row.bottomInset, 0);
    const verticalInsetScale = rawVerticalInsets > 0
      ? Math.max(0, Math.min(1, (availableRowHeight - (rows * minPlotHeight)) / rawVerticalInsets))
      : 1;
    const rowTracks = rawRows.map(row => ({
      topInset: row.topInset * verticalInsetScale,
      bottomInset: row.bottomInset * verticalInsetScale
    }));
    const scaledVerticalInsets = rowTracks.reduce((sum, row) => sum + row.topInset + row.bottomInset, 0);
    const plotHeight = Math.max(1, (availableRowHeight - scaledVerticalInsets) / rows);
    const measuredBottomExtra = preservePlotTracks
      ? Math.max(0, requiredFullBottomInset - baselineFullBottomInset)
      : 0;
    let nextY = originY;
    rowTracks.forEach((row, rowIndex) => {
      row.y = nextY;
      row.plotY = nextY + row.topInset;
      row.plotHeight = plotHeight;
      row.measuredBottomExtra = rowIndex === rows - 1 ? measuredBottomExtra : 0;
      row.requiredBottomInset = row.bottomInset + row.measuredBottomExtra;
      row.height = row.topInset + plotHeight + row.bottomInset;
      nextY += row.height + gapY;
    });

    return {
      plotWidth,
      plotHeight,
      columns,
      rows: rowTracks,
      horizontalInsetScale,
      verticalInsetScale,
      envelopeExtensions: {
        left: preservePlotTracks && (!sharedY || cols > 0) ? measuredLeftExtra : 0,
        right: preservePlotTracks ? interiorLeftExtension : 0,
        top: 0,
        bottom: measuredBottomExtra
      },
      measuredReserves: {
        yOuterRail: preservePlotTracks ? measuredLeftExtra : 0,
        yInteriorRails: preservePlotTracks ? interiorLeftExtension : 0,
        xLastRow: measuredBottomExtra
      },
      // Canonical fixed rails/gaps are independent of any temporary inset
      // compression needed by an already-too-small frame. Lock solving uses
      // these values so live resize and the final panel solver share the same
      // repeated-track equation rather than freezing a compressed snapshot.
      canonicalContentFixedWidth: (gapX * (cols - 1)) + rawHorizontalInsets,
      canonicalContentFixedHeight: (gapY * (rows - 1)) + rawVerticalInsets
    };
  }

  function resolveHistPanelLabelPosition(saved, defaults, spanX, spanY){
    if(saved && Number.isFinite(saved.relX) && Number.isFinite(saved.relY)){
      return {
        x: defaults.originX + (saved.relX * Math.max(spanX, 1)),
        y: defaults.originY + (saved.relY * Math.max(spanY, 1))
      };
    }
    if(saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)){
      return { x: saved.x, y: saved.y };
    }
    return { x: defaults.x, y: defaults.y };
  }

  function resolveHistPanelTitleLayout(label, maxWidth, baseFontSize){
    const text = String(label == null ? '' : label).trim();
    const safeWidth = Math.max(10, Number(maxWidth) || 10);
    const safeFontSize = Math.max(7, Number(baseFontSize) || 10);
    const measure = (value, fontSize = safeFontSize) => chartStyle.measureText(
      String(value || ''),
      chartStyle.makeFont(fontSize)
    );
    if(!text || measure(text) <= safeWidth){
      return { lines: [text], fontSize: safeFontSize };
    }
    const tokens = text.split(/\s+/).filter(Boolean);
    let lines = [text];
    if(tokens.length > 1){
      let best = null;
      for(let splitIndex = 1; splitIndex < tokens.length; splitIndex += 1){
        const candidate = [
          tokens.slice(0, splitIndex).join(' '),
          tokens.slice(splitIndex).join(' ')
        ];
        const widths = candidate.map(line => measure(line));
        const widest = Math.max(...widths);
        const balancePenalty = Math.abs(widths[0] - widths[1]) / Math.max(safeWidth, 1);
        const score = widest + (balancePenalty * safeWidth * 0.15);
        if(!best || score < best.score){
          best = { lines: candidate, widest, score };
        }
      }
      if(best){
        lines = best.lines;
      }
    }
    const widest = Math.max(...lines.map(line => measure(line)), 1);
    const fontSize = Math.max(7, Math.min(safeFontSize, safeFontSize * (safeWidth / widest)));
    return { lines, fontSize };
  }

  function drawHistPanelTitle(add, parent, model, options = {}){
    const baseFontSize = Math.max(8, Number(options.fontSize) || 10);
    const requestedTitleReserve = Math.max(24, Number(options.titleReserve) || (baseFontSize * 2.4));
    const renderedTitleReserve = Number(model.plot?.y) - Number(model.cell?.y);
    const titleReserve = Number.isFinite(renderedTitleReserve) && renderedTitleReserve > 0
      ? renderedTitleReserve
      : requestedTitleReserve;
    const titleSpan = Math.max(10, Number(model.plot?.width) || model.cell.width - Math.max(8, baseFontSize));
    const layout = resolveHistPanelTitleLayout(
      model.fitSet.label,
      titleSpan,
      baseFontSize
    );
    const centerX = Number.isFinite(model.plot?.x) && Number.isFinite(model.plot?.width)
      ? model.plot.x + (model.plot.width / 2)
      : model.cell.x + (model.cell.width / 2);
    const lineHeight = Math.max(layout.fontSize * 1.12, 8);
    const totalHeight = lineHeight * layout.lines.length;
    const firstY = model.cell.y + Math.max(lineHeight * 0.75, (titleReserve - totalHeight) / 2 + lineHeight * 0.8);
    const text = add('text', {
      x: centerX,
      y: firstY,
      'font-size': layout.fontSize,
      'text-anchor': 'middle',
      fill: chartStyle.TEXT_COLOR,
      'data-hist-panel-title': '1',
      'data-hist-panel-series-key': model.fitSet.key,
      'data-full-label': model.fitSet.label,
      'aria-label': model.fitSet.label
    }, parent);
    layout.lines.forEach((line, index) => {
      const tspan = add('tspan', {
        x: centerX,
        dy: index === 0 ? 0 : lineHeight
      }, text);
      tspan.textContent = line;
    });
    const nativeTitle = add('title', {}, parent);
    nativeTitle.textContent = model.fitSet.label;
    markFontEditable(text, 'seriesLabel', `series-${model.index}`);
    return text;
  }

  function buildHistAxisScale(options = {}){
    const axisTickTools = chartStyle.axisTicks || null;
    if(axisTickTools && typeof axisTickTools.buildScale === 'function'){
      return axisTickTools.buildScale(options);
    }
    const dataMin = Number(options.dataMin);
    const dataMax = Number(options.dataMax);
    const min = Number.isFinite(options.manualMin)
      ? Number(options.manualMin)
      : (Number.isFinite(dataMin) ? dataMin : 0);
    const max = Number.isFinite(options.manualMax)
      ? Number(options.manualMax)
      : (Number.isFinite(dataMax) ? dataMax : min + 1);
    return { min, max, ticks: [min, max], step: Math.max((max - min) || 1, 1) };
  }

  function applyHistManualScaleInterval(scale, interval){
    if(!scale || !(Number(interval) > 0)){
      return scale;
    }
    const manual = buildManualTicks(scale.min, scale.max, Number(interval));
    if(!manual){
      return scale;
    }
    return {
      ...scale,
      min: manual.min,
      max: manual.max,
      ticks: manual.ticks,
      step: Number(interval)
    };
  }

  function selectHistPanelTicks(ticks, maxCount){
    const source = Array.isArray(ticks)
      ? ticks.filter(value => Number.isFinite(Number(value))).map(Number)
      : [];
    const limit = Math.max(2, Math.floor(Number(maxCount) || 2));
    if(source.length <= limit){
      return source;
    }
    // Axis ticks are generated at a constant step. Thin them with one integer
    // stride so the visible graduation remains regular; interpolated indexes can
    // create conspicuous missing intermediate values such as 0, 10, 30, 40, 50.
    const stride = Math.max(1, Math.ceil((source.length - 1) / Math.max(limit - 1, 1)));
    const selected = [];
    for(let index = 0; index < source.length; index += stride){
      selected.push(source[index]);
    }
    if(selected.length < 2 && source.length > 1){
      selected.push(source[source.length - 1]);
    }
    return selected;
  }

  function resolveHistPanelTickFontSize(fontSpec, fallback = 12){
    const source = String(fontSpec || '');
    const pxMatch = source.match(/(?:^|\s)([0-9]+(?:\.[0-9]+)?)px(?:\s|$)/i);
    const parsed = pxMatch ? Number(pxMatch[1]) : Number(fallback);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 12;
  }

  function estimateHistPanelTickCapacity(spanPx, labels, fontSpec, options = {}){
    const span = Math.max(1, Number(spanPx) || 1);
    const min = Math.max(2, Math.floor(Number(options.min) || 2));
    const max = Math.max(min, Math.floor(Number(options.max) || 8));
    const axis = String(options.axis || 'x').toLowerCase() === 'y' ? 'y' : 'x';
    const gap = Math.max(2, Number(options.gap) || (axis === 'y' ? 3 : 8));
    let required;
    if(axis === 'y'){
      // Vertical tick collision is governed by text height, not label width.
      // Using the width of values such as "50" underestimates Y-axis capacity
      // and causes otherwise regular major ticks to be removed.
      const fontSize = Number.isFinite(Number(options.fontSize)) && Number(options.fontSize) > 0
        ? Number(options.fontSize)
        : resolveHistPanelTickFontSize(fontSpec, 12);
      const lineHeight = Number.isFinite(Number(options.lineHeight)) && Number(options.lineHeight) > 0
        ? Number(options.lineHeight)
        : fontSize * 1.12;
      required = Math.max(10, lineHeight + gap);
    }else{
      const widest = (Array.isArray(labels) ? labels : []).reduce((width, label) => Math.max(
        width,
        chartStyle.measureText(String(label ?? ''), fontSpec)
      ), 0);
      required = Math.max(18, widest + gap);
    }
    return Math.max(min, Math.min(max, Math.floor(span / required)));
  }

  function resolveHistPanelYExtent(fitSet, seriesModel, context = {}){
    const plotMode = normalizeHistPlotMode(context.plotMode);
    const densityMode = plotMode === HIST_PLOT_MODE_DENSITY;
    const values = densityMode
      ? (Array.isArray(seriesModel?.densities) ? seriesModel.densities : [])
      : (Array.isArray(seriesModel?.values) ? seriesModel.values : []);
    let yMax = values.reduce((max, value) => Number.isFinite(Number(value)) ? Math.max(max, Number(value)) : max, 0);
    let minPositive = values.reduce((min, value) => {
      const numeric = Number(value);
      return numeric > 0 && numeric < min ? numeric : min;
    }, Infinity);
    if((context.includePdf || context.includeCdf) && Array.isArray(fitSet?.fits) && fitSet.fits.length){
      const sampleCount = Math.max(1, Number(seriesModel?.inRangeCount) || fitSet.values?.length || 1);
      const metrics = computeOverlayMetrics(fitSet.fits, {
        xMin: context.xMin,
        xMax: context.xMax,
        binWidth: context.binWidth,
        sampleCount,
        includePdf: context.includePdf,
        includeCdf: context.includeCdf,
        plotPixels: context.plotPixels,
        scaleMode: plotMode
      });
      const rawOverlayMax = Math.max(metrics.pdfMax || 0, metrics.cdfMax || 0);
      const overlayMax = densityMode
        ? rawOverlayMax
        : convertHistCountToDisplay(rawOverlayMax, sampleCount, context.frequencySettings);
      if(Number.isFinite(overlayMax)){
        yMax = Math.max(yMax, overlayMax);
      }
    }
    const logY = !!context.logY;
    let yMin = logY
      ? (Number.isFinite(minPositive) ? Math.max(minPositive, densityMode ? 1e-9 : 1e-3) : (densityMode ? 1e-6 : 0.1))
      : 0;
    if(!(yMax > yMin)){
      yMax = logY ? yMin * 10 : yMin + 1;
    }
    if(!logY) yMin = values.reduce((min,value)=>Number.isFinite(value) ? Math.min(min,value) : min,0);
    const manualYMax = Number(context.manualYMax);
    if(Number.isFinite(manualYMax) && manualYMax > yMin){
      yMax = manualYMax;
    }
    return { yMin, yMax, minPositive: Number.isFinite(minPositive) ? minPositive : null };
  }

  async function drawHistPanelLayout(context = {}){
    const {
      drawOptions,
      bars, matrix, titles,
      plotEl,
      drawSession,
      seriesEntries,
      fitSets,
      controls,
      frequencySettings,
      plotMode,
      xMin,
      xMax,
      manualAxisLimits,
      drawableFrame,
      fontInfo,
      styleScaleInfo,
      includePdf,
      includeCdf,
      checkpoint,
      execution
    } = context;
    const layoutSettings = sanitizeHistSeriesLayout(state.seriesLayout || {});
    const resolvedPlotMode = normalizeHistPlotMode(plotMode);
    const densityMode = resolvedPlotMode === HIST_PLOT_MODE_DENSITY;
    const seriesCount = seriesEntries.length;
    const W = Math.max(50, drawableFrame.width || 50);
    const H = Math.max(40, drawableFrame.height || 40);
    const fs = fontInfo.scaledPx;
    const requestedBins = Math.max(1, Math.floor(Number(controls.bins) || 10));
    const logY = !!controls.logY;
    const manualIntervalX = bars ? null : getAxisTickInterval('x');
    const manualIntervalY = logY ? null : getAxisTickInterval('y');
    const axisStrokeWidthBase = getAxisStrokeWidthBase();
    const axisStrokeWidth = chartStyle.scaleStrokeWidth(axisStrokeWidthBase, styleScaleInfo, { context: 'hist-axis', min: 0, exact: true });
    const axisMetrics = chartStyle.createAxisMetrics(fontInfo.px, styleScaleInfo, axisStrokeWidth);
    const axisStroke = getAxisColor();
    const tickLen = axisMetrics.tickLength;
    const xMajorTickLength = getAxisMajorTickLength('x') ?? tickLen;
    const yMajorTickLength = getAxisMajorTickLength('y') ?? tickLen;
    const tickGap = axisMetrics.tickLabelGap;
    const gridStyleBase = getGridStyle(axisStrokeWidthBase);
    const gridStrokeStyle = Object.assign({}, gridStyleBase, {
      thickness: chartStyle.scaleStrokeWidth(gridStyleBase.thickness, styleScaleInfo, { context: 'hist-grid', min: 0 })
    });
    const gridStrokeAttrs = (gridControls && typeof gridControls.getStrokeAttributes === 'function')
      ? gridControls.getStrokeAttributes(gridStrokeStyle, { fallbackColor: DEFAULT_GRID_COLOR, fallbackThickness: axisStrokeWidth })
      : { stroke: DEFAULT_GRID_COLOR, 'stroke-width': axisStrokeWidth };
    const histAxisFormatOptionsX = { notation: getAxisNotation('x'), maxDecimals: 2 };
    const histAxisFormatOptionsY = { notation: getAxisNotation('y'), maxDecimals: 2, logScale: logY };
    let formatTickX = chartStyle.createAxisTickFormatter([], histAxisFormatOptionsX);
    const horizontalEdgePadding = chartStyle.resolveGraphHorizontalEdgePadding();
    const outer = {
      top: Math.max(34, fs * 2.8),
      right: horizontalEdgePadding,
      bottom: Math.max(42, fs * 3.3),
      left: Math.max(42, fs * 3.5)
    };
    const contentWidth = Math.max(30, W - outer.left - outer.right);
    const contentHeight = Math.max(30, H - outer.top - outer.bottom);
    const grid = resolveHistPanelGrid(seriesCount, layoutSettings.arrangement, contentWidth, contentHeight);
    const gapX = grid.cols > 1 ? Math.max(12, fs * 1.4) : 0;
    const gapY = grid.rows > 1 ? Math.max(16, fs * 1.8) : 0;
    const cellWidth = Math.max(20, (contentWidth - (gapX * (grid.cols - 1))) / grid.cols);
    const cellHeight = Math.max(20, (contentHeight - (gapY * (grid.rows - 1))) / grid.rows);
    let xScale = buildHistAxisScale({
      dataMin: xMin,
      dataMax: xMax,
      manualMin: Number.isFinite(manualAxisLimits.xMin) ? xMin : null,
      manualMax: Number.isFinite(manualAxisLimits.xMax) ? xMax : null,
      // Panel arrangement is presentation geometry only. Keep the comparison
      // domain independent of per-cell width, then thin labels for each panel.
      targetTickCount: chartStyle.estimateTickCount(Math.max(80, contentWidth), { axis: 'x', fallback: 6 })
    });
    xScale = applyHistManualScaleInterval(xScale, manualIntervalX);
    let categories = null;
    let frequencyModel = null;
    let frequencyByKey = new Map();
    const densityByKey = new Map();
    let binWidth = 0;
    if(densityMode){
      fitSets.forEach(fitSet => {
        densityByKey.set(fitSet.key, computeHistDensitySeries(fitSet.values, {
          sampleCount: HIST_DEFAULT_DENSITY_SAMPLE_COUNT,
          minVal: xScale.min,
          maxVal: xScale.max
        }));
      });
    }else{
      frequencyModel = buildHistFrequencyModel(fitSets, {
        min: xScale.min,
        max: xScale.max,
        countInputValue: requestedBins,
        settings: frequencySettings
      });
      if(!frequencyModel){
        frequencyModel = buildHistFrequencyModel(fitSets, {
          min: xScale.min,
          max: xScale.max,
          countInputValue: requestedBins,
          settings: {
            ...frequencySettings,
            binningMode: HIST_BINNING_MODE.count,
            createMode: HIST_FREQUENCY_CREATE_MODE.frequency,
            tabulateMode: HIST_FREQUENCY_TABULATE_MODE.count
          }
        });
      }
      if(!frequencyModel){
        return { ok: false, frequencyModel: null };
      }
      categories = histCategoryLayout(bars,frequencyModel,matrix,seriesEntries);
      frequencyByKey = new Map((categories || frequencyModel).series.map(entry => [entry.key, entry]));
      binWidth = Number(frequencyModel.binWidth) || ((xScale.max - xScale.min) / Math.max(requestedBins, 1)) || 1;
    }
    if(categories) xScale = categories.scale;
    formatTickX = histTickFormatter(xScale,categories,histAxisFormatOptionsX);
    const extentContext = {
      plotMode: resolvedPlotMode,
      includePdf,
      includeCdf,
      xMin: xScale.min,
      xMax: xScale.max,
      binWidth,
      plotPixels: Math.max(32, cellWidth),
      frequencySettings,
      logY,
      manualYMax: manualAxisLimits.yMax
    };
    const panelModels = fitSets.map((fitSet, index) => {
      const row = Math.floor(index / grid.cols);
      const col = index % grid.cols;
      const frequencySeries = frequencyByKey.get(fitSet.key) || null;
      const densitySeries = densityByKey.get(fitSet.key) || null;
      const seriesModel = densityMode ? densitySeries : frequencySeries;
      return {
        index,
        row,
        col,
        fitSet,
        frequencySeries,
        densitySeries,
        extent: resolveHistPanelYExtent(fitSet, seriesModel, extentContext)
      };
    });
    if(layoutSettings.sharedY){
      const sharedMin = panelModels.reduce((min, model) => Math.min(min, model.extent.yMin), Infinity);
      const sharedMax = panelModels.reduce((max, model) => Math.max(max, model.extent.yMax), 0);
      panelModels.forEach(model => {
        model.extent = {
          ...model.extent,
          yMin: Number.isFinite(sharedMin) ? sharedMin : 0.1,
          yMax: sharedMax > (Number.isFinite(sharedMin) ? sharedMin : 0) ? sharedMax : (logY ? 1 : 1)
        };
      });
    }
    panelModels.forEach(model => {
      const yMinT = logY ? Math.log10(model.extent.yMin) : model.extent.yMin;
      const yMaxT = logY ? Math.log10(model.extent.yMax) : model.extent.yMax;
      let yScale = buildHistAxisScale({
        dataMin: yMinT,
        dataMax: yMaxT,
        manualMin: yMinT,
        manualMax: Number.isFinite(manualAxisLimits.yMax) && manualAxisLimits.yMax > model.extent.yMin ? yMaxT : null,
        targetTickCount: chartStyle.estimateTickCount(Math.max(20, cellHeight - 48), { axis: 'y', fallback: 4 })
      });
      if(logY && chartStyle.axisTicks?.applyLogTicks){
        chartStyle.axisTicks.applyLogTicks(yScale, {
          manualMin: null,
          manualMax: Number.isFinite(manualAxisLimits.yMax) && manualAxisLimits.yMax > model.extent.yMin ? yMaxT : null,
          fallbackMin: yMinT,
          fallbackMax: yMaxT
        });
      }else{
        yScale = applyHistManualScaleInterval(yScale, manualIntervalY);
      }
      model.yScale = yScale;
      const yTickValues = yScale.ticks.map(value => logY ? Math.pow(10, value) : value);
      model.yTickFormatter = chartStyle.createAxisTickFormatter(yTickValues, histAxisFormatOptionsY);
      model.yTickLabels = yTickValues.map(value => model.yTickFormatter(value));
    });
    const sharedScale = layoutSettings.sharedY ? panelModels[0]?.yScale : null;
    if(sharedScale){
      const sharedYTickValues = sharedScale.ticks.map(value => logY ? Math.pow(10, value) : value);
      const sharedYTickFormatter = chartStyle.createAxisTickFormatter(sharedYTickValues, histAxisFormatOptionsY);
      panelModels.forEach(model => {
        model.yScale = sharedScale;
        model.yTickFormatter = sharedYTickFormatter;
        model.yTickLabels = sharedYTickValues.map(value => sharedYTickFormatter(value));
      });
    }
    const xTickMeasureFont = chartStyle.resolveScopedLabelMeasureFont
      ? chartStyle.resolveScopedLabelMeasureFont({ styles: exportFontStyles('hist', { tabId: drawSession?.tabId || null }), role: 'xTick', fallbackPx: fs }).fontSpec
      : chartStyle.makeFont(fs);
    const yTickMeasureFont = chartStyle.resolveScopedLabelMeasureFont
      ? chartStyle.resolveScopedLabelMeasureFont({ styles: exportFontStyles('hist', { tabId: drawSession?.tabId || null }), role: 'yTick', fallbackPx: fs }).fontSpec
      : chartStyle.makeFont(fs);
    const allXTickLabels = xScale.ticks.map(formatTickX);
    const xTickCapacity = estimateHistPanelTickCapacity(
      Math.max(20, cellWidth - 48),
      allXTickLabels,
      xTickMeasureFont,
      { axis: 'x', min: 2, max: 8, gap: fs * 0.8 }
    );
    const xRenderTicks = manualIntervalX
      ? xScale.ticks.slice()
      : selectHistPanelTicks(xScale.ticks, xTickCapacity);
    const xTickLabels = xRenderTicks.map(formatTickX);
    const titleReserve = Math.max(24, fs * 2.45);
    panelModels.forEach(model => {
      const yTickFormatter = model.yTickFormatter || chartStyle.createAxisTickFormatter(
        model.yScale.ticks.map(value => logY ? Math.pow(10, value) : value),
        histAxisFormatOptionsY
      );
      model.yTickFormatter = yTickFormatter;
      const allLabels = model.yScale.ticks.map(value => yTickFormatter(logY ? Math.pow(10, value) : value));
      const capacity = estimateHistPanelTickCapacity(
        Math.max(20, cellHeight - titleReserve - 18),
        allLabels,
        yTickMeasureFont,
        { axis: 'y', fontSize: fs, min: 2, max: 7, gap: fs * 0.2 }
      );
      model.renderYTicks = manualIntervalY
        ? model.yScale.ticks.slice()
        : selectHistPanelTicks(model.yScale.ticks, capacity);
      model.yTickLabels = model.renderYTicks.map(value => yTickFormatter(logY ? Math.pow(10, value) : value));
    });
    const maxYLabelWidth = panelModels.reduce((max, model) => Math.max(
      max,
      ...model.yTickLabels.map(label => chartStyle.measureText(label, yTickMeasureFont))
    ), 0);
    // Solve equal plot tracks with nominal ticks. The panel envelope owns
    // extra space for longer ticks, wider strokes and measured text.
    const baselineTickReach = tickLen + axisMetrics.baselineTickLabelGap;
    const baselineFullLeftInset = baselineTickReach + 8;
    const requiredFullLeftInset = yMajorTickLength + tickGap + 8 + maxYLabelWidth;
    const compactLeftInset = 5;
    const rightInset = 6;
    const provisionalColumnInsets = Array.from({ length: grid.cols }, (_, col) => (
      layoutSettings.sharedY && col > 0 ? compactLeftInset : baselineFullLeftInset
    ));
    const provisionalPlotWidth = Math.max(10, (
      contentWidth
      - (gapX * (grid.cols - 1))
      - provisionalColumnInsets.reduce((sum, leftInset) => sum + leftInset + rightInset, 0)
    ) / grid.cols);
    const panelBottomBase = Math.max(8, baselineTickReach + fs * 1.15);
    const bottomLayout = chartStyle.computeBottomLayout({
      labels: xTickLabels,
      fontSize: fs,
      labelMeasureFont: xTickMeasureFont,
      plotWidth: provisionalPlotWidth,
      baseBottom: panelBottomBase,
      axisMetrics,
      preservePlotRail: true,
      manualLabelRotationAngleDeg: getXAxisTickLabelAngle(drawSession),
      bottomReserveMode: 'projected-tick-label'
    });
    const baselineFullBottomInset = Math.max(bottomLayout.bottom, baselineTickReach + fs * 1.2);
    const requiredFullBottomInset = Math.max(bottomLayout.requiredBottom, xMajorTickLength + tickGap + fs * 1.2);
    const compactBottomInset = Math.max(5, tickLen + 2);
    const panelTracks = resolveHistPanelTrackLayout({
      rows: grid.rows,
      cols: grid.cols,
      contentWidth,
      contentHeight,
      gapX,
      gapY,
      originX: outer.left,
      originY: outer.top,
      fullLeftInset: requiredFullLeftInset,
      baselineFullLeftInset,
      requiredFullLeftInset,
      compactLeftInset,
      rightInset,
      topInset: titleReserve,
      fullBottomInset: requiredFullBottomInset,
      baselineFullBottomInset,
      requiredFullBottomInset,
      compactBottomInset,
      sharedY: layoutSettings.sharedY,
      minPlotWidth: 10,
      minPlotHeight: 10,
      preservePlotTracks: true
    });
    panelModels.forEach(model => {
      const column = panelTracks.columns[model.col];
      const row = panelTracks.rows[model.row];
      model.cell = {
        x: column.x,
        y: row.y,
        width: column.width,
        height: row.height
      };
      model.plot = {
        x: column.plotX,
        y: row.plotY,
        width: panelTracks.plotWidth,
        height: panelTracks.plotHeight
      };
      model.showXLabels = model.row === grid.rows - 1;
      model.showYLabels = !layoutSettings.sharedY || model.col === 0;
      model.xLabelOrientation = chartStyle.resolveXAxisLabelOrientation(bottomLayout, getXAxisTickLabelAngle(drawSession));
    });
    const histPanelLayoutOwner = {
      tabId: drawSession?.tabId || drawOptions?.tabId || null,
      component: 'hist',
      generation: Number(execution?.owner?.sessionGeneration) || null
    };
    const histPanelAspectData = state.svgBox?.dataset || {};
    const panelReserves = panelTracks.measuredReserves || {};
    const panelAuxiliaryReserves = [
      { name: 'panel-y-outer-rail', side: 'left', amount: panelReserves.yOuterRail || 0, behavior: 'external' },
      { name: 'panel-y-interior-rails', side: 'right', amount: panelReserves.yInteriorRails || 0, behavior: 'external' },
      { name: 'panel-x-last-row', side: 'bottom', amount: panelReserves.xLastRow || 0, behavior: 'external' }
    ];
    const histPanelFontStyles = exportFontStyles('hist', { tabId: histPanelLayoutOwner.tabId }) || null;
    const histPanelTitleBlocks = {
      graphTitle: chartStyle.resolveTitleBlockLayout({ text: titles.title, role: 'graphTitle', styles: histPanelFontStyles, fallbackPx: fs }),
      xTitle: chartStyle.resolveTitleBlockLayout({ text: bars ? titles.x : state.xLabelText, role: 'xTitle', styles: histPanelFontStyles, fallbackPx: fs }),
      yTitle: chartStyle.resolveTitleBlockLayout({ text: titles.y, role: 'yTitle', styles: histPanelFontStyles, fallbackPx: fs })
    };
    let histPanelCartesianPlan = Shared.cartesianLayout?.planCartesianLayout?.({
      owner: histPanelLayoutOwner,
      userFrame: { width: W, height: H },
      baselineMargins: outer,
      requiredMargins: outer,
      titleBlocks: histPanelTitleBlocks,
      auxiliaryReserves: panelAuxiliaryReserves,
      externalExtensions: {},
      orientation: 'normal',
      axisLengths: { x: panelTracks.plotWidth, y: panelTracks.plotHeight },
      axisFrameModel: {
        x: {
          count: grid.cols,
          fixed: Math.max(0, (W - contentWidth) + panelTracks.canonicalContentFixedWidth),
          minimum: 10
        },
        y: {
          count: grid.rows,
          fixed: Math.max(0, (H - contentHeight) + panelTracks.canonicalContentFixedHeight),
          minimum: 10
        }
      },
      lock: {
        enabled: histPanelAspectData.resizerAspectLocked === 'true',
        targetRatio: Number(histPanelAspectData.resizerCartesianPlotRatio) || null,
        drive: histPanelAspectData.resizerLastAxis === 'x' ? 'width' : (histPanelAspectData.resizerLastAxis === 'y' ? 'height' : 'both')
      },
      minimumPlot: { width: 10, height: 10 },
      rounding: { mode: 'none', precision: 6 }
    }) || null;
    const histPanelTitleShiftX = histPanelCartesianPlan?.plotTranslation?.x || 0;
    const histPanelTitleShiftY = histPanelCartesianPlan?.plotTranslation?.y || 0;
    if(histPanelTitleShiftX || histPanelTitleShiftY){
      panelModels.forEach(model => {
        if(model.cell){
          model.cell.x += histPanelTitleShiftX;
          model.cell.y += histPanelTitleShiftY;
        }
        if(model.plot){
          model.plot.x += histPanelTitleShiftX;
          model.plot.y += histPanelTitleShiftY;
        }
      });
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('font-family', chartStyle.FONT_FAMILY);
    svg.setAttribute('data-hist-series-display', HIST_SERIES_DISPLAY_PANELS);
    svg.setAttribute('data-hist-plot-mode', resolvedPlotMode);
    svg.setAttribute('data-hist-panel-rows', String(grid.rows));
    svg.setAttribute('data-hist-panel-cols', String(grid.cols));
    svg.setAttribute('data-hist-common-bin-count', densityMode ? '0' : String(frequencyModel?.binCount || 0));
    svg.setAttribute('data-hist-density-sample-count', densityMode
      ? String(panelModels.reduce((max, model) => Math.max(max, model.densitySeries?.positions?.length || 0), 0))
      : '0');
    svg.setAttribute('data-hist-shared-y-scale', layoutSettings.sharedY ? 'true' : 'false');
    svg.setAttribute('data-hist-panel-plot-width', String(panelTracks.plotWidth));
    svg.setAttribute('data-hist-panel-plot-height', String(panelTracks.plotHeight));
    svg.setAttribute('data-hist-panel-reserve-left', String(panelTracks.envelopeExtensions?.left || 0));
    svg.setAttribute('data-hist-panel-reserve-right', String(panelTracks.envelopeExtensions?.right || 0));
    svg.setAttribute('data-hist-panel-reserve-bottom', String(panelTracks.envelopeExtensions?.bottom || 0));
    chartStyle.prepareSvg(svg, { scopeId: 'hist' });
    const histPanelContentViewport = chartStyle.stageGraphContentViewport({
      svgBox: state.svgBox,
      plot: plotEl,
      svg,
      baseWidth: W,
      baseHeight: H,
      leftWidth: histPanelCartesianPlan?.contentEnvelope?.extensionLeft || panelTracks.envelopeExtensions?.left || 0,
      rightWidth: histPanelCartesianPlan?.contentEnvelope?.extensionRight || panelTracks.envelopeExtensions?.right || 0,
      topHeight: histPanelCartesianPlan?.contentEnvelope?.extensionTop || 0,
      bottomHeight: histPanelCartesianPlan?.contentEnvelope?.extensionBottom || panelTracks.envelopeExtensions?.bottom || 0,
      legendWidth: 0
    });
    let framePublication = null;
    try{
      framePublication = Shared.framePublication.stage({
        container: plotEl,
        frame: svg,
        publishedId: 'histSvg',
        component: 'hist',
        tabId: execution?.tabId || drawSession?.tabId || drawOptions?.tabId || null,
        canCommit: () => execution?.isCurrent?.() !== false
          && (!drawSession || isHistSessionActiveForModuleState(drawSession))
      });
    const add = (tag, attrs = {}, parent = svg) => {
      const element = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([key, value]) => {
        if(value !== null && value !== undefined){ element.setAttribute(key, String(value)); }
      });
      parent.appendChild(element);
      return element;
    };
    const defs = add('defs');
    const axisControlConfig = axis => buildHistAxisControlConfig(axis, drawSession, {
      effectiveTickInterval: axis === 'x' ? xScale.step : panelModels[0]?.yScale?.step,
      logY
    });
    const minorTickStyle = chartStyle.resolveMinorTickStyle({ tickLength: tickLen, strokeWidth: axisStrokeWidth });
    const minorSubdivisionsX = chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings('x', drawSession)?.minorTickSubdivisions);
    const minorTicksX = !bars && (getOwnedMinorTickSettings('x', drawSession)?.minorTicks === true)
      ? chartStyle.computeMinorTickPositions({
          axisLengthPx: panelTracks.plotWidth,
          majorTicks: xRenderTicks,
          min: xScale.min,
          max: xScale.max,
          scale: 'linear',
          majorStep: xScale.step,
          extent: getOwnedMinorTickSettings('x', drawSession)?.minorTickExtent,
          subdivisions: minorSubdivisionsX,
          spacing: getOwnedMinorTickSettings('x', drawSession)?.minorTickSpacing,
          notation: getOwnedMinorTickSettings('x', drawSession)?.notation
        })
      : [];
    const borderColor = state.barBorder || HIST_DEFAULT_BORDER;
    const showGrid = !!controls.showGrid;
    const axisPresentation = Shared.cartesianAxisPresentation.fromControls(controls);
    for(const model of panelModels){
      if(!(await checkpoint())){
        return { ok: false, frequencyModel };
      }
      const panelGroup = add('g', {
        'data-hist-panel-index': model.index,
        'data-hist-panel-series-key': model.fitSet.key,
        'data-hist-panel-series': model.fitSet.label,
        'data-hist-panel-x-min': xScale.min,
        'data-hist-panel-x-max': xScale.max,
        'data-hist-panel-y-min': model.extent.yMin,
        'data-hist-panel-y-max': model.extent.yMax,
        'data-hist-panel-plot-x': model.plot.x,
        'data-hist-panel-plot-y': model.plot.y,
        'data-hist-panel-plot-width': model.plot.width,
        'data-hist-panel-plot-height': model.plot.height
      });
      const plot = model.plot;
      const panelBorderWidthPx = getHistSeriesBorderWidthPx(model.fitSet.key, styleScaleInfo);
      const x2px = value => plot.x + (plot.width * (value - xScale.min) / Math.max(xScale.max - xScale.min, 1e-12));
      const y2px = value => plot.y + (plot.height * (1 - ((value - model.yScale.min) / Math.max(model.yScale.max - model.yScale.min, 1e-12))));
      const clipId = `hist-panel-clip-${model.index}`;
      const clipPath = add('clipPath', { id: clipId }, defs);
      add('rect', { x: plot.x, y: plot.y, width: plot.width, height: plot.height }, clipPath);
      if(showGrid){
        const panelGridSegments = model.renderYTicks.map(value => ({
          x1: plot.x,
          y1: y2px(value),
          x2: plot.x + plot.width,
          y2: y2px(value)
        }));
        const panelGridPathData = svgGeometry.buildCompoundLinePath(panelGridSegments);
        if(panelGridPathData){
          add('path', {
            d: panelGridPathData,
            fill: 'none',
            ...gridStrokeAttrs,
            'data-grid-control': '1',
            'data-hist-panel-grid': '1',
            'data-hist-panel-grid-segment-count': panelGridSegments.length
          }, panelGroup);
        }
      }
      // Paint order matches Box: grid, then data marks, then axes and labels.
      const dataLayer = add('g', { 'clip-path': `url(#${clipId})`, 'data-layer': 'hist-panel-data' }, panelGroup);
      const minorTicksY = (getOwnedMinorTickSettings('y', drawSession)?.minorTicks === true)
        ? chartStyle.computeMinorTickPositions({
            axisLengthPx: plot.height,
            majorTicks: model.renderYTicks,
            min: model.yScale.min,
            max: model.yScale.max,
            scale: logY ? 'log' : 'linear',
            domainMin: logY ? model.extent.yMin : null,
            domainMax: logY ? model.extent.yMax : null,
            logBase: 10,
            majorStep: model.yScale.step,
            extent: getOwnedMinorTickSettings('y', drawSession)?.minorTickExtent,
            subdivisions: chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings('y', drawSession)?.minorTickSubdivisions),
            spacing: getOwnedMinorTickSettings('y', drawSession)?.minorTickSpacing,
            notation: getOwnedMinorTickSettings('y', drawSession)?.notation
          })
        : [];
      const axisPlan = Shared.cartesianAxisPresentation.plan(axisPresentation, {
        plotRect: plot, xTicks: xRenderTicks.map(x2px), yTicks: model.renderYTicks.map(y2px),
        xUnitPx: Shared.cartesianAxisPresentation.linearUnitPixels(xScale,plot.width),
        yUnitPx: !logY ? Shared.cartesianAxisPresentation.linearUnitPixels(model.yScale,plot.height) : null,
        xMinorTicks: minorTicksX.map(x2px), yMinorTicks: minorTicksY.map(y2px),
        xMinorTickLength: minorTickStyle.length, yMinorTickLength: minorTickStyle.length,
        xTickLength: xMajorTickLength, yTickLength: yMajorTickLength
      });
      const axisRoles = Shared.cartesianAxisPresentation.createRoleGroups(panelGroup, axisPresentation,
        { gap: axisPlan?.offsets.x });
      Shared.cartesianAxisPresentation.paint(axisPlan, { parent: panelGroup, stroke: axisStroke, strokeWidth: axisStrokeWidth });
      const xAxis = add('line', {
        x1: plot.x,
        y1: plot.y + plot.height,
        x2: plot.x + plot.width,
        y2: plot.y + plot.height,
        stroke: axisStroke,
        'stroke-width': axisStrokeWidth,
        'stroke-linecap': 'square',
        'data-hist-axis-style-target': '1'
      }, axisRoles.x);
      const yAxis = add('line', {
        x1: plot.x,
        y1: plot.y,
        x2: plot.x,
        y2: plot.y + plot.height,
        stroke: axisStroke,
        'stroke-width': axisStrokeWidth,
        'stroke-linecap': 'square',
        'data-hist-axis-style-target': '1'
      }, axisRoles.y);
      if(axisRoles.visible.x) axisControls?.registerAxisElement?.(xAxis, axisControlConfig('x'));
      if(axisRoles.visible.y) axisControls?.registerAxisElement?.(yAxis, axisControlConfig('y'));
      minorTicksX.forEach(value => {
        const x = x2px(value);
        add('line', {
          x1: x,
          y1: plot.y + plot.height,
          x2: x,
          y2: plot.y + plot.height + (axisPresentation.frameStyle === 'inward' ? -minorTickStyle.length : minorTickStyle.length),
          stroke: axisStroke,
          'stroke-width': minorTickStyle.strokeWidth,
          'stroke-linecap': minorTickStyle.strokeLinecap,
          opacity: minorTickStyle.opacity,
          'data-axis-minor-tick': 'x',
          'data-hist-axis-minor-target': '1'
        }, axisRoles.x);
      });
      const xTickNodes = [];
      xRenderTicks.forEach(value => {
        const x = x2px(value);
        add('line', {
          x1: x,
          y1: plot.y + plot.height,
          x2: x,
          y2: plot.y + plot.height + (axisPresentation.frameStyle === 'inward' ? -xMajorTickLength : xMajorTickLength),
          stroke: axisStroke,
          'stroke-width': axisStrokeWidth,
          'data-hist-axis-style-target': '1',
          'data-hist-major-tick-axis': 'x',
          'data-hist-major-tick-value': value
        }, axisRoles.x);
        if(model.showXLabels){
          const extra = Shared.computeAxisLabelYOffset ? Shared.computeAxisLabelYOffset(fs, xMajorTickLength, tickGap) : 0;
          const text = add('text', {
            x,
            y: plot.y + plot.height + xMajorTickLength + tickGap + extra,
            'font-size': fs,
            'text-anchor': 'middle',
            fill: chartStyle.TEXT_COLOR
          }, axisRoles.x);
          chartStyle.setSvgMathText(text, formatTickX(value));
          Shared.applyTextBaseline?.(text, 'hanging', fs);
          markFontEditable(text, 'xTick');
          xTickNodes.push(text);
        }
      });
      chartStyle.applyLabelOrientation(xTickNodes, model.xLabelOrientation);
      minorTicksY.forEach(value => {
        const y = y2px(value);
        add('line', {
          x1: plot.x + (axisPresentation.frameStyle === 'inward' ? minorTickStyle.length : -minorTickStyle.length),
          y1: y,
          x2: plot.x,
          y2: y,
          stroke: axisStroke,
          'stroke-width': minorTickStyle.strokeWidth,
          'stroke-linecap': minorTickStyle.strokeLinecap,
          opacity: minorTickStyle.opacity,
          'data-axis-minor-tick': 'y',
          'data-hist-axis-minor-target': '1'
        }, axisRoles.y);
      });
      model.renderYTicks.forEach(value => {
        const y = y2px(value);
        add('line', {
          x1: plot.x + (axisPresentation.frameStyle === 'inward' ? yMajorTickLength : -yMajorTickLength),
          y1: y,
          x2: plot.x,
          y2: y,
          stroke: axisStroke,
          'stroke-width': axisStrokeWidth,
          'data-hist-axis-style-target': '1',
          'data-hist-major-tick-axis': 'y',
          'data-hist-major-tick-value': value
        }, axisRoles.y);
        if(model.showYLabels){
          const text = add('text', {
            x: plot.x - yMajorTickLength - tickGap,
            y,
            'font-size': fs,
            'text-anchor': 'end',
            'dominant-baseline': 'middle',
            fill: chartStyle.TEXT_COLOR
          }, axisRoles.y);
          text.textContent = model.yTickFormatter(logY ? Math.pow(10, value) : value);
          markFontEditable(text, 'yTick');
        }
      });
      drawHistPanelTitle(add, panelGroup, model, {
        fontSize: Math.max(8, fs * 0.92),
        titleReserve
      });
      const fill = getHistSeriesColor(model.fitSet.key, model.index);
      if(densityMode){
        const positions = Array.isArray(model.densitySeries?.positions) ? model.densitySeries.positions : [];
        const densities = Array.isArray(model.densitySeries?.densities) ? model.densitySeries.densities : [];
        const baselineDomain = logY ? model.yScale.min : 0;
        const baselineValue = logY ? Math.pow(10, baselineDomain) : baselineDomain;
        const points = [];
        for(let pointIndex = 0; pointIndex < positions.length; pointIndex += 1){
          const x = Number(positions[pointIndex]);
          const density = Number(densities[pointIndex]);
          if(!Number.isFinite(x) || !Number.isFinite(density) || density < 0){
            continue;
          }
          const yDomain = logY ? Math.log10(Math.max(density, baselineValue)) : density;
          points.push([x2px(x), y2px(yDomain)]);
        }
        if(points.length >= 2){
          const densityFillOpacity = getHistTraceOpacity(model.fitSet.key, 0.24);
          const baselineY = y2px(baselineDomain);
          const areaPath = [`M ${points[0][0]} ${baselineY}`]
            .concat(points.map(point => `L ${point[0]} ${point[1]}`))
            .concat([`L ${points[points.length - 1][0]} ${baselineY}`, 'Z'])
            .join(' ');
          const area = add('path', {
            d: areaPath,
            fill,
            'fill-opacity': densityFillOpacity,
            stroke: 'none',
            'class': 'hist-bar hist-density-shape',
            'data-hist-bar': '1',
            'data-series-key': model.fitSet.key,
            'data-series': model.fitSet.label,
            'data-series-role': 'density-area'
          }, dataLayer);
          const densityNodes = [area];
          if(panelBorderWidthPx > 0){
            const lineColor = getHistDensityLineColor(model.fitSet.key, model.index, fill);
            densityNodes.push(add('path', {
              d: points.map((point, pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${point[0]} ${point[1]}`).join(' '),
              fill: 'none',
              stroke: lineColor,
              'stroke-width': panelBorderWidthPx,
              'stroke-opacity': getHistTraceOpacity(model.fitSet.key, 1),
              'stroke-linejoin': 'round',
              'stroke-linecap': 'round',
              'class': 'hist-bar hist-density-line',
              'data-hist-bar': '1',
              'data-series-key': model.fitSet.key,
              'data-series': model.fitSet.label,
              'data-series-role': 'density-line'
            }, dataLayer));
          }
          densityNodes.forEach(node => {
            node.style.cursor = 'pointer';
            node.addEventListener('click', event => {
              event.stopPropagation();
              showHistBarFormatControls(event.currentTarget);
            });
          });
        }
      }else{
        const configuredTraceOpacity = getHistConfiguredTraceOpacity(model.fitSet.key);
        const traceOpacity = configuredTraceOpacity
          ?? (seriesEntries.length > 1 ? HIST_DEFAULT_MULTI_SERIES_TRACE_OPACITY : 1);
        const fillOpacity = configuredTraceOpacity == null && seriesEntries.length === 1 ? 0.72 : 1;
        const counts = Array.isArray(model.frequencySeries?.values) ? model.frequencySeries.values : [];
        const barGeometries = histBarGeometry(counts, frequencyModel.edges, categories,
          x2px, y2px, logY, model.extent.yMin, panelBorderWidthPx, plot.y + plot.height);
        const fillPath = buildHistBarFillPath(barGeometries);
        if(fillPath){
          const traceGroup = add('g', {
            opacity: traceOpacity,
            'class': 'hist-trace',
            'data-series-key': model.fitSet.key,
            'data-series': model.fitSet.label,
            'data-series-role': 'hist-trace'
          }, dataLayer);
          const fillShape = add('path', {
            d: fillPath,
            fill,
            'fill-opacity': fillOpacity,
            stroke: 'none',
            'class': 'hist-bar hist-trace-fill',
            'data-hist-bar': '1',
            'data-series-key': model.fitSet.key,
            'data-series': model.fitSet.label,
            'data-series-role': 'hist-fill'
          }, traceGroup);
          fillShape.style.cursor = 'pointer';
          fillShape.addEventListener('click', event => {
            event.stopPropagation();
            showHistBarFormatControls(event.currentTarget);
          });
          let borderShape = null;
          if(panelBorderWidthPx > 0){
            const borderPath = buildHistBarBorderPath(barGeometries);
            if(borderPath){
              borderShape = add('path', {
                d: borderPath,
                fill: 'none',
                stroke: borderColor,
                'stroke-width': panelBorderWidthPx,
                'stroke-linecap': 'butt',
                'stroke-linejoin': 'miter',
                'stroke-miterlimit': 2,
                'shape-rendering': 'geometricPrecision',
                'class': 'hist-trace-border',
                'data-series-key': model.fitSet.key,
                'data-series': model.fitSet.label,
                'data-series-role': 'hist-border'
              }, traceGroup);
              borderShape.style.cursor = 'pointer';
              borderShape.addEventListener('click', event => {
                event.stopPropagation();
                showHistBarFormatControls(event.currentTarget);
              });
            }
          }
          Shared.fillPatterns?.apply(svg,fillShape,getHistSeriesFillPattern(model.fitSet.key),{color:getHistSeriesPatternColor(model.fitSet.key),border:borderShape});
        }
      }
      if((includePdf || includeCdf) && model.fitSet.fits.length){
        const inRangeCount = Math.max(1, Number(model.frequencySeries?.inRangeCount) || model.fitSet.values.length || 1);
        const sampleSteps = Math.min(240, Math.max(32, Math.round(plot.width)));
        const lowerBound = logY
          ? Math.max(model.extent.yMin, densityMode ? 1e-9 : 1e-6)
          : model.extent.yMin;
        const toDomainY = value => logY ? Math.log10(Math.max(value, lowerBound)) : Math.max(value, lowerBound);
        model.fitSet.fits.forEach((fit, fitIndex) => {
          if(!fit || fit.valid === false){ return; }
          const strokeColor = seriesEntries.length > 1
            ? fill
            : (fit.color || DEFAULT_DISTRIBUTION_COLORS[fitIndex % DEFAULT_DISTRIBUTION_COLORS.length]);
          const strokeWidth = Number.isFinite(Number(fit.strokeWidth))
            ? Number(fit.strokeWidth)
            : Math.max(axisStrokeWidth * 0.9, axisStrokeWidth / 2, 1);
          const strokePattern = sanitizeHistOverlayPattern(fit.pattern || 'solid');
          const strokeOpacity = Number.isFinite(Number(fit.alpha)) ? fit.alpha : 0.9;
          if(includePdf && typeof fit.pdf === 'function'){
            const parts = [];
            for(let step = 0; step < sampleSteps; step += 1){
              const fraction = sampleSteps === 1 ? 0 : step / (sampleSteps - 1);
              const x = xScale.min + ((xScale.max - xScale.min) * fraction);
              const density = fit.pdf(x);
              if(!Number.isFinite(density) || density < 0){ continue; }
              const expected = densityMode
                ? density
                : convertHistCountToDisplay(density * inRangeCount * binWidth, inRangeCount, frequencySettings);
              parts.push(`${parts.length ? 'L' : 'M'} ${x2px(x)} ${y2px(toDomainY(expected))}`);
            }
            if(parts.length > 1){
              const path = add('path', {
                d: parts.join(' '),
                fill: 'none',
                stroke: strokeColor,
                'stroke-width': strokeWidth,
                'stroke-opacity': strokeOpacity,
                'stroke-dasharray': histOverlayPatternToDasharray(strokePattern) || null,
                'stroke-linejoin': 'round',
                'stroke-linecap': 'round',
                'data-dist': fit.key || fit.label,
                'data-overlay-type': 'pdf',
                'data-series-key': model.fitSet.key,
                'data-series': model.fitSet.label,
                'pointer-events': 'stroke',
                'class': 'hist-overlay hist-overlay--pdf'
              }, dataLayer);
              path.style.cursor = 'pointer';
              path.addEventListener('click', event => {
                event.stopPropagation();
                showHistOverlayFormatControls(event.currentTarget);
              });
            }
          }
          if(includeCdf && typeof fit.cdf === 'function'){
            const parts = [];
            for(let step = 0; step < sampleSteps; step += 1){
              const fraction = sampleSteps === 1 ? 0 : step / (sampleSteps - 1);
              const x = xScale.min + ((xScale.max - xScale.min) * fraction);
              const cumulative = fit.cdf(x);
              if(!Number.isFinite(cumulative)){ continue; }
              const raw = Math.max(0, Math.min(1, cumulative)) * inRangeCount;
              const expected = convertHistCountToDisplay(raw, inRangeCount, frequencySettings);
              parts.push(`${parts.length ? 'L' : 'M'} ${x2px(x)} ${y2px(toDomainY(expected))}`);
            }
            if(parts.length > 1){
              const path = add('path', {
                d: parts.join(' '),
                fill: 'none',
                stroke: strokeColor,
                'stroke-width': strokeWidth,
                'stroke-opacity': strokeOpacity,
                'stroke-dasharray': histOverlayPatternToDasharray(strokePattern) || null,
                'stroke-linejoin': 'round',
                'stroke-linecap': 'round',
                'data-dist': fit.key || fit.label,
                'data-overlay-type': 'cdf',
                'data-series-key': model.fitSet.key,
                'data-series': model.fitSet.label,
                'pointer-events': 'stroke',
                'class': 'hist-overlay hist-overlay--cdf'
              }, dataLayer);
              path.style.cursor = 'pointer';
              path.addEventListener('click', event => {
                event.stopPropagation();
                showHistOverlayFormatControls(event.currentTarget);
              });
            }
          }
        });
      }
    }
    const panelEnvelope = panelTracks.envelopeExtensions || { left: 0, right: 0, top: 0, bottom: 0 };
    const globalPlotLeft = outer.left + histPanelTitleShiftX;
    const globalPlotTop = outer.top + histPanelTitleShiftY;
    const globalPlotWidth = contentWidth + Math.max(0, Number(panelEnvelope.right) || 0);
    const globalPlotHeight = contentHeight;
    const xLabelDefault = {
      x: globalPlotLeft + (globalPlotWidth / 2),
      y: H + Math.max(0, Number(panelEnvelope.bottom) || 0, Number(histPanelCartesianPlan?.contentEnvelope?.extensionBottom) || 0) - Math.max(5, fs * 0.35),
      originX: globalPlotLeft,
      originY: outer.top + contentHeight + Math.max(0, Number(panelEnvelope.bottom) || 0) + histPanelTitleShiftY
    };
    const xLabelPos = resolveHistPanelLabelPosition(state.labelPositions?.xLabel, xLabelDefault, globalPlotWidth, outer.bottom);
    const xLabel = add('text', {
      x: xLabelPos.x,
      y: xLabelPos.y,
      'font-size': fs,
      'text-anchor': 'middle',
      fill: chartStyle.TEXT_COLOR
    });
    xLabel.textContent = bars ? titles.x : state.xLabelText;
    Shared.cartesianAxisPresentation?.positionTitle?.(xLabel, 'xLabel', state.labelPositions?.xLabel, { x: globalPlotLeft, y: globalPlotTop, width: globalPlotWidth, height: globalPlotHeight }, axisStrokeWidth);
    markFontEditable(xLabel, 'xTitle', 'xTitle');
    bindHistInlineTextInteraction(xLabel, drawSession, 'x');
    Shared.enableLabelDrag?.(xLabel, svg, {
      positionKey: 'xLabel',
      positionMetrics: {
        xOrigin: globalPlotLeft,
        xScale: Math.max(globalPlotWidth, 1),
        yOrigin: outer.top + contentHeight + histPanelTitleShiftY,
        yScale: Math.max(outer.bottom, 1)
      },
      onDragEnd: position => patchHistLabelPosition(drawSession, 'xLabel', {
        x: position.x,
        y: position.y,
        relX: (position.x - globalPlotLeft) / Math.max(globalPlotWidth, 1),
        relY: (position.y - (outer.top + contentHeight + histPanelTitleShiftY)) / Math.max(outer.bottom, 1)
      }, { reason: 'hist-x-label-position' })
    });
    const yLabelDefault = {
      x: horizontalEdgePadding + (fs * 0.5) - Math.max(0, Number(panelEnvelope.left) || 0) - histPanelTitleShiftX,
      y: globalPlotTop + (globalPlotHeight / 2),
      originX: -Math.max(0, Number(panelEnvelope.left) || 0) - histPanelTitleShiftX,
      originY: globalPlotTop
    };
    const yLabelPos = resolveHistPanelLabelPosition(state.labelPositions?.yLabel, yLabelDefault, outer.left, globalPlotHeight);
    const yLabel = add('text', {
      x: yLabelPos.x,
      y: yLabelPos.y,
      'font-size': fs,
      'text-anchor': 'middle',
      transform: `rotate(-90 ${yLabelPos.x} ${yLabelPos.y})`,
      fill: chartStyle.TEXT_COLOR
    });
    yLabel.textContent = titles.y;
    Shared.cartesianAxisPresentation?.positionTitle?.(yLabel, 'yLabel', state.labelPositions?.yLabel, { x: globalPlotLeft, y: globalPlotTop, width: globalPlotWidth, height: globalPlotHeight }, axisStrokeWidth);
    markFontEditable(yLabel, 'yTitle', 'yTitle');
    bindHistInlineTextInteraction(yLabel, drawSession, 'y');
    Shared.enableLabelDrag?.(yLabel, svg, {
      positionKey: 'yLabel',
      positionMetrics: {
        xOrigin: -histPanelTitleShiftX,
        xScale: Math.max(outer.left, 1),
        yOrigin: globalPlotTop,
        yScale: Math.max(globalPlotHeight, 1)
      },
      onDragEnd: position => patchHistLabelPosition(drawSession, 'yLabel', {
        x: position.x,
        y: position.y,
        relX: (position.x + histPanelTitleShiftX) / Math.max(outer.left, 1),
        relY: (position.y - globalPlotTop) / Math.max(globalPlotHeight, 1)
      }, { reason: 'hist-y-label-position' })
    });
    const titleDefault = {
      x: globalPlotLeft + (globalPlotWidth / 2),
      y: Math.max(fs * 1.15, 14),
      originX: globalPlotLeft,
      originY: 0
    };
    const titlePos = resolveHistPanelLabelPosition(state.labelPositions?.title, titleDefault, globalPlotWidth, outer.top);
    const title = add('text', {
      x: titlePos.x,
      y: titlePos.y,
      'font-size': fs,
      'text-anchor': 'middle',
      fill: chartStyle.TEXT_COLOR
    });
    title.textContent = titles.title;
    Shared.cartesianAxisPresentation?.positionTitle?.(title, 'title', state.labelPositions?.title, { x: globalPlotLeft, y: globalPlotTop, width: globalPlotWidth, height: globalPlotHeight }, axisStrokeWidth);
    markFontEditable(title, 'graphTitle', 'graphTitle');
    bindHistInlineTextInteraction(title, drawSession, 'title');
    Shared.enableLabelDrag?.(title, svg, {
      positionMetrics: {
        xOrigin: globalPlotLeft,
        xScale: globalPlotWidth,
        yOrigin: 0,
        yScale: outer.top
      },
      onDragEnd: position => patchHistLabelPosition(drawSession, 'title', {
        x: position.x,
        y: position.y,
        relX: (position.x - globalPlotLeft) / Math.max(globalPlotWidth, 1),
        relY: position.y / Math.max(outer.top, 1)
      }, { reason: 'hist-title-position' })
    });
    const traceStrokeScale = chartStyle.scaleStrokeWidth(1, styleScaleInfo, { context: 'hist-trace-live-style', min: 0 });
    const traceBorderRoles = new Set(['hist-border', 'density-line']);
    seriesEntries.forEach(entry => {
      Array.from(svg.querySelectorAll('[data-series-key][data-series-role]'))
        .filter(node => String(node.getAttribute('data-series-key') || '') === entry.key
          && traceBorderRoles.has(String(node.getAttribute('data-series-role') || '')))
        .forEach(node => {
          Shared.visualProjection?.bind?.(node, {
            component: 'hist',
            channel: 'trace-border',
            tabId: drawSession?.tabId || getHistProjectionTabId() || getHistActiveTabId() || null,
            key: entry.key,
            strokeWidthFactor: traceStrokeScale,
            properties: ['stroke', 'strokeWidth']
          });
        });
    });
    Shared.visualProjection?.bind?.(svg.querySelectorAll('[data-hist-axis-style-target="1"], [data-frame-edge]'), {
      component: 'hist',
      channel: 'axis',
      tabId: drawSession?.tabId || getHistProjectionTabId() || getHistActiveTabId() || null,
      strokeWidthBase: axisStrokeWidthBase,
      renderedStrokeWidth: axisStrokeWidth
    });
    Shared.visualProjection?.bind?.(svg.querySelectorAll('[data-hist-axis-minor-target="1"]'), {
      component: 'hist',
      channel: 'axis',
      tabId: drawSession?.tabId || getHistProjectionTabId() || getHistActiveTabId() || null,
      strokeWidthBase: axisStrokeWidthBase,
      renderedStrokeWidth: minorTickStyle.strokeWidth
    });
    registerHistGridControlTarget(svg, { fallbackThickness: axisStrokeWidthBase });
    const histPanelRenderWidth = Math.max(W, histPanelCartesianPlan?.contentEnvelope?.maxX || W);
    const histPanelRenderHeight = Math.max(H, histPanelCartesianPlan?.contentEnvelope?.maxY || H);
    ensureGraphViewport(svg, {
      padding: Math.max(fs, 14),
      debugLabel: 'hist-panel-graph',
      baseViewport: { width: histPanelRenderWidth, height: histPanelRenderHeight },
      preserveAspectRatio: 'xMidYMid meet',
      fitContent: false
    });
    if(!(await checkpoint())){
      return { ok: false, frequencyModel };
    }
    const measuredPanelViewport = histPanelContentViewport.measure?.() || histPanelContentViewport.getViewport?.() || null;
    if(histPanelCartesianPlan && measuredPanelViewport){
      histPanelCartesianPlan = Shared.cartesianLayout.planCartesianLayout({
        owner: histPanelLayoutOwner,
        userFrame: histPanelCartesianPlan.userFrame,
        baselineMargins: histPanelCartesianPlan.baselineMargins,
        requiredMargins: histPanelCartesianPlan.requiredMargins,
        titleBlocks: histPanelTitleBlocks,
        auxiliaryReserves: panelAuxiliaryReserves,
        externalExtensions: {},
        orientation: 'normal',
        axisLengths: histPanelCartesianPlan.axisLengths,
        axisFrameModel: histPanelCartesianPlan.axisFrameModel,
        lock: histPanelCartesianPlan.lock,
        minimumPlot: histPanelCartesianPlan.minimumPlot,
        contentBounds: measuredPanelViewport.renderedContentBounds || {
          minX: measuredPanelViewport.minX,
          minY: measuredPanelViewport.minY,
          maxX: measuredPanelViewport.maxX,
          maxY: measuredPanelViewport.maxY
        },
        rounding: { mode: 'none', precision: 6 }
      });
    }
    registerHistChartMarks(plotEl, svg, drawSession?.tabId || null);
    const panelLayoutPublished = histPanelCartesianPlan
      ? Shared.cartesianLayout?.publishCartesianLayout?.(state.svgBox, histPanelCartesianPlan, {
           tabId: histPanelLayoutOwner.tabId,
           component: 'hist',
           generation: histPanelLayoutOwner.generation,
           resizePhase: drawOptions?.resizePhase || null,
           canCommit: () => execution?.isCurrent?.() !== false
            && (!drawSession || isHistSessionActiveForModuleState(drawSession)),
          projectionTarget: svg,
          commitFrame: () => framePublication.commit(),
          presentation: histPanelContentViewport
        })
      : false;
    if(histPanelCartesianPlan && !panelLayoutPublished){
      return { ok: false, frequencyModel };
    }
    if(!histPanelCartesianPlan){
      if(!framePublication.commit()) return { ok: false, frequencyModel };
      histPanelContentViewport.commit();
    }
    chartStyle.publishPreparedFontSize(fontInfo, getHistNodeById('histFontSizeVal', drawSession?.tabId));
    return { ok: true, frequencyModel, grid, panelTracks };
    }finally{
      framePublication?.cleanup?.();
    }
  }

  function publishHistAnalysisResults(fitSets, frequencyModel, frequencySettings, alpha, viewContext, densityMode, ownerSession = null, execution = null){
    if(execution?.isCurrent?.() === false){
      return false;
    }
    const statsSettings = ownerSession?.state?.statsSettings || state.statsSettings || createDefaultHistStatsSettings();
    syncHistStatsControls(fitSets.length);
    const inferenceAlpha = Number(Shared.statsInference?.getAlpha?.({ tabId: ownerSession?.tabId || null }));
    const seriesForSignature = fitSets.map(entry => ({ key: entry.key, label: entry.label, values: entry.values }));
    const currentAlpha = Number.isFinite(inferenceAlpha) ? inferenceAlpha : alpha;
    const analysisSignature = createHistStatsAnalysisSignature(seriesForSignature, statsSettings);
    const legacyAnalysisSignature = createLegacyHistStatsAnalysisSignature(seriesForSignature, statsSettings, currentAlpha);
    const existingStatsPanelModel = normalizeHistStatsPanelModel(
      ownerSession?.results?.statsPanelModel
      || ownerSession?.state?.statsPanelModel
      || state.lastStatsPanelModel
      || {}
    );
    const analysisModel = reclassifyHistStatsAnalysisModel(ownerSession?.results?.analysisModel, currentAlpha);
    if(analysisModel?.signature === analysisSignature){
      existingStatsPanelModel.analysisSignature = analysisSignature;
      if(ownerSession){
        ownerSession.results = createDefaultHistResultsState({
          statsPanelModel: existingStatsPanelModel,
          analysisModel
        });
        ownerSession.state.statsPanelModel = createDefaultHistStatsPanelModel(existingStatsPanelModel);
      }
      updateHistStats(fitSets.map((entry, seriesIndex) => ({
        key: entry.key,
        colIndex: entry.colIndex,
        label: entry.label,
        values: entry.values,
        distributionSummaries: entry.fits.map(fit => ({
          fit,
          color: fitSets.length > 1 ? getHistSeriesColor(entry.key, seriesIndex) : fit?.color
        }))
      })), ownerSession, analysisModel.ksResult, analysisModel);
      const status = getHistNodeById('histStatsStatus', ownerSession?.tabId || null);
      if(status){ status.textContent = 'Statistics are up to date.'; }
      return densityMode || syncHistFrequencyTableDataView(frequencyModel, frequencySettings, viewContext);
    }
    // Unsigned legacy reports are unverified, even when their settings look
    // compatible with the current data. They must not be adopted as computed.
    const signatureMatches = Shared.componentLifecycle.matchesComputedResultSignature;
    const storedSignatureMatches = signatureMatches(existingStatsPanelModel.analysisSignature, analysisSignature)
      || (sanitizeHistDiagnosticsMode(statsSettings.diagnosticsMode) === 'off'
        && signatureMatches(existingStatsPanelModel.analysisSignature, legacyAnalysisSignature));
    if(storedSignatureMatches){
      restoreHistStatsPanelModel(existingStatsPanelModel, ownerSession);
      if(ownerSession){
        ownerSession.results = createDefaultHistResultsState({
          statsPanelModel: existingStatsPanelModel,
          analysisModel: ownerSession.results?.analysisModel
        });
        ownerSession.state.statsPanelModel = createDefaultHistStatsPanelModel(existingStatsPanelModel);
        ownerSession.updatedAt = Date.now();
      }
      const status = getHistNodeById('histStatsStatus', ownerSession?.tabId || null);
      if(status){ status.textContent = 'Statistics are up to date.'; }
      return densityMode || syncHistFrequencyTableDataView(frequencyModel, frequencySettings, viewContext);
    }
    updateHistStats(fitSets.map((entry, seriesIndex) => ({
      key: entry.key,
      colIndex: entry.colIndex,
      label: entry.label,
      values: entry.values,
      distributionSummaries: entry.fits.map(fit => ({
        fit,
        color: fitSets.length > 1 ? getHistSeriesColor(entry.key, seriesIndex) : fit?.color
      }))
    })), ownerSession);
    const status = getHistNodeById('histStatsStatus', ownerSession?.tabId || null);
    if(status){
      status.textContent = sanitizeHistDiagnosticsMode(statsSettings.diagnosticsMode) !== 'off' || sanitizeHistComparisonMode(statsSettings.comparisonMode) !== 'off'
          ? Shared.componentLifecycle.statsCalculation.invalidationMessage('hist', ownerSession)
          : 'Descriptive results are available; select an optional analysis to run tests.';
    }
    return densityMode || syncHistFrequencyTableDataView(frequencyModel, frequencySettings, viewContext);
  }

  function histParameterSlug(value){
    return String(value == null ? '' : value).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function stampHistParameterObservables(svg){
    if(!svg?.setAttribute){ return; }
    const axis = ensureAxisSettings();
    const limits = readHistAxisLimitsFromInputs();
    const frequency = sanitizeHistFrequencySettings(state.frequencySettings || {});
    const distributions = state.distributionSettings || {};
    const grid = getGridStyle(axis.strokeWidth);
    const set = (name, value) => svg.setAttribute(`data-parameter-${name}`, value == null ? '' : String(value));
    const entries = {
      'axis-minor-tick-subdivisions-x': axis.x?.minorTickSubdivisions,
      'axis-minor-tick-subdivisions-y': axis.y?.minorTickSubdivisions,
      'axis-minor-ticks-x': !!axis.x?.minorTicks,
      'axis-minor-ticks-y': !!axis.y?.minorTicks,
      'axis-notation-x': axis.x?.notation,
      'axis-notation-y': axis.y?.notation,
      'axis-limits-x-min': limits.xMin,
      'axis-limits-x-max': limits.xMax,
      'axis-limits-y-max': limits.yMax,
      'border': state.barBorder,
      'border-width': state.barBorderWidth,
      'fill': state.barFill,
      'trace-opacity': normalizeHistTraceOpacity(state.traceOpacity),
      'frequency-binning-mode': frequency.binningMode,
      'frequency-create-mode': frequency.createMode,
      'frequency-manual-bin-width': frequency.manualBinWidth,
      'distributions-alpha': distributions.alpha,
      'distributions-show-pdf': !!distributions.showPdf,
      'distributions-show-cdf': !!distributions.showCdf,
      'grid-style-color': grid.color,
      'grid-style-pattern': grid.pattern,
      'grid-style-thickness': grid.thickness,
      'grid-style-transparency': grid.transparency
    };
    Object.entries(entries).forEach(([name, value]) => set(name, value));
    (Array.isArray(state.distributionOptions) ? state.distributionOptions : []).forEach((option, index) => {
      set(`distributions-options-${index}-color`, option?.color);
      set(`distributions-options-${index}-label`, option?.label);
      set(`distributions-options-${index}-pattern`, option?.pattern);
    });
    Object.entries(state.seriesColors || {}).forEach(([seriesKey, color]) => {
      const slug = histParameterSlug(seriesKey);
      if(slug){ set(`series-colors-${slug}`, color); }
    });
    set('fill-pattern',state.barFillPattern);
    set('fill-pattern-color',state.barPatternColor);
    Object.entries(state.patternColors || {}).forEach(([seriesKey,color])=>{
      const slug=histParameterSlug(seriesKey);
      if(slug){set(`series-pattern-colors-${slug}`,color);}
    });
    Object.entries(state.fillPatterns || {}).forEach(([seriesKey,pattern])=>{
      const slug=histParameterSlug(seriesKey);
      if(slug){set(`series-fill-patterns-${slug}`,pattern);}
    });
    Object.entries(state.seriesBorderWidths || {}).forEach(([seriesKey, width]) => {
      const slug = histParameterSlug(seriesKey);
      if(slug){ set(`series-border-widths-${slug}`, width); }
    });
  }

  async function draw(options = {}, session = null){
    const drawSession = ensureHistSessionOwnershipShape(session || getHistSessionForDrawOptions(options));
    const histGraphHidden = Shared.componentLifecycle?.isGraphHidden?.('hist', {
      tabId: drawSession?.tabId || options?.tabId || null
    }) === true;
    if(drawSession && !isHistSessionActiveForModuleState(drawSession)){
      markHistOwnerDrawPending(drawSession, {
        ...(options || {}),
        reason: options?.reason || 'hist-draw-inactive'
      });
      return false;
    }
    const histFontSizeVal=getHistNodeById('histFontSizeVal', drawSession?.tabId);
    const histFontSize=getHistNodeById('histFontSize', drawSession?.tabId);
    const controls = normalizeHistRuntimeControls(state.runtimeControls || {});
    ensureAxisSettings();
    const plotMode = normalizeHistPlotMode(state.plotMode);
    const densityMode = plotMode === HIST_PLOT_MODE_DENSITY;
    const frequencySettings = sanitizeHistFrequencySettings(state.frequencySettings);
    const viewContext = resolveHistViewContext();
    viewContext.drawSession = drawSession;
    viewContext.publicationOwner = global.Main.session.captureDerivedPublicationOwner(drawSession?.tabId);
    const execution = Shared.jobs?.createExecutionContext?.({
      component: 'hist',
      tabId: drawSession?.tabId || options?.tabId || null,
      kind: 'graph',
      budgetMs: 10,
      drawOptions: options
    }) || null;
    const checkpoint = async () => {
      try{
        await execution?.checkpoint?.();
        return !execution?.signal?.aborted;
      }catch(err){
        if(execution?.signal?.aborted || execution?.isCurrent?.() === false){ return false; }
        throw err;
      }
    };
    let framePublication = null;
    try{
    const bars = activeHistBars(drawSession.state);
    const matrix = dataViewsApi.readAnalysisSourceMatrix(viewContext);
    const seriesEntries = await collectHistSeriesCooperatively({ matrix, checkpoint });
    if(!seriesEntries || !isHistSessionActiveForModuleState(drawSession)){ return false; }
    const observationExtent = getHistObservationExtent(seriesEntries);
    const byRow = bars?.basis === 'rows';
    const automaticX = !state.xLabelText || state.xLabelText.trim() === 'Value';
    const singleLabel = seriesEntries.length === 1 ? seriesEntries[0].label : 'Value';
    const titles = {
      title: byRow && state.titleAuto ? 'Values by row' : state.titleText,
      x: automaticX ? (byRow ? 'Row' : bars ? 'Bin center' : singleLabel) : state.xLabelText,
      y: byRow && state.yLabelAuto ? singleLabel : state.yLabelText
    };
    const plotEl=getHistNodeById('histPlot');
    if(!observationExtent.count){
      if(!syncHistFrequencyTableDataView(null, frequencySettings, viewContext)) return false;
      if(typeof Shared.renderPlotNotice === 'function'){
        Shared.renderPlotNotice(plotEl, Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : null, { resetAspect: true, show: true });
      }else if(!histGraphHidden){
        plotEl.innerHTML='<i>Add data to the input table to generate a plot.</i>';
      }
      if(!histGraphHidden){
        projectHistLegendControl(drawSession, 0);
      }
      updateHistStats([]);
      return true;
    }
    const fitSets = [];
    for(let seriesIndex = 0; seriesIndex < seriesEntries.length; seriesIndex += 1){
      const entry = seriesEntries[seriesIndex];
      fitSets.push({ ...entry, fits: prepareDistributionFits(entry.values) });
      if(!(await checkpoint())){ return false; }
    }
    // Density mode does not use cumulative frequency tables; do not gate PDF overlays
    // on histogram-only frequency mode in that case.
    const includePdf = !bars && !!state.distributionSettings.showPdf
      && (densityMode || frequencySettings.createMode !== HIST_FREQUENCY_CREATE_MODE.cumulative);
    const includeCdf = !bars && !densityMode && !!state.distributionSettings.showCdf;
    if(includePdf && !fitSets.some(entry => Array.isArray(entry.fits) && entry.fits.length)){
      fitSets.forEach(entry => {
        const fallbackFit = createNormalFallbackFit(entry.values);
        if(fallbackFit){
          entry.fits = [fallbackFit];
        }
      });
    }
    const alpha = Number(state.distributionSettings.alpha) > 0 ? Number(state.distributionSettings.alpha) : 0.05;
    const {min:rawXMin,max:rawXMax} = observationExtent;
    const drawDebugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    const manualAxisLimits = readHistAxisLimitsFromInputs();
    if(bars){ manualAxisLimits.xMin = null; manualAxisLimits.xMax = null; }
    const hasManualXMin = Number.isFinite(manualAxisLimits.xMin);
    const hasManualXMax = Number.isFinite(manualAxisLimits.xMax);
    let xMin = hasManualXMin ? manualAxisLimits.xMin : rawXMin;
    let xMax = hasManualXMax ? manualAxisLimits.xMax : rawXMax;
    if(!(xMax > xMin)){
      if(drawDebugEnabled){
        histDebug('Debug: hist X bounds reset to data range because max <= min', {
          requestedXMin: hasManualXMin ? manualAxisLimits.xMin : rawXMin,
          requestedXMax: hasManualXMax ? manualAxisLimits.xMax : rawXMax,
          rawXMin,
          rawXMax
        });
      }
      xMin = rawXMin;
      xMax = rawXMax;
    }
    let manualYMax = Number.isFinite(manualAxisLimits.yMax) ? manualAxisLimits.yMax : null;
    if(controls.logY && manualYMax != null && manualYMax <= 0){
      if(drawDebugEnabled){
        histDebug('Debug: hist manual Y max ignored in log scale because value is not positive', {
          yMax: manualAxisLimits.yMax
        });
      }
      manualYMax = null;
    }
    const panelDisplayActive = isHistPanelDisplayActive(state.seriesLayout);
    const legendVisible = !panelDisplayActive && histLegendChecked(drawSession.state, seriesEntries.length);
    const drawableFrame = resolveHistDrawableFrame(plotEl);
    const baseWidth = Math.max(50, drawableFrame.width || 50);
    const H = Math.max(40, drawableFrame.height || 40);
    if(xMax === xMin || !Number.isFinite(xMax - xMin)){
      const basePad = Number.isFinite(xMin) ? Math.abs(xMin) : 0;
      let pad = basePad > 1 ? basePad * 0.05 : 1;
      if(!Number.isFinite(pad) || pad <= 0){
        pad = 1;
      }
      xMin = Number.isFinite(xMin) ? xMin - pad : -pad;
      xMax = Number.isFinite(xMax) ? xMax + pad : pad;
      if(xMax === xMin){
        xMin -= 0.5;
        xMax += 0.5;
      }
      histDebug('Debug: hist domain padded for identical values', {
        rawXMin,
        rawXMax,
        pad,
        adjustedMin: xMin,
        adjustedMax: xMax
      });
    }
    const fontInfo = chartStyle.prepareScaledFontSize({
      rawSize: controls.fontSize,
      width: drawableFrame.width,
      height: drawableFrame.height,
      zoomScale: 1,
      svgBox: state.svgBox,
      input: histFontSize
    });
    const fs=fontInfo.scaledPx;
    const styleScaleInfo=fontInfo.scaleInfo;
    const borderWidthRaw=Number(state.barBorderWidth)||0;
    const borderWidthPx=chartStyle.scaleStrokeWidth(borderWidthRaw, styleScaleInfo, { context: 'hist-border', min: 0 });
    const histFontStyles = exportFontStyles('hist', { tabId: drawSession?.tabId || null });
    const legendEntries = legendVisible
      ? seriesEntries.map((entry, index) => ({
          label: seriesEntries.length === 1 && bars?.legend ? bars.legend : entry.label,
          fill: getHistSeriesColor(entry.key, index),
          fillPattern: densityMode ? null : getHistSeriesFillPattern(entry.key),
          fillPatternColor: densityMode ? null : getHistSeriesPatternColor(entry.key),
          stroke: state.barBorder || HIST_DEFAULT_BORDER,
          strokeWidth: getHistSeriesBorderWidthPx(entry.key, styleScaleInfo),
          key: entry.key,
          editable: true
        }))
      : [];
    const legendLayout = legendVisible
      ? chartStyle.computeLegendLayout({
          entries: legendEntries,
          legendLayout: controls.legendLayout,
          fontStyles: histFontStyles,
          svgBox: state.svgBox,
          fontSize: fs,
          viewportHeight: drawableFrame.height,
          scaleInfo: styleScaleInfo,
          strokeWidth: borderWidthPx,
          textColor: chartStyle.TEXT_COLOR,
          swatchShape: 'rectangle',
          onSwatchClick: ({ entry, swatch, event, index }) => {
            if(!entry?.key || typeof Shared.openColorPicker !== 'function'){
              return;
            }
            event?.stopPropagation?.();
            const seriesKey = entry.key;
            let previousColor = getHistSeriesColor(seriesKey, Number.isInteger(index) ? index : 0);
            Shared.openColorPicker({
              anchor: swatch,
              color: previousColor,
              onInput(value){
                const nextValue = String(value || '').trim();
                if(!nextValue) return;
                setHistSeriesColor(seriesKey, nextValue);
                const root = state.svgBox || document;
                root.querySelectorAll(`#histSvg [data-series-key="${seriesKey}"]`).forEach(node => {
                  const role = String(node.getAttribute('data-series-role') || '').trim();
                  if(role === 'density-line'){
                    node.setAttribute('stroke', nextValue);
                  }else{
                    node.setAttribute('fill', nextValue);
                  }
                });
              },
              onChange(value){
                const nextValue = String(value || '').trim();
                if(!nextValue || nextValue === previousColor) return;
                recordHistChange(`hist:series-color:${seriesKey}`, previousColor, nextValue, committed => {
                  setHistSeriesColor(seriesKey, committed);
                  scheduleActiveHistDraw({ reason: `hist-series-color-undo:${seriesKey}`, renderImpact: 'paint' });
                });
                setHistSeriesColor(seriesKey, nextValue);
                previousColor = nextValue;
                scheduleActiveHistDraw({ reason: `hist-series-color-change:${seriesKey}`, renderImpact: 'paint' });
              }
            });
          }
      })
      : null;
    let W=baseWidth;
    if(!hasManualXMin || !hasManualXMax){
      let paddedXMin = xMin;
      let paddedXMax = xMax;
      fitSets.forEach(entry => {
        const densityInfo = computeHistDensitySeries(entry.values, {
          sampleCount: HIST_DEFAULT_DENSITY_SAMPLE_COUNT
        });
        if(!hasManualXMin && Number.isFinite(densityInfo.domainMin) && densityInfo.domainMin < paddedXMin){
          paddedXMin = densityInfo.domainMin;
        }
        if(!hasManualXMax && Number.isFinite(densityInfo.domainMax) && densityInfo.domainMax > paddedXMax){
          paddedXMax = densityInfo.domainMax;
        }
      });
      if(!hasManualXMin && Number.isFinite(paddedXMin) && paddedXMin < xMin){
        xMin = paddedXMin;
      }
      if(!hasManualXMax && Number.isFinite(paddedXMax) && paddedXMax > xMax){
        xMax = paddedXMax;
      }
      if(drawDebugEnabled){
        histDebug('Debug: hist automatic X bounds padded from density domains', { xMin, xMax });
      }
    }
    if(panelDisplayActive){
      const panelResult = await drawHistPanelLayout({
        drawOptions: options,
        bars, matrix, titles,
        plotEl,
        drawSession,
        seriesEntries,
        fitSets,
        controls,
        frequencySettings,
        plotMode,
        xMin,
        xMax,
        manualAxisLimits,
        drawableFrame,
        fontInfo,
        styleScaleInfo,
        includePdf,
        includeCdf,
        checkpoint,
        execution
      });
      if(!panelResult?.ok){
        return false;
      }
      projectHistLegendControl(drawSession, seriesEntries.length);
      const analysisPublished = publishHistAnalysisResults(
        fitSets,
        panelResult.frequencyModel,
        frequencySettings,
        alpha,
        viewContext,
        densityMode,
        drawSession,
        execution
      );
      if(!analysisPublished){ return false; }
      state.layout?.syncPanels?.({ skipSchedule: true });
      syncHistAutoDrawNoticeWidth('draw');
      histDebug('Debug: drawHistogram complete', {
        mode: plotMode,
        seriesCount: seriesEntries.length,
        seriesDisplay: HIST_SERIES_DISPLAY_PANELS,
        panelRows: panelResult.grid?.rows || 1,
        panelCols: panelResult.grid?.cols || 1
      });
      return true;
    }
    const axisTickTools = chartStyle.axisTicks || null;
    const requestedBins=Math.max(1,Math.floor(Number(controls.bins)||10));
    const logY=!!controls.logY;
    const storedManualIntervalX = getAxisTickInterval('x');
    const storedManualIntervalY = getAxisTickInterval('y');
    const manualIntervalX = bars ? null : storedManualIntervalX;
    const manualIntervalY = logY ? null : storedManualIntervalY;
    if(logY && storedManualIntervalY){
      histDebug('Debug: hist manual interval suppressed',{ axis: 'y', reason: 'log-scale', stored: storedManualIntervalY });
    }
    if(!histGraphHidden){
      plotEl.style.position='relative';
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('font-family', chartStyle.FONT_FAMILY);
    svg.setAttribute('data-hist-plot-mode', plotMode);
    svg.setAttribute('data-hist-series-display', HIST_SERIES_DISPLAY_OVERLAY);
    chartStyle.prepareSvg(svg, { scopeId: 'hist' });
    stampHistParameterObservables(svg);
    framePublication = Shared.framePublication.stage({
      container: plotEl,
      frame: svg,
      publishedId: 'histSvg',
      component: 'hist',
      tabId: execution?.tabId || drawSession?.tabId || options?.tabId || null,
      canCommit: () => execution?.isCurrent?.() !== false
        && (!drawSession || isHistSessionActiveForModuleState(drawSession))
    });
    const histNotationX = getAxisNotation('x');
    const histNotationY = getAxisNotation('y');
    const histAxisFormatOptionsX = { notation: histNotationX, maxDecimals: 2 };
    const histAxisFormatOptionsY = { notation: histNotationY, maxDecimals: 2, logScale: logY };
    let formatTickX = chartStyle.createAxisTickFormatter([], histAxisFormatOptionsX);
    let formatTickY = chartStyle.createAxisTickFormatter([], histAxisFormatOptionsY);
    const axisStrokeWidthBase = getAxisStrokeWidthBase();
    const axisStrokeWidth=chartStyle.scaleStrokeWidth(axisStrokeWidthBase, styleScaleInfo, { context: 'hist-axis', min: 0, exact: true });
    const axisStroke = getAxisColor();
    const gridStyleBase = getGridStyle(axisStrokeWidthBase);
    const gridStrokeStyle = Object.assign({}, gridStyleBase, {
      thickness: chartStyle.scaleStrokeWidth(gridStyleBase.thickness, styleScaleInfo, { context: 'hist-grid', min: 0 })
    });
    const gridStrokeAttrs = (gridControls && typeof gridControls.getStrokeAttributes === 'function')
      ? gridControls.getStrokeAttributes(gridStrokeStyle, { fallbackColor: DEFAULT_GRID_COLOR, fallbackThickness: axisStrokeWidth })
      : { stroke: DEFAULT_GRID_COLOR, 'stroke-width': axisStrokeWidth };
    histDebug('Debug: hist style scaling applied',{
      borderWidthRaw,
      borderWidthPx,
      axisStrokeWidth,
      axisStrokeWidthBase,
      axisStroke,
      styleScale: styleScaleInfo?.styleScale
    }); // Debug: histogram style scaling summary
    histDebug('Debug: hist font scaling applied',{
      input:controls.fontSize,
      fontSizePt:fontInfo.pt,
      baseFontPx:fontInfo.px,
      scaledFontPx:fs,
      scale:styleScaleInfo?.styleScale || styleScaleInfo?.scale,
      containerWidth:drawableFrame.width,
      containerHeight:drawableFrame.height
    });
    const axisMetrics=chartStyle.createAxisMetrics(fontInfo.px, styleScaleInfo, axisStrokeWidth);
    histDebug('Debug: hist axis metrics',axisMetrics);
    let xTickTarget=chartStyle.estimateTickCount(baseWidth,{axis:'x',fallback:6});
    let yTickTarget=chartStyle.estimateTickCount(H,{axis:'y',fallback:6});
    histDebug('Debug: hist initial tick targets',{xTickTarget,yTickTarget,width:W,height:H});
    const xTickMeasureFont = (chartStyle && typeof chartStyle.resolveScopedLabelMeasureFont === 'function')
      ? chartStyle.resolveScopedLabelMeasureFont({ styles: histFontStyles, role: 'xTick', fallbackPx: fs }).fontSpec
      : chartStyle.makeFont(fs);
    const yTickMeasureFont = (chartStyle && typeof chartStyle.resolveScopedLabelMeasureFont === 'function')
      ? chartStyle.resolveScopedLabelMeasureFont({ styles: histFontStyles, role: 'yTick', fallbackPx: fs }).fontSpec
      : chartStyle.makeFont(fs);
    const tickFont=yTickMeasureFont;
    const hasYTitle = String(state.yLabelText == null ? '' : state.yLabelText).trim().length > 0;
    const tickLen=axisMetrics.tickLength;
      const xMajorTickLength = getAxisMajorTickLength('x') ?? tickLen;
      const yMajorTickLength = getAxisMajorTickLength('y') ?? tickLen;
    const tickGap=axisMetrics.tickLabelGap;
    const legendWidth = legendVisible ? (legendLayout?.legendWidthForMargin || 0) : 0;
    const legendGapPx = legendVisible ? (legendLayout?.legendGapPx || 0) : 0;
    const legendRenderer = legendVisible && legendLayout?.renderer
      ? legendLayout.renderer
      : { entries: [], width: 0, height: 0, draw(){ return null; } };
    let cartesianMarginRequirements = chartStyle.computeCartesianMarginRequirements({
      fontSize: fs,
      legendWidth: 0,
      maxYLabelWidth: 0,
      hasYTitle,
      axisMetrics,
      xTickLabels: [],
      xTickMeasureFont
    });
    let margin = { ...cartesianMarginRequirements.baselineMargins };
    let requiredMargins = { ...cartesianMarginRequirements.requiredMargins };
    let plotW=Math.max(20,W-margin.left-margin.right);
    let plotH=Math.max(20,H-margin.top-margin.bottom);
    let bottomLayout=chartStyle.computeBottomLayout({
      labels:[],
      fontSize:fs,
      labelMeasureFont:xTickMeasureFont,
      plotWidth:plotW,
      baseBottom:margin.bottom,
      axisMetrics,
      preservePlotRail:true,
      manualLabelRotationAngleDeg:getXAxisTickLabelAngle(drawSession)
    });
    requiredMargins.bottom = Math.max(requiredMargins.bottom, bottomLayout.requiredBottom || margin.bottom);
    const buildXAxisScale = () => buildHistAxisScale({
      dataMin: xMin,
      dataMax: xMax,
      manualMin: hasManualXMin ? xMin : null,
      manualMax: hasManualXMax ? xMax : null,
      targetTickCount: xTickTarget
    });
    let xScale=buildXAxisScale();
    let yScale=buildHistAxisScale({ dataMin: 0, dataMax: 1, targetTickCount: yTickTarget, manualMin: 0 });
    let xTickLabels=[];
    let yTickLabels=[];
    let histogramSeries=[];
    let densitySeriesByKey=new Map();
    let categories = null;
    let binWidth=0;
    let frequencyModel=null;
    let bins=requestedBins;
    let yMin=0;
    let yMax=0;
    let yMinT=0;
    let yMaxT=0;
    let maxYLabelWidth = 0;
    for(let pass=0;pass<2;pass++){
      xScale=buildXAxisScale();
      if(densityMode){
        densitySeriesByKey=new Map();
        binWidth = 0;
        yMin = 0;
        yMax = 0;
        let minPositiveDensity = Infinity;
        fitSets.forEach(entry => {
          const densityInfo = computeHistDensitySeries(entry.values, {
            sampleCount: HIST_DEFAULT_DENSITY_SAMPLE_COUNT,
            minVal: xScale.min,
            maxVal: xScale.max
          });
          densitySeriesByKey.set(entry.key, densityInfo);
          if(Number.isFinite(densityInfo?.peak) && densityInfo.peak > yMax){
            yMax = densityInfo.peak;
          }
          if(Number.isFinite(densityInfo?.minPositive) && densityInfo.minPositive > 0 && densityInfo.minPositive < minPositiveDensity){
            minPositiveDensity = densityInfo.minPositive;
          }
        });
        if(logY){
          yMin = Number.isFinite(minPositiveDensity) ? Math.max(minPositiveDensity, 1e-9) : 1e-6;
          if(yMax <= 0){
            yMax = yMin * 10;
          }
        }
      }else{
        frequencyModel = buildHistFrequencyModel(fitSets, {
          min: xScale.min,
          max: xScale.max,
          countInputValue: requestedBins,
          settings: frequencySettings
        });
        if(!frequencyModel){
          frequencyModel = buildHistFrequencyModel(fitSets, {
            min: xScale.min,
            max: xScale.max,
            countInputValue: requestedBins,
            settings: {
              ...frequencySettings,
              binningMode: HIST_BINNING_MODE.count,
              createMode: HIST_FREQUENCY_CREATE_MODE.frequency,
              tabulateMode: HIST_FREQUENCY_TABULATE_MODE.count
            }
          });
        }
        if(!frequencyModel) return false;
        categories = histCategoryLayout(bars,frequencyModel,matrix,seriesEntries);
        binWidth = Number(frequencyModel?.binWidth) || ((xScale.max - xScale.min) / Math.max(requestedBins, 1)) || 1;
        bins = Math.max(1, Number(frequencyModel?.binCount) || requestedBins);
        histogramSeries = (categories || frequencyModel).series;
        if(categories) xScale = categories.scale;
        yMin = byRow && !logY ? Math.min(0,rawXMin) : 0;
        yMax = byRow ? Math.max(0,rawXMax) : frequencyModel.yMax;
        if(logY){
          const minPositive = !byRow && Number.isFinite(Number(frequencyModel?.minPositive))
            ? Number(frequencyModel.minPositive)
            : histogramSeries.reduce((min, entry) => {
              const localMin = entry.values.reduce((inner, val) => (val > 0 && val < inner ? val : inner), Infinity);
              return localMin < min ? localMin : min;
            }, Infinity);
          yMin = Number.isFinite(minPositive) ? Math.max(minPositive, 1e-3) : 0.1;
          if(yMax <= 0){
            yMax = yMin * 10;
          }
        }
      }
      if(yMax<=yMin){
        yMax = yMin + 1;
      }
      if(includePdf || includeCdf){
        const frequencySeriesByKey = new Map((frequencyModel?.series || []).map(entry => [entry.key, entry]));
        fitSets.forEach(entry => {
          if(!entry.fits.length){
            return;
          }
          const frequencySeries = frequencySeriesByKey.get(entry.key) || null;
          const inRangeCount = Math.max(1, Number(frequencySeries?.inRangeCount) || entry.values.length || 1);
          const metrics = computeOverlayMetrics(entry.fits, {
            xMin: xScale.min,
            xMax: xScale.max,
            binWidth,
            sampleCount: inRangeCount,
            includePdf,
            includeCdf,
            plotPixels: W,
            scaleMode: densityMode ? HIST_PLOT_MODE_DENSITY : HIST_PLOT_MODE_HISTOGRAM
          });
          const overlayMaxRaw = Math.max(metrics.pdfMax || 0, metrics.cdfMax || 0);
          const overlayMax = densityMode
            ? overlayMaxRaw
            : convertHistCountToDisplay(overlayMaxRaw, inRangeCount, frequencySettings);
          if(Number.isFinite(overlayMax) && overlayMax > yMax){
            yMax = overlayMax;
          }
        });
      }
      if(manualYMax != null){
        if(manualYMax > yMin){
          yMax = manualYMax;
        }else if(drawDebugEnabled){
          histDebug('Debug: hist manual Y max ignored because value is not above axis minimum', {
            yMax: manualYMax,
            yMin,
            logY
          });
        }
      }
      yMinT=logY?Math.log10(yMin):yMin;
      yMaxT=logY?Math.log10(yMax):yMax;
      yScale=buildHistAxisScale({ dataMin: yMinT, dataMax: yMaxT, autoRangeHint: bars && !logY ? state.axisSettings.y.autoRangeHint : null, targetTickCount: yTickTarget, manualMin: logY ? Math.log10(yMin) : yMin, manualMax: Number.isFinite(manualYMax) && manualYMax > yMin ? yMaxT : null });
      if(logY && axisTickTools?.applyLogTicks){
        axisTickTools.applyLogTicks(yScale, {
          manualMin: null,
          manualMax: Number.isFinite(manualYMax) && manualYMax > yMin ? yMaxT : null,
          fallbackMin: yMinT,
          fallbackMax: yMaxT
        });
      }
      histDebug('Debug: hist axis auto range',{ yMin, yMax, logY });
      if(Number.isFinite(manualIntervalX) && manualIntervalX > 0){
        const manualX = buildManualTicks(
          Number.isFinite(xScale.min) ? xScale.min : xMin,
          Number.isFinite(xScale.max) ? xScale.max : xMax,
          manualIntervalX
        );
        if(manualX){
          xScale.min = manualX.min;
          xScale.max = manualX.max;
          xScale.ticks = manualX.ticks;
          xScale.step = manualIntervalX;
          histDebug('Debug: hist manual interval applied',{ axis: 'x', interval: manualIntervalX, tickCount: manualX.ticks.length });
        }
      }
      if(!logY && Number.isFinite(manualIntervalY) && manualIntervalY > 0){
        const manualY = buildManualTicks(
          Number.isFinite(yScale.min) ? yScale.min : yMinT,
          Number.isFinite(yScale.max) ? yScale.max : yMaxT,
          manualIntervalY
        );
        if(manualY){
          yScale.min = manualY.min;
          yScale.max = manualY.max;
          yScale.ticks = manualY.ticks;
          yScale.step = manualIntervalY;
          histDebug('Debug: hist manual interval applied',{ axis: 'y', interval: manualIntervalY, tickCount: manualY.ticks.length });
        }
      }
      formatTickX = histTickFormatter(xScale,categories,histAxisFormatOptionsX);
      formatTickY = chartStyle.createAxisTickFormatter(
        yScale.ticks.map(t => logY ? Math.pow(10, t) : t),
        histAxisFormatOptionsY
      );
      xTickLabels=xScale.ticks.map(t=>formatTickX(t));
      yTickLabels=yScale.ticks.map(t=>formatTickY(logY?Math.pow(10,t):t));
      const yLabelWidths=yTickLabels.map(lbl=>chartStyle.measureText(lbl,tickFont));
      maxYLabelWidth=Math.max(...yLabelWidths,0);
      cartesianMarginRequirements=chartStyle.computeCartesianMarginRequirements({
        fontSize:fs,
        legendWidth:0,
        maxYLabelWidth,
        hasYTitle,
        axisMetrics,
        xTickLabels,
        xTickMeasureFont
      });
      margin={ ...cartesianMarginRequirements.baselineMargins };
      requiredMargins={ ...cartesianMarginRequirements.requiredMargins };
      plotW=Math.max(20,W-margin.left-margin.right);
      plotH=Math.max(20,H-margin.top-margin.bottom);
      bottomLayout=chartStyle.computeBottomLayout({
        labels:xTickLabels,
        fontSize:fs,
        labelMeasureFont:xTickMeasureFont,
        plotWidth:plotW,
        baseBottom:margin.bottom,
        axisMetrics,
        preservePlotRail:true,
        manualLabelRotationAngleDeg:getXAxisTickLabelAngle(drawSession)
      });
      requiredMargins.bottom=Math.max(requiredMargins.bottom,bottomLayout.requiredBottom || margin.bottom);
      const refinedX=chartStyle.estimateTickCount(plotW,{axis:'x',fallback:xTickTarget});
      const refinedY=chartStyle.estimateTickCount(plotH,{axis:'y',fallback:yTickTarget});
      histDebug('Debug: hist tick target evaluation',{pass,plotW,plotH,xTickTarget,refinedX,yTickTarget,refinedY,maxYLabelWidth,bins,binWidth});
      if(!(await checkpoint())){ return false; }
      if(refinedX===xTickTarget && refinedY===yTickTarget){
        break;
      }
      xTickTarget=refinedX;
      yTickTarget=refinedY;
    }
    const histLayoutOwner = {
      tabId: execution?.tabId || drawSession?.tabId || options?.tabId || null,
      component: 'hist',
      generation: Number(execution?.owner?.sessionGeneration) || null
    };
    const histAspectData = state.svgBox?.dataset || {};
    const histLayoutFontStyles = exportFontStyles('hist', { tabId: histLayoutOwner.tabId }) || null;
    const histLayoutTitleBlocks = {
      graphTitle: chartStyle.resolveTitleBlockLayout({ text: titles.title, role: 'graphTitle', styles: histLayoutFontStyles, fallbackPx: fs }),
      xTitle: chartStyle.resolveTitleBlockLayout({
        text: titles.x,
        role: 'xTitle', styles: histLayoutFontStyles, fallbackPx: fs
      }),
      yTitle: chartStyle.resolveTitleBlockLayout({ text: titles.y, role: 'yTitle', styles: histLayoutFontStyles, fallbackPx: fs })
    };
    const histCartesianTransaction = histAspectData.resizerAspectLocked === 'true'
      ? state.svgBox?.__sharedResizableBoxApi?.getCartesianLayoutTransaction?.({ resizePhase: options?.resizePhase })
      : null;
    const lockedHistGeometry = histAspectData.resizerAspectLocked === 'true'
      ? Shared.cartesianLayout?.resolveLockedRenderGeometry?.({
          userFrame: { width: W, height: H },
          transaction: histCartesianTransaction
        })
      : null;
    if(lockedHistGeometry?.valid === true){
      margin = { ...lockedHistGeometry.margins };
      plotW = lockedHistGeometry.plotRect.width;
      plotH = lockedHistGeometry.plotRect.height;
    }
    let histCartesianPlan = Shared.cartesianLayout?.planCartesianLayout?.({
      owner: histLayoutOwner,
      userFrame: { width: W, height: H },
      baselineMargins: margin,
      requiredMargins,
      titleBlocks: histLayoutTitleBlocks,
      auxiliaryReserves: [],
      externalExtensions: { right: legendWidth },
      orientation: 'normal',
      lock: {
        enabled: histAspectData.resizerAspectLocked === 'true',
        targetRatio: Number(histAspectData.resizerCartesianPlotRatio) || null,
        drive: histAspectData.resizerLastAxis === 'x' ? 'width' : (histAspectData.resizerLastAxis === 'y' ? 'height' : 'both')
      },
      minimumPlot: { width: 20, height: 20 },
      rounding: { mode: 'none', precision: 6 }
    }) || null;
    // The saved Prism axis length is geometry, not a data-axis range. Reuse
    // the exact same shared frame solver as Line/Scatter, owner-scoped.
    const nativeAxisTarget = state.axisSettings?.prismAxisTargetPx;
    if(nativeAxisTarget && histCartesianPlan){
      const fitStatus = Shared.cartesianLayout?.applyAxisLengthTarget?.({
        plan: histCartesianPlan,
        target: nativeAxisTarget,
        frame: drawableFrame,
        svgBox: state.svgBox,
        reason: 'hist-prism-axis-length-import',
        owner: histLayoutOwner
      });
      if(fitStatus === 'invalid') state.axisSettings.prismAxisTargetPx = null;
      if(fitStatus === 'applied'){
        scheduleHistOwnerDraw({ session: drawSession, tabId: drawSession?.tabId }, {
          force: true, silentOverlay: true, reason: 'hist-prism-axis-length-followup',
          skipThresholdEvaluation: true, renderImpact: 'layout'
        });
        return false;
      }
    }
    if(histCartesianPlan){
      margin = {
        left: histCartesianPlan.plotRect.x,
        top: histCartesianPlan.plotRect.y,
        right: W - histCartesianPlan.plotRect.x - histCartesianPlan.plotRect.width,
        bottom: H - histCartesianPlan.plotRect.y - histCartesianPlan.plotRect.height
      };
      plotW = histCartesianPlan.plotRect.width;
      plotH = histCartesianPlan.plotRect.height;
    }
    const histTitleShiftX = histCartesianPlan?.plotTranslation?.x || 0;
    const histTitleShiftY = histCartesianPlan?.plotTranslation?.y || 0;
    const multilineSettleSides = Shared.cartesianLayout?.resolveMultilineTitleOverflowSides?.(histLayoutTitleBlocks, 'normal') || [];
    const histContentViewport = chartStyle.stageGraphContentViewport({
      svgBox: state.svgBox,
      plot: plotEl,
      svg,
      baseWidth: W,
      baseHeight: H,
      rightWidth: histCartesianPlan?.contentEnvelope?.extensionRight || legendWidth,
      leftWidth: histCartesianPlan?.contentEnvelope?.extensionLeft || 0,
      topHeight: histCartesianPlan?.contentEnvelope?.extensionTop || 0,
      bottomHeight: histCartesianPlan?.contentEnvelope?.extensionBottom || 0,
      legendWidth,
      refineContentBounds: multilineSettleSides.length > 0,
      settleContentBounds: multilineSettleSides.length > 0,
      settleContentBoundsSides: multilineSettleSides
    });
    histDebug('Debug: hist layout',{margin,requiredMargins,plotW,plotH,rotate:bottomLayout.shouldRotate,xTickTarget,yTickTarget,binWidth,envelope:histCartesianPlan?.contentEnvelope || null});
    const showGrid=!!controls.showGrid;
    const axisPresentation = Shared.cartesianAxisPresentation.fromControls(controls);
    histDebug('Debug: hist frame style', { frameStyle: axisPresentation.frameStyle });
    const x2px=v=>margin.left+plotW*(v-xScale.min)/(xScale.max-xScale.min);
    const y2px=v=>margin.top+plotH*(1-(v-yScale.min)/(yScale.max-yScale.min));
    let axisDrawingRole = null;
    let axisRoles = null;
    function add(tag,attrs,parent){const el=document.createElementNS(NS,tag); for(const[k,v] of Object.entries(attrs)){ if(v !== null && v !== undefined){ el.setAttribute(k,String(v)); } } (parent || (axisDrawingRole && axisRoles?.[axisDrawingRole]) || svg).appendChild(el); return el;}
      if(showGrid){
        const gridSegments = yScale.ticks.map(t=>{
          const y=y2px(t);
          return { x1:margin.left, y1:y, x2:margin.left+plotW, y2:y };
        });
        const gridPathData = svgGeometry.buildCompoundLinePath(gridSegments);
        if(gridPathData){
          add('path', Object.assign({
            d:gridPathData,
            fill:'none',
            'data-grid-control':'1',
            'data-hist-grid-segment-count':gridSegments.length
          }, gridStrokeAttrs));
        }
        histDebug('Debug: hist grid stroke scaled',{horizontal:yScale.ticks.length,gridStrokeStyle});
      }
    // Paint order matches Box: grid, then data marks, then axes, labels and legend.
    const dataLayer = add('g', { 'data-layer': 'hist-data' });
    const xFrameSpan=chartStyle.axisTicks?.resolveFrameSpan?.(xScale,x2px)||null;
    const yFrameSpan=chartStyle.axisTicks?.resolveFrameSpan?.(yScale,y2px)||null;
    let axisXStart=xFrameSpan?xFrameSpan.start:margin.left;
    let axisXEnd=xFrameSpan?xFrameSpan.end:margin.left+plotW;
    let axisYStart=yFrameSpan?yFrameSpan.start:margin.top;
    let axisYEnd=yFrameSpan?yFrameSpan.end:margin.top+plotH;
    if(axisXStart===axisXEnd){axisXStart=margin.left;axisXEnd=margin.left+plotW;}
    if(axisYStart===axisYEnd){axisYStart=margin.top;axisYEnd=margin.top+plotH;}
    histDebug('Debug: hist axis span',{axisXStart,axisXEnd,axisYStart,axisYEnd});
    const minorTickStyle = chartStyle.resolveMinorTickStyle({ tickLength: tickLen, strokeWidth: axisStrokeWidth });
    const minorSubdivisionsX = chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings('x', drawSession)?.minorTickSubdivisions);
    const minorSubdivisionsY = chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings('y', drawSession)?.minorTickSubdivisions);
    const minorTicksX = !bars && (getOwnedMinorTickSettings('x', drawSession)?.minorTicks === true)
      ? chartStyle.computeMinorTickPositions({
          axisLengthPx: plotW,
          majorTicks: xScale.ticks,
          min: Number.isFinite(xScale.min) ? xScale.min : xMin,
          max: Number.isFinite(xScale.max) ? xScale.max : xMax,
          scale: 'linear',
          majorStep: xScale.step,
          extent: getOwnedMinorTickSettings('x', drawSession)?.minorTickExtent,
          subdivisions: minorSubdivisionsX,
          spacing: getOwnedMinorTickSettings('x', drawSession)?.minorTickSpacing,
          notation: getOwnedMinorTickSettings('x', drawSession)?.notation
        })
      : [];
    const minorTicksY = (getOwnedMinorTickSettings('y', drawSession)?.minorTicks === true)
      ? chartStyle.computeMinorTickPositions({
          axisLengthPx: plotH,
          majorTicks: yScale.ticks,
          min: Number.isFinite(yScale.min) ? yScale.min : yMinT,
          max: Number.isFinite(yScale.max) ? yScale.max : yMaxT,
          scale: logY ? 'log' : 'linear',
          domainMin: logY ? yMin : null,
          domainMax: logY ? yMax : null,
          logBase: 10,
          majorStep: yScale.step,
          extent: getOwnedMinorTickSettings('y', drawSession)?.minorTickExtent,
          subdivisions: minorSubdivisionsY,
          spacing: getOwnedMinorTickSettings('y', drawSession)?.minorTickSpacing,
          notation: getOwnedMinorTickSettings('y', drawSession)?.notation
        })
      : [];
      const axisControlConfig = axis => buildHistAxisControlConfig(axis, drawSession, {
        effectiveTickInterval: axis === 'x' ? xScale.step : yScale.step,
        logY
      });
      const axisPlan = Shared.cartesianAxisPresentation.plan(axisPresentation, {
        plotRect: { x: margin.left, y: margin.top, width: plotW, height: plotH },
        xTicks: xScale.ticks.map(x2px), yTicks: yScale.ticks.map(y2px),
        xUnitPx: Shared.cartesianAxisPresentation.linearUnitPixels(xScale,plotW),
        yUnitPx: !logY ? Shared.cartesianAxisPresentation.linearUnitPixels(yScale,plotH) : null,
        xMinorTicks: minorTicksX.map(x2px), yMinorTicks: minorTicksY.map(y2px),
        xMinorTickLength: minorTickStyle.length, yMinorTickLength: minorTickStyle.length,
        xTickLength: xMajorTickLength, yTickLength: yMajorTickLength
      });
      axisRoles = Shared.cartesianAxisPresentation.createRoleGroups(svg, axisPresentation, { gap: axisPlan?.offsets.x });
      Shared.cartesianAxisPresentation.paint(axisPlan, { parent: svg, stroke: axisStroke, strokeWidth: axisStrokeWidth });
      axisDrawingRole = 'x';
      const xAxisLine = add('line',{x1:axisXStart,y1:margin.top+plotH,x2:axisXEnd,y2:margin.top+plotH,stroke:axisStroke,'stroke-linecap':'square','stroke-width':axisStrokeWidth});
      if(axisControls && typeof axisControls.registerAxisElement === 'function'){
        if(axisRoles.visible.x) axisControls.registerAxisElement(xAxisLine, axisControlConfig('x'));
      }
      axisDrawingRole = 'y';
      const yAxisLine = add('line',{x1:margin.left,y1:axisYStart,x2:margin.left,y2:axisYEnd,stroke:axisStroke,'stroke-linecap':'square','stroke-width':axisStrokeWidth});
      if(axisControls && typeof axisControls.registerAxisElement === 'function'){
        if(axisRoles.visible.y) axisControls.registerAxisElement(yAxisLine, axisControlConfig('y'));
      }
      histDebug('Debug: hist axes stroke scaled',{ axisStrokeWidth, axisStrokeWidthBase, axisStroke });
    axisDrawingRole = 'x';
    const xTickNodes=[];
      let xTickFontCount=0;
      if(minorTicksX.length){
        minorTicksX.forEach(value => {
          const x = x2px(value);
          add('line',{
            x1: x,
            y1: margin.top + plotH,
            x2: x,
            y2: margin.top + plotH + (axisPresentation.frameStyle === 'inward' ? -minorTickStyle.length : minorTickStyle.length),
            stroke: axisStroke,
            'stroke-width': minorTickStyle.strokeWidth,
            'stroke-linecap': minorTickStyle.strokeLinecap,
            opacity: minorTickStyle.opacity,
            'data-axis-minor-tick': 'x',
            'data-hist-axis-minor-target': '1'
          });
        });
      }
      xScale.ticks.forEach((t,i)=>{
        const x=x2px(t);
        add('line',{x1:x,y1:margin.top+plotH,x2:x,y2:margin.top+plotH+(axisPresentation.frameStyle === 'inward' ? -xMajorTickLength : xMajorTickLength),stroke:axisStroke,'stroke-width':axisStrokeWidth,'data-hist-axis-style-target':'1'});
        const extra = Shared.computeAxisLabelYOffset ? Shared.computeAxisLabelYOffset(fs, xMajorTickLength, tickGap) : 0;
        const txt=add('text',{x,y:margin.top+plotH+xMajorTickLength+tickGap+extra,'font-size':fs,'text-anchor':'middle',fill:chartStyle.TEXT_COLOR});
        chartStyle.setSvgMathText(txt, formatTickX(t));
        Shared.applyTextBaseline && Shared.applyTextBaseline(txt,'hanging',fs);
        markFontEditable(txt,'xTick');
        xTickFontCount+=1;
        xTickNodes.push(txt);
      });
    chartStyle.applyLabelOrientation(xTickNodes, chartStyle.resolveXAxisLabelOrientation(bottomLayout, getXAxisTickLabelAngle(drawSession)));
      axisDrawingRole = 'y';
      let yTickFontCount=0;
      if(minorTicksY.length){
        minorTicksY.forEach(value => {
          const y = y2px(value);
          add('line',{
            x1: margin.left + (axisPresentation.frameStyle === 'inward' ? minorTickStyle.length : -minorTickStyle.length),
            y1: y,
            x2: margin.left,
            y2: y,
            stroke: axisStroke,
            'stroke-width': minorTickStyle.strokeWidth,
            'stroke-linecap': minorTickStyle.strokeLinecap,
            opacity: minorTickStyle.opacity,
            'data-axis-minor-tick': 'y',
            'data-hist-axis-minor-target': '1'
          });
        });
      }
      yScale.ticks.forEach((t,i)=>{
        const y=y2px(t);
        add('line',{x1:margin.left+(axisPresentation.frameStyle === 'inward' ? yMajorTickLength : -yMajorTickLength),y1:y,x2:margin.left,y2:y,stroke:axisStroke,'stroke-width':axisStrokeWidth,'data-hist-axis-style-target':'1'});
        const txt=add('text',{x:margin.left-(yMajorTickLength+tickGap),y,'font-size':fs,'text-anchor':'end','dominant-baseline':'middle',fill:chartStyle.TEXT_COLOR});
        chartStyle.setSvgMathText(txt, formatTickY(logY?Math.pow(10,t):t));
        markFontEditable(txt,'yTick');
        yTickFontCount+=1;
      });
    axisDrawingRole = null;
    histDebug('Debug: hist font tick binding',{ xTickFontCount, yTickFontCount }); // Debug: tick font binding counts
    histDebug('Debug: hist ticks stroke scaled',{xTickCount:xScale.ticks.length,yTickCount:yScale.ticks.length,axisStrokeWidth});
    const borderColor=state.barBorder || HIST_DEFAULT_BORDER;
    if(densityMode){
      const baselineDomain = logY ? yScale.min : 0;
      const baselineValue = logY ? Math.pow(10, baselineDomain) : baselineDomain;
      fitSets.forEach((entry, seriesIndex) => {
        const densityInfo = densitySeriesByKey.get(entry.key);
        const positions = Array.isArray(densityInfo?.positions) ? densityInfo.positions : [];
        const densities = Array.isArray(densityInfo?.densities) ? densityInfo.densities : [];
        const points = [];
        for(let index = 0; index < positions.length; index += 1){
          const x = positions[index];
          const density = densities[index];
          if(!Number.isFinite(x) || !Number.isFinite(density) || density < 0){
            continue;
          }
          const yDomain = logY ? Math.log10(Math.max(density, baselineValue)) : density;
          points.push([x2px(x), y2px(yDomain)]);
        }
        if(points.length < 2){
          return;
        }
        const fill = getHistSeriesColor(entry.key, seriesIndex);
        const densityFillOpacity = getHistTraceOpacity(
          entry.key,
          seriesEntries.length > 1 ? HIST_DEFAULT_DENSITY_FILL_OPACITY : 0.24
        );
        const areaPath = [`M ${points[0][0]} ${y2px(baselineDomain)}`]
          .concat(points.map(point => `L ${point[0]} ${point[1]}`))
          .concat([`L ${points[points.length - 1][0]} ${y2px(baselineDomain)}`, 'Z'])
          .join(' ');
        const area = add('path',{
          d: areaPath,
          fill,
          'fill-opacity': densityFillOpacity,
          stroke: 'none',
          'class': 'hist-bar hist-density-shape',
          'data-hist-bar': '1',
          'data-series-key': entry.key,
          'data-series': entry.label,
          'data-series-role': 'density-area'
        }, dataLayer);
        const densityNodes = [area];
        const entryBorderWidthPx = getHistSeriesBorderWidthPx(entry.key, styleScaleInfo);
        if(entryBorderWidthPx > 0){
          const lineColor = getHistDensityLineColor(entry.key, seriesIndex, fill);
          densityNodes.push(add('path',{
            d: points.map((point, pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${point[0]} ${point[1]}`).join(' '),
            fill: 'none',
            stroke: lineColor,
            'stroke-width': entryBorderWidthPx,
            'stroke-opacity': getHistTraceOpacity(entry.key, 1),
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
            'class': 'hist-bar hist-density-line',
            'data-hist-bar': '1',
            'data-series-key': entry.key,
            'data-series': entry.label,
            'data-series-role': 'density-line'
          }, dataLayer));
        }
        densityNodes.forEach(node => {
          node.style.cursor='pointer';
          node.addEventListener('click', evt=>{
            evt.stopPropagation();
            showHistBarFormatControls(evt.currentTarget);
          });
        });
      });
    }else{
      histogramSeries.forEach((entry, seriesIndex) => {
        const fill = getHistSeriesColor(entry.key, seriesIndex);
        const configuredTraceOpacity = getHistConfiguredTraceOpacity(entry.key);
        const traceOpacity = configuredTraceOpacity
          ?? (seriesEntries.length > 1 ? HIST_DEFAULT_MULTI_SERIES_TRACE_OPACITY : 1);
        const fillOpacity = configuredTraceOpacity == null && seriesEntries.length === 1 ? 0.72 : 1;
        const entryBorderWidthPx = getHistSeriesBorderWidthPx(entry.key, styleScaleInfo);
        const barGeometries = histBarGeometry(entry.values, frequencyModel.edges, categories,
          x2px, y2px, logY, yMin, entryBorderWidthPx, margin.top + plotH);
        const fillPath = buildHistBarFillPath(barGeometries);
        if(!fillPath){
          return;
        }
        const traceGroup = add('g',{
          opacity: traceOpacity,
          'class': 'hist-trace',
          'data-series-key': entry.key,
          'data-series': entry.label,
          'data-series-role': 'hist-trace'
        }, dataLayer);
        const fillShape=add('path',{
          d:fillPath,
          fill,
          'fill-opacity': fillOpacity,
          stroke: 'none',
          'class':'hist-bar hist-trace-fill',
          'data-hist-bar':'1',
          'data-series-key': entry.key,
          'data-series': entry.label,
          'data-series-role': 'hist-fill'
        }, traceGroup);
        fillShape.style.cursor='pointer';
        fillShape.addEventListener('click', evt=>{
          evt.stopPropagation();
          showHistBarFormatControls(evt.currentTarget);
        });
        let borderShape = null;
        if(entryBorderWidthPx > 0){
          const borderPath = buildHistBarBorderPath(barGeometries);
          if(borderPath){
            borderShape = add('path',{
              d: borderPath,
              fill: 'none',
              stroke: borderColor,
              'stroke-width': entryBorderWidthPx,
              'stroke-linecap': 'butt',
              'stroke-linejoin': 'miter',
              'stroke-miterlimit': 2,
              'shape-rendering': 'geometricPrecision',
              'class': 'hist-trace-border',
              'data-series-key': entry.key,
              'data-series': entry.label,
              'data-series-role': 'hist-border'
            }, traceGroup);
            borderShape.style.cursor='pointer';
            borderShape.addEventListener('click', evt=>{
              evt.stopPropagation();
              showHistBarFormatControls(evt.currentTarget);
            });
          }
        }
        Shared.fillPatterns?.apply(svg,fillShape,getHistSeriesFillPattern(entry.key),{color:getHistSeriesPatternColor(entry.key),border:borderShape});
      });
    }
    if((includePdf || includeCdf) && fitSets.some(entry => entry.fits.length)){
      const overlayGroup = add('g',{ 'class':'hist-overlay-group' }, dataLayer);
      const effectiveBinWidth = densityMode ? ((xScale.max - xScale.min) || 1) : (binWidth || ((xScale.max - xScale.min) || 1));
      const sampleSteps = Math.min(240, Math.max(32, Math.round(plotW)));
      const yLowerBound = densityMode ? yMin : Math.max(0, yMin);
      const logLowerBound = logY ? Math.max(yLowerBound, 1e-6) : yLowerBound;
      const frequencySeriesByKey = new Map((frequencyModel?.series || []).map(entry => [entry.key, entry]));
      const toDomainY = value => {
        if(logY){
          const safe = Math.max(value, logLowerBound);
          return Math.log10(safe);
        }
        return Math.max(value, yLowerBound);
      };
      fitSets.forEach((entry, seriesIndex)=>{
        entry.fits.forEach((fit, fitIndex)=>{
          if(!fit || fit.valid === false){ return; }
          const strokeColor = seriesEntries.length > 1
            ? getHistSeriesColor(entry.key, seriesIndex)
            : (fit.color || DEFAULT_DISTRIBUTION_COLORS[fitIndex % DEFAULT_DISTRIBUTION_COLORS.length]);
          const strokeWidth = Number.isFinite(Number(fit.strokeWidth)) ? Number(fit.strokeWidth) : Math.max(axisStrokeWidth * 0.9, axisStrokeWidth / 2, 1);
          const strokePattern = sanitizeHistOverlayPattern(fit.pattern || 'solid');
          const strokeOpacity = Number.isFinite(Number(fit.alpha)) ? fit.alpha : (seriesEntries.length > 1 ? 0.85 : 1);
          const frequencySeries = frequencySeriesByKey.get(entry.key) || null;
          const inRangeCount = Math.max(1, Number(frequencySeries?.inRangeCount) || entry.values.length || 1);
          if(includePdf && typeof fit.pdf === 'function' && effectiveBinWidth > 0){
            const parts=[];
            for(let step=0;step<sampleSteps;step++){
              const t=sampleSteps===1?0:step/(sampleSteps-1);
              const x=xScale.min+(xScale.max-xScale.min)*t;
              const density=fit.pdf(x);
              if(!Number.isFinite(density) || density<0){ continue; }
              const expectedRaw = densityMode ? density : density * inRangeCount * effectiveBinWidth;
              const expected = densityMode
                ? expectedRaw
                : convertHistCountToDisplay(expectedRaw, inRangeCount, frequencySettings);
              const yDomain=toDomainY(expected);
              parts.push(`${parts.length===0?'M':'L'} ${x2px(x)} ${y2px(yDomain)}`);
            }
            if(parts.length>1){
              const p = add('path',{
                d:parts.join(' '),
                fill:'none',
                stroke:strokeColor,
                'stroke-width':strokeWidth,
                'stroke-opacity': strokeOpacity,
                'stroke-dasharray': histOverlayPatternToDasharray(strokePattern) || null,
                'stroke-linejoin':'round',
                'stroke-linecap':'round',
                'data-dist':fit.key || fit.label,
                'data-overlay-type':'pdf',
                'data-series-key': entry.key,
                'data-series': entry.label,
                'pointer-events':'stroke',
                'class':'hist-overlay hist-overlay--pdf'
              }, overlayGroup);
              try{ p.style.cursor='pointer'; p.style.pointerEvents = p.style.pointerEvents || 'stroke'; p.addEventListener('click', evt=>{ try{ evt.stopPropagation(); }catch(e){} showHistOverlayFormatControls(evt.currentTarget); }); }catch(e){}
            }
          }
          if(includeCdf && typeof fit.cdf === 'function'){
            const parts=[];
            for(let step=0;step<sampleSteps;step++){
              const t=sampleSteps===1?0:step/(sampleSteps-1);
              const x=xScale.min+(xScale.max-xScale.min)*t;
              const cumulative=clampUnit(fit.cdf(x));
              const expectedRaw = cumulative * inRangeCount;
              const expected = convertHistCountToDisplay(expectedRaw, inRangeCount, frequencySettings);
              const yDomain=toDomainY(expected);
              parts.push(`${parts.length===0?'M':'L'} ${x2px(x)} ${y2px(yDomain)}`);
            }
            if(parts.length>1){
              const p = add('path',{
                d:parts.join(' '),
                fill:'none',
                stroke:strokeColor,
                'stroke-width':strokeWidth,
                'stroke-opacity': strokeOpacity,
                'stroke-dasharray': histOverlayPatternToDasharray(strokePattern) || null,
                'stroke-linejoin':'round',
                'stroke-linecap':'round',
                'data-dist':fit.key || fit.label,
                'data-overlay-type':'cdf',
                'data-series-key': entry.key,
                'data-series': entry.label,
                'pointer-events':'stroke',
                'class':'hist-overlay hist-overlay--cdf'
              }, overlayGroup);
              try{ p.style.cursor='pointer'; p.style.pointerEvents = p.style.pointerEvents || 'stroke'; p.addEventListener('click', evt=>{ try{ evt.stopPropagation(); }catch(e){} showHistOverlayFormatControls(evt.currentTarget); }); }catch(e){}
            }
          }
        });
      });
      if(!overlayGroup.hasChildNodes()){
        dataLayer.removeChild(overlayGroup);
      }
    }
    const xAxisBase=margin.top+plotH;
    const resolveLabelPosition = (saved, defaults, spanX, spanY) => {
      if(saved?.relX !== undefined && saved?.relY !== undefined){
        return { x: defaults.originX + saved.relX * spanX, y: defaults.originY + saved.relY * spanY };
      }
      if(saved?.x !== undefined && saved?.y !== undefined){
        return { x: saved.x, y: saved.y };
      }
      return { x: defaults.x, y: defaults.y };
    };
    const xLabelPos = resolveLabelPosition(state.labelPositions?.xLabel, { x: margin.left+plotW/2, y: xAxisBase+bottomLayout.titleOffset, originX: margin.left, originY: xAxisBase }, plotW, plotH + margin.top);
    const xText=add('text',{x: xLabelPos.x, y: xLabelPos.y,'text-anchor':'middle','font-size':fs,fill:chartStyle.TEXT_COLOR});
    xText.textContent=titles.x;
    Shared.cartesianAxisPresentation?.positionTitle?.(xText, 'xLabel', state.labelPositions?.xLabel, { x: margin.left, y: margin.top, width: plotW, height: plotH }, axisStrokeWidth);
    markFontEditable(xText,'xTitle','xTitle');
    if(!bars && automaticX && seriesEntries.length === 1){
      xText.dataset.histSourceColumnIndex = String(seriesEntries[0].colIndex);
    }
    bindHistInlineTextInteraction(xText, drawSession, 'x');
    if(typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(xText, svg, {
        positionKey: 'xLabel',
        positionMetrics: {
          xOrigin: margin.left,
          xScale: Math.max(plotW, 1),
          yOrigin: xAxisBase,
          yScale: Math.max(plotH + margin.top, 1)
        },
        onDragEnd: pos => {
          patchHistLabelPosition(drawSession, 'xLabel', {
            x: pos.x,
            y: pos.y,
            relX: (pos.x - margin.left) / Math.max(plotW, 1),
            relY: (pos.y - xAxisBase) / Math.max(plotH + margin.top, 1)
          }, { reason: 'hist-x-label-position' });
        }
      });
    }
    const yLabelOffsetSpan = (maxYLabelWidth + yMajorTickLength + tickGap + axisMetrics.axisTitleGap + fs * 0.5);
    const yLabelPos = resolveLabelPosition(state.labelPositions?.yLabel, { x: margin.left - yLabelOffsetSpan - histTitleShiftX, y: margin.top+plotH/2, originX: margin.left - histTitleShiftX, originY: margin.top }, yLabelOffsetSpan, plotH);
    const yText=add('text',{x:yLabelPos.x,y:yLabelPos.y,'dominant-baseline':'middle',transform:`rotate(-90 ${yLabelPos.x} ${yLabelPos.y})`,'text-anchor':'middle','font-size':fs,fill:chartStyle.TEXT_COLOR});
    yText.textContent=titles.y;
    Shared.cartesianAxisPresentation?.positionTitle?.(yText, 'yLabel', state.labelPositions?.yLabel, { x: margin.left, y: margin.top, width: plotW, height: plotH }, axisStrokeWidth);
    markFontEditable(yText,'yTitle','yTitle');
    bindHistInlineTextInteraction(yText, drawSession, 'y');
    if(typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(yText, svg, {
        positionKey: 'yLabel',
        positionMetrics: {
          xOrigin: margin.left - histTitleShiftX,
          xScale: Math.max(yLabelOffsetSpan, 1),
          yOrigin: margin.top,
          yScale: Math.max(plotH, 1)
        },
        onDragEnd: pos => {
          patchHistLabelPosition(drawSession, 'yLabel', {
            x: pos.x,
            y: pos.y,
            relX: (pos.x - margin.left + histTitleShiftX) / Math.max(yLabelOffsetSpan, 1),
            relY: (pos.y - margin.top) / Math.max(plotH, 1)
          }, { reason: 'hist-y-label-position' });
        }
      });
    }
    const titlePos = resolveLabelPosition(state.labelPositions?.title, { x: margin.left+plotW/2, y: (margin.top - histTitleShiftY) / 2, originX: margin.left, originY: margin.top - histTitleShiftY }, plotW, plotH);
    const titleText=add('text',{x: titlePos.x, y: titlePos.y,'text-anchor':'middle','font-size':fs,fill:chartStyle.TEXT_COLOR});
    titleText.textContent=titles.title;
    Shared.cartesianAxisPresentation?.positionTitle?.(titleText, 'title', state.labelPositions?.title, { x: margin.left, y: margin.top, width: plotW, height: plotH }, axisStrokeWidth);
    markFontEditable(titleText,'graphTitle','graphTitle');
    bindHistInlineTextInteraction(titleText, drawSession, 'title');
    if(typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(titleText, svg, {
        positionMetrics: {
          xOrigin: margin.left,
          xScale: Math.max(plotW, 1),
          yOrigin: margin.top - histTitleShiftY,
          yScale: Math.max(plotH, 1)
        },
        onDragEnd: pos => {
          patchHistLabelPosition(drawSession, 'title', {
            x: pos.x,
            y: pos.y,
            relX: (pos.x - margin.left) / Math.max(plotW, 1),
            relY: (pos.y - margin.top + histTitleShiftY) / Math.max(plotH, 1)
          }, { reason: 'hist-title-position' });
        }
      });
    }
    if(controls.showStatsSummary){
      const ownerStatsSettings = drawSession?.state?.statsSettings || state.statsSettings || {};
      const ownerStatsAnalysis = normalizeHistStatsAnalysisModel(drawSession?.results?.analysisModel);
      const ownerAnalysisSignature = createHistStatsAnalysisSignature(seriesEntries, ownerStatsSettings);
      const summaryLines = buildHistPlotSummaryLines(seriesEntries, {
        comparisonMode: ownerStatsSettings.comparisonMode,
        ksResult: ownerStatsAnalysis?.signature === ownerAnalysisSignature
          ? ownerStatsAnalysis.ksResult
          : null
      });
      if(summaryLines.length){
        const statsFontSize = chartStyle.resolveStatsAnnotationFontMetrics(fs, { styles: histFontStyles }).fontSizePx;
        const statsFrame = { originX: margin.left, originY: margin.top, width: plotW, height: plotH };
        const statsPosition = chartStyle.resolveStatsAnnotationPosition(
          getHistLabelsState(drawSession)?.positions?.stats,
          { x: margin.left + plotW - 4, y: margin.top + statsFontSize },
          statsFrame
        );
        chartStyle.renderStatsAnnotation(svg, {
          lines: summaryLines,
          x: statsPosition.x,
          y: statsPosition.y,
          fontSize: statsFontSize,
          textAnchor: 'end',
          fill: chartStyle.TEXT_COLOR,
          dataAttributes: { 'hist-plot-stats': '1' },
          fontScopeId: 'hist',
          tabId: drawSession?.tabId || null,
          onDragEnd: pos => {
            patchHistLabelPosition(
              drawSession,
              'stats',
              chartStyle.captureStatsAnnotationPosition(pos, statsFrame),
              { reason: 'hist-stats-position' }
            );
          }
        });
      }
    }
    if(legendVisible && legendRenderer.entries.length){
      const plotRight = margin.left + plotW;
      const legendPos = state.labelPositions?.legend;
      const legendPosition = chartStyle.resolveLegendPosition(legendPos, {
        defaultX: W + legendGapPx,
        defaultY: margin.top,
        reserveOriginX: W,
        reserveOriginY: margin.top,
        reserveScaleX: Math.max(legendGapPx, 1),
        reserveScaleY: plotH,
        legacyOriginX: plotRight,
        legacyOriginY: margin.top,
        legacyScaleX: Math.max(legendGapPx, 1),
        legacyScaleY: plotH
      });
      const legendGroup = legendRenderer.draw(svg, {
        x: legendPosition.x,
        y: legendPosition.y,
        canonicalX: legendPosition.canonicalX,
        canonicalY: legendPosition.canonicalY
      });
      if(legendGroup){
        legendGroup.querySelectorAll('[data-legend-key]').forEach(node => {
          const key = String(node.dataset.legendKey || '').trim();
          if(key && String(node.tagName || '').toLowerCase() !== 'text'){
            node.setAttribute('data-series-key', key);
            node.setAttribute('data-series-role', 'legend-swatch');
          }
        });
        Array.from(legendGroup.querySelectorAll('text')).forEach((node, index) => markFontEditable(node, 'legend', `legend-${index}`));
        bindHistLegendInteractions(legendGroup, svg, drawSession, {
          plotRight: legendPosition.originX,
          marginTop: legendPosition.originY,
          legendGapPx: legendPosition.scaleX,
          plotHeight: legendPosition.scaleY
        });
      }
    }
    const traceStrokeScale = chartStyle.scaleStrokeWidth(1, styleScaleInfo, { context: 'hist-trace-live-style', min: 0 });
    const traceBorderRoles = new Set(['hist-border', 'density-line', 'legend-swatch']);
    seriesEntries.forEach(entry => {
      const traceBorderTargets = Array.from(svg.querySelectorAll('[data-series-key][data-series-role]'))
        .filter(node => String(node.getAttribute('data-series-key') || '') === entry.key
          && traceBorderRoles.has(String(node.getAttribute('data-series-role') || '')));
      traceBorderTargets.forEach(node => {
        Shared.visualProjection?.bind?.(node, {
          component: 'hist',
          channel: 'trace-border',
          tabId: drawSession?.tabId || getHistProjectionTabId() || getHistActiveTabId() || null,
          key: entry.key,
          strokeWidthFactor: traceStrokeScale,
          properties: ['stroke', 'strokeWidth']
        });
      });
    });
    const histAxisMainTargets = svg.querySelectorAll('[data-axis-control="1"], [data-frame-edge], [data-hist-axis-style-target="1"]');
    Shared.visualProjection?.bind?.(histAxisMainTargets, {
      component: 'hist',
      channel: 'axis',
      tabId: drawSession?.tabId || getHistProjectionTabId() || getHistActiveTabId() || null,
      strokeWidthBase: axisStrokeWidthBase,
      renderedStrokeWidth: axisStrokeWidth
    });
    Shared.visualProjection?.bind?.(svg.querySelectorAll('[data-hist-axis-minor-target="1"]'), {
      component: 'hist',
      channel: 'axis',
      tabId: drawSession?.tabId || getHistProjectionTabId() || getHistActiveTabId() || null,
      strokeWidthBase: axisStrokeWidthBase,
      renderedStrokeWidth: minorTickStyle.strokeWidth
    });
    registerHistGridControlTarget(svg, { fallbackThickness: axisStrokeWidthBase });
    const histRenderWidth = Math.max(W, histCartesianPlan?.contentEnvelope?.maxX || W);
    const histRenderHeight = Math.max(H, histCartesianPlan?.contentEnvelope?.maxY || H);
    ensureGraphViewport(svg, {
      padding: Math.max(fs, 14),
      debugLabel: 'hist-graph',
      baseViewport: { width: histRenderWidth, height: histRenderHeight },
      preserveAspectRatio: 'xMidYMid meet',
      fitContent: false
    });
    if(!(await checkpoint())){
      return false;
    }
    const measuredHistViewport = histContentViewport.measure?.() || histContentViewport.getViewport?.() || null;
    if(histCartesianPlan && measuredHistViewport){
      histCartesianPlan = Shared.cartesianLayout.planCartesianLayout({
        owner: histLayoutOwner,
        userFrame: histCartesianPlan.userFrame,
        baselineMargins: histCartesianPlan.baselineMargins,
        requiredMargins: histCartesianPlan.requiredMargins,
        titleBlocks: histLayoutTitleBlocks,
        auxiliaryReserves: [],
        externalExtensions: { right: legendWidth },
        orientation: 'normal',
        lock: histCartesianPlan.lock,
        minimumPlot: histCartesianPlan.minimumPlot,
        contentBounds: measuredHistViewport.renderedContentBounds || {
          minX: measuredHistViewport.minX,
          minY: measuredHistViewport.minY,
          maxX: measuredHistViewport.maxX,
          maxY: measuredHistViewport.maxY
        },
        rounding: { mode: 'none', precision: 6 }
      });
    }
    if(!histGraphHidden){
      registerHistChartMarks(plotEl, svg, drawSession?.tabId || null);
    }
    const histLayoutPublished = histCartesianPlan
      ? Shared.cartesianLayout?.publishCartesianLayout?.(state.svgBox, histCartesianPlan, {
           tabId: histLayoutOwner.tabId,
           component: 'hist',
           generation: histLayoutOwner.generation,
           resizePhase: options?.resizePhase || null,
           canCommit: () => execution?.isCurrent?.() !== false
            && (!drawSession || isHistSessionActiveForModuleState(drawSession)),
          projectionTarget: svg,
          commitFrame: () => framePublication.commit(),
          presentation: histContentViewport
        })
      : false;
    if(histCartesianPlan && !histLayoutPublished){
      return false;
    }
    if(histLayoutPublished && nativeAxisTarget && !histGraphHidden
      && Shared.cartesianLayout.confirmPublishedAxisLengthTarget({
        svgBox: state.svgBox, svg, owner: histLayoutOwner, target: nativeAxisTarget
      })) state.axisSettings.prismAxisTargetPx = null;
    if(!histCartesianPlan){
      if(!framePublication.commit()) return false;
      if(!histGraphHidden){
        histContentViewport.commit();
      }
    }
    if(!histGraphHidden){
      projectHistLegendControl(drawSession, seriesEntries.length);
      state.layout?.syncPanels?.({ skipSchedule: true });
      syncHistAutoDrawNoticeWidth('draw');
    }
    chartStyle.publishPreparedFontSize(fontInfo, histFontSizeVal);
    const analysisPublished = publishHistAnalysisResults(
      fitSets,
      frequencyModel,
      frequencySettings,
      alpha,
      viewContext,
      densityMode,
      drawSession,
      execution
    );
    if(!analysisPublished){ return false; }
    histDebug('Debug: drawHistogram complete', { mode: plotMode, seriesCount: seriesEntries.length });
    return true;
    }finally{
      framePublication?.cleanup();
    }
  }

  // Both entry points settle the same owner-local publication. The auto-draw
  // pending flag expresses deferred/manual edits, not a running draw.
  async function runHistOwnedDraw(options, owner){
    if(!owner || !isHistSessionActiveForModuleState(owner)) return false;
    const publication = Shared.componentLifecycle.beginOwnerDrawPublication('hist', owner.tabId);
    let status = 'cancelled';
    owner.timers.drawInFlight=(Number(owner.timers.drawInFlight)||0)+1;
    try{
      const result=await draw(options,owner);
      if(result===true && isHistSessionActiveForModuleState(owner)){
        captureHistSessionStateFromActive(owner,{
          reason:options?.reason || 'hist-draw',syncControls:false,captureStatsPanel:true
        });
        status = 'complete';
      }
      return result;
    }catch(error){
      status = 'error';
      throw error;
    }finally{
      owner.timers.drawInFlight-=1;
      resolveHistOverlay({ reason: status, status, tabId: owner.tabId });
      Shared.componentLifecycle.settleOwnerDrawPublication(publication, {
        componentKey: 'hist', tabId: owner.tabId, action: 'draw-settled',
        reason: options?.reason || 'hist-draw', phase: status
      });
    }
  }

  // Public API
  hist.draw = async function drawHistPublic(options = {}){
    const nextReason = options?.reason || 'hist-draw';
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('hist', { ...(options || {}), tabId: options?.tabId || getHistProjectionTabId() || null, reason: nextReason })){
      histDebug('Debug: hist draw suppressed by lifecycle', { reason: nextReason, tabId: options?.tabId || getHistProjectionTabId() || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'hist', tabId: options?.tabId || getHistProjectionTabId() || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'hist.draw' } });
      return;
    }
    Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'hist', tabId: options?.tabId || getHistProjectionTabId() || null, action: 'draw-executed', reason: nextReason, details: { source: 'hist.draw' } });
    const drawSession = ensureHistSessionOwnershipShape(getHistSessionForDrawOptions(options, { reason: nextReason }));
    if(drawSession && !isHistSessionActiveForModuleState(drawSession)){
      markHistOwnerDrawPending(drawSession, {
        ...(options || {}),
        reason: nextReason
      });
      return;
    }
    return runHistOwnedDraw({ ...(options || {}), tabId: drawSession?.tabId || options?.tabId || undefined, reason: nextReason },drawSession);
  };
  hist.cancelCurrentDraw = function cancelCurrentDraw(meta = {}){
    const tabId = meta?.tabId || getHistProjectionTabId() || null;
    const reason = meta?.reason || 'hist-draw-cancel';
    try{ hist.__asyncScope?.cancelAllForTab?.(tabId, reason); }catch(_err){}
    // A replacement redraw can consume the same session-owned KS work. An explicit
    // Stop/cancel must terminate it, while a superseded draw must leave it reusable.
    if(reason !== 'owner-job-replaced'){
      const owner = getHistSession(tabId, { tabId, reason: 'hist-draw-cancel-worker' }, { create: false });
      cancelHistKolmogorovSmirnovWorker(owner, reason);
    }
    resolveHistOverlay({ reason, tabId });
    Shared.componentLifecycle?.emitLifecycleEvent?.({
      componentKey: 'hist',
      tabId,
      action: 'draw-cancelled',
      reason
    });
    return true;
  };
  function ensureHistDomBindings(tabLike, meta = {}){
    if(typeof Shared.workspaceTabs?.ensureActiveDomBindings !== 'function'){
      return false;
    }
    const result = Shared.workspaceTabs.ensureActiveDomBindings({
      componentKey: 'hist',
      tabLike: tabLike || null,
      meta,
      getCurrentRoot: () => state.root || null,
      sentinelSelector: '#histHot',
      getCurrentSentinel: () => hist.__domSentinel || null,
      rebind: info => {
        const nextTabId = info?.tab?.id || info?.tabId || (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || null;
        state.root = info?.root
          || Shared.workspaceTabs?.getMountedRoot?.(info?.tab || tabLike || null, 'hist')
          || state.root
          || resolveHistRoot()
          || global.document;
        bindHistSessionForTab(nextTabId || info?.tab || null, { root: state.root || null, reason: meta?.reason || 'workspace-dom-rebind' }, { apply: true, syncUi: false });
        if(meta?.liveDomFastPath === true || meta?.liveDomReuse === true || meta?.passiveControls === true){
          hist.__boundTabId = nextTabId || getHistProjectionTabId() || null;
          state.svgBox = state.root?.querySelector?.('#histGraphPanel .svgbox') || state.svgBox || null;
          syncHistSessionRefsFromActive();
          syncHistSessionManagersFromActive();
          hist.__domSentinel = info?.mountedSentinel || getHistNodeById('histHot');
          hist.ready = true;
          histDebug('Debug: Components.hist passive DOM rebind', { tabId: getHistProjectionTabId() || null });
          return;
        }
        hist.ready = false;
        hist.init({ root: state.root || undefined, tabId: nextTabId || null, reason: 'workspace-dom-rebind' });
      }
    });
    return !!result?.rebound;
  }

  hist.save = () => global.Main?.fileActions?.save?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };
  hist.saveAs = () => global.Main?.fileActions?.saveAs?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };
  hist.open = () => global.Main?.fileActions?.open?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  hist.init = function init(options = {}){
    const targetTabId = options?.tabId || getHistProjectionTabId() || null;
    const targetRoot = options?.root || Shared.workspaceTabs?.getMountedRoot?.(targetTabId || null, 'hist') || state.root || resolveHistRoot(targetTabId || null) || global.document;
    if(hist.ready && (!targetTabId || hist.__boundTabId === targetTabId) && (!targetRoot || state.root === targetRoot)){
      histDebug('Debug: Components.hist.init skipped (already ready)', { tabId: getHistProjectionTabId() || null });
      return;
    }
    if(hist.ready){
      histDebug('Debug: Components.hist.init rebinding', { previousTabId: getHistProjectionTabId() || null, targetTabId, reason: options?.reason || 'init' });
      hist.ready = false;
    }
    hist.__boundTabId = targetTabId || null;
    histDebug('Debug: Components.hist.init', { tabId: getHistProjectionTabId() || null });
    state.root = targetRoot;
    bindHistSessionForTab(targetTabId || null, { root: state.root || null, reason: options?.reason || 'hist-init' }, { apply: true, syncUi: false });
    // Placeholder to avoid early resizer callbacks failing
    state.scheduleDraw = ()=>{};
    state.layout = Shared.componentLayout?.createStandardPanels({
      componentName: 'hist',
      tabId: targetTabId || undefined,
      root: state.root || undefined,
      reason: options?.reason || 'hist-init',
      selectors: {
        tablePanel: '#histTablePanel',
        graphPanel: '#histGraphPanel',
        panelResizer: '#histPanelResizer',
        hotWrapper: '#histHotWrapper',
        hotContainer: '#histHot',
        svgBox: () => queryHistRoot('#histGraphPanel .svgbox'),
        resizeTarget: () => queryHistRoot('#histGraphPanel .svgbox')
      },
      scheduleDraw: options => scheduleActiveHistDraw(options && typeof options === 'object' ? options : {}),
      preserveGraphContent: false,
      panelSyncOptions: {
        disableAutoWidthClamp: true,
        lockGraphPanelWidth: false
      },
      onAfterSync: () => syncHistAutoDrawNoticeWidth('panel-sync'),
      onMinSvgWidth: value => {
        state.minSvgWidth = Math.max(0, Number(value) || 0);
        histDebug('Debug: hist layout min width update', { value: state.minSvgWidth });
      },
      resizableBoxOptions: {
        cartesianLayoutTransactionEnabled: true,
        onResize: phase => {
          const resizePhase = typeof phase === 'string' ? phase : '';
          histDebug('Debug: hist layout onResize schedule trigger', { phase: resizePhase || null });
          scheduleHistNoticeWidth('resize');
          scheduleHistViewRefresh('resize', {
            force: true,
            silentOverlay: true,
            resizePhase: resizePhase || null
          });
        }
      }
    });
    state.svgBox = state.layout?.elements?.svgBox || state.svgBox;
    ensureHistLegendControlPlacement(getActiveHistSessionForState());
    syncHistSessionManagersFromActive();
    syncHistSessionRefsFromActive();
    state.layout?.setScheduleDraw?.(options => scheduleActiveHistDraw(options && typeof options === 'object' ? options : {}));
    state.layout?.syncPanels?.();
    histRenderRowEl = getHistNodeById('histRenderRow');
    histRenderButtonEl = getHistNodeById('histRenderButton');
    histAutoDrawNoticeEl = getHistNodeById('histAutoDrawNotice');
    if(histRenderButtonEl){
      const renderOwner = getHistCallbackOwner({ reason: 'hist-manual-render-bind' });
      histRenderButtonEl.addEventListener('click', () => {
        if(!isHistCallbackOwnerActive(renderOwner)){
          return;
        }
        histDebug('Debug: hist manual render button');
        const overlayReason = 'manual-render';
        markHistOverlayPending(overlayReason);
        forceHistOverlay(overlayReason, { message: 'Rendering histogram...' });
        scheduleHistOwnerDraw(renderOwner, { force: true, reason: 'manual-render', tabId: renderOwner.tabId || undefined, renderImpact: 'analysis' });
      });
    }
    scheduleHistNoticeWidth('init');
    initHot();
    initControls();
    initNotes();
    const managerSession = getActiveHistSessionForState();
    histAutoDrawManager = null;
    if(Shared.hot?.createAutoDrawManager){
      histAutoDrawManager = Shared.hot.createAutoDrawManager({
        component: 'hist',
        state,
        thresholds: {
          rows: HIST_AUTO_DRAW_ROW_THRESHOLD,
          cols: HIST_AUTO_DRAW_COL_THRESHOLD,
          cells: HIST_AUTO_DRAW_CELL_THRESHOLD
        },
        getHot: () => state.hot,
        elements: {
          renderRow: () => histRenderRowEl,
          renderButton: () => histRenderButtonEl,
          notice: () => histAutoDrawNoticeEl
        },
        debugLog: console.debug
      });
      if(managerSession){
        managerSession.managers.autoDraw = histAutoDrawManager;
        managerSession.updatedAt = Date.now();
      }
    }
    const runHistDrawCycle = async (cycleOptions = {}) => {
      const ownerTabId = String(cycleOptions?.tabId || getHistActiveTabId() || '').trim();
      const activeTabId = getHistActiveTabId();
      if(ownerTabId && activeTabId && ownerTabId !== activeTabId){
        histDebug('Debug: hist scheduled draw skipped for inactive owner', {
          ownerTabId,
          activeTabId,
          reason: cycleOptions?.reason || 'hist-draw-frame'
        });
        resolveHistOverlay({ reason: cycleOptions?.reason || 'inactive-owner', tabId: ownerTabId || null });
        return;
      }
      return runHistOwnedDraw(cycleOptions, getHistSessionForDrawOptions(cycleOptions, { reason: cycleOptions?.reason || 'hist-draw-cycle', create: false }));
    };
    const scheduleHistBase = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(hist, 'hist', options => runHistDrawCycle(options || {}), { reason: 'hist-draw-frame' })
      : runHistDrawCycle;
    const scheduleHistInstrumented = (opts) => {
      const nextOpts = sanitizeHistDrawOptions(opts || {});
      nextOpts.tabId = nextOpts.tabId || getHistActiveTabId() || undefined;
      const overlayReason = nextOpts.reason || (nextOpts.force || nextOpts.forceOverlay ? 'manual-render' : 'schedule');
      const suppressOverlay = nextOpts.silentOverlay === true || (nextOpts.viewOnly === true && nextOpts.forceOverlay !== true);
      if((nextOpts.force || nextOpts.forceOverlay) && !suppressOverlay){
        markHistOverlayPending({ reason: overlayReason, tabId: nextOpts.tabId || null });
        forceHistOverlay(overlayReason, { tabId: nextOpts.tabId || null, message: 'Rendering histogram...' });
      }else if(!suppressOverlay){
        queueHistOverlay(overlayReason);
      }
      const runSchedule = () => {
        const ownerSession = getHistSessionForDrawOptions(nextOpts, { reason: overlayReason, create: false });
        if(ownerSession?.timers){
          ownerSession.timers.pendingDrawOptions = sanitizeHistDrawOptions(nextOpts);
          ownerSession.timers.drawFrameScheduler = scheduleHistBase;
          ownerSession.updatedAt = Date.now();
        }
        scheduleHistBase(sanitizeHistDrawOptions(nextOpts));
      };
      if(Shared.componentLifecycle?.runDrawWithOverlayPaintGate?.({
        component: hist,
        componentKey: 'hist',
        options: nextOpts,
        tabId: nextOpts.tabId || getHistActiveTabId() || null,
        reason: overlayReason,
        overlayController: histOverlayController,
        delayForOverlay: !suppressOverlay,
        debugLog: histDebug,
        run: runSchedule
      })){
        return;
      }
      runSchedule();
    };
    scheduleDrawHistRaw = Shared.workspaceTabs?.createTabScopedScheduler
      ? Shared.workspaceTabs.createTabScopedScheduler({
          componentKey: 'hist',
          debugLabel: 'hist',
          getTabId: () => getHistProjectionTabId() || null,
          scheduleRaw: scheduleHistInstrumented
        })
      : scheduleHistInstrumented;
    if(histAutoDrawManager){
      histAutoDrawManager.setScheduleRaw(scheduleDrawHistRaw);
      histAutoDrawManager.setElements({
        renderRow: histRenderRowEl,
        renderButton: histRenderButtonEl,
        notice: histAutoDrawNoticeEl
      });
      state.scheduleDraw = (opts) => histAutoDrawManager.schedule(opts);
      const activeSession = getActiveHistSessionForState();
      if(activeSession){
        activeSession.managers.autoDraw = histAutoDrawManager;
        activeSession.timers.scheduleDraw = state.scheduleDraw;
        activeSession.updatedAt = Date.now();
      }
      histAutoDrawManager.updateUi();
      histAutoDrawManager.evaluateThresholds();
      syncHistAutoDrawNoticeWidth('auto-draw-init');
    }else{
      state.scheduleDraw = scheduleDrawHistRaw;
      const activeSession = getActiveHistSessionForState();
      if(activeSession){
        activeSession.timers.scheduleDraw = state.scheduleDraw;
        activeSession.updatedAt = Date.now();
      }
    }
    histDebug('Debug: hist scheduleDraw configured via tab-scoped lifecycle frame', { guarded: !!histAutoDrawManager }); // Debug: scheduler setup
    state.layout?.setScheduleDraw?.(options => scheduleActiveHistDraw(options && typeof options === 'object' ? options : {}));
    ensureHistFontEventListener();
    ensureEmptyPayloadTemplate();
    syncHistSessionManagersFromActive();
    syncHistSessionRefsFromActive();
    captureHistSessionStateFromActive(getHistProjectionSession({ reason: 'hist-projection-mutation' }), { reason: 'hist-init-complete', captureStatsPanel: false });
    hist.__domSentinel = getHistNodeById('histHot');
    hist.ready = true;
  };

  // Apply a verified native Prism frequency *recipe* to this Histogram owner.
  // The raw observations were already imported through the shared table path;
  // the frequency table and bars are calculated by Graphitix, not copied from
  // Prism's saved result sheet. The owner-local durable state is the only
  // source of truth, including after tab switches and .graph reopening.
  hist.applyImportedPrismFrequencyGraph = function applyImportedPrismFrequencyGraph(options = {}){
    const tabId = String(options.tabId || '').trim();
    const plan = options.plan || null;
    const owner = tabId ? getHistSession(tabId, { reason: 'prism-frequency-import' },
      { create: false, fallbackActive: false }) : null;
    const presentation = plan?.presentation;
    const rows = presentation?.basis === 'rows';
    if(!owner || !isHistSessionActiveForModuleState(owner)
      || !plan || plan.graphId !== options.graphId
      || (!rows && (!plan.analysisId || ![HIST_BINNING_MODE.auto,HIST_BINNING_MODE.width,HIST_BINNING_MODE.exact].includes(plan.frequencySettings?.binningMode)
      || !Object.values(HIST_FREQUENCY_CREATE_MODE).includes(plan.frequencySettings?.createMode)
      || !Object.values(HIST_FREQUENCY_TABULATE_MODE).includes(plan.frequencySettings?.tabulateMode)))){
      return { ok: false, reason: 'invalid-or-inactive-native-frequency-owner' };
    }
    const style = options.style && typeof options.style === 'object' ? options.style : null;
    const tableImport = Shared.tableImport;
    const importedAxis = style && tableImport?.resolvePrismAxisStyle?.(style);
    const axisSettings = cloneSimple(owner.state?.axisSettings) || createDefaultAxisSettings();
    const runtimeControls = normalizeHistRuntimeControls(owner.state?.runtimeControls || {});
    if(importedAxis){
      for(const axis of ['x', 'y']) Shared.prismSemanticProjection.projectMinorTickSettings(axisSettings[axis], importedAxis.minorTicks?.[axis]);
      if(importedAxis.color) axisSettings.color = importedAxis.color;
      if(importedAxis.strokeWidth != null) axisSettings.strokeWidth = importedAxis.strokeWidth;
      for(const axis of ['x', 'y']){
        if(importedAxis.tickLengths?.[axis] != null){
          axisSettings[axis].majorTickLength = importedAxis.tickLengths[axis];
        }
        if((!presentation || axis !== 'x') && importedAxis.tickIntervals?.[axis] != null){
          axisSettings[axis].tickInterval = importedAxis.tickIntervals[axis];
        }
        const sourceAxis = axis === 'x' ? 'x' : 'primaryY';
        const notation = importedAxis.numberFormats?.[sourceAxis]?.notation;
        if(typeof notation === 'string' && chartStyle.normalizeAxisNotation(notation) === notation){
          axisSettings[axis].notation = notation;
        }
      }
      if(importedAxis.axisTargetPx){
        axisSettings.prismAxisTargetPx = { ...importedAxis.axisTargetPx };
      }
      if(importedAxis.showGrid != null) runtimeControls.showGrid = importedAxis.showGrid;
      Object.assign(runtimeControls, importedAxis.presentationControls);
      if(importedAxis.scales?.primaryY?.type === 'linear') runtimeControls.logY = false;
      if(importedAxis.scales?.primaryY?.type === 'log'
        && Number(importedAxis.scales.primaryY.base) === 10){
        runtimeControls.logY = true;
      }
      const xRange = importedAxis.ranges?.x;
      const yRange = importedAxis.ranges?.y;
      if(presentation){
        axisSettings.y.autoRangeHint = rows || plan.hasResults
          ? chartStyle.axisTicks.normalizeAutoRangeHint(importedAxis.autoRanges?.y) : null;
        axisSettings.x.labelAngle = rows ? -45 : 0;
      }
      if(xRange){ runtimeControls.xMin = String(xRange.min); runtimeControls.xMax = String(xRange.max); }
      if(yRange){ runtimeControls.yMax = String(yRange.max); }
    }
    const title = style?.title != null ? String(style.title)
      : String(options.title || getHistDefaultTitle(HIST_PLOT_MODE_HISTOGRAM));
    const xLabel = style?.xLabel != null ? String(style.xLabel) : owner.state?.labels?.x;
    const yLabel = style?.yLabel != null ? String(style.yLabel)
      : getHistDefaultYLabel(HIST_PLOT_MODE_HISTOGRAM, plan.frequencySettings);
    owner.state = createDefaultHistDurableState({
      ...owner.state,
      plotMode: HIST_PLOT_MODE_HISTOGRAM,
      axisSettings,
      runtimeControls,
      frequencySettings: plan.frequencySettings || owner.state.frequencySettings,
      ...(presentation ? {
        seriesLayout: { bars: presentation },
        showLegend: presentation.visible, legendUserOverride: true,
        colors: { ...owner.state.colors, fill:presentation.fill, border:presentation.fill, borderWidth:0,
          traceOpacity:presentation.opacity, series:{'col-0':presentation.fill} }
      } : {}),
      labels: { ...owner.state?.labels, title, titleAuto: false,
        x: xLabel, y: yLabel, yAuto: style?.yLabel == null }
    });
    // The common Prism typography projector is already used by Box, Line and
    // Scatter. Import into this owner only, never a component-wide singleton.
    const importedFonts = style && tableImport?.resolvePrismFontStyles?.(style);
    if(importedFonts && Object.keys(importedFonts).length){
      importFontStyles('hist', importedFonts, {
        tabId, prune: false, broadcast: true
      });
    }
    applyHistSessionStateToActive(owner, { syncUi: true });
    captureHistSessionStateFromActive(owner, {
      reason: 'prism-frequency-import', syncControls: false, captureStatsPanel: false
    });
    scheduleHistOwnerDraw({ session: owner, tabId }, {
      reason: 'prism-frequency-import', force: true,
      skipThresholdEvaluation: true, renderImpact: 'analysis'
    });
    return { ok: true };
  };

  hist.ensure = function ensure(options = {}){
    if(ensureHistDomBindings(options.tab || options.tabId || null, options || {})){
      return;
    }
    if (!hist.ready) hist.init({ ...options, tabId: options.tabId || options.tab?.id || getHistProjectionTabId() || undefined, reason: options.reason || 'ensure' });
  };
  hist.activateTab = Shared.componentLifecycle?.bindTabActivation?.({
    component: hist,
    componentKey: 'hist',
    resolveRoot: tabLike => Shared.workspaceTabs?.getMountedRoot?.(tabLike || null, 'hist')
      || state.root
      || resolveHistRoot()
      || global.document,
    setRoot: root => { state.root = root; },
    ensureBindings: (tabLike, meta) => ensureHistDomBindings(tabLike, meta),
    init: options => hist.init(options),
    afterReady: (tabLike, meta = {}) => {
      bindHistSessionForTab(tabLike || meta?.tabId || null, { ...(meta || {}), reason: meta?.reason || 'hist-activate-bind-session' }, { apply: true, syncUi: true });
      applyExistingHistOwnedRuntimeRecord(tabLike || meta?.tabId || null, { ...(meta || {}), reason: meta?.reason || 'hist-activate-apply-owned-runtime' });
      if(typeof state.ensureHotForActiveTab === 'function'){
        const hot = state.ensureHotForActiveTab();
        if(hot){
          ensureHistDataViewsForHot(hot, {
            wrapper: getHistNodeById('histHotWrapper'),
            container: hot.__histHostContainer || getHistNodeById('histHot')
          });
          syncHistActiveDataViewFromHot(hot, 'prepare-tab');
        }
      }
      syncHistSessionManagersFromActive();
      syncHistSessionRefsFromActive();
    },
    getSentinel: () => getHistNodeById('histHot')
  }) || function activateTab(tab, meta = {}){
    const targetTabId = (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
    hist.__boundTabId = targetTabId || getHistProjectionTabId() || null;
    state.root = Shared.workspaceTabs?.getMountedRoot?.(tab || targetTabId || null, 'hist')
      || state.root
      || resolveHistRoot()
      || global.document;
    bindHistSessionForTab(targetTabId || null, { root: state.root || null, reason: meta?.reason || 'activate-tab' }, { apply: true, syncUi: true });
    if(ensureHistDomBindings(tab)){ return; }
    if(!hist.ready){ hist.init({ root: state.root || undefined, tabId: targetTabId || undefined, reason: meta?.reason || 'activate-tab' }); return; }
    if(typeof state.ensureHotForActiveTab === 'function'){ state.ensureHotForActiveTab(); }
    syncHistSessionManagersFromActive();
    syncHistSessionRefsFromActive();
    hist.__domSentinel = getHistNodeById('histHot');
  };

  function restoreChildren(node, payload){
    if(!node || !payload || !payload.fragment){ return false; }
    while(node.firstChild){
      node.removeChild(node.firstChild);
    }
    node.appendChild(payload.fragment);
    return true;
  }

  function getHistRenderCacheOwner(meta = {}, reason = 'hist-render-cache'){
    const source = meta && typeof meta === 'object' ? meta : {};
    const session = ensureHistSessionOwnershipShape(source.session)
      || getHistSession(source.tab || source.tabId || source.workspaceTabId || null, {
        ...source,
        reason
      }, { create: true })
      || getActiveHistSessionForState();
    if(session && !isHistSessionActiveForModuleState(session)){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        histDebug('Debug: hist render cache skipped for inactive owner', {
          reason,
          ownerTabId: session.tabId || null,
          activeTabId: getHistActiveTabId() || null
        });
      }
      return null;
    }
    return session;
  }

  hist.captureRenderCache = function captureRenderCache(meta = {}){
    const owner = getHistRenderCacheOwner(meta, 'hist-render-cache-capture');
    if(!owner || !hist.isRenderCacheCurrent({session:owner})){ return null; }
    const plot = getHistNodeById('histPlot', owner.tabId);
    const stats = getHistNodeById('histStatsResults', owner.tabId);
    captureHistStatsPanelModel(owner.results?.statsPanelModel || owner.state?.statsPanelModel || {}, owner);
    const plotCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(plot) || null;
    const statsCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(stats) || null;
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      histDebug('Debug: hist render cache captured', {
        plotNodes: plotCache?.count || 0,
        statsNodes: statsCache?.count || 0
      });
    }
    const complete = Shared.componentLifecycle?.payloadHasRenderableContent?.(plotCache, {
      selectors: ['#histSvg', 'svg', 'canvas'],
      markupPattern: /(<svg\b|id=["']histSvg["']|<canvas\b)/i
    }) ?? (Number(plotCache?.count || 0) > 0);
    const extra = { renderGeometryVersion: HIST_RENDER_GEOMETRY_VERSION, legendSeriesCount: owner.cache.legendSeriesCount };
    const cacheMeta = Shared.renderCacheSchema?.createMetadata?.({ component: 'hist', tabId: owner.tabId, complete, extra })
      || { version: 2, component: 'hist', type: 'hist', tabId: owner.tabId || null, complete, ...extra };
    const cache = { plot: plotCache, stats: statsCache, __graphitixRenderCache: cacheMeta };
    Object.defineProperty(cache, '__graphitixLiveDomPreserved', { value: true });
    return cache;
  };

  hist.canRestoreRenderCache = function canRestoreRenderCache(cache, meta = {}){
    if(cache?.__graphitixRenderCache?.renderGeometryVersion !== HIST_RENDER_GEOMETRY_VERSION){ return false; }
    return Shared.componentLifecycle?.validateRenderCache?.(cache, meta, {
      componentKey: 'hist',
      graph: { selectors: ['#histSvg', 'svg', 'canvas'], markupPattern: /(<svg\b|id=["']histSvg["']|<canvas\b)/i },
      requireGraph: true
    }) ?? !!cache;
  };

  hist.isIdleForSnapshot = function isIdleForSnapshot(meta = {}){
    const requested = meta?.session || meta?.tab || meta?.tabId || null;
    const owner = requested ? getHistSession(requested, {
      ...(meta || {}),
      reason: meta?.reason || 'hist-idle-snapshot'
    }, { create: false }) : getActiveHistSessionForState();
    if(owner){
      const drawPending = Number(owner.timers?.drawInFlight)>0
        || owner.timers?.drawFrameScheduler?.hasPending?.(owner.tabId)===true
        || !!Shared.jobs?.getActiveFor?.({component:'hist',tabId:owner.tabId,kind:'graph'});
      const workerPending = owner.workers instanceof Map
        && Array.from(owner.workers.values()).some(record => record?.status === 'pending');
      const analysisPending = owner.timers?.statsCalculationPending === true
        || !!Shared.jobs?.getActiveFor?.({ component: 'hist', tabId: owner.tabId, kind: 'analysis' });
      return !drawPending && !workerPending && !analysisPending;
    }
    return false;
  };

  hist.isRenderCacheCurrent = function isRenderCacheCurrent(meta = {}){
    const owner=getHistRenderCacheOwner(meta,'hist-cache-currentness');
    return !!owner && hist.isIdleForSnapshot({tabId:owner.tabId})
      && !owner.state?.autoDraw?.drawPending && !owner.state?.drawPending && !state.drawPending;
  };

  hist.awaitReadyForSnapshot = function awaitReadyForSnapshot(meta = {}){
    return Shared.componentLifecycle?.awaitReadyForSnapshot?.(hist, { ...meta, componentKey: 'hist' })
      || Promise.resolve({ ok: true, skipped: true, reason: 'missing-componentLifecycle' });
  };

  function bindHistBarFormatInteraction(node, ownerTabId = null){
    if(!node){ return false; }
    registerHistChartMarkKeyboard(node, {
      kind: node.getAttribute('data-series-role') || 'histogram-mark',
      seriesName: node.getAttribute('data-series') || ''
    }, ownerTabId);
    if(node.__graphitixHistBarFormatBound === true){ return false; }
    node.style.cursor = 'pointer';
    node.addEventListener('click', event => {
      try{ event.stopPropagation(); }catch(_err){}
      showHistBarFormatControls(event.currentTarget);
    });
    node.__graphitixHistBarFormatBound = true;
    return true;
  }

  function bindHistOverlayFormatInteraction(node, ownerTabId = null){
    if(!node){ return false; }
    registerHistChartMarkKeyboard(node, {
      kind: 'distribution-overlay',
      seriesName: node.getAttribute('data-dist') || ''
    }, ownerTabId);
    if(node.__graphitixHistOverlayFormatBound === true){ return false; }
    node.style.cursor = 'pointer';
    node.style.pointerEvents = node.style.pointerEvents || 'stroke';
    node.addEventListener('click', event => {
      try{ event.stopPropagation(); }catch(_err){}
      showHistOverlayFormatControls(event.currentTarget);
    });
    node.__graphitixHistOverlayFormatBound = true;
    return true;
  }

  function registerHistChartMarkKeyboard(node, data = {}, ownerTabId = null){
    if(!node){ return false; }
    const plotRoot = node.closest?.('#histPlot') || getHistNodeById('histPlot', ownerTabId) || null;
    if(!plotRoot){ return false; }
    const resolvedOwnerTabId = ownerTabId
      || plotRoot.dataset?.histRenderedTabId
      || plotRoot.dataset?.workspaceTabId
      || getHistProjectionTabId();
    Shared.chartPointKeyboard?.attach(plotRoot, {
      componentKey: 'hist',
      componentLabel: 'Histogram',
      instructions: 'Arrow keys move between bars and distribution curves. Enter opens formatting.',
      pointSelector: '[data-hist-bar="1"], [data-series-role="hist-border"], [data-overlay-type], .hist-overlay',
      ownerTabId: resolvedOwnerTabId,
      getCurrentOwnerTabId: getHistProjectionTabId,
      describePoint: point => {
        const label = String(point?.seriesName || '').trim();
        const kind = String(point?.kind || '').trim();
        return [label ? 'Histogram ' + label : 'Histogram mark', kind].filter(Boolean).join(', ');
      }
    });
    return Shared.chartPointKeyboard?.registerPoint(plotRoot, node, data) === true;
  }

  function registerHistChartMarks(plotRoot, svg, ownerTabId = null){
    if(!plotRoot || !svg){ return 0; }
    const selector = '[data-hist-bar="1"], [data-series-role="hist-border"], [data-overlay-type], .hist-overlay';
    const marks = Array.from(svg.querySelectorAll?.(selector) || []);
    marks.forEach(node => registerHistChartMarkKeyboard(node, {
      kind: node.getAttribute('data-series-role') || node.getAttribute('data-overlay-type') || 'histogram-mark',
      seriesName: node.getAttribute('data-series') || node.getAttribute('data-dist') || ''
    }, ownerTabId));
    return marks.length;
  }

  hist.rehydrateGraphInteractions = function rehydrateGraphInteractions(meta = {}){
    const owner = getHistRenderCacheOwner(meta, 'hist-render-cache-interaction-rehydrate');
    const root = meta.root || resolveHistRoot(owner?.tabId || meta.tab || meta.tabId || null);
    const svg = root?.querySelector?.('#histSvg') || meta.svgs?.find?.(node => node?.id === 'histSvg') || null;
    if(!owner || !svg){ return false; }
    const axesReady = axisControls?.rehydrateAxisElements?.(svg, (axis, _element, metadata) =>
      buildHistAxisControlConfig(axis, owner, metadata)
    ) !== false;
    const textReady = rehydrateHistInlineTextInteractions(svg, owner);
    const title = svg.querySelector?.('[data-font-role="graphTitle"]') || null;
    const titleDragReady = !title
      || Shared.rehydrateLabelDrag?.(title, svg, {
        owner,
        tabId: owner.tabId,
        onPositionChange: position => patchHistLabelPosition(owner, 'title', {
          x: position.x,
          y: position.y,
          relX: position.relX,
          relY: position.relY
        }, { reason: 'hist-title-position' })
      }) === true;
    const axisLabelDragsReady = Shared.rehydrateLabelDrags?.(svg, {
      owner,
      tabId: owner.tabId,
      onPositionChange: (key, _label, position) => patchHistLabelPosition(owner, key, {
        x: position.x,
        y: position.y,
        relX: position.relX,
        relY: position.relY
      }, { reason: `hist-${key}-position` })
    }) !== false;
    svg.querySelectorAll?.('[data-hist-bar="1"], [data-series-role="hist-border"]')
      .forEach(node => bindHistBarFormatInteraction(node, owner.tabId));
    svg.querySelectorAll?.('[data-overlay-type], .hist-overlay')
      .forEach(node => bindHistOverlayFormatInteraction(node, owner.tabId));
    bindHistLegendInteractions(
      svg.querySelector?.('[data-legend-viewport-content="true"]') || null,
      svg,
      owner
    );
    return axesReady && textReady && titleDragReady && axisLabelDragsReady;
  };

  hist.restoreRenderCache = function restoreRenderCache(cache, meta = {}){
    if(!hist.canRestoreRenderCache(cache, meta)){ return false; }
    const owner = getHistRenderCacheOwner(meta, 'hist-render-cache-restore');
    if(!owner){ return false; }
    const graphCachePayload = cache?.[cache?.__graphitixRenderCache?.graphicKey] || cache?.plot || cache?.preview || cache?.graph || cache?.svg || cache?.stage;
    const plot = getHistNodeById('histPlot', owner.tabId);
    const stats = getHistNodeById('histStatsResults', owner.tabId);
    const restoredPlot = restoreChildren(plot, graphCachePayload);
    const durableStatsModel = normalizeHistStatsPanelModel(owner.results?.statsPanelModel || owner.state?.statsPanelModel || {});
    let restoredStats = true;
    if(histStatsPanelModelHasContent(durableStatsModel)){
      restoredStats = restoreHistStatsPanelModel(durableStatsModel, owner);
    }else if(cache.stats){
      restoredStats = restoreChildren(stats, cache.stats);
    }
    if(restoredPlot){
      // Older caches predate the series count. Resolve the graph source,
      // which can differ from the selected frequency result table.
      projectHistLegendControl(owner, cache.__graphitixRenderCache.legendSeriesCount
        ?? collectHistSeries({ matrix: dataViewsApi.readAnalysisSourceMatrix(resolveHistViewContext()) }).length);
      chartStyle.rehydrateLegendViewports?.(plot);
      const svg = plot?.querySelector?.('#histSvg') || null;
      bindHistLegendInteractions(
        svg?.querySelector?.('[data-legend-viewport-content="true"]') || null,
        svg,
        owner
      );
    }
    if(restoredStats){
      // The replayed stats DOM carries dead Download/Copy controls (listeners cannot
      // survive serialization); re-mount them from the restored tables.
      Shared.statsTable?.rehydrateExportControls?.(stats);
    }
    const restored = restoredPlot || restoredStats;
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      histDebug('Debug: hist render cache restored', {
        restored,
        plot: restoredPlot,
        stats: restoredStats
      });
    }
    return restored;
  };

  hist.__testHooks = Object.assign({}, hist.__testHooks, {
    getSession: (tabLike, options = {}) => getHistSession(tabLike || getHistProjectionTabId() || null, { reason: 'hist-test-session' }, { create: options.create === true }),
    captureStatsPanelForOwner: tabLike => {
      const session = getHistSession(tabLike || getHistProjectionTabId() || null, { reason: 'hist-test-stats-capture' }, { create: false });
      return session ? cloneSimple(captureHistStatsPanelModel(null, session)) : null;
    },
    restoreStatsPanelForOwner: tabLike => {
      const session = getHistSession(tabLike || getHistProjectionTabId() || null, { reason: 'hist-test-stats-restore' }, { create: false });
      const model = session?.results?.statsPanelModel || session?.state?.statsPanelModel || null;
      return session ? restoreHistStatsPanelModel(model, session) : false;
    },
    computeSummary: values => computeHistSummary(values),
    computeFitDiagnostic: (values, distribution = 'normal', options = {}) => computeHistFitDiagnostic(values, distribution, options || {}),
    computeNormalFitDiagnostic: (values, options = {}) => computeHistNormalFitDiagnostic(values, options || {}),
    computeLognormalFitDiagnostic: (values, options = {}) => computeHistLognormalFitDiagnostic(values, options || {}),
    buildFigureSummary: (summaries, options = {}) => buildHistFigureSummary(summaries, options),
    computeLognormalComparison: values => computeHistLognormalComparison(values),
    normalizeStatsAnalysisModel: source => normalizeHistStatsAnalysisModel(source),
    kolmogorovSmirnovTwoSample: (a, b) => computeHistKolmogorovSmirnovTwoSample(a, b),
    computeKolmogorovSmirnovTwoSampleAsync: (a, b, owner, execution) => computeHistKolmogorovSmirnovTwoSampleAsync(a, b, owner, execution),
    computeAutoBinWidth: (seriesEntries, options = {}) => computeHistAutoBinWidth(seriesEntries, options || {}),
    buildFrequencyModel: (seriesEntries, options = {}) => buildHistFrequencyModel(seriesEntries, options || {}),
    getDefaultFrequencySettings: () => createDefaultHistFrequencySettings(),
    sanitizeSeriesLayout: source => sanitizeHistSeriesLayout(source || {}),
    resolvePanelGrid: (seriesCount, arrangement, width, height) => resolveHistPanelGrid(seriesCount, arrangement, width, height),
    resolvePanelTrackLayout: options => resolveHistPanelTrackLayout(options),
    resolvePanelTitleLayout: (label, maxWidth, fontSize) => resolveHistPanelTitleLayout(label, maxWidth, fontSize),
    selectPanelTicks: (ticks, maxCount) => selectHistPanelTicks(ticks, maxCount),
    estimatePanelTickCapacity: (spanPx, labels, fontSpec, options = {}) => estimateHistPanelTickCapacity(spanPx, labels, fontSpec, options || {}),
    computeDensitySeries: (values, options = {}) => computeHistDensitySeries(values, options || {}),
    resolvePanelYExtent: (fitSet, seriesModel, context = {}) => resolveHistPanelYExtent(fitSet, seriesModel, context || {}),
    isPanelDisplayActive: seriesLayout => isHistPanelDisplayActive(seriesLayout),
    buildPlotSummaryLines: (seriesEntries, options = {}) => buildHistPlotSummaryLines(seriesEntries, options),
    resolveDrawableFrame: plot => resolveHistDrawableFrame(plot),
    buildAdvisorContext: series => buildHistAdvisorContext(series),
    getAdvisorRecommendation: (answers, context) => computeHistAdvisorRecommendation(answers, context),
    createAdvisorState: source => createDefaultHistAdvisorState(source),
    scheduleOwnerDraw: (owner, options = {}) => scheduleHistOwnerDraw(owner, options || {}),
    setProjectionScheduler: scheduler => { state.scheduleDraw = scheduler; }
  });

  function buildHistRuntimeSnapshot(session, reason){
    const sessionState = createDefaultHistDurableState(session.state);
    const sessionResults = createDefaultHistResultsState(session?.results || {
      statsPanelModel: sessionState.statsPanelModel
    });
    const sessionNotes = createDefaultHistNotesState(session.notes);
    const snapshotDistributionOptions = cloneSimple(sessionState.distributionOptions) || [];
    const snapshotDistributionSettings = {
      ...createDefaultDistributionSettings(),
      ...(cloneSimple(sessionState.distributionSettings) || {})
    };
    snapshotDistributionSettings.selections = mergeDistributionSelections(
      snapshotDistributionSettings.selections || {},
      snapshotDistributionOptions
    );
    const snapshotFrequencySettings = sanitizeHistFrequencySettings(sessionState.frequencySettings || {});
    if(sessionState.plotMode === HIST_PLOT_MODE_DENSITY){
      snapshotDistributionSettings.showCdf = false;
    }else if(snapshotFrequencySettings.createMode === HIST_FREQUENCY_CREATE_MODE.cumulative){
      snapshotDistributionSettings.showPdf = false;
    }
    return {
      plotMode: sessionState.plotMode,
      fileName: sessionState.fileName,
      seriesLayout: sanitizeHistSeriesLayout(sessionState.seriesLayout || {}),
      labels: cloneSimple(sessionState.labels) || createDefaultHistLabelsState(),
      ...histLegendIntent(sessionState),
      colors: cloneSimple(sessionState.colors) || createDefaultHistColorState(),
      axisSettings: cloneSimple(sessionState.axisSettings) || null,
      gridStyle: cloneSimple(sessionState.gridStyle) || null,
      frequencySettings: cloneSimple(snapshotFrequencySettings) || null,
      distributionSettings: snapshotDistributionSettings,
      distributionOptions: snapshotDistributionOptions,
      statsSettings: cloneSimple(sessionState.statsSettings) || null,
      advisor: createDefaultHistAdvisorState(session?.advisor),
      statsPanel: createDefaultHistStatsPanelModel(sessionResults.statsPanelModel || sessionState.statsPanelModel || {}),
      statsAnalysis: normalizeHistStatsAnalysisModel(sessionResults.analysisModel),
      runtimeControls: normalizeHistRuntimeControls(sessionState.runtimeControls || {}),
      notes: sessionNotes,
      autoDraw: createDefaultHistAutoDrawState(sessionState.autoDraw || {}),
      minSvgWidth: sessionState.minSvgWidth,
      reason
    };
  }

  hist.captureRuntimeState = function captureHistRuntimeState(meta = {}){
    const captureOwner = Shared.componentLifecycle.resolveComponentRuntimeOwner('hist', meta);
    if(!captureOwner){ return null; }
    meta = captureOwner;
    const tabId = String(meta?.tab?.id || meta?.tabId || '').trim();
    if(!tabId){ return null; }
    const session = getHistSession(tabId, meta, { create: false });
    if(!session){ return null; }
    const reason = meta?.reason || 'hist-runtime-capture';
    if(isHistSessionActiveForModuleState(session)){
      captureHistSessionStateFromActive(session, {
        ...meta, reason, syncControls: true, captureStatsPanel: true
      });
    }
    return rememberHistOwnedRuntimeRecord(tabId, buildHistRuntimeSnapshot(session, reason), { ...meta, reason });
  };

  hist.applyRuntimeState = function applyHistRuntimeState(snapshot, meta = {}){
    const restore = Shared.componentLifecycle.prepareComponentRuntimeRestore('hist', snapshot, meta);
    if(!restore){ return false; }
    ({ snapshot, meta } = restore);
    snapshot = resolveHistOwnedRuntimeSnapshot(snapshot, meta);
    if(!snapshot || typeof snapshot !== 'object'){
      histDebug('Debug: hist runtime snapshot apply skipped', { tabId: meta?.tabId || null, reason: 'missing-snapshot' });
      return false;
    }
    const appliedSession = setHistSessionStateFromRuntimeRecord(snapshot, {
      ...(meta || {}),
      reason: meta?.reason || 'hist-runtime-apply-session'
    });
    if(!appliedSession){
      histDebug('Debug: hist runtime snapshot apply skipped', {
        tabId: meta?.tabId || getHistProjectionTabId() || null,
        reason: 'missing-session'
      });
      return false;
    }
    const isActiveOwner = isHistSessionActiveForModuleState(appliedSession);
    if(isActiveOwner){
      applyHistSessionStateToActive(appliedSession, { syncUi: true });
    }
    const reason = meta?.reason || 'hist-runtime-apply';
    rememberHistOwnedRuntimeRecord(appliedSession.tabId, buildHistRuntimeSnapshot(appliedSession, reason), {
      ...meta, reason
    });
    histDebug(isActiveOwner
      ? 'Debug: hist runtime snapshot applied through session pipeline'
      : 'Debug: hist inactive runtime snapshot stored without active projection', {
      tabId: appliedSession.tabId || meta?.tabId || getHistProjectionTabId() || null,
      activeTabId: getHistActiveTabId() || null,
      plotMode: appliedSession.state?.plotMode || null,
      reason: meta?.reason || 'hist-runtime-apply'
    });
    return true;
  };

  hist.deactivateTab = Shared.componentLifecycle?.createDeactivateHandler?.({
    component: hist,
    componentKey: 'hist',
    cancel: (tab, meta = {}) => {
      const session = captureHistSessionForDeactivation(tab, meta);
      if(session?.tabId){
        Shared.jobs?.getActiveFor?.({ component: 'hist', tabId: session.tabId, kind: 'analysis' })
          ?.cancel?.(meta.reason || 'hist-tab-deactivated');
      }
      state.drawPending = false;
    }
  }) || function deactivateHistTab(tab, meta = {}){
    captureHistSessionForDeactivation(tab, meta);
    state.drawPending = false;
    hist.__runtimeGeneration = (Number(hist.__runtimeGeneration) || 0) + 1;
    histDebug('Debug: hist tab deactivated', {
      tabId: (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null,
      generation: hist.__runtimeGeneration,
      reason: meta?.reason || 'deactivate-tab'
    });
    return true;
  };

  hist.disposeTab = function disposeHistTab(tab, meta = {}){
    const tabId = normalizeHistSessionTabId(tab, meta);
    if(!tabId){ return false; }
    const session = getHistSession(tabId, {
      ...(meta || {}),
      tabId,
      reason: meta?.reason || 'hist-dispose-session'
    }, { create: false });
    const pendingWorkers = [];
    if(session?.workers instanceof Map){
      session.workers.forEach(record => {
        if(record?.status === 'pending' && typeof record.task?.cancel === 'function'){
          pendingWorkers.push(record);
        }
      });
      session.workers.clear();
    }
    pendingWorkers.forEach(record => {
      record.status = 'cancelled';
      record.task.cancel(meta?.reason || 'hist-dispose-tab');
    });
    session?.listeners?.forEach(cleanup => {
      if(typeof cleanup === 'function'){
        try{ cleanup(); }
        catch(error){ histDebug('Debug: hist tab listener cleanup failed', { tabId, message: error?.message || String(error) }); }
      }
    });
    session?.listeners?.clear?.();
    if(session?.timers){
      session.timers.scheduleDraw = null;
      session.timers.pendingDrawOptions = null;
    }
    if(projectedHistSession?.tabId === tabId){
      projectedHistSession = null;
      hist.__boundTabId = null;
      hist.__histSessionTabId = null;
      hist.__domSentinel = null;
      hist.ready = false;
      histAutoDrawManager = null;
      state = createDefaultHistModuleState();
    }
    histSessionsByTabId.delete(tabId);
    histDebug('Debug: hist tab disposed', {
      tabId,
      reason: meta?.reason || 'dispose-tab'
    });
    return true;
  };

  hist.executeDesktopCommand = function executeDesktopCommand(command){
    const action = hist.__desktopCommandActions?.[command];
    if (typeof action !== 'function') {
      return { status: 'skipped', reason: 'component-command-unavailable' };
    }
    return action() || { status: 'handled' };
  };
  Shared.graphPresentationToolbar?.register?.('hist', {
    titlePositions(tabId){
      const owner = histSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      const labels = getHistLabelsState(owner);
      const positions = normalizeHistLabelPositions(labels.positions || owner.state.labelPositions);
      return { positions: { title: positions.title || null, xLabel: positions.xLabel || null, yLabel: positions.yLabel || null }, roles: ['title', 'xLabel', 'yLabel'] };
    },
    commitTitlePosition(tabId, role, value){
      const owner = histSessionsByTabId.get(tabId);
      if(owner?.state) commitHistLabelPosition(owner, role, value);
    },
    legendLayout(tabId){
      const owner = histSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      return { value: normalizeHistRuntimeControls(owner.state.runtimeControls || {}).legendLayout, available: true };
    },
    commitLegendLayout(tabId, value){
      const owner = histSessionsByTabId.get(tabId);
      if(owner?.state) commitHistLegendLayout(owner, value);
    }
  });
})(window);
