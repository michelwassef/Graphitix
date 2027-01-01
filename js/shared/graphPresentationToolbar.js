(function initGraphPresentationToolbar(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.chartStyle?.dimensionField && typeof require === 'function') require('./chartStyle.js');
  const chartStyle = Shared.chartStyle;
  const dimensions = chartStyle.dimensionField;
  const api = Shared.graphPresentationToolbar = Shared.graphPresentationToolbar || {};

  function isTitleDistance(value){
    return Shared.cartesianAxisPresentation?.isTitleDistance?.(value) === true;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TITLE_POSITION_ROLES = Object.freeze([
    ['title', 'Graph title'],
    ['xLabel', 'X-axis title'],
    ['yLabel', 'Y-axis title']
  ]);
  const TITLE_ROLE_BY_FONT_ROLE = Object.freeze({
    graphTitle: 'title',
    xTitle: 'xLabel',
    yTitle: 'yLabel'
  });
  const LEGEND_LAYOUT_FIELDS = Object.freeze([
    ['sampleWidthPx', 'Sample width (px)', {min: 1}],
    ['sampleGapPx', 'Text gap (px)', {min: 0}],
    ['rowGapPx', 'Row gap (px)', {min: 0}],
    ['rowPitchPx', 'Minimum pitch (px)', {min: 1}],
    ['labelWidthPx', 'Wrap labels at (px)', {min: 1, blank: 'No wrap limit'}],
    ['lineSpacingPx', 'Label line spacing (px)', {min: 1, blank: 'Automatic, follows the legend font size'}]
  ]);
  const LEGEND_SPACING_MODES = Object.freeze([
    ['auto', 'Automatic'],
    ['rowGapPx', 'Extra gap'],
    ['rowPitchPx', 'Minimum pitch']
  ]);

  const adapters = new Map();
  let panelEl = null;
  let titlePanel = null;
  let legendPanel = null;
  let titleFields = null;
  let legendFields = null;
  let entriesField = null;
  let entriesToggle = null;
  let entriesDropdown = null;
  let entriesOpen = false;
  const entriesListenerDocs = new WeakSet();
  let context = null;

  function resolveActiveTab(){
    try{
      return global.Main?.session?.getActiveTab?.() || null;
    }catch(_err){
      return null;
    }
  }

  function currentAdapter(){
    if(!context?.scopeId) return null;
    const adapter = adapters.get(context.scopeId) || null;
    if(!adapter) return null;
    const tab = resolveActiveTab();
    if(!tab || tab.id !== context.tabId || tab.type !== context.scopeId) return null;
    return adapter;
  }

  function titleRoleForTarget(target){
    const role = target?.dataset?.fontRole || target?.closest?.('[data-font-role]')?.dataset?.fontRole || null;
    if(!role) return null;
    if(target?.namespaceURI && target.namespaceURI !== SVG_NS && !target.closest?.('svg')) return null;
    return TITLE_ROLE_BY_FONT_ROLE[role] || null;
  }

  function isLegendTarget(target){
    if(!target) return false;
    const role = target.dataset?.fontRole || target.closest?.('[data-font-role]')?.dataset?.fontRole || null;
    const collection = target.dataset?.fontCollection || target.closest?.('[data-font-collection]')?.dataset?.fontCollection || null;
    if(role === 'legend' || collection === 'legend') return true;
    if(target.matches?.('[data-font-legend="1"]') || target.closest?.('[data-font-legend="1"]')) return true;
    return !!target.closest?.('[data-legend-viewport-content="true"]');
  }

  function createOptions(select, choices){
    // Presentation edits commit explicitly through the owner adapter.
    select.dataset.undoIgnore = '1';
    select.dataset.sessionIgnoreDirty = '1';
    for(const [value, caption] of choices){
      const option = select.ownerDocument.createElement('option');
      option.value = value;
      option.textContent = caption;
      select.appendChild(option);
    }
  }

  function markExplicitControl(input){
    input.dataset.undoIgnore = '1';
    input.dataset.sessionIgnoreDirty = '1';
    return input;
  }

  function createPresentationPanel(key, caption, ariaLabel){
    const toolbarApi = Shared.getWorkspaceToolbarApi?.() || Shared.workspaceToolbar;
    if(typeof toolbarApi?.createSubPanel !== 'function') return null;
    const parts = toolbarApi.createSubPanel({
      panelClass: `workspace-toolbar__panel--graph-presentation graph-presentation-panel graph-presentation-panel--${key}`,
      role: 'toolbar',
      ariaLabel,
      title: caption,
      rowClass: 'graph-presentation-panel__row'
    });
    if(!parts?.panel) return null;
    parts.panel.dataset.presentationPanel = key;
    parts.panel.hidden = true;
    return parts;
  }

  function createFieldLabel(doc, title){
    const label = doc.createElement('span');
    label.className = 'additional-line-controls-panel__field-label graph-presentation-toolbar__field-label';
    label.textContent = title;
    return label;
  }

  function buildTitlePanel(doc){
    const parts = createPresentationPanel('title', 'Title', 'Title position controls');
    if(!parts) return {panel: null, map: null};
    const map = {};
    for(const [role, title] of TITLE_POSITION_ROLES){
      const field = doc.createElement('label');
      field.className = 'additional-line-controls-panel__field graph-presentation-toolbar__field';
      const pair = doc.createElement('span');
      pair.className = 'graph-presentation-toolbar__pair';
      const mode = doc.createElement('select');
      mode.className = 'additional-line-controls-panel__input additional-line-controls-panel__input--select graph-presentation-toolbar__select';
      mode.dataset.titlePositionRole = role;
      mode.dataset.titlePositionField = 'mode';
      mode.setAttribute('aria-label', `${title} position`);
      createOptions(mode, [
        ['auto', 'Automatic'],
        ['free', 'Dragged'],
        ['center', 'Fixed distance'],
        ...(role === 'title' ? [] : [['outer-edge', 'From outer stroke']])
      ]);
      mode.querySelector('option[value="free"]').disabled = true;
      const distance = markExplicitControl(doc.createElement('input'));
      distance.type = 'number';
      distance.className = 'additional-line-controls-panel__input graph-presentation-toolbar__distance';
      distance.dataset.titlePositionRole = role;
      distance.dataset.titlePositionField = 'distance';
      distance.setAttribute('aria-label', `${title} distance in pixels`);
      dimensions.configure(distance, {unit: 'px', min: 0, blank: 'Previous or default distance'});
      mode.addEventListener('change', () => handleTitleModeChange(role));
      distance.addEventListener('change', () => handleTitleDistanceChange(role));
      const distanceLabel = doc.createElement('span');
      distanceLabel.className = 'graph-presentation-toolbar__distance-label';
      distanceLabel.textContent = 'Distance (px)';
      pair.append(mode, distanceLabel, distance);
      field.append(createFieldLabel(doc, title), pair);
      parts.row.appendChild(field);
      map[role] = {field, mode, distance};
    }
    return {panel: parts.panel, map};
  }

  function buildLegendPanel(doc){
    const parts = createPresentationPanel('legend', 'Legend', 'Legend layout controls');
    if(!parts) return {panel: null, map: null};
    const {panel, row} = parts;
    const map = {};
    const fieldElements = {};

    // The occurrence editor is a toolbar dropdown like Additional ticks/lines,
    // never a second toolbar row.
    entriesField = doc.createElement('div');
    entriesField.className = 'additional-line-controls-panel__field graph-presentation-toolbar__field graph-presentation-toolbar__field--entries';
    entriesField.dataset.presentationEntries = '1';
    entriesToggle = markExplicitControl(doc.createElement('button'));
    entriesToggle.type = 'button';
    entriesToggle.className = 'graph-presentation-toolbar__button';
    entriesToggle.textContent = 'Legend entries, labels & typography';
    entriesToggle.dataset.legendEntriesToggle = '1';
    entriesToggle.setAttribute('aria-expanded', 'false');
    entriesToggle.setAttribute('aria-haspopup', 'dialog');
    entriesToggle.setAttribute('aria-controls', 'graph-presentation-legend-entries-dialog');
    entriesDropdown = doc.createElement('div');
    entriesDropdown.id = 'graph-presentation-legend-entries-dialog';
    entriesDropdown.className = 'graph-presentation-toolbar__dropdown';
    entriesDropdown.dataset.legendMembershipControls = '1';
    entriesDropdown.dataset.legendTextControls = '1';
    entriesDropdown.setAttribute('role', 'dialog');
    entriesDropdown.setAttribute('aria-label', 'Legend entries, labels and typography');
    entriesDropdown.hidden = true;
    entriesDropdown.dataset.open = '0';
    entriesToggle.addEventListener('click', () => setLegendEntriesOpen(!entriesOpen));
    entriesField.addEventListener('keydown', evt => {
      if(evt.key !== 'Escape' || !entriesOpen) return;
      evt.preventDefault();
      evt.stopPropagation();
      setLegendEntriesOpen(false, { restoreFocus: true });
    });
    entriesField.append(entriesToggle, entriesDropdown);

    const matchField = doc.createElement('div');
    matchField.className = 'additional-line-controls-panel__field graph-presentation-toolbar__field workspace-toolbar__check-field';
    matchField.dataset.ribbonRowRole = 'dependent';
    const matchControl = doc.createElement('label');
    matchControl.className = 'workspace-toolbar__check';
    matchControl.title = 'Use the actual plotted marker size for each legend sample.';
    const match = markExplicitControl(doc.createElement('input'));
    match.type = 'checkbox';
    match.dataset.legendLayoutField = 'matchMarkers';
    match.setAttribute('aria-label', 'Match series marker sizes');
    const matchText = doc.createElement('span');
    matchText.textContent = 'Match series marker sizes';
    matchControl.append(match, matchText);
    matchField.appendChild(matchControl);
    map.matchMarkers = match;

    for(const [key, title, schema] of LEGEND_LAYOUT_FIELDS){
      const field = doc.createElement('label');
      field.className = 'additional-line-controls-panel__field graph-presentation-toolbar__field';
      const input = markExplicitControl(doc.createElement('input'));
      input.type = 'number';
      input.className = 'additional-line-controls-panel__input graph-presentation-toolbar__input';
      input.dataset.legendLayoutField = key;
      input.setAttribute('aria-label', title);
      dimensions.configure(input, {unit: 'px', ...schema});
      field.append(createFieldLabel(doc, title), input);
      fieldElements[key] = field;
      map[key] = input;
    }

    const spacingField = doc.createElement('label');
    spacingField.className = 'additional-line-controls-panel__field graph-presentation-toolbar__field';
    const spacing = doc.createElement('select');
    spacing.className = 'additional-line-controls-panel__input additional-line-controls-panel__input--select graph-presentation-toolbar__select';
    spacing.dataset.legendLayoutField = 'rowSpacingMode';
    spacing.setAttribute('aria-label', 'Row spacing');
    createOptions(spacing, LEGEND_SPACING_MODES);
    spacingField.append(createFieldLabel(doc, 'Row spacing'), spacing);
    map.rowSpacingMode = spacing;

    // Legend frame controls (border, pattern, transparency) are owned by
    // fontControls for their shared style and undo transaction.
    // mountLegendAppearance() places those real fields ahead of this list.
    // Reading order after the frame: entries editor, sample slot and its
    // marker-size shortcut, text and row spacing, wrapping, line spacing.
    // The spacing mode stays beside the numeric constraint it controls.
    row.append(
      entriesField,
      fieldElements.sampleWidthPx,
      matchField,
      fieldElements.sampleGapPx,
      spacingField,
      fieldElements.rowGapPx,
      fieldElements.rowPitchPx,
      fieldElements.labelWidthPx,
      fieldElements.lineSpacingPx
    );

    for(const control of [match, spacing, ...LEGEND_LAYOUT_FIELDS.map(([key]) => map[key])]){
      control.addEventListener('change', () => handleLegendLayoutChange(control));
    }
    return {panel, map};
  }

  function positionLegendEntriesDropdown(){
    if(!entriesDropdown || !entriesToggle || entriesDropdown.hidden) return;
    Shared.toolbarOverflow?.positionPopup?.(entriesDropdown, entriesToggle, {
      align: 'start',
      offset: 0,
      minWidth: 360,
      zIndex: 12050
    });
  }

  function setLegendEntriesOpen(open, options = {}){
    if(!entriesDropdown || !entriesToggle) return;
    const next = !!open;
    entriesOpen = next;
    entriesToggle.setAttribute('aria-expanded', next ? 'true' : 'false');
    entriesDropdown.hidden = !next;
    entriesDropdown.dataset.open = next ? '1' : '0';
    if(next){
      positionLegendEntriesDropdown();
      if(options.focus !== false){
        const control = entriesDropdown.querySelector('select:not(:disabled), input:not(:disabled), button:not(:disabled)');
        if(control && !control.closest('[hidden]')) control.focus();
      }
    }else{
      Shared.toolbarOverflow?.clearPopup?.(entriesDropdown);
      if(options.restoreFocus && entriesToggle.isConnected) entriesToggle.focus();
    }
  }

  function closeEntriesDropdown(){
    if(entriesOpen) setLegendEntriesOpen(false);
    else if(entriesDropdown){
      entriesDropdown.hidden = true;
      entriesDropdown.dataset.open = '0';
    }
    if(entriesToggle) entriesToggle.setAttribute('aria-expanded', 'false');
  }

  function ensureEntriesDocumentListener(doc){
    if(!doc || entriesListenerDocs.has(doc)) return;
    entriesListenerDocs.add(doc);
    doc.addEventListener('pointerdown', evt => {
      if(!entriesOpen || !entriesDropdown || entriesDropdown.hidden) return;
      if(entriesField?.contains?.(evt.target)) return;
      setLegendEntriesOpen(false);
    }, true);
  }

  function presentationPanels(){
    return [titlePanel, legendPanel].filter(Boolean);
  }

  function ensure(panel){
    if(!panel?.ownerDocument) return [];
    const doc = panel.ownerDocument;
    if(panelEl === panel && titlePanel?.ownerDocument === doc){
      return presentationPanels();
    }
    context = null;
    entriesField = null;
    entriesToggle = null;
    entriesDropdown = null;
    entriesOpen = false;
    panelEl = panel;
    const title = buildTitlePanel(doc);
    const legend = buildLegendPanel(doc);
    titlePanel = title.panel;
    titleFields = title.map;
    legendPanel = legend.panel;
    legendFields = legend.map;
    if(!titlePanel || !legendPanel) return [];
    ensureEntriesDocumentListener(doc);
    return presentationPanels();
  }

  function panels(panel){
    if(panel && panelEl && panel !== panelEl) return [];
    return presentationPanels();
  }

  // Legend frame controls own their style, picker, drag, and undo state in
  // fontControls. The Legend panel only moves those existing fields in front
  // of its layout controls, so every input keeps one owner and one listener
  // set. Repeated calls keep the same order without duplicating fields.
  function mountLegendAppearance(panel, fields){
    if(!panel || panel !== panelEl || !legendPanel) return false;
    const row = legendPanel.querySelector('.graph-presentation-panel__row');
    if(!row) return false;
    const mounted = (Array.isArray(fields) ? fields : [fields])
      .filter(field => field && field.nodeType === 1);
    if(!mounted.length) return false;
    if(mounted.every(field => row.contains(field) && field.closest('.ribbon-tray'))) return true;
    const owned = new Set(mounted);
    let anchor = row.firstChild;
    while(anchor && owned.has(anchor)) anchor = anchor.nextSibling;
    for(const field of mounted) row.insertBefore(field, anchor);
    return true;
  }

  function setPanelVisible(panel, visible){
    if(panel) panel.hidden = !visible;
  }

  function clearLegendOccurrenceHandlers(){
    const fields = entriesDropdown?.querySelector?.('.legend-occurrence-controls__fields');
    if(!fields) return;
    // The shared dropdown outlives each owner projection. Drop the last
    // owner's callbacks so a hidden toolbar retains no tab closures.
    fields.onLegendMembershipChange = null;
    fields.onLegendTextChange = null;
    fields.onLegendFontChange = null;
    fields.refreshLegendFonts = null;
  }

  function hideAll(){
    for(const panel of presentationPanels()) panel.hidden = true;
    if(entriesField) entriesField.hidden = true;
    closeEntriesDropdown();
    clearLegendOccurrenceHandlers();
    if(panelEl?.dataset) delete panelEl.dataset.graphPresentation;
  }

  function hide(){
    context = null;
    hideAll();
  }

  function projectTitlePositions(positions, roles){
    if(!titleFields) return;
    for(const [role] of TITLE_POSITION_ROLES){
      const parts = titleFields[role];
      const supported = Array.isArray(roles) && roles.includes(role);
      parts.field.hidden = !supported;
      parts.mode.disabled = !supported;
      if(!supported) continue;
      const value = positions?.[role] ?? null;
      const physical = isTitleDistance(value);
      // Graph-title placement uses the center reference; an imported
      // outer-edge reference renders identically, so project it as center.
      const reference = physical
        ? (role === 'title' && value.reference === 'outer-edge' ? 'center' : value.reference)
        : (value ? 'free' : 'auto');
      parts.mode.value = reference;
      parts.distance.hidden = !physical;
      parts.distance.disabled = !physical;
      dimensions.project(parts.distance, {authored: physical ? value.distancePx : null});
    }
  }

  function projectLegendLayout(value){
    if(!legendFields) return;
    const layout = chartStyle.normalizeLegendLayout(value);
    const spacing = layout?.rowPitchPx != null ? 'rowPitchPx'
      : layout?.rowGapPx != null ? 'rowGapPx' : 'auto';
    legendFields.matchMarkers.checked = layout?.matchMarkers === true;
    legendFields.rowSpacingMode.value = spacing;
    for(const [key] of LEGEND_LAYOUT_FIELDS){
      const input = legendFields[key];
      dimensions.project(input, {authored: layout?.[key] ?? null});
      if(key === 'rowGapPx' || key === 'rowPitchPx'){
        const active = key === spacing;
        input.disabled = !active;
        input.closest('label').hidden = !active;
      }
    }
  }

  function refreshContext(){
    if(!context || !titlePanel || !panelEl || panelEl.hidden){ hideAll(); return; }
    const tab = resolveActiveTab();
    const adapter = tab && tab.type === context.scopeId ? adapters.get(tab.type) : null;
    if(!tab || !adapter){ hideAll(); return; }
    context.tabId = tab.id;
    let visible = false;

    let titleData = null;
    if(context.titleRole && typeof adapter.titlePositions === 'function'){
      titleData = adapter.titlePositions(tab.id) || null;
    }
    const titleRoles = titleData
      ? (Array.isArray(titleData.roles) ? titleData.roles : TITLE_POSITION_ROLES.map(([role]) => role))
      : [];
    projectTitlePositions(titleData?.positions || null, titleRoles);
    const showTitle = !!titleData && titleRoles.length > 0;
    setPanelVisible(titlePanel, showTitle);
    visible = visible || showTitle;

    let legendData = null;
    if(context.legend && typeof adapter.legendLayout === 'function'){
      legendData = adapter.legendLayout(tab.id) || null;
    }
    const showLegend = !!(legendData && legendData.available !== false);
    projectLegendLayout(showLegend ? legendData.value : null);
    setPanelVisible(legendPanel, showLegend);
    visible = visible || showLegend;

    let showEntries = false;
    if(showLegend && entriesDropdown && typeof adapter.legendEntries === 'function'){
      const options = adapter.legendEntries(tab.id);
      if(options){
        showEntries = projectOwnedLegendMembershipControls(entriesDropdown, options) === true;
      }
    }
    if(entriesField) entriesField.hidden = !showEntries;
    if(!showEntries) closeEntriesDropdown();
    else if(entriesOpen) positionLegendEntriesDropdown();

    if(visible) panelEl.dataset.graphPresentation = '1';
    else delete panelEl.dataset.graphPresentation;
    if(showLegend){
      const root = panelEl.ownerDocument?.querySelector(`#${context.scopeId}Page:not([hidden])`) || null;
      projectPublishedLegendDimensions(root, context.scopeId);
    }
    Shared.toolbarOverflow?.refresh?.(panelEl);
  }

  function sync(request = {}){
    if(!panelEl || !titlePanel) return;
    const target = request.target && request.target.nodeType === 1 ? request.target : null;
    const scopeId = request.scopeId || null;
    const detached = !!target && target.isConnected === false;
    if(target && !detached && !target.closest?.('svg')){
      // Notes and other contenteditable targets share the font panel but do
      // not own graph presentation settings.
      context = null;
      hideAll();
      return;
    }
    if(target && !detached){
      context = {
        scopeId,
        titleRole: titleRoleForTarget(target),
        legend: request.legendSelected === true || isLegendTarget(target),
        tabId: null
      };
    } else if(!context || (scopeId && context.scopeId && context.scopeId !== scopeId)){
      context = null;
      hideAll();
      return;
    }
    if(scopeId) context.scopeId = scopeId;
    refreshContext();
  }

  function currentTitlePositions(){
    const adapter = currentAdapter();
    if(!adapter || typeof adapter.titlePositions !== 'function' || !context?.tabId) return null;
    return adapter.titlePositions(context.tabId)?.positions || null;
  }

  function handleTitleModeChange(role){
    const adapter = currentAdapter();
    const parts = titleFields?.[role];
    if(!adapter?.commitTitlePosition || !parts) return;
    const previous = currentTitlePositions()?.[role] ?? null;
    const mode = parts.mode.value;
    let next = null;
    if(mode === 'center' || mode === 'outer-edge'){
      next = {
        mode: 'distance',
        reference: mode,
        distancePx: isTitleDistance(previous) ? previous.distancePx : 20
      };
    } else if(mode !== 'auto'){
      refreshContext();
      return;
    }
    adapter.commitTitlePosition(context.tabId, role, next);
    refreshContext();
  }

  function handleTitleDistanceChange(role){
    const adapter = currentAdapter();
    const parts = titleFields?.[role];
    if(!adapter?.commitTitlePosition || !parts) return;
    const previous = currentTitlePositions()?.[role] ?? null;
    const field = dimensions.read(parts.distance);
    if(!field.valid){ refreshContext(); return; }
    const reference = ['center', 'outer-edge'].includes(parts.mode.value)
      ? parts.mode.value
      : (isTitleDistance(previous) ? previous.reference : 'center');
    const distancePx = field.value ?? (isTitleDistance(previous) ? previous.distancePx : 20);
    const next = Number.isFinite(distancePx)
      ? {mode: 'distance', reference, distancePx}
      : previous;
    adapter.commitTitlePosition(context.tabId, role, next);
    refreshContext();
  }

  function handleLegendLayoutChange(control){
    const adapter = currentAdapter();
    if(!adapter?.commitLegendLayout || !context?.tabId) return;
    const data = adapter.legendLayout(context.tabId);
    const current = chartStyle.normalizeLegendLayout(data?.value);
    const next = readLegendLayoutField(control, current);
    adapter.commitLegendLayout(context.tabId, next);
    refreshContext();
  }

  // Read and write one legend-layout field without inventing an authored
  // value for blank inputs. The result is always a normalized preference.
  function readLegendLayoutField(input, current){
    if(!input || !input.checkValidity()) return current;
    const key = input.dataset.legendLayoutField;
    if(key === 'rowSpacingMode'){
      const next = {...current};
      delete next.rowGapPx;
      delete next.rowPitchPx;
      // These are the neutral lower bounds of the two spacing constraints.
      if(input.value === 'rowGapPx') next.rowGapPx = current?.rowGapPx ?? 0;
      if(input.value === 'rowPitchPx') next.rowPitchPx = current?.rowPitchPx ?? 1;
      return chartStyle.normalizeLegendLayout(next);
    }
    const number = input.type === 'number' ? dimensions.read(input) : null;
    if(number && !number.valid) return current;
    const next = {...current, [key]: number ? number.value : input.checked};
    if(input.value !== '' && key === 'rowGapPx') delete next.rowPitchPx;
    if(input.value !== '' && key === 'rowPitchPx') delete next.rowGapPx;
    return chartStyle.normalizeLegendLayout(next);
  }

  // Effective dimensions are a projection of the accepted legend scene,
  // never another persisted authoring value. A mixed line pitch has no
  // single effective number to edit.
  function projectPublishedLegendDimensions(root, componentKey){
    if(!panelEl || !legendPanel || legendPanel.hidden || !context || context.scopeId !== componentKey) return;
    const legend = root?.querySelector?.(`#${componentKey}Svg [data-legend-effective-sample-width-px]`);
    if(!legend) return;
    for(const [key] of LEGEND_LAYOUT_FIELDS){
      const input = legendFields?.[key];
      if(!input) continue;
      const value = dimensions.optionalValue(legend.dataset['legendEffective' + key[0].toUpperCase() + key.slice(1)]);
      dimensions.refreshEffective(input, value,
        key === 'labelWidthPx' ? 'No wrap limit'
          : key === 'lineSpacingPx' && value == null ? 'Automatic (varies)' : 'Automatic');
    }
  }

  // The list is a projection of admitted owner occurrences. It must remain
  // usable when the entire legend, or every individual entry, is hidden.
  function projectLegendOccurrenceControls(host, entries, membership, preferences, onMembershipChange, onTextChange, typography){
    if(!host) return false;
    const doc = host.ownerDocument;
    const occurrenceModel = Shared.datasetPresentation.legendOccurrences;
    const plan = occurrenceModel.plan(entries, membership);
    const text = occurrenceModel.normalizeText(preferences);
    let fields = host.querySelector('.legend-occurrence-controls__fields');
    if(!fields){
      fields = doc.createElement('div');
      fields.className = 'legend-occurrence-controls__fields';
      fields.addEventListener('change', event => {
        const control = event.target;
        const row = control?.closest('[data-legend-text-occurrence]');
        if(!row || !control.isConnected || control.disabled) return;
        const id = row.dataset.legendTextOccurrence;
        if(control.matches('[data-legend-occurrence-id]')){
          fields.onLegendMembershipChange?.(id, control.value || null);
        }else if(control.matches('[data-legend-text-mode], [data-legend-custom-text]')){
          const mode = row.querySelector('[data-legend-text-mode]').value;
          const input = row.querySelector('[data-legend-custom-text]');
          fields.onLegendTextChange?.(id, mode === 'custom' ? {mode, text: input.value}
            : mode === 'source' ? {mode} : null);
        }else if(control.matches('[data-legend-font-field]')){
          const field = control.dataset.legendFontField;
          const result = field === 'fontSize' ? dimensions.read(control) : {valid: true, value: control.value || null};
          if(result.valid) fields.onLegendFontChange?.(id, field, result.value);
          else fields.refreshLegendFonts?.();
        }
      });
      host.appendChild(fields);
    }
    fields.onLegendMembershipChange = onMembershipChange;
    fields.onLegendTextChange = onTextChange;
    fields.onLegendFontChange = typography?.change;
    fields.refreshLegendFonts = typography?.refresh;
    const shape = JSON.stringify([!!onTextChange, !!typography, plan.map(entry => [entry.occurrenceId, entry.label, entry.membershipEditable])]);
    if(fields.dataset.legendShape !== shape){
      fields.dataset.legendShape = shape;
      const select = (caption, choices) => {
        const input = markExplicitControl(doc.createElement('select'));
        input.className = 'additional-line-controls-panel__input additional-line-controls-panel__input--select graph-presentation-toolbar__select';
        input.setAttribute('aria-label', caption);
        createOptions(input, choices);
        return input;
      };
      const labeled = (labelText, control) => {
        const field = doc.createElement('label');
        field.className = 'legend-occurrence-field';
        const label = doc.createElement('span');
        label.className = 'legend-occurrence-field__label';
        label.textContent = labelText;
        field.append(label, control);
        return field;
      };
      fields.replaceChildren(...plan.map(entry => {
        const row = doc.createElement('div');
        row.dataset.legendTextOccurrence = entry.occurrenceId || '';
        const caption = doc.createElement('span');
        const name = (entry.legendSlot + 1) + '. ' + entry.label;
        caption.textContent = name;
        caption.className = 'legend-occurrence-caption';
        const choices = [['', 'Automatic'], ['visible', 'Visible'], ['hidden', 'Hidden (keep slot)'], ['absent', 'Absent (omit slot)']];
        if(!entry.membershipEditable) choices.push(['unresolved', 'Unresolved']);
        const visibility = select('Legend entry ' + name, choices);
        visibility.dataset.legendOccurrenceId = entry.occurrenceId || '';
        row.append(caption, labeled('Entry', visibility));
        if(onTextChange){
          const mode = select('Legend text mode ' + name, [['', 'Automatic / retained'], ['source', 'Source title'], ['custom', 'Custom text']]);
          mode.dataset.legendTextMode = '1';
          const input = markExplicitControl(doc.createElement('input'));
          input.type = 'text';
          input.className = 'additional-line-controls-panel__input graph-presentation-toolbar__text-input';
          input.dataset.legendCustomText = '1';
          input.setAttribute('aria-label', 'Custom legend text ' + name);
          row.append(labeled('Label text', mode), input);
        }
        if(typography){
          const fontPanel = doc.createElement('div');
          fontPanel.className = 'legend-occurrence-typography';
          const size = markExplicitControl(doc.createElement('input'));
          size.className = 'additional-line-controls-panel__input graph-presentation-toolbar__number-input';
          dimensions.configure(size, {unit: 'pt', positive: true, blank: 'Inherit legend font size', placeholder: 'Inherit'});
          size.dataset.legendFontField = 'fontSize';
          size.setAttribute('aria-label', 'Legend font size (pt) ' + name);
          fontPanel.append(labeled('Size (pt)', size));
          for(const [field, title, choice] of [['fontWeight', 'Weight', 'bold'], ['fontStyle', 'Style', 'italic']]){
            const control = select('Legend ' + title.toLowerCase() + ' ' + name, [['', 'Inherit'], ['normal', 'Normal'], [choice, choice[0].toUpperCase() + choice.slice(1)]]);
            control.dataset.legendFontField = field;
            fontPanel.append(labeled(title, control));
          }
          row.append(fontPanel);
        }
        return row;
      }));
    }
    Array.from(fields.children).forEach((row, index) => {
      const entry = plan[index];
      const visibility = row.querySelector('[data-legend-occurrence-id]');
      visibility.disabled = !entry.membershipEditable;
      visibility.value = entry.membership === 'unresolved' ? 'unresolved' : entry.explicitMembership || '';
      const mode = row.querySelector('[data-legend-text-mode]');
      if(mode){
        const intent = text?.[entry.occurrenceId];
        const input = row.querySelector('[data-legend-custom-text]');
        mode.value = intent?.mode || '';
        mode.disabled = !entry.membershipEditable;
        const value = intent?.mode === 'custom' ? intent.text : String(entry.label ?? '');
        if(input !== doc.activeElement || input.hidden) input.value = value;
        input.hidden = intent?.mode !== 'custom';
        input.disabled = mode.disabled || input.hidden;
      }
      if(typography){
        const style = typography.read(entry.occurrenceId);
        const panel = row.querySelector('.legend-occurrence-typography');
        panel.title = typography.unbound ? 'Historical slot typography has no proven source identity. Edit it using the graph font toolbar.' : '';
        for(const control of panel.querySelectorAll('[data-legend-font-field]')){
          control.disabled = !entry.membershipEditable || typography.unbound;
          control.value = style?.[control.dataset.legendFontField] ?? '';
          if(control.dataset.legendFontField === 'fontSize') control.placeholder = style?.inheritedSize == null ? 'Inherit' : String(style.inheritedSize);
        }
      }
    });
    return plan.length > 0;
  }

  function projectOwnedLegendMembershipControls(host, options){
    const {tab, isActive, isLive, read, candidates, captureInitialPayload, project, afterCommit,
      readText, projectText, getSvgBox} = options;
    const occurrenceModel = Shared.datasetPresentation.legendOccurrences;
    const refresh = () => {
      if(!isActive() || !isLive()) return false;
      const entries = candidates();
      return projectLegendOccurrenceControls(host, entries, read(), readText?.(), change, readText && projectText ? changeText : null,
        getSvgBox && Shared.fontControls?.commitLegendOccurrenceTypography ? {
          unbound: occurrenceModel.hasUnboundXYFonts(tab.payload),
          read: id => Shared.fontControls.readLegendOccurrenceTypography(tab.payload?.config?.fontStyles, id, getSvgBox()),
          change: changeFont, refresh
        } : null);
    };
    const canEdit = id => isActive() && occurrenceModel.plan(candidates(), read())
      .some(entry => entry.occurrenceId === id && entry.membershipEditable);
    const change = (id, value) => {
      const committed = Shared.styleUndo.commitLegendMembership({tab, id, value, read, isLive,
        canEdit: () => canEdit(id),
        captureInitialPayload,
        project(membership){
          project(membership);
          refresh();
        },
        afterCommit
      });
      if(!committed) refresh();
    };
    const changeText = (id, value) => {
      const committed = Shared.styleUndo.commitLegendText({tab, id, value, read: readText, isLive,
        canEdit: () => canEdit(id), captureInitialPayload, afterCommit,
        project(text){ projectText(text); refresh(); }
      });
      if(!committed) refresh();
    };
    const changeFont = (id, field, value) => {
      if(!Shared.fontControls.commitLegendOccurrenceTypography({tab, id, field, value, svgBox: getSvgBox(), isLive,
        canEdit: () => canEdit(id), captureInitialPayload, project: refresh, afterCommit})) refresh();
    };
    return refresh();
  }

  function register(scopeId, adapter){
    if(!scopeId || !adapter || typeof adapter !== 'object') return false;
    adapters.set(String(scopeId), adapter);
    return true;
  }

  function refresh(){
    if(!panelEl || !titlePanel || panelEl.hidden || !context) return;
    refreshContext();
  }

  Object.assign(api, {
    register,
    ensure,
    panels,
    mountLegendAppearance,
    hide,
    sync,
    refresh,
    readLegendLayoutField,
    projectLegendOccurrenceControls,
    projectOwnedLegendMembershipControls,
    projectPublishedLegendDimensions
  });
})(typeof window !== 'undefined' ? window : globalThis);
