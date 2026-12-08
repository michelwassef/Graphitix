(function(global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const fidelity = Shared.prismFidelityDetails = Shared.prismFidelityDetails || {};
  const state = { dialog: null, ownerTabId: '' };
  const importNotices = new WeakMap();
  let banner = null;
  let projectedNotice = null;
  let projectedTab = null;

  function element(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function nativeAnalyses(tab) {
    const config = tab?.payload?.config || {};
    const sourceId = String(tab?.prismBinding?.sourceId || '');
    const sourceDocuments = global.Main?.session?.workspaceState?.sourceDocuments;
    const sourceDescriptor = Array.isArray(sourceDocuments)
      ? sourceDocuments.find(source => String(source?.sourceId || '') === sourceId)
      : null;
    // A complete retained source index is canonical; tab bindings may be
    // graph-family projections and can omit unrelated native analyses.
    const completeSourceIndex = sourceDescriptor?.nativeAnalysisDescriptorsComplete === true
      ? sourceDescriptor.nativeAnalysisDescriptors : null;
    const candidates = [completeSourceIndex,
      config.prismAnalyses, config.nativeAnalyses, tab?.prismAnalyses,
      tab?.prismBinding?.nativeAnalysisSummaries, tab?.prismBinding?.nativeAnalyses,
      sourceDescriptor?.nativeAnalysisDescriptors];
    return candidates.find(value => Array.isArray(value) && value.length)
      || candidates.find(value => Array.isArray(value)) || [];
  }

  function nativeAnalysisLabel(analysis, index) {
    const descriptor = analysis?.nativeDescriptor?.sheet || analysis?.nativeDescriptor || analysis;
    const title = String(analysis?.title || descriptor?.title || '').trim();
    const kind = String(analysis?.analysisClass || descriptor?.analysisClass || 'native analysis').trim();
    return `${title || kind || `Analysis ${index + 1}`} (${kind || 'native'})`;
  }

  function countParameterLeaves(value){
    if(value === null || typeof value !== 'object') return 1;
    if(Array.isArray(value)) return value.reduce((count, item) => count + countParameterLeaves(item), 0);
    return Object.values(value).reduce((count, item) => count + countParameterLeaves(item), 0);
  }

  function parameterFieldCount(analysis){
    const safe = Shared.prismAnalyses?.parameterOnlyDescriptor?.(
      analysis?.nativeDescriptor || analysis
    );
    return safe?.parameters ? countParameterLeaves(safe.parameters.content || safe.parameters) : 0;
  }

  function declaredResultViewCount(analysis){
    const safe = Shared.prismAnalyses?.parameterOnlyDescriptor?.(
      analysis?.nativeDescriptor || analysis
    );
    return safe?.resultViews?.length || 0;
  }

  function formatSettingValue(value) {
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'string' && value.trim()) return value;
    return null;
  }

  function nativeAnalysisDetails(analysis, index) {
    const label = nativeAnalysisLabel(analysis, index);
    const status = String(analysis?.status || 'unsupported');
    const parameterCount = parameterFieldCount(analysis);
    const views = declaredResultViewCount(analysis);
    const settings = analysis?.settings && typeof analysis.settings === 'object'
      ? Object.entries(analysis.settings)
        .filter(([key, value]) => key !== 'datasetIds' && formatSettingValue(value) != null)
        .map(([key, value]) => `${key}=${formatSettingValue(value)}`)
        .join(', ')
      : '';
    const warning = Shared.prismAnalyses?.parameterOnlyDefinition?.(analysis)?.compatibilityWarning
      || analysis?.compatibilityWarning || '';
    const exact = !warning && (status === 'supported' || status === 'executable');
    const mapped = exact || status === 'parameter-mapped'
      || status === 'parameter-mapped-not-executable' || !!analysis?.settings;
    const mappingText = warning ? 'analysis recomputed using changed statistical settings' : exact ? 'analysis configured for Graphitix computation'
      : mapped ? 'parameters mapped; exact computation not certified'
        : 'analysis parameters retained; unsupported engine or options';
    return `${label}: ${mappingText}; ${parameterCount} parameter fields`
      + (views ? `; ${views} native result-view identities (no result data imported)` : '')
      + (settings ? `; mapped settings: ${settings}` : '')
      + (warning ? '; WARNING: ' + warning : '');
  }

  function close(options = {}) {
    if (!state.dialog) return false;
    const dialog = state.dialog;
    if (Shared.modalLifecycle?.isOpen?.(dialog)) {
      Shared.modalLifecycle.close(dialog, { restoreFocus: options.restoreFocus !== false });
    } else {
      dialog.hidden = true;
    }
    dialog.remove();
    state.dialog = null;
    state.ownerTabId = '';
    return true;
  }

  function addListSection(panel, doc, titleText, values, emptyText) {
    const section = element(doc, 'section', 'prism-fidelity-dialog__section');
    section.appendChild(element(doc, 'h3', 'prism-fidelity-dialog__section-title', titleText));
    const list = element(doc, 'ul', 'prism-fidelity-dialog__list');
    const entries = values.length ? values : [emptyText];
    entries.forEach(value => list.appendChild(element(doc, 'li', '', value)));
    section.appendChild(list);
    return section;
  }

  function open(tab) {
    if (!tab || tab.isWelcome || !tab.prismBinding || !global.document?.body) return false;
    if (state.dialog) close({ restoreFocus: false });
    const doc = global.document;
    const binding = tab.prismBinding;
    const analyses = nativeAnalyses(tab);
    const graphType = String(binding.graphType || tab.type || 'unknown').trim();
    const sourceIds = Array.isArray(binding.datasetIds) ? binding.datasetIds : [];
    const nativePlotStyles = Array.isArray(binding.nativePlotStyles) ? binding.nativePlotStyles : [];
    const repeatedPlotDatasets = new Set(nativePlotStyles
      .map(item => item?.graphDataSetId == null ? '' : String(item.graphDataSetId))
      .filter(Boolean)
      .filter((id, index, values) => values.indexOf(id) !== index));
    const restored = [
      `Source format: ${String(binding.sourceFormat || 'Prism').toUpperCase()}`,
      `Native table identity: ${binding.dataSheetId || binding.tableId || 'retained'}`,
      `Graph identity: ${binding.graphId || 'retained'}`,
      `Graph family: ${graphType}`,
      sourceIds.length ? `Source dataset IDs: ${sourceIds.join(', ')}` : 'Source dataset IDs: retained in the binding'
    ];
    if (nativePlotStyles.length) {
      restored.push(`Native plot-level style records: ${nativePlotStyles.length}`);
    }
    const analysisDetails = analyses.map(nativeAnalysisDetails);
    const limitations = global.Shared.prismSemanticProjection?.graphPresentationLimitations(nativePlotStyles, tab.type, graphType) || [];
    const source = global.Main?.session?.workspaceState?.sourceDocuments
      ?.find(item => item.sourceId === binding.sourceId);
    limitations.push(...(Shared.projectNotes?.formattingLimitations?.(source?.baselineProjectNotes) || []));
    if (tab.payload?.config?.prismGraphPresentation?.kind === 'column-row-bars') {
      limitations.push('Native overlapped/hatched row-wise bars are shown as grouped bars; exact overlap and fill pattern are not yet reproduced.');
    }
    if (!analyses.length) {
      limitations.push('No native analysis descriptor is attached to this graph tab.');
    }
    if (repeatedPlotDatasets.size) {
      limitations.push('Repeated native plot objects share a dataset; their distinct styles are retained but not independently rendered yet.');
    }
    limitations.push('Prism stored statistical results are never imported. Graphitix recalculates supported analyses; any modernized settings are explicitly identified.');
    limitations.push('Native copy export remains limited to separately certified fields.');
    const dialog = element(doc, 'div', 'workspace-modal prism-fidelity-dialog');
    dialog.hidden = true;
    dialog.tabIndex = -1;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'prismFidelityDialogTitle');
    dialog.setAttribute('aria-describedby', 'prismFidelityDialogDescription');
    dialog.dataset.ownerTabId = String(tab.id);
    const panel = element(doc, 'div', 'workspace-modal__panel prism-fidelity-dialog__panel');
    const title = element(doc, 'h2', 'workspace-modal__title', 'Prism fidelity details');
    title.id = 'prismFidelityDialogTitle';
    const description = element(doc, 'p', 'workspace-modal__message',
      `What Graphitix restored for “${tab.title || graphType}”, and what remains native-only or unverified.`);
    description.id = 'prismFidelityDialogDescription';
    const restoredSection = addListSection(panel, doc, 'Restored from the native file', restored,
      'Native source identity retained.');
    const analysisSection = addListSection(panel, doc, 'Prism analysis definitions and parameters', analysisDetails,
      'No native analyses attached.');
    const limitationsSection = addListSection(panel, doc, 'Not represented or not independently verified',
      limitations, 'No known limitation recorded.');
    const actions = element(doc, 'div', 'workspace-modal__actions');
    const closeButton = element(doc, 'button', 'button-secondary', 'Close');
    closeButton.type = 'button';
    closeButton.addEventListener('click', () => close());
    actions.appendChild(closeButton);
    panel.append(title, description, restoredSection, analysisSection, limitationsSection, actions);
    dialog.appendChild(panel);
    dialog.addEventListener('click', event => {
      if (event.target === dialog) close();
    });
    doc.body.appendChild(dialog);
    state.dialog = dialog;
    state.ownerTabId = String(tab.id);
    if (Shared.modalLifecycle?.open) {
      Shared.modalLifecycle.open(dialog, {
        initialFocus: closeButton,
        fallbackFocus: '#workspaceTabsList',
        onEscape: () => close()
      });
    } else {
      dialog.hidden = false;
      dialog.setAttribute('aria-hidden', 'false');
      closeButton.focus?.();
    }
    return true;
  }

  // An import transaction owns a single notice shared by its admitted graph
  // owners. Weak keys prevent closed or replaced tabs retaining UI state.
  function publishImportNotice(tabs, limitations) {
    // A warning is sourced from each admitted owner's selected recipe,
    // never from cached native p-values.
    const statisticalWarnings = [...new Set(tabs.map(tab => {
      const config = tab.payload?.config;
      const selected = (config?.prismAnalyses || []).find(item => item.id === config?.prismImportedAnalysisId);
      return Shared.prismAnalyses?.parameterOnlyDefinition?.(selected)?.compatibilityWarning;
    }).filter(Boolean))];
    const notice = { limitations, statisticalWarnings, expanded: false, dismissed: false };
    for (const tab of tabs) importNotices.set(tab, notice);
  }

  function syncImportNotice(tab) {
    const doc = global.document;
    const notice = tab && importNotices.get(tab);
    const root = notice && Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type);
    const topbar = root?.querySelector('.workspace-page__topbar');
    if (!notice || notice.dismissed || !topbar) {
      banner?.remove();
      banner = projectedNotice = projectedTab = null;
      return;
    }
    if (projectedNotice === notice && projectedTab === tab && banner?.previousElementSibling === topbar) return;
    banner?.remove();
    projectedNotice = notice;
    projectedTab = tab;
    const panel = element(doc, 'section', 'prism-import-notice');
    panel.setAttribute('aria-label', 'Prism import notice');
    const header = element(doc, 'div', 'prism-import-notice__header');
    const icon = element(doc, 'span', 'prism-import-notice__icon', '\u26A0\uFE0E');
    icon.setAttribute('aria-hidden', 'true');
    const title = element(doc, 'strong', '', 'Prism import is experimental');
    title.setAttribute('role', 'status');
    if (notice.statisticalWarnings.length) title.textContent += ' - statistical settings changed';
    const toggle = element(doc, 'button', 'prism-import-notice__toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', 'prismImportNoticeDetails');
    const dismiss = element(doc, 'button', 'prism-import-notice__dismiss', '\u00D7');
    dismiss.type = 'button';
    dismiss.setAttribute('aria-label', 'Dismiss Prism import notice');
    dismiss.title = 'Dismiss';
    const list = element(doc, 'ul', 'prism-import-notice__details');
    list.id = 'prismImportNoticeDetails';
    const messages = [
      'Unsupported tables and analyses may be skipped.',
      'Only mapped changes can be exported to a separate Prism copy. The original project is not modified.',
      ...notice.statisticalWarnings,
      ...notice.limitations
    ];
    messages.forEach(message => list.appendChild(element(doc, 'li', '', message)));
    const isCurrent = () => panel.isConnected && panel === banner && projectedTab === tab
      && global.Main?.session?.getActiveTab?.() === tab;
    function projectExpanded() {
      list.hidden = !notice.expanded;
      toggle.setAttribute('aria-expanded', String(notice.expanded));
      toggle.textContent = notice.expanded ? 'Hide details' : 'Show details';
    }
    toggle.addEventListener('click', () => {
      if (!isCurrent()) return;
      notice.expanded = !notice.expanded;
      projectExpanded();
    });
    dismiss.addEventListener('click', () => {
      if (!isCurrent()) return;
      notice.dismissed = true;
      syncImportNotice(tab);
      root.focus({ preventScroll: true });
    });
    projectExpanded();
    header.append(icon, title, toggle, dismiss);
    panel.append(header, list);
    banner = panel;
    topbar.insertAdjacentElement('afterend', panel);
  }

  function sync(tab) {
    syncImportNotice(tab);
    const button = global.document?.getElementById('prismFidelityDetailsButton');
    const supported = !!(tab && !tab.isWelcome && tab.prismBinding
      && ['prism', 'pzfx'].includes(String(tab.prismBinding.sourceFormat || '').toLowerCase()));
    if (button) {
      button.hidden = !supported;
      button.disabled = !supported;
      button.setAttribute('aria-disabled', supported ? 'false' : 'true');
      button.title = supported ? 'View restored and unverified Prism properties' : '';
    }
    if (state.dialog && (!supported || String(tab?.id || '') !== state.ownerTabId)) {
      close({ restoreFocus: false });
    }
    return supported;
  }

  // Tab-list rendering can precede mounting of a cold owner root.
  Shared.componentLifecycle?.onLifecycleEvent?.(event => {
    if (event.action !== 'activate-complete') return;
    const tab = global.Main?.session?.getActiveTab?.();
    if (tab?.id === event.tabId && tab.type === event.componentKey) syncImportNotice(tab);
  });

  fidelity.publishImportNotice = publishImportNotice;
  fidelity.open = open;
  fidelity.close = close;
  fidelity.sync = sync;
  fidelity.isOpen = () => !!state.dialog && !state.dialog.hidden;

  const button = global.document?.getElementById('prismFidelityDetailsButton');
  button?.addEventListener('click', () => {
    const tab = global.Main?.session?.getActiveTab?.();
    open(tab);
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = fidelity;
})(typeof window !== 'undefined' ? window : globalThis);
