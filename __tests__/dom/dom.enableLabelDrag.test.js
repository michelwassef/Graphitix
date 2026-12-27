describe('Shared.enableLabelDrag', () => {
  const NS = 'http://www.w3.org/2000/svg';

  function createSvgText(x = 10, y = 20) {
    const svg = document.createElementNS(NS, 'svg');
    const text = document.createElementNS(NS, 'text');
    text.setAttribute('x', String(x));
    text.setAttribute('y', String(y));
    text.textContent = 'Label';
    svg.appendChild(text);
    svg.createSVGPoint = () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        return { x: this.x, y: this.y };
      }
    });
    svg.getScreenCTM = () => null;
    document.body.appendChild(svg);
    return { svg, text };
  }

  function createBoundedSvgText(x = 90, y = 95) {
    const { svg, text } = createSvgText(x, y);
    text.dataset.fontRole = 'graphTitle';
    svg.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      right: 100,
      bottom: 100
    });
    svg.getScreenCTM = () => ({
      inverse: () => ({})
    });
    text.getBoundingClientRect = () => {
      const currentX = Number(text.getAttribute('x')) || 0;
      const currentY = Number(text.getAttribute('y')) || 0;
      return {
        left: currentX - 20,
        right: currentX + 20,
        top: currentY - 10,
        bottom: currentY + 10
      };
    };
    return { svg, text };
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    require('../../js/vendor.js');
    require('../../js/shared/textBlock.js');
    require('../../js/shared/dom.js');
    window.Shared.undoManager = {
      recordStateChange: jest.fn()
    };
  });

  test('plain clicks do not trigger drag lifecycle or undo', () => {
    const { svg, text } = createSvgText();
    const onDragStart = jest.fn();
    const onDragEnd = jest.fn();

    window.Shared.enableLabelDrag(text, svg, { onDragStart, onDragEnd });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));

    expect(onDragStart).not.toHaveBeenCalled();
    expect(onDragEnd).not.toHaveBeenCalled();
    expect(text.getAttribute('x')).toBe('10');
    expect(text.getAttribute('y')).toBe('20');
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
  });

  test('movement beyond threshold triggers drag lifecycle once', () => {
    const { svg, text } = createSvgText();
    const onDragStart = jest.fn();
    const onDragEnd = jest.fn();

    window.Shared.enableLabelDrag(text, svg, { onDragStart, onDragEnd });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 111,
      clientY: 133
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 111,
      clientY: 133
    }));

    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    expect(text.getAttribute('x')).toBe('21');
    expect(text.getAttribute('y')).toBe('33');
    expect(onDragEnd).toHaveBeenCalledWith(expect.objectContaining({
      x: 21,
      y: 33,
      element: text
    }));
    expect(window.Shared.undoManager.recordStateChange).toHaveBeenCalledTimes(1);
  });

  test('keeps the initial graph-title anchor for viewport measurement and constrains later drags', () => {
    const { svg, text } = createBoundedSvgText();
    const onPositionChange = jest.fn();

    window.Shared.enableLabelDrag(text, svg, { onPositionChange });

    expect(text.getAttribute('x')).toBe('90');
    expect(text.getAttribute('y')).toBe('95');
    expect(onPositionChange).not.toHaveBeenCalled();

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 50,
      clientY: 50
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 220,
      clientY: 220
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 220,
      clientY: 220
    }));

    expect(text.getAttribute('x')).toBe('80');
    expect(text.getAttribute('y')).toBe('90');
    expect(onPositionChange).toHaveBeenLastCalledWith(expect.objectContaining({
      x: 80,
      y: 90,
      reason: 'drag-end'
    }));
  });

  test('continues to normalize axis-title positions within the SVG viewport', () => {
    const { svg, text } = createBoundedSvgText();
    text.dataset.fontRole = 'xTitle';
    const onPositionChange = jest.fn();

    window.Shared.enableLabelDrag(text, svg, { onPositionChange });

    expect(text.getAttribute('x')).toBe('80');
    expect(text.getAttribute('y')).toBe('90');
    expect(onPositionChange).toHaveBeenCalledWith(expect.objectContaining({
      x: 80,
      y: 90,
      reason: 'svg-boundary-normalize',
      initial: true
    }));
  });

  test.each(['x', 'y'])('leaves managed Cartesian %s title anchors to the viewport until an actual edit', axis => {
    const { svg, text } = createBoundedSvgText();
    const group = document.createElementNS(NS, 'g');
    group.setAttribute('data-axis-presentation-role', axis);
    svg.appendChild(group);
    group.appendChild(text);
    text.dataset.fontRole = axis + 'Title';
    const onPositionChange = jest.fn();

    window.Shared.enableLabelDrag(text, svg, { onPositionChange });

    expect(text.getAttribute('x')).toBe('90');
    expect(text.getAttribute('y')).toBe('95');
    expect(onPositionChange).not.toHaveBeenCalled();
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 50
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: 220, clientY: 220
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true, cancelable: true, button: 0, clientX: 220, clientY: 220
    }));

    expect(text.getAttribute('x')).toBe('80');
    expect(text.getAttribute('y')).toBe('90');
    expect(onPositionChange).toHaveBeenLastCalledWith(expect.objectContaining({
      x: 80, y: 90, reason: 'drag-end'
    }));
    expect(window.Shared.undoManager.recordStateChange).toHaveBeenCalledTimes(1);
  });

  test('can defer initial boundary normalization until the final SVG envelope exists', () => {
    const { svg, text } = createBoundedSvgText();
    const onPositionChange = jest.fn();

    window.Shared.enableLabelDrag(text, svg, {
      deferInitialConstraint: true,
      onPositionChange
    });

    expect(text.getAttribute('x')).toBe('90');
    expect(text.getAttribute('y')).toBe('95');
    expect(onPositionChange).not.toHaveBeenCalled();
  });

  test.each([
    { axisLock: 'x', expectedX: '21', expectedY: '20' },
    { axisLock: 'y', expectedX: '10', expectedY: '33' }
  ])('axisLock=$axisLock constrains movement and can skip undo recording', ({ axisLock, expectedX, expectedY }) => {
    const { svg, text } = createSvgText();
    const onDragEnd = jest.fn();

    window.Shared.enableLabelDrag(text, svg, {
      axisLock,
      recordUndo: false,
      onDragEnd
    });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 111,
      clientY: 133
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 111,
      clientY: 133
    }));

    expect(text.getAttribute('x')).toBe(expectedX);
    expect(text.getAttribute('y')).toBe(expectedY);
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  test('normalizes the committed position before undo history and owner notification', () => {
    const { svg, text } = createSvgText();
    const normalizePosition = jest.fn(() => ({ x: 18, y: 26 }));
    const onPositionChange = jest.fn();

    window.Shared.enableLabelDrag(text, svg, { normalizePosition, onPositionChange });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 122,
      clientY: 145
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 122,
      clientY: 145
    }));

    expect(normalizePosition).toHaveBeenCalledWith(expect.objectContaining({
      x: 32,
      y: 45,
      origin: { x: 10, y: 20 },
      element: text,
      reason: 'drag-end'
    }));
    expect(text.getAttribute('x')).toBe('18');
    expect(text.getAttribute('y')).toBe('26');
    expect(onPositionChange).toHaveBeenCalledWith(expect.objectContaining({
      x: 18,
      y: 26,
      reason: 'drag-end'
    }));
    const entry = window.Shared.undoManager.recordStateChange.mock.calls[0][0];
    expect(entry.to).toEqual(expect.objectContaining({ x: 18, y: 26 }));
  });

  test.each([true, false])('owner accepts or rejects a drag without DOM history (accepted=%s)', accepted => {
    const { svg, text } = createSvgText();
    const commitPosition = jest.fn(() => accepted);
    window.Shared.enableLabelDrag(text, svg, {
      positionMetrics: { xOrigin: 0, yOrigin: 0, xScale: 100, yScale: 100 },
      commitPosition
    });
    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: 112, clientY: 134
    }));
    expect(commitPosition).not.toHaveBeenCalled();
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true, cancelable: true, button: 0, clientX: 112, clientY: 134
    }));
    expect(commitPosition).toHaveBeenCalledTimes(1);
    expect(commitPosition).toHaveBeenCalledWith({ x: 22, y: 34, relX: 0.22, relY: 0.34 });
    expect(text.getAttribute('x')).toBe(accepted ? '22' : '10');
    expect(text.getAttribute('y')).toBe(accepted ? '34' : '20');
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
  });

  test('committed positions notify owner state on drag, undo, and redo', () => {
    const { svg, text } = createSvgText();
    const onPositionChange = jest.fn();

    window.Shared.enableLabelDrag(text, svg, { onPositionChange });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 112,
      clientY: 134
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 112,
      clientY: 134
    }));

    expect(onPositionChange).toHaveBeenCalledWith(expect.objectContaining({
      x: 22,
      y: 34,
      element: text,
      reason: 'drag-end'
    }));

    const entry = window.Shared.undoManager.recordStateChange.mock.calls[0][0];
    expect(entry.apply(entry.from, 'undo')).toBe(true);
    expect(onPositionChange).toHaveBeenLastCalledWith(expect.objectContaining({
      x: 10,
      y: 20,
      element: text,
      reason: 'undo'
    }));
    expect(entry.apply(entry.to, 'redo')).toBe(true);
    expect(onPositionChange).toHaveBeenLastCalledWith(expect.objectContaining({
      x: 22,
      y: 34,
      element: text,
      reason: 'redo'
    }));
  });

  test('can normalize every drag frame and notify a linked element without committing early', () => {
    const { svg, text } = createSvgText();
    const onDragMove = jest.fn();
    const onPositionChange = jest.fn();
    const normalizePosition = jest.fn(position => ({
      x: Math.min(20, position.x),
      y: Math.min(30, position.y)
    }));

    window.Shared.enableLabelDrag(text, svg, {
      normalizeDuringDrag: true,
      normalizePosition,
      onDragMove,
      onPositionChange
    });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 140,
      clientY: 160
    }));

    expect(text.getAttribute('x')).toBe('20');
    expect(text.getAttribute('y')).toBe('30');
    expect(onDragMove).toHaveBeenCalledWith(expect.objectContaining({ x: 20, y: 30 }));
    expect(onPositionChange).not.toHaveBeenCalled();

    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 140,
      clientY: 160
    }));
    expect(onPositionChange).toHaveBeenCalledTimes(1);
  });

  test('syncChildX preserves inline tspan flow while moving explicit line anchors', () => {
    const { svg, text } = createSvgText();
    text.textContent = '';
    const lineStart = document.createElementNS(NS, 'tspan');
    lineStart.setAttribute('x', '10');
    lineStart.textContent = 'y = 32.9964 e';
    const exponent = document.createElementNS(NS, 'tspan');
    exponent.setAttribute('baseline-shift', 'super');
    exponent.setAttribute('font-size', '0.78em');
    exponent.textContent = '0.0703x';
    text.appendChild(lineStart);
    text.appendChild(exponent);

    window.Shared.enableLabelDrag(text, svg, { syncChildX: true });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      buttons: 1,
      clientX: 112,
      clientY: 134
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 112,
      clientY: 134
    }));

    expect(text.getAttribute('x')).toBe('22');
    expect(lineStart.getAttribute('x')).toBe('22');
    expect(exponent.hasAttribute('x')).toBe(false);

    const entry = window.Shared.undoManager.recordStateChange.mock.calls[0][0];
    expect(entry.apply(entry.from, 'undo')).toBe(true);
    expect(lineStart.getAttribute('x')).toBe('10');
    expect(exponent.hasAttribute('x')).toBe(false);
    expect(entry.apply(entry.to, 'redo')).toBe(true);
    expect(lineStart.getAttribute('x')).toBe('22');
    expect(exponent.hasAttribute('x')).toBe(false);
  });

  test('multiline rotated title drag moves every explicit line anchor and undo restores the block', () => {
    const { svg, text } = createSvgText(10, 20);
    text.dataset.fontRole = 'yTitle';
    text.setAttribute('font-size', '10');
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('transform', 'rotate(-90 10 20)');
    window.Shared.textBlock.renderLines(text, 'First\nSecond\nThird', (row, line) => {
      row.textContent = line.text;
    });

    window.Shared.enableLabelDrag(text, svg);
    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: 112, clientY: 134
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true, cancelable: true, button: 0, clientX: 112, clientY: 134
    }));

    const rows = Array.from(text.children);
    expect(text.getAttribute('x')).toBe('22');
    expect(text.getAttribute('y')).toBe('34');
    expect(rows.map(row => [row.getAttribute('x'), row.getAttribute('y')]))
      .toEqual([['22', '34'], ['22', '44'], ['22', '54']]);
    expect(text.getAttribute('transform')).toBe('rotate(-90 22 34)');
    expect(text.dataset.titleAnchorX).toBe('22');
    expect(text.dataset.titleAnchorY).toBe('34');

    const entry = window.Shared.undoManager.recordStateChange.mock.calls[0][0];
    expect(entry.apply(entry.from, 'undo')).toBe(true);
    expect(rows.map(row => [row.getAttribute('x'), row.getAttribute('y')]))
      .toEqual([['10', '20'], ['10', '30'], ['10', '40']]);
    expect(text.getAttribute('transform')).toBe('rotate(-90 10 20)');
  });

  test('initial viewport normalization moves every multiline axis-title baseline with its anchor', () => {
    const { svg, text } = createSvgText(50, 10);
    text.dataset.fontRole = 'xTitle';
    text.setAttribute('font-size', '10');
    window.Shared.textBlock.renderLines(text, 'First\nSecond', (row, line) => {
      row.textContent = line.text;
    });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, right: 100, bottom: 100 });
    svg.getScreenCTM = () => ({ inverse: () => ({}) });
    text.getBoundingClientRect = () => {
      const rows = Array.from(text.children);
      const firstY = Number(rows[0]?.getAttribute('y') || text.getAttribute('y'));
      const lastY = Number(rows[rows.length - 1]?.getAttribute('y') || text.getAttribute('y'));
      return { left: 40, right: 60, top: firstY - 15, bottom: lastY + 10 };
    };

    window.Shared.enableLabelDrag(text, svg);

    expect(text.getAttribute('y')).toBe('15');
    expect(Array.from(text.children).map(row => row.getAttribute('y'))).toEqual(['15', '25']);
  });

  test('keyboard arrows move a label, retain focus semantics, and record reversible owner state', () => {
    const { svg, text } = createSvgText();
    const onDragEnd = jest.fn();
    const onPositionChange = jest.fn();
    window.Shared.enableLabelDrag(text, svg, { onDragEnd, onPositionChange });
    const keyEvent = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });

    text.dispatchEvent(keyEvent);

    expect(keyEvent.defaultPrevented).toBe(true);
    expect(text.getAttribute('x')).toBe('18');
    expect(text.getAttribute('y')).toBe('20');
    expect(text.getAttribute('tabindex')).toBe('0');
    expect(text.getAttribute('role')).toBe('group');
    expect(text.getAttribute('aria-label')).toBe('Move Label');
    expect(text.dataset.keyboardMovable).toBe('label');
    expect(onPositionChange).toHaveBeenCalledWith(expect.objectContaining({ x: 18, y: 20, reason: 'keyboard-move' }));
    expect(onDragEnd).toHaveBeenCalledWith(expect.objectContaining({ x: 18, y: 20, reason: 'keyboard-move' }));

    const entry = window.Shared.undoManager.recordStateChange.mock.calls[0][0];
    expect(entry.from).toEqual({ x: 10, y: 20, transform: null });
    expect(entry.to).toEqual({ x: 18, y: 20, transform: null });
    expect(entry.apply(entry.from, 'undo')).toBe(true);
    expect(text.getAttribute('x')).toBe('10');
    expect(entry.apply(entry.to, 'redo')).toBe(true);
    expect(text.getAttribute('x')).toBe('18');
  });

  test('rehydrates a cloned label from saved position metrics and keeps the owning tab', () => {
    const { svg, text } = createSvgText();
    const owner = document.createElement('section');
    owner.dataset.workspaceTabId = 'tab-label-owner';
    document.body.appendChild(owner);
    owner.appendChild(svg);
    window.Main = { session: { workspaceState: { activeTabId: 'tab-label-owner' } } };
    window.Shared.enableLabelDrag(text, svg, {
      positionMetrics: { xOrigin: 2, xScale: 10, yOrigin: 4, yScale: 8 }
    });
    const restored = text.cloneNode(true);
    svg.replaceChild(restored, text);
    const onPositionChange = jest.fn();

    expect(window.Shared.rehydrateLabelDrag(restored, svg, {
      tabId: 'tab-label-owner',
      onPositionChange
    })).toBe(true);
    restored.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true
    }));

    expect(restored.getAttribute('x')).toBe('18');
    expect(onPositionChange).toHaveBeenCalledWith(expect.objectContaining({
      x: 18,
      y: 20,
      relX: 1.6,
      relY: 2,
      reason: 'keyboard-move'
    }));
    expect(restored.__graphitixLabelDragBinding.svg).toBe(svg);
  });

  test('rehydrates keyed axis labels through the shared owner callback', () => {
    const { svg, text } = createSvgText();
    const yText = document.createElementNS(NS, 'text');
    yText.setAttribute('x', '30');
    yText.setAttribute('y', '40');
    yText.textContent = 'Y label';
    svg.appendChild(yText);
    const owner = document.createElement('section');
    owner.dataset.workspaceTabId = 'tab-axis-label-owner';
    document.body.appendChild(owner);
    owner.appendChild(svg);
    window.Main = { session: { workspaceState: { activeTabId: 'tab-axis-label-owner' } } };
    window.Shared.enableLabelDrag(text, svg, {
      positionKey: 'xLabel',
      positionMetrics: { xOrigin: 2, xScale: 10, yOrigin: 4, yScale: 8 }
    });
    window.Shared.enableLabelDrag(yText, svg, {
      positionKey: 'yLabel',
      positionMetrics: { xOrigin: 5, xScale: 20, yOrigin: 6, yScale: 10 }
    });
    const restoredSvg = svg.cloneNode(true);
    svg.replaceWith(restoredSvg);
    const updates = [];

    expect(window.Shared.rehydrateLabelDrags(restoredSvg, {
      tabId: 'tab-axis-label-owner',
      onPositionChange: (key, label, position) => updates.push({ key, label, position })
    })).toBe(true);
    const [restoredX, restoredY] = restoredSvg.querySelectorAll('text');
    restoredX.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    restoredY.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));

    expect(restoredX.getAttribute('x')).toBe('18');
    expect(restoredY.getAttribute('x')).toBe('38');
    expect(updates.map(update => update.key)).toEqual(['xLabel', 'yLabel']);
    expect(updates[0].position.relX).toBe(1.6);
    expect(updates[1].position.relX).toBe(1.65);
  });

  test('rebinds a reused SVG to the new owner session before keyboard movement', () => {
    const { svg, text } = createSvgText();
    const ownerRoot = document.createElement('section');
    ownerRoot.dataset.workspaceTabId = 'tab-old-owner';
    document.body.appendChild(ownerRoot);
    ownerRoot.appendChild(svg);
    window.Main = { session: { workspaceState: { activeTabId: 'tab-old-owner' } } };
    const oldOwnerUpdates = jest.fn();
    window.Shared.enableLabelDrag(text, svg, {
      positionKey: 'xLabel',
      positionMetrics: { xOrigin: 0, xScale: 10, yOrigin: 0, yScale: 10 },
      tabId: 'tab-old-owner',
      onPositionChange: oldOwnerUpdates
    });

    ownerRoot.dataset.workspaceTabId = 'tab-new-owner';
    window.Main.session.workspaceState.activeTabId = 'tab-new-owner';
    const newOwnerUpdates = jest.fn();
    expect(window.Shared.rehydrateLabelDrags(svg, {
      tabId: 'tab-new-owner',
      owner: { tabId: 'tab-new-owner' },
      onPositionChange: newOwnerUpdates
    })).toBe(true);
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));

    expect(text.__graphitixLabelDragBinding.tabId).toBe('tab-new-owner');
    expect(oldOwnerUpdates).not.toHaveBeenCalled();
    expect(newOwnerUpdates).toHaveBeenCalledWith('xLabel', text, expect.objectContaining({ x: 18, reason: 'keyboard-move' }));
  });

  test('keyboard label movement ignores a graph owned by an inactive tab', () => {
    const owner = document.createElement('section');
    owner.className = 'workspace-page';
    owner.dataset.workspaceTabId = 'tab-inactive';
    document.body.appendChild(owner);
    const { svg, text } = createSvgText();
    owner.appendChild(svg);
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: 'tab-active' }) };
    window.Main = { session: { workspaceState: { activeTabId: 'tab-active' } } };
    window.Shared.enableLabelDrag(text, svg);
    const keyEvent = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });

    text.dispatchEvent(keyEvent);

    expect(keyEvent.defaultPrevented).toBe(false);
    expect(text.getAttribute('x')).toBe('10');
    expect(window.Shared.undoManager.recordStateChange).not.toHaveBeenCalled();
  });

  test.each([false, true])('pointer label drag cancels when its tab deactivates before pointer up (prepared=%s)', prepared => {
    const ownerRoot = document.createElement('section');
    ownerRoot.className = 'workspace-page';
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    document.body.appendChild(ownerRoot);
    const { svg, text } = createSvgText();
    ownerRoot.appendChild(svg);
    let activeTabId = 'tab-a';
    window.Shared.workspaceTabs = { resolveTab: () => ({ id: activeTabId }) };
    window.Main = { session: { workspaceState: { activeTabId } } };
    const onPositionChange = jest.fn();
    const onDragEnd = jest.fn();
    const commitPosition = jest.fn(() => true);
    window.Shared.enableLabelDrag(text, svg, {
      owner: { tabId: 'tab-a' },
      onPositionChange,
      onDragEnd,
      ...(prepared ? { commitPosition, positionMetrics: { xOrigin: 0, yOrigin: 0, xScale: 100, yScale: 100 } } : {})
    });

    text.dispatchEvent(new window.MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 120
    }));
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: 112, clientY: 132
    }));
    activeTabId = 'tab-b';
    window.Main.session.workspaceState.activeTabId = activeTabId;
    ownerRoot.hidden = true;
    window.dispatchEvent(new window.MouseEvent('mousemove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: 120, clientY: 140
    }));
    window.dispatchEvent(new window.MouseEvent('mouseup', {
      bubbles: true, cancelable: true, button: 0, clientX: 120, clientY: 140
    }));

    expect(onPositionChange).not.toHaveBeenCalled();
    expect(onDragEnd).not.toHaveBeenCalled();
    expect(commitPosition).not.toHaveBeenCalled();
    if(prepared){
      expect(text.getAttribute('x')).toBe('10');
      expect(text.getAttribute('y')).toBe('20');
    }
  });

});
