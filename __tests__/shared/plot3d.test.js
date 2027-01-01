const { installSvgTextGeometry } = require('../setup/svgTextGeometry');

describe('Shared.plot3d helper', () => {
  let restoreSvgTextGeometry;
  beforeAll(() => {
    require('../../js/shared/textBlock.js');
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/plot3d.js');
  });

  beforeEach(() => {
    restoreSvgTextGeometry = installSvgTextGeometry();
  });

  afterEach(() => {
    restoreSvgTextGeometry();
  });

  function createPointerEvent(type, props){
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    event.button = 0;
    event.isPrimary = true;
    if(props){
      Object.keys(props).forEach((key) => {
        event[key] = props[key];
      });
    }
    return event;
  }

  it('creates, normalizes, and rotates using rotation state', () => {
    const { plot3d } = global.Shared;
    const state = plot3d.createRotationState({ x: 1, y: 2 });
    const target = plot3d.createRotationState({ x: Math.PI, y: 4 * Math.PI, z: -3 * Math.PI });
    state.quaternion = { ...target.quaternion };
    plot3d.normalizeRotation(state);
    const source = { x: 1, y: 2, z: 3 };
    const rotatedState = plot3d.rotatePoint(source, state);
    const rotatedTarget = plot3d.rotatePoint(source, target);
    expect(rotatedState.x).toBeCloseTo(rotatedTarget.x, 10);
    expect(rotatedState.y).toBeCloseTo(rotatedTarget.y, 10);
    expect(rotatedState.z).toBeCloseTo(rotatedTarget.z, 10);
  });

  it('keeps exact zero Euler axes canonical after quaternion normalization', () => {
    const state = global.Shared.plot3d.createRotationState({ x: -0.55, y: 0.75, z: 0 });
    expect(state.z).toBe(0);
  });

  it('uses the complete drawable rectangle when both frame dimensions are available', () => {
    const { plot3d } = global.Shared;
    expect(plot3d.resolveFrameDimensions({
      availableWidth: 482,
      availableHeight: 456,
      fallbackWidth: 480,
      fallbackHeight: 360
    })).toMatchObject({ width: 482, height: 456 });
    expect(plot3d.resolveFrameDimensions({
      availableWidth: 482,
      availableHeight: 0,
      fallbackWidth: 480,
      fallbackHeight: 360
    })).toMatchObject({ width: 482, height: 362 });
  });

  it('uses one default title anchor for all 3D Cartesian renderers', () => {
    const { plot3d } = global.Shared;
    expect(plot3d.resolveDefaultTitlePosition({
      margin: { left: 24, top: 48 },
      plotWidth: 260,
      fontSize: 12
    })).toMatchObject({ x: 154 });
    expect(plot3d.resolveDefaultTitlePosition({
      margin: { left: 24, top: 48 },
      plotWidth: 260,
      fontSize: 12
    }).y).toBeCloseTo(19.2);
  });

  it('fits legend offsets within unused projector space without consuming axis margins', () => {
    const { plot3d } = global.Shared;
    const corners = [{ x: -1, y: -1 }, { x: 1, y: 1 }];
    const options = { rotatedCorners: corners, width: 300, height: 200, margin: { left: 40, right: 40, top: 40, bottom: 40 } };
    const centered = plot3d.createProjector(options);
    for(const shiftX of [-100, 100]){
      const shifted = plot3d.createProjector({ ...options, shiftX });
      const points = corners.map(shifted.project);
      expect(Math.min(...points.map(point => point.x))).toBeGreaterThanOrEqual(40);
      expect(Math.max(...points.map(point => point.x))).toBeLessThanOrEqual(260);
      expect(shifted.scale).toBe(centered.scale);
    }
    const fitted = plot3d.createProjector({ ...options, width: 200, shiftX: -100 });
    expect(fitted.project(corners[0]).x).toBe(40);
    expect(fitted.project(corners[1]).x).toBe(160);
  });

  it('extends 3D title frames by exactly their added lines and keeps the projected plot size', () => {
    const { plot3d } = global.Shared;
    const frame = plot3d.resolveTitleFrame({
      width: 300,
      height: 200,
      margin: { top: 18, right: 22, bottom: 24, left: 26 },
      titleBlocks: {
        graphTitle: { text: 'Graph\ncontinued', lineHeight: 16 },
        xTitle: { text: 'X\ncontinued\nlast', lineHeight: 18 },
        yTitle: { text: 'Y\ncontinued', lineHeight: 12 },
        zTitle: { text: 'Z', lineHeight: 20 }
      }
    });

    expect(frame.titleExtensions).toEqual({
      graphTitle: 16,
      axisTitles: { x: 36, y: 12, z: 0 },
      right: 12,
      bottom: 52
    });
    expect(frame.width).toBe(312);
    expect(frame.height).toBe(252);
    expect(frame.margin).toEqual({ top: 34, right: 22, bottom: 60, left: 38 });
    expect(frame.plotWidth).toBe(252);
    expect(frame.plotHeight).toBe(158);
    expect(frame.plotWidth).toBe(300 - 26 - 22);
    expect(frame.plotHeight).toBe(200 - 18 - 24);
  });

  it('uses concise decimals while preserving enough precision to distinguish 3D ticks', () => {
    const { plot3d } = global.Shared;
    const chartStyle = global.Shared.chartStyle;
    const wholeNumberTicks = [-6.306849, 0.846086, 7.9999];
    const preciseTicks = [0.0003, 0.0008, 0.0013];
    const wholeNumberDigits = plot3d.resolveAxisTickDecimalDigits(wholeNumberTicks);
    const preciseDigits = plot3d.resolveAxisTickDecimalDigits(preciseTicks);

    expect(wholeNumberDigits).toBe(2);
    expect(preciseDigits).toBe(5);
    expect(chartStyle.createAxisTickFormatter(wholeNumberTicks, {
      notation: 'auto', maxDecimals: 2, decimalDigits: wholeNumberDigits
    })(wholeNumberTicks[0])).toBe('-6.31');
    expect(chartStyle.createAxisTickFormatter(preciseTicks, {
      notation: 'decimal', maxDecimals: 2, decimalDigits: preciseDigits
    })(preciseTicks[0])).toBe('0.0003');
  });

  it('keeps the rotation hit surface on the canonical 3D graph when the SVG has an outward summary reserve', () => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '311');
    svg.setAttribute('height', '387.2');
    svg.dataset.plot3dBaseWidth = '285';
    svg.dataset.plot3dBaseHeight = '285';
    svg.dataset.statsFigureSummaryReserveBottom = '102.2';

    const hitSurface = plot3d.ensureRotationHitSurface(svg, { debugLabel:'summary-reserve' });

    expect(hitSurface.getAttribute('width')).toBe('285');
    expect(hitSurface.getAttribute('height')).toBe('285');
  });

  it('reserves one rotation-safe envelope from titles, ticks, stroke, and limits', () => {
    const { plot3d } = global.Shared;
    const chartStyle = {
      makeFont: size => `${size}px Test`,
      measureText: (text, font) => String(text).length * Number.parseFloat(font) * 0.7,
      resolveTickLabelGap: () => 4
    };
    const safe = plot3d.resolveRotationSafeViewport({
      width: 311,
      height: 233,
      axisLabels: { x: 'PSD95_N', y: 'SYP_N', z: 'CaNA_N' },
      axisTicks: { x: [-100, 0, 100], y: [-1000, 0, 1000], z: [-1, 0, 1] },
      fontSize: 12,
      tickFontSize: 12,
      axisStrokeWidth: 3,
      chartStyle,
      rotationLimits: { x: { min: -1, max: 1 }, y: { min: -2, max: 2 }, z: { min: 0, max: 0.5 } }
    });

    expect(safe.minX).toBeLessThan(0);
    expect(safe.minY).toBeLessThan(0);
    expect(safe.maxX).toBeGreaterThan(311);
    expect(safe.maxY).toBeGreaterThan(233);
    expect(safe.width).toBe(safe.baseWidth + safe.left + safe.right);
    expect(safe.height).toBe(safe.baseHeight + safe.top + safe.bottom);
    expect(safe.rotationLimits.y).toEqual({ min: -2, max: 2 });
    expect(safe.diagnostics.axis.y.maxTick).toBeGreaterThan(safe.diagnostics.axis.z.maxTick);

    const repeat = plot3d.resolveRotationSafeViewport({
      width: 311,
      height: 233,
      axisLabels: { x: 'PSD95_N', y: 'SYP_N', z: 'CaNA_N' },
      axisTicks: { x: [-100, 0, 100], y: [-1000, 0, 1000], z: [-1, 0, 1] },
      fontSize: 12,
      tickFontSize: 12,
      axisStrokeWidth: 3,
      chartStyle,
      rotationLimits: { x: { min: -1, max: 1 }, y: { min: -2, max: 2 }, z: { min: 0, max: 0.5 } }
    });
    expect(repeat).toEqual(safe);
  });

  it('uses the safe viewport reserve once when sizing the projector margins', () => {
    const { plot3d } = global.Shared;
    const safe = plot3d.resolveRotationSafeViewport({
      width: 320,
      height: 240,
      axisLabels: { x: 'X', y: 'Y', z: 'Z' },
      axisTicks: { x: [-1, 0, 1], y: [-1, 0, 1], z: [-1, 0, 1] },
      fontSize: 12,
      chartStyle: { measureText: text => String(text).length * 7 }
    });

    expect(plot3d.resolveRotationSafeMargin({
      margin: { top: 1, right: 2, bottom: 3, left: 4 },
      safeViewport: safe
    })).toEqual({
      top: safe.reserve,
      right: safe.reserve,
      bottom: safe.reserve,
      left: safe.reserve
    });
  });

  it('does not turn a long axis title into radial 3D margin', () => {
    const { plot3d } = global.Shared;
    const chartStyle = {
      makeFont: size => `${size}px Test`,
      measureText: (text, font) => String(text).length * Number.parseFloat(font) * 0.7,
      resolveTickLabelGap: () => 4
    };
    const options = {
      width: 300,
      height: 300,
      axisLabels: { x: 'X', y: 'Y', z: 'Z' },
      axisTicks: { x: [-1, 0, 1], y: [-1, 0, 1], z: [-1, 0, 1] },
      fontSize: 12,
      tickFontSize: 12,
      chartStyle
    };
    const short = plot3d.resolveRotationSafeViewport({
      ...options,
      titleBlocks: {
        xTitle: { text: 'X', fontSize: 12 },
        yTitle: { text: 'Y', fontSize: 12 },
        zTitle: { text: 'Z', fontSize: 12 }
      }
    });
    const long = plot3d.resolveRotationSafeViewport({
      ...options,
      titleBlocks: {
        xTitle: { text: 'A very long X axis title', fontSize: 12 },
        yTitle: { text: 'Y', fontSize: 12 },
        zTitle: { text: 'Z', fontSize: 12 }
      }
    });
    expect(long.reserve - short.reserve).toBeLessThan(12);
  });

  it('applies screen-space yaw and pitch updates while dragging', () => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setPointerCapture = () => {};
    svg.releasePointerCapture = () => {};
    const initialRotationX = Math.PI * 0.6;
    const rotationScale = 0.01;
    const state = plot3d.createRotationState({ x: initialRotationX, y: 0 });
    plot3d.attachRotationControls(svg, { state, rotationScale, debugLabel: 'test-drag' });
    svg.dispatchEvent(createPointerEvent('pointerdown', { pointerId: 1, clientX: 0, clientY: 0 }));
    const firstDx = 10;
    svg.dispatchEvent(createPointerEvent('pointermove', { pointerId: 1, clientX: firstDx, clientY: 0 }));
    expect(state.y).toBeGreaterThan(0);
    const beforeVertical = state.x;
    const dy = -10;
    svg.dispatchEvent(createPointerEvent('pointermove', { pointerId: 1, clientX: firstDx, clientY: dy }));
    const deltaPitch = state.x - beforeVertical;
    expect(Math.abs(deltaPitch)).toBeGreaterThan(0.05);
    svg.dispatchEvent(createPointerEvent('pointerup', { pointerId: 1, clientX: firstDx, clientY: dy }));
  });

  it('keeps horizontal rotation responsive after steep pitch', () => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setPointerCapture = () => {};
    svg.releasePointerCapture = () => {};
    const rotationScale = 0.02;
    const state = plot3d.createRotationState();
    plot3d.attachRotationControls(svg, { state, rotationScale, debugLabel: 'steep-drag' });
    svg.dispatchEvent(createPointerEvent('pointerdown', { pointerId: 7, clientX: 0, clientY: 0 }));
    const pitchDy = Math.PI / rotationScale / 2;
    svg.dispatchEvent(createPointerEvent('pointermove', { pointerId: 7, clientX: 0, clientY: pitchDy }));
    const beforeQuat = { ...state.quaternion };
    svg.dispatchEvent(createPointerEvent('pointermove', { pointerId: 7, clientX: 40, clientY: pitchDy }));
    const dot =
      beforeQuat.w * state.quaternion.w +
      beforeQuat.x * state.quaternion.x +
      beforeQuat.y * state.quaternion.y +
      beforeQuat.z * state.quaternion.z;
    expect(Math.abs(dot)).toBeLessThan(0.99);
    svg.dispatchEvent(createPointerEvent('pointerup', { pointerId: 7, clientX: 40, clientY: pitchDy }));
  });

  it('projects rotated points within expected bounds', () => {
    const { plot3d } = global.Shared;
    const rotatedPoints = [
      { x: -1, y: -1, z: -1 },
      { x: 1, y: 1, z: 1 }
    ];
    const rotatedCorners = [
      { x: -1, y: -1, z: -1 },
      { x: 1, y: -1, z: -1 },
      { x: -1, y: 1, z: -1 },
      { x: 1, y: 1, z: -1 },
      { x: -1, y: -1, z: 1 },
      { x: 1, y: -1, z: 1 },
      { x: -1, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 }
    ];
    const projector = plot3d.createProjector({
      rotatedPoints,
      rotatedCorners,
      width: 300,
      height: 200,
      margin: { top: 10, right: 15, bottom: 20, left: 25 }
    });
    expect(projector.bounds.minX).toBeCloseTo(-1);
    expect(projector.bounds.maxY).toBeCloseTo(1);
    const projectedA = projector.project(rotatedPoints[0]);
    const projectedB = projector.project(rotatedPoints[1]);
    expect(projectedA.x).toBeGreaterThanOrEqual(25);
    expect(projectedA.y).toBeGreaterThanOrEqual(10);
    expect(projectedB.x).toBeLessThanOrEqual(300 - 15);
    expect(projectedB.y).toBeLessThanOrEqual(200 - 20);
  });

  it('centers projected points within the available vertical plot area', () => {
    const { plot3d } = global.Shared;
    const projector = plot3d.createProjector({
      rotatedPoints: [
        { x: -4, y: -1, z: 0 },
        { x: 4, y: 1, z: 0 }
      ],
      width: 300,
      height: 300,
      margin: { top: 20, right: 20, bottom: 20, left: 20 }
    });

    const low = projector.project({ x: -4, y: -1, z: 0 });
    const high = projector.project({ x: 4, y: 1, z: 0 });

    expect(high.y).toBeCloseTo(117.5);
    expect(low.y).toBeCloseTo(182.5);
    expect(projector.offsets.y).toBeCloseTo(117.5);
  });

  it('styles frame edges differently for foreground and background', () => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axisGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svg.appendChild(axisGroup);
    const axisRanges = {
      x: { min: -1, max: 1 },
      y: { min: -1, max: 1 },
      z: { min: -1, max: 1 }
    };
    const allCorners = [
      { x: axisRanges.x.min, y: axisRanges.y.min, z: axisRanges.z.min },
      { x: axisRanges.x.max, y: axisRanges.y.min, z: axisRanges.z.min },
      { x: axisRanges.x.min, y: axisRanges.y.max, z: axisRanges.z.min },
      { x: axisRanges.x.max, y: axisRanges.y.max, z: axisRanges.z.min },
      { x: axisRanges.x.min, y: axisRanges.y.min, z: axisRanges.z.max },
      { x: axisRanges.x.max, y: axisRanges.y.min, z: axisRanges.z.max },
      { x: axisRanges.x.min, y: axisRanges.y.max, z: axisRanges.z.max },
      { x: axisRanges.x.max, y: axisRanges.y.max, z: axisRanges.z.max }
    ];
    const rotation = { x: Math.PI / 5, y: Math.PI / 4 };
    const rotatePoint = (pt) => plot3d.rotatePoint(pt, rotation);
    const rotatedCorners = allCorners.map(rotatePoint);
    const projector = plot3d.createProjector({
      rotatedCorners,
      width: 320,
      height: 240,
      margin: { top: 12, right: 12, bottom: 12, left: 12 }
    });
    plot3d.renderAxesAndGrid({
      svg,
      rotation,
      rotatePoint,
      project: projector.project,
      axisRanges,
      axisTicks: {},
      axisLabels: {},
      showGrid: false,
      showPanes: false,
      axisTarget: axisGroup,
      showFrame: true,
      frameBackDash: [5, 3],
      frameBackOpacity: 0.25,
      debugLabel: 'frame-style-test'
    });
    const frameLines = Array.from(axisGroup.querySelectorAll('line')).filter((line) => line.getAttribute('data-frame-edge'));
    const frontEdges = frameLines.filter((line) => line.getAttribute('data-frame-edge') === 'front');
    const backEdges = frameLines.filter((line) => line.getAttribute('data-frame-edge') === 'back');
    expect(frontEdges.length).toBeGreaterThan(0);
    expect(backEdges.length).toBeGreaterThan(0);
    expect(axisGroup.querySelector('line[data-axis-line="1"][data-axis-key="x"]')).not.toBeNull();
    expect(axisGroup.querySelector('line[data-axis-line="1"][data-axis-key="y"]')).not.toBeNull();
    expect(axisGroup.querySelector('line[data-axis-line="1"][data-axis-key="z"]')).not.toBeNull();
    backEdges.forEach((line) => {
      expect(line.getAttribute('stroke-dasharray')).toBe('5 3');
      expect(Number(line.getAttribute('stroke-opacity'))).toBeCloseTo(0.25);
    });
    frontEdges.forEach((line) => {
      expect(line.getAttribute('stroke-dasharray')).toBeNull();
    });
  });

  it('renders each homogeneous 3D grid class as compound paths while keeping frame and axis lines independent', () => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const gridTarget = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const axisTarget = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svg.appendChild(gridTarget);
    svg.appendChild(axisTarget);
    const axisRanges = {
      x: { min: -1, max: 1 },
      y: { min: -1, max: 1 },
      z: { min: -1, max: 1 }
    };

    plot3d.renderAxesAndGrid({
      svg,
      rotatePoint: point => point,
      project: point => ({ x: 100 + point.x * 25 + point.z * 5, y: 100 - point.y * 25 - point.z * 5, depth: point.z }),
      axisRanges,
      axisTicks: { x: [-1, 0, 1], y: [-1, 0, 1], z: [-1, 0, 1] },
      axisLabels: { x: 'X', y: 'Y', z: 'Z' },
      gridTarget,
      axisTarget,
      showGrid: true,
      showFrame: true,
      showPanes: false
    });

    const gridPaths = Array.from(gridTarget.querySelectorAll('path[data-grid-control="1"][data-plot3d-grid-role]'));
    expect(gridPaths.length).toBe(18);
    expect(gridTarget.querySelectorAll('line[data-grid-control="1"]').length).toBe(0);
    gridPaths.forEach(path => {
      const d = String(path.getAttribute('d') || '');
      const commandCount = (d.match(/\bM\s/g) || []).length;
      expect(commandCount).toBe(Number(path.getAttribute('data-plot3d-compound-segment-count')));
      expect(commandCount).toBeGreaterThan(0);
    });
    expect(axisTarget.querySelectorAll('line[data-frame-edge]').length).toBeGreaterThan(0);
    expect(axisTarget.querySelectorAll('line[data-axis-line="1"]').length).toBeGreaterThanOrEqual(3);
  });

  it('exposes 3D axis tick labels before final collision layout so components can bind graph font controls', () => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axisRanges = {
      x: { min: -1, max: 1 },
      y: { min: -1, max: 1 },
      z: { min: -1, max: 1 }
    };
    const markedTicks = [];

    plot3d.renderAxesAndGrid({
      svg,
      rotatePoint: point => point,
      project: point => ({ x: 100 + point.x * 25, y: 100 - point.y * 25, depth: point.z }),
      axisRanges,
      axisTicks: { x: [-1, 0, 1], y: [-1, 0, 1], z: [-1, 0, 1] },
      axisLabels: { x: 'X', y: 'Y', z: 'Z' },
      fontSize: 12,
      tickFontSize: 10,
      showGrid: false,
      showFrame: false,
      showPanes: false,
      onAxisTickLabel: (node, axisKey, labelText, tickValue) => {
        node.dataset.boundTickRole = `${axisKey}Tick`;
        node.setAttribute('font-size', '21px');
        markedTicks.push({ node, axisKey, labelText, tickValue });
      }
    });

    const tickLabels = Array.from(svg.querySelectorAll('[data-axis-tick-label]'));
    expect(tickLabels.length).toBe(markedTicks.length);
    expect(tickLabels.length).toBeGreaterThan(0);
    tickLabels.forEach(node => {
      expect(node.dataset.boundTickRole).toMatch(/^[xyz]Tick$/);
      expect(node.getAttribute('font-size')).toBe('21px');
    });
  });

  it.each([
    { fontSize: 12, expectedGap: 2 },
    { fontSize: 16, expectedGap: 3 },
    { fontSize: 24, expectedGap: 4 },
    { fontSize: 16, axisTitleGap: 6, expectedGap: 6 },
    { fontSize: 16, axisTitleGap: 0, expectedGap: 0 }
  ])('keeps one exact tick-to-title gap at oblique angles: %o', ({ fontSize, axisTitleGap, expectedGap }) => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const project = point => ({ x: 100 + point.x * 30 + point.y * 8 + point.z * 20, y: 100 + point.x * 25 - point.y * 30 - point.z * 12, depth: point.z });
    plot3d.renderAxesAndGrid({
      svg,
      rotatePoint: point => point,
      project,
      axisRanges: { x: { min: -1, max: 1 }, y: { min: -1, max: 1 }, z: { min: -1, max: 1 } },
      axisTicks: { x: [-1], y: [-1], z: [-1] },
      axisLabels: { x: 'X', y: 'Y', z: 'Z' },
      tickLength: 5,
      tickLabelGap: 4,
      fontSize,
      axisTitleGap,
      showGrid: false,
      showFrame: false,
      showPanes: false,
      createElement: (tag, attrs, text, target) => {
        const node = document.createElementNS(svg.namespaceURI, tag);
        Object.entries(attrs || {}).forEach(([key, value]) => node.setAttribute(key, value));
        node.textContent = text || '';
        if(tag === 'text'){
          node.getBBox = () => {
            const width = node.textContent.length * 7;
            return { x: Number(node.getAttribute('x')) - width / 2, y: Number(node.getAttribute('y')) - 6, width, height: 12 };
          };
        }
        (target || svg).appendChild(node);
        return node;
      }
    });
    for(const axis of ['x', 'y', 'z']){
      const line = svg.querySelector(`[data-axis-line][data-axis-key="${axis}"]`);
      const start = { x: Number(line.getAttribute('x1')), y: Number(line.getAttribute('y1')) };
      const end = { x: Number(line.getAttribute('x2')), y: Number(line.getAttribute('y2')) };
      const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      let normal = { x: -(end.y - start.y) / length, y: (end.x - start.x) / length };
      if(normal.x * (100 - midpoint.x) + normal.y * (100 - midpoint.y) > 0){
        normal = { x: -normal.x, y: -normal.y };
      }
      const tick = svg.querySelector(`[data-axis-tick-label][data-axis-key="${axis}"]`);
      const x = Number(tick.getAttribute('x'));
      const y = Number(tick.getAttribute('y'));
      const angle = Number(tick.getAttribute('transform').match(/rotate\(([^ ]+)/)[1]) * Math.PI / 180;
      const box = tick.getBBox();
      const projections = [box.x, box.x + box.width].flatMap(cx => [box.y, box.y + box.height].map(cy => {
        const px = x + (cx - x) * Math.cos(angle) - (cy - y) * Math.sin(angle);
        const py = y + (cx - x) * Math.sin(angle) + (cy - y) * Math.cos(angle);
        return (px - start.x) * normal.x + (py - start.y) * normal.y;
      }));
      expect(Math.min(...projections)).toBeCloseTo(9, 6);
      const title = svg.querySelector(`[data-axis-label][data-axis-key="${axis}"]`);
      const titleX = Number(title.getAttribute('x'));
      const titleY = Number(title.getAttribute('y'));
      const titleAngle = Number(title.getAttribute('transform').match(/rotate\(([^ ]+)/)[1]) * Math.PI / 180;
      const titleBox = title.getBBox();
      const titleProjections = [titleBox.x, titleBox.x + titleBox.width].flatMap(cx => [titleBox.y, titleBox.y + titleBox.height].map(cy => {
        const px = titleX + (cx - titleX) * Math.cos(titleAngle) - (cy - titleY) * Math.sin(titleAngle);
        const py = titleY + (cx - titleX) * Math.sin(titleAngle) + (cy - titleY) * Math.cos(titleAngle);
        return (px - midpoint.x) * normal.x + (py - midpoint.y) * normal.y;
      }));
      expect(Math.min(...titleProjections)).toBeCloseTo(Math.max(...projections) + expectedGap, 6);
    }
  });

  it('keeps axis titles and tick labels inside the requested label layer', () => {
    const { plot3d } = global.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const labelLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svg.appendChild(labelLayer);

    plot3d.renderAxesAndGrid({
      svg,
      rotatePoint: point => point,
      project: point => ({ x: 100 + point.x * 25 + point.z * 15, y: 100 - point.y * 25 - point.z * 15, depth: point.z }),
      axisRanges: {
        x: { min: -1, max: 1 },
        y: { min: -1, max: 1 },
        z: { min: -1, max: 1 }
      },
      axisTicks: { x: [-1, 0, 1], y: [-1, 0, 1], z: [-1, 0, 1] },
      axisLabels: { x: 'X', y: 'Y', z: 'Z' },
      labelTarget: labelLayer,
      showGrid: false,
      showFrame: false,
      showPanes: false
    });

    expect(labelLayer.querySelectorAll('[data-axis-label]').length).toBe(3);
    expect(labelLayer.querySelectorAll('[data-axis-tick-label]').length).toBeGreaterThan(0);
    expect(svg.querySelectorAll(':scope > [data-axis-label]').length).toBe(0);
    expect(svg.querySelectorAll(':scope > [data-axis-tick-label]').length).toBe(0);
  });

  it('keeps collapsed axis geometry without inventing overlapping annotations', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    global.Shared.plot3d.renderAxesAndGrid({
      svg,
      rotatePoint: point => point,
      project: point => ({ x: 100 + point.x * 50, y: 100 - point.y * 50, depth: point.z }),
      axisRanges: { x: { min: -1, max: 1 }, y: { min: -1, max: 1 }, z: { min: -1, max: 1 } },
      axisTicks: { z: [-1, 0, 1] },
      showFrame: false,
      showGrid: false
    });
    expect(svg.querySelector('[data-axis-line][data-axis-key="z"]')).not.toBeNull();
    expect(svg.querySelector('[data-axis-label][data-axis-key="z"]')).toBeNull();
    expect(svg.querySelector('[data-axis-tick-label][data-axis-key="z"]')).toBeNull();
    expect(svg.querySelectorAll('[data-axis-label]').length).toBe(2);
  });

  it('thins dense ticks using the bound font while retaining endpoints and axis geometry', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    global.Shared.plot3d.renderAxesAndGrid({
      svg,
      rotatePoint: point => point,
      project: point => ({ x: 150 + point.x * 100, y: 150 - point.y * 100, depth: point.z }),
      axisRanges: { x: { min: -1, max: 1 }, y: { min: -1, max: 1 }, z: { min: -1, max: 1 } },
      axisTicks: { x: Array.from({ length: 21 }, (_, index) => (index - 10) / 10) },
      onAxisTickLabel: node => node.setAttribute('font-size', '24'),
      showFrame: false,
      showGrid: false
    });
    const ticks = Array.from(svg.querySelectorAll('[data-axis-tick-label][data-axis-key="x"]'));
    const visible = ticks.filter(node => node.getAttribute('display') !== 'none');
    expect(visible.length).toBeGreaterThan(2);
    expect(visible.length).toBeLessThan(ticks.length);
    expect(visible).toContain(ticks[0]);
    expect(visible).toContain(ticks[ticks.length - 1]);
    const axis = svg.querySelector('[data-axis-line][data-axis-key="x"]');
    expect(Math.abs(Number(axis.getAttribute('x2')) - Number(axis.getAttribute('x1')))).toBe(200);
  });

});
