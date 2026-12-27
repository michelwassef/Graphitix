describe('Shared.enableLegendDrag viewport bounds', () => {
  const NS = 'http://www.w3.org/2000/svg';

  function createLegend({ x = 100, y = 80 } = {}) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 300 200');
    svg.createSVGPoint = () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        return { x: this.x, y: this.y };
      }
    });
    svg.getScreenCTM = () => null;

    const legend = document.createElementNS(NS, 'g');
    legend.setAttribute('transform', `translate(${x},${y})`);
    legend.getBBox = () => ({ x: 0, y: 0, width: 80, height: 40 });
    svg.appendChild(legend);
    document.body.appendChild(svg);
    return { svg, legend };
  }

  function drag(legend, from, to) {
    legend.dispatchEvent(new window.MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: from.x,
      clientY: from.y
    }));
    window.dispatchEvent(new window.MouseEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: to.x,
      clientY: to.y
    }));
    window.dispatchEvent(new window.MouseEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: to.x,
      clientY: to.y
    }));
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    require('../../js/shared/dom.js');
    window.Shared.undoManager = { recordStateChange: jest.fn() };
  });

  test('clamps the complete legend inside every SVG edge while dragging', () => {
    const { svg, legend } = createLegend();
    const onDragEnd = jest.fn();
    window.Shared.enableLegendDrag(legend, svg, { onDragEnd });

    drag(legend, { x: 100, y: 80 }, { x: 700, y: 600 });
    expect(legend.getAttribute('transform')).toBe('translate(220,160)');
    expect(onDragEnd).toHaveBeenLastCalledWith(expect.objectContaining({ x: 220, y: 160 }));

    drag(legend, { x: 220, y: 160 }, { x: -500, y: -500 });
    expect(legend.getAttribute('transform')).toBe('translate(0,0)');
    expect(onDragEnd).toHaveBeenLastCalledWith(expect.objectContaining({ x: 0, y: 0 }));
  });

  test('preserves caller-specified viewport clearance while dragging', () => {
    const { svg, legend } = createLegend();
    window.Shared.enableLegendDrag(legend, svg, {
      viewportPadding: { right: 12, bottom: 10 }
    });

    drag(legend, { x: 100, y: 80 }, { x: 700, y: 600 });

    expect(legend.getAttribute('transform')).toBe('translate(208,150)');
  });

  test('uses the rendered SVG edges when preserveAspectRatio creates side bands', () => {
    const { svg, legend } = createLegend();
    svg.getBoundingClientRect = () => ({ left: 100, top: 50, right: 500, bottom: 350, width: 400, height: 300 });
    svg.getScreenCTM = () => ({ inverse: () => ({}) });
    svg.createSVGPoint = () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        return {
          x: -20 + ((this.x - 100) * 340 / 400),
          y: -10 + ((this.y - 50) * 220 / 300)
        };
      }
    });
    const onDragEnd = jest.fn();
    window.Shared.enableLegendDrag(legend, svg, { onDragEnd });

    drag(legend, { x: 100, y: 80 }, { x: -500, y: 80 });
    expect(legend.getAttribute('transform')).toBe('translate(-20,80)');

    drag(legend, { x: -20, y: 80 }, { x: 700, y: 80 });
    expect(legend.getAttribute('transform')).toBe('translate(240,80)');
    expect(onDragEnd).toHaveBeenLastCalledWith(expect.objectContaining({ x: 240, y: 80 }));
  });

  test('normalizes a restored position that is already outside the viewport', () => {
    const { svg, legend } = createLegend({ x: 260, y: 190 });
    window.Shared.enableLegendDrag(legend, svg);

    expect(legend.getAttribute('transform')).toBe('translate(220,160)');
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
  });

  test('constrains a live preview without binding drag state or committing it', () => {
    const { svg, legend } = createLegend({ x: 260, y: 190 });

    const result = window.Shared.constrainLegendPositionToViewport(legend, svg);

    expect(result).toEqual({ position: { x: 220, y: 160 }, changed: true });
    expect(legend.getAttribute('transform')).toBe('translate(220,160)');
    expect(legend.__graphitixLegendDragControl).toBeUndefined();
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
  });

  test('keeps a reserve-anchored default until the expanded viewport is published', () => {
    const { svg, legend } = createLegend({ x: 260, y: 80 });
    const owner = { tabId: 'tab-a' };
    const onCommit = jest.fn();

    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner,
      positionAnchor: 'right-reserve',
      originX: 300,
      originY: 40,
      scaleX: 20,
      scaleY: 40,
      onCommit
    });

    expect(legend.getAttribute('transform')).toBe('translate(260,80)');
    expect(onCommit).not.toHaveBeenCalled();
  });

  test('constrains a reserve-anchored legend when the caller finalizes its viewport', () => {
    const { svg, legend } = createLegend({ x: 260, y: 190 });
    const owner = { tabId: 'tab-a' };
    const onCommit = jest.fn();

    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner,
      positionAnchor: 'right-reserve',
      deferInitialConstraint: false,
      originX: 300,
      originY: 40,
      scaleX: 20,
      scaleY: 40,
      onCommit
    });

    expect(legend.getAttribute('transform')).toBe('translate(220,160)');
    expect(onCommit).toHaveBeenLastCalledWith({
      x: 220,
      y: 160,
      relX: -4,
      relY: 3,
      anchor: 'right-reserve'
    }, owner);
  });

  test('marks only a live bound legend as a managed graph drag target', () => {
    const { svg, legend } = createLegend();
    const child = document.createElementNS(NS, 'rect');
    legend.appendChild(child);
    window.Shared.enableLegendDrag(legend, svg);

    expect(window.Shared.isManagedLegendDragTarget(child)).toBe(true);

    const restoredSvg = svg.cloneNode(true);
    document.body.appendChild(restoredSvg);
    const restoredChild = restoredSvg.querySelector('rect');
    expect(window.Shared.isManagedLegendDragTarget(restoredChild)).toBe(false);
  });

  test('preserves the clicked legend-text target until a drag actually starts', () => {
    const { svg, legend } = createLegend();
    const text = document.createElementNS(NS, 'text');
    text.textContent = 'Series A';
    legend.appendChild(text);
    legend.setPointerCapture = jest.fn();
    legend.releasePointerCapture = jest.fn();
    window.Shared.enableLegendDrag(legend, svg);

    text.dispatchEvent(new window.MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 80
    }));
    window.dispatchEvent(new window.MouseEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 80
    }));
    expect(legend.setPointerCapture).not.toHaveBeenCalled();

    const dragStart = new window.MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 80
    });
    Object.defineProperty(dragStart, 'pointerId', { value: 7 });
    text.dispatchEvent(dragStart);
    const dragMove = new window.MouseEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 120,
      clientY: 100
    });
    Object.defineProperty(dragMove, 'pointerId', { value: 7 });
    window.dispatchEvent(dragMove);
    expect(legend.setPointerCapture).toHaveBeenCalledTimes(1);
  });

  test('rebinds a serialized legend so its first drag updates owner-relative state', () => {
    const { svg, legend } = createLegend();
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: 'tab-a' }) };
    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner: { tabId: 'tab-a' },
      originX: 80,
      originY: 40,
      scaleX: 20,
      scaleY: 40,
      onCommit: jest.fn()
    });

    const restoredSvg = svg.cloneNode(true);
    const restoredLegend = restoredSvg.querySelector('g');
    restoredSvg.createSVGPoint = svg.createSVGPoint;
    restoredSvg.getScreenCTM = svg.getScreenCTM;
    restoredLegend.getBBox = legend.getBBox;
    document.body.appendChild(restoredSvg);
    const owner = { tabId: 'tab-a' };
    const onCommit = jest.fn();

    window.Shared.bindLegendDragInteraction(restoredLegend, restoredSvg, { owner, onCommit });
    drag(restoredLegend, { x: 100, y: 80 }, { x: 120, y: 100 });

    expect(window.Shared.isManagedLegendDragTarget(restoredLegend)).toBe(true);
    expect(restoredLegend.getAttribute('transform')).toBe('translate(120,100)');
    expect(onCommit).toHaveBeenCalledWith({ x: 120, y: 100, relX: 2, relY: 1.5 }, owner);
  });

  test('reclamps and republishes a reused legend after its rendered viewport shrinks', () => {
    const { svg, legend } = createLegend({ x: 0, y: 80 });
    const owner = { tabId: 'tab-a' };
    const onCommit = jest.fn();
    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner,
      originX: 100,
      originY: 40,
      scaleX: 20,
      scaleY: 40,
      onCommit
    });
    expect(onCommit).not.toHaveBeenCalled();

    legend.setAttribute('transform', 'translate(-60,80)');
    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner,
      originX: 80,
      originY: 40,
      scaleX: 20,
      scaleY: 40,
      onCommit
    });

    expect(legend.getAttribute('transform')).toBe('translate(0,80)');
    expect(onCommit).toHaveBeenLastCalledWith({ x: 0, y: 80, relX: -4, relY: 1 }, owner);
  });

  test('keyboard arrows move and persist the legend, and undo restores its owner state', () => {
    const { svg, legend } = createLegend();
    const owner = { tabId: 'tab-a' };
    const onCommit = jest.fn();
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: 'tab-a' }) };
    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner,
      originX: 80,
      originY: 40,
      scaleX: 20,
      scaleY: 40,
      onCommit
    });
    const keyEvent = new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true });

    legend.dispatchEvent(keyEvent);

    expect(keyEvent.defaultPrevented).toBe(true);
    expect(legend.getAttribute('transform')).toBe('translate(132,80)');
    expect(legend.getAttribute('tabindex')).toBe('0');
    expect(legend.getAttribute('role')).toBe('group');
    expect(legend.getAttribute('aria-label')).toBe('Move graph legend');
    expect(legend.dataset.keyboardMovable).toBe('legend');
    expect(onCommit).toHaveBeenLastCalledWith({ x: 132, y: 80, relX: 2.6, relY: 1 }, owner);

    const entry = window.Shared.undoManager.recordStateChange.mock.calls[0][0];
    expect(entry.tabId).toBe('tab-a');
    expect(entry.apply(entry.from, 'undo')).toBe(true);
    expect(legend.getAttribute('transform')).toBe('translate(100,80)');
    expect(onCommit).toHaveBeenLastCalledWith({ x: 100, y: 80, relX: 1, relY: 1 }, owner);
    expect(entry.apply(entry.to, 'redo')).toBe(true);
    expect(legend.getAttribute('transform')).toBe('translate(132,80)');
  });

  test('keyboard legend movement rejects an inactive owner', () => {
    const ownerRoot = document.createElement('section');
    ownerRoot.className = 'workspace-page';
    ownerRoot.dataset.workspaceTabId = 'tab-inactive';
    document.body.appendChild(ownerRoot);
    const { svg, legend } = createLegend();
    ownerRoot.appendChild(svg);
    const onCommit = jest.fn();
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: 'tab-active' }) };
    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner: { tabId: 'tab-inactive' },
      onCommit
    });
    const keyEvent = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });

    legend.dispatchEvent(keyEvent);

    expect(keyEvent.defaultPrevented).toBe(false);
    expect(legend.getAttribute('transform')).toBe('translate(100,80)');
    expect(onCommit).not.toHaveBeenCalled();
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
  });

  test('pointer legend drag cancels when its tab deactivates before pointer up', () => {
    const ownerRoot = document.createElement('section');
    ownerRoot.className = 'workspace-page';
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    document.body.appendChild(ownerRoot);
    const { svg, legend } = createLegend();
    ownerRoot.appendChild(svg);
    let activeTabId = 'tab-a';
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: activeTabId }) };
    window.Main = { session: { workspaceState: { activeTabId } } };
    const onDragEnd = jest.fn();
    window.Shared.enableLegendDrag(legend, svg, {
      owner: { tabId: 'tab-a' },
      onDragEnd
    });

    legend.dispatchEvent(new window.MouseEvent('pointerdown', {
      bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 80
    }));
    window.dispatchEvent(new window.MouseEvent('pointermove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: 112, clientY: 92
    }));
    activeTabId = 'tab-b';
    window.Main.session.workspaceState.activeTabId = activeTabId;
    ownerRoot.hidden = true;
    expect(window.Shared.cancelSvgPointerGesturesForTab('tab-a')).toBe(1);
    activeTabId = 'tab-a';
    window.Main.session.workspaceState.activeTabId = activeTabId;
    ownerRoot.hidden = false;
    window.dispatchEvent(new window.MouseEvent('pointermove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: 120, clientY: 100
    }));
    window.dispatchEvent(new window.MouseEvent('pointerup', {
      bubbles: true, cancelable: true, button: 0, clientX: 120, clientY: 100
    }));

    expect(onDragEnd).not.toHaveBeenCalled();
  });

  test('a reused SVG legend follows its newly bound tab owner', () => {
    const { svg, legend } = createLegend();
    const firstCommit = jest.fn();
    const secondOwner = { tabId: 'tab-b' };
    const secondCommit = jest.fn();
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: 'tab-a' }) };
    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner: { tabId: 'tab-a' },
      onCommit: firstCommit
    });

    window.Shared.workspaceTabs.resolveTab = () => ({ id: 'tab-b' });
    window.Shared.bindLegendDragInteraction(legend, svg, {
      owner: secondOwner,
      onCommit: secondCommit
    });
    legend.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowRight', bubbles: true, cancelable: true
    }));

    expect(legend.getAttribute('transform')).toBe('translate(108,80)');
    expect(firstCommit).not.toHaveBeenCalled();
    expect(secondCommit).toHaveBeenCalledWith({ x: 108, y: 80 }, secondOwner);
    expect(window.Shared.undoManager.recordStateChange.mock.calls[0][0].tabId).toBe('tab-b');
  });

  test('prepared legend gestures commit once and leave refused or cancelled previews unrecorded', () => {
    const { svg, legend } = createLegend();
    const owner = { tabId: 'tab-a' };
    const onCommit = jest.fn(() => false);
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: owner.tabId }) };
    const bind = () => window.Shared.bindLegendDragInteraction(legend, svg, {
      owner, originX:80, originY:40, scaleX:20, scaleY:40,
      positionAnchor:'right-reserve', preparedPosition:true, onCommit
    });
    bind();
    const key = () => legend.dispatchEvent(new KeyboardEvent('keydown', {
      key:'ArrowRight', bubbles:true, cancelable:true
    }));
    key();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(legend.getAttribute('transform')).toBe('translate(100,80)');
    drag(legend,{x:100,y:80},{x:120,y:90});
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(legend.getAttribute('transform')).toBe('translate(100,80)');
    legend.dispatchEvent(new MouseEvent('pointerdown',{
      bubbles:true,cancelable:true,button:0,clientX:100,clientY:80
    }));
    window.dispatchEvent(new MouseEvent('pointermove',{
      bubbles:true,cancelable:true,buttons:1,clientX:120,clientY:90
    }));
    expect(legend.getAttribute('transform')).toBe('translate(120,90)');
    window.dispatchEvent(new MouseEvent('pointercancel',{bubbles:true,cancelable:true}));
    expect(legend.getAttribute('transform')).toBe('translate(100,80)');
    expect(onCommit).toHaveBeenCalledTimes(2);
    onCommit.mockReturnValue(true);
    key();
    expect(onCommit).toHaveBeenLastCalledWith({x:108,y:80,relX:1.4,relY:1,anchor:'right-reserve'},owner);
    expect(legend.getAttribute('transform')).toBe('translate(108,80)');
    legend.setAttribute('transform','translate(-60,80)');
    bind();
    expect(legend.getAttribute('transform')).toBe('translate(0,80)');
    expect(onCommit).toHaveBeenCalledTimes(3);
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
  });
});
