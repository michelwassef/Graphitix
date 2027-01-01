(function() {
  "use strict";

  const Main = window.Main = window.Main || {};
  const namespace = Main.tabDrag = Main.tabDrag || {};
  const isDocumentInteractionLocked = workspaceState => (workspaceState?.documentOperation?.active === true || workspaceState?.prismImportOperation?.active === true);
  const debug = (...args) => {
    if (window.Shared?.isDebugEnabled?.()) {
      console.debug(...args);
    }
  };

  namespace.applyTabDragClasses = function applyTabDragClasses(context) {
    const { dom, workspaceState } = context || {};
    if (!dom?.tabsList || !workspaceState) {
      return;
    }
    const draggingId = workspaceState.draggingTabId;
    const overId = workspaceState.dragOverTabId;
    const insertBefore = workspaceState.dragInsertBefore;
    dom.tabsList.querySelectorAll('.workspace-tab').forEach(btn => {
      const tabId = btn.dataset.tabId;
      btn.classList.toggle('is-dragging', tabId === draggingId);
      btn.classList.toggle('is-drag-over-before', tabId === overId && insertBefore);
      btn.classList.toggle('is-drag-over-after', tabId === overId && !insertBefore);
    });
    dom.tabsList.classList.toggle('is-drag-active', !!draggingId);
    dom.tabsList.classList.toggle('is-drag-over-end', !!draggingId && !overId);
  };

  namespace.updateTabDragHover = function updateTabDragHover(context, targetTabId, insertBefore, meta = {}) {
    const { workspaceState } = context || {};
    if (!workspaceState) return;
    if (workspaceState.dragOverTabId === targetTabId && workspaceState.dragInsertBefore === insertBefore) {
      return;
    }
    workspaceState.dragOverTabId = targetTabId;
    workspaceState.dragInsertBefore = insertBefore;
    namespace.applyTabDragClasses(context);
    debug('Debug: workspace tab drag hover updated', {
      targetTabId: targetTabId || null,
      insertBefore,
      reason: meta.reason || 'unspecified'
    });
  };

  namespace.resetTabDragState = function resetTabDragState(context, reason) {
    const { workspaceState } = context || {};
    if (!workspaceState) return;
    const hadDrag = !!(workspaceState.draggingTabId || workspaceState.dragOverTabId);
    const snapshot = hadDrag ? {
      draggingTabId: workspaceState.draggingTabId,
      dragOverTabId: workspaceState.dragOverTabId,
      dragInsertBefore: workspaceState.dragInsertBefore,
      dragStartIndex: workspaceState.dragStartIndex
    } : null;
    workspaceState.draggingTabId = null;
    workspaceState.dragStartIndex = null;
    workspaceState.dragOverTabId = null;
    workspaceState.dragInsertBefore = true;
    namespace.applyTabDragClasses(context);
    if (hadDrag) {
      debug('Debug: workspace tab drag state reset', {
        ...(snapshot || {}),
        reason: reason || 'unspecified'
      });
    }
  };

  namespace.moveWorkspaceTab = function moveWorkspaceTab(context, tabId, targetIndex) {
    const tabs = context?.workspaceState?.tabs;
    if (!Array.isArray(tabs) || isDocumentInteractionLocked(context.workspaceState))
      return { moved: false, fromIndex: -1, toIndex: -1 };
    const fromIndex = tabs.findIndex(item => item.id === tabId);
    if (fromIndex < 0 || tabs[fromIndex].isWelcome) return { moved: false, fromIndex, toIndex: fromIndex };
    const groupId = tabs[fromIndex].linkGroupId;
    const members = groupId ? tabs.filter(tab => tab.linkGroupId === groupId) : [tabs[fromIndex]];
    const first = tabs.indexOf(members[0]);
    const last = tabs.indexOf(members[members.length - 1]);
    if (last - first + 1 !== members.length) throw new Error('Linked tab group is not contiguous.');
    const desired = Math.max(1, Math.min(tabs.length, Number.isFinite(targetIndex) ? targetIndex : tabs.length));
    if (desired >= first && desired <= last + 1) return { moved: false, fromIndex, toIndex: first };
    // Do not insert inside another linked group: snap to its closest edge.
    let insert = desired;
    if (insert > 0 && insert < tabs.length) {
      const before = tabs[insert - 1], after = tabs[insert];
      if (before?.linkGroupId && before.linkGroupId === after?.linkGroupId) {
        insert = desired < first ? tabs.findIndex(tab => tab.linkGroupId === after.linkGroupId)
          : tabs.reduce((i, tab, j) => tab.linkGroupId === before.linkGroupId ? j + 1 : i, insert);
      }
    }
    const block = tabs.splice(first, members.length);
    const finalIndex = insert > last ? insert - members.length : insert;
    tabs.splice(finalIndex, 0, ...block);
    const moved = finalIndex !== first;
    return { moved, fromIndex: first, toIndex: finalIndex };
  };

  function recordWorkspaceTabMove(context, moveResult, reason) {
    const { workspaceState, markSessionDirty } = context || {};
    if (!moveResult?.moved || !workspaceState?.tabs) {
      return false;
    }
    const order = workspaceState.tabs.map(item => item.id);
    markSessionDirty?.('tabs-reordered', {
      reason,
      fromIndex: moveResult.fromIndex,
      toIndex: moveResult.toIndex,
      order
    });
    debug('Debug: workspace tabs reordered', {
      reason,
      fromIndex: moveResult.fromIndex,
      toIndex: moveResult.toIndex,
      order
    });
    return true;
  }

  namespace.handleTabKeyboardReorder = function handleTabKeyboardReorder(context, event, tab) {
    const { workspaceState, renderTabs } = context || {};
    const isReorderShortcut = event?.shiftKey
      && (event.ctrlKey || event.metaKey)
      && (event.key === 'ArrowLeft' || event.key === 'ArrowRight');
    if (!isReorderShortcut) {
      return false;
    }
    if (!workspaceState || !tab || tab.isRenaming || isDocumentInteractionLocked(workspaceState)) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();
    const fromIndex = workspaceState.tabs.findIndex(item => item.id === tab.id);
    if (fromIndex < 0) {
      return true;
    }
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    const groupId = tab.linkGroupId;
    const groupIndices = groupId ? workspaceState.tabs.map((item, index) =>
      item.linkGroupId === groupId ? index : -1).filter(index => index >= 0) : [fromIndex];
    const targetIndex = direction < 0
      ? Math.max(1, groupIndices[0] - 1)
      : Math.min(workspaceState.tabs.length, groupIndices[groupIndices.length - 1] + 2);
    const moveResult = namespace.moveWorkspaceTab(context, tab.id, targetIndex);
    if (moveResult.moved) {
      renderTabs?.();
      recordWorkspaceTabMove(context, moveResult, direction < 0 ? 'keyboard-move-left' : 'keyboard-move-right');
    }
    return true;
  };

  namespace.handleTabDragStart = function handleTabDragStart(context, event, tab) {
    const { workspaceState } = context || {};
    if (!workspaceState || !tab || tab.isRenaming || isDocumentInteractionLocked(workspaceState)) {
      if (!tab) {
        debug('Debug: tab drag start skipped', { reason: 'missing-tab' });
      }
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      return;
    }
    const startIndex = workspaceState.tabs.indexOf(tab);
    workspaceState.draggingTabId = tab.id;
    workspaceState.dragStartIndex = startIndex;
    workspaceState.dragOverTabId = null;
    workspaceState.dragInsertBefore = true;
    if (event?.dataTransfer) {
      try {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', tab.id);
      } catch (transferErr) {
        debug('Debug: tab drag dataTransfer setData failed', { error: transferErr?.message || transferErr });
      }
    }
    namespace.applyTabDragClasses(context);
    debug('Debug: workspace tab drag started', {
      tabId: tab.id,
      startIndex
    });
  };

  namespace.handleTabDragEnd = function handleTabDragEnd(context, event, tab) {
    if (event?.dataTransfer) {
      try {
        event.dataTransfer.dropEffect = 'none';
      } catch (transferErr) {
        debug('Debug: tab drag end dropEffect clear failed', { error: transferErr?.message || transferErr });
      }
    }
    namespace.resetTabDragState(context, 'dragend');
    if (tab) {
      debug('Debug: workspace tab drag ended', { tabId: tab.id });
    }
  };

  namespace.handleTabDragOver = function handleTabDragOver(context, event, tab) {
    const { workspaceState } = context || {};
    if (!workspaceState?.draggingTabId) {
      return;
    }
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    if (!tab) {
      return;
    }
    const rect = event?.currentTarget?.getBoundingClientRect?.();
    let insertBefore = true;
    if (rect && typeof rect.width === 'number') {
      const midpoint = rect.left + (rect.width / 2);
      const clientX = typeof event?.clientX === 'number' ? event.clientX : midpoint;
      insertBefore = clientX <= midpoint;
    }
    namespace.updateTabDragHover(context, tab.id, insertBefore, { reason: 'dragover' });
  };

  namespace.handleTabDragLeave = function handleTabDragLeave(context, event, tab) {
    const { workspaceState } = context || {};
    if (!workspaceState?.draggingTabId || !tab) {
      return;
    }
    const related = event?.relatedTarget || null;
    const currentTarget = event?.currentTarget || null;
    if (currentTarget && related && currentTarget.contains(related)) {
      return;
    }
    if (workspaceState.dragOverTabId === tab.id) {
      namespace.updateTabDragHover(context, null, false, { reason: 'dragleave' });
    }
  };

  namespace.handleTabDrop = function handleTabDrop(context, event, tab) {
    const { workspaceState, renderTabs } = context || {};
    if (!workspaceState?.draggingTabId || !tab) {
      return;
    }
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    if (event && typeof event.stopPropagation === 'function') {
      event.stopPropagation();
    }
    const rect = event?.currentTarget?.getBoundingClientRect?.();
    let insertBefore = true;
    if (rect && typeof rect.width === 'number') {
      const midpoint = rect.left + (rect.width / 2);
      const clientX = typeof event?.clientX === 'number' ? event.clientX : midpoint;
      insertBefore = clientX <= midpoint;
    }
    // A collapsed group has only two drop edges, regardless of its selected member.
    const tabs = workspaceState.tabs;
    const targetIndex = tab.linkGroupId
      ? (insertBefore ? tabs.findIndex(item => item.linkGroupId === tab.linkGroupId)
        : tabs.findLastIndex(item => item.linkGroupId === tab.linkGroupId))
      : tabs.indexOf(tab);
    const desiredIndex = insertBefore ? targetIndex : targetIndex + 1;
    const moveResult = namespace.moveWorkspaceTab(context, workspaceState.draggingTabId, desiredIndex);
    const dropReason = insertBefore ? 'drop-before' : 'drop-after';
    namespace.resetTabDragState(context, dropReason);
    renderTabs?.();
    if (!recordWorkspaceTabMove(context, moveResult, dropReason)) {
      debug('Debug: workspace tab drop without movement', {
        reason: dropReason,
        fromIndex: moveResult.fromIndex,
        targetIndex
      });
    }
  };

  namespace.handleTabListDragOver = function handleTabListDragOver(context, event) {
    const { workspaceState, dom } = context || {};
    if (!workspaceState?.draggingTabId || !dom?.tabsList) {
      return;
    }
    if (event?.currentTarget !== dom.tabsList || event.target !== dom.tabsList) {
      return;
    }
    if (typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    namespace.updateTabDragHover(context, null, false, { reason: 'list-dragover' });
  };

  namespace.handleTabListDrop = function handleTabListDrop(context, event) {
    const { workspaceState, dom, renderTabs } = context || {};
    if (!workspaceState?.draggingTabId || !dom?.tabsList) {
      return;
    }
    if (event?.currentTarget !== dom.tabsList || event.target !== dom.tabsList) {
      return;
    }
    if (typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    const moveResult = namespace.moveWorkspaceTab(context, workspaceState.draggingTabId, workspaceState.tabs.length);
    namespace.resetTabDragState(context, 'drop-end');
    renderTabs?.();
    if (!recordWorkspaceTabMove(context, moveResult, 'drop-end')) {
      debug('Debug: workspace tab drop end without movement', {
        reason: 'drop-end',
        fromIndex: moveResult.fromIndex
      });
    }
  };

  namespace.handleTabListDragLeave = function handleTabListDragLeave(context, event) {
    const { workspaceState, dom } = context || {};
    if (!workspaceState?.draggingTabId || !dom?.tabsList) {
      return;
    }
    if (event?.currentTarget !== dom.tabsList) {
      return;
    }
    const related = event?.relatedTarget || null;
    if (related && dom.tabsList.contains(related)) {
      return;
    }
    namespace.updateTabDragHover(context, null, false, { reason: 'list-dragleave' });
  };

  debug('Debug: tabDrag.js wiring complete', { exports: Object.keys(namespace) });
})();
