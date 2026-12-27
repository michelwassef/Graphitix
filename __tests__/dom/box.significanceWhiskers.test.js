const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box significance whisker modes', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    hooks = window.Components?.box?.__testHooks;
  });

  test('grouped annotation projection uses physical cell identity and screen order',()=>{
    const model={mode:'grouped',sourceConditionCount:4,groupCount:8,
      pairs:[{ai:1,bi:5,p:.01},{ai:1,bi:3,p:.02},{ai:0,bi:3,p:.03}]};
    const traces=[{groupIndex:1,replicateIndex:3},{groupIndex:0,replicateIndex:3},
      {groupIndex:0,replicateIndex:1},{groupIndex:1,replicateIndex:1}];
    const projected=hooks.projectStatsAnnotationModel(model,traces,i=>[40,30,10,20][i]);
    expect(projected.order).toEqual([2,3,1,0]);
    expect(projected.model.pairs.map(({ai,bi,p,cellA,cellB})=>({ai,bi,p,cellA,cellB}))).toEqual([
      {ai:0,bi:1,p:.01,cellA:1,cellB:5},{ai:0,bi:2,p:.02,cellA:1,cellB:3}
    ]);
    expect(model.pairs[0]).toEqual({ai:1,bi:5,p:.01});
    const duplicated=hooks.projectStatsAnnotationModel(model,[...traces,traces[2]]);
    expect(duplicated.model.pairs).toEqual([]);
  });

  test('fixed whiskers keep equal end ticks (vertical)', () => {
    expect(hooks).toBeDefined();
    const geom = hooks.buildSignificanceBracketGeometry({
      orientation: 'vertical',
      x1: 10,
      x2: 20,
      valueCoord: 50,
      bracketSize: 10,
      showWhiskers: true,
      whiskerMode: 'fixed',
      outerCoordA: 50,
      outerCoordB: 80
    });
    expect(geom.d).toBe('M10,50 L10,40 L20,40 L20,50');
  });

  test('adaptive whiskers extend the lower end (vertical)', () => {
    expect(hooks).toBeDefined();
    const geom = hooks.buildSignificanceBracketGeometry({
      orientation: 'vertical',
      x1: 10,
      x2: 20,
      valueCoord: 50,
      bracketSize: 10,
      showWhiskers: true,
      whiskerMode: 'adaptive',
      outerCoordA: 50,
      outerCoordB: 80
    });
    expect(geom.d).toBe('M10,50 L10,40 L20,40 L20,80');
    expect(geom.refOuter).toBe(50);
  });

  test('adaptive whiskers extend the earlier max when axes are flipped (horizontal)', () => {
    expect(hooks).toBeDefined();
    const geom = hooks.buildSignificanceBracketGeometry({
      orientation: 'horizontal',
      x1: 10,
      x2: 20,
      valueCoord: 100,
      bracketSize: 10,
      showWhiskers: true,
      whiskerMode: 'adaptive',
      outerCoordA: 100,
      outerCoordB: 70
    });
    expect(geom.d).toBe('M100,10 L110,10 L110,20 L70,20');
    expect(geom.refOuter).toBe(100);
  });

  test('adaptive whiskers fill an endpoint void when only a comparison subset is rendered', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.buildBoxPairAnnotationRuntime).toBe('function');
    const svgNS = 'http://www.w3.org/2000/svg';
    const render = pairs => {
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 400 300');
      svg.setAttribute('width', '400');
      svg.setAttribute('height', '300');
      svg.getBoundingClientRect = () => ({ width: 400, height: 300, top: 0, left: 0, right: 400, bottom: 300 });
      const runtime = hooks.buildBoxPairAnnotationRuntime({
        svg,
        traces: [
          { rawY: [8, 10] },
          { rawY: [10, 12] },
          { rawY: [12, 14] }
        ],
        significanceEnabled: true,
        annotationOpts: {
          showWhiskers: true,
          whiskerMode: 'adaptive',
          fontSize: 12,
          strokeWidth: 1
        },
        helpers: {
          annotationStyle: {
            showWhiskers: true,
            whiskerMode: 'adaptive',
            fontSize: 12,
            strokeWidth: 1
          }
        },
        orientation: 'vertical',
        categoryCenter: idx => 100 + idx * 100,
        valueToCoord: value => 240 - value * 10,
        baseOffset: 25,
        levelGap: 25,
        levelStep: 25,
        annotationBracketSize: 10,
        annotationMaxByTrace: [10, 12, 14]
      });
      runtime.renderPairs(pairs);
      const topPath = Array.from(svg.querySelectorAll('path.box-significance-annotation'))
        .find(path => path.getAttribute('data-sig-x1') === '100' && path.getAttribute('data-sig-x2') === '300');
      const coords = String(topPath?.getAttribute('d') || '').match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
      return {
        inner: Number(topPath?.getAttribute('data-sig-inner')),
        leftOuter: coords[1],
        rightOuter: coords[coords.length - 1]
      };
    };
    const subset = render([
      { ai: 0, bi: 1, rangeMax: 12, p: 0.01 },
      { ai: 0, bi: 2, rangeMax: 14, p: 0.2 }
    ]);
    const all = render([
      { ai: 0, bi: 1, rangeMax: 12, p: 0.01 },
      { ai: 1, bi: 2, rangeMax: 14, p: 0.2 },
      { ai: 0, bi: 2, rangeMax: 14, p: 0.2 }
    ]);
    expect(subset.rightOuter - subset.inner).toBeGreaterThan(25);
    expect(subset.rightOuter).toBeGreaterThan(all.rightOuter + 10);
    expect(subset.leftOuter - subset.inner).toBeCloseTo(all.leftOuter - all.inner, 6);
  });

  test('graph p-value labels use the canonical three-decimal reporting policy', () => {
    expect(hooks).toBeDefined();
    expect(hooks.formatSignificanceLabel(0.0001, 'p', { scientific: false, decimals: 2 })).toBe('< 0.001');
    expect(hooks.formatSignificanceLabel(0.0123, 'p', { scientific: false, decimals: 2 })).toBe('0.012');
    expect(hooks.formatSignificanceLabel(0.049, 'p', { scientific: false, decimals: 2 })).toBe('0.049');
    expect(hooks.formatSignificanceLabel(0.004, 'p', { scientific: false, decimals: 2 })).toBe('0.004');
  });

  test('p-value labels use scientific notation when enabled', () => {
    expect(hooks).toBeDefined();
    expect(hooks.formatSignificanceLabel(0.0001, 'p', { scientific: true, decimals: 2 })).toBe('1 × 10⁻⁴');
  });

  test('significance label-to-line spacing is reduced by half', () => {
    expect(typeof hooks.resolveSignificanceLabelGapPx).toBe('function');
    expect(hooks.resolveSignificanceLabelGapPx(20)).toBeCloseTo(6.5, 6);
    expect(hooks.resolveSignificanceLabelGapPx(12)).toBeCloseTo(3.9, 6);
  });

  test('significance levels compact the clearance above labels without collision', () => {
    expect(typeof hooks.resolveSignificanceInterLevelClearancePx).toBe('function');
    expect(typeof hooks.resolveSignificanceLevelStepPx).toBe('function');
    expect(hooks.resolveSignificanceInterLevelClearancePx(20, 1)).toBeCloseTo(9.52, 6);
    expect(hooks.resolveSignificanceLevelStepPx(25, 20, 'vertical', 1)).toBeCloseTo(28.02, 6);
    expect(hooks.resolveSignificanceLevelStepPx(25, 20, 'horizontal', 1, { bracketSize: 10 })).toBeCloseTo(32.52, 6);
  });

  test('vertical p-value labels reserve horizontal space when assigning annotation levels', () => {
    const pairs = [
      { ai: 0, bi: 1, rangeMax: 10, p: 0.000052 },
      { ai: 2, bi: 3, rangeMax: 10, p: 0.000071 }
    ];
    const layout = hooks.buildPairAnnotationLayout(pairs, {
      orientation: 'vertical',
      categoryCenter: index => index * 18,
      valueToCoord: value => 100 - value,
      fontSize: 12,
      labelMode: 'p',
      pScientific: true,
      pDecimals: 4
    });

    expect(layout.sorted.map(pair => pair.level)).toEqual([0, 1]);
  });

  test('prepared significance reserves use the same physical cell order and centers as rendering', () => {
    const traces = [
      { groupIndex: 1, replicateIndex: 1, categoryIndex: 1 },
      { groupIndex: 0, replicateIndex: 0, categoryIndex: 0 },
      { groupIndex: 1, replicateIndex: 0, categoryIndex: 0 },
      { groupIndex: 0, replicateIndex: 1, categoryIndex: 1 }
    ];
    const model = { mode: 'grouped', sourceConditionCount: 2, groupCount: 4,
      pairs: [{ ai: 0, bi: 2, p: 0.000052 }, { ai: 1, bi: 3, p: 0.000071 }] };
    const original = JSON.parse(JSON.stringify(model));
    const style = { fontSize: 12, strokeWidth: 1, baseOffset: 13, levelGap: 25,
      bracketSize: 10, pScientific: true, pDecimals: 4 };
    const prepare = (plotSpan, orientation, enabled = true) => {
      const categorical = hooks.planBoxCategoricalLayout({ plotSpan, marginStart: 17,
        axisCount: 2, datasetSpacing: 0.8, usesGroupedSpacing: true,
        activeGroupIndices: [0, 1], groupSpacing: { betweenClusters: 2, endInset: 0.8 },
        bottomUp: orientation === 'horizontal' });
      const categoryCenter = index => categorical.resolveCenter(traces[index], index);
      const geometry = { categoryCenter, measuredGeometry: { reserves: { bottomPx: 24 } },
        semanticReserves: { categoryLabelPx: 24 } };
      const result = hooks.prepareBoxSignificanceGeometry(geometry, {
        enabled, annotationModel: model, traces, storedMaxLevel: 99, selectionCount: 4,
        style: { ...style, orientation }, labelMode: 'p'
      });
      const projected = hooks.projectStatsAnnotationModel(model, traces, categoryCenter);
      const rendered = hooks.buildPairAnnotationLayout(projected.model.pairs.map(pair => ({ ...pair, rangeMax: 10 })), {
        ...style, orientation, labelMode: 'p', categoryCenter: index => categoryCenter(projected.order[index])
      });
      expect(result.measuredGeometry.significance.maxLevel).toBe(enabled ? rendered.maxLevel : 0);
      expect(result.semanticReserves.categoryLabelPx).toBe(24);
      expect(result.measuredGeometry.reserves.bottomPx).toBe(24);
      expect(geometry.measuredGeometry).toEqual({ reserves: { bottomPx: 24 } });
      return result;
    };
    const narrow = prepare(64, 'vertical');
    const wide = prepare(480, 'vertical');
    expect(narrow.measuredGeometry.significance.maxLevel).toBeGreaterThan(wide.measuredGeometry.significance.maxLevel);
    expect(narrow.significanceViewportExtension).toBeGreaterThan(wide.significanceViewportExtension);
    expect(narrow.rightViewportExtension).toBe(0);
    const flipped = prepare(64, 'horizontal');
    expect(flipped.significanceViewportExtension).toBe(0);
    expect(flipped.rightViewportExtension).toBeGreaterThan(0);
    expect(prepare(64, 'vertical').measuredGeometry).toEqual(narrow.measuredGeometry);
    expect(prepare(64, 'vertical', false).semanticReserves.significancePx).toBe(0);
    expect(model).toEqual(original);
  });

  test('the significance stack uses the compact default data offset', () => {
    const pair = { ai: 0, bi: 1, rangeMax: 10 };
    const layout = hooks.buildPairAnnotationLayout([pair], {
      categoryCenter: idx => idx * 100,
      valueToCoord: value => value * 10,
      levelGap: 25,
      fontSize: 12,
      strokeWidth: 1
    });
    expect(layout.geometryByPair.get(pair)?.annotationCoord).toBeCloseTo(87, 6);
  });

  test('reference significance layout is invariant to pair endpoint order', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.buildPairAnnotationLayout).toBe('function');
    const canonicalPairs = [0, 1, 2, 3, 4].map(ai => ({ ai, bi: 5, rangeMax: 40, id: `${ai}-5` }));
    const referenceFirstPairs = canonicalPairs.map(pair => ({
      ai: pair.bi,
      bi: pair.ai,
      rangeMax: pair.rangeMax,
      id: pair.id
    }));
    const options = {
      orientation: 'vertical',
      categoryCenter: idx => 100 + idx * 60,
      valueToCoord: value => 500 - value * 8,
      baseOffset: 25,
      levelGap: 25,
      strokeWidth: 1,
      fontSize: 12,
      separateConvergingEndpoints: true
    };
    const canonical = hooks.buildPairAnnotationLayout(canonicalPairs, options);
    const reversed = hooks.buildPairAnnotationLayout(referenceFirstPairs, options);
    expect(canonical.maxLevel).toBe(4);
    expect(reversed.maxLevel).toBe(4);
    const byId = layout => Object.fromEntries(layout.sorted.map(pair => {
      const geometry = layout.geometryByPair.get(pair);
      return [pair.id, {
        level: pair.level,
        x1: geometry?.x1,
        x2: geometry?.x2,
        annotationCoord: geometry?.annotationCoord,
        traceAtX1: geometry?.traceAtX1,
        traceAtX2: geometry?.traceAtX2
      }];
    }));
    expect(byId(reversed)).toEqual(byId(canonical));
  });

  test('adaptive significance rendering is invariant when reference pairs are stored reference-first', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.buildBoxPairAnnotationRuntime).toBe('function');
    const svgNS = 'http://www.w3.org/2000/svg';
    const render = pairs => {
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 700 400');
      svg.setAttribute('width', '700');
      svg.setAttribute('height', '400');
      svg.getBoundingClientRect = () => ({ width: 700, height: 400, top: 0, left: 0, right: 700, bottom: 400 });
      const runtime = hooks.buildBoxPairAnnotationRuntime({
        svg,
        traces: Array.from({ length: 6 }, (_, idx) => ({ rawY: [10 + idx, 12 + idx] })),
        significanceEnabled: true,
        annotationOpts: {
          showWhiskers: true,
          whiskerMode: 'adaptive',
          fontSize: 12,
          strokeWidth: 1
        },
        helpers: {
          annotationStyle: {
            showWhiskers: true,
            whiskerMode: 'adaptive',
            fontSize: 12,
            strokeWidth: 1
          }
        },
        orientation: 'vertical',
        categoryCenter: idx => 100 + idx * 90,
        valueToCoord: value => 340 - value * 10,
        baseOffset: 25,
        levelGap: 25,
        levelStep: 25,
        annotationBracketSize: 10,
        annotationMaxByTrace: [12, 13, 14, 15, 16, 17]
      });
      runtime.renderPairs(pairs);
      return Array.from(svg.querySelectorAll('path.box-significance-annotation'))
        .map(path => ({
          d: path.getAttribute('d'),
          x1: path.getAttribute('data-sig-x1'),
          x2: path.getAttribute('data-sig-x2'),
          inner: path.getAttribute('data-sig-inner')
        }))
        .sort((a, b) => Number(a.x1) - Number(b.x1) || Number(a.x2) - Number(b.x2) || Number(a.inner) - Number(b.inner));
    };
    const canonical = [0, 1, 2, 3, 4].map(ai => ({ ai, bi: 5, rangeMax: 40, p: 0.01 }));
    const referenceFirst = canonical.map(pair => ({ ...pair, ai: pair.bi, bi: pair.ai }));
    expect(render(referenceFirst)).toEqual(render(canonical));
  });

  test('shared painted frame encloses significance in both orientations and resets without drift', () => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const buildSvg = (frameStyle, bounds) => {
      const svg = document.createElementNS(svgNS, 'svg');
      const frame = document.createElementNS(svgNS, 'g');
      const presentation = window.Shared.cartesianAxisPresentation;
      const plan = presentation.plan({ frameStyle }, {
        plotRect: { x: 50, y: 100, width: 300, height: 200 },
        xTicks: [80, 160, 240], yTicks: [150, 200, 250],
        xMinorTicks: [120], yMinorTicks: [175]
      });
      Object.assign(frame.dataset, {
        boxFrame: '1', boxFrameBaseLeft: String(plan.rect.x), boxFrameBaseTop: String(plan.rect.y),
        boxFrameBaseRight: String(plan.rect.right), boxFrameBaseBottom: String(plan.rect.bottom)
      });
      frame.setAttribute('stroke', '#000');
      frame.setAttribute('stroke-width', '1');
      svg.appendChild(frame);
      presentation.paint(plan, { parent: frame, stroke: '#000', strokeWidth: 1 });
      const significance = document.createElementNS(svgNS, 'g');
      significance.dataset.boxSignificanceLayer = '1';
      significance.getBBox = () => ({ ...bounds });
      const annotation = document.createElementNS(svgNS, 'text');
      annotation.setAttribute('class', 'box-significance-annotation');
      significance.appendChild(annotation);
      svg.appendChild(significance);
      return {
        svg, frame, bounds,
        top: frame.querySelector('[data-presentation-part="frame"][data-frame-edge="top"]'),
        right: frame.querySelector('[data-presentation-part="frame"][data-frame-edge="right"]')
      };
    };
    for(const style of ['plain', 'mirrored', 'inward']){
      const vertical = buildSvg(style, { x: 80, y: 20, width: 240, height: 60 });
      expect(hooks.syncBoxFrameToSignificanceBounds(vertical.svg, 'vertical').applied).toBe(true);
      expect(Number(vertical.top.getAttribute('y1'))).toBe(16);
      expect(Number(vertical.right.getAttribute('y1'))).toBe(16);
      expect(Number(vertical.right.getAttribute('y2'))).toBe(300);
      const left = vertical.frame.querySelector('[data-box-frame-extension="left"]');
      expect(Number(left.getAttribute('y1'))).toBe(16);
      expect(Number(left.getAttribute('y2'))).toBe(100);
      const horizontal = buildSvg(style, { x: 360, y: 120, width: 30, height: 80 });
      expect(hooks.syncBoxFrameToSignificanceBounds(horizontal.svg, 'horizontal').applied).toBe(true);
      expect(Number(horizontal.top.getAttribute('x2'))).toBe(394);
      expect(Number(horizontal.right.getAttribute('x1'))).toBe(394);
      const bottom = horizontal.frame.querySelector('[data-box-frame-extension="bottom"]');
      expect(Number(bottom.getAttribute('x1'))).toBe(350);
      expect(Number(bottom.getAttribute('x2'))).toBe(394);
      const movedTicks = (fixture, side) => Array.from(fixture.frame.querySelectorAll(
        `[data-presentation-part="mirror-tick"][data-frame-edge="${side}"], [data-presentation-part="mirror-minor-tick"][data-frame-edge="${side}"]`
      ));
      if(style !== 'plain'){
        expect(movedTicks(vertical, 'top')).toHaveLength(4);
        expect(movedTicks(horizontal, 'right')).toHaveLength(4);
        expect(movedTicks(vertical, 'top').map(node => node.getAttribute('transform'))).toEqual(Array(4).fill('translate(0 -84)'));
        expect(movedTicks(horizontal, 'right').map(node => node.getAttribute('transform'))).toEqual(Array(4).fill('translate(44 0)'));
        expect(movedTicks(vertical, 'right').every(node => !node.hasAttribute('transform'))).toBe(true);
        expect(movedTicks(horizontal, 'top').every(node => !node.hasAttribute('transform'))).toBe(true);
      }
      for(const [fixture, orientation] of [[vertical, 'vertical'], [horizontal, 'horizontal']]){
        const before = fixture.frame.innerHTML;
        expect(hooks.syncBoxFrameToSignificanceBounds(fixture.svg, orientation).applied).toBe(true);
        expect(fixture.frame.innerHTML).toBe(before);
        Object.assign(fixture.bounds, { x: 80, y: 120, width: 240, height: 60 });
        expect(hooks.syncBoxFrameToSignificanceBounds(fixture.svg, orientation).applied).toBe(true);
        expect(Number(fixture.top.getAttribute('y1'))).toBe(100);
        expect(Number(fixture.right.getAttribute('x1'))).toBe(350);
        expect(fixture.frame.querySelector('[data-box-frame-extension]')).toBeNull();
        expect(fixture.frame.querySelector('[data-presentation-part][transform]')).toBeNull();
        expect(fixture.frame.hasAttribute('data-box-frame-significance-edge')).toBe(false);
        // An insignificant subpixel reserve must not leave the frame edge
        // displaced without an extension/reset receipt.
        Object.assign(fixture.bounds, orientation === 'vertical'
          ? { x: 80, y: 103.995, width: 240, height: 60 }
          : { x: 300.005, y: 120, width: 46, height: 60 });
        expect(hooks.syncBoxFrameToSignificanceBounds(fixture.svg, orientation).applied).toBe(true);
        expect(Number(fixture.top.getAttribute('y1'))).toBe(100);
        expect(Number(fixture.right.getAttribute('x1'))).toBe(350);
        expect(fixture.frame.querySelector('[data-box-frame-extension]')).toBeNull();
        expect(fixture.frame.querySelector('[data-presentation-part][transform]')).toBeNull();
        expect(fixture.frame.hasAttribute('data-box-frame-significance-edge')).toBe(false);
      }
    }
    const noFrame = buildSvg('none', { x: 80, y: 20, width: 240, height: 60 });
    expect(hooks.syncBoxFrameToSignificanceBounds(noFrame.svg, 'vertical')).toMatchObject({
      applied: false, reason: 'missing-frame-sides'
    });
    expect(noFrame.frame.querySelector('line')).toBeNull();
  });

  test('converging whiskers separate opposite sides while keeping same-side boundaries aligned', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.buildPairAnnotationLayout).toBe('function');
    const pairs = [
      { ai: 0, bi: 1, rangeMax: 10, id: '0-1' },
      { ai: 1, bi: 2, rangeMax: 11, id: '1-2' },
      { ai: 0, bi: 2, rangeMax: 12, id: '0-2' }
    ];
    const centers = [100, 200, 300];
    const withSeparation = hooks.buildPairAnnotationLayout(pairs, {
      orientation: 'vertical',
      categoryCenter: idx => centers[idx],
      valueToCoord: value => 1000 - value,
      baseOffset: 25,
      levelGap: 25,
      strokeWidth: 1,
      fontSize: 12,
      separateConvergingEndpoints: true,
      endpointSeparationStep: 6,
      endpointSeparationMax: 12
    });
    const withoutSeparation = hooks.buildPairAnnotationLayout(pairs, {
      orientation: 'vertical',
      categoryCenter: idx => centers[idx],
      valueToCoord: value => 1000 - value,
      baseOffset: 25,
      levelGap: 25,
      strokeWidth: 1,
      fontSize: 12,
      separateConvergingEndpoints: false,
      endpointSeparationStep: 6,
      endpointSeparationMax: 12
    });
    const getGeom = (layout, id) => {
      const pair = layout.sorted.find(item => item.id === id);
      return pair ? layout.geometryByPair.get(pair) : null;
    };
    const aLeft = getGeom(withSeparation, '0-1');
    const aTop = getGeom(withSeparation, '0-2');
    const bRight = getGeom(withSeparation, '1-2');
    expect(aLeft).toBeTruthy();
    expect(aTop).toBeTruthy();
    expect(bRight).toBeTruthy();
    // Same-side boundaries (dataset 0 and dataset 2) should align.
    expect(aLeft.x1).toBeCloseTo(aTop.x1, 6);
    expect(bRight.x2).toBeCloseTo(aTop.x2, 6);
    // Converging opposite-side boundaries at dataset 1 should remain separated.
    expect(bRight.x1 - aLeft.x2).toBeGreaterThan(0);
    const woLeft = getGeom(withoutSeparation, '0-1');
    const woTop = getGeom(withoutSeparation, '0-2');
    const woRight = getGeom(withoutSeparation, '1-2');
    expect(woLeft).toBeTruthy();
    expect(woTop).toBeTruthy();
    expect(woRight).toBeTruthy();
    // Vertical bar levels/stacking must remain unchanged by endpoint separation.
    expect(aLeft.annotationCoord).toBeCloseTo(woLeft.annotationCoord, 6);
    expect(aTop.annotationCoord).toBeCloseTo(woTop.annotationCoord, 6);
    expect(bRight.annotationCoord).toBeCloseTo(woRight.annotationCoord, 6);
  });

  test('converging whiskers also separate in flipped orientation (horizontal)', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.buildPairAnnotationLayout).toBe('function');
    const pairs = [
      { ai: 0, bi: 1, rangeMax: 10, id: '0-1' },
      { ai: 1, bi: 2, rangeMax: 11, id: '1-2' },
      { ai: 0, bi: 2, rangeMax: 12, id: '0-2' }
    ];
    const centers = [100, 200, 300];
    const withSeparation = hooks.buildPairAnnotationLayout(pairs, {
      orientation: 'horizontal',
      categoryCenter: idx => centers[idx],
      valueToCoord: value => value,
      baseOffset: 25,
      levelGap: 25,
      strokeWidth: 1,
      fontSize: 12,
      separateConvergingEndpoints: true,
      endpointSeparationStep: 6,
      endpointSeparationMax: 12
    });
    const withoutSeparation = hooks.buildPairAnnotationLayout(pairs, {
      orientation: 'horizontal',
      categoryCenter: idx => centers[idx],
      valueToCoord: value => value,
      baseOffset: 25,
      levelGap: 25,
      strokeWidth: 1,
      fontSize: 12,
      separateConvergingEndpoints: false,
      endpointSeparationStep: 6,
      endpointSeparationMax: 12
    });
    const getGeom = (layout, id) => {
      const pair = layout.sorted.find(item => item.id === id);
      return pair ? layout.geometryByPair.get(pair) : null;
    };
    const aLeft = getGeom(withSeparation, '0-1');
    const aTop = getGeom(withSeparation, '0-2');
    const bRight = getGeom(withSeparation, '1-2');
    expect(aLeft).toBeTruthy();
    expect(aTop).toBeTruthy();
    expect(bRight).toBeTruthy();
    expect(aLeft.x1).toBeCloseTo(aTop.x1, 6);
    expect(bRight.x2).toBeCloseTo(aTop.x2, 6);
    expect(bRight.x1 - aLeft.x2).toBeGreaterThan(0);
    const woLeft = getGeom(withoutSeparation, '0-1');
    const woTop = getGeom(withoutSeparation, '0-2');
    const woRight = getGeom(withoutSeparation, '1-2');
    expect(woLeft).toBeTruthy();
    expect(woTop).toBeTruthy();
    expect(woRight).toBeTruthy();
    expect(aLeft.annotationCoord).toBeCloseTo(woLeft.annotationCoord, 6);
    expect(aTop.annotationCoord).toBeCloseTo(woTop.annotationCoord, 6);
    expect(bRight.annotationCoord).toBeCloseTo(woRight.annotationCoord, 6);
  });

  test('adaptive whisker obstacle gap stays pixel-stable after resize for bars and labels', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveSvgAxisUnitsPerPixel).toBe('function');
    expect(typeof hooks.resolveAdaptiveWhiskerGapUnits).toBe('function');
    expect(typeof hooks.clampAdaptiveWhiskerToExistingObstacles).toBe('function');
    const svgNS = 'http://www.w3.org/2000/svg';
    const buildLayer = ({ viewBox, width, height, xStart, xEnd, innerY, labelTop, labelBottom }) => {
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', viewBox);
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      svg.getBoundingClientRect = () => ({ width, height, top: 0, left: 0, right: width, bottom: height });
      const layer = document.createElementNS(svgNS, 'g');
      svg.appendChild(layer);
      const bar = document.createElementNS(svgNS, 'path');
      bar.setAttribute('class', 'box-significance-annotation');
      bar.setAttribute('data-sig-orientation', 'vertical');
      bar.setAttribute('data-sig-inner', String(innerY));
      bar.setAttribute('data-sig-x1', String(xStart));
      bar.setAttribute('data-sig-x2', String(xEnd));
      layer.appendChild(bar);
      const label = document.createElementNS(svgNS, 'text');
      label.setAttribute('class', 'box-significance-annotation');
      label.setAttribute('y', String(labelBottom));
      label.setAttribute('data-sig-label-top', String(labelTop));
      label.getBBox = () => ({
        x: xStart,
        y: labelTop,
        width: Math.max(1, xEnd - xStart),
        height: Math.max(1, labelBottom - labelTop)
      });
      layer.appendChild(label);
      return { svg, layer };
    };

    const gapPx = 6;
    const small = buildLayer({
      viewBox: '0 0 200 200',
      width: 200,
      height: 200,
      xStart: 45,
      xEnd: 55,
      innerY: 130,
      labelTop: 112,
      labelBottom: 120
    });
    const smallUnitsPerPx = hooks.resolveSvgAxisUnitsPerPixel(small.svg, 'y');
    const smallGap = hooks.resolveAdaptiveWhiskerGapUnits(small.svg, 'vertical', null, gapPx, gapPx);
    const smallOuter = hooks.clampAdaptiveWhiskerToExistingObstacles(
      small.layer,
      50,
      80,
      170,
      { gap: smallGap, labelGap: smallGap }
    );
    const smallPixelGapToLabel = (112 - smallOuter) / smallUnitsPerPx;
    expect(smallPixelGapToLabel).toBeCloseTo(gapPx, 4);

    const large = buildLayer({
      viewBox: '0 0 400 400',
      width: 200,
      height: 200,
      xStart: 90,
      xEnd: 110,
      innerY: 260,
      labelTop: 224,
      labelBottom: 240
    });
    const largeUnitsPerPx = hooks.resolveSvgAxisUnitsPerPixel(large.svg, 'y');
    const largeGap = hooks.resolveAdaptiveWhiskerGapUnits(large.svg, 'vertical', null, gapPx, gapPx);
    const largeOuter = hooks.clampAdaptiveWhiskerToExistingObstacles(
      large.layer,
      100,
      160,
      340,
      { gap: largeGap, labelGap: largeGap }
    );
    const largePixelGapToLabel = (224 - largeOuter) / largeUnitsPerPx;
    expect(largePixelGapToLabel).toBeCloseTo(gapPx, 4);
  });

  test('converging whiskers use a shared obstacle window and clamp to identical length', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.clampAdaptiveWhiskerToExistingObstacles).toBe('function');
    const svgNS = 'http://www.w3.org/2000/svg';
    const layer = document.createElementNS(svgNS, 'g');
    const leftObstacle = document.createElementNS(svgNS, 'path');
    leftObstacle.setAttribute('class', 'box-significance-annotation');
    leftObstacle.setAttribute('data-sig-orientation', 'vertical');
    leftObstacle.setAttribute('data-sig-inner', '118');
    leftObstacle.setAttribute('data-sig-x1', '44');
    leftObstacle.setAttribute('data-sig-x2', '47');
    layer.appendChild(leftObstacle);
    const rightObstacle = document.createElementNS(svgNS, 'path');
    rightObstacle.setAttribute('class', 'box-significance-annotation');
    rightObstacle.setAttribute('data-sig-orientation', 'vertical');
    rightObstacle.setAttribute('data-sig-inner', '114');
    rightObstacle.setAttribute('data-sig-x1', '53');
    rightObstacle.setAttribute('data-sig-x2', '56');
    layer.appendChild(rightObstacle);

    const legacyLeft = hooks.clampAdaptiveWhiskerToExistingObstacles(layer, 46, 80, 170, { gap: 4, labelGap: 4 });
    const legacyRight = hooks.clampAdaptiveWhiskerToExistingObstacles(layer, 54, 80, 170, { gap: 4, labelGap: 4 });
    expect(legacyLeft).not.toBeCloseTo(legacyRight, 6);

    const sharedLeft = hooks.clampAdaptiveWhiskerToExistingObstacles(layer, 50, 80, 170, {
      gap: 4,
      labelGap: 4,
      xRangeHalfWidth: 6
    });
    const sharedRight = hooks.clampAdaptiveWhiskerToExistingObstacles(layer, 50, 80, 170, {
      gap: 4,
      labelGap: 4,
      xRangeHalfWidth: 6
    });
    expect(sharedLeft).toBeCloseTo(sharedRight, 6);
    expect(sharedLeft).toBeCloseTo(110, 6);
  });

  test('horizontal adaptive whiskers clamp against existing bars and labels in flipped mode', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.clampAdaptiveWhiskerToExistingObstacles).toBe('function');
    const svgNS = 'http://www.w3.org/2000/svg';
    const layer = document.createElementNS(svgNS, 'g');
    const obstacle = document.createElementNS(svgNS, 'path');
    obstacle.setAttribute('class', 'box-significance-annotation');
    obstacle.setAttribute('data-sig-orientation', 'horizontal');
    obstacle.setAttribute('data-sig-inner', '110');
    obstacle.setAttribute('data-sig-x1', '44');
    obstacle.setAttribute('data-sig-x2', '56');
    layer.appendChild(obstacle);
    const label = document.createElementNS(svgNS, 'text');
    label.setAttribute('class', 'box-significance-annotation');
    label.getBBox = () => ({
      x: 116,
      y: 45,
      width: 12,
      height: 10
    });
    layer.appendChild(label);

    const clamped = hooks.clampAdaptiveWhiskerToExistingObstacles(layer, 50, 140, 92, {
      orientation: 'horizontal',
      gap: 4,
      labelGap: 4,
      xRangeHalfWidth: 8
    });
    expect(clamped).toBeCloseTo(132, 6);
  });

  test('horizontal label clearance can move the bracket beyond its previous spine', () => {
    expect(hooks).toBeDefined();
    const svgNS = 'http://www.w3.org/2000/svg';
    const layer = document.createElementNS(svgNS, 'g');
    const label = document.createElementNS(svgNS, 'text');
    label.setAttribute('class', 'box-significance-annotation');
    label.getBBox = () => ({
      x: 116,
      y: 45,
      width: 34,
      height: 10
    });
    layer.appendChild(label);

    const previousInner = 140;
    const cleared = hooks.clampAdaptiveWhiskerToExistingObstacles(layer, 50, previousInner, 92, {
      orientation: 'horizontal',
      labelGap: 4,
      xRangeHalfWidth: 8
    });
    expect(cleared).toBeCloseTo(154, 6);
    expect(cleared).toBeGreaterThan(previousInner);
  });

  test('horizontal stack clamp uses the rotated equivalent of vertical mode', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.clampAdaptiveOuterCoordForAnnotation).toBe('function');
    expect(hooks.clampAdaptiveOuterCoordForAnnotation('vertical', 50, 80, 6)).toBeCloseTo(74, 6);
    expect(hooks.clampAdaptiveOuterCoordForAnnotation('horizontal', 92, 154, 4)).toBeCloseTo(158, 6);
  });

  test('significance label font size resolves from font-controls style (label key first)', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveSignificanceLabelFontSizePx).toBe('function');
    const originalFontControls = window.Shared.fontControls;
    try{
      window.Shared.fontControls = {
        exportScopeStyles: () => ({
          'significance-label': { fontSize: '22px' },
          __graph__: { fontSize: '10px' }
        })
      };
      expect(hooks.resolveSignificanceLabelFontSizePx(12)).toBeCloseTo(22, 6);
    }finally{
      window.Shared.fontControls = originalFontControls;
    }
  });

  test('significance label font size falls back to graph scope and supports pt units', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveSignificanceLabelFontSizePx).toBe('function');
    const originalFontControls = window.Shared.fontControls;
    try{
      window.Shared.fontControls = {
        exportScopeStyles: () => ({
          __graph__: { fontSize: '18pt' }
        })
      };
      expect(hooks.resolveSignificanceLabelFontSizePx(12)).toBeCloseTo(24, 6);
    }finally{
      window.Shared.fontControls = originalFontControls;
    }
  });

  test('font style event filter only reacts to box significance-label or graph-scope styles', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.isSignificanceLabelFontStyleEvent).toBe('function');
    expect(hooks.isSignificanceLabelFontStyleEvent({
      scopeId: 'box',
      key: 'significance-label',
      storeKey: 'box::significance-label'
    })).toBe(true);
    expect(hooks.isSignificanceLabelFontStyleEvent({
      scopeId: 'box',
      key: '__graph__',
      storeKey: 'box::__graph__'
    })).toBe(true);
    expect(hooks.isSignificanceLabelFontStyleEvent({
      scopeId: 'box',
      key: 'graphTitle',
      storeKey: 'box::graphTitle'
    })).toBe(false);
    expect(hooks.isSignificanceLabelFontStyleEvent({
      scopeId: 'heatmap',
      key: 'significance-label',
      storeKey: 'heatmap::significance-label'
    })).toBe(false);
  });

  test('one-sample effect and Hodges–Lehmann shifts survive the table-to-figure projection', () => {
    const compute = (settings) => window.Shared.boxStatsModel.computeBoxStatsModel({
      statsMode: 'all',
      statsTest: 'parametric',
      statsCiLevel: 0.90,
      statsEffectParametric: 'cohenD',
      statsEffectNonParametric: 'rankBiserial',
      selection: [
        { index:0, label:'A', values:[1, 2, 3, 4, 5, 6] },
        { index:1, label:'B', values:[10, 11, 12, 13, 14, 15] }
      ],
      ...settings
    });
    const oneSample = compute({ statsMode:'oneSample', selection:[{ index:0, label:'A', values:[1, 2, 3, 4, 5, 6] }] });
    const oneSampleSummary = hooks.buildFigureSummary(oneSample, oneSample.report);
    const oneSampleText = JSON.stringify(oneSampleSummary.sections.find(section => section.key === 'results').rows);
    expect(oneSample.report.analysisSpec.primaryEffect).toBe("Cohen's d (d_z)");
    expect(oneSampleText).toContain("Effect (Cohen's d (d_z))");
    expect(oneSampleText).toContain('90% CI');

    const oneSided = compute({ statsMode:'oneSample', statsAlternative:'greater',
      selection:[{ index:0, label:'A', values:[3, 4, 5, 6, 7, 8] }] });
    const oneSidedText = JSON.stringify(hooks.buildFigureSummary(oneSided, oneSided.report).sections.find(section => section.key === 'results').rows);
    expect(oneSidedText).toContain('90% one-sided CI');
    const rankOneSample = compute({ statsMode:'oneSample', statsTest:'nonparametric', statsNonParametricVariant:'wilcoxon',
      selection:[{ index:0, label:'A', values:[3, 4, 5, 6, 7, 8] }] });
    const rankOneSampleText = JSON.stringify(hooks.buildFigureSummary(rankOneSample, rankOneSample.report).sections.find(section => section.key === 'results').rows);
    expect(rankOneSampleText).toContain('Hodges–Lehmann shift');
    expect(rankOneSampleText).toContain('Effect (Rank-biserial (signed ranks vs H₀))');

    const rank = compute({ statsTest:'nonparametric', statsNonParametricVariant:'mannWhitney' });
    const rankSummary = hooks.buildFigureSummary(rank, rank.report);
    const rankText = JSON.stringify(rankSummary.sections.find(section => section.key === 'results').rows);
    expect(rankText).toContain('Hodges–Lehmann shift (A-B)');
    expect(rankText).toContain('90% CI');
    expect(rankText).not.toContain('mean difference =');
  });
});
