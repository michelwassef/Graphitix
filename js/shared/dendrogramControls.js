(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const dendrogramControls = Shared.dendrogramControls = Shared.dendrogramControls || {};

  let panelEl = null;
  let dendrogramLabelEl = null;
  let scopeSelect = null;
  let modeSelect = null;
  let thicknessInput = null;
  let colorInput = null;
  let colorLabel = null;
  let activeConfig = null;
  let activeHost = null;
  let hasDocListener = false;
  let applyingFromUndo = false;

  function resolveToolbarHost(scopeId){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.resolveHost === 'function'){
      return toolbarApi.resolveHost(scopeId);
    }
    return null;
  }

  function showToolbarHost(host, hostClass, ownerTabId){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.showHost === 'function'){
      toolbarApi.showHost(host, { hostClass, ownerTabId });
      return;
    }
    if(!host){ return; }
    host.style.display = 'flex';
    host.classList.add('font-toolbar-host--visible');
    if(hostClass){ host.classList.add(hostClass); }
  }

  function hideToolbarHost(host){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.hideHost === 'function'){
      toolbarApi.hideHost(host);
      return;
    }
    if(!host){ return; }
    host.classList.remove('font-toolbar-host--visible');
    host.style.display = 'none';
  }

  function clearHostSizing(host){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.clearHostSizing === 'function'){
      toolbarApi.clearHostSizing(host);
      return;
    }
    if(!host || !host.style){ return; }
    host.style.removeProperty('min-width');
    host.style.removeProperty('max-width');
    host.style.removeProperty('width');
  }

  function getUndoManager(){
    const manager = global.Shared?.undoManager;
    if(manager && typeof manager.recordStateChange === 'function'){
      return manager;
    }
    return null;
  }

  function normalizeTabId(value){
    const text = String(value || '').trim();
    return text || null;
  }

  function getActiveTabId(){
    try{
      return normalizeTabId(global.Main?.session?.getActiveTab?.()?.id);
    }catch(_err){
      return null;
    }
  }

  function resolveOwnerTabId(node){
    let cursor = node || null;
    while(cursor && cursor !== global.document){
      const tabId = normalizeTabId(
        cursor.dataset?.workspaceTabId
        || cursor.dataset?.tabId
        || cursor.getAttribute?.('data-workspace-tab-id')
        || cursor.getAttribute?.('data-tab-id')
      );
      if(tabId){
        return tabId;
      }
      cursor = cursor.parentElement || cursor.parentNode || null;
    }
    return null;
  }

  function resolveConfigOwnerTabId(config){
    return normalizeTabId(
      config?.ownerTabId
      || config?.tabId
      || resolveOwnerTabId(config?.target || config?.element || null)
    );
  }

  function isOwnerActive(config){
    const ownerTabId = resolveConfigOwnerTabId(config);
    const activeTabId = getActiveTabId();
    return !!ownerTabId && !!activeTabId && ownerTabId === activeTabId;
  }

  function configsMatch(a, b){
    if(!a || !b){ return false; }
    const orientationA = a.orientation || '';
    const orientationB = b.orientation || '';
    if(orientationA !== orientationB){ return false; }
    const scopeA = a.scopeId || '';
    const scopeB = b.scopeId || '';
    if(scopeA !== scopeB){ return false; }
    const tabA = resolveConfigOwnerTabId(a);
    const tabB = resolveConfigOwnerTabId(b);
    return !tabA && !tabB ? true : tabA === tabB;
  }

  function sanitizeModeValue(value){
    return value === 'fixed' ? 'fixed' : 'auto';
  }

  function sanitizeThicknessValue(value){
    if(value === null || value === undefined || value === ''){ return null; }
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0){ return null; }
    return numeric;
  }

  function sanitizeColorState(value){
    if(typeof value !== 'string'){ return null; }
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }

  function normalizeColorForCompare(value){
    const sanitized = sanitizeColorState(value);
    return sanitized ? sanitized.toLowerCase() : '';
  }

  function toColorInputValue(value){
    const sanitized = sanitizeColorState(value);
    if(!sanitized){ return '#3d3d3d'; }
    const normalized = sanitized.toLowerCase();
    if(/^#([0-9a-f]{6})$/.test(normalized)){
      return normalized;
    }
    if(/^#([0-9a-f]{3})$/.test(normalized)){
      const hex = normalized.slice(1);
      return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
    }
    return '#3d3d3d';
  }

  function getUndoScope(config){
    if(!config){ return null; }
    if(typeof config.undoScope === 'string' && config.undoScope){
      return config.undoScope;
    }
    if(typeof config.scopeId === 'string' && config.scopeId){
      return `${config.scopeId}GraphPanel`;
    }
    return null;
  }

  function updatePanelInputs(config){
    if(!panelEl || !config || !modeSelect || !thicknessInput || !colorInput){ return; }
    const orientationLabel = config.orientation === 'horizontal' ? 'Column Dendrogram' : 'Row Dendrogram';
    if(dendrogramLabelEl){
      dendrogramLabelEl.textContent = orientationLabel;
    }
    const scoped = typeof config.readScope === 'function';
    scopeSelect.hidden = !scoped;
    dendrogramLabelEl.hidden = scoped;
    if(scoped){
      const style = config.readScope(scopeSelect.value);
      if(!style) return;
      modeSelect.querySelector('option[value=""]').hidden = style.mode !== null;
      modeSelect.value = style.mode ?? '';
      modeSelect.disabled = false;
      thicknessInput.value = style.thicknessPt ?? '';
      thicknessInput.placeholder = style.thicknessPt === null ? 'Mixed' : '';
      thicknessInput.disabled = false;
      colorInput.value = toColorInputValue(style.color);
      colorInput.title = style.color === null ? 'Mixed colors' : '';
      if(colorLabel) colorLabel.textContent = style.color === null ? 'Color (mixed)' : 'Color';
      return;
    }
    modeSelect.querySelector('option[value=""]').hidden = true;
    thicknessInput.placeholder = '';
    colorInput.title = '';
    if(colorLabel) colorLabel.textContent = 'Color';
    const mode = sanitizeModeValue(config.getMode ? config.getMode() : 'fixed');
    modeSelect.value = mode;
    modeSelect.disabled = typeof config.onModeChange !== 'function';
    const thicknessValueRaw = config.getThickness ? config.getThickness() : null;
    const thicknessValue = sanitizeThicknessValue(thicknessValueRaw);
    thicknessInput.value = thicknessValue === null ? '' : String(thicknessValue);
    thicknessInput.disabled = typeof config.onThicknessChange !== 'function';
    const colorValueRaw = config.getColor ? config.getColor() : null;
    colorInput.value = toColorInputValue(colorValueRaw);
  }

  function syncPanelInputsFromConfig(config){
    if(!panelEl || panelEl.dataset.open !== '1'){ return; }
    if(!configsMatch(activeConfig, config)){ return; }
    updatePanelInputs(activeConfig);
  }

  function recordDendrogramStateChange(config, type, previousValue, nextValue, applyFn, equals){
    const manager = getUndoManager();
    if(!manager){ return; }
    const compare = typeof equals === 'function'
      ? equals
      : ((a, b) => (a === b) || (a === null && b === null));
    if(compare(previousValue, nextValue)){ return; }
    const parts = ['dendrogram'];
    if(config?.scopeId){ parts.push(config.scopeId); }
    if(config?.orientation){ parts.push(config.orientation); }
    parts.push(type);
    const label = parts.filter(Boolean).join(':');
    manager.recordStateChange({
      label,
      scope: getUndoScope(config),
      from: previousValue,
      to: nextValue,
      equals: compare,
      apply(value){
        applyingFromUndo = true;
        try{
          if(typeof applyFn === 'function'){
            applyFn(value);
          }
        }finally{
          applyingFromUndo = false;
        }
        syncPanelInputsFromConfig(config);
        return true;
      }
    });
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function logDebug(message, payload){
    console.debug('Debug: dendrogramControls ' + message, payload || {});
  }

  function ensureDocumentListener(){
    if(hasDocListener || !global.document){ return; }
    global.document.addEventListener('click', evt => {
      if(!panelEl || panelEl.dataset.open !== '1'){ return; }
      const target = evt.target;
      if(panelEl.contains(target)){ return; }
      if(target?.dataset?.dendrogramControl === '1'){ return; }
      if(typeof Shared.isColorPickerOpenFor === 'function' && Shared.isColorPickerOpenFor(panelEl)){ return; }
      if(target?.closest && (target.closest('.shared-color-picker') || target.closest('[data-font-controls-overlay="1"]'))){ return; }
      closePanel('outside');
    });
    hasDocListener = true;
    logDebug('document listener attached');
  }

  function ensurePanel(){
    if(panelEl || !global.document){ return panelEl; }
    const doc = global.document;
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    const panelParts = toolbarApi.createSubPanel({
      title: 'Dendrogram',
      panelClass: 'dendrogram-controls-panel',
      rowClass: 'dendrogram-controls-panel__row',
      role: 'toolbar',
      ariaLabel: 'Dendrogram controls'
    });
    panelEl = panelParts.panel;
    panelEl.dataset.open = '0';
    panelEl.hidden = true;
    const row = panelParts.row;

    const dendrogramGroup = doc.createElement('div');
    dendrogramGroup.className = 'dendrogram-controls-panel__summary';
    const dendrogramLabelTitle = doc.createElement('span');
    dendrogramLabelTitle.className = 'dendrogram-controls-panel__summary-label';
    dendrogramLabelTitle.textContent = 'Scope';
    dendrogramLabelEl = doc.createElement('span');
    dendrogramLabelEl.className = 'dendrogram-controls-panel__summary-value';
    dendrogramGroup.appendChild(dendrogramLabelTitle);
    dendrogramGroup.appendChild(dendrogramLabelEl);
    scopeSelect = doc.createElement('select');
    scopeSelect.className = 'dendrogram-controls-panel__input dendrogram-controls-panel__input--select';
    scopeSelect.setAttribute('aria-label', 'Scope');
    scopeSelect.setAttribute('data-undo-ignore', '1');
    for(const [value, label] of [['row', 'Row'], ['column', 'Column'], ['both', 'Row + column']]){
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = label;
      scopeSelect.appendChild(option);
    }
    scopeSelect.addEventListener('change', () => {
      if(activeConfig && isOwnerActive(activeConfig)) updatePanelInputs(activeConfig);
    });
    dendrogramGroup.appendChild(scopeSelect);
    row.appendChild(dendrogramGroup);

    modeSelect = doc.createElement('select');
    modeSelect.className = 'dendrogram-controls-panel__input dendrogram-controls-panel__input--select';
    modeSelect.setAttribute('data-undo-ignore','1');
    const mixedMode = doc.createElement('option');
    mixedMode.value = '';
    mixedMode.textContent = 'Mixed';
    mixedMode.disabled = true;
    mixedMode.hidden = true;
    modeSelect.appendChild(mixedMode);
    [
      { value: 'auto', label: 'Auto' },
      { value: 'fixed', label: 'Fixed' }
    ].forEach(entry => {
      const option = doc.createElement('option');
      option.value = entry.value;
      option.textContent = entry.label;
      modeSelect.appendChild(option);
    });
    const modeFieldParts = toolbarApi.createLabeledField({
      fieldClass: 'dendrogram-controls-panel__field',
      label: 'Thickness mode',
      labelClass: 'dendrogram-controls-panel__field-label',
      control: modeSelect
    });
    row.appendChild(modeFieldParts.field);

    thicknessInput = doc.createElement('input');
    thicknessInput.type = 'number';
    thicknessInput.min = '0.25';
    thicknessInput.max = '10';
    thicknessInput.step = '0.25';
    thicknessInput.placeholder = '1';
    thicknessInput.className = 'dendrogram-controls-panel__input';
    thicknessInput.classList.add('dendrogram-controls-panel__input--small');
    thicknessInput.setAttribute('data-undo-ignore','1');
    const thicknessFieldParts = toolbarApi.createLabeledField({
      fieldClass: 'dendrogram-controls-panel__field dendrogram-controls-panel__field--numeric',
      label: 'Thickness (pt)',
      labelClass: 'dendrogram-controls-panel__field-label',
      control: thicknessInput
    });
    row.appendChild(thicknessFieldParts.field);

    colorInput = doc.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'dendrogram-controls-panel__color-input';
    colorInput.setAttribute('data-undo-ignore','1');
    const colorFieldParts = toolbarApi.createLabeledField({
      fieldClass: 'dendrogram-controls-panel__field dendrogram-controls-panel__field--color',
      label: 'Color',
      labelClass: 'dendrogram-controls-panel__field-label',
      control: colorInput
    });
    colorLabel = colorFieldParts.field.querySelector('.dendrogram-controls-panel__field-label');
    row.appendChild(colorFieldParts.field);

    if(typeof Shared.attachColorPickerNear === 'function'){
      Shared.attachColorPickerNear(colorInput);
    }

    modeSelect.addEventListener('change', () => {
      if(applyingFromUndo || !activeConfig){ return; }
      const config = activeConfig;
      if(config.commitScope){
        if(modeSelect.value) config.commitScope(scopeSelect.value, {mode: sanitizeModeValue(modeSelect.value)});
        updatePanelInputs(config);
        return;
      }
      const previousMode = sanitizeModeValue(config.getMode ? config.getMode() : 'fixed');
      const requestedMode = sanitizeModeValue(modeSelect.value);
      if(config.onModeChange){
        config.onModeChange(requestedMode);
      }
      const nextMode = sanitizeModeValue(config.getMode ? config.getMode() : requestedMode);
      syncPanelInputsFromConfig(config);
      recordDendrogramStateChange(
        config,
        'mode',
        previousMode,
        nextMode,
        value => {
          if(config.onModeChange){
            config.onModeChange(value);
          }
        }
      );
    });

    let thicknessInteraction = null;
    const applyThicknessFromInput = commit => {
      if(applyingFromUndo || !activeConfig){ return; }
      const config = activeConfig;
      if(config.commitScope){
        if(commit){
          const thicknessPt = sanitizeThicknessValue(thicknessInput.value);
          if(thicknessPt !== null) config.commitScope(scopeSelect.value, {mode: 'fixed', thicknessPt});
          updatePanelInputs(config);
        }
        return;
      }
      if(!thicknessInteraction || thicknessInteraction.config !== config){
        thicknessInteraction = {
          config,
          previousValue: sanitizeThicknessValue(config.getThickness ? config.getThickness() : null)
        };
      }
      const raw = thicknessInput.value;
      const requestedValue = sanitizeThicknessValue(raw);
      const previousMode = sanitizeModeValue(config.getMode ? config.getMode() : 'fixed');
      logDebug('thickness change', {
        raw,
        numeric: requestedValue,
        phase: commit ? 'commit' : 'live'
      });
      if(requestedValue !== null && previousMode !== 'fixed' && config.onModeChange){
        config.onModeChange('fixed');
        const nextMode = sanitizeModeValue(config.getMode ? config.getMode() : 'fixed');
        recordDendrogramStateChange(
          config,
          'mode',
          previousMode,
          nextMode,
          value => config.onModeChange?.(value)
        );
      }
      if(config.onThicknessChange){
        config.onThicknessChange(requestedValue);
      }
      const nextValue = sanitizeThicknessValue(config.getThickness ? config.getThickness() : requestedValue);
      syncPanelInputsFromConfig(config);
      if(!commit){
        return;
      }
      const previousValue = thicknessInteraction.previousValue;
      thicknessInteraction = null;
      recordDendrogramStateChange(
        config,
        'thickness',
        previousValue,
        nextValue,
        value => {
          if(config.onThicknessChange){
            config.onThicknessChange(value);
          }
        }
      );
    };
    thicknessInput.addEventListener('input', () => {
      if(toolbarApi.getNumericWheelPhase?.(thicknessInput) === 'live'){
        applyThicknessFromInput(false);
      }
    });
    thicknessInput.addEventListener('change', () => applyThicknessFromInput(true));
    toolbarApi?.bindNumericWheelEnd?.(thicknessInput, detail => {
      if(detail.committed !== true){
        thicknessInteraction = null;
      }
    });

    colorInput.addEventListener('change', () => {
      const config = activeConfig;
      if(!config?.commitScope || !isOwnerActive(config)) return;
      config.commitScope(scopeSelect.value, {color: sanitizeColorState(colorInput.value)});
      updatePanelInputs(config);
    });
    colorInput.addEventListener('input', () => {
      if(applyingFromUndo || !activeConfig || activeConfig.commitScope){ return; }
      const config = activeConfig;
      const previousValue = sanitizeColorState(config.getColor ? config.getColor() : null);
      const raw = colorInput.value || null;
      const requestedValue = sanitizeColorState(raw);
      logDebug('color change',{ value: requestedValue });
      if(config.onColorChange){
        config.onColorChange(requestedValue);
      }
      const nextValue = sanitizeColorState(config.getColor ? config.getColor() : null);
      syncPanelInputsFromConfig(config);
      recordDendrogramStateChange(
        config,
        'color',
        previousValue,
        nextValue,
        value => {
          if(config.onColorChange){
            config.onColorChange(value);
          }
        },
        (a, b) => normalizeColorForCompare(a) === normalizeColorForCompare(b)
      );
    });

    ensureDocumentListener();
    logDebug('panel created');
    return panelEl;
  }

  function updateOverlayBounds(target, overlay, padding){
    if(!target || !overlay || typeof target.getBBox !== 'function'){ return null; }
    let bbox;
    try {
      bbox = target.getBBox();
    } catch(err){
      logDebug('overlay bbox failed',{ error: err && err.message });
      return null;
    }
    if(!bbox || !Number.isFinite(bbox.width) || !Number.isFinite(bbox.height)){ return null; }
    const pad = Number.isFinite(padding) ? padding : 5;
    const inflate = Math.max(2, pad);
    const width = Math.max(1, bbox.width + inflate * 2);
    const height = Math.max(1, bbox.height + inflate * 2);
    overlay.setAttribute('x', String(bbox.x - inflate));
    overlay.setAttribute('y', String(bbox.y - inflate));
    overlay.setAttribute('width', String(width));
    overlay.setAttribute('height', String(height));
    return { width, height, inflate };
  }

  function ensureDendrogramOverlay(dendrogramElement){
    if(!dendrogramElement || dendrogramElement.__dendrogramControlOverlay){
      if(dendrogramElement && dendrogramElement.__dendrogramControlOverlay){
        const info = dendrogramElement.__dendrogramControlOverlay;
        updateOverlayBounds(dendrogramElement, info.element, info.padding);
        return info;
      }
      return null;
    }
    const svg = dendrogramElement.ownerSVGElement;
    if(!svg || typeof svg.ownerDocument?.createElementNS !== 'function'){ return null; }
    const overlay = svg.ownerDocument.createElementNS(SVG_NS, 'rect');
    overlay.setAttribute('fill', 'transparent');
    overlay.setAttribute('pointer-events', 'fill');
    overlay.dataset.dendrogramControl = '1';
    overlay.style.cursor = 'pointer';
    const parent = dendrogramElement.parentNode;
    if(parent && typeof parent.insertBefore === 'function'){
      parent.insertBefore(overlay, dendrogramElement.nextSibling);
    } else {
      logDebug('overlay missing parent',{ hasParent: !!parent });
      return null;
    }
    const padding = 6;
    const bounds = updateOverlayBounds(dendrogramElement, overlay, padding);
    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(() => { updateOverlayBounds(dendrogramElement, overlay, padding); })
      : null;
    if(observer){
      observer.observe(dendrogramElement, { attributes: true, subtree: true });
    }
    let removalObserver = null;
    if(parent && typeof MutationObserver === 'function'){
      removalObserver = new MutationObserver(records => {
        for(let i = 0; i < records.length; i += 1){
          const record = records[i];
          if(record.type !== 'childList'){ continue; }
          const removed = Array.from(record.removedNodes || []);
          if(removed.includes(dendrogramElement) || removed.includes(overlay)){
            if(observer){ observer.disconnect(); }
            if(removalObserver){ removalObserver.disconnect(); }
            overlay.remove();
            dendrogramElement.__dendrogramControlOverlay = null;
            return;
          }
        }
      });
      removalObserver.observe(parent, { childList: true });
    }
    const overlayInfo = {
      element: overlay,
      observer,
      removalObserver,
      padding,
      meta: bounds
    };
    dendrogramElement.__dendrogramControlOverlay = overlayInfo;
    logDebug('dendrogram overlay ensured',{ inflate: bounds ? bounds.inflate : null });
    return overlayInfo;
  }

  function closePanel(reason){
    if(!panelEl){ return; }
    panelEl.hidden = true;
    panelEl.dataset.open = '0';
    if(activeHost){
      activeHost.classList.remove('font-toolbar-host--dendrogram');
      const fontPanel = activeHost.querySelector('.font-controls-panel');
      const axisPanel = activeHost.querySelector('.axis-controls-panel');
      const significancePanel = activeHost.querySelector('.significance-controls-panel');
      const additionalLinePanel = activeHost.querySelector('.additional-line-controls-panel');
      const gridPanel = activeHost.querySelector('.grid-controls-panel');
      const hasEmbeddedForm = !!activeHost.querySelector('.workspace-toolbar__form, .box-point-controls, [data-point-controls=\"1\"]');
      const additionalLineOpen = !!(additionalLinePanel && additionalLinePanel.dataset.open === '1');
      if((!fontPanel || fontPanel.dataset.open !== '1')
        && (!axisPanel || axisPanel.dataset.open !== '1')
        && (!significancePanel || significancePanel.dataset.open !== '1')
        && (!gridPanel || gridPanel.dataset.open !== '1')
        && !additionalLineOpen
        && !hasEmbeddedForm){
        hideToolbarHost(activeHost);
      }
    }
    try {
      const editHighlight = Shared.editHighlight;
      if(editHighlight && typeof editHighlight.clearDendrogram === 'function'){
        editHighlight.clearDendrogram(reason || 'close');
        logDebug('dendrogram highlight cleared via close', { reason });
      }
    } catch(highlightErr){
      console.error('dendrogramControls closePanel highlight error', highlightErr);
    }
    logDebug('panel closed',{ reason });
    activeConfig = null;
    activeHost = null;
  }

  function openPanel(config){
    const ownerTabId = resolveConfigOwnerTabId(config);
    if(!config || !ownerTabId || !isOwnerActive({ ...config, ownerTabId })){
      return false;
    }
    config = { ...config, ownerTabId };
    ensurePanel();
    if(!panelEl){ return false; }
    try {
      const fontControls = global.Shared?.fontControls;
      if(fontControls && typeof fontControls.close === 'function'){
        fontControls.close('dendrogram-open');
        logDebug('font controls closed before dendrogram open');
      }
    } catch(fontErr){
      console.error('dendrogramControls openPanel fontControls.close error', fontErr);
    }
    try {
      const axisControls = global.Shared?.axisControls;
      if(axisControls && typeof axisControls.close === 'function'){
        axisControls.close('dendrogram-open');
        logDebug('axis controls closed before dendrogram open');
      }
    } catch(axisErr){
      console.error('dendrogramControls openPanel axisControls.close error', axisErr);
    }
    activeConfig = config;
    const host = resolveToolbarHost(config.scopeId);
    if(host){
      if(host.__heatmapPaletteDocClickHandler && global.document){
        global.document.removeEventListener('click', host.__heatmapPaletteDocClickHandler, true);
        host.__heatmapPaletteDocClickHandler = null;
      }
      Shared.getWorkspaceToolbarApi().mountPanels(host, [panelEl]);
      clearHostSizing(host);
      showToolbarHost(host, 'font-toolbar-host--dendrogram', resolveConfigOwnerTabId(config));
      activeHost = host;
    } else {
      activeHost = null;
      logDebug('host unavailable for open',{ scopeId: config.scopeId });
    }
    scopeSelect.value = config.orientation === 'vertical' ? 'row' : 'column';
    updatePanelInputs(config);
    panelEl.hidden = false;
    panelEl.dataset.open = '1';
    logDebug('panel opened',{ orientation: config.orientation, scopeId: config.scopeId });
    return true;
  }

  function registerDendrogramElement(element, config){
    if(!element || !config){ return; }
    const registeredConfig = {
      ...config,
      ownerTabId: resolveConfigOwnerTabId({ ...config, target: config.target || element })
    };
    element.__dendrogramControlConfig = registeredConfig;
    element.dataset.dendrogramControl = '1';
    element.style.cursor = 'pointer';
    const overlayInfo = ensureDendrogramOverlay(element);
    const handler = evt => {
      evt.preventDefault();
      evt.stopPropagation();
      const liveConfig = element.__dendrogramControlConfig || registeredConfig;
      if(!isOwnerActive(liveConfig)){ return; }
      logDebug('dendrogram clicked',{ orientation: liveConfig.orientation, scopeId: liveConfig.scopeId });
      try {
        const editHighlight = Shared.editHighlight;
        if(editHighlight && typeof editHighlight.highlightDendrogram === 'function'){
          editHighlight.highlightDendrogram(element, { overlay: overlayInfo ? overlayInfo.element : null });
          logDebug('dendrogram highlight requested',{ orientation: config.orientation, scopeId: config.scopeId });
        }
      } catch(highlightErr){
        console.error('dendrogramControls registerDendrogramElement highlight error', highlightErr);
      }
      openPanel({
        orientation: liveConfig.orientation,
        scopeId: liveConfig.scopeId,
        ownerTabId: liveConfig.ownerTabId,
        readScope: liveConfig.readScope,
        commitScope: liveConfig.commitScope,
        getMode: liveConfig.getMode,
        getThickness: liveConfig.getThickness,
        getColor: liveConfig.getColor,
        onModeChange: liveConfig.onModeChange,
        onThicknessChange: liveConfig.onThicknessChange,
        onColorChange: liveConfig.onColorChange
      });
    };
    element.addEventListener('click', handler);
    if(overlayInfo){
      overlayInfo.element.__dendrogramControlConfig = registeredConfig;
      overlayInfo.element.addEventListener('click', handler);
    }
    logDebug('dendrogram element registered',{ orientation: config.orientation, scopeId: config.scopeId, overlay: overlayInfo ? overlayInfo.meta : null });
  }

  dendrogramControls.refresh = tabId => {
    if(activeConfig?.ownerTabId === tabId && isOwnerActive(activeConfig)) syncPanelInputsFromConfig(activeConfig);
  };

  dendrogramControls.deactivateTab = function deactivateTab(tabLike, meta = {}){
    const tabId = normalizeTabId(tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike);
    if(!tabId || !activeConfig || resolveConfigOwnerTabId(activeConfig) !== tabId){
      return false;
    }
    closePanel(meta.reason || 'owner-deactivated');
    return true;
  };

  dendrogramControls.ensurePanel = ensurePanel;
  dendrogramControls.registerDendrogramElement = registerDendrogramElement;
  dendrogramControls.close = closePanel;
  dendrogramControls.updateOverlayBounds = updateOverlayBounds;
})(typeof window !== 'undefined' ? window : globalThis);
