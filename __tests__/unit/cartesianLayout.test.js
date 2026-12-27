describe('Cartesian layout transaction', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Shared = {};
    require('../../js/shared/cartesianAxisPresentation.js');
    require('../../js/shared/cartesianLayout.js');
  });

  const planner = () => window.Shared.cartesianLayout;
  const baseInput = () => ({
    owner: { tabId: 'tab-a', component: 'line', generation: 7 },
    userFrame: { width: 500, height: 400 },
    baselineMargins: { top: 30, right: 20, bottom: 60, left: 70 },
    requiredMargins: { top: 30, right: 20, bottom: 60, left: 70 },
    minimumPlot: { width: 20, height: 20 }
  });

  test.each([0.75, 1, 1.25])('publishes the painted categorical rail at spacing %s without changing allocation', spacing => {
    const input = {
      ...baseInput(),
      owner: { tabId: 'tab-a', component: 'box', generation: 7 },
      // Native margins deliberately differ from the actual renderer allocation.
      userFrame: { width: 270, height: 284 },
      baselineMargins: { top: 23, right: 5, bottom: 60, left: 80 },
      renderedGeometry: {
        allocationRect: { x: 36, y: 38, width: 226, height: 192 },
        plotRect: { x: 36, y: 38, width: 226 * spacing, height: 192 }
      },
      lock: { enabled: true }
    };
    const plan = planner().planCartesianLayout(input);
    expect(plan.allocationRect).toEqual(input.renderedGeometry.allocationRect);
    expect(plan.plotRect).toEqual(input.renderedGeometry.plotRect);
    expect(plan.axisLengths).toEqual({ x: 226 * spacing, y: 192 });
    expect(plan.lock.frameInsets).toEqual({
      horizontal: 44, vertical: 92, left: 36, top: 38, right: 8, bottom: 54
    });
    expect(plan.axisFrameModel.x.fixed).toBe(44);
    expect(plan.axisFrameModel.x.count).toBeCloseTo(1 / spacing, 6);
    expect(plan.contentEnvelope.extensionRight).toBeGreaterThanOrEqual(Math.max(0, 226 * (spacing - 1)));

    const target = { x: 226 * spacing * 1.25, y: 240 };
    const frame = planner().resolveFrameSizeForAxisLengths(plan, target);
    expect(frame.width).toBeCloseTo(44 + 226 * 1.25, 3);
    expect(frame.height).toBeCloseTo(332, 6);
    const solved = planner().solveLockedUserFrame({
      userFrame: plan.userFrame,
      proposal: frame,
      axisFrameModel: plan.axisFrameModel,
      frameInsets: plan.lock.frameInsets,
      targetRatio: plan.lock.targetRatio,
      drive: 'width',
      minimumPlot: plan.minimumPlot
    });
    expect(solved.valid).toBe(true);
    const locked = planner().resolveLockedRenderGeometry({ userFrame: solved.userFrame, plan });
    expect(locked.valid).toBe(true);
    expect(locked.margins).toEqual({ left: 36, right: 8, top: 38, bottom: 54 });
    expect(locked.axisLengths.x).toBeCloseTo(target.x, 3);
    expect(locked.axisLengths.y).toBeCloseTo(target.y, 3);
    expect(locked.plotRect.width).toBeCloseTo(226 * 1.25, 3);

    const source = { dataset: {} };
    expect(planner().publishCartesianLayout(source, plan, plan.owner)).toBe(true);
    const restored = { dataset: {} };
    expect(planner().rehydratePublishedLayout(restored, source, { ...plan.owner, generation: 8 })).toBe(true);
    expect(restored.__cartesianLayoutPlan.allocationRect).toEqual(plan.allocationRect);
    expect(restored.__cartesianLayoutPlan.plotRect).toEqual(plan.plotRect);
    expect(restored.__cartesianLayoutPlan.axisFrameModel).toEqual(plan.axisFrameModel);
    expect(restored.__cartesianLayoutPlan.lock.frameInsets).toEqual(plan.lock.frameInsets);
  });

  test('offset XY geometry retains nominal allocation and publishes the effective coordinate rectangle', () => {
    const layout = planner();
    const input = {...baseInput(), axisPresentation: {frameStyle:'offset', offset:{mode:'manual',gapPx:28.8}}, lock:{enabled:true}};
    const plan = layout.planCartesianLayout(input);
    expect(plan.allocationRect).toEqual({x:70,y:30,width:410,height:310});
    expect(plan.plotRect).toEqual({x:98.8,y:30,width:381.2,height:281.2});
    expect(plan.axisLengths).toEqual({x:381.2,y:281.2});
    expect(plan.axisInset).toEqual({gapPx:28.8,requestedPx:28.8});
    expect(plan.lock.frameInsets).toEqual({horizontal:90,vertical:90,left:70,right:20,top:30,bottom:60});
    expect(plan.axisFrameModel.x.fixed).toBeCloseTo(118.8,8);
    const source={dataset:{}};
    expect(layout.publishCartesianLayout(source,plan,plan.owner)).toBe(true);
    const restored={dataset:{}};
    expect(layout.rehydratePublishedLayout(restored,source,{...plan.owner,generation:8})).toBe(true);
    expect(restored.__cartesianLayoutPlan.axisInset).toEqual(plan.axisInset);
    expect(restored.__cartesianLayoutPlan.plotRect).toEqual(plan.plotRect);
    const ratio=plan.lock.targetRatio;
    for(const x of [300,60]){
      const target={x,y:x/ratio};
      const frame=layout.resolveFrameSizeForAxisLengths(plan,target);
      const solved=layout.solveLockedUserFrame({userFrame:plan.userFrame,proposal:frame,axisFrameModel:plan.axisFrameModel,
        axisInset:plan.axisInset,frameInsets:plan.lock.frameInsets,targetRatio:ratio,drive:'width',minimumPlot:plan.minimumPlot});
      expect(solved.valid).toBe(true);
      const locked=layout.resolveLockedRenderGeometry({userFrame:solved.userFrame,plan});
      expect(locked.valid).toBe(true);
      expect(locked.axisLengths.x).toBeCloseTo(target.x,4);
      expect(locked.axisLengths.y).toBeCloseTo(target.y,4);
      expect(locked.allocationMargins).toEqual({left:70,right:20,top:30,bottom:60});
      expect(locked.ratioError).toBeLessThan(1e-6);
    }
    const constrained=layout.planCartesianLayout({...input,axisPresentation:{frameStyle:'offset',offset:{mode:'manual',gapPx:48}},
      plotConstraint:{type:'ratio',ratio:.2,fit:'contain'}});
    expect(constrained.axisLengths.x/constrained.axisLengths.y).toBeCloseTo(.2,6);
    expect(constrained.axisInset.gapPx).toBeLessThan(48);
    expect(constrained.axisInset.gapPx*3).toBeCloseTo(constrained.axisLengths.x,4);
  });

  test('transposes allocation and painted rails together without a second axis authority', () => {
    const input = {
      ...baseInput(),
      renderedGeometry: {
        allocationRect: { x: 70, y: 30, width: 410, height: 310 },
        plotRect: { x: 70, y: 30, width: 205, height: 310 }
      }
    };
    const normal = planner().planCartesianLayout(input);
    const flipped = planner().planCartesianLayout(planner().transposeCartesianLayout(input));
    expect(flipped.allocationRect).toEqual({ x: 30, y: 70, width: 310, height: 410 });
    expect(flipped.plotRect).toEqual({ x: 30, y: 70, width: 310, height: 205 });
    expect(flipped.axisFrameModel.x).toEqual(normal.axisFrameModel.y);
    expect(flipped.axisFrameModel.y).toEqual(normal.axisFrameModel.x);
    expect(() => planner().planCartesianLayout({ ...input, axisLengths: { x: 410, y: 310 } }))
      .toThrow('second plot or axis authority');
    expect(() => planner().planCartesianLayout({
      ...input, renderedGeometry: { ...input.renderedGeometry, plotRect: { ...input.renderedGeometry.plotRect, x: 71 } }
    })).toThrow('must share an origin');
  });

  test('resolves frame size from imported X and Y axis lengths', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const target = { x: 288, y: 192 };
    const frame = planner().resolveFrameSizeForAxisLengths(plan, target);

    expect(frame.width).toBeCloseTo(plan.axisFrameModel.x.fixed + plan.axisFrameModel.x.count * target.x, 8);
    expect(frame.height).toBeCloseTo(plan.axisFrameModel.y.fixed + plan.axisFrameModel.y.count * target.y, 8);
    expect(planner().resolveFrameSizeForAxisLengths(plan, { x: 1, y: 1 })).toBeNull();
  });

  test('native physical targets distinguish adjacent fractional frames and verify publication before consumption', () => {
    const layout = planner();
    const input = baseInput();
    const plan = layout.planCartesianLayout(input);
    const target = { x: plan.axisLengths.x, y: plan.axisLengths.y - 0.16 };
    const owner = input.owner;
    const frame = plan.userFrame;
    const svgBox = { dataset: { graphWidthPx: '502', graphHeightPx: '402' }, style: {} };
    const svg = { dataset: {} };
    const resize = jest.fn((_box, options) => ({ baseWidth: options.width, baseHeight: options.height }));
    window.Shared.applyResizableBoxSize = resize;
    const fit = extra => layout.applyAxisLengthTarget({ plan, target, owner, frame, svgBox, ...extra });
    expect(fit({ owner: { ...owner, generation: 8 } })).toBe('pending');
    expect(fit({ owner: null })).toBe('pending');
    expect(resize).not.toHaveBeenCalled();
    expect(fit()).toBe('applied');
    expect(resize).toHaveBeenCalledWith(svgBox, expect.objectContaining({ width: 502, height: 401.84,
      requireExactFrame: true, preserveAspectLock: true, updateDefaults: false, suppressOnResize: true }));
    const accepted = layout.planCartesianLayout({ ...input, userFrame: { width: 500, height: 399.84 } });
    expect(accepted.axisLengths.y).toBe(target.y);
    expect(layout.confirmPublishedAxisLengthTarget({ svgBox, svg, owner, target })).toBe(false);
    expect(layout.publishCartesianLayout(svgBox, accepted, { ...owner, projectionTarget: svg })).toBe(true);
    expect(layout.confirmPublishedAxisLengthTarget({ svgBox, svg, owner: { ...owner, generation: 8 }, target })).toBe(false);
    expect(layout.confirmPublishedAxisLengthTarget({ svgBox, svg, owner, target: plan.axisLengths })).toBe(false);
    expect(layout.confirmPublishedAxisLengthTarget({ svgBox, svg: { dataset: {} }, owner, target })).toBe(false);
    window.Shared.axisControls = { measureCanonicalAxes: jest.fn(() => ({ x: target.x, y: target.y + .16 })) };
    expect(layout.confirmPublishedAxisLengthTarget({ svgBox, svg, owner, target })).toBe(false);
    window.Shared.axisControls.measureCanonicalAxes.mockReturnValue(target);
    expect(layout.confirmPublishedAxisLengthTarget({ svgBox, svg, owner, target })).toBe(true);
    expect(resize).toHaveBeenCalledTimes(1);
  });

  test('unrealized geometry and refused exact frames never report successful native settlement', () => {
    const layout = planner();
    const input = baseInput();
    const plan = layout.planCartesianLayout(input);
    const frame = plan.userFrame;
    const svgBox = { dataset: { graphWidthPx: '500', graphHeightPx: '400' }, style: {} };
    const target = { x: 288, y: 192 };
    const resize = jest.fn(() => null);
    window.Shared.applyResizableBoxSize = resize;
    const fit = extra => layout.applyAxisLengthTarget({ plan, target, frame, svgBox, owner: input.owner, ...extra });
    expect(fit()).toBe('pending');
    expect(resize).toHaveBeenCalledTimes(1);
    resize.mockClear();
    // The inverse proposes the current frame but its painted rails do not
    // match (e.g. a conflicting ratio constraint). No false settlement or loop.
    const unrealized = { ...plan, axisFrameModel: { x: { count: 1, fixed: 212, minimum: 20 },
      y: { count: 1, fixed: 208, minimum: 20 } } };
    expect(fit({ plan: unrealized })).toBe('pending');
    expect(resize).not.toHaveBeenCalled();
    resize.mockReturnValue({ baseWidth: 378, baseHeight: 281 });
    expect(fit()).toBe('pending');
  });

  test('resolves drawable frame padding in unzoomed graph units', () => {
    const svgBox = {
      dataset: { graphWidthPx: '343', graphHeightPx: '283', resizerZoomLevel: '0.95' },
      style: { width: '325.85px', height: '269px' }
    };

    expect(planner().resolveFrameChromeForDrawableSize(svgBox, { width: 312, height: 267 }))
      .toEqual({ width: 31, height: 16 });
  });

  test('measured reserves extend the envelope without mutating user frame or plot rectangle', () => {
    const short = planner().planCartesianLayout(baseInput());
    const long = planner().planCartesianLayout({
      ...baseInput(),
      requiredMargins: { top: 30, right: 20, bottom: 105, left: 115 }
    });

    expect(long.userFrame).toEqual(short.userFrame);
    expect(long.plotRect).toEqual(short.plotRect);
    expect(long.automaticReserves.outwardBySide).toEqual({ top: 0, right: 0, bottom: 45, left: 45 });
    expect(long.contentEnvelope).toEqual(expect.objectContaining({
      minX: -45,
      maxY: 445,
      width: 545,
      height: 445
    }));
  });

  test('multiline title metrics preserve plot size and shift the plot without guessing SVG overflow', () => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      titleBlocks: {
        graphTitle: { text: 'Graph\nsubtitle', fontSize: 10 },
        xTitle: { text: 'X\naxis', fontSize: 10 },
        yTitle: { text: 'Y\naxis\nunits', fontSize: 10 }
      }
    });

    expect(plan.basePlotRect).toEqual({ x: 70, y: 30, width: 410, height: 310 });
    expect(plan.plotRect).toEqual({ x: 90, y: 40, width: 410, height: 310 });
    expect(plan.plotTranslation).toEqual({ x: 20, y: 10 });
    expect(plan.titleLineExtensions).toEqual({ top: 0, right: 20, bottom: 20, left: 0 });
    expect(plan.contentEnvelope).toEqual(expect.objectContaining({
      maxX: 520,
      maxY: 420,
      extensionRight: 20,
      extensionBottom: 20
    }));
    expect(plan.lock.frameInsets).toEqual(expect.objectContaining({ left: 70, top: 30 }));
    expect(plan.lock.frameInsets.right).toBe(20);
    expect(plan.lock.frameInsets.bottom).toBe(60);
  });

  test('moves plots by exact line advances and settles the envelope to measured overflow', () => {
    const graphTitle = planner().planCartesianLayout({
      ...baseInput(),
      titleBlocks: {
        graphTitle: { text: 'Title\nline 2\nline 3', fontSize: 10, lineHeight: 13 }
      },
      contentBounds: { minX: 0, minY: 0, maxX: 500, maxY: 409 }
    });
    const axes = planner().planCartesianLayout({
      ...baseInput(),
      titleBlocks: {
        xTitle: { text: 'X\nline 2\nline 3\nline 4', fontSize: 10, lineHeight: 7 },
        yTitle: { text: 'Y\nline 2\nline 3', fontSize: 10, lineHeight: 11 }
      },
      contentBounds: { minX: -4, minY: 0, maxX: 507, maxY: 403 }
    });

    expect(graphTitle.plotTranslation.y).toBe(26);
    expect(graphTitle.plotRect.y - graphTitle.basePlotRect.y).toBe(26);
    expect(graphTitle.plotRect.height).toBe(graphTitle.basePlotRect.height);
    expect(graphTitle.contentEnvelope.extensionBottom).toBe(9);
    expect(axes.plotTranslation).toEqual({ x: 22, y: 0 });
    expect(axes.contentEnvelope.extensionLeft).toBe(4);
    expect(axes.contentEnvelope.extensionRight).toBe(7);
    expect(axes.contentEnvelope.extensionBottom).toBe(3);
    expect(axes.plotRect.width).toBe(axes.basePlotRect.width);
    expect(axes.plotRect.height).toBe(axes.basePlotRect.height);
  });

  test('defaults title reserves to one effective font-size unit when no line height is supplied', () => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      titleBlocks: {
        graphTitle: { text: 'Title\nsecond line', fontSize: 18 }
      }
    });

    expect(plan.titleBlocks.graphTitle.lineHeight).toBe(18);
    expect(plan.plotTranslation.y).toBe(18);
    expect(plan.titleLineExtensions.bottom).toBe(18);
  });

  test('flipped title rails use their rendered outward sides and preserve plot dimensions', () => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      orientation: 'flipped',
      titleBlocks: {
        xTitle: { text: 'Vertical label\nline 2', lineHeight: 17 },
        yTitle: { text: 'Horizontal label\nline 2\nline 3', lineHeight: 9 }
      }
    });

    expect(plan.titleBlocks.xTitle.side).toBe('left');
    expect(plan.titleBlocks.yTitle.side).toBe('bottom');
    expect(plan.plotTranslation).toEqual({ x: 17, y: 0 });
    expect(plan.contentEnvelope.extensionRight).toBe(17);
    expect(plan.contentEnvelope.extensionBottom).toBe(18);
    expect(plan.plotRect.width).toBe(plan.basePlotRect.width);
    expect(plan.plotRect.height).toBe(plan.basePlotRect.height);
  });

  test('rendered content bounds settle provisional title reserves to exact overflow', () => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      requiredMargins: { top: 30, right: 20, bottom: 75, left: 70 },
      titleBlocks: {
        graphTitle: { text: 'Title\nline 2', lineHeight: 13 }
      },
      contentBounds: { minX: 0, minY: 0, maxX: 500, maxY: 401 }
    });

    expect(plan.automaticReserves.outwardBySide.bottom).toBe(15);
    expect(plan.titleLineExtensions.bottom).toBe(13);
    expect(plan.contentEnvelope.extensionBottom).toBe(15);
  });

  test('composes stack, max, external, and metric reserves without double counting', () => {
    const composed = planner().composeAutomaticReserves({
      baselineMargins: { top: 10, right: 10, bottom: 20, left: 20 },
      requiredMargins: { top: 15, right: 10, bottom: 30, left: 20 },
      auxiliaryReserves: {
        category: { side: 'bottom', amount: 12, behavior: 'stack' },
        sigA: { side: 'top', amount: 20, behavior: 'max', group: 'annotation' },
        sigB: { side: 'top', amount: 30, behavior: 'max', group: 'annotation' },
        legend: { side: 'right', amount: 80, behavior: 'external' },
        metricRail: { side: 'left', amount: 8, behavior: 'metric' }
      },
      externalExtensions: { bottom: 11 }
    });

    expect(composed.outwardBySide).toEqual({ top: 35, right: 0, bottom: 22, left: 8 });
    expect(composed.externalBySide).toEqual({ top: 0, right: 80, bottom: 11, left: 0 });
    expect(composed.metricBySide.left).toBe(8);
    expect(composed.bySource.sigA.amount).toBe(20);
    expect(composed.bySource.sigB.amount).toBe(30);
  });


  test('max reserves share one rail while independent stack reserves remain additive', () => {
    const composed = planner().composeAutomaticReserves({
      baselineMargins: { top: 0, right: 0, bottom: 0, left: 0 },
      auxiliaryReserves: [
        { name: 'category', side: 'bottom', amount: 24, behavior: 'max', group: 'labels' },
        { name: 'endpoint', side: 'bottom', amount: 31, behavior: 'max', group: 'labels' },
        { name: 'title', side: 'bottom', amount: 14, behavior: 'stack' }
      ]
    });

    expect(composed.outwardBySide.bottom).toBe(45);
  });

  test('transposes semantic sides, frame, minimum plot, and lock target together', () => {
    const transposed = planner().transposeCartesianLayout({
      userFrame: { width: 600, height: 400 },
      baselineMargins: { top: 10, right: 20, bottom: 30, left: 40 },
      requiredMargins: { top: 11, right: 22, bottom: 33, left: 44 },
      auxiliaryReserves: {
        category: { side: 'bottom', amount: 25, behavior: 'stack' }
      },
      externalExtensions: { top: 1, right: 2, bottom: 3, left: 4 },
      minimumPlot: { width: 100, height: 80 },
      lock: { enabled: true, targetRatio: 2, drive: 'width' },
      plotConstraint: { type: 'ratio', ratio: 4, fit: 'width-extend' },
      axisFrameModel: {
        x: { count: 3, fixed: 90, minimum: 70 },
        y: { count: 2, fixed: 60, minimum: 50 }
      },
      axisLengths: { x: 120, y: 80 },
      orientation: 'normal'
    });

    expect(transposed.userFrame).toEqual({ width: 400, height: 600 });
    expect(transposed.baselineMargins).toEqual({ top: 40, right: 10, bottom: 20, left: 30 });
    expect(transposed.minimumPlot).toEqual({ width: 80, height: 100 });
    expect(transposed.lock).toEqual(expect.objectContaining({ targetRatio: 0.5, drive: 'height' }));
    expect(transposed.plotConstraint).toEqual(expect.objectContaining({ ratio: 0.25, fit: 'height-extend' }));
    expect(transposed.axisFrameModel).toEqual({
      x: { count: 2, fixed: 60, minimum: 50 },
      y: { count: 3, fixed: 90, minimum: 70 }
    });
    expect(transposed.axisLengths).toEqual({ x: 80, y: 120 });
    expect(transposed.auxiliaryReserves[0]).toEqual(expect.objectContaining({ side: 'left', amount: 25 }));
  });

  test('reports minimum plot bounds without silently expanding the user frame', () => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      userFrame: { width: 100, height: 90 },
      minimumPlot: { width: 40, height: 30 }
    });

    expect(plan.userFrame).toEqual({ width: 100, height: 90 });
    expect(plan.minimumPlotSatisfied).toBe(false);
    expect(plan.diagnostics).toContain('minimum-plot-not-satisfied');
  });

  test.each([
    ['width', { width: 700, height: 410 }],
    ['height', { width: 520, height: 650 }],
    ['both', { width: 710, height: 530 }]
  ])('solves locked rendered-axis ratio for %s-driven resize from published insets', (drive, proposal) => {
    const plan = planner().planCartesianLayout(baseInput());
    const solved = planner().solveLockedUserFrame({
      userFrame: plan.userFrame,
      proposal,
      frameInsets: plan.lock.frameInsets,
      targetRatio: 1.5,
      drive,
      minimumPlot: { width: 20, height: 20 },
      bounds: { minWidth: 200, minHeight: 180, maxWidth: 1000, maxHeight: 900 }
    });

    expect(solved.valid).toBe(true);
    expect(solved.plotRatio).toBeCloseTo(1.5, 6);
  });

  test('derives renderer margins from the locked axis-frame transaction', () => {
    const start = planner().planCartesianLayout({
      ...baseInput(),
      lock: { enabled: true, targetRatio: 1.5, drive: 'width' }
    });
    const solved = planner().solveLockedUserFrame({
      userFrame: start.userFrame,
      proposal: { width: 310, height: 285 },
      axisFrameModel: start.axisFrameModel,
      targetRatio: 1.5,
      drive: 'width',
      minimumPlot: start.minimumPlot,
      bounds: { minWidth: 100, minHeight: 100, maxWidth: 600, maxHeight: 600 }
    });
    const geometry = planner().resolveLockedRenderGeometry({
      userFrame: solved.userFrame,
      transaction: { plan: start, plotRatio: 1.5 }
    });

    expect(geometry.valid).toBe(true);
    expect(geometry.axisLengths.x / geometry.axisLengths.y).toBeCloseTo(1.5, 6);
    expect(geometry.margins.left).toBe(start.lock.frameInsets.left);
    expect(geometry.margins.top).toBe(start.lock.frameInsets.top);
  });

  test('solves a repeated-track rendered-axis model without treating the whole SVG as one axis', () => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      axisFrameModel: {
        x: { count: 3, fixed: 140, minimum: 30 },
        y: { count: 2, fixed: 100, minimum: 30 }
      }
    });
    const solved = planner().solveLockedUserFrame({
      userFrame: plan.userFrame,
      proposal: { width: 800, height: 520 },
      axisFrameModel: plan.axisFrameModel,
      targetRatio: 1.25,
      drive: 'width',
      minimumPlot: { width: 30, height: 30 },
      bounds: { minWidth: 230, minHeight: 160, maxWidth: 1200, maxHeight: 1000 }
    });

    expect(solved.valid).toBe(true);
    expect(solved.axisLengths.x / solved.axisLengths.y).toBeCloseTo(1.25, 6);
    expect(solved.userFrame.width).toBeCloseTo(140 + 3 * solved.axisLengths.x, 6);
    expect(solved.userFrame.height).toBeCloseTo(100 + 2 * solved.axisLengths.y, 6);
  });

  test('reports a bounds conflict instead of silently violating the locked rendered-axis ratio', () => {
    const solved = planner().solveLockedUserFrame({
      userFrame: { width: 500, height: 400 },
      proposal: { width: 900, height: 400 },
      axisFrameModel: {
        x: { count: 1, fixed: 100, minimum: 40 },
        y: { count: 1, fixed: 100, minimum: 40 }
      },
      targetRatio: 4,
      drive: 'width',
      minimumPlot: { width: 40, height: 40 },
      bounds: { minWidth: 800, minHeight: 200, maxWidth: 900, maxHeight: 260 }
    });

    expect(solved.valid).toBe(false);
    expect(solved.reason).toBe('bounds-conflict');
    expect(solved.plotRatio).toBeNull();
  });

  test('no-movement locked solve is geometry-neutral when proposal already matches target', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const target = plan.plotRect.width / plan.plotRect.height;
    const solved = planner().solveLockedUserFrame({
      userFrame: plan.userFrame,
      proposal: plan.userFrame,
      frameInsets: plan.lock.frameInsets,
      targetRatio: target,
      drive: 'both',
      minimumPlot: { width: 20, height: 20 }
    });

    expect(solved.userFrame.width).toBeCloseTo(500, 6);
    expect(solved.userFrame.height).toBeCloseTo(400, 6);
  });

  test('external right content is staged after a metric plot that extends beyond the user frame', () => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      plotConstraint: { type: 'ratio', ratio: 2, fit: 'height-extend', anchor: 'top-left' },
      externalExtensions: { right: 80 }
    });

    const plotRight = plan.plotRect.x + plan.plotRect.width;
    const basePlotRight = plan.basePlotRect.x + plan.basePlotRect.width;
    const metricOverflow = plotRight - basePlotRight;
    expect(plotRight).toBeGreaterThan(plan.userFrame.width);
    expect(metricOverflow).toBeGreaterThan(0);
    expect(plan.contentEnvelope.maxX).toBeCloseTo(plan.userFrame.width + metricOverflow + 80, 6);
  });

  test('content-only changes do not change locked axis lengths', () => {
    const input = {
      ...baseInput(),
      lock: { enabled: true, targetRatio: 1.5, drive: 'width' }
    };
    const short = planner().planCartesianLayout(input);
    const long = planner().planCartesianLayout({
      ...input,
      requiredMargins: { top: 80, right: 60, bottom: 130, left: 160 },
      externalExtensions: { right: 120, bottom: 40 }
    });

    expect(long.axisLengths).toEqual(short.axisLengths);
    expect(long.lock.renderedRatio).toEqual(short.lock.renderedRatio);
    expect(long.contentEnvelope.width).toBeGreaterThan(short.contentEnvelope.width);
  });

  test.each([
    ['contain', 1],
    ['width', 1.2],
    ['height', 0.8],
    ['height-extend', 2],
    ['width-extend', 0.5]
  ])('supports ratio plot constraint fit %s', (fit, ratio) => {
    const plan = planner().planCartesianLayout({
      ...baseInput(),
      plotConstraint: { type: 'ratio', ratio, fit, anchor: 'center' }
    });
    expect(plan.userFrame).toEqual({ width: 500, height: 400 });
    expect(plan.plotRect.width / plan.plotRect.height).toBeCloseTo(ratio, 6);
    expect(plan.plotConstraint.applied).toBe(true);
  });

  test('is deterministic, immutable, and does not mutate its input snapshot', () => {
    const input = {
      ...baseInput(),
      requiredMargins: { top: 35, right: 25, bottom: 90, left: 95 },
      auxiliaryReserves: [{ name: 'risk', side: 'bottom', amount: 50, behavior: 'stack' }],
      externalExtensions: { right: 70 },
      rounding: { mode: 'round', precision: 3 }
    };
    const before = JSON.stringify(input);
    const first = planner().planCartesianLayout(input);
    const second = planner().planCartesianLayout(input);

    expect(JSON.stringify(input)).toBe(before);
    expect(second).toEqual(first);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.plotRect)).toBe(true);
  });

  test('publication is owner-generation guarded and commits frame, presentation, and resizer in one order', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const order = [];
    const target = {
      dataset: {},
      __sharedResizableBoxApi: {
        canCommitCartesianLayout: jest.fn(() => { order.push('preflight'); return true; }),
        commitCartesianLayout: jest.fn(() => { order.push('resizer'); return true; })
      }
    };

    expect(planner().publishCartesianLayout(target, plan, {
      tabId: 'tab-a', component: 'line', generation: 6
    })).toBe(false);
    expect(target.dataset.cartesianLayoutComplete).toBeUndefined();
    expect(target.__sharedResizableBoxApi.commitCartesianLayout).not.toHaveBeenCalled();

    expect(planner().publishCartesianLayout(target, plan, {
      tabId: 'tab-a', component: 'line', generation: 7,
      payloadSignature: 'payload-a', layoutSignature: 'layout-a', canCommit: () => true,
      commitFrame: () => { order.push('frame'); return true; },
      presentation: { prepare: () => { order.push('prepare'); return {}; },
        publish: () => { order.push('presentation'); return true; } }
    })).toBe(true);
    expect(order).toEqual(['prepare', 'preflight', 'frame', 'presentation', 'resizer']);
    expect(target.dataset).toEqual(expect.objectContaining({
      cartesianLayoutComplete: 'true',
      cartesianLayoutTabId: 'tab-a',
      cartesianLayoutComponent: 'line',
      cartesianLayoutGeneration: '7',
      cartesianPayloadSignature: 'payload-a',
      cartesianLayoutSignature: 'layout-a'
    }));
  });

  test('publishes the same settled envelope to the owner, SVG and resizer after legend shrink', () => {
    const plan = planner().planCartesianLayout({ ...baseInput(), externalExtensions: { right: 120 } });
    const projectionTarget = { dataset: {} };
    const target = { dataset: {}, __sharedResizableBoxApi: { commitCartesianLayout: jest.fn(() => true) } };
    expect(planner().publishCartesianLayout(target, plan, {
      tabId: 'tab-a', component: 'line', generation: 7, projectionTarget,
      presentation: { prepare: () => {
        Object.assign(projectionTarget.dataset, {
          graphContentBaseWidth: '500', graphContentBaseHeight: '400',
          graphContentReserveLeft: '0', graphContentReserveTop: '0',
          graphContentReserveRight: '90', graphContentReserveBottom: '0'
        });
        return {};
      }, publish: () => true }
    })).toBe(true);
    const published = target.__cartesianLayoutPlan;
    expect(published.contentEnvelope.extensionRight).toBe(90);
    expect(published.contentEnvelope.maxX).toBe(590);
    expect(published.contentEnvelope.width).toBe(590);
    expect(published.plotRect).toEqual(plan.plotRect);
    expect(projectionTarget.__cartesianLayoutPlan).toBe(published);
    expect(target.__sharedResizableBoxApi.commitCartesianLayout.mock.calls[0][0]).toBe(published);
    expect(plan.contentEnvelope.extensionRight).toBe(120);
  });

  test('viewport preparation or final resizer refusal cannot publish any frame', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const old = planner().planCartesianLayout({ ...baseInput(), externalExtensions: { right: 120 } });
    const target = { dataset: { existing: 'true' }, __cartesianLayoutPlan: old,
      __sharedResizableBoxApi: { canCommitCartesianLayout: jest.fn(() => false), commitCartesianLayout: jest.fn() } };
    const candidate = { dataset: { graphContentBaseWidth: '500', graphContentBaseHeight: '400',
      graphContentReserveLeft: '0', graphContentReserveTop: '0', graphContentReserveRight: '90', graphContentReserveBottom: '0' } };
    const frame = jest.fn(() => true);
    const publish = jest.fn(() => true);
    const context = { tabId: 'tab-a', component: 'line', generation: 7,
      projectionTarget: candidate, commitFrame: frame };
    expect(planner().publishCartesianLayout(target, plan, { ...context,
      presentation: { prepare: () => null, publish } })).toBe(false);
    expect(target.__sharedResizableBoxApi.canCommitCartesianLayout).not.toHaveBeenCalled();
    expect(planner().publishCartesianLayout(target, plan, { ...context,
      presentation: { prepare: () => ({}), publish } })).toBe(false);
    expect(target.__sharedResizableBoxApi.canCommitCartesianLayout.mock.calls[0][0].contentEnvelope.extensionRight).toBe(90);
    expect(frame).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(target.__sharedResizableBoxApi.commitCartesianLayout).not.toHaveBeenCalled();
    expect(target.__cartesianLayoutPlan).toBe(old);
    expect(target.dataset).toEqual({ existing: 'true' });
    expect(candidate.__cartesianLayoutPlan).toBeUndefined();
  });

  test('publication provenance can be captured by owner identity without requiring the old generation', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const target = { dataset: {} };
    expect(planner().publishCartesianLayout(target, plan, {
      tabId: 'tab-a', component: 'line', generation: 7,
      payloadSignature: 'payload-a', layoutSignature: 'layout-a'
    })).toBe(true);

    expect(planner().capturePublicationProvenance(target, {
      tabId: 'tab-a', component: 'line'
    })).toEqual(expect.objectContaining({
      publicationGeneration: 7,
      payloadSignature: 'payload-a',
      layoutSignature: 'layout-a',
      complete: true
    }));
    expect(planner().capturePublicationProvenance(target, { tabId: 'tab-b', component: 'line' })).toBeNull();
  });

  test('publication provenance rejects mismatched embedded signatures but permits owner-only publications for cache certification', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const target = { dataset: {} };
    expect(planner().publishCartesianLayout(target, plan, {
      tabId: 'tab-a', component: 'line', generation: 7,
      payloadSignature: 'payload-a', layoutSignature: 'layout-a'
    })).toBe(true);

    expect(planner().capturePublicationProvenance(target, {
      tabId: 'tab-a', component: 'line',
      payloadSignature: 'payload-b', layoutSignature: 'layout-a'
    })).toBeNull();
    expect(planner().capturePublicationProvenance(target, {
      tabId: 'tab-a', component: 'line',
      payloadSignature: 'payload-a', layoutSignature: 'layout-b'
    })).toBeNull();

    delete target.dataset.cartesianPayloadSignature;
    delete target.dataset.cartesianLayoutSignature;
    expect(planner().capturePublicationProvenance(target, {
      tabId: 'tab-a', component: 'line',
      payloadSignature: 'payload-a', layoutSignature: 'layout-a'
    })).toEqual(expect.objectContaining({
      owner: expect.objectContaining({ tabId: 'tab-a', component: 'line' }),
      publicationGeneration: 7,
      payloadSignature: null,
      layoutSignature: null,
      complete: true
    }));
  });

  test('same-owner clear removes stale-generation projection metadata and the committed resizer plan only for that owner', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const child = { dataset: {} };
    const clearCartesianLayout = jest.fn(() => true);
    const target = {
      dataset: {},
      __sharedResizableBoxApi: {
        commitCartesianLayout: jest.fn(() => true),
        clearCartesianLayout
      },
      querySelectorAll: jest.fn(() => [child])
    };
    expect(planner().publishCartesianLayout(target, plan, {
      tabId: 'tab-a', component: 'line', generation: 7, projectionTarget: child
    })).toBe(true);

    expect(planner().clearPublishedLayout(target, {
      tabId: 'tab-a', component: 'line', generation: 99
    })).toBe(true);
    expect(target.__cartesianLayoutPlan).toBeUndefined();
    expect(child.__cartesianLayoutPlan).toBeUndefined();
    expect(target.dataset.cartesianLayoutComplete).toBeUndefined();
    expect(child.dataset.cartesianLayoutComplete).toBeUndefined();
    expect(clearCartesianLayout).toHaveBeenCalledTimes(1);
  });

  test('foreign-owner clear is rejected without deleting the current publication', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const target = { dataset: {} };
    expect(planner().publishCartesianLayout(target, plan, {
      tabId: 'tab-a', component: 'line', generation: 7
    })).toBe(true);

    expect(planner().clearPublishedLayout(target, { tabId: 'tab-b', component: 'line' })).toBe(false);
    expect(target.__cartesianLayoutPlan).toBe(plan);
    expect(target.dataset.cartesianLayoutComplete).toBe('true');
  });

  test('cache rehydration rebinds derived geometry without changing cached user-frame authority', () => {
    const plan = planner().planCartesianLayout(baseInput());
    const source = { dataset: {} };
    expect(planner().publishCartesianLayout(source, plan, {
      tabId: 'tab-a', component: 'line', generation: 7,
      payloadSignature: 'p', layoutSignature: 'l'
    })).toBe(true);
    const target = { dataset: {}, __sharedResizableBoxApi: { commitCartesianLayout: jest.fn(() => true) } };

    expect(planner().rehydratePublishedLayout(target, source, {
      tabId: 'tab-a', component: 'line', generation: 9,
      payloadSignature: 'p', layoutSignature: 'l'
    })).toBe(true);
    const restored = target.__cartesianLayoutPlan;
    expect(restored.userFrame).toEqual(plan.userFrame);
    expect(restored.plotRect).toEqual(plan.plotRect);
    expect(restored.publication.rehydrated).toBe(true);
    expect(restored.publication.sourceGeneration).toBe(7);
    expect(restored.owner.generation).toBe(9);

    const unsignedSource = { dataset: { ...source.dataset } };
    delete unsignedSource.dataset.cartesianPayloadSignature;
    delete unsignedSource.dataset.cartesianLayoutSignature;
    const unsignedTarget = { dataset: {}, __sharedResizableBoxApi: { commitCartesianLayout: jest.fn(() => true) } };
    expect(planner().rehydratePublishedLayout(unsignedTarget, unsignedSource, {
      tabId: 'tab-a', component: 'line', generation: 10,
      payloadSignature: 'p', layoutSignature: 'l'
    })).toBe(true);
  });
});
