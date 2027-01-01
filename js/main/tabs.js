(function() {
  "use strict";
  const Main = window.Main = window.Main || {};
  const namespace = Main.tabs = Main.tabs || {};
  console.debug('Debug: Main.tabs namespace initialized', { module: 'js/main/tabs.js' });

  namespace.createManager = function createManager(options) {
    const config = options || {};
    const session = config.session;
    const previews = config.previews;
    const domControls = config.domControls;
    const tabDrag = config.tabDrag;
    const workspaces = config.workspaces || {};
    const graphTypes = config.graphTypes || [];
    const graphVariants = Array.isArray(config.graphVariants) ? config.graphVariants : [];
    const dom = config.dom;
    const workspaceState = config.workspaceState;
    const withSessionContext = config.withSessionContext;
    const graphVariantApi = Main.graphVariants || {};
    const graphTypeLabelByType = new Map(graphTypes.map(info => [info.type, info.label || info.type]));
    const graphVariantLookup = new Map();
    const normalizedGraphVariants = graphVariants.map(raw => {
      const normalized = {
        id: raw.id,
        type: raw.type,
        label: raw.label,
        description: raw.description || '',
        groupLabel: raw.groupLabel || graphTypeLabelByType.get(raw.type) || 'Workspace',
        keywords: Array.isArray(raw.keywords) ? raw.keywords.slice() : []
      };
      normalized.searchText = [
        normalized.label,
        normalized.description,
        normalized.groupLabel,
        normalized.type,
        ...normalized.keywords
      ].join(' ').toLowerCase();
      graphVariantLookup.set(normalized.id, normalized);
      return normalized;
    });
    const WELCOME_EXAMPLE_MAX_ATTEMPTS = 10;
    const WELCOME_EXAMPLE_RETRY_DELAY_MS = 60;

    let lastWelcomeVariantLaunch = null;
    const welcomePreloadPromises = new Map();
    normalizedGraphVariants.sort((a, b) => {
      const groupCompare = a.groupLabel.localeCompare(b.groupLabel);
      return groupCompare !== 0 ? groupCompare : a.label.localeCompare(b.label);
    });
    let renderedVariantList = normalizedGraphVariants.slice();
    function applyPendingVariant(tab, meta = {}) {
      if (!tab || !tab.pendingVariantId) {
        return;
      }
      const variantId = tab.pendingVariantId;
      tab.pendingVariantId = null;
      if (typeof graphVariantApi.applyVariant !== 'function') {
        console.debug('Debug: pending variant skipped (no api)', { tabId: tab?.id, variantId });
        return;
      }
      const success = graphVariantApi.applyVariant(variantId, {
        tabId: tab.id,
        type: tab.type,
        reason: meta.reason || 'pending-variant'
      }) === true;
      console.debug('Debug: pending variant processed', {
        tabId: tab.id,
        type: tab.type,
        variantId,
        success,
        reason: meta.reason || 'pending-variant'
      });
    }

    let selectedVariantId = null;
    let activeVariantId = null;
    let pickerDropdownOpen = false;
    let pickerDismissListenerBound = false;
    let welcomeExamplesDialogBound = false;
    let welcomePopularCarouselBound = false;
    let welcomePopularCarouselResizeObserver = null;
    let welcomePopularCarouselWheelFrame = 0;
    let welcomePopularCarouselWheelTarget = 0;
    let welcomePopularCarouselWheelIdleTimer = 0;

    if (!session || !previews || !domControls || !tabDrag || !dom || !workspaceState || typeof withSessionContext !== 'function') {
      const details = {
        hasSession: !!session,
        hasPreviews: !!previews,
        hasDomControls: !!domControls,
        hasTabDrag: !!tabDrag,
        hasDom: !!dom,
        hasWorkspaceState: !!workspaceState,
        hasWithSessionContext: typeof withSessionContext === 'function'
      };
      console.error('Main.tabs.createManager missing dependencies', details);
      throw new Error('Main.tabs.createManager requires session, previews, domControls, tabDrag, dom, workspaceState, and withSessionContext.');
    }
    if (typeof session.disposeWorkspaceTabResources !== 'function') {
      console.error('Main.tabs.createManager missing teardown contract', {
        hasSession: !!session,
        hasDisposeWorkspaceTabResources: typeof session.disposeWorkspaceTabResources === 'function'
      });
      throw new Error('Main.tabs.createManager requires session.disposeWorkspaceTabResources.');
    }

    console.debug('Debug: Main.tabs.createManager invoked', {
      tabCount: workspaceState.tabs?.length || 0,
      graphTypes: graphTypes.length
    });

    const sessionFileTypes = config.sessionFileTypes || [];

    const getActiveTab = () => workspaceState.tabs.find(tab => tab.id === workspaceState.activeTabId) || null;
    const isDocumentInteractionLocked = () => workspaceState.documentOperation?.active === true;
    const isPrismImportLocked = () => workspaceState.prismImportOperation?.active === true;
    const isWorkspaceInteractionLocked = () => isDocumentInteractionLocked() || isPrismImportLocked();

    const showWorkspaceForTab = (tab, options = {}) => {
      const result = domControls.showWorkspaceForTab({
        tab,
        options,
        dom,
        workspaces,
        session,
        workspaceState
      });
      const finalizeVariant = () => {
        applyPendingVariant(tab, options || {});
        if (workspaceState.activeTabId === tab.id) {
          window.Shared?.workspaceToolbar?.refreshInputData?.(tab);
          Main.projectDetails?.refresh();
        }
      };
      if (result && typeof result.then === 'function') {
        return result.then(payload => {
          finalizeVariant();
          return payload;
        }).catch(err => {
          finalizeVariant();
          throw err;
        });
      }
      finalizeVariant();
      return result;
    };

    const showGraphSelection = (options = {}) => {
      domControls.showGraphSelection({
        dom,
        workspaces,
        reason: options.reason
      });
    };

    let renderTabs;
    let beginRenameTab;
    let commitTabRename;
    let cancelTabRename;
    let showUnsavedPrompt;
    let hideUnsavedPrompt;
    let bindUnsavedPromptHandlers;
    let isUnsavedPromptBusy = () => false;
    let hideDuplicatePrompt;
    let showDuplicateDecision;
    let applyDuplicateChoice;

    const applyTabDragClasses = () => tabDrag.applyTabDragClasses({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty });



    const handleTabDragStart = (event, tab) => tabDrag.handleTabDragStart({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event, tab);
    const handleTabDragEnd = (event, tab) => tabDrag.handleTabDragEnd({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event, tab);
    const handleTabDragOver = (event, tab) => tabDrag.handleTabDragOver({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event, tab);
    const handleTabDragLeave = (event, tab) => tabDrag.handleTabDragLeave({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event, tab);
    const handleTabDrop = (event, tab) => tabDrag.handleTabDrop({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event, tab);
    const handleTabKeyboardReorder = (event, tab) => tabDrag.handleTabKeyboardReorder({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event, tab);
    const handleTabListDragOver = event => tabDrag.handleTabListDragOver({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event);
    const handleTabListDrop = event => tabDrag.handleTabListDrop({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event);
    const handleTabListDragLeave = event => tabDrag.handleTabListDragLeave({ dom, workspaceState, renderTabs, markSessionDirty: session.markSessionDirty }, event);

    function getTabById(tabId) {
      return workspaceState.tabs.find(tab => tab.id === tabId) || null;
    }

    function deactivateWorkspaceForTab(tab, reason) {
      if (!tab || !tab.type || !window.Shared?.workspaceTabs?.deactivateWorkspace) {
        return false;
      }
      return !!window.Shared.workspaceTabs.deactivateWorkspace(tab, workspaces?.[tab.type] || null, {
        reason: reason || 'workspace-deactivate'
      });
    }

    function persistCompletedOwnerBeforeDeactivation(tab, options = {}) {
      if (!tab || tab.isWelcome || !tab.type) {
        return;
      }
      window.Shared?.workspaceTabs?.finishOwnerInteractions?.(tab, options.reason || 'workspace-deactivate');
      session.persistActiveTabState(tab, withSessionContext({
        reason: options.reason || 'workspace-deactivate',
        origin: 'lifecycle',
        snapshotKind: 'lifecycle-checkpoint',
        captureRenderCache: true,
        captureRenderCacheIfNeeded: true,
        preserveRenderCacheTabIds: Array.isArray(options.preserveTabIds)
          ? options.preserveTabIds
          : []
      }));
    }

    function determineDuplicateSourceCandidate(preferredId) {
      if (preferredId) {
        const preferred = getTabById(preferredId);
        if (preferred && preferred.type && !preferred.isWelcome) {
          return preferred.id;
        }
      }
      if (workspaceState.lastActiveGraphId) {
        const lastActive = getTabById(workspaceState.lastActiveGraphId);
        if (lastActive && lastActive.type && !lastActive.isWelcome) {
          return lastActive.id;
        }
      }
      return null;
    }

    if (typeof namespace.createRenderHelpers !== 'function') {
      console.error('Main.tabs.createRenderHelpers is required before createManager runs.');
      throw new Error('Main.tabs.createRenderHelpers missing');
    }
    if (typeof namespace.createUnsavedPromptHandlers !== 'function') {
      console.error('Main.tabs.createUnsavedPromptHandlers is required before createManager runs.');
      throw new Error('Main.tabs.createUnsavedPromptHandlers missing');
    }
    if (typeof namespace.createDuplicatePromptHandlers !== 'function') {
      console.error('Main.tabs.createDuplicatePromptHandlers is required before createManager runs.');
      throw new Error('Main.tabs.createDuplicatePromptHandlers missing');
    }

    const gallery = namespace.createGallery?.({
      workspaceState, previews, getActiveTab, activateTab,
      isInteractionLocked: isWorkspaceInteractionLocked
    });
    let openTabContextMenu;
    const renderHelpers = namespace.createRenderHelpers({
      dom,
      previews,
      workspaceState,
      session,
      getTabById,
      isInteractionLocked: isWorkspaceInteractionLocked,
      activateTab: (tabId, options) => {
        if (gallery?.isExpanded() && tabId === workspaceState.activeTabId) return gallery.close();
        return activateTab(tabId, options || {});
      },
      openMemberMenu: (button, id) => openTabContextMenu(button, id),
      isGalleryExpanded: () => gallery?.isExpanded() === true,
      onTabsRendered: () => gallery?.sync(),
      applyTabDragClasses,
      dragHandlers: {
        handleTabDragStart: (event, tab) => handleTabDragStart(event, tab),
        handleTabDragEnd: (event, tab) => handleTabDragEnd(event, tab),
        handleTabDragOver: (event, tab) => handleTabDragOver(event, tab),
        handleTabDragLeave: (event, tab) => handleTabDragLeave(event, tab),
        handleTabDrop: (event, tab) => handleTabDrop(event, tab),
        handleTabKeyboardReorder: (event, tab) => handleTabKeyboardReorder(event, tab)
      }
    });
    renderTabs = renderHelpers.renderTabs;
    beginRenameTab = renderHelpers.beginRenameTab;
    commitTabRename = renderHelpers.commitTabRename;
    cancelTabRename = renderHelpers.cancelTabRename;

    const unsavedHelpers = namespace.createUnsavedPromptHandlers({
      dom,
      workspaceState,
      session,
      withSessionContext,
      getActiveTab,
      getTabById,
      activateTab: (tabId, options) => activateTab(tabId, options || {}),
      closeTab: (tabId, options) => closeTab(tabId, options || {})
    });
    showUnsavedPrompt = unsavedHelpers.showUnsavedPrompt;
    hideUnsavedPrompt = unsavedHelpers.hideUnsavedPrompt;
    bindUnsavedPromptHandlers = unsavedHelpers.bindUnsavedPromptHandlers;
    isUnsavedPromptBusy = unsavedHelpers.isBusy;

    const duplicateHelpers = namespace.createDuplicatePromptHandlers({
      dom,
      workspaceState,
      session,
      domControls,
      workspaces,
      renderTabs: () => renderTabs(),
      showWorkspaceForTab: (tab, options) => showWorkspaceForTab(tab, options),
      showGraphSelection: opts => showGraphSelection(opts || {}),
      determineDuplicateSourceCandidate: preferredId => determineDuplicateSourceCandidate(preferredId)
    });
    hideDuplicatePrompt = duplicateHelpers.hideDuplicatePrompt;
    showDuplicateDecision = duplicateHelpers.showDuplicateDecision;
    applyDuplicateChoice = duplicateHelpers.applyDuplicateChoice;

    console.debug('Debug: Main.tabs helper modules wired', {
      hasRenderHelpers: !!renderTabs,
      hasUnsavedHelpers: !!showUnsavedPrompt,
      hasDuplicateHelpers: !!hideDuplicatePrompt
    });
    // Tab context menu: right-click on a tab to duplicate it (reuse data or start empty)
    (function setupTabContextMenu() {
      if (!dom || !dom.tabsList) return;
      const menu = dom.tabContextMenu || null;
      const menuCreateLinked = dom.tabContextCreateLinked || null;
      const menuLinkedTypes = dom.tabContextLinkedTypes || null;
      const menuUnlink = dom.tabContextUnlink || null;
      const menuReuse = dom.tabContextDuplicateReuse || null;
      const menuEmpty = dom.tabContextDuplicateEmpty || null;
      const menuSaveCurrent = dom.tabContextSaveCurrent || null;
      const menuDelete = dom.tabContextDelete || null;
      let currentContextTabId = null;
      const menuKeyboard = menu && window.Shared?.menuKeyboard?.attach(menu, {
        manageTriggerState: false,
        onClose: ({ trigger }) => {
          trigger?.setAttribute?.('aria-expanded', 'false');
          if (menu.__contextMenuTrigger === trigger) {
            delete menu.__contextMenuTrigger;
          }
          currentContextTabId = null;
        }
      }) || null;

      function hideTabContextMenu(options = {}) {
        if (menuKeyboard) {
          menuKeyboard.close({
            reason: options.reason || 'close',
            restoreFocus: options.restoreFocus === true
          });
        } else {
          try { if (menu) menu.setAttribute('hidden', 'hidden'); } catch(e){}
          const trigger = menu?.__contextMenuTrigger || null;
          if (trigger) {
            trigger.setAttribute('aria-expanded', 'false');
            delete menu.__contextMenuTrigger;
          }
        }
        if (menuLinkedTypes) menuLinkedTypes.hidden = true;
        if (menuCreateLinked) menuCreateLinked.setAttribute('aria-expanded', 'false');
        currentContextTabId = null;
      }

      function showTabContextMenuForButton(targetBtn, tabId) {
        if (!menu || !targetBtn) return;
        currentContextTabId = tabId || null;
        const previousTrigger = menu.__contextMenuTrigger || null;
        if (previousTrigger && previousTrigger !== targetBtn) {
          previousTrigger.setAttribute('aria-expanded', 'false');
        }
        menu.__contextMenuTrigger = targetBtn;
        targetBtn.setAttribute('aria-expanded', 'true');
        const tab = getTabById(currentContextTabId);
        if (menuCreateLinked) menuCreateLinked.disabled = !tab || tab.isWelcome || !tab.type;
        if (menuLinkedTypes) menuLinkedTypes.hidden = true;
        if (menuUnlink) menuUnlink.hidden = !tab?.datasetId
          || (!window.Shared?.linkedDatasets?.isSummaryProjection?.(tab.dataBindings?.[0]?.projection)
            && workspaceState.tabs.filter(item => item.datasetId === tab.datasetId).length < 2);
        if(menuUnlink){
          const reason=menuUnlink.hidden?null:session.linkedSourceDetachmentReason(tab);
          menuUnlink.disabled=!!reason;
          menuUnlink.title=reason||'Create an independent copy of the current data and appearance.';
        }
        if (menuSaveCurrent) {
          const canSaveTab = !!(tab && !tab.isWelcome && tab.type);
          menuSaveCurrent.disabled = !canSaveTab;
          menuSaveCurrent.setAttribute('aria-disabled', canSaveTab ? 'false' : 'true');
        }
        if (dom.tabContextRename) dom.tabContextRename.disabled = !tab || tab.isWelcome;
        if (menuDelete) {
          const canDeleteTab = !!(tab && !tab.isWelcome && tab.allowClose !== false);
          menuDelete.disabled = !canDeleteTab;
          menuDelete.setAttribute('aria-disabled', canDeleteTab ? 'false' : 'true');
        }
        // measure menu size by revealing it invisibly, then position so its bottom abuts the tab's bottom
        try {
          const rect = targetBtn.getBoundingClientRect();
          // make menu available for measurement but keep it invisible
          menu.style.visibility = 'hidden';
          menu.removeAttribute('hidden');
          requestAnimationFrame(() => {
            const mRect = menu.getBoundingClientRect();
            let left = rect.left;
            // clamp horizontally to viewport with small padding
            const pad = 8;
            if (left + mRect.width > window.innerWidth - pad) {
              left = Math.max(pad, window.innerWidth - mRect.width - pad);
            }
            if (left < pad) left = pad;
            // position top so menu appears above the tab and does not cover it
            let top = rect.top - mRect.height;
            // if menu would overflow above viewport, fallback to placing below the tab
            if (top < pad) {
              top = rect.bottom + pad;
            }
            menu.style.left = `${Math.round(left)}px`;
            menu.style.top = `${Math.round(top)}px`;
            menu.style.visibility = '';
            if (menuKeyboard) {
              menuKeyboard.open(targetBtn);
            } else {
              try { if (menuReuse) menuReuse.focus(); } catch (e) {}
            }
          });
        } catch (err) {
          // fallback to cursor position if measurement fails
          menu.style.left = `${Math.min(window.innerWidth - 16, 0)}px`;
          menu.style.top = `${Math.min(window.innerHeight - 16, 0)}px`;
          menu.removeAttribute('hidden');
          menuKeyboard?.open(targetBtn);
        }
      }

      function performDuplicateFromSource(sourceId, preferEmpty) {
        hideTabContextMenu();
        if (!sourceId) return;
        const sourceTab = getTabById(sourceId);
        if (!sourceTab) return;
        hideDuplicatePrompt();
        // persist current active tab state so its live payload is captured before UI switches
        try {
          const currentActive = getActiveTab();
          if (currentActive && !currentActive.isWelcome) {
            persistCompletedOwnerBeforeDeactivation(currentActive, {
              reason: 'duplicate-before-create'
            });
            deactivateWorkspaceForTab(currentActive, 'duplicate-before-create');
          }
        } catch (e) {
          console.debug('Debug: duplicate persistActiveTabState failed', { err: e });
        }
        // create new tab and copy type/title
        const newTab = session.createTab({ duplicateSource: sourceTab.id });
        newTab.type = sourceTab.type || null;
        newTab.title = typeof session.generateUniqueTabTitle === 'function'
          ? session.generateUniqueTabTitle(sourceTab.title || (newTab.title || 'Workspace'), { excludeTabId: newTab.id })
          : (sourceTab.title || newTab.title);
        workspaceState.tabs.push(newTab);
        workspaceState.activeTabId = newTab.id;
        renderTabs();
        if (typeof applyDuplicateChoice === 'function') {
          applyDuplicateChoice(
            newTab,
            sourceTab,
            newTab.type,
            preferEmpty ? 'empty' : 'reuse',
            'duplicate-context'
          );
          return;
        }
        if (preferEmpty) {
          const emptyPayload = (typeof domControls.ensureDefaultPayload === 'function')
            ? domControls.ensureDefaultPayload(session, newTab.type, workspaces?.[newTab.type])
            : null;
          session.assignTabPayload(newTab, emptyPayload, { reason: 'duplicate-context-empty' });
          newTab.layoutState = null;
          newTab.layoutSignature = null;
          showWorkspaceForTab(newTab, { reason: 'duplicate-context-empty', skipBaselineReset: true });
          session.markSessionDirty('duplicate-created-empty', { tabId: newTab.id, sourceId, origin: 'user' });
          return;
        }
        session.projectLinkedDatasetTab?.(sourceTab);
        const cloneFn = session.fastClonePayload || session.clonePayload;
        const clonedPayload = (typeof cloneFn === 'function' && sourceTab?.payload)
          ? cloneFn.call(session, sourceTab.payload)
          : null;
        const clonedLayout = (typeof cloneFn === 'function' && sourceTab?.layoutState)
          ? cloneFn.call(session, sourceTab.layoutState)
          : null;
        if (clonedPayload) {
          session.assignTabPayload(newTab, clonedPayload, { reason: 'duplicate-context-reuse', sourceMutation: {kind:'fork',sourceOwnerId:sourceTab.id} });
          window.Shared?.componentLifecycle?.statsCalculation?.copyForDuplicate(newTab.type, sourceTab.id, newTab.id);
        }
        newTab.layoutState = clonedLayout;
        session.copyPanelVisibility(sourceTab, newTab);
        newTab.layoutSignature = session.serializePayloadSignature
          ? session.serializePayloadSignature(clonedLayout)
          : null;
        showWorkspaceForTab(newTab, { reason: 'duplicate-context-reuse', skipBaselineReset: true });
        session.markSessionDirty('duplicate-created-reuse', { tabId: newTab.id, sourceId, origin: 'user' });
      }

      // Keep the canonical source authoritative. Typed editable siblings
      // reuse the certified summary projection transaction.
      function canCreateLinkedTarget(source, requestedType) {
        if (!source?.type || !workspaces[requestedType]) return false;
        const api = window.Shared?.linkedDatasets;
        return api?.canLinkPayload(source.payload, requestedType) === true
          || api?.canLinkEditableSummaryOwner(source, requestedType) === true;
      }

      async function createLinkedTab(sourceId, requestedType) {
        const source = getTabById(sourceId);
        if (isWorkspaceInteractionLocked() || !source || source.isWelcome || !canCreateLinkedTarget(source, requestedType)) return false;
        hideTabContextMenu();
        return publishLinkedOwner(source, async isCurrent => {
          const destination = await Main.components.loadComponentBundle(requestedType, { reason: 'linked-tab-create' });
          if (!isCurrent() || getTabById(sourceId) !== source) return null;
          if (typeof destination?.createEmptyPayload !== 'function') throw new Error('Linked destination defaults unavailable.');
          session.projectLinkedDatasetTab(source);
          if (!canCreateLinkedTarget(source, requestedType)) return null;
          const defaults = domControls.ensureDefaultPayload(session, requestedType, workspaces[requestedType], { allowUnmounted: true });
          if (!defaults) throw new Error('Linked destination defaults unavailable.');
          const api = window.Shared.linkedDatasets;
          const typed = api.canLinkEditableSummaryOwner(source, requestedType);
          const fresh = session.clonePayload(defaults);
          const payload = typed ? api.prepareLinkedSummaryTargetPayload(source.payload, fresh)
            : api.prepareLinkedTargetPayload(source.payload, fresh);
          return {
            payload,
            title: graphTypeLabelByType.get(requestedType) || requestedType,
            bind: target => typed ? session.linkedDatasetStore.makeSummaryLink(source, target)
              : session.linkedDatasetStore.makeLink(source, target)
          };
        });
      }

      function unlinkTab(sourceId) {
        const tab = getTabById(sourceId);
        const store = session.linkedDatasetStore;
        if (isWorkspaceInteractionLocked() || !tab?.datasetId || !store) return false;
        hideTabContextMenu();
        if (tab.id === workspaceState.activeTabId) {
          persistCompletedOwnerBeforeDeactivation(tab, { reason: 'unlink-tab' });
        }
        const groupId = tab.linkGroupId;
        if (!session.detachLinkedSource(tab)){
          window.alert?.(session.linkedSourceDetachmentReason(tab)||'The linked source changed before detachment. Try again.');
          return false;
        }
        clearLinkedSelection(tab);
        const tabIndex = workspaceState.tabs.indexOf(tab);
        const remaining = workspaceState.tabs.filter(item => item.linkGroupId === groupId);
        const lastIndex = workspaceState.tabs.indexOf(remaining[remaining.length - 1]);
        if (remaining.length > 1 && workspaceState.tabs.indexOf(remaining[0]) < tabIndex && tabIndex < lastIndex) {
          // Detaching a middle tab must not split the remaining linked block.
          workspaceState.tabs.splice(tabIndex, 1);
          workspaceState.tabs.splice(lastIndex, 0, tab);
        }
        session.pruneLinkedDatasets();
        renderTabs();
        session.markSessionDirty('linked-tab-unlinked', { tabId: sourceId, origin: 'user', scope: 'workspace' });
        return true;
      }

      function listLinkedTargetTypes() {
        if (!menuLinkedTypes) return;
        menuLinkedTypes.innerHTML = '';
        const supported = window.Shared.linkedDatasets.rawOwnerTypes;
        for (const info of graphTypes) {
          if (!supported.includes(info.type) || !workspaces[info.type]) continue;
          const action = document.createElement('button');
          action.type = 'button';
          action.role = 'menuitem';
          action.className = 'tab-context-menu__item';
          action.textContent = info.label || info.type;
          action.dataset.linkedType = info.type;
          if (!canCreateLinkedTarget(getTabById(currentContextTabId), info.type)) {
            action.disabled = true;
            action.title = 'This input layout has no certified linked mapping to the selected graph.';
          }
          action.addEventListener('click', () => {
            void createLinkedTab(currentContextTabId, info.type).catch(err => {
              console.error('Linked tab creation failed', { type: info.type, message: err?.message || String(err) });
            });
          });
          menuLinkedTypes.appendChild(action);
        }
      }

      function saveCurrentTabOnly(sourceId) {
        hideTabContextMenu();
        const sourceTab = getTabById(sourceId);
        if (!sourceTab || sourceTab.isWelcome || !sourceTab.type) {
          return;
        }
        const sessionActions = Main.sessionActions || {};
        if (typeof sessionActions.saveWorkspaceArchiveWithScope !== 'function') {
          console.warn('Tab save unavailable: missing sessionActions.saveWorkspaceArchiveWithScope');
          return;
        }
        sessionActions.saveWorkspaceArchiveWithScope(getSessionActionsContext(), {
          scope: 'tab',
          targetTabId: sourceTab.id,
          forcePicker: true,
          rememberFile: false,
          reason: 'tab-context-save-current'
        }).catch(err => {
          console.error('tab context save current tab error', { tabId: sourceTab.id, err });
        });
      }

      function deleteTabFromContext(sourceId) {
        hideTabContextMenu();
        if (!sourceId) return;
        const tab = getTabById(sourceId);
        if (!tab || tab.isWelcome || tab.allowClose === false) {
          return;
        }
        closeTab(sourceId, { reason: 'tab-context-delete' });
      }

      openTabContextMenu = showTabContextMenuForButton;

      // Disable native browser context menu on tabs list to avoid conflicts
      dom.tabsList.addEventListener('contextmenu', event => {
        const targetBtn = event.target && event.target.closest && event.target.closest('[data-tab-id]');
        if (!targetBtn) {
          // allow native menu elsewhere
          return;
        }
        event.preventDefault();
        const tabId = targetBtn.dataset.tabId;
        showTabContextMenuForButton(targetBtn, tabId);
      }, true);
      dom.tabsList.addEventListener('keydown', event => {
        if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) {
          return;
        }
        const targetBtn = event.target?.closest?.('.workspace-tab[role="tab"][data-tab-id]');
        if (!targetBtn) {
          return;
        }
        event.preventDefault();
        showTabContextMenuForButton(targetBtn, targetBtn.dataset.tabId);
      });

      // menu actions
      if (menuCreateLinked) menuCreateLinked.addEventListener('click', () => {
        listLinkedTargetTypes();
        if (menuLinkedTypes) {
          menuLinkedTypes.hidden = !menuLinkedTypes.hidden;
          menuCreateLinked.setAttribute('aria-expanded', String(!menuLinkedTypes.hidden));
          if (!menuLinkedTypes.hidden) menuLinkedTypes.querySelector('button')?.focus();
        }
      });
      if (menuUnlink) menuUnlink.addEventListener('click', () => unlinkTab(currentContextTabId));
      if (menuReuse) menuReuse.addEventListener('click', () => { performDuplicateFromSource(currentContextTabId, false); });
      if (menuEmpty) menuEmpty.addEventListener('click', () => { performDuplicateFromSource(currentContextTabId, true); });
      if (menuSaveCurrent) menuSaveCurrent.addEventListener('click', () => { saveCurrentTabOnly(currentContextTabId); });
      dom.tabContextRename?.addEventListener('click', () => {
        const id = currentContextTabId;
        hideTabContextMenu();
        beginRenameTab(id);
      });
      if (menuDelete) menuDelete.addEventListener('click', () => { deleteTabFromContext(currentContextTabId); });

      // hide on outside click or escape
      document.addEventListener('mousedown', event => {
        if (!menu || menu.hasAttribute('hidden')) return;
        if (event.target && menu.contains(event.target)) return;
        hideTabContextMenu({ reason: 'outside-click' });
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && menu && !menu.hidden) hideTabContextMenu({ reason: 'escape', restoreFocus: true });
      });
    })();
    function performTabRemoval(tab, meta = {}) {
      if (!tab) {
        return;
      }
      const tabId = tab.id;
      const wasActive = !!meta.wasActive;
      const reason = meta.reason || 'close-tab';
      const index = workspaceState.tabs.indexOf(tab);
      if (index < 0) {
        console.warn('performTabRemoval missing index', { tabId, reason });
        return;
      }
      if (wasActive) {
        deactivateWorkspaceForTab(tab, reason);
      }
      session.disposeWorkspaceTabResources(tab, {
        reason,
        type: tab.type || null
      });
      workspaceState.tabs.splice(index, 1);
      session.pruneLinkedDatasets?.();
      if (workspaceState.lastActiveGraphId === tabId) {
        const fallbackGraph = [...workspaceState.tabs].reverse().find(item => item.type && !item.isWelcome) || null;
        workspaceState.lastActiveGraphId = fallbackGraph ? fallbackGraph.id : null;
      }
      if (wasActive) {
        const fallback = workspaceState.tabs[index - 1]
          || workspaceState.tabs[index]
          || workspaceState.tabs[workspaceState.tabs.length - 1]
          || null;
        if (fallback) {
          activateTab(fallback.id, { skipPersist: true, reason,
            allowDuringPrismImport: reason === 'prism-import-rollback' });
        } else {
          workspaceState.activeTabId = null;
          renderTabs();
          if (window.Shared?.undoManager?.refreshState) {
            window.Shared.undoManager.refreshState(null, 'tab-closed-none');
          }
          showGraphSelection({ reason: 'tab-closed-none' });
        }
      } else {
        renderTabs();
        if (window.Shared?.undoManager?.refreshState) {
          window.Shared.undoManager.refreshState(workspaceState.activeTabId || null, 'tab-closed-inactive');
        }
        console.debug('Debug: workspace tab closed (inactive)', { tabId, remaining: workspaceState.tabs.length, reason });
      }
      console.debug('Debug: workspace tab closed', { tabId, wasActive, remainingTabs: workspaceState.tabs.length, reason });
      if (!meta.skipDirty) {
        session.markSessionDirty('tab-removed', { tabId, reason, origin: 'user' });
        const documentState = window.Main?.documentState;
        if (session.graphTabsHaveData?.()) {
          documentState?.persistCanonicalJournalNow?.({
            reason: 'tab-removed',
            tabId,
            writeAll: true
          });
        } else if (typeof documentState?.clearRecoverySnapshot === 'function') {
          void documentState.clearRecoverySnapshot(
            'no-recoverable-tabs',
            workspaceState.sessionRevision,
            { allowDirty: true }
          );
        }
      }
    }

    function closeTab(tabId, options = {}) {
      if ((isDocumentInteractionLocked() && options.allowDuringDocumentOperation !== true)
        || (isPrismImportLocked() && options.allowDuringPrismImport !== true)) {
        console.debug('Debug: closeTab blocked during document operation', { tabId });
        return false;
      }
      const completingUnsavedPromptSave = options.unsavedPromptSave
        && options.unsavedPromptSave === workspaceState.pendingClosePrompt
        && options.unsavedPromptSave.tabId === tabId;
      if (isUnsavedPromptBusy() && !completingUnsavedPromptSave) {
        console.debug('Debug: closeTab blocked while unsaved save is pending', { tabId });
        return false;
      }
      const tab = getTabById(tabId);
      if (!tab) {
        console.debug('Debug: closeTab skipped', { tabId, reason: 'missing-tab' });
        return;
      }
      if (tab.isWelcome) {
        console.debug('Debug: closeTab skipped for welcome tab', { tabId });
        return;
      }
      if (session.hasGroupedReductionDependents(tab)) {
        window.alert?.('Close or detach the dependent grouped reduction before closing its source.');
        return false;
      }
      hideDuplicatePrompt();
      const wasActive = workspaceState.activeTabId === tabId;
      const force = options.force === true;
      const skipPrompt = options.skipPrompt === true;
      const skipPersist = options.skipPersist === true;
      const reason = options.reason || 'close-tab';
      let persistedActive = false;
      if (wasActive && !skipPersist) {
        session.persistActiveTabState(tab, withSessionContext({
          reason,
          origin: 'lifecycle',
          snapshotKind: 'lifecycle-checkpoint'
        }));
        persistedActive = true;
      }
      if (!force && !skipPrompt) {
        const hasData = session.tabHasTableData(tab);
        console.debug('Debug: closeTab unsaved data check', { tabId, hasData, wasActive, reason });
        if (hasData) {
          showUnsavedPrompt(tab, { wasActive, reason });
          return;
        }
      }
      if (force && wasActive && !skipPersist && !persistedActive) {
        session.persistActiveTabState(tab, withSessionContext({
          reason: `${reason}-force`,
          origin: 'lifecycle',
          snapshotKind: 'lifecycle-checkpoint'
        }));
      }
      workspaceState.pendingClosePrompt = null;
      hideUnsavedPrompt();
      performTabRemoval(tab, { wasActive, reason, skipDirty: options.skipDirty === true });
    }

    function clearLinkedSelection(tab) {
      if (!tab.uiState?.linkedGroupSelected) return;
      const ui = { ...tab.uiState };
      delete ui.linkedGroupSelected;
      tab.uiState = Object.keys(ui).length ? ui : null;
    }

    // A member-local preference survives archive ID remapping. The first
    // remaining member is the default when no selection survives.
    function rememberLinkedSelection(selected) {
      if (!selected.linkGroupId) return;
      for (const member of workspaceState.tabs) {
        if (member.linkGroupId !== selected.linkGroupId) continue;
        if (member === selected) {
          member.uiState = { ...member.uiState, linkedGroupSelected: true };
        } else clearLinkedSelection(member);
      }
    }

    function activateTab(tabId, options = {}) {
      if ((isDocumentInteractionLocked() && options.allowDuringDocumentOperation !== true)
        || (isPrismImportLocked() && options.allowDuringPrismImport !== true)) {
        console.debug('Debug: activateTab blocked during document operation', { tabId });
        return false;
      }
      const current = getActiveTab();
      const requested = workspaceState.tabs.find(tab => tab.id === tabId);
      if (!requested) return false;
      gallery?.close();
      if (current?.id !== tabId) {
        window.Shared?.plot3d?.cancelRotationGesturesForTab?.(current?.id, 'activate-switch');
        Main.workspacePresentation?.stage(requested, {
          previousTab: current,
          source: current?.type
            ? window.Shared?.workspaceTabs?.getMountedRoot?.(current, current.type)
            : dom.welcomeScreen
        });
      }
      if (current && current.id !== tabId) {
        window.Shared?.finalizeInlineTitleEditForTab?.(current.id, options.reason || 'activate-switch');
      }
      if (current && current.id !== tabId && !options.skipPersist) {
        persistCompletedOwnerBeforeDeactivation(current, {
          reason: options.reason || 'activate-switch',
          preserveTabIds: [tabId]
        });
      }
      if (current && current.id !== tabId) {
        window.Shared?.componentLifecycle?.statsCalculation?.pause(current);
        deactivateWorkspaceForTab(current, options.reason || 'activate-switch');
      }
      workspaceState.activeTabId = tabId;
      rememberLinkedSelection(requested);
      window.Main?.documentState?.syncTitle?.({ reason: 'tab-activated' });
      renderTabs();
      const target = getActiveTab();
      if (!target) {
        console.warn('activateTab missing target', { tabId });
        return;
      }
      if (!target.type) {
        const suppressDuplicateCandidate = !!(
          options.skipDuplicatePrompt
          || options.disableDuplicatePrompt
          || options.forceBlankWorkspace
          || options.skipDuplicateSource
        );
        const candidateSource = suppressDuplicateCandidate
          ? null
          : (target.isWelcome
            ? determineDuplicateSourceCandidate(workspaceState.lastActiveGraphId)
            : (target.duplicateSource || determineDuplicateSourceCandidate(current?.id)));
        workspaceState.pendingDuplicateSource = candidateSource;
        if (suppressDuplicateCandidate) {
          target.duplicateSource = null;
          target.pendingDuplicatePayload = null;
          target.pendingDuplicateLayout = null;
          target.pendingDuplicatePanelVisibility = null;
        }
        console.debug('Debug: activateTab showing selection', {
          tabId,
          isWelcome: !!target.isWelcome,
          candidateSource,
          duplicateCandidateSuppressed: suppressDuplicateCandidate,
          reason: options.reason || 'unconfigured'
        });
        if (window.Shared?.undoManager?.refreshState) {
          window.Shared.undoManager.refreshState(target.id, options.reason || 'tab-activated-unconfigured');
        }
        showGraphSelection({ reason: target.isWelcome ? 'welcome-tab' : options.reason || 'unconfigured' });
        return;
      }
      workspaceState.pendingDuplicateSource = null;
      workspaceState.lastActiveGraphId = target.id;
      session.projectLinkedDatasetTab?.(target);
      const result = showWorkspaceForTab(target, {
        ...options,
        skipApply: !!options.skipApplyPayload
      });
      const resumeStatistics = outcome => {
        if (outcome !== false && !target.activationError && getActiveTab() === target) {
          window.Shared?.componentLifecycle?.statsCalculation?.resume(target);
        }
        return outcome;
      };
      if (window.Shared?.undoManager?.refreshState) {
        window.Shared.undoManager.refreshState(target.id, options.reason || 'tab-activated');
      }
      return result && typeof result.then === 'function' ? result.then(resumeStatistics) : resumeStatistics(result);
    }

    // A linked owner is a reversible change to the live workspace topology.
    // Its data authority belongs to the source dataset; its graph runtime and
    // history belong exclusively to the target. During undo the target is
    // retired (deactivated, detached and not enumerable as a live owner).
    // Only the history entry retains that owner, until redo or disposal.
    const bindingFields = ['datasetId', 'linkGroupId', 'linkedDatasetRevision', 'savedDatasetRevision',
      'linkedDatasetProjectionPending', 'dataBindings'];
    const captureBinding = owner => Object.fromEntries(bindingFields.map(key => [key, owner[key]]));
    function restoreBinding(owner, binding) {
      for (const key of bindingFields) owner[key] = binding[key];
    }

    async function publishLinkedOwner(source, prepare) {
      const shared = window.Shared;
      const store = session.linkedDatasetStore;
      const undo = shared.undoManager;
      const run = (title, apply) => Main.sessionActions.runTopologyOperation(getSessionActionsContext(), title, apply);
      const documentTabs = workspaceState.tabs, generation = workspaceState.documentGeneration;
      const documentCurrent = () => workspaceState.tabs === documentTabs && workspaceState.documentGeneration === generation;
      const sourceCurrent = () => documentCurrent() && getTabById(source.id) === source;
      const sourceIdentity = shared.hot.getSourceIdentity(source);
      const currentSource = () => sourceCurrent() && shared.hot.getSourceIdentity(source) === sourceIdentity;
      let target = null, promoted = false, originalBinding, originalPayload, linkedBinding, retiredRecord, releaseScope;
      let retired = false, groupPosition = null;
      const insert = () => {
        const members = documentTabs.filter(item => item.linkGroupId === source.linkGroupId);
        const next = groupPosition === null ? null : members[groupPosition];
        const end = next ? documentTabs.indexOf(next)
          : documentTabs.indexOf(members.at(-1) || source) + 1;
        documentTabs.splice(end, 0, target);
      };
      const activate = async (owner, reason) => {
        const result = await Promise.resolve(activateTab(owner.id, { reason, skipBaselineReset: true,
          allowDuringDocumentOperation: true }));
        return result !== false && !owner.activationError && getActiveTab() === owner;
      };
      const retire = () => {
        let independent = null;
        if (promoted) {
          session.projectLinkedDatasetTab(source);
          retiredRecord = store.get(source.datasetId);
          independent = shared.linkedDatasets.sourceAxes.fromLinked(source.payload, source.dataBindings[0], retiredRecord);
        }
        session.retireDerivedPublicationOwner(target);
        Main.workspacePreparation?.disposeTab(target);
        shared.jobs?.cancelForTab?.(target.id, 'linked-owner-retired');
        groupPosition = documentTabs.filter(item => item.linkGroupId === target.linkGroupId).indexOf(target);
        const index = documentTabs.indexOf(target);
        if (index >= 0) documentTabs.splice(index, 1);
        if (workspaceState.lastActiveGraphId === target.id) workspaceState.lastActiveGraphId = source.id;
        retired = true;
        if (promoted) {
          restoreBinding(source, originalBinding);
          session.assignTabPayload(source, independent, { reason: 'linked-source-demotion',
            sourceMutation: { kind: 'ownership' } });
        }
        session.pruneLinkedDatasets();
        renderTabs();
      };
      const restore = () => {
        const computed = target.dataBindings?.[0]?.computed;
        if (computed?.version === 5) {
          const record = promoted ? retiredRecord : store.get(target.datasetId);
          try {
            const next = shared.linkedDatasets.prepareGroupedReduction(record,source.payload,computed.sourceOwnerKey,
              source.dataBindings[0]?.projection, computed);
            // Topology replay restores the original admitted computation.
            // Changed source-owner metadata needs its own accepted command.
            if (JSON.stringify(next.computation) !== JSON.stringify(computed)) return false;
          } catch { return false; }
        }
        if (promoted) {
          const record = store.restoreDetachedRecord(retiredRecord, source.payload);
          if (!record) return false;
          restoreBinding(source, linkedBinding);
          source.linkedDatasetRevision = record.revision;
          session.assignTabPayload(source, source.payload, { reason: 'linked-source-repromotion' });
        }
        const record = store.get(target.datasetId);
        if (target.linkedDatasetRevision !== record.revision) target.linkedDatasetProjectionPending = true;
        insert();
        session.restoreDerivedPublicationOwner(target);
        retired = false;
        return true;
      };
      const disposeRetired = () => {
        if (retired) {
          retired = false;
          session.disposeWorkspaceTabResources(target, { reason: 'linked-history-discarded' });
        }
        releaseScope?.();
        releaseScope = null;
      };
      const replay = direction => async ({ isCurrent: historyCurrent }) => {
        if (!historyCurrent() || !currentSource() || isWorkspaceInteractionLocked()) return undo.BLOCKED;
        const active = getActiveTab();
        const applied = await run(direction === 'undo' ? 'Removing linked graph' : 'Restoring linked graph', async operationCurrent => {
          const current = () => historyCurrent() && operationCurrent() && currentSource();
          if (!current()) return false;
          if (direction === 'undo') {
            if (retired || getTabById(target.id) !== target
              || source.datasetId !== linkedBinding.datasetId || target.datasetId !== linkedBinding.datasetId
              || source.linkGroupId !== linkedBinding.linkGroupId || target.linkGroupId !== linkedBinding.linkGroupId
              || (promoted && store.members(target.datasetId).some(owner => owner !== source && owner !== target))) return false;
            if (getActiveTab() === target && !(await activate(source, 'linked-create-undo'))) return false;
            if (!current()) {
              if (operationCurrent() && active === target && getTabById(target.id) === target) await activate(target, 'linked-create-undo-rollback');
              return false;
            }
            retire();
            return true;
          }
          if (!retired || getTabById(target.id) || (promoted ? !!source.datasetId : source.datasetId !== target.datasetId)) return false;
          if (!restore()) return false;
          try {
            if (!(await activate(target, 'linked-create-redo')) || !current()) throw new Error('Linked graph restoration interrupted.');
            return true;
          } catch (error) {
            if (operationCurrent() && documentTabs.includes(target)) {
              if (getActiveTab() === target) await activate(active || source, 'linked-create-redo-rollback');
              retire();
            }
            if (!current()) return false;
            throw error;
          }
        });
        if (applied !== true) return undo.BLOCKED;
        session.markSessionDirty('linked-tab-' + direction, { tabId: target.id, sourceId: source.id, origin: 'user', scope: 'workspace' });
        return true;
      };
      const created = await run('Creating linked graph', async operationCurrent => {
        const current = () => operationCurrent() && currentSource();
        if (!current()) return false;
        const active = getActiveTab();
        if (active && !active.isWelcome) persistCompletedOwnerBeforeDeactivation(active, { reason: 'linked-tab-create' });
        undo.flushPendingTransactions('linked-tab-create', { tabId: source.id });
        const plan = await prepare(current);
        if (!plan || !current()) return false;
        originalBinding = captureBinding(source);
        originalPayload = source.payload;
        promoted = !source.datasetId;
        try {
          target = session.createTab({ type: plan.payload.type, payload: plan.payload, title: plan.title });
          documentTabs.push(target);
          plan.bind(target);
          const record = store.get(source.datasetId);
          if (!record || target.datasetId !== source.datasetId) throw new Error('Linked source binding was not established.');
          source.linkedDatasetRevision = target.linkedDatasetRevision = record.revision;
          source.savedDatasetRevision ??= record.revision;
          target.savedDatasetRevision = record.revision;
          session.assignTabPayload(source, source.payload, { reason: 'linked-source-promotion' });
          session.assignTabPayload(target, target.payload, { reason: 'linked-target-binding' });
          linkedBinding = captureBinding(source);
          documentTabs.splice(documentTabs.indexOf(target), 1);
          insert();
          if (!(await activate(target, 'linked-tab-create')) || !current()) throw new Error('Linked graph activation interrupted.');
          releaseScope = session.retainLinkedHistoryScope(record.id, source);
          if (!undo.record({ tabId: source.id, sharedScope: record.id, label: 'Create linked graph',
            async: true, ownerIds: [source.id, target.id], onDiscard: disposeRetired,
            undo: replay('undo'), redo: replay('redo') })) throw new Error('Linked graph history could not be recorded.');
          return true;
        } catch (error) {
          if (operationCurrent()) {
            if (target && documentTabs.includes(target)) {
              if (getActiveTab() === target && active && documentTabs.includes(active)) await activate(active, 'linked-tab-create-rollback');
              documentTabs.splice(documentTabs.indexOf(target), 1);
              session.disposeWorkspaceTabResources(target, { reason: 'linked-tab-create-rollback' });
            }
            restoreBinding(source, originalBinding);
            if (promoted) session.assignTabPayload(source, originalPayload, {
              reason: 'linked-source-promotion-rollback', sourceMutation: { kind: 'ownership' } });
            disposeRetired();
            session.pruneLinkedDatasets();
            renderTabs();
          }
          throw error;
        }
      });
      if (created !== true) return false;
      session.markSessionDirty('linked-tab-created', { tabId: target.id, sourceId: source.id, origin: 'user', scope: 'workspace' });
      return true;
    }

    function initialPanelVisibilityState(visibility) {
      if (!visibility || typeof visibility !== 'object') return null;
      const graph = visibility.graph !== false;
      const statistics = visibility.statistics !== false;
      if (graph && statistics) return null;
      return { panelVisibility: { graph, statistics } };
    }

    // Independent and native-linked inputs share owner publication and rollback.
    async function publishInputOwner(source, payload, title, reason, { ownerOptions = {}, prepareOwner, initializeOwner, importOperation, initialPanelVisibility = null } = {}) {
      const tabs = workspaceState.tabs;
      const generation = workspaceState.documentGeneration;
      const currentDocument = () => workspaceState.tabs === tabs && workspaceState.documentGeneration === generation;
      const visibilityState = initialPanelVisibilityState(initialPanelVisibility);
      const tab = session.createTab({ ...ownerOptions, type: payload.type, payload, title,
        ...(visibilityState ? { uiState: { ...(ownerOptions.uiState || {}), ...visibilityState } } : {}) });
      workspaceState.tabs.push(tab);
      try {
        if(prepareOwner) prepareOwner(tab);
        const result = await Promise.resolve(activateTab(tab.id, { reason, skipBaselineReset: true, allowDuringPrismImport: !!importOperation }));
        if (!currentDocument() || getActiveTab() !== tab || !tabs.includes(tab)) throw new Error('Input table owner changed during activation.');
        if (result === false || tab.activationError) throw new Error('Input table activation failed.');
        if(initializeOwner) await initializeOwner(tab);
        if (!currentDocument() || getActiveTab() !== tab || !tabs.includes(tab)) throw new Error('Input table owner changed during initialization.');
      } catch (error) {
        // The document replacement path already disposes the old owners.
        // Do not restore an owner from the old generation into its successor.
        if(currentDocument() && tabs.includes(tab)){
          const wasActive = getActiveTab() === tab;
          tabs.splice(tabs.indexOf(tab), 1);
          session.disposeWorkspaceTabResources(tab, { reason: `${reason}-rollback` });
          session.pruneLinkedDatasets();
          if(wasActive && tabs.includes(source)){
            await Promise.resolve(activateTab(source.id, { reason: `${reason}-rollback`, skipPersist: true, allowDuringPrismImport: !!importOperation }));
          }else renderTabs();
        }
        throw error;
      }
      session.markSessionDirty(importOperation ? reason : 'independent-input-created', { tabId: tab.id, origin: 'user', scope: 'workspace' });
      return tab;
    }

    // Explicit independent input creation preserves the original owner.
    async function createIndependentInputTab(sourceId, sourceSchema, settings = {}) {
      const source = getActiveTab();
      if (isWorkspaceInteractionLocked() || source?.id !== sourceId || !['box', 'line', 'scatter'].includes(source.type)) return false;
      const component = window.Components?.[source.type];
      const defaults = component?.createEmptyPayload?.();
      if (!defaults) return false;
      const payload = sourceSchema === undefined ? defaults
        : window.Shared.summaryData.createIndependentPayload(defaults, sourceSchema, settings);
      const admitted = ['scatter','line'].includes(source.type)
        ? window.Shared.linkedDatasets.sourceAxes.withIndependent(null,payload,{kind:'edit'}) : payload;
      return !!(await publishInputOwner(source, admitted,
        `${source.title} — ${sourceSchema === undefined ? 'raw' : 'summary'}`, 'independent-input-create'));
    }

    function canCreateComputedRawTab(source) {
      return !!source?.type && !source.payload?.config?.inputData
        && window.Shared.linkedDatasets.canLinkPayload(source.payload, source.type);
    }

    function canCreateGroupedReductionTab(source) {
      const binding = source?.dataBindings?.[0];
      const table = source?.type === 'box' ? window.Shared?.hot?.getOwnedTable?.(source) : null;
      const activeViewId = (table
        ? window.Shared?.hot?.getAttachedDataViewsManager?.(table)?.getActiveViewId?.()
        : null) ?? source?.payload?.activeDataViewId ?? source?.payload?.dataViews?.activeViewId;
      return source?.type === 'box' && source.payload?.config?.tableFormat === 'grouped'
        && !source.payload.config.inputData && !binding?.computed
        && (!source.prismBinding || !!binding?.projection)
        && (!binding?.projection || (!binding.projection.rowPlan && !binding.projection.summaryRoles))
        && source.linkedDatasetProjectionPending !== true
        && (activeViewId == null || activeViewId === 'raw');
    }

    function bindGroupedReductionOwner(source,target,payload,reduction,validatePrepared=null){
      const {data,computation}=session.linkedDatasetStore.makeGroupedReductionLink(source,target,reduction,validatePrepared);
      const exclusions={rows:[],cols:[],cells:[]};
      session.assignTabPayload(target,{
        ...payload,data,exclusions,
        dataViews:{version:window.Shared.dataViews.VERSION,activeViewId:'raw',sharedExclusions:exclusions,
          views:[{id:'raw',kind:'raw',title:computation.title,readOnly:true,data,
            shareExclusions:true,exclusions,revision:0}]},
        activeDataViewId:'raw'
      },{reason:'grouped-reduction-created',origin:'workspace-dataset'});
    }

    async function createGroupedReductionTab(sourceId, recipe = {}) {
      const source = getActiveTab();
      if (isWorkspaceInteractionLocked() || source?.id !== sourceId || !canCreateGroupedReductionTab(source)) return false;
      const shared = window.Shared;
      const reduction = shared.linkedDatasets.groupedReductionRecipe(recipe);
      return publishLinkedOwner(source, async isCurrent => {
        const destination = await Main.components.loadComponentBundle('heatmap', { reason: 'grouped-reduction-create' });
        if (!isCurrent() || getTabById(sourceId) !== source) return null;
        if (!canCreateGroupedReductionTab(source)) return null;
        if (typeof destination?.createEmptyPayload !== 'function') throw new Error('Linked destination defaults unavailable.');
        const defaults = domControls.ensureDefaultPayload(session, 'heatmap', workspaces.heatmap, { allowUnmounted: true });
        if (!defaults) throw new Error('Linked destination defaults unavailable.');
        const payload = session.clonePayload(defaults);
        return {
          payload, title: source.title + ' - ' + reduction.title,
          bind(target) {
            // A grouped reduction is a value matrix, not a correlation of
            // its reduced statistics. Users may choose correlation later.
            payload.config = {...payload.config,view:'values'};
            bindGroupedReductionOwner(source,target,payload,reduction);
            target.uiState={...target.uiState,groupedReductionTitleMode:'generated'};
          }
        };
      });
    }

    async function publishNativeGroupedReductionOwner(source,view,importOperation,nativeSource){
      const plan=view?.groupedReductionPlan;
      const binding=plan?.nativeBinding;
      const canPublish=()=>!isDocumentInteractionLocked() && importOperation?.active && !importOperation.aborted
        && workspaceState.prismImportOperation===importOperation && importOperation.tabs===workspaceState.tabs
        && importOperation.documentGeneration===(Number(workspaceState.documentGeneration)||0)
        && workspaceState.tabs.includes(source) && importOperation.importedTabs.has(source)
        && source.prismBinding?.dataSheetId===binding?.dataSheetId && source.prismBinding?.tableId===binding?.tableId
        && canCreateGroupedReductionTab(source);
      if(!plan || !canPublish()) return null;
      const component=window.Components?.heatmap || await Main.components.loadComponentBundle('heatmap',{reason:'native-grouped-reduction-import'});
      if(!canPublish()) return null;
      const payload=component?.createEmptyPayload?.();
      if(payload?.type!=='heatmap') throw new Error('The Heatmap component is unavailable.');
      Object.assign(payload.config,{view:'values',title:plan.title,showValues:false,showValuesUserOverride:true,
        ...(plan.matrixExtentPt != null ? {matrixExtentPt:plan.matrixExtentPt} : {}),
        ...(plan.matrixAppearance ? {matrixAppearance:plan.matrixAppearance} : {}),
        fontStyles:plan.fontStyles,
        clusterControlsTouched:true,clusterDefaultsAutoApplied:false,clustering:{rows:{enabled:false},columns:{enabled:false}},
        colors:window.Shared.quantitativeRamp.normalizeStyle({version:1,palette:plan.palette,
          scale:{mode:'linear',min:plan.range.autoMin?null:plan.range.min,max:plan.range.autoMax?null:plan.range.max,
            interpolation:'toward-next',outOfRange:'missing'},missingColor:'#ffffff'}),valueScale:null});
      return publishInputOwner(source,payload,view.title,'native-grouped-reduction-import',{
        ownerOptions:{prismImportName:importOperation.fileName},importOperation,
        prepareOwner:target=>{
          if(!canPublish()) throw new Error('The grouped Heatmap source changed.');
          bindGroupedReductionOwner(source,target,payload,plan.recipe,prepared=>window.Shared.tableImport.matchesGroupedHeatmapDomain(prepared.data,plan));
        },
        initializeOwner:async target=>{
          const inspected=nativeSource.inspectedResult || {};
          const receipt=await Main.prismDocuments.bindImportedTab(nativeSource.file,{
            prismTables:inspected.prismTables,prismProjectNotes:inspected.prismProjectNotes,
            prismNativeAnalysisDescriptors:inspected.prismNativeAnalysisDescriptors,prismDocumentProfile:inspected.prismDocumentProfile,
            prismMeta:view.prismMeta,prismImportAccepted:true,prismImportOwnerTabId:target.id,
            prismTableId:binding.dataSheetId,prismTableTitle:view.title,prismGraphId:binding.graphId,prismSourceBinding:binding,
            prismGraphBinaryBytes:plan.graphBinaryBytes
          },{ownerToken:Main.prismDocuments.captureImportOwner({importOwnerTabId:target.id}),
            sourceContext:window.Shared.tableImport.getPrismFileSourceContext(nativeSource.file)});
          if(!canPublish() || getActiveTab()!==target || receipt.status!=='bound' || target.prismBinding?.sourceId!==source.prismBinding?.sourceId){
            throw new Error('The grouped Heatmap native source could not be retained.');
          }
        }
      });
    }

    async function createComputedRawTab(sourceId, { sourceViewId, transformSpec, transformOptions, title } = {}) {
      const source = getActiveTab();
      if (isWorkspaceInteractionLocked() || source?.id !== sourceId || !canCreateComputedRawTab(source)) return false;
      const shared = window.Shared;
      const api = shared.linkedDatasets;
      const store = session.linkedDatasetStore;
      return publishLinkedOwner(source, () => {
        session.projectLinkedDatasetTab(source);
        if (!canCreateComputedRawTab(source)) return null;
        const computed = api.buildRawTransformComputation(source.payload, source.dataBindings?.[0],
          sourceViewId, transformSpec, transformOptions, title);
        const defaults = window.Components[source.type].createEmptyPayload();
        const payload = api.prepareLinkedTargetPayload(source.payload, defaults);
        const exclusions = session.clonePayload(source.payload.dataViews?.views?.find(view => view.id === sourceViewId)?.exclusions
          ?? source.payload.exclusions);
        return {
          payload, title: source.title + ' - ' + computed.title,
          bind(target) {
            store.makeLink(source, target);
            const binding = { ...target.dataBindings[0], computed };
            const record = store.get(target.datasetId);
            const primary = api.computePrimaryData(api.projectData(record.cells, binding.projection), computed);
            target.dataBindings = [binding];
            session.assignTabPayload(target, {
              ...payload, data: primary, exclusions,
              dataViews: { version: shared.dataViews.VERSION, activeViewId: 'raw', sharedExclusions: exclusions,
                views: [{ id: 'raw', kind: 'raw', title: computed.title, readOnly: true, data: primary,
                  shareExclusions: true, exclusions, revision: 0 }] },
              activeDataViewId: 'raw'
            }, { reason: 'linked-transform-created', origin: 'workspace-dataset' });
          }
        };
      });
    }

    function canCreateComputedSummaryTab(source){
      const shared = window.Shared;
      const config = source?.payload?.config;
      const binding = source?.dataBindings?.[0];
      return !!config?.inputData && !config.xColumnFormat
        && shared.summaryData.supportsXYMeanRegression(source.type, config.inputData)
        && !binding?.computed && (!source.datasetId || shared.linkedDatasets.isSummaryProjection(binding?.projection));
    }

    async function createComputedSummaryTab(sourceId){
      const source = getActiveTab();
      if (isWorkspaceInteractionLocked() || source?.id !== sourceId || !canCreateComputedSummaryTab(source)) return false;
      const shared = window.Shared;
      const api = shared.linkedDatasets;
      const store = session.linkedDatasetStore;
      return publishLinkedOwner(source, () => {
        session.projectLinkedDatasetTab(source);
        if (!canCreateComputedSummaryTab(source)) return null;
        const schema = source.payload.config.inputData;
        const computed = api.summaryXComputation();
        const existing = source.dataBindings?.[0];
        const data = existing ? store.get(source.datasetId).cells : source.payload.data;
        const projection = existing?.projection || api.summaryIdentityProjection(source.payload);
        const matrix = api.computePrimaryData(api.projectData(data, projection), computed, schema);
        const payload = api.prepareLinkedSummaryTargetPayload(source.payload,
          window.Components[source.type].createEmptyPayload(), matrix);
        payload.exclusions = session.clonePayload(source.payload.exclusions);
        return {
          payload, title: source.title + ' - log10(X)',
          bind(target) {
            store.makeSummaryLink(source, target, computed);
          }
        };
      });
    }

    function canReplaceInputSource(sourceId){
      const tab = getActiveTab();
      if(isWorkspaceInteractionLocked() || tab?.id !== sourceId || !['box','scatter','line'].includes(tab.type)
        || tab.datasetId || tab.prismBinding || tab.dataBindings?.length || tab.payload?.dataViews?.views?.length > 1) return false;
      const table = window.Shared.hot.getOwnedTable(tab);
      return window.Shared.hot.isInputEditorReady(tab) && window.Shared.hot.isEmptyIndependentInput(table);
    }

    async function changeInputMode(sourceId, sourceSchema, settings = {}, expectedInPlace){
      const tab = getActiveTab();
      if(isWorkspaceInteractionLocked() || tab?.id !== sourceId) return false;
      const shared = window.Shared;
      const component = window.Components?.[tab.type];
      const reason = 'input-schema-transition';
      shared.undoManager.flushPendingTransactions(reason,{tabId:sourceId});
      if(!shared.hot.isInputEditorReady(tab)) return false;
      const replace = canReplaceInputSource(sourceId);
      if(expectedInPlace !== undefined && expectedInPlace !== replace) return false;
      if(!replace) return createIndependentInputTab(sourceId,sourceSchema,settings);
      const generation = workspaceState.documentGeneration;
      const getTable = () => shared.hot.getOwnedTable(tab);
      const layout = window.Main.components.registry[tab.type];
      const snapshot = () => ({
        payload: session.clonePayload(component.getPayload({tabId:tab.id,reason})),
        tableUi: session.clonePayload(shared.hot.captureHotUiState(getTable())),
        layout: session.clonePayload(layout.getLayoutState({tabId:tab.id,reason}) || tab.layoutState),
        identity: shared.hot.getSourceIdentity(tab),
        axes: shared.linkedDatasets.sourceAxes.readIndependent(tab.payload)
          || (['scatter','line'].includes(tab.type) ? { version: 1, ...shared.linkedDatasets.sourceAxes.normalize(tab.payload.data) } : null)
      });
      const before = snapshot();
      const next = {payload: shared.summaryData.createInputTransitionPayload(
        before.payload,component.createEmptyPayload(),sourceSchema,settings),
        tableUi:null,layout:before.layout,identity:Symbol('input-source')};
      const current = () => getActiveTab() === tab && workspaceState.documentGeneration === generation
        && !isWorkspaceInteractionLocked() && !tab.datasetId && !tab.prismBinding && !tab.dataBindings?.length;
      const apply = target => {
        if(!current()) return false;
        if(getTable() && !shared.hot.retireInputEditor(tab,component)) return false;
        const payload = session.clonePayload(target.payload);
        shared.hot.setSourceIdentity(tab,target.identity);
        session.assignTabPayload(tab,payload,{reason,sourceMutation:target.axes
          ? {kind:'restore',axes:target.axes} : {kind:'replace'}});
        if(component.loadFromPayload(tab.payload,{tabId:tab.id,reason,skipDraw:true}) === false) throw new Error('Input editor hydration failed.');
        const table = getTable();
        if(!table || table.__destroyed || JSON.stringify(table.getSummarySourceSchema?.() || null)
          !== JSON.stringify(payload.config.inputData || null)) throw new Error('Input editor schema mismatch.');
        // Component hydration may reinitialize its panel geometry. The source
        // change does not own graph size or the input/graph split.
        if(target.layout) layout.applyLayoutState(session.clonePayload(target.layout), {
          tabId:tab.id,reason,resetStyles:true,resetDataset:true,skipSchedule:true
        });
        if(target.tableUi) shared.hot.applyHotUiState(table,target.tableUi,{tabId:tab.id,reason});
        session.persistUserModifiedTabState(tab,{reason});
        shared.workspaceToolbar.refreshInputData(tab);
        component.draw({tabId:tab.id,reason,force:true,renderImpact:'structural'});
        return true;
      };
      // The history engine is synchronous. Schema replacement is one ordinary
      // owner-local command; on failure restore the exact preceding source.
      const transition = (target, rollback, replay = false) => {
        if(!current() || !canReplaceInputSource(tab.id) || shared.hot.getSourceIdentity(tab) !== rollback.identity) return shared.undoManager.BLOCKED;
        try{
          if(!apply(target)) return shared.undoManager.BLOCKED;
          return replay ? true : snapshot();
        }catch(error){
          if(!apply(rollback)) throw new Error('Input transition and rollback both failed.',{cause:error});
          if(!replay) throw error;
          console.error('Input transition replay failed; previous source restored.',error);
          return shared.undoManager.BLOCKED;
        }
      };
      const after = transition(next,before);
      if(after === shared.undoManager.BLOCKED) return false;
      shared.undoManager.record({tabId:tab.id,label:'Change input table',sourceHistory:true,
        undo:()=>transition(before,after,true),redo:()=>transition(after,before,true)});
      return true;
    }

    // A format edit is an owner transaction, not creation of a new tab.
    // Change the role projection, then hydrate the normal component state
    // contract; source-scoped cell history remains attached to its owner.
    function changeSummaryFormat(sourceId, format, policy) {
      return transactSummarySource(sourceId, 'summary-format-edit', 'Change summary input format',
        (before, defaults) => window.Shared.summaryData.createFormatEditPayload(before,format,policy,defaults));
    }

    function loadSummaryExample(sourceId){
      if(session.canLoadExampleForTab(sourceId) === false) return false;
      return transactSummarySource(sourceId, 'summary-example-load', 'Load summary example', (before, defaults) => {
        const shared = window.Shared;
        const example = shared.exampleDatasets.getSummary(before.type,before.config.inputData);
        if(!example) return null;
        const reader = shared.summaryData.createSourceReader(example.schema);
        // A fresh example must not inherit unrelated exclusions, fits or
        // indexed styles. Preserve the graph family and summary display metric.
        const next = shared.summaryData.createIndependentPayload(defaults,example.schema,{
          matrix:example.matrix,rows:reader.categorical?1:example.matrix.length-reader.headerRows,
          ...(before.type==='box'?{graphType:before.config.graphType}:{})
        });
        next.config.summaryDisplay = shared.summaryData.normalizeDisplaySettings(before.config.summaryDisplay,reader.schema.format);
        next.config.notes = {text:shared.notes.fromPlainText(example.notes),open:false};
        return next;
      }, {replaceDimensions:true});
    }

    function transactSummarySource(sourceId, reason, label, build, {replaceDimensions=false}={}){
      const tab = getActiveTab();
      if(isWorkspaceInteractionLocked() || tab?.id !== sourceId || tab.datasetId
        || (tab.prismBinding && tab.prismBinding.retentionOnly !== true)
        || !tab.payload?.config?.inputData) return false;
      const component = window.Components?.[tab.type];
      const shared = window.Shared;
      const generation = workspaceState.documentGeneration;
      const getTable = () => shared.hot.__tabTablePools[tab.type]?.byTab?.[tab.id]?.instance;
      const hot = getTable();
      if(!hot?.getSummarySourceSchema?.()) return false;
      shared.undoManager?.flushPendingTransactions?.(reason,{tabId:tab.id});
      const live = component.getPayload({tabId:tab.id,reason});
      const before = session.clonePayload(live);
      const axisApi = shared.linkedDatasets.sourceAxes;
      const tracksAxes = ['scatter','line'].includes(tab.type);
      if(tracksAxes) before.sourceAxes = axisApi.readIndependent(tab.payload)
        || {version:1,...axisApi.normalize(before.data)};
      let after = build(before,component.createEmptyPayload());
      if(!after) return false;
      if(tracksAxes) after = axisApi.withIndependent(before,after,{kind:'replace'});
      const apply = payload => {
        if(getActiveTab() !== tab || workspaceState.documentGeneration !== generation || isWorkspaceInteractionLocked()
          || tab.datasetId || (tab.prismBinding && tab.prismBinding.retentionOnly !== true)) return shared.undoManager.BLOCKED;
        const table = getTable();
        if(!table?.getSummarySourceSchema?.()) return shared.undoManager.BLOCKED;
        const next = session.clonePayload(payload);
        shared.hot.withPayloadSyncSuppressed(table, () => {
          if(!table.replaceSummarySourceProjection(next.config.inputData,next.data,{replaceDimensions})) throw new Error('Could not project the summary source.');
          session.assignTabPayload(tab,next,{reason,sourceMutation:tracksAxes
            ? {kind:'restore',axes:next.sourceAxes} : null});
          if(component.loadFromPayload(tab.payload,{tabId:tab.id,reason}) === false) throw new Error('Could not apply the summary source.');
        });
        const projected = table.getSummarySourcePayload();
        if(JSON.stringify(projected.schema) !== JSON.stringify(next.config.inputData)) throw new Error('Summary source projection changed unexpectedly.');
        session.persistUserModifiedTabState(tab,{reason});
        shared.workspaceToolbar.refreshInputData(tab);
        component.draw({tabId:tab.id,reason,force:true,renderImpact:'structural'});
        return true;
      };
      try{ if(apply(after) !== true) return false; }
      catch(error){ apply(before); throw error; }
      shared.undoManager.record({tabId:tab.id,label,sourceHistory:true,undo:()=>apply(before),redo:()=>apply(after)});
      return true;
    }

    // Typed source admission participates in the ordinary locked Prism batch.
    // Retain original native provenance independently of writeback authority.
    async function publishNativeSummaryOwner(plan, type, title, importOperation, nativeSource) {
      const source = getActiveTab();
      const canPublish = () => !isDocumentInteractionLocked() && importOperation?.active && !importOperation.aborted
        && workspaceState.prismImportOperation === importOperation && importOperation.tabs === workspaceState.tabs
        && importOperation.documentGeneration === (Number(workspaceState.documentGeneration) || 0);
      if (!source || !canPublish() || !plan?.components?.includes(type)) return null;
      const generation = workspaceState.documentGeneration;
      const component = window.Components?.[type] || await Main.components.loadComponentBundle(type, { reason: 'native-summary-import' });
      if (!canPublish() || getActiveTab() !== source || workspaceState.documentGeneration !== generation) return null;
      const defaults = component?.createEmptyPayload?.();
      if (!defaults || defaults.type !== type) throw new Error('The summary graph component is unavailable.');
      const reader = window.Shared.summaryData.createSourceReader(plan.schema);
      const graph = plan.graph;
      if(graph && graph.component !== type) throw new Error('The selected native summary graph has a different component.');
      const payload = window.Shared.summaryData.createIndependentPayload(defaults, reader.schema, {
        rows: reader.categorical ? 1 : plan.matrix.length - reader.headerRows, matrix: plan.matrix,
        ...(graph && type === 'box' ? { graphType: graph.graphType } : {})
      });
      payload.exclusions = session.clonePayload(plan.exclusions);
      const prismMeta = plan.xCoordinate ? { ...nativeSource?.prismMeta, prismXCoordinate: plan.xCoordinate }
        : nativeSource?.prismMeta;
      if(plan.xCoordinate){
        payload.config.xColumnFormat = window.Shared.columnFormats.fromPrism(plan.xCoordinate);
        if(!payload.config.xColumnFormat) throw new Error('The summary X coordinate format is not supported.');
      }
      if(graph){
        // Only the source-dependent graph admission and display metric are
        // initialized here. All graphical properties use the same component
        // presentation transaction as a raw import, after the typed owner is
        // admitted. Source linkage is prepared separately; no native writeback authority is granted.
        const settings = graph.settings || {};
        if(type === 'box'){
          if(['interleaved', 'separated'].includes(settings.groupLayout)) payload.config.groupLayout = settings.groupLayout;
          if(typeof settings.flipAxes === 'boolean') payload.config.flipAxes = settings.flipAxes;
        }
        payload.config.summaryDisplay = window.Shared.summaryData.normalizeDisplaySettings({
          metric: settings.metric || 'entered', confidenceLevel: 0.95
        }, reader.schema.format);
      }
      const linked = window.Shared.linkedDatasets.isSummaryProjection(plan.sourceTable?.projection);
      if(linked && !nativeSource) throw new Error('Missing native summary source identity.');
      return publishInputOwner(source, payload, graph?.title || title || 'Prism table', 'native-summary-import', {
        ownerOptions: {prismImportName:importOperation.fileName}, importOperation,
        initialPanelVisibility: nativeSource?.initialPanelVisibility || null,
        prepareOwner: linked ? tab => {
          if(!canPublish()) throw new Error('The summary import owner changed.');
          Main.prismDocuments.bindImportedSourceView(nativeSource.file, tab, nativeSource.tableId, plan.sourceTable);
        } : null,
        initializeOwner: async tab => {
          if(!canPublish() || getActiveTab() !== tab || workspaceState.documentGeneration !== generation) throw new Error('The summary import owner changed.');
          if(graph?.presentation){
            const shared = window.Shared;
            const plotOwners = linked && !plan.sourceTable.computed
              ? shared.prismSourceModel.bindSummaryXYPlotOwners({ ...plan.nativeBinding,
                sourceProjection:tab.dataBindings[0].projection },
                shared.datasetPresentation.legendOccurrences.ownerSource(tab),
                graph.presentation.datasetPresentation,reader.schema,plan.sourceTable.sourceColumns)
              : null;
            const receipt = component.applyPrismPresentation?.(graph.presentation, { tabId: tab.id, summarySource: reader.schema, prismMeta, plotOwners });
            if(receipt?.ownerTabId !== tab.id || !receipt.payloadPatch || !window.Shared.componentLifecycle.persistOwnedUserState(type, tab.id, {
              tabId: tab.id, reason: 'native-summary-presentation', origin: 'import', payloadPatch: receipt.payloadPatch
            })) throw new Error('The native graph presentation could not be committed to the summary owner.');
          }
          if((plan.prismAnalyses?.length || graph?.fit) && !component.importIndependentSummaryAnalyses?.(plan, {tabId:tab.id})){
            throw new Error('The native analysis definitions could not be committed to the summary owner.');
          }
          component.draw?.({tabId:tab.id,reason:'native-summary-import',force:true,renderImpact:'layout'});
          if (plan.nativeBinding) {
            const inspected = nativeSource.inspectedResult || {};
            const result = await Main.prismDocuments.bindImportedTab(nativeSource.file, {
              prismTables: inspected.prismTables,
              prismProjectNotes: inspected.prismProjectNotes,
              prismNativeAnalysisDescriptors: inspected.prismNativeAnalysisDescriptors,
              prismDocumentProfile: inspected.prismDocumentProfile,
              prismMeta: { ...prismMeta, sourceFormat: plan.nativeBinding.sourceFormat, component: type },
              prismImportAccepted: true, prismImportOwnerTabId: tab.id,
              prismTableId: plan.nativeBinding.dataSheetId,
              prismTableTitle: title, prismGraphId: plan.nativeBinding.graphId,
              prismSourceBinding: plan.nativeBinding, prismSourceTable: linked ? plan.sourceTable : null,
              prismOriginalStyle: graph?.presentation || null, prismGraphBinaryBytes: plan.nativeGraphBinaryBytes || null,
              prismAnalyses: plan.prismAnalyses || []
            }, {
              ownerToken: Main.prismDocuments.captureImportOwner({ importOwnerTabId: tab.id }),
              sourceContext: window.Shared.tableImport.getPrismFileSourceContext(nativeSource.file)
            });
            if (!canPublish() || getActiveTab() !== tab || result.status === 'cancelled') {
              throw new Error('The summary import owner changed during source retention.');
            }
          }
        }
      });
    }

    function getSessionActionsContext(getExtra = {}) {
      return {
        Shared: window.Shared,
        session,
        workspaceState,
        previews,
        workspaces,
        sessionFileTypes,
        withSessionContext,
        dom,
        hideDuplicatePrompt,
        renderTabs,
        activateTab,
        showGraphSelection,
        ...getExtra
      };
    }


    function handleGraphSelection(type, options = {}) {
      if ((isDocumentInteractionLocked() && options.allowDuringDocumentOperation !== true)
        || (isPrismImportLocked() && options.allowDuringPrismImport !== true)) {
        console.debug('Debug: graph selection blocked during document operation', { type });
        return false;
      }
      let tab = getActiveTab();
      if (!tab) {
        console.warn('handleGraphSelection with no active tab', { type, options });
        return;
      }
      let previousType = tab.type || null;
      let previousTitle = tab.title || '';
      if (tab.isWelcome) {
        const candidateSource = workspaceState.pendingDuplicateSource
          || determineDuplicateSourceCandidate(workspaceState.lastActiveGraphId);
        const newTab = session.createTab({ duplicateSource: candidateSource });
        workspaceState.tabs.push(newTab);
        workspaceState.activeTabId = newTab.id;
        workspaceState.pendingDuplicateSource = candidateSource;
        tab = newTab;
        renderTabs();
        console.debug('Debug: welcome selection spawning tab', {
          newTabId: newTab.id,
          type,
          candidateSource
        });
        session.markSessionDirty('tab-created', { tabId: newTab.id, reason: 'welcome-selection', origin: 'user' });
        previousType = null;
        previousTitle = tab.title || '';
      }
      const priorType = previousType;
      const priorTitle = previousTitle;
      const pendingVariantId = options.variantId && graphVariantLookup.has(options.variantId)
        ? options.variantId
        : null;
      if (priorType && priorType !== type) {
        session.disposeWorkspaceTabResources(tab, {
          reason: 'graph-selection-reset',
          type: priorType
        });
      }
      tab.type = type;
      if (priorType && priorType !== type) session.restoreDerivedPublicationOwner(tab);
      tab.pendingVariantId = pendingVariantId;
      const info = graphTypes.find(item => item.type === type);
      const config = workspaces[type];
      const resolvedTitleBase = info?.label || config?.tabLabel || tab.title;
      const resolvedTitle = typeof session.generateUniqueTabTitle === 'function'
        ? session.generateUniqueTabTitle(resolvedTitleBase, { excludeTabId: tab.id })
        : resolvedTitleBase;
      tab.title = resolvedTitle;
      console.debug('Debug: graph tab title resolved', {
        tabId: tab.id,
        baseTitle: resolvedTitleBase,
        uniqueTitle: resolvedTitle
      });
      tab.isRenaming = false;
      const visibilityState = initialPanelVisibilityState(options.initialPanelVisibility);
      if (visibilityState) tab.uiState = { ...(tab.uiState || {}), ...visibilityState };
      renderTabs();
      console.debug('Debug: graph assigned to tab', { tabId: tab.id, type, variantId: pendingVariantId, reason: options.reason || 'graph-selection' });
      if (priorType !== type) {
        session.markSessionDirty('graph-type-changed', { tabId: tab.id, previousType: priorType, nextType: type, origin: 'user' });
      }
      if (tab.title !== priorTitle) {
        session.markSessionDirty('tab-title-updated', { tabId: tab.id, previousTitle: priorTitle, nextTitle: tab.title, origin: 'user' });
      }
      const sourceId = tab.duplicateSource || workspaceState.pendingDuplicateSource;
      workspaceState.pendingDuplicateSource = null;
      tab.duplicateSource = null;
      const sourceTab = sourceId ? getTabById(sourceId) : null;
      const skipDuplicatePrompt = !!(options.skipDuplicatePrompt || options.forceBlankWorkspace || options.disableDuplicatePrompt);
      const canDuplicate = !skipDuplicatePrompt && Boolean(sourceTab && sourceTab.type === type && sourceTab.payload);
      if (skipDuplicatePrompt && sourceTab) {
        console.debug('Debug: duplicate prompt skipped for graph selection', {
          tabId: tab.id,
          type,
          sourceId,
          reason: options.reason || 'graph-selection',
          skipDuplicatePrompt
        });
      }
      const pendingDuplicatePayload = tab.pendingDuplicatePayload || null;
      const pendingDuplicateLayout = tab.pendingDuplicateLayout || null;
      const pendingDuplicatePanelVisibility = tab.pendingDuplicatePanelVisibility;
      tab.pendingDuplicatePayload = null;
      tab.pendingDuplicateLayout = null;
      tab.pendingDuplicatePanelVisibility = null;
      if (canDuplicate) {
        const sourceForPrompt = (pendingDuplicatePayload && sourceTab?.type === type)
          ? {
              ...sourceTab,
              payload: pendingDuplicatePayload,
              layoutState: pendingDuplicateLayout || sourceTab.layoutState || null,
              uiState: { panelVisibility: pendingDuplicatePanelVisibility }
            }
          : sourceTab;
        showDuplicateDecision({ tab, type, sourceTab: sourceForPrompt, canDuplicate });
        return;
      }
      if (sourceTab) {
        console.debug('Debug: data reuse skipped', {
          tabId: tab.id,
          type,
          sourceType: sourceTab.type,
          hasPayload: !!sourceTab.payload
        });
      }
      const payloadCleared = session.assignTabPayload(tab, null, { reason: 'graph-selection-reset' });
      tab.layoutState = null;
      tab.layoutSignature = null;
      if (payloadCleared) {
        session.markSessionDirty('graph-payload-reset', { tabId: tab.id, previousType: priorType, nextType: type, origin: 'user' });
      }
      return showWorkspaceForTab(tab);
    }

    function delay(ms) {
      return new Promise(resolve => {
        window.setTimeout(resolve, ms);
      });
    }

    function waitForNextPaint() {
      return new Promise(resolve => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(resolve);
        });
      });
    }

    async function invokeWelcomeLoadExample(type, meta = {}) {
      const tabId = String(meta.tabId || '').trim();
      const commands = Main.desktopCommands;
      if (!commands || typeof commands.execute !== 'function') {
        console.warn('welcome load example skipped: command dispatcher unavailable', { type, reason: meta.reason || null });
        return false;
      }
      for (let attempt = 1; attempt <= WELCOME_EXAMPLE_MAX_ATTEMPTS; attempt += 1) {
        const target = getTabById(tabId);
        if (!tabId || !target || target.isWelcome || target.type !== type) {
          console.debug('Debug: welcome load example cancelled after target changed', {
            tabId: tabId || null,
            type
          });
          return false;
        }
        if (attempt === 1 && type !== 'box' && type !== 'scatter'
          && getActiveTab()?.id === target.id) {
          const schemeId = window.Shared?.colorSchemes?.getDefaultSchemeId?.(type) || 'normal';
          window.Shared?.colorSchemes?.applyToActiveTab?.(type, schemeId, {
            reason: 'welcome-prepare-example-default-scheme',
            source: 'welcome-load-example'
          });
        }
        await waitForNextPaint();
        const result = await commands.execute('loadExampleData', {
          origin: 'welcome',
          type,
          tabId,
          reason: meta.reason || 'welcome-load-example',
          attempt
        });
        if (result?.status === 'sent' || result?.status === 'handled') {
          // The component command updates its owner state directly. Synthetic
          // browser input is not part of the trusted global input path, so keep
          // this explicit canonical write at the shared command boundary.
          await waitForNextPaint();
          const targetTab = getTabById(tabId);
          if (targetTab && !targetTab.isWelcome && targetTab.type === type
            && getActiveTab() === targetTab && typeof session.persistActiveTabState === 'function') {
            const acceptedRevision = targetTab.userRevision;
            // Example loading can start an owner-scoped draw/statistics/data-view
            // pipeline. Wait for that component's publication contract before
            // capturing the canonical payload. Each component owns its
            // readiness policy, including background analysis that must not be
            // cancelled by snapshot or recovery capture.
            const workspace = workspaces[type] || Main.components?.registry?.[type] || null;
            if (typeof workspace?.awaitReadyForSnapshot === 'function') {
              await workspace.awaitReadyForSnapshot({
                tab: targetTab,
                tabId: targetTab.id,
                reason: 'welcome-load-example-ready',
                origin: 'user'
              });
            }
            if (getTabById(tabId) !== targetTab || getActiveTab() !== targetTab
              || targetTab.type !== type || targetTab.userRevision !== acceptedRevision) {
              return true;
            }
            // The component command has already authored its data. A later
            // completion is a checkpoint, not a second user mutation. Tab
            // deactivation owns the checkpoint if the user switches away.
            session.persistActiveTabState(targetTab, {
              reason: 'welcome-load-example',
              origin: 'user',
              allowSkipLivePayloadCapture: false
            });
            console.debug('Debug: welcome example canonical state persisted', {
              tabId: targetTab.id,
              type
            });
          }
          console.debug('Debug: welcome load example invoked', { type, attempt });
          return true;
        }
        const retryable = result?.reason === 'button-unavailable'
          || result?.reason === 'component-command-unavailable'
          || result?.reason === 'no-active-graph-tab';
        if (!retryable || attempt === WELCOME_EXAMPLE_MAX_ATTEMPTS) {
          console.warn('welcome load example skipped', { type, attempt, result });
          return false;
        }
        await delay(WELCOME_EXAMPLE_RETRY_DELAY_MS);
      }
      return false;
    }

    const pendingWelcomeLaunches = new WeakSet();
    function isWelcomeLaunchPending(tab = getActiveTab()) {
      return !!tab && pendingWelcomeLaunches.has(tab);
    }

    async function launchWelcomeGraph(type, options = {}) {
      if (!type || !workspaces[type]) {
        console.warn('welcome graph launch skipped: unsupported type', { type, options });
        return;
      }
      const owner = getActiveTab();
      if(!owner || pendingWelcomeLaunches.has(owner)) return null;
      pendingWelcomeLaunches.add(owner);
      try {
        preloadWelcomeGraphType(type, { reason: options.reason || 'welcome-launch' });
        const result = handleGraphSelection(type, {
          variantId: options.variantId || null,
          reason: options.reason || (options.loadExample ? 'welcome-load-example' : 'welcome-new'),
          forceBlankWorkspace: true,
          skipDuplicatePrompt: true,
          disableDuplicatePrompt: true,
          allowDuringPrismImport: options.allowDuringPrismImport === true,
          initialPanelVisibility: options.initialPanelVisibility || null
        });
        const targetTabId = workspaceState.activeTabId;
        if (await result === false) return null;
        if (options.loadExample) {
          await invokeWelcomeLoadExample(type, {
            tabId: targetTabId,
            reason: options.reason || 'welcome-load-example'
          });
        }
        return targetTabId;
      } finally {
        pendingWelcomeLaunches.delete(owner);
      }
    }

    function preloadWelcomeGraphType(type, meta = {}) {
      const componentType = String(type || '').trim();
      if (!componentType || !workspaces[componentType]) return null;
      if (welcomePreloadPromises.has(componentType)) {
        return welcomePreloadPromises.get(componentType);
      }
      const loader = Main.components && typeof Main.components.loadComponentBundle === 'function'
        ? Main.components.loadComponentBundle
        : null;
      if (!loader) return null;
      const promise = Promise.resolve()
        .then(() => loader(componentType, { reason: meta.reason || 'welcome-preload' }))
        .then(component => {
          console.debug('Debug: welcome component bundle preloaded', {
            type: componentType,
            hasComponent: !!component,
            reason: meta.reason || 'welcome-preload'
          });
          return component;
        })
        .catch(err => {
          welcomePreloadPromises.delete(componentType);
          console.debug('Debug: welcome component bundle preload failed', {
            type: componentType,
            reason: meta.reason || 'welcome-preload',
            message: err?.message || String(err)
          });
          return null;
        });
      welcomePreloadPromises.set(componentType, promise);
      return promise;
    }

    function bindWelcomeGraphPreload(element, type, reasonPrefix) {
      if (!element || !type) return;
      const requestPreload = event => {
        preloadWelcomeGraphType(type, { reason: `${reasonPrefix}-${event.type}` });
      };
      element.addEventListener('pointerenter', requestPreload, { passive: true });
      element.addEventListener('pointerdown', requestPreload, { passive: true });
      element.addEventListener('focusin', requestPreload);
    }

    function handleAddTabClick(options = {}) {
      if ((isDocumentInteractionLocked() && options.allowDuringDocumentOperation !== true)
        || (isPrismImportLocked() && options.allowDuringPrismImport !== true)) {
        console.debug('Debug: add tab blocked during document operation');
        return false;
      }
      gallery?.close();
      const current = getActiveTab();
      if (current && !current.isWelcome) {
        persistCompletedOwnerBeforeDeactivation(current, {
          reason: 'add-tab-before-new'
        });
        deactivateWorkspaceForTab(current, 'add-tab-before-new');
      }
      const candidateSource = determineDuplicateSourceCandidate(current?.id);
      const newTab = session.createTab({ duplicateSource: candidateSource });
      if (current && candidateSource && current.id === candidateSource) {
        const cloneFn = session.fastClonePayload || session.clonePayload;
        if (typeof cloneFn === 'function') {
          try {
            newTab.pendingDuplicatePayload = current.payload ? cloneFn.call(session, current.payload) : null;
            newTab.pendingDuplicateLayout = current.layoutState ? cloneFn.call(session, current.layoutState) : null;
            newTab.pendingDuplicatePanelVisibility = session.readPanelVisibility(current);
          } catch (err) {
            console.debug('Debug: add tab pending duplicate snapshot failed', { tabId: current.id, err });
            newTab.pendingDuplicatePayload = null;
            newTab.pendingDuplicateLayout = null;
            newTab.pendingDuplicatePanelVisibility = null;
          }
        }
      }
      workspaceState.tabs.push(newTab);
      workspaceState.activeTabId = newTab.id;
      workspaceState.pendingDuplicateSource = candidateSource;
      renderTabs();
      session.markSessionDirty('tab-created', { tabId: newTab.id, reason: 'add-tab-click', origin: 'user' });
      showGraphSelection({ reason: 'new-tab' });
      console.debug('Debug: add tab invoked', { newTabId: newTab.id, duplicateSource: candidateSource });
    }

    function bindGraphCardActions(card, info) {
      if (!card || !info?.type || card.dataset.welcomeCardHydrated === 'true') {
        return false;
      }
      card.dataset.graphType = info.type;
      bindWelcomeGraphPreload(card, info.type, 'welcome-card');

      const newButton = card.querySelector('[data-welcome-action="new"], .graph-card__action--new');
      if (newButton) {
        newButton.type = 'button';
        newButton.dataset.welcomeAction = 'new';
        newButton.setAttribute('aria-label', `New ${info.label}`);
        newButton.addEventListener('click', event => {
          event.preventDefault();
          console.debug('Debug: welcome new graph requested', { type: info.type });
          void launchWelcomeGraph(info.type, { reason: 'welcome-card-new' });
        });
      }

      const exampleButton = card.querySelector('[data-welcome-action="example"], .graph-card__action--example');
      if (exampleButton) {
        exampleButton.type = 'button';
        exampleButton.dataset.welcomeAction = 'example';
        exampleButton.setAttribute('aria-label', `Load example ${info.label}`);
        exampleButton.addEventListener('click', event => {
          event.preventDefault();
          console.debug('Debug: welcome example graph requested', { type: info.type });
          void launchWelcomeGraph(info.type, { loadExample: true, reason: 'welcome-card-load-example' });
        });
      }

      card.dataset.welcomeCardHydrated = 'true';
      return true;
    }

    function createGraphCard(info) {
      const card = Main.bootstrap.createWelcomeGraphCard(info);
      bindGraphCardActions(card, info);
      return card;
    }


    function createWelcomeExampleCard(info, options = {}) {
      if (!info?.type) {
        return null;
      }
      const compact = options.compact === true;
      const card = Main.bootstrap.createWelcomeExampleCard(info, options);
      bindWelcomeGraphPreload(card, info.type, compact ? 'welcome-popular-example' : 'welcome-example-gallery');
      card.addEventListener('click', event => {
        event.preventDefault();
        closeWelcomeExamplesDialog({ restoreFocus: false, reason: 'launch-example' });
        void launchWelcomeGraph(info.type, {
          loadExample: true,
          reason: compact ? 'welcome-popular-example' : 'welcome-all-examples'
        });
      });
      return card;
    }

    function renderWelcomeExampleCollection(container, items, options = {}) {
      if (!container) {
        return 0;
      }
      container.textContent = '';
      const fragment = document.createDocumentFragment();
      let count = 0;
      items.forEach(info => {
        const card = createWelcomeExampleCard(info, options);
        if (!card) {
          return;
        }
        const item = document.createElement('li');
        item.className = 'welcome-example-item';
        item.appendChild(card);
        fragment.appendChild(item);
        count += 1;
      });
      if (count > 0) {
        container.appendChild(fragment);
      }
      return count;
    }

    function openWelcomeExamplesDialog() {
      const dialog = dom.welcomeExamplesDialog;
      if (!dialog || !dialog.hidden) {
        return false;
      }
      const returnFocus = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : dom.welcomeViewAllExamples || null;
      const opened = window.Shared?.modalLifecycle?.open?.(dialog, {
        initialFocus: '.welcome-dialog__close',
        returnFocus,
        onEscape: () => closeWelcomeExamplesDialog({ reason: 'escape' })
      });
      if (opened !== undefined) return !!opened;
      dialog.hidden = false;
      dialog.setAttribute('aria-hidden', 'false');
      dialog.querySelector('.welcome-dialog__close')?.focus?.();
      return true;
    }

    function closeWelcomeExamplesDialog(options = {}) {
      const dialog = dom.welcomeExamplesDialog;
      if (!dialog) {
        return false;
      }
      const modal = window.Shared?.modalLifecycle;
      if (modal?.isOpen?.(dialog)) {
        return modal.close(dialog, { restoreFocus: options.restoreFocus !== false });
      }
      if (dialog.hidden) return false;
      dialog.hidden = true;
      dialog.setAttribute('aria-hidden', 'true');
      return true;
    }

    function getWelcomeCarouselStep() {
      const list = dom.welcomePopularExamplesList;
      const firstItem = list?.querySelector?.('.welcome-example-item');
      if (!list || !firstItem) {
        return 0;
      }
      const style = getComputedStyle(list);
      const gap = Number.parseFloat(style.columnGap || style.gap) || 0;
      return firstItem.getBoundingClientRect().width + gap;
    }

    function updateWelcomeCarouselControls() {
      const list = dom.welcomePopularExamplesList;
      const previous = dom.welcomePopularExamplesPrev;
      const next = dom.welcomePopularExamplesNext;
      if (!list || !previous || !next) {
        return;
      }
      const maxScrollLeft = Math.max(0, list.scrollWidth - list.clientWidth);
      const tolerance = 1;
      previous.disabled = list.scrollLeft <= tolerance;
      next.disabled = list.scrollLeft >= maxScrollLeft - tolerance;
    }

    function cancelWelcomeCarouselWheelMotion() {
      if (welcomePopularCarouselWheelFrame) {
        cancelAnimationFrame(welcomePopularCarouselWheelFrame);
        welcomePopularCarouselWheelFrame = 0;
      }
      if (welcomePopularCarouselWheelIdleTimer) {
        clearTimeout(welcomePopularCarouselWheelIdleTimer);
        welcomePopularCarouselWheelIdleTimer = 0;
      }
      dom.welcomePopularExamplesList?.classList.remove('is-wheel-scrolling');
    }

    function scrollWelcomeCarousel(direction) {
      const list = dom.welcomePopularExamplesList;
      const step = getWelcomeCarouselStep();
      if (!list || !step || !Number.isFinite(direction)) {
        return;
      }
      cancelWelcomeCarouselWheelMotion();
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth';
      list.scrollBy({ left: direction * step, behavior });
    }

    function normalizeWelcomeCarouselWheelDelta(event, list) {
      const dominantDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        return dominantDelta * 16;
      }
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        return dominantDelta * list.clientWidth;
      }
      return dominantDelta;
    }

    function animateWelcomeCarouselWheel(list) {
      const distance = welcomePopularCarouselWheelTarget - list.scrollLeft;
      if (Math.abs(distance) < 0.5) {
        list.scrollLeft = welcomePopularCarouselWheelTarget;
        welcomePopularCarouselWheelFrame = 0;
        list.classList.remove('is-wheel-scrolling');
        return;
      }
      const nextScrollLeft = list.scrollLeft + distance * 0.24;
      // Firefox exposes element scroll positions as whole pixels. Once the
      // eased step rounds back to the current value, continuing the RAF loop
      // can never reach the target.
      if (Math.abs(nextScrollLeft - list.scrollLeft) < 0.5) {
        list.scrollLeft = welcomePopularCarouselWheelTarget;
        welcomePopularCarouselWheelFrame = 0;
        list.classList.remove('is-wheel-scrolling');
        return;
      }
      list.scrollLeft = nextScrollLeft;
      welcomePopularCarouselWheelFrame = requestAnimationFrame(() => animateWelcomeCarouselWheel(list));
    }

    function settleWelcomeCarouselToCard(list) {
      welcomePopularCarouselWheelIdleTimer = 0;
      const step = getWelcomeCarouselStep();
      const maxScrollLeft = Math.max(0, list.scrollWidth - list.clientWidth);
      const positionForSnap = welcomePopularCarouselWheelFrame
        ? welcomePopularCarouselWheelTarget
        : list.scrollLeft;
      const snappedTarget = step
        ? Math.min(maxScrollLeft, Math.max(0, Math.round(positionForSnap / step) * step))
        : positionForSnap;
      welcomePopularCarouselWheelTarget = snappedTarget;
      if (welcomePopularCarouselWheelFrame) {
        // Let the custom animation continue toward the retargeted card.
        // Sampling the still-intermediate scrollLeft here can snap a short wheel
        // gesture back to its starting card before the animation reaches it.
        return;
      }
      list.classList.remove('is-wheel-scrolling');
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth';
      list.scrollTo({ left: snappedTarget, behavior });
    }

    function ensureWelcomePopularCarouselHandlers() {
      if (welcomePopularCarouselBound) {
        updateWelcomeCarouselControls();
        return;
      }
      const list = dom.welcomePopularExamplesList;
      const previous = dom.welcomePopularExamplesPrev;
      const next = dom.welcomePopularExamplesNext;
      if (!list || !previous || !next) {
        return;
      }

      previous.addEventListener('click', event => {
        event.preventDefault();
        scrollWelcomeCarousel(-1);
      });
      next.addEventListener('click', event => {
        event.preventDefault();
        scrollWelcomeCarousel(1);
      });
      list.addEventListener('scroll', updateWelcomeCarouselControls, { passive: true });
      list.addEventListener('wheel', event => {
        const delta = normalizeWelcomeCarouselWheelDelta(event, list);
        if (!Number.isFinite(delta) || delta === 0) {
          return;
        }
        const maxScrollLeft = Math.max(0, list.scrollWidth - list.clientWidth);
        const currentTarget = welcomePopularCarouselWheelFrame
          ? welcomePopularCarouselWheelTarget
          : list.scrollLeft;
        const nextTarget = Math.min(maxScrollLeft, Math.max(0, currentTarget + delta));
        if (Math.abs(nextTarget - currentTarget) < 0.5) {
          return;
        }

        event.preventDefault();
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        if (reducedMotion) {
          cancelWelcomeCarouselWheelMotion();
          welcomePopularCarouselWheelTarget = nextTarget;
          list.scrollLeft = nextTarget;
          updateWelcomeCarouselControls();
          return;
        }
        list.classList.add('is-wheel-scrolling');
        // Cancel an in-progress arrow or keyboard smooth scroll before
        // starting the owner-managed wheel animation. Two concurrent scroll
        // engines can otherwise keep the settling class alive indefinitely.
        list.scrollTo({ left: list.scrollLeft, behavior: 'auto' });
        welcomePopularCarouselWheelTarget = nextTarget;
        if (!welcomePopularCarouselWheelFrame) {
          welcomePopularCarouselWheelFrame = requestAnimationFrame(() => animateWelcomeCarouselWheel(list));
        }
        if (welcomePopularCarouselWheelIdleTimer) {
          clearTimeout(welcomePopularCarouselWheelIdleTimer);
        }
        welcomePopularCarouselWheelIdleTimer = window.setTimeout(
          () => settleWelcomeCarouselToCard(list),
          110
        );
      }, { passive: false });
      list.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
          return;
        }
        event.preventDefault();
        scrollWelcomeCarousel(event.key === 'ArrowLeft' ? -1 : 1);
      });

      if (typeof ResizeObserver === 'function') {
        welcomePopularCarouselResizeObserver = new ResizeObserver(updateWelcomeCarouselControls);
        welcomePopularCarouselResizeObserver.observe(list);
      } else {
        window.addEventListener('resize', updateWelcomeCarouselControls, { passive: true });
      }
      welcomePopularCarouselBound = true;
      requestAnimationFrame(updateWelcomeCarouselControls);
    }

    function ensureWelcomeExamplesDialogHandlers() {
      if (welcomeExamplesDialogBound) {
        return;
      }
      dom.welcomeViewAllExamples?.addEventListener('click', event => {
        event.preventDefault();
        openWelcomeExamplesDialog();
      });
      dom.welcomeExamplesDialogClose?.addEventListener('click', event => {
        event.preventDefault();
        closeWelcomeExamplesDialog({ reason: 'close-button' });
      });
      dom.welcomeExamplesDialog?.addEventListener('click', event => {
        if (event.target?.hasAttribute?.('data-welcome-dialog-close')) {
          event.preventDefault();
          closeWelcomeExamplesDialog({ reason: 'backdrop' });
        }
      });
      welcomeExamplesDialogBound = true;
    }

    function initializeWelcomeExampleGallery() {
      const allItems = graphTypes.slice();
      const popularItems = allItems;
      if (dom.welcomeViewAllExamples) {
        dom.welcomeViewAllExamples.textContent = `View all ${allItems.length}`;
        dom.welcomeViewAllExamples.setAttribute('aria-label', `View all ${allItems.length} Graphitix examples`);
      }
      renderWelcomeExampleCollection(dom.welcomePopularExamplesList, popularItems, { compact: true });
      renderWelcomeExampleCollection(dom.welcomeAllExamplesList, allItems, { compact: false });
      ensureWelcomePopularCarouselHandlers();
      ensureWelcomeExamplesDialogHandlers();
      console.debug('Debug: welcome example gallery rendered', {
        popular: popularItems.length,
        all: allItems.length
      });
    }

    function createSelectionCards() {
      if (!dom.selectionGrid) return false;
      const existingCards = Array.from(dom.selectionGrid.querySelectorAll('.graph-card[data-graph-type]'));
      const existingByType = new Map(existingCards.map(card => [card.dataset.graphType, card]));
      const fragment = document.createDocumentFragment();
      let created = 0;
      let hydrated = 0;

      graphTypes.forEach(info => {
        const existing = existingByType.get(info.type);
        if (existing) {
          hydrated += bindGraphCardActions(existing, info) ? 1 : 0;
          existingByType.delete(info.type);
          return;
        }
        fragment.appendChild(createGraphCard(info));
        created += 1;
      });

      existingByType.forEach(card => card.remove());
      if (fragment.childNodes.length) {
        dom.selectionGrid.appendChild(fragment);
      }
      console.debug('Debug: selection cards hydrated from canonical graph definitions', {
        total: graphTypes.length,
        preRendered: graphTypes.length - created,
        hydrated,
        created,
        removedStale: existingByType.size
      });
      return true;
    }

    function markWelcomeReady(meta = {}) {
      if (!dom?.welcomeScreen) return;
      dom.welcomeScreen.dataset.welcomeReady = 'true';
      console.debug('Debug: welcome screen ready', { reason: meta.reason || 'unspecified' });
    }

      function syncPickerAria() {
        const combobox = window.Shared?.editableCombobox;
        if (!combobox || !dom.welcomeGraphSearchResults) return;
        const options = combobox.getOptions(dom.welcomeGraphSearchResults, '[data-variant-id]');
        const active = options.find(option => option.dataset.variantId === activeVariantId) || null;
        combobox.setActive(dom.welcomeGraphSearch, options, active, {
          expanded: pickerDropdownOpen,
          activeClass: 'welcome-picker__option--selected',
          scroll: false
        });
      }

      function alignVariantDropdown() {
        const container = dom.welcomeGraphSearchPopup;
        const input = dom.welcomeGraphSearch;
        if (!container || !input) {
          return;
        }
        const tabsDock = document.getElementById('workspaceTabsDock');
        const dockRect = tabsDock?.getBoundingClientRect();
        const viewportBottom = dockRect && dockRect.height > 0
          ? dockRect.top
          : window.innerHeight;
        window.Shared.toolbarOverflow.positionPopup(container, input, {
          placement: 'bottom',
          align: 'start',
          offset: 6,
          matchAnchorWidth: true,
          maxHeight: 340,
          overflowY: 'hidden',
          viewportBottom,
          zIndex: 30
        });
      }

      function setVariantDropdownState(shouldOpen, meta = {}) {
        const picker = dom.welcomePicker;
        if (!picker || pickerDropdownOpen === shouldOpen) {
          return;
        }
        pickerDropdownOpen = !!shouldOpen;
        picker.classList.toggle('welcome-picker--open', pickerDropdownOpen);
        syncPickerAria();
      }

      function openVariantDropdown(meta = {}) {
        if (!normalizedGraphVariants.length) {
          return;
        }
        alignVariantDropdown();
        setVariantDropdownState(true, meta);
      }

      function closeVariantDropdown(meta = {}) {
        setVariantDropdownState(false, meta);
        window.Shared.toolbarOverflow.clearPopup(dom.welcomeGraphSearchPopup);
      }

      function ensurePickerDismissListener() {
        if (pickerDismissListenerBound) {
          return;
        }
        const handleDismiss = event => {
          if (!pickerDropdownOpen) {
            return;
          }
          const isWithinSearch = dom.welcomeGraphSearch?.contains(event.target);
          const isWithinResults = dom.welcomeGraphSearchResults?.contains(event.target);
          if (isWithinSearch || isWithinResults) {
            return;
          }
          closeVariantDropdown({ reason: 'outside-click' });
        };
        document.addEventListener('mousedown', handleDismiss, true);
        document.addEventListener('touchstart', handleDismiss, { passive: true, capture: true });
        pickerDismissListenerBound = true;
      }

      function updateVariantHighlight(container) {
        if (container && container !== dom.welcomeGraphSearchResults) return;
        syncPickerAria();
      }

      function setActiveVariant(variantId) {
        activeVariantId = variantId || null;
        syncPickerAria();
      }

      function setSelectedVariant(variantId, options = {}) {
          const nextId = variantId || null;
          const shouldCloseDropdown = !!nextId && !options.keepDropdown;
          selectedVariantId = nextId;
          const selectedVariant = selectedVariantId ? graphVariantLookup.get(selectedVariantId) : null;
          if (selectedVariant && !options.skipInputUpdate && dom.welcomeGraphSearch) {
            dom.welcomeGraphSearch.value = selectedVariant.label;
          }
        activeVariantId = nextId;
        if (!options.skipHighlight) {
          updateVariantHighlight();
        }
        if (shouldCloseDropdown) {
          closeVariantDropdown({ reason: options.reason || 'selection' });
        }
      }

      function renderVariantResults(list) {
        const container = dom.welcomeGraphSearchResults;
        if (!container) {
          return;
        }
        renderedVariantList = list.slice();
        container.innerHTML = '';
        if (!list.length) {
          const empty = document.createElement('li');
          empty.className = 'welcome-picker__empty';
          empty.setAttribute('role', 'presentation');
          empty.setAttribute('aria-live', 'polite');
          empty.textContent = 'No matches found. Try another search term.';
          container.appendChild(empty);
          setSelectedVariant(null, { skipHighlight: true });
          openVariantDropdown({ reason: 'render-empty' });
          return;
        }
        if (selectedVariantId && !list.some(entry => entry.id === selectedVariantId)) {
          setSelectedVariant(null, { skipHighlight: true });
        }
        const fragment = document.createDocumentFragment();
        list.forEach((variant, index) => {
          const option = document.createElement('li');
          option.className = 'welcome-picker__option';
          option.id = `welcomeGraphOption-${index}`;
          option.dataset.variantId = variant.id;
          option.dataset.graphType = variant.type;
          option.setAttribute('role', 'option');
          option.setAttribute('aria-selected', selectedVariantId === variant.id ? 'true' : 'false');
          bindWelcomeGraphPreload(option, variant.type, 'welcome-picker');

          const line = document.createElement('span');
          line.className = 'welcome-picker__option-line';

          const label = document.createElement('span');
          label.className = 'welcome-picker__option-label';
          label.textContent = variant.label;
          line.appendChild(label);

          if (variant.description) {
            const separator = document.createElement('span');
            separator.className = 'welcome-picker__option-separator';
            separator.textContent = ': ';
            line.appendChild(separator);

            const description = document.createElement('span');
            description.className = 'welcome-picker__option-description';
            description.textContent = variant.description;
            line.appendChild(description);
          }

          option.appendChild(line);
          fragment.appendChild(option);
        });
        container.appendChild(fragment);
        if (!activeVariantId || !list.some(entry => entry.id === activeVariantId)) {
          activeVariantId = selectedVariantId || list[0].id;
        }
        updateVariantHighlight(container);
        if (!selectedVariantId) {
          setSelectedVariant(null, { skipHighlight: true });
        }
        openVariantDropdown({ reason: 'render-list' });
      }

      function filterAndRenderVariants(term) {
        const normalized = (term || '').toLowerCase().trim();
        const tokens = normalized ? normalized.split(/\s+/).filter(Boolean) : [];
        const nextList = tokens.length
          ? normalizedGraphVariants.filter(entry => tokens.every(token => entry.searchText.includes(token)))
          : normalizedGraphVariants;
        renderVariantResults(nextList);
      }

      function handleVariantResultClick(event) {
        const target = event?.target?.closest('[data-variant-id]');
        if (!target) {
          return;
        }
        const variantId = target.dataset.variantId;
        if (!variantId) {
          return;
        }
        event.preventDefault();
        setSelectedVariant(variantId, { reason: 'click-selection' });
        launchVariant(variantId, { reason: 'welcome-picker-click' });
      }

      function handleVariantSearchKeydown(event) {
        if (event.key === 'Escape') {
          setActiveVariant(null);
          closeVariantDropdown({ reason: 'escape' });
          event.stopPropagation();
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (!renderedVariantList.length) return;
          event.preventDefault();
          openVariantDropdown({ reason: 'keyboard-navigation' });
          const step = event.key === 'ArrowDown' ? 1 : -1;
          const combobox = window.Shared?.editableCombobox;
          const options = combobox?.getOptions(dom.welcomeGraphSearchResults, '[data-variant-id]') || [];
          const current = options.find(option => option.dataset.variantId === activeVariantId) || null;
          const next = combobox?.moveActive(options, current, step, { wrap: true });
          setActiveVariant(next?.dataset.variantId || null);
          return;
        }
        if (event.key !== 'Enter') {
          return;
        }
        if (!renderedVariantList.length) {
          return;
        }
        event.preventDefault();
        const nextVariantId = activeVariantId || selectedVariantId || renderedVariantList[0].id;
        setSelectedVariant(nextVariantId, { reason: 'enter-selection' });
        launchVariant(nextVariantId, { reason: 'welcome-picker-enter' });
      }

      function launchVariant(variantId, meta = {}) {
        if (!variantId || !graphVariantLookup.has(variantId)) {
          console.debug('Debug: launchVariant skipped', { variantId, reason: meta.reason });
          return;
        }
        const now = Date.now();
        if (lastWelcomeVariantLaunch
          && lastWelcomeVariantLaunch.variantId === variantId
          && now - lastWelcomeVariantLaunch.time < 500) {
          console.debug('Debug: duplicate welcome variant launch ignored', { variantId, reason: meta.reason });
          return;
        }
        lastWelcomeVariantLaunch = { variantId, time: now };
        const variant = graphVariantLookup.get(variantId);
        closeVariantDropdown({ reason: meta.reason || 'welcome-picker' });
        void launchWelcomeGraph(variant.type, {
          variantId,
          reason: meta.reason || 'welcome-picker'
        });
      }

      function initializeVariantPicker() {
        if (!dom?.welcomeGraphSearchResults) {
          return;
        }
        if (!normalizedGraphVariants.length) {
          if (dom.welcomeGraphSearch) dom.welcomeGraphSearch.disabled = true;
          return;
        }
        ensurePickerDismissListener();
        setSelectedVariant(null, { skipHighlight: true });
        renderVariantResults(normalizedGraphVariants);
        if (dom.welcomeGraphSearch) {
          dom.welcomeGraphSearch.addEventListener('input', event => {
            filterAndRenderVariants(event.target.value || '');
          });
          dom.welcomeGraphSearch.addEventListener('keydown', handleVariantSearchKeydown);
          dom.welcomeGraphSearch.addEventListener('focus', () => openVariantDropdown({ reason: 'focus' }));
          dom.welcomeGraphSearch.addEventListener('click', () => openVariantDropdown({ reason: 'click' }));
        }
        if (dom.welcomeGraphSearchResults) {
          dom.welcomeGraphSearchResults.addEventListener('click', handleVariantResultClick);
        }
        closeVariantDropdown({ reason: 'init' });
      }

    function initializeWorkspace(callbacks = {}) {
      createSelectionCards();
      initializeWelcomeExampleGallery();
      initializeVariantPicker();
      markWelcomeReady({ reason: 'initial-welcome-render' });
      const welcomeTab = session.createTab({ title: 'Welcome', isWelcome: true, allowClose: false });
      workspaceState.tabs.push(welcomeTab);
      workspaceState.activeTabId = welcomeTab.id;
      renderTabs();
      showGraphSelection({ reason: 'initial' });
      if (dom.tabsList) {
        dom.tabsList.addEventListener('dragover', handleTabListDragOver);
        dom.tabsList.addEventListener('drop', handleTabListDrop);
        dom.tabsList.addEventListener('dragleave', handleTabListDragLeave);
      }
      if (dom.addTabBtn) {
        dom.addTabBtn.addEventListener('click', handleAddTabClick);
      }
      if (dom.sessionSaveBtn && typeof callbacks.onSessionSaveClick === 'function') {
        dom.sessionSaveBtn.addEventListener('click', callbacks.onSessionSaveClick);
      }
      if (dom.matchStylesBtn && typeof callbacks.onMatchStylesClick === 'function') {
        dom.matchStylesBtn.addEventListener('click', callbacks.onMatchStylesClick);
      }
      if (dom.sessionLoadBtn && typeof callbacks.onSessionLoadClick === 'function') {
        dom.sessionLoadBtn.addEventListener('click', callbacks.onSessionLoadClick);
      }
      if (dom.sessionFileInput && typeof callbacks.onSessionInputChange === 'function') {
        dom.sessionFileInput.addEventListener('change', callbacks.onSessionInputChange);
      }
      if (dom.welcomeGraphInput && typeof callbacks.onWelcomeGraphInputChange === 'function') {
        dom.welcomeGraphInput.addEventListener('change', callbacks.onWelcomeGraphInputChange);
      }
      bindUnsavedPromptHandlers();
      console.debug('Debug: workspace UI initialized via Main.tabs', { welcomeTabId: welcomeTab.id });
      return welcomeTab;
    }

    Object.assign(namespace, {
      isGraphInteractionAvailable: target => gallery?.isGraphInteractionAvailable(target) !== false,
      createIndependentInputTab,
      canCreateComputedSummaryTab,
      createComputedSummaryTab,
      canCreateComputedRawTab,
      createComputedRawTab,
      canCreateGroupedReductionTab,
      createGroupedReductionTab,
      canReplaceInputSource,
      changeInputMode,
      changeSummaryFormat,
      loadSummaryExample,
      publishNativeSummaryOwner,
      publishNativeGroupedReductionOwner,
      renderTabs,
      beginRenameTab,
      commitTabRename,
      cancelTabRename,
      activateTab,
      closeTab,
      getActiveTab,
      determineDuplicateSourceCandidate,
      handleAddTabClick,
      handleGraphSelection,
      launchWelcomeGraph,
      isWelcomeLaunchPending,
      hideDuplicatePrompt,
      showGraphSelection,
      showWorkspaceForTab,
      initializeWorkspace,
      getSessionActionsContext
    });
    console.debug('Debug: Main.tabs helpers attached', {
      exposed: ['renderTabs', 'beginRenameTab', 'commitTabRename', 'cancelTabRename', 'activateTab', 'closeTab', 'getActiveTab', 'determineDuplicateSourceCandidate', 'handleAddTabClick', 'handleGraphSelection', 'launchWelcomeGraph', 'hideDuplicatePrompt', 'showGraphSelection', 'showWorkspaceForTab', 'initializeWorkspace']
    });

    return {
      isGraphInteractionAvailable: namespace.isGraphInteractionAvailable,
      renderTabs,
      beginRenameTab,
      commitTabRename,
      cancelTabRename,
      activateTab,
      closeTab,
      getActiveTab,
      determineDuplicateSourceCandidate,
      handleAddTabClick,
      handleGraphSelection,
      launchWelcomeGraph,
      hideDuplicatePrompt,
      showGraphSelection,
      showWorkspaceForTab,
      createSelectionCards,
      initializeWorkspace,
      getSessionActionsContext
    };
  };
})();
