(function () {
  'use strict';
  const Main = window.Main = window.Main || {};
  const namespace = Main.tabs = Main.tabs || {};

  namespace.paintTabPreview = function paintTabPreview(previews, preview, presentation) {
    preview.replaceChildren();
    if (presentation.status === 'hidden') return;
    if (presentation.markup) {
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      const source = previews.galleryImageSource(presentation.markup);
      if (source) {
        image.src = source;
        image.addEventListener('error', () => {
          if (image.parentElement === preview) preview.replaceChildren('Preview unavailable');
        }, { once: true });
        preview.append(image);
        if (presentation.status === 'saved') {
          const status = document.createElement('span');
          status.className = 'workspace-gallery__saved-preview';
          status.textContent = 'Saved preview';
          status.title = 'The saved image has not been verified against the current graph.';
          preview.append(status);
        }
        return;
      }
      preview.append('Preview unavailable');
    } else {
      const message = document.createElement('span');
      message.className = 'workspace-gallery__placeholder';
      message.textContent = presentation.status === 'pending' ? 'Preparing preview…'
        : presentation.status === 'stale' ? 'Preview needs refresh' : 'Preview unavailable';
      preview.append(message);
    }
  };

  // A gallery is a document presentation, never a workspace owner.
  namespace.createGallery = function createGallery({ workspaceState, previews, getActiveTab, activateTab, isInteractionLocked }) {
    const trigger = document.getElementById('workspaceGalleryButton');
    const panel = document.getElementById('workspaceGallery');
    const main = document.getElementById('workspaceMain');
    if (!trigger || !panel || !main) return null;

    const search = panel.querySelector('[data-gallery-search]');
    const grid = panel.querySelector('[data-gallery-grid]');
    const count = panel.querySelector('[data-gallery-count]');
    const empty = panel.querySelector('[data-gallery-empty]');
    const expand = panel.querySelector('[data-gallery-expand]');
    const dismiss = panel.querySelector('[data-gallery-dismiss]');
    const fileHeader = panel.querySelector('[data-gallery-file-header]');
    const workspaceRoots = Array.from(main.children).filter(node => node !== panel
      && (node.id === 'workspacePages' || node.id === 'welcomeScreen'));
    const cards = new Map();
    const cardOwners = new WeakMap();
    let mode = 'closed';
    let documentGeneration;
    let owner;
    let previousInert = [];
    let frame = null;

    const graphTabs = () => workspaceState.tabs.filter(tab => tab.type && !tab.isWelcome);
    const isExpanded = () => mode === 'expanded';
    const isGraphInteractionAvailable = target => mode !== 'expanded'
      && !(mode === 'compact' && target && (panel.contains(target) || trigger.contains(target)));

    // Only missing/outdated thumbnails near the viewport request recovery.
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const card = cards.get(cardOwners.get(entry.target));
        if (mode !== 'closed' && card?.button === entry.target && documentGeneration === workspaceState.documentGeneration
          && workspaceState.tabs.includes(card.tab) && !isInteractionLocked()) {
          previews.refreshGalleryPreview(card.tab);
        }
      }
    }, { root: panel.querySelector('.workspace-gallery__scroll'), rootMargin: '100px' });

    function cancelRefresh() {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
    }

    function close({ restoreFocus = false } = {}) {
      if (mode === 'closed') return false;
      cancelRefresh();
      for (const [root, inert] of previousInert) root.inert = inert;
      previousInert = [];
      panel.hidden = true;
      panel.dataset.mode = 'compact';
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.classList.remove('is-gallery-open');
      observer.disconnect();
      cards.clear();
      grid.replaceChildren();
      search.value = '';
      panel.querySelector('.workspace-gallery__scroll').scrollTop = 0;
      owner = null;
      mode = 'closed';
      if (restoreFocus && !trigger.disabled) trigger.focus({ preventScroll: true });
      return true;
    }

    function createCard(tab) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'workspace-gallery__card';
      button.dataset.galleryTabId = tab.id;
      cardOwners.set(button, tab);
      const preview = document.createElement('span');
      preview.className = 'workspace-gallery__thumbnail';
      const label = document.createElement('span');
      label.className = 'workspace-gallery__label';
      button.append(preview, label);
      button.addEventListener('click', () => {
        if (isInteractionLocked() || !workspaceState.tabs.includes(tab)
          || documentGeneration !== workspaceState.documentGeneration) return;
        select(tab.id);
      });
      return { button, preview, label, tab, presentation: null };
    }

    function updateCard(card) {
      const { tab, button, label, preview } = card;
      label.textContent = tab.title || 'Untitled graph';
      button.title = label.textContent;
      button.classList.toggle('is-current', tab === owner);
      if (tab === owner) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
      const presentation = previews.getGalleryPreview(tab);
      if (card.presentation?.markup === presentation.markup
        && card.presentation?.status === presentation.status) return;
      card.presentation = presentation;
      namespace.paintTabPreview(previews, preview, presentation);
      if (presentation.status === 'hidden') button.dataset.previewState = 'hidden';
      else delete button.dataset.previewState;
    }

    function render() {
      const tabs = graphTabs();
      const query = search.value.trim().toLocaleLowerCase();
      const matches = tabs.filter(tab => (tab.title || '').toLocaleLowerCase().includes(query));
      const retained = new Set(matches);
      for (const [tab, card] of cards) {
        if (!retained.has(tab)) {
          observer.unobserve(card.button);
          card.button.remove();
          cards.delete(tab);
        }
      }
      let next = grid.firstElementChild;
      for (const tab of matches) {
        let card = cards.get(tab);
        if (!card) {
          card = createCard(tab);
          cards.set(tab, card);
          observer.observe(card.button);
        }
        updateCard(card);
        if (card.button !== next) grid.insertBefore(card.button, next);
        next = card.button.nextElementSibling;
      }
      count.textContent = query ? `${matches.length} of ${tabs.length} graphs`
        : `${tabs.length} ${tabs.length === 1 ? 'graph' : 'graphs'}`;
      empty.hidden = matches.length > 0;
      empty.textContent = tabs.length ? 'No matching graphs.' : 'No graphs in this file.';
    }

    function sync() {
      const locked = isInteractionLocked();
      trigger.disabled = locked || graphTabs().length === 0;
      if (mode === 'closed') return;
      if (trigger.disabled || documentGeneration !== workspaceState.documentGeneration
        || owner !== getActiveTab()) {
        close();
        return;
      }
      // Coalesce preview publications and tab mutations into a single UI update.
      if (frame === null) {
        frame = window.requestAnimationFrame(() => {
          frame = null;
          if (mode !== 'closed') render();
        });
      }
    }

    function open() {
      if (trigger.disabled || isInteractionLocked()) return;
      documentGeneration = workspaceState.documentGeneration;
      owner = getActiveTab();
      previews.hideTabPreviewTooltip('gallery-open');
      previews.refreshGalleryPreview(owner);
      mode = 'compact';
      panel.dataset.mode = mode;
      panel.setAttribute('role', 'dialog');
      trigger.setAttribute('aria-haspopup', 'dialog');
      fileHeader.hidden = true;
      expand.hidden = false;
      dismiss.textContent = 'Close';
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      trigger.classList.add('is-gallery-open');
      render();
      search.focus({ preventScroll: true });
    }

    function expandGallery() {
      if (mode !== 'compact' || isInteractionLocked()) return;
      mode = 'expanded';
      panel.dataset.mode = mode;
      panel.setAttribute('role', 'region');
      trigger.removeAttribute('aria-haspopup');
      // Keep the live owner measurable but remove it from visual and keyboard
      // presentation. Never deactivate, reparent or resize a component root.
      previousInert = workspaceRoots.map(root => [root, root.inert]);
      for (const [root] of previousInert) root.inert = true;
      fileHeader.hidden = false;
      expand.hidden = true;
      dismiss.textContent = 'Back to graph';
      Main.documentState?.syncTitle({ reason: 'gallery-expanded' });
      search.focus({ preventScroll: true });
    }

    function select(tabId) {
      const current = getActiveTab();
      close();
      if (current?.id !== tabId) activateTab(tabId, { reason: 'gallery-select' });
      const tabButton = Array.from(document.querySelectorAll('#workspaceTabsList [role="tab"]'))
        .find(button => button.dataset.tabId === tabId);
      tabButton?.focus({ preventScroll: true });
    }

    trigger.addEventListener('click', () => {
      if (mode === 'closed') open();
      else close({ restoreFocus: true });
    });
    search.addEventListener('input', render);
    expand.addEventListener('click', expandGallery);
    dismiss.addEventListener('click', () => close({ restoreFocus: true }));
    document.addEventListener('pointerdown', event => {
      if (mode === 'compact' && !panel.contains(event.target) && !trigger.contains(event.target)) close();
    });
    document.addEventListener('focusin', event => {
      if (mode === 'compact' && !panel.contains(event.target) && !trigger.contains(event.target)) close();
    });
    document.addEventListener('keydown', event => {
      if (mode !== 'closed' && event.key === 'Escape'
        && (panel.contains(event.target) || trigger.contains(event.target))) {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      }
    });
    previews.subscribePreviewChanges(sync);
    sync();
    return { close, sync, isExpanded, isGraphInteractionAvailable };
  };
})();
