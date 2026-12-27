// Shared helper for component panel layout, resizers, and wrapper styling
// Exposes Shared.componentLayout.createStandardPanels(config)
// Layout serialization policy:
// layout.json is the authoritative graph-frame sizing state. Component payloads
// may carry graph sizing metadata for portable/archive restore, but renderer
// internals must not become frame-size authorities. The surrounding panel split
// is stored as a viewport-relative proportion so it can be recomputed on load.
(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  function debugLog(...args){
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      console.debug(...args);
    }
  }
  const componentLayout = Shared.componentLayout = Shared.componentLayout || {};
  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const graphSizing = Shared.graphSizing = Shared.graphSizing || {};

  const layoutRegistry = componentLayout.__registry = componentLayout.__registry || {};
  const pendingScheduleSuppressions = componentLayout.__pendingScheduleSuppressions = componentLayout.__pendingScheduleSuppressions || {};

  const PANEL_LAYOUT_STYLE_PROPS = [
    'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
    'flex', 'flexBasis', 'overflow', 'visibility'
  ];
  const PANEL_LAYOUT_DATASET_KEYS = new Set([
    'panelManualWidth', 'panelDefaultWidth', 'panelMinWidth', 'panelSplitCollapsed', 'resizerTableWidth'
  ]);
  // Published renderer metadata is not an independent layout setting.
  const isDerivedPresentationKey = key => key === 'colorScheme'
    || /^(graphContent|graphPresentation|cartesianLayout)/.test(key)
    // Historical Box frame diagnostics had no consumer and duplicated the
    // authored graph/resizer dimensions. Old snapshots cannot restore them
    // as independent layout settings.
    || /^boxRenderFrame(?:WidthPx|HeightPx|AspectLocked|AspectRatio)$/.test(key);
  const isPanelResizeSource = source => source === 'panel-drag' || source === 'panel-keyboard';

  // Figure-owned controls that also configure an analysis. When Statistics is
  // shown without Graph, move the existing bound node into its Statistics host
  // and restore its original home otherwise. Keep one binding per control.
  const REGION_SHARED_CONTROL_HOSTS = Object.freeze({
    pca: Object.freeze([{ source: '#pcaMethodCtl', host: '#pcaStatsAlgorithmHost' }]),
    surface: Object.freeze([{ source: '#surfaceInterpretationFieldset', host: '#surfaceStatsInterpretationHost' }]),
    heatmap: Object.freeze([{ source: '#heatmapClusteringFieldset', host: '#heatmapStatsClusteringHost' }]),
    roc: Object.freeze([{ source: '#rocClassificationFieldset', host: '#rocStatsClassificationHost' }]),
    hist: Object.freeze([{ source: '#histBinsFieldset', host: '#histStatsBinsHost' }])
  });

  function projectRegionSharedControls(graphPanel, tab, visibility){
    const entries = REGION_SHARED_CONTROL_HOSTS[tab?.type];
    if(!entries || !graphPanel?.querySelector) return;
    const statisticsOnly = !visibility.graph && visibility.statistics;
    for(const { source: sourceSelector, host: hostSelector } of entries){
      const control = graphPanel.querySelector(sourceSelector);
      const host = graphPanel.querySelector(hostSelector);
      if(!control || !host) continue;
      const active = control.ownerDocument?.activeElement;
      const hadFocus = !!active && control.contains(active);
      let moved = false;
      if(statisticsOnly){
        if(control.parentElement !== host){
          if(!control.__panelVisibilityHome){
            control.__panelVisibilityHome = { parent: control.parentElement, next: control.nextSibling };
          }
          host.appendChild(control);
          moved = true;
        }
        host.hidden = false;
      }else{
        const home = control.__panelVisibilityHome;
        if(home?.parent?.isConnected && control.parentElement === host){
          const next = home.next && home.next.parentNode === home.parent ? home.next : null;
          home.parent.insertBefore(control, next);
          moved = true;
        }
        delete control.__panelVisibilityHome;
        host.hidden = true;
      }
      if(moved && hadFocus && active?.isConnected){
        active.focus?.({ preventScroll: true });
      }
    }
  }

  componentLayout.getPanelVisibility = function getPanelVisibility(tab){
    const preference = global.Main?.session?.readPanelVisibility?.(tab);
    const input = tab?.payload?.config?.inputData;
    const statisticsAvailable = input === undefined
      || Shared.summaryData?.supportsIndependentMeanInference?.(tab.type, input) === true
      || Shared.summaryData?.supportsXYMeanRegression?.(tab.type, input) === true;
    return {
      graph: preference?.graph !== false,
      statistics: preference?.statistics !== false && statisticsAvailable,
      statisticsAvailable
    };
  };

  function projectPanelRegions(graphPanel, tab){
    const visibility = componentLayout.getPanelVisibility(tab);
    const wrap = graphPanel?.parentElement;
    if(!wrap) return visibility;
    const dataOnly = !visibility.graph && !visibility.statistics;
    const focus = graphPanel.ownerDocument.activeElement;
    const focusedRegion = graphPanel.contains(focus) && focus?.closest('[data-workspace-region]');
    if(focusedRegion && (dataOnly || visibility[focusedRegion.dataset.workspaceRegion] === false)){
      graphPanel.closest('.workspace-page')?.focus({ preventScroll: true });
    }
    graphPanel.toggleAttribute('data-workspace-graph-hidden', !visibility.graph);
    graphPanel.toggleAttribute('data-workspace-statistics-hidden', !visibility.statistics);
    wrap.toggleAttribute('data-workspace-data-only', dataOnly);
    projectRegionSharedControls(graphPanel, tab, visibility);
    return visibility;
  }

  function normalizeWorkspaceTableFraction(value){
    if(value == null || value === ''){ return null; }
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1
      ? numeric
      : null;
  }

  function normalizeExpandedTableFraction(value){
    const fraction = normalizeWorkspaceTableFraction(value);
    return fraction !== null && fraction > 0 && fraction < 1 ? fraction : null;
  }

  function ensurePanelHeader(host, className){
    let header = host.querySelector(`:scope > .${className}`);
    if(!header){
      header = host.ownerDocument.createElement('div');
      header.className = className;
      host.prepend(header);
    }
    return header;
  }

  function ensureWorkspacePanelHeaders(tableHost, graphPanel){
    tableHost.classList.add('workspace-input-host');
    const inputHeader = ensurePanelHeader(tableHost, 'workspace-input-header');
    const tabs = tableHost.querySelector(':scope > .data-view-tabs');
    if(tabs){ inputHeader.prepend(tabs); }
    return {
      inputHeader,
      graphHeader: ensurePanelHeader(graphPanel, 'workspace-panel-header')
    };
  }

  function projectPanelActions(tablePanel, graphPanel, fraction, focusedAction){
    const inputHeader = tablePanel?.querySelector('.workspace-input-header');
    const graphHeader = graphPanel?.querySelector(':scope > .workspace-panel-header');
    if(!inputHeader || !graphHeader){ return; }
    const actions = inputHeader.querySelector(':scope > .workspace-panel-actions')
      || graphHeader.querySelector(':scope > .workspace-panel-actions');
    if(!actions){ return; }
    // Reserve room for a readable portion of the scrollable tab strip.
    // Width determines the host only; CSS owns all positioning.
    const minInputWidth = actions.offsetWidth + 64;
    const useInput = fraction === 1 || (fraction !== 0
      && inputHeader.parentElement.clientWidth >= minInputWidth);
    const target = useInput ? inputHeader : graphHeader;
    if(actions.parentElement !== target){
      target.appendChild(actions);
      if(focusedAction && actions.contains(focusedAction)){
        focusedAction.focus({ preventScroll: true });
      }
    }
    for(const button of actions.querySelectorAll('button[data-panel-target]')){
      const pressed = fraction === Number(button.dataset.panelTarget);
      button.setAttribute('aria-pressed', String(pressed));
      button.title = pressed
        ? (button.dataset.panelTarget === '0' ? 'Show input table' : 'Restore split view')
        : button.getAttribute('aria-label');
    }
  }

  function parsePanelPixelValue(value){
    const text = String(value == null ? '' : value);
    const pixelValues = text.match(/-?\d+(?:\.\d+)?px/g);
    const numeric = pixelValues?.length
      ? Number.parseFloat(pixelValues[pixelValues.length - 1])
      : (/^\s*-?\d+(?:\.\d+)?\s*$/.test(text) ? Number.parseFloat(text) : NaN);
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : NaN;
  }

  function setPanelSplitCollapsed(panel, collapsed, resizer){
    if(!panel?.dataset || !panel?.style){ return; }
    const wasCollapsed = panel.dataset.panelSplitCollapsed === 'true';
    if(collapsed){
      if(!wasCollapsed && panel.contains?.(global.document?.activeElement)){
        try{ resizer?.focus?.({ preventScroll: true }); }
        catch(_err){ resizer?.focus?.(); }
      }
      panel.dataset.panelSplitCollapsed = 'true';
      panel.setAttribute?.('aria-hidden', 'true');
      panel.inert = true;
      panel.setAttribute?.('inert', '');
      panel.style.visibility = 'hidden';
      return;
    }
    // The marker and DOM state can diverge during restore/reset. Always
    // project the expanded state instead of trusting the marker as authority.
    delete panel.dataset.panelSplitCollapsed;
    panel.removeAttribute?.('aria-hidden');
    panel.inert = false;
    panel.removeAttribute?.('inert');
    panel.style.visibility = '';
  }

  componentLayout.projectWorkspacePanelSplit = function projectWorkspacePanelSplit(tablePanel, graphPanel, tableFraction){
    const fraction = normalizeWorkspaceTableFraction(tableFraction);
    const wrap = graphPanel?.parentElement || tablePanel?.parentElement || null;
    const resizer = Array.from(wrap?.children || []).find(child => child?.classList?.contains('panel-resizer')) || null;
    if(resizer?.dataset){
      if(fraction === null){
        delete resizer.dataset.panelSplitEdge;
        resizer.style.marginRight = '';
      }else if(fraction === 0){
        resizer.dataset.panelSplitEdge = 'start';
        resizer.style.marginRight = '';
      }else if(fraction === 1){
        resizer.dataset.panelSplitEdge = 'end';
        resizer.style.marginRight = '';
      }else{
        delete resizer.dataset.panelSplitEdge;
      }
      resizer.setAttribute?.('aria-valuemin', '0');
      resizer.setAttribute?.('aria-valuemax', '100');
      if(fraction !== null){
        const value = Math.round(fraction * 100);
        resizer.setAttribute?.('aria-valuenow', String(value));
        resizer.setAttribute?.('aria-valuetext', `Table ${value} percent; graph ${100 - value} percent`);
      }
    }
    const activeElement = tablePanel?.ownerDocument?.activeElement;
    const focusedAction = activeElement?.closest?.('.workspace-panel-actions button');
    setPanelSplitCollapsed(tablePanel, fraction === 0, resizer);
    setPanelSplitCollapsed(graphPanel, fraction === 1, resizer);
    projectPanelActions(tablePanel, graphPanel, fraction, focusedAction);
    return fraction !== null;
  };

  function resolveWorkspaceTableFraction(state){
    const explicit = normalizeWorkspaceTableFraction(
      state?.workspace?.tableFraction
        ?? state?.workspace?.panelSplit?.tableFraction
    );
    if(explicit !== null){
      return explicit;
    }

    // Legacy layout snapshots may contain two absolute panel widths. Convert
    // only when both sides are available; otherwise use the current CSS split.
    const tableStyle = state?.tablePanel?.style || {};
    const graphStyle = state?.graphPanel?.style || {};
    const firstPanelWidth = style => {
      for(const value of [style.width, style.flexBasis, style.flex]){
        const parsed = parsePanelPixelValue(value);
        if(Number.isFinite(parsed)){ return parsed; }
      }
      return NaN;
    };
    const tableWidth = firstPanelWidth(tableStyle);
    const graphWidth = firstPanelWidth(graphStyle);
    if(Number.isFinite(tableWidth) && Number.isFinite(graphWidth) && tableWidth + graphWidth > 0){
      return normalizeWorkspaceTableFraction(tableWidth / (tableWidth + graphWidth));
    }
    return null;
  }

  function isVerticalPanelLayout(tablePanel, graphPanel){
    const wrap = graphPanel?.parentElement || tablePanel?.parentElement || null;
    if(!wrap || typeof global.getComputedStyle !== 'function'){
      return false;
    }
    try{
      return String(global.getComputedStyle(wrap)?.flexDirection || '').toLowerCase() === 'column';
    }catch(_err){
      return false;
    }
  }

  function clearPanelLayoutProjection(tablePanel, graphPanel, svgBox){
    componentLayout.projectWorkspacePanelSplit(tablePanel, graphPanel, null);
    [tablePanel, graphPanel].forEach(panel => {
      if(panel?.style){
        PANEL_LAYOUT_STYLE_PROPS.forEach(prop => {
          panel.style[prop] = '';
        });
      }
      if(panel?.dataset){
        PANEL_LAYOUT_DATASET_KEYS.forEach(key => delete panel.dataset[key]);
      }
    });
    if(svgBox?.dataset){
      delete svgBox.dataset.resizerTableWidth;
    }
    const wrap = graphPanel?.parentElement || tablePanel?.parentElement || null;
    if(wrap?.dataset?.panelMinWidthLocked === 'true'){
      if(wrap.style){
        wrap.style.minWidth = '';
      }
      delete wrap.dataset.panelMinWidthLocked;
    }
  }

  function applyResponsivePanelSplit(tablePanel, graphPanel, tableFraction, svgBox){
    clearPanelLayoutProjection(tablePanel, graphPanel, svgBox);
    const fraction = normalizeWorkspaceTableFraction(tableFraction);
    if(fraction === null){ return false; }
    if(isVerticalPanelLayout(tablePanel, graphPanel)){
      componentLayout.projectWorkspacePanelSplit(tablePanel, graphPanel, fraction);
      return true;
    }
    const graphFraction = 1 - fraction;
    if(tablePanel?.style){
      tablePanel.style.flex = `${fraction} 1 0px`;
      tablePanel.style.flexBasis = '0px';
      tablePanel.style.minWidth = '0px';
      tablePanel.style.maxWidth = 'none';
    }
    if(graphPanel?.style){
      graphPanel.style.flex = `${graphFraction} 1 0px`;
      graphPanel.style.flexBasis = '0px';
      graphPanel.style.minWidth = '0px';
      graphPanel.style.maxWidth = 'none';
    }
    componentLayout.projectWorkspacePanelSplit(tablePanel, graphPanel, fraction);
    return true;
  }

  function captureWorkspaceTableFraction(tablePanel, graphPanel){
    if(isVerticalPanelLayout(tablePanel, graphPanel)){
      return null;
    }
    const tableWidth = Number(tablePanel?.getBoundingClientRect?.()?.width);
    const graphWidth = Number(graphPanel?.getBoundingClientRect?.()?.width);
    if(!Number.isFinite(tableWidth) || !Number.isFinite(graphWidth) || tableWidth < 0 || graphWidth < 0 || tableWidth + graphWidth <= 0){
      return null;
    }
    return normalizeWorkspaceTableFraction(tableWidth / (tableWidth + graphWidth));
  }

  function normalizeTabId(value){
    const text = typeof value === 'string' ? value.trim() : String(value || '').trim();
    return text || '';
  }

  function remapRuntimeWorkspaceString(value, targetTabId){
    const target = normalizeTabId(targetTabId);
    if(!target || typeof value !== 'string'){
      return value;
    }
    return value.replace(/workspace-\d+/g, target);
  }

  function rehomeDatasetForTab(dataset, componentName, tabId){
    const target = normalizeTabId(tabId);
    if(!dataset || typeof dataset !== 'object' || !target){
      return dataset || null;
    }
    const next = {};
    Object.entries(dataset).forEach(([key, value]) => {
      next[key] = typeof value === 'string'
        ? remapRuntimeWorkspaceString(value, target)
        : value;
    });
    next.workspaceTabId = target;
    next.tabId = target;
    if(Object.prototype.hasOwnProperty.call(next, 'tabToken')){
      next.tabToken = target;
    }
    if(typeof next.resizerProportionalFontResizeScope === 'string'){
      next.resizerProportionalFontResizeScope = remapRuntimeWorkspaceString(next.resizerProportionalFontResizeScope, target);
    }
    return next;
  }

  function resolveInstanceRootTabId(node){
    const root = node?.closest?.('[data-workspace-instance-root="true"]') || null;
    return normalizeTabId(root?.dataset?.workspaceTabId || root?.dataset?.tabId);
  }

  function resolveElementOwnerTabId(node){
    if(!node){
      return '';
    }
    const scopedRoot = node?.closest?.('[data-workspace-tab-id],[data-tab-id]') || null;
    return resolveInstanceRootTabId(node)
      || normalizeTabId(node?.dataset?.workspaceTabId || node?.dataset?.tabId)
      || normalizeTabId(scopedRoot?.dataset?.workspaceTabId || scopedRoot?.dataset?.tabId);
  }

  function resolveElementsOwnerTabId(elements){
    const candidates = [
      elements?.resizeTarget,
      elements?.svgBox,
      elements?.graphPanel,
      elements?.tablePanel,
      elements?.hotWrapper,
      elements?.hotContainer,
      elements?.configPanel,
      elements?.graphFrame,
      elements?.controlsHost
    ];
    for(let i = 0; i < candidates.length; i += 1){
      const owner = resolveElementOwnerTabId(candidates[i]);
      if(owner){
        return owner;
      }
    }
    return '';
  }

  function stampElementsOwnerTabId(elements, tabId){
    const target = normalizeTabId(tabId);
    if(!target){
      return;
    }
    [
      elements?.resizeTarget,
      elements?.svgBox,
      elements?.graphPanel,
      elements?.tablePanel,
      elements?.hotWrapper,
      elements?.hotContainer,
      elements?.configPanel,
      elements?.graphFrame,
      elements?.controlsHost
    ].forEach(node => {
      if(!node?.dataset){
        return;
      }
      const existing = resolveElementOwnerTabId(node);
      if(existing && existing !== target){
        return;
      }
      if(!existing){
        node.dataset.workspaceTabId = target;
        node.dataset.tabId = target;
      }
    });
  }

  function ensureGraphFrame(svgBox, documentRef, componentName){
    if(!svgBox || !documentRef){
      return { frame: null, controlsHost: null };
    }
    let frame = svgBox.closest?.('.graph-frame') || null;
    if(frame && frame.dataset?.graphFrameComponent && frame.dataset.graphFrameComponent !== componentName){
      frame = null;
    }
    if(!frame){
      frame = documentRef.createElement('div');
      frame.className = 'graph-frame';
      frame.dataset.graphFrameComponent = componentName;
      const parent = svgBox.parentNode;
      if(!parent){
        return { frame: null, controlsHost: null };
      }
      parent.insertBefore(frame, svgBox);
      frame.appendChild(svgBox);
    }
    frame.dataset.graphFrameComponent = componentName;
    let controlsHost = frame.querySelector(':scope > .graph-controls-header');
    if(!controlsHost){
      controlsHost = documentRef.createElement('div');
      controlsHost.className = 'graph-controls-header';
      controlsHost.setAttribute('role', 'toolbar');
      controlsHost.setAttribute('aria-label', 'Graph controls');
      frame.insertBefore(controlsHost, svgBox);
    }
    if(svgBox.parentNode !== frame){
      frame.appendChild(svgBox);
    }
    const legacyTrays = Array.from(svgBox.querySelectorAll(':scope > .resizer-control-tray'));
    legacyTrays.forEach(legacyTray => {
      const targetTray = controlsHost.querySelector(':scope > .resizer-control-tray');
      if(!targetTray){
        controlsHost.appendChild(legacyTray);
      }else if(targetTray !== legacyTray){
        while(legacyTray.firstChild){
          targetTray.appendChild(legacyTray.firstChild);
        }
        legacyTray.remove();
      }
    });
    return { frame, controlsHost };
  }

  function elementsBelongToLayoutTab(elements, tabId){
    const target = normalizeTabId(tabId);
    if(!target){
      return true;
    }
    const candidates = [
      elements?.resizeTarget,
      elements?.svgBox,
      elements?.graphPanel,
      elements?.tablePanel,
      elements?.hotWrapper,
      elements?.hotContainer,
      elements?.configPanel,
      elements?.graphFrame,
      elements?.controlsHost
    ].filter(Boolean);
    if(!candidates.length){
      return false;
    }
    const owners = candidates.map(resolveElementOwnerTabId).filter(Boolean);
    return owners.length > 0 && owners.every(owner => owner === target);
  }


  function ensureRegistryBucket(componentName){
    const key = String(componentName || '').trim();
    if(!key){
      return null;
    }
    const existing = layoutRegistry[key];
    if(existing && existing.__isTabScopedBucket === true){
      return existing;
    }
    const bucket = { __isTabScopedBucket: true, __default: null, tabs: {} };
    if(existing){
      bucket.__default = existing;
    }
    layoutRegistry[key] = bucket;
    return bucket;
  }

  function resolveRegistryEntry(componentName, options = {}){
    const key = String(componentName || '').trim();
    if(!key){
      return null;
    }
    const entry = layoutRegistry[key];
    const tabId = normalizeTabId(options.tabId || options.workspaceTabId || options.activeTabId);
    if(entry && entry.__isTabScopedBucket === true){
      if(tabId && entry.tabs?.[tabId]){
        return entry.tabs[tabId];
      }
      if(options.exact === true){
        return null;
      }
      if(options.uiBoundary === true || options.allowActiveTabFallback === true){
        const activeTabId = normalizeTabId(global.Main?.session?.getActiveTab?.()?.id);
        if(activeTabId && entry.tabs?.[activeTabId]){
          return entry.tabs[activeTabId];
        }
      }
      return entry.__default || null;
    }
    return entry || null;
  }

  function buildSuppressionKey(componentName, tabId){
    const component = String(componentName || '').trim();
    if(!component){
      return '';
    }
    return `${component}::${normalizeTabId(tabId) || '__default__'}`;
  }

  function resolveSuppressionValues(options = {}){
    const delayMs = Number.isFinite(options?.delayMs) ? Number(options.delayMs) : 120;
    const count = Number.isFinite(options?.count) ? Math.max(0, Math.floor(options.count)) : 2;
    return {
      delayMs: Math.max(0, delayMs),
      count,
      reason: options?.reason || 'manual'
    };
  }

  function storePendingScheduleSuppression(componentName, options = {}){
    const tabId = normalizeTabId(options.tabId || options.workspaceTabId || options.activeTabId);
    const key = buildSuppressionKey(componentName, tabId);
    if(!key){
      return false;
    }
    const values = resolveSuppressionValues(options);
    const existing = pendingScheduleSuppressions[key] || null;
    pendingScheduleSuppressions[key] = {
      forceDeferUntil: Math.max(existing?.forceDeferUntil || 0, Date.now() + values.delayMs),
      forceSkipSchedules: Math.max(existing?.forceSkipSchedules || 0, values.count),
      forceDeferReason: values.reason,
      tabId,
      componentName: String(componentName || '').trim()
    };
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: componentLayout pending schedule suppression stored', {
        component: componentName,
        tabId: tabId || null,
        delayMs: values.delayMs,
        count: pendingScheduleSuppressions[key].forceSkipSchedules,
        reason: values.reason
      });
    }
    return true;
  }

  function consumePendingScheduleSuppression(componentName, tabId){
    const exactKey = buildSuppressionKey(componentName, tabId);
    const defaultKey = buildSuppressionKey(componentName, '');
    const key = exactKey && pendingScheduleSuppressions[exactKey]
      ? exactKey
      : (defaultKey && pendingScheduleSuppressions[defaultKey] ? defaultKey : '');
    if(!key){
      return null;
    }
    const pending = pendingScheduleSuppressions[key];
    delete pendingScheduleSuppressions[key];
    if(!pending){
      return null;
    }
    const stillDeferred = Number(pending.forceDeferUntil) > Date.now();
    const stillCounted = Number(pending.forceSkipSchedules) > 0;
    return stillDeferred || stillCounted ? pending : null;
  }

  function resolveElementTabId(elements, config){
    const explicit = normalizeTabId(config?.tabId || config?.workspaceTabId || config?.activeTabId);
    if(explicit){
      return explicit;
    }
    const roots = [
      elements?.resizeTarget,
      elements?.svgBox,
      elements?.graphPanel,
      elements?.tablePanel,
      elements?.hotWrapper,
      elements?.hotContainer
    ];
    for(let i = 0; i < roots.length; i += 1){
      const scoped = resolveInstanceRootTabId(roots[i]);
      if(scoped){
        return scoped;
      }
    }
    for(let i = 0; i < roots.length; i += 1){
      const node = roots[i];
      const direct = normalizeTabId(node?.dataset?.workspaceTabId || node?.dataset?.tabId);
      if(direct){
        return direct;
      }
      const scopedRoot = node?.closest?.('[data-workspace-tab-id],[data-tab-id]');
      const scoped = normalizeTabId(scopedRoot?.dataset?.workspaceTabId || scopedRoot?.dataset?.tabId);
      if(scoped){
        return scoped;
      }
    }
    return '';
  }

  function getRootScopedElement(root, id, fallbackSelector){
    if(!root){
      return null;
    }
    if(id && typeof root.querySelector === 'function'){
      try{
        const byId = root.querySelector(`#${id}`);
        if(byId){
          return byId;
        }
      }catch(err){
        console.error('Shared.componentLayout hydrate query by id error', { id, err });
      }
    }
    return fallbackSelector && typeof root.querySelector === 'function'
      ? (root.querySelector(fallbackSelector) || null)
      : null;
  }

  function getRootScopedPanel(root, id, fallbackSelector){
    const node = getRootScopedElement(root, id, fallbackSelector);
    if(!node || node.classList?.contains('panel')){
      return node;
    }
    const panel = node.closest?.('.panel') || null;
    return panel && root.contains?.(panel) ? panel : node;
  }

  function applySnapshotStyle(element, map){
    if(!element?.style || !map || typeof map !== 'object'){
      return;
    }
    Object.entries(map).forEach(([prop, value]) => {
      try{
        element.style[prop] = value || '';
      }catch(err){
        console.error('Shared.componentLayout hydrate style error', { prop, err });
      }
    });
  }

  function applySnapshotDataset(element, map, options = {}){
    if(!element?.dataset || !map || typeof map !== 'object'){
      return;
    }
    const sourceMap = options.tabId ? rehomeDatasetForTab(map, options.componentName, options.tabId) : map;
    Object.entries(sourceMap).forEach(([key, value]) => {
      if(isDerivedPresentationKey(key) || PANEL_LAYOUT_DATASET_KEYS.has(key)){
        return;
      }
      try{
        if(value === undefined || value === null || value === ''){
          delete element.dataset[key];
        }else{
          element.dataset[key] = String(value);
        }
      }catch(err){
        console.error('Shared.componentLayout hydrate dataset error', { key, err });
      }
    });
  }

  function applyAspectLockToSvgBox(svgBox, aspectLocked){
    if(!svgBox?.dataset || typeof aspectLocked !== 'boolean'){
      return false;
    }
    if(typeof svgBox.__sharedResizableBoxApi?.setAspectLocked === 'function'){
      svgBox.__sharedResizableBoxApi.setAspectLocked(aspectLocked, {
        reason: 'component-layout-control-sync',
        preserveGeometry: true
      });
      if(typeof Shared.aspectLock?.apply === 'function'){
        Shared.aspectLock.apply(svgBox.dataset, aspectLocked, { syncGraph: true });
      }else{
        const token = aspectLocked ? 'true' : 'false';
        svgBox.dataset.resizerAspectLocked = token;
        svgBox.dataset.graphAspectLocked = token;
        svgBox.dataset.aspectLocked = token;
      }
      return true;
    }
    const token = aspectLocked ? 'true' : 'false';
    if(typeof Shared.aspectLock?.apply === 'function'){
      Shared.aspectLock.apply(svgBox.dataset, aspectLocked, { syncGraph: true });
    }else{
      svgBox.dataset.resizerAspectLocked = token;
      svgBox.dataset.graphAspectLocked = token;
      svgBox.dataset.aspectLocked = token;
    }
    const controlsHost = Shared.resizer?.getGraphControlsHost?.({ svgBox }) || svgBox;
    const checkbox = controlsHost.querySelector?.('.resizer-aspect-checkbox') || null;
    if(checkbox){
      checkbox.checked = !!aspectLocked;
    }
    return true;
  }


  function parsePositivePx(value){
    const numeric = Number.parseFloat(String(value == null ? '' : value));
    return Number.isFinite(numeric) && numeric > 0 ? numeric : NaN;
  }

  function readCssPx(style, prop){
    if(!style || !prop){
      return 0;
    }
    const value = Number.parseFloat(style.getPropertyValue?.(prop) || style[prop] || '0');
    return Number.isFinite(value) ? value : 0;
  }

  function measureContentBox(node, options = {}){
    if(!node || typeof node.getBoundingClientRect !== 'function'){
      return null;
    }
    let rect = null;
    try{
      rect = node.getBoundingClientRect();
    }catch(err){
      console.error('Shared.componentLayout drawable frame rect error', {
        source: options.source || null,
        err
      });
      return null;
    }
    let width = Number(rect?.width);
    let height = Number(rect?.height);
    const hasRect = (Number.isFinite(width) && width > 0) || (Number.isFinite(height) && height > 0);
    if(!hasRect){
      return null;
    }
    if(options.subtractInsets !== false && typeof global.getComputedStyle === 'function'){
      try{
        const style = global.getComputedStyle(node);
        width -= readCssPx(style, 'border-left-width') + readCssPx(style, 'border-right-width');
        width -= readCssPx(style, 'padding-left') + readCssPx(style, 'padding-right');
        height -= readCssPx(style, 'border-top-width') + readCssPx(style, 'border-bottom-width');
        height -= readCssPx(style, 'padding-top') + readCssPx(style, 'padding-bottom');
      }catch(err){
        console.error('Shared.componentLayout drawable frame style error', {
          source: options.source || null,
          err
        });
      }
    }
    return {
      node,
      source: options.source || 'frame',
      width: Number.isFinite(width) && width > 0 ? width : NaN,
      height: Number.isFinite(height) && height > 0 ? height : NaN
    };
  }

  componentLayout.resolveDrawableFrame = function resolveDrawableFrame(options = {}){
    const plot = options.plot || options.target || null;
    const svgBox = options.svgBox
      || plot?.closest?.('.svgbox')
      || options.graphPanel?.querySelector?.('.svgbox')
      || null;
    const viewport = options.viewport
      || svgBox?.querySelector?.('.resizer-zoom-viewport')
      || plot?.closest?.('.resizer-zoom-viewport')
      || null;
    const rawWidth = Math.max(0, Number(plot?.clientWidth) || 0);
    const rawHeight = Math.max(0, Number(plot?.clientHeight) || 0);
    const zoomCandidate = Number(svgBox?.dataset?.resizerZoomLevel || svgBox?.dataset?.resizerZoom);
    const zoomScale = Number.isFinite(zoomCandidate) && zoomCandidate > 0 ? zoomCandidate : 1;
    // The unzoomed .svgbox is the canonical user-frame authority.  The zoom
    // viewport may be deliberately enlarged by derived presentation reserves
    // (labels, legends, annotations), so reading it first would feed those
    // reserves back into the next layout transaction.
    const frame = measureContentBox(svgBox, { source: 'svgbox', subtractInsets: options.subtractInsets })
      || measureContentBox(viewport, { source: 'zoom-viewport', subtractInsets: options.subtractInsets });
    let availableWidth = Number.isFinite(frame?.width) && frame.width > 0 ? frame.width / zoomScale : NaN;
    let availableHeight = Number.isFinite(frame?.height) && frame.height > 0 ? frame.height / zoomScale : NaN;
    // During a Cartesian gesture, render the requested frame privately. The
    // resizer publishes its actual border box with the admitted scene.
    const requestedFrame = svgBox?.__sharedResizableBoxApi?.getRequestedCartesianFrame?.();
    const baseWidth = Number.isFinite(requestedFrame?.baseWidth) ? requestedFrame.baseWidth
      : parsePositivePx(svgBox?.dataset?.graphWidthPx || svgBox?.dataset?.resizerBaseWidth);
    const baseHeight = Number.isFinite(requestedFrame?.baseHeight) ? requestedFrame.baseHeight
      : parsePositivePx(svgBox?.dataset?.graphHeightPx || svgBox?.dataset?.resizerBaseHeight);
    if(frame?.source === 'svgbox' && Number.isFinite(baseWidth) && Number.isFinite(baseHeight)){
      const style = global.getComputedStyle(svgBox);
      // Read the graph body's actual box model. Header spacing belongs to the
      // outer presentation frame and must never reduce the drawable plot.
      const baseScale = Math.max(0.01, zoomScale);
      const resolveBaseInset = (token, actualValue) => {
        const declared = parsePositivePx(style.getPropertyValue?.(token));
        return Number.isFinite(declared) ? declared : actualValue / baseScale;
      };
      const border = resolveBaseInset('--graph-frame-border-width',
        (readCssPx(style, 'border-left-width') + readCssPx(style, 'border-right-width')) / 2);
      const inlinePadding = resolveBaseInset('--graph-frame-padding-inline',
        (readCssPx(style, 'padding-left') + readCssPx(style, 'padding-right')) / 2);
      const topPadding = resolveBaseInset('--graph-frame-padding-top', readCssPx(style, 'padding-top'));
      const bottomPadding = resolveBaseInset('--graph-frame-padding-bottom', readCssPx(style, 'padding-bottom'));
      availableWidth = baseWidth - (options.subtractInsets === false ? 0 : inlinePadding * 2 + border * 2);
      availableHeight = baseHeight - (options.subtractInsets === false ? 0 : topPadding + bottomPadding + border * 2);
    }
    const width = Number.isFinite(availableWidth) && availableWidth > 0 ? availableWidth : rawWidth;
    const height = Number.isFinite(availableHeight) && availableHeight > 0 ? availableHeight : rawHeight;
    const source = frame?.source || (plot ? 'plot-fallback' : 'none');
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: componentLayout drawable frame resolved', {
        component: options.componentName || null,
        source,
        width,
        height,
        rawWidth,
        rawHeight,
        zoomScale
      });
    }
    return {
      width,
      height,
      constrained: (Number.isFinite(availableWidth) && rawWidth > availableWidth + 0.5)
        || (Number.isFinite(availableHeight) && rawHeight > availableHeight + 0.5),
      availableWidth,
      availableHeight,
      rawWidth,
      rawHeight,
      source,
      authority: source,
      frameNode: frame?.node || null,
      svgBox,
      viewport,
      zoomScale
    };
  };

  function harmonizeSvgBoxStyleWithGraphDataset(element, componentName, reason = 'graph-dataset-authority'){
    if(!element?.dataset || !element.style){
      return false;
    }
    const dataset = element.dataset;
    const zoomRaw = Number(dataset.resizerZoomLevel || dataset.resizerZoom);
    const zoomScale = Number.isFinite(zoomRaw) && zoomRaw > 0 ? zoomRaw : 1;
    const graphWidth = parsePositivePx(dataset.graphWidthPx || dataset.svgWidth || dataset.graphDefaultWidth || dataset.resizerBaseWidth);
    const graphHeight = parsePositivePx(dataset.graphHeightPx || dataset.svgHeight || dataset.graphDefaultHeight || dataset.resizerBaseHeight);
    const toDisplayPx = value => `${Number((value * zoomScale).toFixed(6))}px`;
    const hasResizerAspectLocked = dataset.resizerAspectLocked === 'true' || dataset.resizerAspectLocked === 'false';
    const aspectState = Shared.aspectLock?.resolve
      ? Shared.aspectLock.resolve(dataset)
      : {
          locked: hasResizerAspectLocked
            ? dataset.resizerAspectLocked === 'true'
            : (String(dataset.graphAspectLocked ?? dataset.aspectLocked ?? '').toLowerCase() === 'true'),
          hasExplicit: hasResizerAspectLocked || (dataset.graphAspectLocked === 'true' || dataset.graphAspectLocked === 'false' || dataset.aspectLocked === 'true' || dataset.aspectLocked === 'false')
        };
    const hasGraphAspectLocked = !!aspectState.hasExplicit;
    let changed = false;
    if(Number.isFinite(graphWidth) && graphWidth > 0){
      const displayWidthPx = toDisplayPx(graphWidth);
      if(element.style.width !== displayWidthPx){
        element.style.width = displayWidthPx;
        changed = true;
      }
      dataset.resizerWidth = displayWidthPx;
      dataset.resizerBaseWidth = String(graphWidth);
      if(!Number.isFinite(parsePositivePx(dataset.resizerDefaultWidth))){
        dataset.resizerDefaultWidth = String(graphWidth);
      }
    }
    if(Number.isFinite(graphHeight) && graphHeight > 0){
      const displayHeightPx = toDisplayPx(graphHeight);
      if(element.style.height !== displayHeightPx){
        element.style.height = displayHeightPx;
        changed = true;
      }
      dataset.resizerHeight = displayHeightPx;
      dataset.resizerBaseHeight = String(graphHeight);
      if(!Number.isFinite(parsePositivePx(dataset.resizerDefaultHeight))){
        dataset.resizerDefaultHeight = String(graphHeight);
      }
    }
    if(hasGraphAspectLocked){
      const locked = !!aspectState.locked;
      if(Shared.aspectLock?.apply){
        Shared.aspectLock.apply(dataset, locked, { syncGraph: true });
      }else{
        if(!hasResizerAspectLocked){
          dataset.resizerAspectLocked = locked ? 'true' : 'false';
        }
        dataset.aspectLocked = locked ? 'true' : 'false';
        dataset.graphAspectLocked = locked ? 'true' : 'false';
      }
      const checkbox = element.querySelector?.('.resizer-aspect-checkbox') || null;
      if(checkbox && checkbox.checked !== locked){
        checkbox.checked = locked;
        changed = true;
      }
    }
    if(Number.isFinite(graphWidth) && graphWidth > 0 && Number.isFinite(graphHeight) && graphHeight > 0){
      if(!Number.isFinite(parsePositivePx(dataset.resizerAspectRatio))){
        dataset.resizerAspectRatio = String(graphWidth / graphHeight);
      }
      const aspectRatioStyle = `${graphWidth} / ${graphHeight}`;
      if(element.style.aspectRatio !== aspectRatioStyle){
        element.style.aspectRatio = aspectRatioStyle;
        changed = true;
      }
    }
    if(changed){
      debugLog('Debug: componentLayout graph dataset size authority reapplied', {
        component: componentName,
        reason,
        graphWidth: Number.isFinite(graphWidth) ? graphWidth : null,
        graphHeight: Number.isFinite(graphHeight) ? graphHeight : null,
        graphAspectLocked: hasGraphAspectLocked ? String(!!aspectState.locked) : null,
        zoomScale
      });
    }
    return changed;
  }

  function promoteGraphDatasetFromLiveResizableState(element, componentName, reason = 'user-resize-authority'){
    if(!element?.dataset){
      return false;
    }
    const dataset = element.dataset;
    const rect = element.getBoundingClientRect?.() || null;
    const zoomRaw = Number(dataset.resizerZoomLevel || dataset.resizerZoom);
    const zoomScale = Number.isFinite(zoomRaw) && zoomRaw > 0 ? zoomRaw : 1;
    const styleWidth = parsePositivePx(element.style?.width)
      || parsePositivePx(dataset.resizerWidth);
    const styleHeight = parsePositivePx(element.style?.height)
      || parsePositivePx(dataset.resizerHeight);
    const rectWidth = parsePositivePx(rect?.width);
    const rectHeight = parsePositivePx(rect?.height);
    // Cartesian resizers publish the unzoomed frame with the admitted scene.
    // CSS presentation may quantize the scaled size; it cannot re-author it.
    // Legacy resizers still promote their actual live frame.
    const cartesian = element.__sharedResizableBoxApi?.isCartesianLayoutTransactionEnabled?.() === true;
    const baseWidth = cartesian ? parsePositivePx(dataset.graphWidthPx)
      : (Number.isFinite(styleWidth) ? styleWidth / zoomScale : NaN)
      || (Number.isFinite(rectWidth) ? rectWidth / zoomScale : NaN)
      || parsePositivePx(dataset.resizerBaseWidth);
    const baseHeight = cartesian ? parsePositivePx(dataset.graphHeightPx)
      : (Number.isFinite(styleHeight) ? styleHeight / zoomScale : NaN)
      || (Number.isFinite(rectHeight) ? rectHeight / zoomScale : NaN)
      || parsePositivePx(dataset.resizerBaseHeight);
    if(!Number.isFinite(baseWidth) || baseWidth <= 0 || !Number.isFinite(baseHeight) || baseHeight <= 0){
      return false;
    }
    const widthPx = String(Number(baseWidth.toFixed(6)));
    const heightPx = String(Number(baseHeight.toFixed(6)));
    const aspectLocked = Shared.aspectLock?.resolveLocked
      ? Shared.aspectLock.resolveLocked(dataset, { fallback: false })
      : dataset.resizerAspectLocked === 'true';
    let changed = false;
    if(dataset.graphWidthPx !== widthPx){ dataset.graphWidthPx = widthPx; changed = true; }
    if(dataset.graphHeightPx !== heightPx){ dataset.graphHeightPx = heightPx; changed = true; }
    if(dataset.svgWidth !== widthPx){ dataset.svgWidth = widthPx; changed = true; }
    if(dataset.svgHeight !== heightPx){ dataset.svgHeight = heightPx; changed = true; }
    if(dataset.graphDefaultWidth !== widthPx){ dataset.graphDefaultWidth = widthPx; changed = true; }
    if(dataset.graphDefaultHeight !== heightPx){ dataset.graphDefaultHeight = heightPx; changed = true; }
    const graphAspectLocked = Shared.aspectLock?.apply
      ? Shared.aspectLock.apply(dataset, aspectLocked, { syncGraph: true })
      : (aspectLocked ? 'true' : 'false');
    if(dataset.graphAspectLocked !== graphAspectLocked){ dataset.graphAspectLocked = graphAspectLocked; changed = true; }
    if(baseHeight > 0){
      const ratio = String(baseWidth / baseHeight);
      if(dataset.graphAspectRatio !== ratio){
        dataset.graphAspectRatio = ratio;
        changed = true;
      }
    }
    if(changed){
      debugLog('Debug: componentLayout graph dataset authority updated from live resizer', {
        component: componentName,
        reason,
        graphWidthPx: widthPx,
        graphHeightPx: heightPx,
        graphAspectLocked
      });
    }
    return changed;
  }

  function resolveLayoutApplySize(svgBox, snapshot = {}){
    if(!svgBox){
      return null;
    }
    const dataset = svgBox.dataset || {};
    const snapDataset = snapshot?.dataset && typeof snapshot.dataset === 'object' ? snapshot.dataset : {};
    const snapStyle = snapshot?.style && typeof snapshot.style === 'object' ? snapshot.style : {};
    const zoomCandidate = Number(dataset.resizerZoomLevel || dataset.resizerZoom || snapDataset.resizerZoomLevel || snapDataset.resizerZoom);
    const zoomScale = Number.isFinite(zoomCandidate) && zoomCandidate > 0 ? zoomCandidate : 1;
    const baseWidth = parsePositivePx(dataset.graphWidthPx)
      || parsePositivePx(snapDataset.graphWidthPx)
      || parsePositivePx(dataset.svgWidth)
      || parsePositivePx(snapDataset.svgWidth)
      || parsePositivePx(dataset.resizerBaseWidth)
      || parsePositivePx(snapDataset.resizerBaseWidth)
      || (parsePositivePx(svgBox.style?.width) / zoomScale)
      || (parsePositivePx(snapStyle.width) / zoomScale)
      || (parsePositivePx(dataset.resizerWidth) / zoomScale)
      || (parsePositivePx(snapDataset.resizerWidth) / zoomScale);
    const baseHeight = parsePositivePx(dataset.graphHeightPx)
      || parsePositivePx(snapDataset.graphHeightPx)
      || parsePositivePx(dataset.svgHeight)
      || parsePositivePx(snapDataset.svgHeight)
      || parsePositivePx(dataset.resizerBaseHeight)
      || parsePositivePx(snapDataset.resizerBaseHeight)
      || (parsePositivePx(svgBox.style?.height) / zoomScale)
      || (parsePositivePx(snapStyle.height) / zoomScale)
      || (parsePositivePx(dataset.resizerHeight) / zoomScale)
      || (parsePositivePx(snapDataset.resizerHeight) / zoomScale);
    const aspectLocked = Shared.aspectLock?.resolveLocked
      ? Shared.aspectLock.resolveLocked(dataset, { snapshotDataset: snapDataset, fallback: false })
      : (String((dataset.resizerAspectLocked ?? dataset.aspectLocked ?? snapDataset.resizerAspectLocked ?? snapDataset.aspectLocked) == null ? '' : (dataset.resizerAspectLocked ?? dataset.aspectLocked ?? snapDataset.resizerAspectLocked ?? snapDataset.aspectLocked)).toLowerCase() === 'true');
    if(!Number.isFinite(baseWidth) || baseWidth <= 0 || !Number.isFinite(baseHeight) || baseHeight <= 0){
      return null;
    }
    return { width: baseWidth, height: baseHeight, aspectLocked, zoomScale };
  }

  function readResizableApiState(element){
    const api = element?.__sharedResizableBoxApi || null;
    return api && typeof api.getState === 'function' ? api.getState() : null;
  }

  function projectResizableApiStateToDataset(dataset, apiState){
    if(!dataset || !apiState){
      return dataset;
    }
    const writePositive = (key, value) => {
      const numeric = Number(value);
      if(Number.isFinite(numeric) && numeric > 0){
        dataset[key] = String(numeric);
      }
    };
    writePositive('resizerDefaultWidth', apiState.defaultWidth);
    writePositive('resizerDefaultHeight', apiState.defaultHeight);
    writePositive('resizerMinWidth', apiState.minWidth);
    writePositive('resizerMinHeight', apiState.minHeight);
    writePositive('resizerAspectRatio', apiState.aspectRatio);
    writePositive('resizerZoomLevel', apiState.zoomLevel);
    writePositive('resizerZoom', apiState.zoomLevel);
    const writeBound = (key, value, unlimited) => {
      if(unlimited === true || value === Number.POSITIVE_INFINITY){
        dataset[key] = 'Infinity';
      }else{
        writePositive(key, value);
      }
    };
    writeBound('resizerMaxWidth', apiState.maxWidth, apiState.allowUnlimitedWidth);
    writeBound('resizerMaxHeight', apiState.maxHeight, apiState.allowUnlimitedHeight);
    dataset.resizerUnlimitedWidth = apiState.allowUnlimitedWidth === true ? 'true' : 'false';
    dataset.resizerUnlimitedHeight = apiState.allowUnlimitedHeight === true ? 'true' : 'false';
    const aspectLocked = apiState.aspectLocked === true;
    if(typeof Shared.aspectLock?.apply === 'function'){
      Shared.aspectLock.apply(dataset, aspectLocked, { syncGraph: true });
    }else{
      const token = aspectLocked ? 'true' : 'false';
      dataset.resizerAspectLocked = token;
      dataset.graphAspectLocked = token;
      dataset.aspectLocked = token;
    }
    return dataset;
  }

  function resolveLayoutResizableState(svgBox, snapshot = {}, size = null){
    const liveDataset = svgBox?.dataset || {};
    const savedDataset = snapshot?.dataset && typeof snapshot.dataset === 'object' ? snapshot.dataset : {};
    const readPositive = key => parsePositivePx(savedDataset[key]) || parsePositivePx(liveDataset[key]);
    const readBound = key => {
      const saved = savedDataset[key];
      const live = liveDataset[key];
      if(String(saved ?? live ?? '').toLowerCase() === 'infinity'){
        return Number.POSITIVE_INFINITY;
      }
      return parsePositivePx(saved) || parsePositivePx(live);
    };
    return {
      defaultWidth: readPositive('resizerDefaultWidth') || size?.width,
      defaultHeight: readPositive('resizerDefaultHeight') || size?.height,
      minWidth: readPositive('resizerMinWidth'),
      minHeight: readPositive('resizerMinHeight'),
      maxWidth: readBound('resizerMaxWidth'),
      maxHeight: readBound('resizerMaxHeight'),
      aspectRatio: readPositive('resizerAspectRatio'),
      aspectLocked: String(savedDataset.resizerAspectLocked ?? liveDataset.resizerAspectLocked) === 'true',
      allowUnlimitedWidth: String(savedDataset.resizerUnlimitedWidth ?? liveDataset.resizerUnlimitedWidth) === 'true',
      allowUnlimitedHeight: String(savedDataset.resizerUnlimitedHeight ?? liveDataset.resizerUnlimitedHeight) === 'true'
    };
  }

  function resizableApiMatchesLayout(svgBox, snapshot = {}){
    const actual = readResizableApiState(svgBox);
    if(!actual){
      return true;
    }
    const size = resolveLayoutApplySize(svgBox, snapshot);
    const expected = resolveLayoutResizableState(svgBox, snapshot, size);
    const sameNumber = (left, right) => {
      if(left === Number.POSITIVE_INFINITY || right === Number.POSITIVE_INFINITY){
        return left === right;
      }
      return !Number.isFinite(Number(right)) || Math.abs(Number(left) - Number(right)) <= 0.5;
    };
    return sameNumber(actual.defaultWidth, expected.defaultWidth)
      && sameNumber(actual.defaultHeight, expected.defaultHeight)
      && sameNumber(actual.minWidth, expected.minWidth)
      && sameNumber(actual.minHeight, expected.minHeight)
      && sameNumber(actual.maxWidth, expected.maxWidth)
      && sameNumber(actual.maxHeight, expected.maxHeight)
      && sameNumber(actual.aspectRatio, expected.aspectRatio)
      && actual.aspectLocked === expected.aspectLocked;
  }

  function normalizeIntrinsicPx(value){
    const numeric = Number.parseFloat(String(value == null ? '' : value));
    return Number.isFinite(numeric) && numeric > 0 ? Math.max(1, Math.round(numeric)) : NaN;
  }

  function applyIntrinsicContentSize(componentName, elements, constraints = {}, options = {}){
    const svgBox = elements?.svgBox || null;
    if(!svgBox){
      return null;
    }
    const minWidth = normalizeIntrinsicPx(constraints.minWidthPx ?? constraints.minWidth);
    const minHeight = normalizeIntrinsicPx(constraints.minHeightPx ?? constraints.minHeight);
    if(!Number.isFinite(minWidth) && !Number.isFinite(minHeight)){
      return null;
    }
    const style = svgBox.style || null;
    const dataset = svgBox.dataset || null;
    if(style){
      if(Number.isFinite(minWidth)){
        style.setProperty('--graph-min-width', `${minWidth}px`);
        if(options.enforce !== false){
          style.minWidth = `${minWidth}px`;
        } else {
          // advisory: don't raise style.minWidth above the current rendered width
          const liveW = normalizeIntrinsicPx(svgBox.getBoundingClientRect?.()?.width);
          style.minWidth = `${(Number.isFinite(liveW) && liveW < minWidth) ? liveW : minWidth}px`;
        }
      }
      if(Number.isFinite(minHeight)){
        style.setProperty('--graph-min-height', `${minHeight}px`);
        if(options.enforce !== false){
          style.minHeight = `${minHeight}px`;
        } else {
          const liveH = normalizeIntrinsicPx(svgBox.getBoundingClientRect?.()?.height);
          style.minHeight = `${(Number.isFinite(liveH) && liveH < minHeight) ? liveH : minHeight}px`;
        }
      }
    }
    if(dataset){
      if(Number.isFinite(minWidth)){
        dataset.resizerMinWidth = String(minWidth);
        dataset.graphMinWidthPx = String(minWidth);
      }
      if(Number.isFinite(minHeight)){
        dataset.resizerMinHeight = String(minHeight);
        dataset.graphMinHeightPx = String(minHeight);
      }
    }
    let apiResult = null;
    const api = svgBox.__sharedResizableBoxApi || null;
    if(api && typeof api.setIntrinsicMinSize === 'function'){
      try{
        apiResult = api.setIntrinsicMinSize({
          minWidth: Number.isFinite(minWidth) ? minWidth : undefined,
          minHeight: Number.isFinite(minHeight) ? minHeight : undefined
        }, {
          reason: options.reason || `${componentName}-intrinsic-content-size`,
          enforce: options.enforce !== false
        });
      }catch(err){
        console.error('Shared.componentLayout intrinsic size API error', { component: componentName, err });
      }
    }
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: componentLayout intrinsic content size applied', {
        component: componentName,
        tabId: options.tabId || null,
        minWidth: Number.isFinite(minWidth) ? minWidth : null,
        minHeight: Number.isFinite(minHeight) ? minHeight : null,
        reason: options.reason || null,
        apiResult
      });
    }
    return {
      minWidth: Number.isFinite(minWidth) ? minWidth : null,
      minHeight: Number.isFinite(minHeight) ? minHeight : null,
      apiResult
    };
  }

  function syncResizableApiFromLayout(componentName, svgBox, snapshot = {}, options = {}){
    if(!svgBox || typeof Shared.applyResizableBoxSize !== 'function'){
      return null;
    }
    const size = resolveLayoutApplySize(svgBox, snapshot);
    if(!size){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        debugLog('Debug: componentLayout layout apply size sync skipped', {
          component: componentName,
          tabId: options.tabId || null,
          reason: 'missing-size'
        });
      }
      return null;
    }
    const resizableState = resolveLayoutResizableState(svgBox, snapshot, size);
    const resizerApi = svgBox.__sharedResizableBoxApi || null;
    const canRestoreSizingState = typeof resizerApi?.restoreSizingState === 'function';
    if(canRestoreSizingState){
      resizerApi.restoreSizingState(resizableState, {
        reason: options.reason || `${componentName}-layout-restore-sizing-state`
      });
      if(typeof resizerApi.setAspectLocked === 'function'
        && typeof resizableState.aspectLocked === 'boolean'){
        resizerApi.setAspectLocked(resizableState.aspectLocked, {
          reason: options.reason || `${componentName}-layout-restore-aspect-lock`,
          preserveGeometry: true
        });
      }
    }
    let result = null;
    try{
      result = Shared.applyResizableBoxSize(svgBox, {
        axis: 'both',
        width: size.width,
        height: size.height,
        defaultWidth: resizableState.defaultWidth,
        defaultHeight: resizableState.defaultHeight,
        forceExact: true,
        preserveAspectLock: true,
        updateAspectRatio: !canRestoreSizingState,
        updateDefaults: !canRestoreSizingState,
        suppressOnResize: true,
        reason: options.reason || `${componentName}-layout-apply-size`
      });
    }catch(err){
      console.error('Shared.componentLayout resizable API layout sync error', {
        component: componentName,
        tabId: options.tabId || null,
        err
      });
    }
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: componentLayout layout apply size synchronized', {
        component: componentName,
        tabId: options.tabId || null,
        width: size.width,
        height: size.height,
        defaultWidth: resizableState.defaultWidth,
        defaultHeight: resizableState.defaultHeight,
        aspectLocked: size.aspectLocked,
        restoredSizingState: canRestoreSizingState,
        applied: !!result,
        result
      });
    }
    return result;
  }

  function applyTabScopedResizerFontResizeScope(svgBox, componentName, tabId){
    if(!svgBox?.dataset){
      return false;
    }
    const normalizedTabId = normalizeTabId(tabId);
    const normalizedComponent = normalizeTabId(componentName);
    if(!normalizedTabId || !normalizedComponent){
      return false;
    }
    const panelId = normalizeTabId(svgBox.closest?.('[id$="GraphPanel"]')?.id) || `${normalizedComponent}GraphPanel`;
    const scope = `${panelId}::@tab:${normalizedTabId}`;
    svgBox.dataset.resizerProportionalFontResizeScope = scope;
    return true;
  }

  componentLayout.hydrateRootFromState = function hydrateRootFromState(componentName, root, state, options = {}){
    if(!root || !state || typeof state !== 'object'){
      return false;
    }
    const name = String(componentName || state.component || '').trim();
    const lower = name.toLowerCase();
    const nodes = {
      svgBox: getRootScopedElement(root, `${lower}SvgBox`, '.svgbox'),
      tablePanel: getRootScopedPanel(root, `${lower}TablePanel`, '[id$="TablePanel"], .panel:first-child'),
      graphPanel: getRootScopedPanel(root, `${lower}GraphPanel`, '[id$="GraphPanel"], .panel:last-child'),
      configPanel: getRootScopedElement(root, `${lower}ConfigPanel`, '[id$="ConfigPanel"], .config-panel, .config-options')
    };
    clearPanelLayoutProjection(nodes.tablePanel, nodes.graphPanel, nodes.svgBox);
    Object.entries(nodes).forEach(([key, node]) => {
      if(key !== 'tablePanel' && key !== 'graphPanel'){
        applySnapshotStyle(node, state[key]?.style);
      }
      applySnapshotDataset(node, state[key]?.dataset, { tabId: options.tabId || root?.dataset?.workspaceTabId || null, componentName: name });
    });
    applyResponsivePanelSplit(
      nodes.tablePanel,
      nodes.graphPanel,
      resolveWorkspaceTableFraction(state),
      nodes.svgBox
    );
    const hydratedAspect = nodes.svgBox?.dataset?.resizerAspectLocked;
    if((hydratedAspect === 'true' || hydratedAspect === 'false')
      && typeof nodes.svgBox?.__sharedResizableBoxApi?.setAspectLocked === 'function'){
      nodes.svgBox.__sharedResizableBoxApi.setAspectLocked(hydratedAspect === 'true', {
        reason: 'component-layout-root-hydrate',
        preserveGeometry: true
      });
    }
    chartStyle.restoreProportionalFontResize?.(nodes.svgBox, { tabId: options.tabId || root?.dataset?.workspaceTabId || null, origin: 'component-layout-root-hydrate' });
    if(options.tabId && global.Shared?.workspaceTabs?.stampWorkspaceScopeDeep){
      global.Shared.workspaceTabs.stampWorkspaceScopeDeep(root, options.tabId);
    }
    debugLog('Debug: componentLayout root hydrated', {
      component: name || null,
      tabId: options.tabId || root?.dataset?.workspaceTabId || null,
      hasSvgBox: !!nodes.svgBox,
      aspectLocked: nodes.svgBox?.dataset?.resizerAspectLocked || null
    });
    return true;
  };

  // Prepare an owner-local layout edit from portable intent, not from another
  // tab's renderer snapshot. Size constraints and font/resize references belong
  // to the target, except for the explicitly selected new font baseline.
  componentLayout.prepareMatchedLayout = function prepareMatchedLayout(target, options = {}){
    const source = options.sourceLayout;
    const fontPt = options.fontPt;
    const capture = state => graphSizing.captureLayoutSizing(state, {strictSnapshot:true,context:'match-layout'});
    const own = capture(target);
    if(!own?.display || (fontPt !== undefined && (!Number.isFinite(fontPt) || fontPt <= 0))) return null;
    let next = JSON.parse(JSON.stringify(target));
    if(source !== undefined){
      const incoming = capture(source);
      if(!incoming?.display) return null;
      const {widthPx,heightPx,aspectRatio,aspectLocked} = incoming.display;
      const viewOf = state => Shared.resizer.normalizeGraphView(state.graphView,
        state.svgBox?.dataset?.resizerZoomLevel || state.svgBox?.dataset?.resizerZoom);
      const sourceView = viewOf(source);
      const targetView = viewOf(target);
      const frameChanged = widthPx !== own.display.widthPx || heightPx !== own.display.heightPx
        || aspectLocked !== own.display.aspectLocked;
      const viewChanged = sourceView.mode !== targetView.mode || sourceView.zoomLevel !== targetView.zoomLevel;
      if(frameChanged || viewChanged){
        const display = {...own.display, widthPx, heightPx, aspectRatio, aspectLocked,
          minWidthPx: Math.min(own.display.minWidthPx,widthPx),
          minHeightPx: Math.min(own.display.minHeightPx,heightPx),
          maxWidthPx: Math.max(own.display.maxWidthPx,widthPx),
          maxHeightPx: Math.max(own.display.maxHeightPx,heightPx)};
        next.graphView = sourceView;
        next = graphSizing.mergeSizingIntoLayout(next, {display}, {preferPayload:true,context:'match-layout-frame'});
      }
      const fraction = resolveWorkspaceTableFraction(source);
      const targetFraction = resolveWorkspaceTableFraction(target);
      const expanded = normalizeExpandedTableFraction(source.workspace?.lastExpandedTableFraction);
      const targetExpanded = normalizeExpandedTableFraction(target.workspace?.lastExpandedTableFraction);
      if(fraction !== targetFraction || expanded !== targetExpanded){
        next.workspace = fraction === null ? null : {version:1,tableFraction:fraction};
        if(next.workspace && expanded !== null) next.workspace.lastExpandedTableFraction = expanded;
        // A legacy absolute split must not override the newly selected default.
        for(const key of ['tablePanel','graphPanel']){
          if(next[key]?.style) next[key].style = null;
        }
      }
    }
    if(fontPt !== undefined){
      const frame = capture(next).display;
      next.svgBox.dataset = {...next.svgBox.dataset};
      chartStyle.commitFontResizeBaseline({svgBox:next.svgBox,width:frame.widthPx,height:frame.heightPx,
        displayPt:fontPt,zoomScale:1,origin:'match-layout-font'});
    }
    return next;
  };

  componentLayout.withTabLayoutOverrides = function withTabLayoutOverrides(state, tabLike){
    const explicitTabId = normalizeTabId(tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike);
    if(!explicitTabId && !(tabLike && typeof tabLike === 'object' && tabLike.id)){
      return state || null;
    }
    const tab = Shared.workspaceTabs?.resolveTab?.(tabLike) || (tabLike && typeof tabLike === 'object' ? tabLike : null);
    const resizer = tab?.sharedState?.layout?.resizer || null;
    if(!resizer || typeof resizer.aspectLocked !== 'boolean'){
      return state || null;
    }
    const nextState = state && typeof state === 'object'
      ? { ...state }
      : { version: 1, component: tab?.type || null };
    nextState.svgBox = nextState.svgBox && typeof nextState.svgBox === 'object'
      ? { ...nextState.svgBox }
      : {};
    nextState.svgBox.dataset = nextState.svgBox.dataset && typeof nextState.svgBox.dataset === 'object'
      ? { ...nextState.svgBox.dataset }
      : {};
    const snapshotAspectRaw = nextState.svgBox.dataset.resizerAspectLocked
      ?? nextState.svgBox.dataset.graphAspectLocked
      ?? nextState.svgBox.dataset.aspectLocked;
    const snapshotHasAspectLock = snapshotAspectRaw === 'true' || snapshotAspectRaw === 'false';
    if(!snapshotHasAspectLock){
      nextState.svgBox.dataset.resizerAspectLocked = resizer.aspectLocked ? 'true' : 'false';
    }
    const snapshotHasAspectRatio = Number.isFinite(Number(nextState.svgBox.dataset.resizerAspectRatio))
      && Number(nextState.svgBox.dataset.resizerAspectRatio) > 0;
    if(!snapshotHasAspectRatio && resizer.aspectRatio !== undefined && resizer.aspectRatio !== null){
      nextState.svgBox.dataset.resizerAspectRatio = String(resizer.aspectRatio);
    }
    debugLog('Debug: componentLayout tab layout override merged', {
      tabId: tab?.id || null,
      component: tab?.type || nextState.component || null,
      aspectLocked: snapshotHasAspectLock ? (snapshotAspectRaw === 'true') : resizer.aspectLocked,
      source: snapshotHasAspectLock ? 'layout-snapshot' : 'shared-resizer'
    });
    return nextState;
  };

  function resolveElement({ selector, label, documentRef, componentName, rootRef }){
    if(!selector){
      debugLog('Debug: componentLayout resolveElement missing selector', { component: componentName, label });
      return null;
    }
    try{
      if(typeof selector === 'string'){
        let node = null;
        if(rootRef && typeof rootRef.querySelector === 'function'){
          try{
            node = rootRef.querySelector(selector) || null;
          }catch(err){
            console.error('Shared.componentLayout root-scoped selector error', { component: componentName, label, selector, err });
          }
          // An explicit root is an ownership boundary. A document-wide fallback
          // could select a same-type sibling tab when the scoped selector misses.
          if(!node){
            return null;
          }
        }else{
          node = documentRef.querySelector(selector);
        }
        debugLog('Debug: componentLayout resolved selector', {
          component: componentName,
          label,
          selector,
          found: !!node,
          scoped: !!(node && rootRef && typeof rootRef.contains === 'function' && rootRef.contains(node))
        });
        return node || null;
      }
      if(typeof selector === 'function'){
        const node = selector();
        if(rootRef && node && typeof rootRef.contains === 'function' && !rootRef.contains(node)){
          return null;
        }
        debugLog('Debug: componentLayout resolved function selector', { component: componentName, label, found: !!node });
        return node || null;
      }
      if(selector && typeof selector === 'object'){
        if(rootRef && typeof rootRef.contains === 'function' && !rootRef.contains(selector)){
          return null;
        }
        debugLog('Debug: componentLayout resolved direct node', { component: componentName, label });
        return selector;
      }
    }catch(err){
      console.error('Shared.componentLayout resolveElement error', err);
    }
    debugLog('Debug: componentLayout resolveElement fallback null', { component: componentName, label });
    return null;
  }

  componentLayout.createStandardPanels = function createStandardPanels(config){
    const componentName = config?.componentName || 'component';
    const documentRef = global.document;
    debugLog('Debug: componentLayout createStandardPanels init', { component: componentName });
    if(!documentRef){
      debugLog('Debug: componentLayout createStandardPanels aborted - no document', { component: componentName });
      return {
        elements: {},
        syncPanels(){},
        setScheduleDraw(){},
        updateSvgBox(){},
        updateMinSvgWidth(){},
        destroy(){}
      };
    }

    const selectors = config?.selectors || {};
    const explicitTabId = normalizeTabId(config?.tabId || config?.workspaceTabId || config?.activeTabId);
    const preferredRoot = config?.root
      || (explicitTabId && typeof Shared.workspaceTabs?.getMountedRoot === 'function'
        ? Shared.workspaceTabs.getMountedRoot(explicitTabId, componentName)
        : null)
      || null;
    const elements = {};
    elements.tablePanel = resolveElement({ selector: selectors.tablePanel, label: 'tablePanel', documentRef, componentName, rootRef: preferredRoot });
    elements.graphPanel = resolveElement({ selector: selectors.graphPanel, label: 'graphPanel', documentRef, componentName, rootRef: preferredRoot });
    elements.configPanel = resolveElement({
      selector: selectors.configPanel || (() => elements.graphPanel?.querySelector('.config-panel')),
      label: 'configPanel',
      documentRef,
      componentName,
      rootRef: preferredRoot
    });
    elements.panelResizer = resolveElement({ selector: selectors.panelResizer, label: 'panelResizer', documentRef, componentName, rootRef: preferredRoot });
    elements.hotWrapper = resolveElement({ selector: selectors.hotWrapper, label: 'hotWrapper', documentRef, componentName, rootRef: preferredRoot });
    elements.hotContainer = resolveElement({ selector: selectors.hotContainer, label: 'hotContainer', documentRef, componentName, rootRef: preferredRoot });
    elements.svgBox = resolveElement({
      selector: selectors.svgBox || (() => elements.graphPanel?.querySelector('.svgbox')),
      label: 'svgBox',
      documentRef,
      componentName,
      rootRef: preferredRoot
    });
    elements.resizeTarget = resolveElement({
      selector: selectors.resizeTarget || (() => elements.svgBox || elements.graphPanel),
      label: 'resizeTarget',
      documentRef,
      componentName,
      rootRef: preferredRoot
    });
    const graphFrame = ensureGraphFrame(elements.svgBox, documentRef, componentName);
    elements.graphFrame = graphFrame.frame;
    elements.controlsHost = graphFrame.controlsHost;
    const layoutTabId = resolveElementTabId(elements, config);
    stampElementsOwnerTabId(elements, layoutTabId);
    const runAspectLockPolicy = (reason = 'component-layout-aspect-policy', options = {}) => {
      if(typeof config?.syncAspectLockPolicy !== 'function'){
        return false;
      }
      try{
        return config.syncAspectLockPolicy({
          componentName,
          tabId: layoutTabId || null,
          elements,
          reason,
          ...(options || {})
        }) === true;
      }catch(err){
        console.error('Shared.componentLayout aspect-lock policy error', {
          component: componentName,
          tabId: layoutTabId || null,
          reason,
          err
        });
        return false;
      }
    };
    const activeSessionTabId = normalizeTabId(global.Main?.session?.getActiveTab?.()?.id);
    if(layoutTabId && activeSessionTabId && layoutTabId !== activeSessionTabId){
      console.warn('componentLayout tabId conflict resolved', {
        component: componentName,
        layoutTabId,
        activeSessionTabId,
        explicitTabId: explicitTabId || null,
        preferredRootTabId: normalizeTabId(preferredRoot?.dataset?.workspaceTabId || preferredRoot?.dataset?.tabId) || null,
        reason: config?.reason || 'createStandardPanels'
      });
    }
    const previousLayoutApi = (() => {
      const bucket = layoutRegistry[componentName];
      if(bucket && bucket.__isTabScopedBucket === true){
        return layoutTabId ? (bucket.tabs?.[layoutTabId] || null) : (bucket.__default || null);
      }
      return layoutTabId ? null : (bucket || null);
    })();
    if(previousLayoutApi && typeof previousLayoutApi.destroy === 'function'){
      try{
        previousLayoutApi.destroy({ reason: 'replace-layout-instance' });
        debugLog('Debug: componentLayout previous instance destroyed', {
          component: componentName,
          tabId: layoutTabId || null
        });
      }catch(err){
        console.error('Shared.componentLayout previous instance destroy error', {
          component: componentName,
          tabId: layoutTabId || null,
          err
        });
      }
    }

    if(elements.hotWrapper && typeof Shared.ensureHotWrapperStyles === 'function'){
      debugLog('Debug: componentLayout applying wrapper styles', { component: componentName, wrapperId: elements.hotWrapper.id || null });
      Shared.ensureHotWrapperStyles(elements.hotWrapper);
    }

    let disposed = false;
    let ownedResizeApi = null;
    const ownsLayout = () => !disposed && (!layoutTabId || elementsBelongToLayoutTab(elements, layoutTabId));
    let scheduleDrawFn = typeof config?.scheduleDraw === 'function' ? config.scheduleDraw : null;
    const panelState = {
      minSvgWidth: Number.isFinite(config?.initialMinSvgWidth) ? Number(config.initialMinSvgWidth) : 0,
      workspaceSplit: null,
      lastExpandedTableFraction: null,
      resizeObserver: null,
      wasHidden: false,
      deferScheduleUntil: 0,
      forceDeferUntil: 0,
      forceDeferReason: null,
      forceSkipSchedules: 0,
      programmaticSyncDepth: 0,
      lastObservedTableSize: null
    };
    const pendingSuppression = consumePendingScheduleSuppression(componentName, layoutTabId);
    if(pendingSuppression){
      panelState.forceDeferUntil = Math.max(panelState.forceDeferUntil, Number(pendingSuppression.forceDeferUntil) || 0);
      panelState.forceSkipSchedules = Math.max(panelState.forceSkipSchedules, Number(pendingSuppression.forceSkipSchedules) || 0);
      panelState.forceDeferReason = pendingSuppression.forceDeferReason || 'pending';
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        debugLog('Debug: componentLayout pending schedule suppression applied', {
          component: componentName,
          tabId: layoutTabId || null,
          reason: panelState.forceDeferReason,
          count: panelState.forceSkipSchedules
        });
      }
    }
    const restoreDelayMs = Number.isFinite(config?.restoreScheduleDelayMs)
      ? Number(config.restoreScheduleDelayMs)
      : 120;
    const preserveGraphContent = config?.preserveGraphContent !== false;
    const suppressScheduleOnRestore = config?.suppressScheduleOnRestore !== false;
    const graphContentSelector = typeof config?.graphContentSelector === 'string'
      ? config.graphContentSelector
      : 'svg,canvas';
    const isDebugEnabled = () => (typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled());

    const isElementHidden = (el) => {
      if(!el){ return true; }
      if(el.hidden === true){
        return true;
      }
      if(typeof el.getAttribute === 'function' && el.getAttribute('hidden') !== null){
        return true;
      }
      try{
        if(typeof el.closest === 'function' && el.closest('[hidden]')){
          return true;
        }
      }catch(err){
        console.error('Shared.componentLayout hidden detection error', err);
      }
      try{
        if(typeof el.offsetParent !== 'undefined'){
          const docBody = documentRef?.body || null;
          if(el.offsetParent === null && el !== docBody){
            return true;
          }
        }
      }catch(err){
        console.error('Shared.componentLayout offsetParent error', err);
      }
      if(typeof global.getComputedStyle === 'function'){
        try{
          const style = global.getComputedStyle(el);
          if(style && (style.display === 'none' || style.visibility === 'hidden')){
            return true;
          }
        }catch(err){
          console.error('Shared.componentLayout computed style error', err);
        }
      }
      if(typeof el.getClientRects === 'function' && el.getClientRects().length === 0){
        return true;
      }
      return false;
    };

    const isWorkspaceHidden = () => {
      const root = (elements.graphPanel?.closest && elements.graphPanel.closest('.workspace-page'))
        || (elements.tablePanel?.closest && elements.tablePanel.closest('.workspace-page'))
        || null;
      if(!root){
        return false;
      }
      if(root.hidden === true){
        return true;
      }
      if(typeof root.getAttribute === 'function' && root.getAttribute('hidden') !== null){
        return true;
      }
      if(typeof global.getComputedStyle === 'function'){
        try{
          const style = global.getComputedStyle(root);
          if(style && (style.display === 'none' || style.visibility === 'hidden')){
            return true;
          }
        }catch(err){
          console.error('Shared.componentLayout workspace style error', err);
        }
      }
      return false;
    };

    const hasGraphContent = () => {
      if(typeof config?.hasGraphContent === 'function'){
        try{
          return !!config.hasGraphContent({ elements, component: componentName });
        }catch(err){
          console.error('Shared.componentLayout hasGraphContent error', err);
        }
      }
      const scope = elements.graphPanel || elements.svgBox;
      if(!scope || !scope.querySelector){ return false; }
      return !!scope.querySelector(graphContentSelector);
    };

    const resolveVisibility = () => {
      const workspaceHidden = isWorkspaceHidden();
      const tableHidden = workspaceHidden || isElementHidden(elements.tablePanel);
      const graphHidden = workspaceHidden || isElementHidden(elements.graphPanel);
      return {
        hidden: workspaceHidden || tableHidden || graphHidden,
        hasGraphContent: suppressScheduleOnRestore ? hasGraphContent() : false
      };
    };

    const evaluateScheduleFlags = (options = {}) => {
      let skipSchedule = options && options.skipSchedule === true;
      const source = typeof options?.source === 'string' ? options.source : '';
      const phase = typeof options?.phase === 'string' ? options.phase : '';
      const now = Date.now();
      const visibility = resolveVisibility();
      const isUserResizePhase = (source === 'resize' || isPanelResizeSource(source)) && (
        phase === 'start'
        || phase === 'move'
        || phase === 'drag'
        || phase === 'end'
        || phase === 'reset'
        || phase === 'undo'
        || phase === 'redo'
      );
      if(isUserResizePhase && !options.forceSchedule){
        const hadForcedSuppression = panelState.forceSkipSchedules > 0
          || panelState.forceDeferUntil > now
          || (visibility.hasGraphContent && Number.isFinite(panelState.deferScheduleUntil) && panelState.deferScheduleUntil > now);
        if(hadForcedSuppression){
          panelState.forceSkipSchedules = 0;
          panelState.forceDeferUntil = 0;
          panelState.forceDeferReason = null;
          panelState.deferScheduleUntil = 0;
          if(isDebugEnabled()){
            debugLog('Debug: componentLayout schedule suppression released by user resize', {
              component: componentName,
              source,
              phase
            });
          }
        }
      }
      let forceDeferActive = false;
      let forceSkipActive = false;
      if(source === 'observer' && config?.skipScheduleOnObserver === true && !options.forceSchedule){
        skipSchedule = true;
        if(isDebugEnabled()){
          debugLog('Debug: componentLayout schedule skipped on observer source', {
            component: componentName
          });
        }
      }
      if(panelState.forceSkipSchedules > 0 && !options.forceSchedule){
        panelState.forceSkipSchedules -= 1;
        skipSchedule = true;
        forceSkipActive = true;
        if(isDebugEnabled()){
          debugLog('Debug: componentLayout schedule skipped (forced)', {
            component: componentName,
            remaining: panelState.forceSkipSchedules
          });
        }
      }
      if(panelState.forceDeferUntil && panelState.forceDeferUntil > now && !options.forceSchedule){
        skipSchedule = true;
        forceDeferActive = true;
      }else if(panelState.forceDeferUntil > 0){
        panelState.forceDeferUntil = 0;
        panelState.forceDeferReason = null;
      }
      if(visibility.hidden){
        if(!panelState.wasHidden){
          panelState.wasHidden = true;
          panelState.deferScheduleUntil = 0;
        }
        if(!options.forceSchedule){
          skipSchedule = true;
        }
      }else if(panelState.wasHidden){
        panelState.wasHidden = false;
        if(visibility.hasGraphContent && suppressScheduleOnRestore){
          panelState.deferScheduleUntil = now + restoreDelayMs;
          if(isDebugEnabled()){
            debugLog('Debug: componentLayout schedule deferred after restore', {
              component: componentName,
              delayMs: restoreDelayMs
            });
          }
        }else{
          panelState.deferScheduleUntil = 0;
        }
      }
      let deferActive = false;
      if(visibility.hasGraphContent && suppressScheduleOnRestore && Number.isFinite(panelState.deferScheduleUntil)){
        if(panelState.deferScheduleUntil > now){
          skipSchedule = true;
          deferActive = true;
        }else if(panelState.deferScheduleUntil > 0){
          panelState.deferScheduleUntil = 0;
        }
      }
      const isResizeFinalizePhase = phase === 'end'
        || phase === 'reset'
        || phase === 'undo'
        || phase === 'redo'
        || phase === 'programmatic';
      const suppressResizeCallback = (
        visibility.hidden
        || (
          !isUserResizePhase
          && !isResizeFinalizePhase
          && (deferActive || forceDeferActive || forceSkipActive)
        )
      ) && !options.forceSchedule;
      return { skipSchedule, visibility, suppressResizeCallback };
    };

    const OBSERVER_SIZE_EPSILON = 0.5;
    const readObservedSize = element => {
      const rect = element?.getBoundingClientRect?.();
      return rect ? { width: rect.width, height: rect.height } : null;
    };
    const sizeChangedEnough = (previous, next, epsilon = OBSERVER_SIZE_EPSILON) => {
      if(!previous || !next) return true;
      return Math.abs(previous.width - next.width) > epsilon || Math.abs(previous.height - next.height) > epsilon;
    };

    const rememberExpandedSplit = fraction => {
      const expanded = normalizeExpandedTableFraction(fraction);
      if(expanded !== null){ panelState.lastExpandedTableFraction = expanded; }
    };
    const syncPanels = (options = {}) => {
      if(!ownsLayout()){ return; }
      const tab = layoutTabId ? Shared.workspaceTabs?.resolveTab?.(layoutTabId) : null;
      const wasDataOnly = elements.graphPanel?.parentElement?.hasAttribute('data-workspace-data-only');
      const regions = projectPanelRegions(elements.graphPanel, tab);
      const dataOnly = !regions.graph && !regions.statistics;
      if(wasDataOnly && !dataOnly && !panelState.workspaceSplit){
        clearPanelLayoutProjection(elements.tablePanel, elements.graphPanel, elements.svgBox);
      }
      if(options.source === 'panel-view'){
        const fraction = normalizeWorkspaceTableFraction(options.tableFraction);
        panelState.workspaceSplit = fraction === null ? null : { version: 1, tableFraction: fraction };
        if(fraction === null){
          clearPanelLayoutProjection(elements.tablePanel, elements.graphPanel, elements.svgBox);
        }
        rememberExpandedSplit(fraction);
      }else if(isPanelResizeSource(options.source)){
        // A divider drag creates a new split; do not reapply the previous
        // responsive weights while the pointer is changing the panels.
        panelState.workspaceSplit = null;
      }
      const flags = evaluateScheduleFlags(options);
      const skipSchedule = flags.skipSchedule || !regions.graph;
      const preserveSvgBoxPresentation = options.preserveSvgBoxPresentation === true || !regions.graph;
      if(typeof Shared.syncPanelWidths !== 'function'){
        debugLog('Debug: componentLayout syncPanels skipped - missing Shared.syncPanelWidths', { component: componentName });
        return;
      }
      const scheduleWrapper = (!skipSchedule && scheduleDrawFn) ? () => {
        const phase = options.phase || null;
        const userResizePhase = phase === 'move'
          || phase === 'drag'
          || phase === 'end'
          || phase === 'reset'
          || phase === 'undo'
          || phase === 'redo';
        const scheduleMeta = {
          source: options.source || 'sync',
          phase,
          component: componentName,
          componentKey: componentName,
          tabId: layoutTabId || null,
          reason: options.reason || options.source || 'component-layout-sync',
          userInitiated: options.userInitiated === true
            || (userResizePhase && (!options.source || options.source === 'resize' || isPanelResizeSource(options.source)))
        };
        if(Shared.componentLifecycle?.shouldSuppressDraw?.(componentName, scheduleMeta)){
          debugLog('Debug: componentLayout scheduleDraw suppressed by lifecycle', { component: componentName, source: scheduleMeta.source, tabId: scheduleMeta.tabId });
          Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: componentName, tabId: scheduleMeta.tabId, action: 'draw-suppressed', reason: scheduleMeta.reason, details: { source: scheduleMeta.source, phase: scheduleMeta.phase } });
          return;
        }
        debugLog('Debug: componentLayout scheduleDraw invoked', { component: componentName, source: options.source || 'sync' });
        Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: componentName, tabId: scheduleMeta.tabId, action: 'draw-request', reason: scheduleMeta.reason, details: { source: scheduleMeta.source, via: 'componentLayout' } });
        scheduleDrawFn(scheduleMeta);
      } : null;
      const syncOptions = Object.assign({ forceDefaultWidth: true }, config?.panelSyncOptions || {});
      Object.assign(syncOptions, {
        svgBox: elements.svgBox,
        minSvgWidth: panelState.minSvgWidth,
        debugLabel: componentName,
        panelResizer: elements.panelResizer,
        skipSchedule,
        preserveGraphContent,
        forceSchedule: options.forceSchedule === true,
        preserveSvgBoxPresentation
      });
      if(dataOnly){
        syncOptions.workspaceSplit = { version: 1, tableFraction: 1 };
      }else if(panelState.workspaceSplit){
        syncOptions.workspaceSplit = { ...panelState.workspaceSplit };
      }
      let syncResult = null;
      panelState.programmaticSyncDepth += 1;
      try{
        syncResult = Shared.syncPanelWidths(elements.tablePanel, elements.graphPanel, elements.configPanel, scheduleWrapper, syncOptions);
        const source = options.source || 'sync';
        const phase = options.phase || null;
        const userResizeAuthorityPhase = phase === 'move'
          || phase === 'drag'
          || phase === 'end'
          || phase === 'reset'
          || phase === 'undo'
          || phase === 'redo';
        const userResizeAuthorityWrite = userResizeAuthorityPhase
          && (source === 'resize' || isPanelResizeSource(source));
        // Normalize all components through the same graph-frame authority rule:
        // when a layout snapshot/payload exposes graphWidthPx + graphHeightPx,
        // those dimensions describe the outer graph frame. Component renderers
        // may compute internal plot/reserve sizes, but those must not feed back
        // into .svgbox style width/height during sync.
        if(userResizeAuthorityWrite){
          promoteGraphDatasetFromLiveResizableState(
            elements.svgBox,
            componentName,
            options.reason || `${source}:${phase || 'resize'}`
          );
        }else if(!preserveSvgBoxPresentation){
          harmonizeSvgBoxStyleWithGraphDataset(elements.svgBox, componentName, options.reason || source || 'sync-panels');
        }
      } finally {
        global.requestAnimationFrame(() => {
          panelState.programmaticSyncDepth = Math.max(0, panelState.programmaticSyncDepth - 1);
          debugLog('Debug: componentLayout programmatic sync released', {
            component: componentName,
            depth: panelState.programmaticSyncDepth
          });
        });
      }
      debugLog('Debug: componentLayout syncPanels complete', {
        component: componentName,
        minSvgWidth: panelState.minSvgWidth,
        layoutChanged: !!syncResult?.layoutChanged
      });
      if(typeof config?.onAfterSync === 'function'){
        try{
          config.onAfterSync({ elements, component: componentName, options });
        }catch(err){
          console.error('Shared.componentLayout onAfterSync error', err);
        }
      }
    };

    if(global.ResizeObserver && elements.tablePanel){
      panelState.resizeObserver = new global.ResizeObserver(() => {
        if(!ownsLayout()){ return; }
        const nextSize = readObservedSize(elements.tablePanel);
        if(panelState.programmaticSyncDepth > 0){
          debugLog('Debug: componentLayout ResizeObserver ignored during programmatic sync', {
            component: componentName,
            nextSize,
            depth: panelState.programmaticSyncDepth
          });
          return;
        }
        if(!sizeChangedEnough(panelState.lastObservedTableSize, nextSize)){
          debugLog('Debug: componentLayout ResizeObserver ignored unchanged size', {
            component: componentName,
            lastSize: panelState.lastObservedTableSize,
            nextSize
          });
          return;
        }
        panelState.lastObservedTableSize = nextSize;
        debugLog('Debug: componentLayout ResizeObserver triggered', { component: componentName, nextSize });
        syncPanels({ source: 'observer' });
      });
      panelState.lastObservedTableSize = readObservedSize(elements.tablePanel);
      panelState.resizeObserver.observe(elements.tablePanel);
    }else{
      debugLog('Debug: componentLayout ResizeObserver unavailable', {
        component: componentName,
        hasObserver: !!global.ResizeObserver,
        hasTable: !!elements.tablePanel
      });
    }

    const computeMinSvgWidth = typeof config?.computeMinSvgWidth === 'function'
      ? config.computeMinSvgWidth
      : () => {
        const width = elements.svgBox?.getBoundingClientRect?.().width || 0;
        const computed = Math.max(0, width * 0.5);
        debugLog('Debug: componentLayout default computeMinSvgWidth', { component: componentName, width, computed });
        return computed;
      };

    const updateMinSvgWidth = value => {
      const coerced = Number.isFinite(value) ? value : 0;
      panelState.minSvgWidth = Math.max(0, coerced);
      debugLog('Debug: componentLayout minSvgWidth updated', { component: componentName, value, coerced: panelState.minSvgWidth });
      if(typeof config?.onMinSvgWidth === 'function'){
        try{
          config.onMinSvgWidth(panelState.minSvgWidth, { elements, component: componentName });
        }catch(err){
          console.error('Shared.componentLayout onMinSvgWidth error', err);
        }
      }
    };
    if(Number.isFinite(config?.initialMinSvgWidth)){
      updateMinSvgWidth(config.initialMinSvgWidth);
    }

    if(elements.resizeTarget && typeof Shared.attachResizableBox === 'function'){
      const sizing = (function resolveSizing(){
        if(typeof config?.getSizing === 'function'){
          try{
            const customSizing = config.getSizing({ elements, component: componentName });
            if(customSizing){
              debugLog('Debug: componentLayout using custom sizing', { component: componentName, customSizing });
              return customSizing;
            }
          }catch(err){
            console.error('Shared.componentLayout getSizing error', err);
          }
        }
        if(typeof graphSizing?.ensureCssVariables === 'function'){
          graphSizing.ensureCssVariables({ context: componentName });
        }
        if(typeof graphSizing?.getSizing === 'function'){
          try{
            const sizingHelper = graphSizing.getSizing({ context: componentName });
            if(sizingHelper){
              debugLog('Debug: componentLayout using graphSizing helper', { component: componentName, sizingHelper });
              return sizingHelper;
            }
          }catch(err){
            console.error('Shared.componentLayout graphSizing error', err);
          }
        }
        const fallbackSizing = {
          width: Number(chartStyle?.DEFAULT_WIDTH) || 640,
          height: Number(chartStyle?.DEFAULT_HEIGHT) || Number(chartStyle?.DEFAULT_WIDTH) || 640,
          minWidth: Math.max(1, Math.round((Number(chartStyle?.DEFAULT_WIDTH) || 640) * (Number(chartStyle?.RESIZE_MIN_SCALE) || 0.3))),
          minHeight: Math.max(1, Math.round((Number(chartStyle?.DEFAULT_HEIGHT) || Number(chartStyle?.DEFAULT_WIDTH) || 640) * (Number(chartStyle?.RESIZE_MIN_SCALE) || 0.3))),
          maxWidth: Math.max(Number(chartStyle?.DEFAULT_WIDTH) || 640, Math.round((Number(chartStyle?.DEFAULT_WIDTH) || 640) * Math.max(Number(chartStyle?.RESIZE_MAX_SCALE) || 3, Number(chartStyle?.RESIZE_MIN_SCALE) || 0.3))),
          maxHeight: Math.max(Number(chartStyle?.DEFAULT_HEIGHT) || Number(chartStyle?.DEFAULT_WIDTH) || 640, Math.round((Number(chartStyle?.DEFAULT_HEIGHT) || Number(chartStyle?.DEFAULT_WIDTH) || 640) * Math.max(Number(chartStyle?.RESIZE_MAX_SCALE) || 3, Number(chartStyle?.RESIZE_MIN_SCALE) || 0.3))),
          aspectRatio: chartStyle?.DEFAULT_ASPECT_RATIO || 1,
          aspectLocked: chartStyle?.DEFAULT_ASPECT_LOCKED === true
        };
        debugLog('Debug: componentLayout fallback sizing used', { component: componentName, fallbackSizing });
        return fallbackSizing;
      })();

      const userResizeOptions = config?.resizableBoxOptions || {};
      const shouldSkipResizePhaseSchedule = (() => {
        const configuredPhases = config?.skipScheduleOnResizePhases;
        if(typeof configuredPhases === 'function'){
          return phase => {
            try{
              return !!configuredPhases(phase, { elements, component: componentName });
            }catch(err){
              console.error('Shared.componentLayout skipScheduleOnResizePhases error', err);
              return false;
            }
          };
        }
        if(configuredPhases instanceof Set){
          return phase => configuredPhases.has(phase);
        }
        if(Array.isArray(configuredPhases)){
          const normalized = new Set(configuredPhases.map(phase => String(phase)));
          return phase => normalized.has(String(phase));
        }
        return () => false;
      })();
      const isDisplayOnlyZoomPhase = phase => phase === 'zoom';
      const isResizeStartPhase = phase => phase === 'start' || phase === 'move';
      const isResizeFinalizePhase = phase => phase === 'end'
        || phase === 'reset'
        || phase === 'undo'
        || phase === 'redo'
        || phase === 'programmatic';
      let resizeInteractionCacheCleared = false;
      const clearActiveResizeRenderCache = phase => {
        if(isResizeFinalizePhase(phase)){
          resizeInteractionCacheCleared = false;
          return;
        }
        if(!isResizeStartPhase(phase) || resizeInteractionCacheCleared){
          return;
        }
        resizeInteractionCacheCleared = true;
        const sessionApi = global.Main?.session || null;
        if(!sessionApi){
          return;
        }
        const tabId = normalizeTabId(layoutTabId);
        if(!tabId){
          return;
        }
        const tabs = Array.isArray(sessionApi.workspaceState?.tabs) ? sessionApi.workspaceState.tabs : [];
        const targetTab = tabs.find(tab => tab && String(tab.id || '') === tabId) || null;
        if(!targetTab || targetTab.type !== componentName){
          return;
        }
        let cleared = false;
        if(typeof sessionApi.clearTabRenderCache === 'function'){
          cleared = sessionApi.clearTabRenderCache(targetTab, {
            tabId,
            reason: `${componentName}-resize-start`
          }) || cleared;
        }
        if(typeof sessionApi.clearTabArchiveRenderCache === 'function'){
          cleared = sessionApi.clearTabArchiveRenderCache(targetTab, {
            tabId,
            reason: `${componentName}-resize-start`
          }) || cleared;
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          debugLog('Debug: componentLayout resize-start render cache invalidation', {
            component: componentName,
            tabId,
            phase: phase || null,
            cleared
          });
        }
      };
      const onResize = phase => {
        if(!ownsLayout()){ return; }
        clearActiveResizeRenderCache(phase);
        const zoomDisplayOnly = isDisplayOnlyZoomPhase(phase);
        const phaseSkipSchedule = shouldSkipResizePhaseSchedule(phase);
        // Zoom is a visual magnifier. It changes the displayed envelope, not
        // the component's graph geometry or draw state.
        debugLog('Debug: componentLayout resizable onResize', {
          component: componentName,
          phase,
          zoomDisplayOnly,
          phaseSkipSchedule
        });
        const hasComponentResizeOwner = typeof userResizeOptions.onResize === 'function';
        const flags = evaluateScheduleFlags({
          source: 'resize',
          phase,
          skipSchedule: zoomDisplayOnly || phaseSkipSchedule || hasComponentResizeOwner
        });
        syncPanels({
          skipSchedule: flags.skipSchedule || zoomDisplayOnly || hasComponentResizeOwner,
          preserveSvgBoxPresentation: zoomDisplayOnly,
          source: 'resize',
          phase
        });
        if(!zoomDisplayOnly && typeof Shared.axisControls?.refreshActivePanel === 'function'){
          try{
            Shared.axisControls.refreshActivePanel({
              scopeId: componentName,
              reason: `component-layout-resize-${phase || 'unknown'}`,
              phase,
              component: componentName
            });
          }catch(err){
            console.error('Shared.componentLayout axisControls refresh error', err);
          }
        }
        if(flags.suppressResizeCallback || zoomDisplayOnly){
          return;
        }
        if(typeof userResizeOptions.onResize === 'function'){
          const userInitiatedResize = phase === 'start'
            || phase === 'move'
            || phase === 'drag'
            || phase === 'end'
            || phase === 'reset'
            || phase === 'undo'
            || phase === 'redo';
          const resizeMeta = {
            source: 'resize',
            phase: phase || null,
            component: componentName,
            componentKey: componentName,
            tabId: layoutTabId || null,
            reason: `component-layout-resize-${phase || 'unknown'}`,
            userInitiated: userInitiatedResize
          };
          const lifecycleSuppressed = typeof Shared.componentLifecycle?.shouldSuppressDraw === 'function'
            && Shared.componentLifecycle.shouldSuppressDraw(componentName, resizeMeta) === true;
          if(lifecycleSuppressed){
            if(isDebugEnabled()){
              debugLog('Debug: componentLayout component resize callback suppressed by lifecycle', resizeMeta);
            }
            return;
          }
          try{
            userResizeOptions.onResize(phase, { elements, component: componentName });
          }catch(err){
            console.error('Shared.componentLayout resizable onResize error', err);
          }
        }
      };

      applyTabScopedResizerFontResizeScope(elements.resizeTarget, componentName, layoutTabId || null);
      Shared.attachResizableBox(elements.resizeTarget, {
        defaultWidth: sizing.width,
        defaultHeight: sizing.height,
        minWidth: sizing.minWidth,
        minHeight: sizing.minHeight,
        maxWidth: sizing.maxWidth,
        maxHeight: sizing.maxHeight,
        defaultAspectLocked: sizing.aspectLocked === true,
        aspectRatio: Number.isFinite(sizing.aspectRatio) ? sizing.aspectRatio : 1,
        allowUnlimitedWidth: true,
        allowUnlimitedHeight: true,
        componentName,
        tabId: layoutTabId || undefined,
        graphPanel: elements.graphPanel,
        ...userResizeOptions,
        controlsHost: elements.controlsHost,
        onResize
      });
      ownedResizeApi = elements.resizeTarget.__sharedResizableBoxApi || null;
      debugLog('Debug: componentLayout attachResizableBox applied', { component: componentName });
    }else{
      debugLog('Debug: componentLayout attachResizableBox skipped', {
        component: componentName,
        hasTarget: !!elements.resizeTarget,
        hasHelper: typeof Shared.attachResizableBox === 'function'
      });
    }

    let panelDragResizerApi = null;
    if(elements.panelResizer && elements.tablePanel && elements.graphPanel && typeof Shared.resizer?.attachPanelDragResizer === 'function'){
      const inputHost = elements.hotWrapper || elements.tablePanel.querySelector('.data-table-viewport');
      const panelHeaders = inputHost && elements.panelResizer.closest('.workspace-page')
        ? ensureWorkspacePanelHeaders(inputHost, elements.graphPanel)
        : {};
      panelDragResizerApi = Shared.resizer.attachPanelDragResizer({
        ...panelHeaders,
        panelResizer: elements.panelResizer,
        tablePanel: elements.tablePanel,
        graphPanel: elements.graphPanel,
        configPanel: elements.configPanel,
        debugLabel: componentName,
        syncPanels: opts => syncPanels(opts || {}),
        computeMinSvgWidth: () => {
          const computed = computeMinSvgWidth({ elements, component: componentName });
          debugLog('Debug: componentLayout computeMinSvgWidth invoked', { component: componentName, computed });
          return computed;
        },
        onMinSvgWidth: value => updateMinSvgWidth(value),
        rememberExpandedSplit: fraction => rememberExpandedSplit(
          normalizeExpandedTableFraction(panelState.workspaceSplit?.tableFraction) ?? fraction
        ),
        getWorkspaceSplit: () => ({
          tableFraction: panelState.workspaceSplit?.tableFraction ?? null,
          lastExpandedTableFraction: panelState.lastExpandedTableFraction
        }),
        ...config?.panelResizerOptions,
        tabId: layoutTabId || undefined,
        ownsPanels: () => ownsLayout() && (!layoutTabId || [
          elements.tablePanel, elements.graphPanel, elements.panelResizer, inputHost
        ].filter(Boolean).every(node => resolveElementOwnerTabId(node) === layoutTabId))
      });
      debugLog('Debug: componentLayout panel drag resizer attached', { component: componentName });
    }else{
      debugLog('Debug: componentLayout panel drag resizer skipped', {
        component: componentName,
        hasPanelResizer: !!elements.panelResizer,
        hasTable: !!elements.tablePanel,
        hasGraph: !!elements.graphPanel,
        hasHelper: typeof Shared.resizer?.attachPanelDragResizer === 'function'
      });
    }

    const STYLE_PROPS = ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight', 'flex', 'flexBasis', 'aspectRatio'];

    const cloneDataset = (element) => {
      if(!element || !element.dataset){ return null; }
      const entries = Object.entries(element.dataset);
      if(!entries.length){ return null; }
      const clone = {};
      entries.forEach(([key, value]) => {
        // Derived presentation geometry is intentionally excluded from the
        // canonical component-layout snapshot.  Rehydrating it as layout
        // authority would let content-envelope state overwrite the user frame.
        if(isDerivedPresentationKey(key)){
          return;
        }
        if(PANEL_LAYOUT_DATASET_KEYS.has(key)){
          return;
        }
        clone[key] = value;
      });
      return clone;
    };

    const cloneStyle = (element) => {
      if(!element || !element.style){ return null; }
      const result = {};
      STYLE_PROPS.forEach(prop => {
        const value = element.style[prop];
        if(typeof value === 'string' && value.length){
          result[prop] = value;
        }
      });
      return Object.keys(result).length ? result : null;
    };

    const normalizeLiveResizableSnapshot = (element, snapshot, contextLabel) => {
      if(!element || !snapshot || typeof snapshot !== 'object'){
        return snapshot;
      }
      const dataset = snapshot.dataset && typeof snapshot.dataset === 'object'
        ? { ...snapshot.dataset }
        : {};
      projectResizableApiStateToDataset(dataset, readResizableApiState(element));
      const style = snapshot.style && typeof snapshot.style === 'object'
        ? { ...snapshot.style }
        : {};
      const rect = element.getBoundingClientRect?.() || null;
      const zoomScaleRaw = Number(dataset.resizerZoomLevel || dataset.resizerZoom);
      const zoomScale = Number.isFinite(zoomScaleRaw) && zoomScaleRaw > 0 ? zoomScaleRaw : 1;
      const liveWidth = Number(rect?.width);
      const liveHeight = Number(rect?.height);
      const styleWidth = parsePositivePx(style.width);
      const styleHeight = parsePositivePx(style.height);
      const baseWidthPx = parsePositivePx(dataset.graphWidthPx || dataset.svgWidth || dataset.graphDefaultWidth || dataset.resizerBaseWidth)
        || (Number.isFinite(styleWidth) && styleWidth > 0 ? Number((styleWidth / zoomScale).toFixed(6)) : NaN)
        || (Number.isFinite(liveWidth) && liveWidth > 0 ? Number((liveWidth / zoomScale).toFixed(6)) : NaN);
      const baseHeightPx = parsePositivePx(dataset.graphHeightPx || dataset.svgHeight || dataset.graphDefaultHeight || dataset.resizerBaseHeight)
        || (Number.isFinite(styleHeight) && styleHeight > 0 ? Number((styleHeight / zoomScale).toFixed(6)) : NaN)
        || (Number.isFinite(liveHeight) && liveHeight > 0 ? Number((liveHeight / zoomScale).toFixed(6)) : NaN);
      const graphView = Shared.resizer?.getGraphViewState?.(layoutTabId);
      const savedScale = graphView?.mode === 'fit' ? 1 : (Number(graphView?.zoomLevel) || zoomScale);
      const widthPx = Number.isFinite(baseWidthPx) && baseWidthPx > 0 ? Number((baseWidthPx * savedScale).toFixed(6)) : NaN;
      const heightPx = Number.isFinite(baseHeightPx) && baseHeightPx > 0 ? Number((baseHeightPx * savedScale).toFixed(6)) : NaN;
      if(graphView){
        dataset.resizerZoom = String(savedScale);
        dataset.resizerZoomLevel = String(savedScale);
        ['minWidth', 'minHeight', 'maxWidth', 'maxHeight'].forEach(key => {
          const numeric = parsePositivePx(style[key]);
          if(Number.isFinite(numeric)) style[key] = `${Number((numeric / zoomScale * savedScale).toFixed(6))}px`;
        });
      }
      if(Number.isFinite(widthPx) && widthPx > 0){
        style.width = `${widthPx}px`;
        dataset.resizerWidth = style.width;
      }
      if(Number.isFinite(heightPx) && heightPx > 0){
        style.height = `${heightPx}px`;
        dataset.resizerHeight = style.height;
      }
      if(Number.isFinite(baseWidthPx) && baseWidthPx > 0){
        dataset.resizerBaseWidth = String(baseWidthPx);
        dataset.graphWidthPx = dataset.graphWidthPx || String(baseWidthPx);
        dataset.svgWidth = dataset.svgWidth || String(baseWidthPx);
      }
      if(Number.isFinite(baseHeightPx) && baseHeightPx > 0){
        dataset.resizerBaseHeight = String(baseHeightPx);
        dataset.graphHeightPx = dataset.graphHeightPx || String(baseHeightPx);
        dataset.svgHeight = dataset.svgHeight || String(baseHeightPx);
      }
      if(dataset.resizerAspectLocked === 'true' && Number.isFinite(baseWidthPx) && baseWidthPx > 0 && Number.isFinite(baseHeightPx) && baseHeightPx > 0){
        dataset.resizerAspectRatio = String(baseWidthPx / baseHeightPx);
        style.aspectRatio = `${baseWidthPx} / ${baseHeightPx}`;
      }
      debugLog('Debug: componentLayout live resizable snapshot normalized', {
        component: componentName,
        context: contextLabel,
        widthPx: Number.isFinite(widthPx) ? widthPx : null,
        heightPx: Number.isFinite(heightPx) ? heightPx : null,
        baseWidthPx: Number.isFinite(baseWidthPx) ? baseWidthPx : null,
        baseHeightPx: Number.isFinite(baseHeightPx) ? baseHeightPx : null,
        aspectLocked: dataset.resizerAspectLocked === 'true',
        aspectRatio: dataset.resizerAspectRatio || null,
        zoomScale
      });
      return {
        style: Object.keys(style).length ? style : null,
        dataset: Object.keys(dataset).length ? dataset : null
      };
    };

    const captureState = (options = {}) => {
      if(disposed){ return null; }
      if(layoutTabId && !elementsBelongToLayoutTab(elements, layoutTabId)){
        debugLog('Debug: componentLayout captureState skipped tab-owner mismatch', {
          component: componentName,
          tabId: layoutTabId,
          ownerTabId: resolveElementsOwnerTabId(elements) || null
        });
        return null;
      }
      const hasManualPanelSizing = elements.tablePanel?.dataset?.panelManualWidth === 'true'
        || elements.graphPanel?.dataset?.panelManualWidth === 'true';
      // Once a responsive split has been restored, its requested fraction is the
      // durable value. The browser may report a slightly different ratio after
      // flex sizing, min-content constraints, or a cache rebind. Only replace it
      // with measured geometry after an explicit divider drag.
      let workspaceSplit = panelState.workspaceSplit;
      const canCaptureMeasuredSplit = !elements.graphPanel?.parentElement?.hasAttribute('data-workspace-data-only')
        && !isVerticalPanelLayout(elements.tablePanel, elements.graphPanel)
        && (!workspaceSplit || hasManualPanelSizing);
      if(canCaptureMeasuredSplit){
        const currentTableFraction = captureWorkspaceTableFraction(elements.tablePanel, elements.graphPanel);
        if(currentTableFraction !== null) workspaceSplit = { version: 1, tableFraction: currentTableFraction };
      }
      const currentFraction = workspaceSplit?.tableFraction;
      const lastExpanded = normalizeExpandedTableFraction(currentFraction) ?? panelState.lastExpandedTableFraction;
      if(options.preparation !== true){
        panelState.workspaceSplit = workspaceSplit;
        rememberExpandedSplit(currentFraction);
      }
      const workspace = workspaceSplit ? { ...workspaceSplit } : null;
      if(workspace && (currentFraction === 0 || currentFraction === 1) && lastExpanded !== null){
        workspace.lastExpandedTableFraction = lastExpanded;
      }
      const normalizedSvgSnapshot = normalizeLiveResizableSnapshot(elements.svgBox, {
        style: cloneStyle(elements.svgBox),
        dataset: cloneDataset(elements.svgBox)
      }, 'svgBox');
      const dataset = normalizedSvgSnapshot?.dataset;
      if (dataset) {
        // These are derived measurements, not persistent legend controls.
        // Never reuse a previous rendered measurement as current evidence.
        delete dataset.cartesianLegendOffsetX;
        delete dataset.cartesianLegendOffsetY;
        delete dataset.cartesianLegendSampleOffsetX;
        delete dataset.cartesianLegendSampleOffsetY;
        const svgs = elements.svgBox?.querySelectorAll?.('svg[data-cartesian-layout-complete="true"]') || [];
        const matches = Array.from(svgs).filter(svg => layoutTabId
          && svg.dataset.cartesianLayoutTabId === layoutTabId
          && svg.dataset.graphFrameOwnerTabId === layoutTabId
          && svg.dataset.graphFramePublication === 'committed'
          && svg.dataset.cartesianLayoutComponent === componentName
          && svg.dataset.cartesianPublicationGeneration === dataset.cartesianPublicationGeneration
          && ['X','Y','Width','Height'].every(key => svg.dataset['cartesianPlot'+key] === dataset['cartesianPlot'+key]));
        projectCartesianLegendOffset(dataset, matches.length === 1 ? matches[0] : null, layoutTabId);
      }
      const state = {
        version: 1,
        component: componentName,
        graphView: Shared.resizer?.getGraphViewState?.(layoutTabId)
          ? { ...Shared.resizer.getGraphViewState(layoutTabId) } : null,
        minSvgWidth: Number.isFinite(panelState.minSvgWidth) ? panelState.minSvgWidth : null,
        workspace,
        svgBox: normalizedSvgSnapshot,
        tablePanel: {
          style: null,
          dataset: cloneDataset(elements.tablePanel)
        },
        graphPanel: {
          style: null,
          dataset: cloneDataset(elements.graphPanel)
        },
        configPanel: {
          style: cloneStyle(elements.configPanel)
        }
      };
      if(layoutTabId){
        ['svgBox', 'tablePanel', 'graphPanel', 'configPanel'].forEach(key => {
          if(state[key]?.dataset){
            state[key].dataset = rehomeDatasetForTab(state[key].dataset, componentName, layoutTabId);
          }
        });
      }
      debugLog('Debug: componentLayout captureState', {
        component: componentName,
        tabId: layoutTabId || null,
        hasSvg: !!state.svgBox?.style || !!state.svgBox?.dataset,
        hasTable: !!state.tablePanel?.dataset || !!state.workspace,
        minSvgWidth: state.minSvgWidth
      });
      return state;
    };

    const applyStyle = (element, map, contextLabel, options = {}) => {
      if(!element){ return; }
      const reset = options.reset === true;
      if(reset && element.style){
        STYLE_PROPS.forEach(prop => {
          try{
            element.style[prop] = '';
          }catch(err){
            console.error('Shared.componentLayout applyStyle reset error', { component: componentName, prop, context: contextLabel, err });
          }
        });
      }
      if(!map){ return; }
      Object.entries(map).forEach(([prop, value]) => {
        try{
          element.style[prop] = value || '';
        }catch(err){
          console.error('Shared.componentLayout applyStyle error', { component: componentName, prop, value, context: contextLabel, err });
        }
      });
    };

    const applyDataset = (element, map, contextLabel, options = {}) => {
      if(!element || !element.dataset){ return; }
      const reset = options.reset === true;
      const sanitizedMap = map ? rehomeDatasetForTab(map, componentName, options.tabId || layoutTabId) : map;
      if(reset){
        const keys = Object.keys(element.dataset);
        keys.forEach(key => {
          if(isDerivedPresentationKey(key)) return;
          if(!sanitizedMap || !Object.prototype.hasOwnProperty.call(sanitizedMap, key)){
            try{
              delete element.dataset[key];
            }catch(err){
              console.error('Shared.componentLayout applyDataset reset error', { component: componentName, key, context: contextLabel, err });
            }
          }
        });
      }
      if(!sanitizedMap){ return; }
      Object.entries(sanitizedMap).forEach(([key, value]) => {
        if(isDerivedPresentationKey(key) || PANEL_LAYOUT_DATASET_KEYS.has(key)){
          return;
        }
        try{
          if(value === undefined || value === null || value === ''){
            delete element.dataset[key];
          }else{
            element.dataset[key] = String(value);
          }
        }catch(err){
          console.error('Shared.componentLayout applyDataset error', { component: componentName, key, value, context: contextLabel, err });
        }
      });
    };

    const styleSnapshotMatches = (element, map, options = {}) => {
      const current = options.currentSnapshot?.style || cloneStyle(element) || {};
      const target = map && typeof map === 'object' ? map : {};
      const keys = new Set([...Object.keys(current), ...Object.keys(target)]);
      if(options.reset !== true){
        Object.keys(target).forEach(key => keys.add(key));
      }
      for(const key of keys){
        if(options.reset !== true && !Object.prototype.hasOwnProperty.call(target, key)){
          continue;
        }
        if(String(current[key] || '') !== String(target[key] || '')){
          return false;
        }
      }
      return true;
    };

    const datasetSnapshotMatches = (element, map, options = {}) => {
      if(!element?.dataset){
        return !map || !Object.keys(map).length;
      }
      const current = options.currentSnapshot?.dataset || cloneDataset(element) || {};
      const target = map && typeof map === 'object'
        ? rehomeDatasetForTab(map, componentName, options.tabId || layoutTabId)
        : {};
      const keys = new Set([...Object.keys(target)]);
      if(options.reset === true){
        Object.keys(current).forEach(key => keys.add(key));
      }
      for(const key of keys){
        if(isDerivedPresentationKey(key)) continue;
        if(options.reset !== true && !Object.prototype.hasOwnProperty.call(target, key)){
          continue;
        }
        if(String(current[key] || '') !== String(target[key] || '')){
          return false;
        }
      }
      return true;
    };

    const layoutStateAlreadyApplied = (state, options = {}) => {
      if(Number.isFinite(state.minSvgWidth) && Number.isFinite(panelState.minSvgWidth) && Number(state.minSvgWidth) !== Number(panelState.minSvgWidth)){
        return false;
      }
      const tabId = options.tabId || layoutTabId || null;
      const hasExplicitWorkspaceSplit = normalizeWorkspaceTableFraction(
        state?.workspace?.tableFraction
          ?? state?.workspace?.panelSplit?.tableFraction
      ) !== null;
      if(hasExplicitWorkspaceSplit){
        const targetFraction = resolveWorkspaceTableFraction(state);
        const targetExpanded = normalizeExpandedTableFraction(state?.workspace?.lastExpandedTableFraction)
          ?? normalizeExpandedTableFraction(targetFraction);
        if(panelState.lastExpandedTableFraction !== targetExpanded
          || panelState.workspaceSplit?.tableFraction !== targetFraction){
          return false;
        }
        const currentTableFraction = captureWorkspaceTableFraction(elements.tablePanel, elements.graphPanel);
        if(!isVerticalPanelLayout(elements.tablePanel, elements.graphPanel)
          && (currentTableFraction === null || Math.abs(currentTableFraction - resolveWorkspaceTableFraction(state)) > 0.01)){
          return false;
        }
        if(elements.tablePanel?.dataset?.panelManualWidth === 'true'
          || elements.graphPanel?.dataset?.panelManualWidth === 'true'){
          return false;
        }
      }
      const currentSvgSnapshot = state.graphView?.mode === 'fit'
        ? normalizeLiveResizableSnapshot(elements.svgBox, {
            style: cloneStyle(elements.svgBox),
            dataset: cloneDataset(elements.svgBox)
          }, 'layout-state-check')
        : null;
      return styleSnapshotMatches(elements.tablePanel, state.tablePanel?.style, { reset: options.resetStyles === true })
        && datasetSnapshotMatches(elements.tablePanel, state.tablePanel?.dataset, { reset: options.resetDataset === true, tabId })
        && styleSnapshotMatches(elements.graphPanel, state.graphPanel?.style, { reset: options.resetStyles === true })
        && datasetSnapshotMatches(elements.graphPanel, state.graphPanel?.dataset, { reset: options.resetDataset === true, tabId })
        && styleSnapshotMatches(elements.configPanel, state.configPanel?.style, { reset: options.resetStyles === true })
        && styleSnapshotMatches(elements.svgBox, state.svgBox?.style, { reset: options.resetStyles === true, currentSnapshot: currentSvgSnapshot })
        && datasetSnapshotMatches(elements.svgBox, state.svgBox?.dataset, { reset: options.resetDataset === true, tabId, currentSnapshot: currentSvgSnapshot })
        && resizableApiMatchesLayout(elements.svgBox, state.svgBox);
    };

    const applyState = (state, options = {}) => {
      const ownerTabId = options.tabId || layoutTabId;
      if(!ownsLayout() || (ownerTabId && !elementsBelongToLayoutTab(elements, ownerTabId))){
        debugLog('Debug: componentLayout applyState skipped tab-owner mismatch or disposed layout', {
          component: componentName,
          tabId: ownerTabId || null,
          ownerTabId: resolveElementsOwnerTabId(elements) || null,
          reason: options.reason || null
        });
        return false;
      }
      const resetStyles = options.resetStyles === true;
      const resetDataset = options.resetDataset === true;
      if(!state || typeof state !== 'object'){
        if(resetStyles || resetDataset){
          panelState.workspaceSplit = null;
          panelState.lastExpandedTableFraction = null;
          clearPanelLayoutProjection(elements.tablePanel, elements.graphPanel, elements.svgBox);
          applyDataset(elements.tablePanel, null, 'table', { reset: resetDataset });
          applyDataset(elements.graphPanel, null, 'graph', { reset: resetDataset });
          applyStyle(elements.configPanel, null, 'config', { reset: resetStyles });
          applyStyle(elements.svgBox, null, 'svg', { reset: resetStyles });
          applyDataset(elements.svgBox, null, 'svg', { reset: resetDataset });
          const skipSchedule = options.skipSchedule === true;
          syncPanels({ skipSchedule });
          debugLog('Debug: componentLayout applyState reset', {
            component: componentName,
            resetStyles,
            resetDataset,
            skipSchedule
          });
          return true;
        }
        return false;
      }
      const clonedState = state;
      const previousGraphView = Shared.resizer?.getGraphViewState?.(ownerTabId);
      const restoredGraphView = Shared.resizer?.restoreGraphViewState?.(ownerTabId, clonedState);
      const graphViewChanged = previousGraphView?.mode !== restoredGraphView?.mode
        || previousGraphView?.zoomLevel !== restoredGraphView?.zoomLevel;
      if(options.skipIfUnchanged === true && !graphViewChanged && layoutStateAlreadyApplied(clonedState, options)){
        debugLog('Debug: componentLayout applyState skipped unchanged', {
          component: componentName,
          tabId: options.tabId || layoutTabId || null,
          reason: options.reason || null
        });
        return false;
      }
      if(Number.isFinite(clonedState.minSvgWidth)){
        updateMinSvgWidth(clonedState.minSvgWidth);
      }
      const restoredFraction = resolveWorkspaceTableFraction(clonedState);
      panelState.workspaceSplit = restoredFraction === null
        ? null
        : { version: 1, tableFraction: restoredFraction };
      panelState.lastExpandedTableFraction = normalizeExpandedTableFraction(clonedState.workspace?.lastExpandedTableFraction)
        ?? normalizeExpandedTableFraction(restoredFraction);
      clearPanelLayoutProjection(elements.tablePanel, elements.graphPanel, elements.svgBox);
      applyDataset(elements.tablePanel, clonedState.tablePanel?.dataset, 'table', { reset: resetDataset });
      applyDataset(elements.graphPanel, clonedState.graphPanel?.dataset, 'graph', { reset: resetDataset });
      applyStyle(elements.configPanel, clonedState.configPanel?.style, 'config', { reset: resetStyles });
      applyStyle(elements.svgBox, clonedState.svgBox?.style, 'svg', { reset: resetStyles });
      applyDataset(elements.svgBox, clonedState.svgBox?.dataset, 'svg', { reset: resetDataset });
      chartStyle.restoreProportionalFontResize?.(elements.svgBox, { tabId: ownerTabId, origin: 'component-layout-apply' });
      const appliedAspect = elements.svgBox?.dataset?.resizerAspectLocked;
      if((appliedAspect === 'true' || appliedAspect === 'false')
        && typeof elements.svgBox?.__sharedResizableBoxApi?.setAspectLocked === 'function'){
        elements.svgBox.__sharedResizableBoxApi.setAspectLocked(appliedAspect === 'true', {
          reason: options.reason || 'component-layout-apply',
          preserveGeometry: true
        });
      }
      if(elements.svgBox?.dataset?.resizerAspectLocked === 'true'){
        const appliedWidth = Number.parseFloat(elements.svgBox.style?.width || elements.svgBox.dataset?.resizerWidth || '');
        const appliedHeight = Number.parseFloat(elements.svgBox.style?.height || elements.svgBox.dataset?.resizerHeight || '');
        const zoomCandidate = Number(elements.svgBox.dataset?.resizerZoomLevel || elements.svgBox.dataset?.resizerZoom);
        const zoomScale = Number.isFinite(zoomCandidate) && zoomCandidate > 0 ? zoomCandidate : 1;
        const baseWidth = parsePositivePx(elements.svgBox.dataset.graphWidthPx || elements.svgBox.dataset.resizerBaseWidth)
          || (Number.isFinite(appliedWidth) && appliedWidth > 0 ? Number((appliedWidth / zoomScale).toFixed(6)) : NaN);
        const baseHeight = parsePositivePx(elements.svgBox.dataset.graphHeightPx || elements.svgBox.dataset.resizerBaseHeight)
          || (Number.isFinite(appliedHeight) && appliedHeight > 0 ? Number((appliedHeight / zoomScale).toFixed(6)) : NaN);
        if(Number.isFinite(baseWidth) && baseWidth > 0 && Number.isFinite(baseHeight) && baseHeight > 0){
          elements.svgBox.dataset.resizerAspectRatio = String(baseWidth / baseHeight);
          elements.svgBox.dataset.resizerBaseWidth = String(baseWidth);
          elements.svgBox.dataset.resizerBaseHeight = String(baseHeight);
          elements.svgBox.dataset.resizerWidth = `${appliedWidth}px`;
          elements.svgBox.dataset.resizerHeight = `${appliedHeight}px`;
          debugLog('Debug: componentLayout applyState normalized svg sizing authority', {
            component: componentName,
            widthPx: appliedWidth,
            heightPx: appliedHeight,
            baseWidth,
            baseHeight,
            aspectRatio: elements.svgBox.dataset.resizerAspectRatio
          });
        }
      }
      const overrideTab = options.tabId ? Shared.workspaceTabs?.resolveTab?.(options.tabId) : null;
      const overrideAspectLocked = overrideTab?.sharedState?.layout?.resizer?.aspectLocked;
      const snapshotAspectLockRaw = clonedState.svgBox?.dataset?.resizerAspectLocked ?? clonedState.svgBox?.dataset?.aspectLocked;
      const snapshotHasAspectLock = snapshotAspectLockRaw !== undefined && snapshotAspectLockRaw !== null && snapshotAspectLockRaw !== '';
      if(typeof overrideAspectLocked === 'boolean' && !snapshotHasAspectLock){
        applyAspectLockToSvgBox(elements.svgBox, overrideAspectLocked);
      }else if(typeof overrideAspectLocked === 'boolean' && snapshotHasAspectLock && typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        debugLog('Debug: componentLayout shared aspect-lock override skipped; layout snapshot is authoritative', {
          component: componentName,
          tabId: options.tabId || layoutTabId || null,
          snapshotAspectLock: String(snapshotAspectLockRaw),
          sharedAspectLock: overrideAspectLocked
        });
      }
      const zoomApi = elements.svgBox?.__sharedResizableBoxApi;
      if(zoomApi && typeof zoomApi.setZoomLevel === 'function'){
        const requestedZoom = restoredGraphView?.mode === 'fit'
          ? zoomApi.getFitZoomLevel()
          : Number(elements.svgBox?.dataset?.resizerZoomLevel || elements.svgBox?.dataset?.resizerZoom);
        if(Number.isFinite(requestedZoom) && requestedZoom > 0){
          zoomApi.setZoomLevel(requestedZoom, { mode: 'projection', reason: `${componentName}-layout-apply` });
        }
      }
      const skipSchedule = options.skipSchedule === true;
      syncPanels({ skipSchedule });
      harmonizeSvgBoxStyleWithGraphDataset(elements.svgBox, componentName, options.reason || 'layout-apply-post-sync');
      // Restore the resizer runtime after panel sync so the saved frame and its
      // sizing reference remain the final authority.
      syncResizableApiFromLayout(componentName, elements.svgBox, clonedState.svgBox, {
        tabId: options.tabId || layoutTabId || null,
        reason: `${componentName}-layout-apply-state-sync`
      });
      runAspectLockPolicy(options.reason || 'layout-apply-policy', { phase: 'apply', state: clonedState, options });
      harmonizeSvgBoxStyleWithGraphDataset(elements.svgBox, componentName, options.reason || 'layout-apply-final-sync');
      elements.svgBox?.__sharedResizableBoxApi?.refreshFit?.();
      debugLog('Debug: componentLayout applyState', {
        component: componentName,
        applied: true,
        skipSchedule
      });
      return true;
    };

    syncPanels();

    const defaultState = captureState();
    const layoutApi = {
      componentName,
      tabId: layoutTabId || null,
      elements,
      syncPanels,
      syncAspectLockPolicy(reason = 'component-layout-api-policy', options = {}){
        return runAspectLockPolicy(reason, options);
      },
      requestScheduleDraw(options = {}){
        if(typeof scheduleDrawFn !== 'function'){
          return false;
        }
        const meta = {
          source: 'panel-visibility',
          component: componentName,
          componentKey: componentName,
          tabId: layoutTabId || null,
          reason: 'graph-panel-revealed',
          forceSchedule: true,
          userInitiated: true,
          ...(options || {})
        };
        if(!meta.tabId){
          return false;
        }
        Shared.componentLifecycle?.emitLifecycleEvent?.({
          componentKey: componentName,
          tabId: meta.tabId,
          action: 'draw-request',
          reason: meta.reason,
          details: { source: meta.source, via: 'panel-reveal' }
        });
        scheduleDrawFn(meta);
        return true;
      },
      setScheduleDraw(fn){
        scheduleDrawFn = typeof fn === 'function' ? fn : null;
        debugLog('Debug: componentLayout scheduleDraw updated', { component: componentName, hasSchedule: !!scheduleDrawFn });
      },
      suppressNextSchedule(options = {}){
        const delayMs = Number.isFinite(options?.delayMs) ? Number(options.delayMs) : restoreDelayMs;
        const count = Number.isFinite(options?.count) ? Math.max(0, Math.floor(options.count)) : 2;
        panelState.forceDeferUntil = Date.now() + Math.max(0, delayMs);
        panelState.forceDeferReason = options?.reason || 'manual';
        panelState.forceSkipSchedules = Math.max(panelState.forceSkipSchedules, count);
        if(isDebugEnabled()){
          debugLog('Debug: componentLayout schedule suppressed', {
            component: componentName,
            delayMs,
            reason: panelState.forceDeferReason,
            count: panelState.forceSkipSchedules
          });
        }
      },
      releaseSuppressedSchedules(options = {}){
        const hadDefer = panelState.forceDeferUntil > 0 || panelState.forceSkipSchedules > 0;
        panelState.forceDeferUntil = 0;
        panelState.forceDeferReason = null;
        panelState.forceSkipSchedules = 0;
        if(hadDefer && isDebugEnabled()){
          debugLog('Debug: componentLayout schedule suppression released', {
            component: componentName,
            reason: options?.reason || 'manual-release'
          });
        }
        return hadDefer;
      },
      updateSvgBox(node){
        elements.svgBox = node;
        if(!selectors.resizeTarget){
          elements.resizeTarget = node;
        }
        debugLog('Debug: componentLayout svgBox updated', { component: componentName, hasSvgBox: !!node });
      },
      updateMinSvgWidth,
      setIntrinsicContentSize(constraints = {}, options = {}){
        return applyIntrinsicContentSize(componentName, elements, constraints, {
          ...options,
          tabId: options.tabId || layoutTabId || null
        });
      },
      captureState,
      applyState,
      defaultState,
      destroy(){
        if(disposed){ return; }
        disposed = true;
        try{
          panelDragResizerApi?.detach();
        }catch(err){
          console.error('Shared.componentLayout destroy panel drag resizer error', err);
        }
        try{
          panelState.resizeObserver?.disconnect();
        }catch(err){
          console.error('Shared.componentLayout destroy observer error', err);
        }
        panelState.resizeObserver = null;
        try{
          ownedResizeApi?.destroy?.({ reason: 'component-layout-destroy' });
        }catch(err){
          console.error('Shared.componentLayout destroy resizable box error', err);
        }
        ownedResizeApi = null;
        const bucket = layoutRegistry[componentName];
        if(bucket && bucket.__isTabScopedBucket === true){
          if(layoutTabId && bucket.tabs?.[layoutTabId] === layoutApi){
            delete bucket.tabs[layoutTabId];
          }
          if(bucket.__default === layoutApi){
            bucket.__default = null;
          }
          debugLog('Debug: componentLayout registry entry removed', { component: componentName });
        }else if(layoutRegistry[componentName] === layoutApi){
          delete layoutRegistry[componentName];
          debugLog('Debug: componentLayout registry entry removed', { component: componentName });
        }
      }
    };

    const bucket = ensureRegistryBucket(componentName);
    if(bucket){
      if(layoutTabId){
        bucket.tabs[layoutTabId] = layoutApi;
      }else{
        bucket.__default = layoutApi;
      }
    }else{
      layoutRegistry[componentName] = layoutApi;
    }
    debugLog('Debug: componentLayout registry updated', { component: componentName, tabId: layoutTabId || null, hasCapture: true, hasApply: true });

    return layoutApi;
  };

  componentLayout.getOwnedLayoutFor = function getOwnedLayoutFor(componentName, options = {}){
    const normalizedComponent = String(componentName || '').trim();
    const tabId = normalizeTabId(options.tabId || options.workspaceTabId || options.activeTabId);
    if(!normalizedComponent || !tabId){ return null; }
    const entry = resolveRegistryEntry(normalizedComponent, { ...options, tabId, exact: true });
    if(!entry){ return null; }
    if(String(entry.componentName || '').trim() !== normalizedComponent){
      return null;
    }
    if(normalizeTabId(entry.tabId) !== tabId){
      return null;
    }
    const elementOwnerTabId = entry.elements ? resolveElementsOwnerTabId(entry.elements) : '';
    if(!elementOwnerTabId || elementOwnerTabId !== tabId){
      return null;
    }
    return entry;
  };

  componentLayout.captureStateFor = function captureStateFor(componentName, options = {}){
    if(!componentName){ return null; }
    const entry = resolveRegistryEntry(componentName, options);
    if(entry && typeof entry.captureState === 'function'){
      const targetTabId = normalizeTabId(options?.tabId || options?.workspaceTabId || options?.activeTabId);
      if(targetTabId && entry.elements && !elementsBelongToLayoutTab(entry.elements, targetTabId)){
        debugLog('Debug: componentLayout.captureStateFor skipped tab-owner mismatch', {
          component: componentName,
          tabId: targetTabId,
          ownerTabId: resolveElementsOwnerTabId(entry.elements) || null
        });
        return null;
      }
      try{
        return entry.captureState(options);
      }catch(err){
        console.error('Shared.componentLayout.captureStateFor error', { component: componentName, err });
      }
    }
    debugLog('Debug: componentLayout.captureStateFor skipped', { component: componentName, tabId: options?.tabId || null, hasEntry: !!entry });
    return null;
  };

  function projectCartesianLegendOffset(dataset, svg, tabId){
    // These measurements describe the candidate or committed graph, never a
    // separate user setting. Do not retain offsets from a prior scene.
    delete dataset.cartesianLegendOffsetX;
    delete dataset.cartesianLegendOffsetY;
    delete dataset.cartesianLegendSampleOffsetX;
    delete dataset.cartesianLegendSampleOffsetY;
    const legends = svg?.querySelectorAll('[data-legend-drag-contract="1"]') || [];
    const group = legends.length === 1 ? legends[0] : null;
    const transforms = group?.transform?.baseVal;
    const matrix = transforms?.numberOfItems === 1 ? transforms.getItem(0).matrix : null;
    if(group?.dataset.fontTabId === tabId && matrix
      && matrix.a === 1 && matrix.b === 0 && matrix.c === 0 && matrix.d === 1
      && [matrix.e, matrix.f, Number(dataset.cartesianPlotX), Number(dataset.cartesianPlotY)].every(Number.isFinite)){
      dataset.cartesianLegendOffsetX = String(matrix.e - Number(dataset.cartesianPlotX));
      dataset.cartesianLegendOffsetY = String(matrix.f - Number(dataset.cartesianPlotY));
      const sampleX=Number(group.dataset.legendSampleAnchorX),sampleY=Number(group.dataset.legendSampleAnchorY);
      if(Number.isFinite(sampleX)&&Number.isFinite(sampleY)){
        dataset.cartesianLegendSampleOffsetX=String(matrix.e+sampleX-Number(dataset.cartesianPlotX));
        dataset.cartesianLegendSampleOffsetY=String(matrix.f+sampleY-Number(dataset.cartesianPlotY));
      }
    }
  }

  componentLayout.prepareCartesianPresentationLayout = function prepareCartesianPresentationLayout(componentName, tab, options = {}){
    if(!tab?.id || (options.plan && (options.plan.owner?.tabId !== tab.id
      || options.plan.owner?.component !== componentName))) return null;
    const current = componentLayout.captureStateFor(componentName, { tabId: tab.id, exact: true, preparation: true });
    if(!current) return null;
    const api = options.svgBox?.__sharedResizableBoxApi;
    const layout = api?.projectPreparedFrameLayout?.(current, options.sizeReceipt, options.plan);
    if(!layout) return null;
    if(options.plan){
      const dataset = Shared.cartesianLayout.projectLayoutDataset(layout.svgBox.dataset, options.plan);
      Object.keys(dataset).forEach(key => { if(isDerivedPresentationKey(key)) delete dataset[key]; });
      projectCartesianLegendOffset(dataset, options.svg, tab.id);
      layout.svgBox.dataset = dataset;
    }
    if(options.fontInfo){
      const dataset = chartStyle.projectPreparedFontSizeDataset(options.fontInfo, options.svgBox, layout.svgBox.dataset);
      if(!dataset) return null;
      layout.svgBox.dataset = dataset;
    }
    return componentLayout.withTabLayoutOverrides(layout, tab);
  };

  componentLayout.applyStateFor = function applyStateFor(componentName, state, options = {}){
    if(!componentName){ return false; }
    const entry = resolveRegistryEntry(componentName, options);
    if(entry && typeof entry.applyState === 'function'){
      const targetTabId = normalizeTabId(options?.tabId || options?.workspaceTabId || options?.activeTabId);
      if(targetTabId && entry.elements && !elementsBelongToLayoutTab(entry.elements, targetTabId)){
        debugLog('Debug: componentLayout.applyStateFor skipped tab-owner mismatch', {
          component: componentName,
          tabId: targetTabId,
          ownerTabId: resolveElementsOwnerTabId(entry.elements) || null
        });
        return false;
      }
      try{
        return entry.applyState(state, options);
      }catch(err){
        console.error('Shared.componentLayout.applyStateFor error', { component: componentName, err });
      }
    }
    debugLog('Debug: componentLayout.applyStateFor skipped', { component: componentName, tabId: options?.tabId || null, hasEntry: !!entry });
    return false;
  };

  componentLayout.setIntrinsicContentSizeFor = function setIntrinsicContentSizeFor(componentName, constraints = {}, options = {}){
    if(!componentName){ return null; }
    const entry = resolveRegistryEntry(componentName, options);
    if(entry && typeof entry.setIntrinsicContentSize === 'function'){
      try{
        return entry.setIntrinsicContentSize(constraints, options);
      }catch(err){
        console.error('Shared.componentLayout.setIntrinsicContentSizeFor error', { component: componentName, err });
      }
    }
    debugLog('Debug: componentLayout.setIntrinsicContentSizeFor skipped', {
      component: componentName,
      tabId: options?.tabId || null,
      hasEntry: !!entry
    });
    return null;
  };

  componentLayout.getDefaultStateFor = function getDefaultStateFor(componentName, options = {}){
    if(!componentName){ return null; }
    const entry = resolveRegistryEntry(componentName, options);
    if(entry && entry.defaultState){
      return entry.defaultState;
    }
    debugLog('Debug: componentLayout getDefaultStateFor skipped', { component: componentName, tabId: options?.tabId || null, hasEntry: !!entry });
    return null;
  };

  componentLayout.suppressNextScheduleFor = function suppressNextScheduleFor(componentName, options = {}){
    if(!componentName){ return false; }
    const hasExplicitTabId = !!normalizeTabId(options.tabId || options.workspaceTabId || options.activeTabId);
    const entry = resolveRegistryEntry(componentName, hasExplicitTabId ? { ...options, exact: true } : options);
    if(entry && typeof entry.suppressNextSchedule === 'function'){
      try{
        entry.suppressNextSchedule(options);
        return true;
      }catch(err){
        console.error('Shared.componentLayout.suppressNextScheduleFor error', { component: componentName, err });
      }
    }
    if(storePendingScheduleSuppression(componentName, options)){
      return true;
    }
    debugLog('Debug: componentLayout.suppressNextScheduleFor skipped', { component: componentName, tabId: options?.tabId || null, hasEntry: !!entry });
    return false;
  };

  componentLayout.releaseSuppressedSchedulesFor = function releaseSuppressedSchedulesFor(componentName, options = {}){
    if(!componentName){ return false; }
    const hasExplicitTabId = !!normalizeTabId(options.tabId || options.workspaceTabId || options.activeTabId);
    const entry = resolveRegistryEntry(componentName, hasExplicitTabId ? { ...options, exact: true } : options);
    let released = false;
    if(entry && typeof entry.releaseSuppressedSchedules === 'function'){
      try{
        released = !!entry.releaseSuppressedSchedules(options);
      }catch(err){
        console.error('Shared.componentLayout.releaseSuppressedSchedulesFor error', { component: componentName, err });
      }
    }
    const tabId = normalizeTabId(options.tabId || options.workspaceTabId || options.activeTabId);
    const pendingKey = buildSuppressionKey(componentName, tabId);
    if(pendingKey && pendingScheduleSuppressions[pendingKey]){
      delete pendingScheduleSuppressions[pendingKey];
      released = true;
    }
    return released;
  };

  componentLayout.syncTabStateToControlsFor = function syncTabStateToControlsFor(componentName, options = {}){
    const tabId = normalizeTabId(options.tabId || options.workspaceTabId || options.activeTabId);
    if(!tabId){
      return false;
    }
    const entry = resolveRegistryEntry(componentName, { tabId, exact: true });
    if(!entry?.elements?.svgBox){
      return false;
    }
    const tab = Shared.workspaceTabs?.resolveTab?.(tabId) || null;
    componentLayout.syncPanelVisibility(tab);
    const aspectLocked = tab?.sharedState?.layout?.resizer?.aspectLocked;
    applyTabScopedResizerFontResizeScope(entry.elements.svgBox, componentName, tab?.id || tabId);
    let synced = false;
    if(typeof aspectLocked === 'boolean'){
      synced = applyAspectLockToSvgBox(entry.elements.svgBox, aspectLocked);
    }
    const policySynced = typeof entry.syncAspectLockPolicy === 'function'
      ? entry.syncAspectLockPolicy(options.reason || 'component-layout-tab-control-sync', {
          phase: 'control-sync',
          tab: tab || null,
          requestedAspectLocked: typeof aspectLocked === 'boolean' ? aspectLocked : null
        })
      : false;
    debugLog('Debug: componentLayout tab controls synced', {
      component: componentName || null,
      tabId: tab?.id || tabId || null,
      aspectLocked: typeof aspectLocked === 'boolean' ? aspectLocked : null,
      synced: synced || policySynced
    });
    return synced || policySynced;
  };

  componentLayout.syncPanelVisibility = function syncPanelVisibility(tab, workspace){
    if(!tab?.id || !tab.type) return;
    const entry = resolveRegistryEntry(tab.type, { tabId: tab.id, exact: true });
    const graphPanel = entry?.elements?.graphPanel;
    if(entry?.tabId !== tab.id || !graphPanel) return;
    const visibility = componentLayout.getPanelVisibility(tab);
    Shared.workspaceToolbar?.refreshPanelVisibility?.(tab);
    const graphWasHidden = graphPanel.hasAttribute('data-workspace-graph-hidden');
    if(workspace === undefined && graphWasHidden === !visibility.graph
      && graphPanel.hasAttribute('data-workspace-statistics-hidden') === !visibility.statistics) return;
    entry.syncPanels(workspace === undefined
      ? { source: 'panel-visibility', skipSchedule: true }
      : { source: 'panel-view', tableFraction: workspace?.tableFraction ?? null,
          skipSchedule: true, preserveSvgBoxPresentation: true });
    if(graphWasHidden && visibility.graph){
      entry.elements.svgBox?.__sharedResizableBoxApi?.refreshFit?.();
      if(typeof entry.requestScheduleDraw === 'function'){
        entry.requestScheduleDraw({
          source: 'panel-visibility',
          reason: 'graph-panel-revealed',
          tabId: tab.id,
          userInitiated: true,
          forceSchedule: true
        });
      }else if(typeof global.Components?.[tab.type]?.scheduleDraw === 'function'){
        Shared.componentLifecycle?.emitLifecycleEvent?.({
          componentKey: tab.type,
          tabId: tab.id,
          action: 'draw-request',
          reason: 'graph-panel-revealed',
          details: { source: 'panel-visibility', via: 'panel-reveal' }
        });
        global.Components[tab.type].scheduleDraw({
          source: 'panel-visibility',
          reason: 'graph-panel-revealed',
          tabId: tab.id,
          userInitiated: true,
          forceSchedule: true
        });
      }
    }
  };

})(window);
