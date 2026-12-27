(function() {
  'use strict';

  const Main = window.Main = window.Main || {};
  const api = Main.saveFormatPrompt = Main.saveFormatPrompt || {};
  const DIALOG_ID = 'prismSaveFormatPrompt';
  let activeRequest = null;

  function makeButton(label, className, disabled = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.disabled = disabled;
    return button;
  }

  function ensureDialog() {
    let dialog = document.getElementById(DIALOG_ID);
    if (dialog) return dialog;

    dialog = document.createElement('div');
    dialog.id = DIALOG_ID;
    dialog.className = 'workspace-modal';
    dialog.hidden = true;
    dialog.tabIndex = -1;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', `${DIALOG_ID}-title`);
    dialog.setAttribute('aria-describedby', `${DIALOG_ID}-message ${DIALOG_ID}-native-summary ${DIALOG_ID}-status`);
    dialog.dataset.sessionIgnoreDirty = '1';

    const panel = document.createElement('div');
    panel.className = 'workspace-modal__panel';
    const title = document.createElement('h3');
    title.id = `${DIALOG_ID}-title`;
    title.className = 'workspace-modal__title';
    title.textContent = 'Save changes';
    const message = document.createElement('p');
    message.id = `${DIALOG_ID}-message`;
    message.className = 'workspace-modal__message';
    const sourceTabs = document.createElement('p');
    sourceTabs.className = 'workspace-modal__message workspace-modal__scope';
    const nativeSummary = document.createElement('p');
    nativeSummary.id = `${DIALOG_ID}-native-summary`;
    nativeSummary.className = 'workspace-modal__message';
    const details = document.createElement('details');
    const detailsSummary = document.createElement('summary');
    detailsSummary.textContent = 'Prism save details';
    const status = document.createElement('p');
    status.id = `${DIALOG_ID}-status`;
    status.className = 'workspace-modal__message';
    details.append(detailsSummary, status);
    const actions = document.createElement('div');
    actions.className = 'workspace-modal__actions';
    const exportCopy = makeButton('Export Prism copy', 'btn', true);
    exportCopy.setAttribute('aria-describedby', status.id);
    const saveGraph = makeButton('Save Graphitix file (.graph)', 'btn');
    const cancel = makeButton('Cancel', 'btn btn-secondary');
    actions.append(exportCopy, saveGraph, cancel);
    panel.append(title, message, sourceTabs, nativeSummary, details, actions);
    dialog.append(panel);
    document.body.append(dialog);
    dialog.__prismSaveFormatControls = {
      message,
      sourceTabs,
      nativeSummary,
      details,
      status,
      exportCopy,
      saveGraph,
      cancel
    };
    return dialog;
  }

  function closeDialog(dialog, returnFocus = true) {
    const modal = window.Shared?.modalLifecycle;
    if (modal?.isOpen?.(dialog)) {
      modal.close(dialog, { restoreFocus: returnFocus });
    } else {
      dialog.hidden = true;
    }
  }

  function describeSaveResult(result) {
    const changes = Array.isArray(result?.changes) ? result.changes : [];
    const changedPaths = changes.flatMap(change => Array.isArray(change?.displayPaths)
      ? change.displayPaths : Array.isArray(change?.paths) ? change.paths : []).filter(Boolean);
    const localPaths = changes.flatMap(change => Array.isArray(change?.localPaths) ? change.localPaths : []).filter(Boolean);
    const guidance = [...new Set(changes.map(change => String(change?.guidance || '').trim()).filter(Boolean))];
    const affectedLabel = changes.some(change => Array.isArray(change?.displayPaths))
      ? 'Affected settings' : 'Affected native fields';
    const detail = result?.savePolicy === 'no-native-change-with-local-differences'
      ? 'The original Prism file was unchanged. Graphitix-only settings remain unsaved; save a .graph file to keep them.'
      : result?.message || result?.reason || 'The Prism copy could not be exported.';
    const affectedPaths = [...new Set(changedPaths)];
    const affected = affectedPaths.length
      ? `${detail} ${affectedLabel}: ${affectedPaths.slice(0, 8).join(', ')}${affectedPaths.length > 8 ? `, and ${affectedPaths.length - 8} more` : ''}.`
      : detail;
    const local = localPaths.length
      ? `Graphitix-only settings (not export blockers): ${[...new Set(localPaths)].join(', ')}.` : '';
    return [affected, local, ...guidance].filter(Boolean).join(' ');
  }

  api.request = function request(options = {}) {
    if (activeRequest) {
      if (activeRequest.dialog && window.Shared?.modalLifecycle?.isOpen?.(activeRequest.dialog)) {
        activeRequest.dialog.focus?.();
      }
      return Promise.resolve({ status: 'cancelled', reason: 'save-choice-open' });
    }
    if (typeof document === 'undefined' || !document.body) {
      return Promise.resolve({ status: 'error', reason: 'save-choice-ui-unavailable' });
    }
    const dialog = ensureDialog();
    const controls = dialog.__prismSaveFormatControls;
    const sourceName = String(options.sourceName || 'Prism project').trim();
    const linkedTabs = Array.isArray(options.linkedTabs) ? options.linkedTabs : [];
    const editedCount = linkedTabs.filter(tab => tab?.modified).length;
    function presentSaveOptions(canExport, message){
      controls.exportCopy.hidden = !canExport;
      controls.exportCopy.disabled = !canExport;
      controls.message.textContent = message || (canExport
        ? `Choose how to save changes to ${sourceName}. Direct updates to the original are unavailable. Export creates a separate Prism copy.`
        : `A Prism copy of ${sourceName} is unavailable for these changes. Save a Graphitix file (.graph) to keep them.`);
    }
    const prismSaveAvailable = options.prismAvailable === true && !options.blockedResult
      && typeof options.onPrism === 'function';
    presentSaveOptions(prismSaveAvailable);
    controls.sourceTabs.textContent = `Prism · ${linkedTabs.length} linked tab${linkedTabs.length === 1 ? '' : 's'} · ${editedCount} edited`;
    const nativeScopeLabel = String(options.nativeScopeLabel || 'Workspace');
    controls.nativeSummary.textContent = `${nativeScopeLabel} .graph · keeps Graphitix settings`;
    controls.status.textContent = options.blockedResult
      ? describeSaveResult(options.blockedResult)
      : prismSaveAvailable
        ? 'Ready to export a validated Prism copy. Save a .graph file to retain all Graphitix settings.'
        : String(options.blockedReason
          || 'Prism export is unavailable. Save as .graph to keep all Graphitix changes.');
    controls.details.open = Boolean(options.blockedResult);
    controls.saveGraph.disabled = false;
    controls.cancel.disabled = false;

    let resolveRequest;
    const resultPromise = new Promise(resolve => { resolveRequest = resolve; });
    const requestState = { settled: false, started: false, dialog };
    activeRequest = requestState;

    const finish = result => {
      if (requestState.settled) return;
      requestState.settled = true;
      controls.exportCopy.onclick = null;
      controls.saveGraph.onclick = null;
      controls.cancel.onclick = null;
      closeDialog(dialog);
      if (activeRequest === requestState) activeRequest = null;
      resolveRequest(result || { status: 'cancelled', reason: 'save-choice-cancelled' });
    };
    const cancel = () => {
      if (requestState.started) return;
      finish({ status: 'cancelled', reason: 'save-choice-cancelled' });
    };
    const showSaveResult = result => {
      controls.status.textContent = describeSaveResult(result);
      controls.details.open = true;
      requestState.started = false;
      // A blocked preflight describes the exact current snapshot. Retrying
      // without changing it can only repeat the same failure; close the prompt
      // so the user can correct the graph and start a fresh save.
      presentSaveOptions(prismSaveAvailable && result?.status !== 'blocked'
        && result?.savePolicy !== 'no-native-change-with-local-differences');
      controls.saveGraph.disabled = false;
      controls.cancel.disabled = false;
    };
    const startSave = (action, reason, retainFailure = false) => {
      if (requestState.settled || requestState.started) return;
      requestState.started = true;
      controls.exportCopy.disabled = true;
      controls.saveGraph.disabled = true;
      controls.cancel.disabled = true;
      // Keep this prompt mounted while the chosen save runs. The native picker
      // still starts in the button gesture, and a late blocked result updates
      // this same prompt instead of closing and reopening it.
      if (retainFailure) {
        controls.details.open = true;
        controls.status.textContent = 'Preparing a Prism copy…';
      }
      let operation;
      try {
        operation = action();
      } catch (error) {
        finish({ status: 'error', reason, error });
        return;
      }
      Promise.resolve(operation).then(result => {
        if (retainFailure && (result?.status === 'blocked' || result?.status === 'error'
          || (result?.format !== 'prism-copy' && result?.savePolicy === 'no-native-change-with-local-differences'))) {
          showSaveResult(result);
          return;
        }
        if (retainFailure && result?.format === 'prism-copy' && result.status === 'downloaded') {
          controls.status.textContent = 'Prism copy download started. The original is unchanged. Save a .graph file to retain your workspace.';
          controls.details.open = true;
          requestState.started = false;
          presentSaveOptions(false, 'Save a Graphitix file (.graph) to keep your complete workspace.');
          controls.saveGraph.disabled = false;
          controls.cancel.disabled = false;
          return;
        }
        finish(result);
      }, error => {
        const result = { status: 'error', reason, error, message: error?.message || String(error) };
        if (retainFailure) showSaveResult(result);
        else finish(result);
      });
    };
    controls.saveGraph.onclick = () => startSave(
      () => options.onNative?.(), 'native-save-failed'
    );
    controls.exportCopy.onclick = () => {
      if (controls.exportCopy.hidden || controls.exportCopy.disabled) return;
      startSave(options.onPrism, 'prism-save-failed', true);
    };
    controls.cancel.onclick = cancel;

    const modal = window.Shared?.modalLifecycle;
    const opened = modal?.open?.(dialog, {
      initialFocus: () => controls.cancel,
      returnFocus: document.activeElement,
      onEscape: cancel
    });
    if (!opened) {
      finish({ status: 'error', reason: 'save-choice-modal-unavailable' });
    }
    return resultPromise;
  };
})();
