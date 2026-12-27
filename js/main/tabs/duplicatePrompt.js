(function() {
  "use strict";
  const Main = window.Main = window.Main || {};
  const namespace = Main.tabs = Main.tabs || {};
  console.debug('Debug: Main.tabs duplicate prompt helpers module initializing', { module: 'js/main/tabs/duplicatePrompt.js' });

  namespace.createDuplicatePromptHandlers = function createDuplicatePromptHandlers(options = {}) {
    const dom = options.dom;
    const workspaceState = options.workspaceState;
    const session = options.session;
    const domControls = options.domControls || null;
    const workspaces = options.workspaces || {};
    const renderTabs = typeof options.renderTabs === 'function' ? options.renderTabs : () => {};
    const showWorkspaceForTab = typeof options.showWorkspaceForTab === 'function' ? options.showWorkspaceForTab : () => {};
    const showGraphSelection = typeof options.showGraphSelection === 'function' ? options.showGraphSelection : () => {};
    const determineDuplicateSourceCandidate = typeof options.determineDuplicateSourceCandidate === 'function'
      ? options.determineDuplicateSourceCandidate
      : () => null;

    if (!dom || !workspaceState || !session) {
      const details = {
        hasDom: !!dom,
        hasWorkspaceState: !!workspaceState,
        hasSession: !!session
      };
      console.error('Main.tabs.createDuplicatePromptHandlers missing dependencies', details);
      throw new Error('createDuplicatePromptHandlers requires dom, workspaceState, and session.');
    }

    function hideDuplicatePrompt() {
      if (!dom.duplicatePrompt) return;
      const modal = window.Shared?.modalLifecycle;
      if (modal?.isOpen?.(dom.duplicatePrompt)) {
        modal.close(dom.duplicatePrompt);
      } else {
        dom.duplicatePrompt.setAttribute('hidden', 'hidden');
      }
      if (dom.duplicateReuse) dom.duplicateReuse.onclick = null;
      if (dom.duplicateEmpty) dom.duplicateEmpty.onclick = null;
      if (dom.duplicateCancel) dom.duplicateCancel.onclick = null;
    }

    function getEmptyWorkspacePayload(type) {
      const config = workspaces?.[type];
      if (!config) {
        return null;
      }
      const cloneFn = session?.fastClonePayload || session?.clonePayload;
      if (domControls && typeof domControls.ensureDefaultPayload === 'function') {
        try {
          const defaults = domControls.ensureDefaultPayload(session, type, config);
          if (defaults) {
            const clonedDefaults = (typeof cloneFn === 'function')
              ? cloneFn.call(session, defaults)
              : JSON.parse(JSON.stringify(defaults));
            console.debug('Debug: duplicate prompt using workspace defaults', { type, hasPayload: !!clonedDefaults });
            return clonedDefaults;
          }
        } catch (err) {
          console.error('duplicate prompt workspace default resolution error', { type, err });
        }
      }
      console.debug('Debug: duplicate prompt empty payload deferred to workspace activation', { type });
      return null;
    }

    function clearTabTransientState(tab, type, reason) {
      if (!tab || typeof tab !== 'object') {
        return;
      }
      tab.uiState = null;
      tab.sharedState = tab.sharedState && typeof tab.sharedState === 'object'
        ? tab.sharedState
        : {};
      tab.sharedState.runtime = {};
      tab.sharedState.sessions = {};
      if (window.Shared?.hot?.__tabTablePools && type && tab.id) {
        try {
          const pool = window.Shared.hot.__tabTablePools[type];
          if (pool?.byTab && Object.prototype.hasOwnProperty.call(pool.byTab, tab.id)) {
            delete pool.byTab[tab.id];
          }
          if (pool?.currentTabId === tab.id) {
            pool.currentTabId = null;
          }
        } catch (err) {
          console.debug('Debug: duplicate prompt transient table state clear failed', {
            tabId: tab.id,
            type,
            reason: reason || 'clear',
            message: err?.message || String(err)
          });
        }
      }
    }

    function applyDuplicateChoice(tab, sourceTab, type, mode, reasonPrefix = 'duplicate') {
      if (!tab || !type) {
        return false;
      }
      const cloneFn = session.fastClonePayload || session.clonePayload;
      const shouldReuse = mode === 'reuse';
      if (shouldReuse && sourceTab?.payload && typeof cloneFn === 'function') {
        session.projectLinkedDatasetTab?.(sourceTab);
        const clonedPayload = cloneFn.call(session, sourceTab.payload);
        const clonedLayout = cloneFn.call(session, sourceTab.layoutState);
        session.assignTabPayload(tab, clonedPayload, { reason: `${reasonPrefix}-reuse`, sourceMutation: {kind:'fork',sourceOwnerId:sourceTab.id} });
        window.Shared?.componentLifecycle?.statsCalculation?.copyForDuplicate(type, sourceTab.id, tab.id);
        tab.layoutState = clonedLayout;
        session.copyPanelVisibility(sourceTab, tab);
        tab.layoutSignature = session.serializePayloadSignature
          ? session.serializePayloadSignature(clonedLayout)
          : null;
        showWorkspaceForTab(tab, { reason: `${reasonPrefix}-reuse`, skipBaselineReset: true });
        session.markSessionDirty(`${reasonPrefix}-reuse`, {
          tabId: tab.id,
          sourceId: sourceTab?.id || null,
          type,
          origin: 'user'
        });
        return true;
      }
      const emptyPayload = getEmptyWorkspacePayload(type);
      session.assignTabPayload(tab, emptyPayload, { reason: `${reasonPrefix}-empty` });
      tab.layoutState = null;
      tab.layoutSignature = null;
      clearTabTransientState(tab, type, `${reasonPrefix}-empty`);
      showWorkspaceForTab(tab, { reason: `${reasonPrefix}-empty`, skipBaselineReset: true });
      session.markSessionDirty(`${reasonPrefix}-empty`, {
        tabId: tab.id,
        sourceId: sourceTab?.id || null,
        type,
        origin: 'user'
      });
      return true;
    }

    function showDuplicateDecision({ tab, type, sourceTab, canDuplicate }) {
      if (!canDuplicate) {
        console.debug('Debug: duplicate prompt bypassed', {
          tabId: tab?.id,
          type,
          hasSource: !!sourceTab
        });
        if (tab) {
          const emptyPayload = getEmptyWorkspacePayload(type);
          session.assignTabPayload(tab, emptyPayload, { reason: 'duplicate-bypass-clear' });
          tab.layoutState = null;
          tab.layoutSignature = null;
          clearTabTransientState(tab, type, 'duplicate-bypass');
        }
        hideDuplicatePrompt();
        showWorkspaceForTab(tab, { reason: 'duplicate-bypass', skipBaselineReset: true });
        session.markSessionDirty('duplicate-bypass', { tabId: tab?.id || null, type, origin: 'user' });
        return;
      }
      if (!dom.duplicatePrompt || !dom.duplicateEmpty) {
        console.debug('Debug: duplicate prompt unavailable, applying fallback', { type, canDuplicate });
        applyDuplicateChoice(
          tab,
          sourceTab,
          type,
          canDuplicate ? 'reuse' : 'empty',
          'duplicate-fallback'
        );
        return;
      }
      if (!dom.duplicateReuse || !dom.duplicateCancel) {
        console.warn('duplicate prompt controls missing');
        return;
      }
      dom.duplicatePrompt.dataset.tabId = tab.id;
      dom.duplicateReuse.textContent = `Reuse ${sourceTab?.title || 'source'} data`;
      dom.duplicateReuse.onclick = () => {
        hideDuplicatePrompt();
        applyDuplicateChoice(tab, sourceTab, type, 'reuse', 'duplicate-accept');
      };
      dom.duplicateEmpty.onclick = () => {
        hideDuplicatePrompt();
        applyDuplicateChoice(tab, sourceTab, type, 'empty', 'duplicate-empty');
      };
      dom.duplicateCancel.onclick = () => {
        hideDuplicatePrompt();
        if (workspaceState.pendingDuplicateSource !== tab.id) {
          const fallbackSource = determineDuplicateSourceCandidate();
          workspaceState.pendingDuplicateSource = fallbackSource;
          renderTabs();
          showGraphSelection({ reason: 'duplicate-cancelled' });
        }
      };
      const modal = window.Shared?.modalLifecycle;
      if (modal?.open) {
        modal.open(dom.duplicatePrompt, {
          initialFocus: () => dom.duplicateReuse,
          returnFocus: document.activeElement,
          onEscape: () => dom.duplicateCancel?.click()
        });
      } else {
        dom.duplicatePrompt.removeAttribute('hidden');
      }
    }

    return {
      hideDuplicatePrompt,
      showDuplicateDecision,
      applyDuplicateChoice
    };
  };
})();
