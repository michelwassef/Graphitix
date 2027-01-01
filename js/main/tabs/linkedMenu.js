(function () {
  'use strict';
  const Main = window.Main = window.Main || {};
  const namespace = Main.tabs = Main.tabs || {};

  function createMemberButton(tab, selected, original) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'linked-menu__member';
    row.dataset.tabId = tab.id;
    row.setAttribute('role', 'menuitemradio');
    row.setAttribute('aria-checked', String(tab === selected));
    row.tabIndex = -1;
    const name = document.createElement('span');
    name.className = 'linked-menu__name';
    name.textContent = tab.title || 'Untitled graph';
    row.append(name);
    if (tab === original) {
      const badge = document.createElement('small');
      badge.textContent = 'Original';
      row.append(badge);
    }
    return row;
  }

  function mountMenu(anchor, panel, side, cards) {
    const rect = anchor.getBoundingClientRect();
    panel.style.bottom = (innerHeight - rect.top) + 'px';
    panel.style.maxHeight = (rect.top - 8) + 'px';
    document.body.append(panel, side);
    // Keep space beside the list even when the anchor is centered on a small screen.
    const lastLeft = innerWidth - panel.offsetWidth - 8;
    const left = Math.max(8, Math.min(rect.left, lastLeft));
    const dockToEdge = !cards && Math.max(left, innerWidth - left - panel.offsetWidth) < 200;
    panel.style.left = (dockToEdge ? (left < lastLeft / 2 ? 8 : lastLeft) : left) + 'px';
    return rect.top;
  }

  function positionPreview(panel, row, side, bottom) {
    const box = panel.getBoundingClientRect();
    const right = innerWidth - box.right >= box.left;
    const room = (right ? innerWidth - box.right : box.left) - 12;
    side.hidden = false;
    side.style.width = Math.min(320, room) + 'px';
    const bounds = row.getBoundingClientRect();
    side.style.left = (right ? box.right + 4 : box.left - side.offsetWidth - 4) + 'px';
    side.style.top = Math.max(8, Math.min(bounds.top + (bounds.height - side.offsetHeight) / 2,
      bottom - side.offsetHeight)) + 'px';
  }

  namespace.createLinkedMenu = function createLinkedMenu({
    workspaceState, previews, activateTab, isInteractionLocked, beginRenameTab, openMemberMenu, isGalleryExpanded
  }) {
    let current = null;
    let timer;

    function close(restoreFocus = false) {
      clearTimeout(timer);
      if (!current) return;
      const { anchor, panel, side, events, observer, unsubscribe } = current;
      current = null;
      events.abort();
      observer.disconnect();
      unsubscribe();
      panel.remove();
      side.remove();
      anchor.setAttribute('aria-expanded', 'false');
      anchor.removeAttribute('aria-owns');
      if (restoreFocus) anchor.focus({ preventScroll: true });
    }

    function delayClose() {
      clearTimeout(timer);
      if (current?.cards) timer = setTimeout(close, 180);
    }

    function bind(anchor, members, selected) {
      anchor.addEventListener('mouseenter', () => {
        if (current && !current.cards) return;
        clearTimeout(timer);
        if (current?.anchor === anchor) return;
        close();
        if (anchor.classList.contains('is-active') || isGalleryExpanded()) return;
        timer = setTimeout(() => open(anchor, members, selected, true), 300);
      });
      anchor.addEventListener('mouseleave', delayClose);
      anchor.addEventListener('dragstart', () => close());
      anchor.addEventListener('contextmenu', () => close());
      anchor.addEventListener('keydown', event => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) close();
      });
    }

    function toggle(anchor, members, selected) {
      if (current?.anchor === anchor && !current.cards) close(true);
      else open(anchor, members, selected, false);
    }

    function open(anchor, members, selected, cards) {
      close();
      if (!anchor.isConnected || isInteractionLocked() || workspaceState.draggingTabId
        || selected.isRenaming || anchor.getAttribute('aria-expanded') === 'true') return;
      previews.hideTabPreviewTooltip('linked-menu');
      const events = new AbortController();
      const { signal } = events;
      const panel = document.createElement('div');
      panel.className = 'linked-menu' + (cards ? ' linked-menu--cards' : '');
      panel.id = 'workspaceLinkedMenu';
      panel.setAttribute('role', 'menu');
      panel.setAttribute('aria-label', 'Linked tabs');
      anchor.setAttribute('aria-expanded', 'true');
      anchor.setAttribute('aria-owns', panel.id);
      const side = document.createElement('div');
      side.className = 'linked-menu__side';
      side.setAttribute('aria-hidden', 'true');
      side.hidden = true;
      const bottom = mountMenu(anchor, panel, side, cards);

      const thumbnails = new Map();
      function paint(tab) {
        const thumbnail = thumbnails.get(tab);
        if (!thumbnail) return;
        const presentation = previews.getGalleryPreview(tab);
        if (presentation.status === 'hidden') thumbnail.textContent = 'Graph hidden';
        else namespace.paintTabPreview(previews, thumbnail, presentation);
      }
      const owners = new WeakMap();
      const observer = new IntersectionObserver(entries => {
        if (signal.aborted || isInteractionLocked()) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          const tab = owners.get(entry.target);
          paint(tab);
          previews.refreshGalleryPreview(tab);
        }
      }, { root: panel, rootMargin: '100px' });
      current = { anchor, panel, side, events, cards, observer, unsubscribe: previews.subscribePreviewChanges(paint) };

      function showSide(row, tab) {
        if (!thumbnails.has(tab)) {
          thumbnails.clear();
          thumbnails.set(tab, side);
          paint(tab);
          previews.refreshGalleryPreview(tab);
        }
        positionPreview(panel, row, side, bottom);
      }

      let chosen;
      for (const tab of [...members].reverse()) {
        const row = createMemberButton(tab, selected, members[0]);
        owners.set(row, tab);
        if (cards) {
          const thumbnail = document.createElement('span');
          thumbnail.className = 'linked-menu__thumbnail';
          row.append(thumbnail);
          thumbnails.set(tab, thumbnail);
          owners.set(thumbnail, tab);
          observer.observe(thumbnail);
        } else {
          row.addEventListener('mouseenter', () => showSide(row, tab));
          row.addEventListener('focus', () => showSide(row, tab));
        }
        row.addEventListener('click', () => {
          close(true);
          if (!isInteractionLocked() && (workspaceState.activeTabId !== tab.id || isGalleryExpanded())) activateTab(tab.id);
        });
        function context(event) {
          event.preventDefault();
          close();
          openMemberMenu(anchor, tab.id);
        }
        row.addEventListener('contextmenu', context);
        row.addEventListener('keydown', event => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) context(event);
          if (event.key === 'F2') {
            event.preventDefault();
            close();
            beginRenameTab(tab.id);
          }
        });
        panel.append(row);
        if (tab === selected) chosen = row;
      }

      panel.addEventListener('scroll', () => {
        if (cards) return;
        const row = panel.querySelector('button:hover') || panel.querySelector('button:focus');
        if (row) showSide(row, owners.get(row));
        else side.hidden = true;
      });
      panel.addEventListener('mouseenter', () => clearTimeout(timer));
      panel.addEventListener('mouseleave', () => {
        side.hidden = true;
        delayClose();
      });
      // The tab retains aria-controls for its workspace panel.
      window.Shared.menuKeyboard.attach(panel, {
        manageTriggerState: false,
        onClose: () => close(true)
      });
      document.addEventListener('keydown', event => {
        if (!panel.contains(event.target) && (event.key === 'Escape' || event.key === 'Tab')) close();
      }, { signal });
      document.addEventListener('pointerdown', event => {
        if (!panel.contains(event.target) && !anchor.contains(event.target)) close();
      }, { signal, capture: true });
      window.addEventListener('resize', () => close(), { signal });
      window.addEventListener('blur', () => close(), { signal });
      anchor.parentElement.addEventListener('scroll', () => close(), { signal });
      window.addEventListener('scroll', () => close(), { signal });
      chosen.scrollIntoView({ block: 'nearest' });
      if (!cards) {
        chosen.tabIndex = 0;
        chosen.focus({ preventScroll: true });
      }
    }

    function allowSinglePreview() {
      if (current?.cards) close();
      return !current;
    }

    return { bind, toggle, close, allowSinglePreview };
  };
})();
