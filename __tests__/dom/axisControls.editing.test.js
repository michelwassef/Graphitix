// Shared axis-control wheel gestures should coalesce into undoable edits.

let previousMain;
let previousComponents;
beforeEach(() => {
  previousMain = window.Main;
  previousComponents = window.Components;
  window.Main = { session: { getActiveTab: () => ({ id: 'tab-a' }) } };
});
afterEach(() => {
  window.Main = previousMain;
  window.Components = previousComponents;
});

describe('axisControls — generic numeric wheel editing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    window.Shared?.workspaceToolbar?.flushNumericWheelGesture?.({ commit: false, reason: 'test-cleanup' });
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  test('hover-wheel delegates one prepared interval commit and retains tick length history', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/styleUndo.js');

    const recorded = [];
    window.Shared.undoManager = {
      recordStateChange: entry => recorded.push(entry)
    };
    require('../../js/shared/axisControls.js');

    const host = document.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = 'test';
    document.body.appendChild(host);

    const ownerRoot = document.createElement('div');
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axis = document.createElementNS(svg.namespaceURI, 'line');
    svg.appendChild(axis);
    ownerRoot.appendChild(svg);
    document.body.appendChild(ownerRoot);

    let tickInterval = 10;
    let tickOrigin = null;
    const commitOrigin = jest.fn(value => { tickOrigin = value; });
    let tickLength = 6;
    const commitInterval = jest.fn(value => {
      if(value === tickInterval) return false;
      const previous = tickInterval;
      tickInterval = value;
      recorded.push({ label: 'prepared:y:tick', from: previous, to: value });
      return true;
    });
    window.Shared.axisControls.registerAxisElement(axis, {
      axis: 'y',
      scopeId: 'test',
      getTickInterval: () => tickInterval,
      getEffectiveTickInterval: () => tickInterval ?? 12,
      onTickIntervalChange: commitInterval,
      getTickOrigin: () => tickOrigin,
      onTickOriginChange: commitOrigin,
      isTickIntervalEnabled: () => true,
      getMajorTickLength: () => tickLength,
      onMajorTickLengthChange: value => { tickLength = value; },
      getThickness: () => 1,
      getColor: () => '#000000',
      onThicknessChange: () => {},
      onColorChange: () => {}
    });

    axis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const intervalInput = host.querySelector(
      '.axis-controls-panel__field--tick-interval input[type="number"]'
    );
    const tickLengthInput = host.querySelector(
      '.axis-controls-panel__field--major-tick-length input[type="number"]'
    );
    const toolbarApi = window.Shared.workspaceToolbar;
    expect(intervalInput.value).toBe('10');
    expect(tickLengthInput.value).toBe('6');

    const wheelEvent = deltaY => ({ deltaY, preventDefault: jest.fn() });
    toolbarApi.handleNumericWheelEvent(wheelEvent(-100), intervalInput);
    toolbarApi.handleNumericWheelEvent(wheelEvent(-100), intervalInput);
    expect(intervalInput.value).toBe('12');
    expect(tickInterval).toBe(10);
    jest.advanceTimersByTime(0);
    expect(tickInterval).toBe(10);
    expect(commitInterval).not.toHaveBeenCalled();
    expect(recorded).toHaveLength(0);
    toolbarApi.flushNumericWheelGesture({ commit: false, reason: 'test-cancel' });
    expect(intervalInput.value).toBe('10');
    expect(tickInterval).toBe(10);
    expect(commitInterval).not.toHaveBeenCalled();
    toolbarApi.handleNumericWheelEvent(wheelEvent(-100), intervalInput);
    toolbarApi.handleNumericWheelEvent(wheelEvent(-100), intervalInput);
    jest.advanceTimersByTime(0);

    // Starting a gesture on another control commits the previous one first.
    toolbarApi.handleNumericWheelEvent(wheelEvent(100), tickLengthInput);
    expect(commitInterval).toHaveBeenCalledTimes(1);
    expect(commitInterval).toHaveBeenCalledWith(12, 'y');
    expect(recorded.map(entry => entry.label)).toEqual(['prepared:y:tick']);
    expect(tickLengthInput.value).toBe('5');
    jest.advanceTimersByTime(0);
    expect(tickLength).toBe(5);
    expect(recorded).toHaveLength(1);

    jest.advanceTimersByTime(toolbarApi.numericWheelCommitDelayMs);
    expect(recorded.map(entry => entry.label)).toEqual([
      'prepared:y:tick',
      'axis:test:y:majorTickLength'
    ]);
    expect(recorded[0].from).toBe(10);
    expect(recorded[0].to).toBe(12);
    expect(recorded[1].from).toBe(6);
    expect(recorded[1].to).toBe(5);
    const originInput = host.querySelector('.axis-controls-panel__field--tick-origin input');
    expect(originInput.value).toBe('');
    expect(originInput.placeholder).toBe('Auto');
    originInput.value = '-2.5';
    originInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(commitOrigin).not.toHaveBeenCalled();
    originInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(commitOrigin).toHaveBeenLastCalledWith(-2.5, 'y');
    expect(tickOrigin).toBe(-2.5);
    originInput.value = '0';
    originInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(tickOrigin).toBe(0);
    originInput.value = '';
    originInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(tickOrigin).toBeNull();
    expect(recorded).toHaveLength(2);
    // Typing the same displayed automatic value is an intentional
    // authority change even when the browser emits no change event.
    tickInterval = null;
    expect(window.Shared.axisControls.refreshActivePanel()).toBe(true);
    jest.advanceTimersByTime(0);
    expect(intervalInput.value).toBe('12');
    expect(intervalInput.dataset.usesDefault).toBe('1');
    commitInterval.mockClear();
    intervalInput.focus();
    intervalInput.value = '1';
    intervalInput.dispatchEvent(new Event('input', { bubbles: true }));
    intervalInput.value = '12';
    intervalInput.dispatchEvent(new Event('input', { bubbles: true }));
    intervalInput.blur();
    expect(commitInterval).toHaveBeenCalledTimes(1);
    expect(tickInterval).toBe(12);
    expect(intervalInput.dataset.usesDefault).toBe('0');
  });
});


describe('axisControls — X tick label angle editing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    window.Shared?.workspaceToolbar?.flushNumericWheelGesture?.({ commit: false, reason: 'test-cleanup' });
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  test('shows the angle control only for supported X axes and records one undoable wheel edit', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/styleUndo.js');
    require('../../js/shared/chartStyle.js');

    const recorded = [];
    window.Shared.undoManager = {
      recordStateChange: entry => recorded.push(entry)
    };
    require('../../js/shared/axisControls.js');

    const host = document.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = 'test';
    document.body.appendChild(host);

    const ownerRoot = document.createElement('div');
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const xAxis = document.createElementNS(svg.namespaceURI, 'line');
    svg.appendChild(xAxis);
    ownerRoot.appendChild(svg);
    document.body.appendChild(ownerRoot);

    let labelAngle = null;
    window.Shared.axisControls.registerAxisElement(xAxis, {
      axis: 'x',
      scopeId: 'test',
      tabId: 'tab-a',
      getTickInterval: () => null,
      onTickIntervalChange: () => {},
      getTickLabelAngle: () => labelAngle,
      onTickLabelAngleChange: value => { labelAngle = value; },
      isTickLabelAngleSupported: () => true,
      getThickness: () => 1,
      getColor: () => '#000000',
      onThicknessChange: () => {},
      onColorChange: () => {}
    });

    xAxis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const angleField = host.querySelector('.axis-controls-panel__field--tick-label-angle');
    const angleInput = angleField?.querySelector('input[type="number"]');
    expect(angleField?.hidden).toBe(false);
    expect(angleInput).toBeTruthy();
    expect(angleInput.value).toBe('');
    expect(angleInput.placeholder).toBe('Auto');
    expect(angleInput.min).toBe('-90');
    expect(angleInput.max).toBe('90');

    labelAngle = 0;
    expect(window.Shared.axisControls.refreshActivePanel()).toBe(true);
    jest.advanceTimersByTime(0);
    expect(angleInput.value).toBe('0');

    const toolbarApi = window.Shared.workspaceToolbar;
    toolbarApi.handleNumericWheelEvent({ deltaY: 100, preventDefault: jest.fn() }, angleInput);
    expect(angleInput.value).toBe('-5');
    jest.advanceTimersByTime(0);
    expect(labelAngle).toBe(-5);
    jest.advanceTimersByTime(toolbarApi.numericWheelCommitDelayMs);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].label).toBe('axis:test:x:tickLabelAngle');
    expect(recorded[0].from).toBe(0);
    expect(recorded[0].to).toBe(-5);
  });
});


describe('axisControls — thickness wheel commit', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    window.Shared?.workspaceToolbar?.flushNumericWheelGesture?.({ commit: false, reason: 'test-cleanup' });
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  test('wheel thickness uses the declared quarter-pixel step and records one edit for the burst', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/styleUndo.js');

    const recorded = [];
    window.Shared.undoManager = {
      recordStateChange: entry => recorded.push(entry)
    };
    require('../../js/shared/axisControls.js');

    const host = document.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = 'test';
    document.body.appendChild(host);

    const ownerRoot = document.createElement('div');
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axis = document.createElementNS(svg.namespaceURI, 'line');
    svg.appendChild(axis);
    ownerRoot.appendChild(svg);
    document.body.appendChild(ownerRoot);

    let thickness = 1;
    window.Shared.axisControls.registerAxisElement(axis, {
      axis: 'y',
      scopeId: 'test',
      getThickness: () => thickness,
      getColor: () => '#000000',
      onThicknessChange: value => { thickness = value; },
      onColorChange: () => {}
    });

    axis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const chip = host.querySelector('.shared-border-style-chip');
    expect(chip).toBeTruthy();
    expect(host.querySelector('.axis-controls-panel__field--style input[type="number"]').min).toBe('0.25');

    for(let i = 0; i < 3; i += 1){
      chip.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
    }

    expect(thickness).toBe(1);
    jest.advanceTimersByTime(0);
    expect(thickness).toBe(1.75);
    expect(recorded).toHaveLength(0);

    jest.advanceTimersByTime(window.Shared.workspaceToolbar.numericWheelCommitDelayMs);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].label).toBe('axis:test:y:thickness');
    expect(recorded[0].from).toBe(1);
    expect(recorded[0].to).toBe(1.75);

    recorded[0].apply(recorded[0].from, 'undo');
    expect(thickness).toBe(1);
    recorded[0].apply(recorded[0].to, 'redo');
    expect(thickness).toBe(1.75);
  });

  test('a Prism minimum rejects an unrepresentable width and accepts the exact native minimum', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/styleUndo.js');

    const recorded = [];
    window.Shared.undoManager = { recordStateChange: entry => recorded.push(entry) };
    const ownerTabs = [
      { id: 'tab-a', type: 'box', prismBinding: { sourceFormat: 'prism', savebackProof: {
        axisThicknessSupported: true, prismAxisThicknessPoints: 1
      } } },
      { id: 'tab-b', type: 'box' }
    ];
    let activeTabId = 'tab-a';
    window.Main.session.getActiveTab = () => ({ id: activeTabId });
    window.Main.session.workspaceState = { tabs: ownerTabs };
    window.Shared.prismCodec = { capabilities: { axisThickness: {
      pointRange: { min: 0.5 }, importCalibration: { slope: 0.9576, intercept: 0.9592 }
    } } };
    require('../../js/shared/axisControls.js');

    const host = document.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = 'test';
    document.body.appendChild(host);
    const ownerRoot = document.createElement('div');
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axis = document.createElementNS(svg.namespaceURI, 'line');
    svg.appendChild(axis);
    ownerRoot.appendChild(svg);
    document.body.appendChild(ownerRoot);
    const localRoot = document.createElement('div');
    localRoot.dataset.workspaceTabId = 'tab-b';
    const localSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const localAxis = document.createElementNS(localSvg.namespaceURI, 'line');
    localSvg.appendChild(localAxis);
    localRoot.appendChild(localSvg);
    document.body.appendChild(localRoot);

    let thickness = 1.9168;
    let localThickness = 2;
    const minimumMessage = "Prism's minimum is 1.4380 px (0.5 pt).";
    window.Shared.axisControls.registerAxisElement(axis, {
      axis: 'y', scopeId: 'test', tabId: 'tab-a',
      getThickness: () => thickness,
      getColor: () => '#000000',
      onThicknessChange: value => { thickness = value; },
      onColorChange: () => {}
    });
    window.Shared.axisControls.registerAxisElement(localAxis, {
      axis: 'y', scopeId: 'test', tabId: 'tab-b',
      getThickness: () => localThickness,
      getColor: () => '#000000',
      onThicknessChange: value => { localThickness = value; },
      onColorChange: () => {}
    });

    axis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const input = host.querySelector('.axis-controls-panel__field--style input[type="number"]');
    expect(input.min).toBe('1.438');
    expect(input.step).toBe('any');
    expect(input.dataset.wheelStep).toBe('0.25');
    expect(input.title).toBe(minimumMessage);
    expect(input.value).toBe('1.9168');
    expect(input.validity.valid).toBe(true);

    input.value = '1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(thickness).toBe(1.9168);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.validationMessage).toBe(minimumMessage);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(thickness).toBe(1.9168);
    expect(input.value).toBe('1.9168');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(recorded).toHaveLength(0);

    input.value = '1.438';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(thickness).toBe(1.438);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(recorded).toHaveLength(1);
    expect(recorded[0].from).toBe(1.9168);
    expect(recorded[0].to).toBe(1.438);

    activeTabId = 'tab-b';
    localAxis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(input.min).toBe('0.25');
    expect(input.step).toBe('0.25');
    expect(input.title).toBe('');
    expect(input.value).toBe('2');
  });
});


describe('axisControls — axis length wheel gesture', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    window.Shared?.workspaceToolbar?.flushNumericWheelGesture?.({ commit: false, reason: 'test-cleanup' });
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  test('canonical untransformed axes use renderer coordinates, not quantized viewport matrices', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/axisControls.js');
    const box = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const group = document.createElementNS(svg.namespaceURI, 'g');
    const makeAxis = (axis, length) => {
      const line = document.createElementNS(svg.namespaceURI, 'line');
      line.setAttribute('data-axis-control', '1');
      line.setAttribute('data-axis-key', axis);
      line.setAttribute('x1', '36');
      line.setAttribute('y1', '38');
      line.setAttribute('x2', String(36 + (axis === 'x' ? length : 0)));
      line.setAttribute('y2', String(38 + (axis === 'y' ? length : 0)));
      line.getBoundingClientRect = () => ({width: axis === 'x' ? length * 0.83 : 1,
        height: axis === 'y' ? length * 0.83 : 1});
      // Firefox can quantize the root and descendant CTMs independently.
      line.getCTM = () => ({ a: axis === 'x' ? 0.82998783 : 0.83, b: 0, c: 0, d: 0.82998783 });
      group.appendChild(line);
      return line;
    };
    const x = makeAxis('x', 226);
    makeAxis('y', 287.84);
    svg.getCTM = () => ({ inverse: () => ({ multiply: matrix => ({
      a: matrix.a / 0.83, b: 0, c: 0, d: matrix.d / 0.83
    }) }) });
    svg.appendChild(group);
    box.appendChild(svg);
    document.body.appendChild(box);
    const measure = () => window.Shared.axisControls.measureCanonicalAxes(box);
    expect(measure()).toMatchObject({ x: 226, y: 287.84 });
    // Renderer-local transforms still count toward physical axis length.
    group.setAttribute('transform', 'scale(2)');
    x.getCTM = () => ({ a: 1.66, b: 0, c: 0, d: 1.66 });
    expect(measure().x).toBe(452);
  });

  test('forced axis-length proportions stay checked and cannot be disabled by the toolbar', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/styleUndo.js');
    require('../../js/shared/axisControls.js');

    const host = document.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = 'test';
    document.body.appendChild(host);

    const ownerRoot = document.createElement('div');
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axis = document.createElementNS(svg.namespaceURI, 'line');
    svg.appendChild(axis);
    ownerRoot.appendChild(svg);
    document.body.appendChild(ownerRoot);

    const requests = [];
    window.Shared.axisControls.registerAxisElement(axis, {
      axis: 'x',
      scopeId: 'test',
      tabId: 'tab-a',
      getThickness: () => 1,
      getColor: () => '#000000',
      onThicknessChange: () => {},
      onColorChange: () => {},
      getAxisLength: () => 120,
      getAxisLengthBounds: () => ({ min: 20, max: 600, step: 1 }),
      onAxisLengthChange: (value, _axis, options = {}) => requests.push({ value: Number(value), preserveProportions: options.preserveProportions }),
      isAxisLengthProportionLocked: () => true
    });

    axis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const preserve = host.querySelector('.axis-controls-panel__length-preserve input[type="checkbox"]');
    const input = host.querySelector('.axis-controls-panel__field--length input[type="number"]');
    expect(preserve).toBeTruthy();
    expect(preserve.checked).toBe(true);
    expect(preserve.disabled).toBe(true);

    preserve.checked = false;
    preserve.dispatchEvent(new Event('change', { bubbles: true }));
    expect(preserve.checked).toBe(true);

    input.value = '140';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(requests).toEqual([{ value: 140, preserveProportions: true }]);
  });

  test('proportional axis-length refinement scales the frame instead of assuming a 1:1 pixel response', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/styleUndo.js');
    require('../../js/shared/axisControls.js');

    const compute = window.Shared.axisControls.computeAxisLengthResizeRequest;
    expect(typeof compute).toBe('function');

    // Synthetic PCA-like geometry: a square outer frame drives Y directly,
    // while metric X is 2.6x Y. The former additive correction diverges here
    // because +1 frame px moves X by >2 px. Measured secant refinement converges.
    const inset = 160;
    const metricAspect = 2.6;
    const requested = 760;
    let size = { width: 427, height: 427 };
    const measureX = current => metricAspect * (current.height - inset);

    let previousSample = null;
    for(let pass = 0; pass < 3; pass += 1){
      const measured = measureX(size);
      if(Math.abs(measured - requested) < 0.25){
        break;
      }
      const currentBasis = size.width;
      const plan = compute({
        axis: 'x',
        requestedLength: requested,
        currentAxisLength: measured,
        currentSize: size,
        preserveProportions: true,
        previousSample
      });
      expect(plan).toBeTruthy();
      expect(plan.axis).toBe('both');
      expect(plan.width / plan.height).toBeCloseTo(1, 12);
      previousSample = { basis: currentBasis, length: measured };
      size = { width: plan.width, height: plan.height };
    }

    expect(Math.abs(measureX(size) - requested)).toBeLessThan(0.25);
  });

  test('coalesces rapid wheel length changes and performs one final authoritative commit', () => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/styleUndo.js');

    const recorded = [];
    window.Shared.undoManager = {
      recordStateChange: entry => recorded.push(entry)
    };
    require('../../js/shared/axisControls.js');

    const host = document.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = 'test';
    document.body.appendChild(host);

    const ownerRoot = document.createElement('div');
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axis = document.createElementNS(svg.namespaceURI, 'line');
    svg.appendChild(axis);
    ownerRoot.appendChild(svg);
    document.body.appendChild(ownerRoot);

    let axisLength = 100;
    let graphSize = { width: 400, height: 400 };
    const requests = [];
    window.Shared.axisControls.registerAxisElement(axis, {
      axis: 'y',
      scopeId: 'test',
      getThickness: () => 1,
      getColor: () => '#000000',
      onThicknessChange: () => {},
      onColorChange: () => {},
      getAxisLength: () => axisLength,
      getAxisLengthBounds: () => ({ min: 20, max: 600, step: 1 }),
      getGraphSize: () => ({ ...graphSize }),
      onAxisLengthChange: (value, _axis, options = {}) => {
        const numeric = Number(value);
        requests.push({ value: numeric, reason: options.reason, refine: options.refine, axisBasisOffsetPx: options.axisBasisOffsetPx });
        graphSize = { ...graphSize, height: graphSize.height + (numeric - axisLength) };
        axisLength = numeric;
      },
      onGraphSizeChange: value => {
        graphSize = { width: Number(value.width), height: Number(value.height) };
      }
    });

    axis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const lengthField = host.querySelector('.axis-controls-panel__field--length');
    const input = lengthField?.querySelector('input[type="number"]');
    expect(input).toBeTruthy();
    expect(input.value).toBe('100');

    const toolbarApi = window.Shared.workspaceToolbar;
    for(let i = 0; i < 5; i += 1){
      toolbarApi.handleNumericWheelEvent({ deltaY: -100, preventDefault(){} }, input);
    }
    expect(input.value).toBe('105');
    expect(requests).toEqual([]);

    jest.advanceTimersByTime(0);
    expect(requests).toEqual([
      { value: 105, reason: 'axis-length-wheel-live', refine: false, axisBasisOffsetPx: 300 }
    ]);
    expect(graphSize.height).toBe(405);
    expect(recorded).toHaveLength(0);

    jest.advanceTimersByTime(toolbarApi.numericWheelCommitDelayMs);
    expect(requests).toEqual([
      { value: 105, reason: 'axis-length-wheel-live', refine: false, axisBasisOffsetPx: 300 },
      { value: 105, reason: 'axis-length-wheel-commit', refine: true, axisBasisOffsetPx: 300 }
    ]);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].label).toBe('axis:test:y:axisLengthSize');
    expect(recorded[0].from).toEqual({ width: 400, height: 400 });
    expect(recorded[0].to).toEqual({ width: 400, height: 405 });
  });

  test.each([0.5, 1, 1.5])('canonical fallback editing at %s zoom is latest-wins and reports measured results', async zoom => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/axisControls.js');

    const readiness = [];
    window.Components = {
      hist: {
        awaitReadyForSnapshot: jest.fn()
          .mockImplementationOnce(() => new Promise(resolve => readiness.push(resolve)))
          .mockImplementationOnce(() => new Promise(resolve => readiness.push(resolve)))
          .mockResolvedValue({ ok: true })
      }
    };
    const shared = window.Shared;
    const runtimeBuckets = new Map();
    const sharedControlStores = new Map();
    shared.workspaceTabs = {
      ensureRuntimeBucket(tabId, componentKey) {
        const key = `${tabId}:${componentKey}`;
        if(!runtimeBuckets.has(key)){
          runtimeBuckets.set(key, {});
        }
        return runtimeBuckets.get(key);
      },
      ensureSharedControlState(tabId, controlKey) {
        const key = `${tabId}:${controlKey}`;
        if(!sharedControlStores.has(key)){
          sharedControlStores.set(key, {});
        }
        return sharedControlStores.get(key);
      },
      getSharedControlState(tabId, controlKey) {
        return sharedControlStores.get(`${tabId}:${controlKey}`) || null;
      }
    };
    shared.componentLifecycle = {
      scheduleComponentFrame(_owner, _componentKey, _meta, callback) {
        return setTimeout(callback, 0);
      },
      scheduleComponentTimeout(_owner, _componentKey, _meta, callback, delay) {
        return setTimeout(callback, delay);
      }
    };

    const host = document.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = 'test';
    document.body.appendChild(host);

    const ownerRoot = document.createElement('div');
    ownerRoot.dataset.workspaceTabId = 'tab-a';
    const box = document.createElement('div');
    box.className = 'svgbox';
    // The fallback axis-length editor is available only on a real shared resizable
    // box. Mirror that production contract instead of exercising a disabled input.
    box.__sharedResizableBoxApi = { getZoomLevel: () => zoom };
    let boxHeight = 120;
    let measuredAxisHeight = 90;
    box.getBoundingClientRect = () => ({
      width: 400 * zoom,
      height: boxHeight * zoom,
      left: 0,
      top: 0,
      right: 400 * zoom,
      bottom: boxHeight * zoom
    });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const axis = document.createElementNS(svg.namespaceURI, 'line');
    axis.setAttribute('x1', '0');
    axis.setAttribute('x2', '0');
    axis.setAttribute('y1', '0');
    axis.setAttribute('y2', '100');
    axis.getBoundingClientRect = () => ({
      width: 1,
      height: measuredAxisHeight * zoom,
      left: 0,
      top: 0,
      right: 1,
      bottom: measuredAxisHeight * zoom
    });
    svg.appendChild(axis);
    box.appendChild(svg);
    ownerRoot.appendChild(box);
    document.body.appendChild(ownerRoot);

    const applied = [];
    shared.applyResizableBoxSize = (_target, request) => {
      if(Number.isFinite(Number(request.height))){
        boxHeight = Number(request.height);
      }
      if(String(request.reason || '').endsWith('-refine')){
        // Simulate the renderer publishing the requested geometry after the
        // first refinement pass. Immediate input resizes intentionally leave
        // the measured axis stale so a correction is required.
        measuredAxisHeight = 120;
      }
      applied.push({
        reason: request.reason,
        height: boxHeight,
        resizePhase: request.resizePhase || null
      });
      return { width: 400, height: boxHeight };
    };

    shared.axisControls.registerAxisElement(axis, {
      axis: 'y',
      scopeId: 'test',
      tabId: 'tab-a',
      componentKey: 'hist',
      getResizeTarget: () => box,
      getThickness: () => 1,
      getColor: () => '#000000',
      onThicknessChange: () => {},
      onColorChange: () => {}
    });

    axis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const input = host.querySelector('.axis-controls-panel__field--length input[type="number"]');
    expect(input).toBeTruthy();

    // Wheel-live axis length uses the same live layout phase as a resize handle
    // and must not start a refinement chain before the burst commits.
    const toolbarApi = shared.workspaceToolbar;
    toolbarApi.handleNumericWheelEvent({ deltaY: -100, preventDefault(){} }, input);
    jest.advanceTimersByTime(0);
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({
      reason: 'axis-length-wheel-live',
      resizePhase: 'move'
    });
    jest.advanceTimersByTime(50);
    expect(applied).toHaveLength(1);
    toolbarApi.flushNumericWheelGesture({ commit: false, reason: 'test-reset' });

    applied.length = 0;
    boxHeight = 120;
    measuredAxisHeight = 90;

    input.value = '110';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const firstRequestHeight = applied.at(-1).height;
    expect(firstRequestHeight).toBe(140);
    expect(Number(input.value)).toBe(90);
    jest.advanceTimersByTime(100);
    expect(readiness).toHaveLength(1);

    // The first render has not published its final axis geometry yet. A newer
    // request arrives while the first correction chain is still pending.
    measuredAxisHeight = 105;
    input.value = '120';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const secondRequestHeight = applied.at(-1).height;
    expect(secondRequestHeight).toBe(155);
    expect(secondRequestHeight).toBeGreaterThan(firstRequestHeight);

    jest.advanceTimersByTime(100);
    expect(readiness).toHaveLength(2);
    readiness[0]({ ok: true });
    readiness[1]({ ok: true });
    await jest.advanceTimersByTimeAsync(1000);

    const immediateRequests = applied.filter(item => item.reason === 'axis-length-input');
    expect(immediateRequests).toHaveLength(2);
    const refinementHeights = applied
      .filter(item => item.reason === 'axis-length-input-refine')
      .map(item => item.height);
    // If the first generation were still alive it would first correct toward
    // the obsolete 110 px request. Only the latest 120 px generation may run.
    expect(refinementHeights).toEqual([170]);
    expect(boxHeight).toBe(170);
  });

});


test('ordinary additional marks can create and clear a stroke-free shading endpoint', () => {
  jest.resetModules();
  delete window.Shared;
  document.body.innerHTML = '';
  require('../../js/shared/workspaceToolbarAccess.js');
  require('../../js/shared/workspaceToolbar.js');
  require('../../js/shared/axisControls.js');
  const { axisControls, axisExtras } = window.Shared;
  const host = document.createElement('div');
  host.className = 'font-toolbar-host';
  host.dataset.fontToolbarScope = 'test';
  document.body.appendChild(host);
  const owner = document.createElement('div');
  owner.dataset.workspaceTabId = 'tab-a';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const axis = document.createElementNS(svg.namespaceURI, 'line');
  svg.appendChild(axis);
  owner.appendChild(svg);
  document.body.appendChild(owner);
  let entries = [];
  axisControls.registerAxisElement(axis, {
    axis: 'y', scopeId: 'test', tabId: 'tab-a',
    getThickness: () => 1, getColor: () => '#000000',
    onThicknessChange: () => {}, onColorChange: () => {},
    getAdditionalTicks: () => entries,
    onAdditionalTickAdd: () => entries.push(axisExtras.sanitizeEntry({ value: -1 })),
    onAdditionalTickChange: (_axis, index, entry) => {
      entries[index] = axisExtras.sanitizeEntry({ ...entries[index], ...entry });
    },
    onAdditionalTickRemove: (_axis, index) => entries.splice(index, 1)
  });
  axis.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const find = selector => host.querySelector(selector);
  find('.axis-controls-panel__button--additional-ticks').click();
  find('.axis-controls-panel__button--add-extra').click();
  expect(find('input[aria-label="Shade end"]').disabled).toBe(true);
  find('.axis-controls-panel__extra-row label:nth-of-type(2) input').click();
  find('.axis-controls-panel__shade-toggle input').click();
  const endpoint = find('input[aria-label="Shade end"]');
  expect(endpoint.disabled).toBe(false);
  endpoint.value = '1';
  endpoint.dispatchEvent(new Event('change', { bubbles: true }));
  expect(entries[0]).toMatchObject({ value: -1, shadeEnd: 1, shadeToNext: true, showLine: false });
  const rectangles = [];
  axisExtras.renderShading({ entries, axis: 'y', axisMin: -2, axisMax: 2,
    plotStart: 0, plotEnd: 100, toPixel: value => value * 25 + 50,
    addRect: rect => rectangles.push(rect) });
  expect(rectangles).toHaveLength(1);
  expect(rectangles[0]).toMatchObject({ y: 25, height: 50, width: 100 });
  const clear = find('input[aria-label="Shade end"]');
  clear.value = '';
  clear.dispatchEvent(new Event('change', { bubbles: true }));
  expect(entries[0]).not.toHaveProperty('shadeEnd');
  axisControls.close('test-cleanup');
  document.body.innerHTML = '';
});
