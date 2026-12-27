describe('chartStyle.axisTicks.buildScale', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
  });

  test('source policy retires only affected observed ranges and preserves history endpoints', () => {
    const { axisTicks } = window.Shared.chartStyle;
    const x = {min:0,max:4,tickInterval:1,tickStart:0};
    const y = {min:0,max:100,tickInterval:20,tickStart:0};
    const before = [['X','Y','Y'],['1','23','28'],['2','35','41'],['3','51','61']];
    const config = {axis:{autoRangeHintX:x,autoRangeHintY:y}};
    const plan = data => axisTicks.planXYSourceRangeDefaults({config,data},before,true);
    const copy = () => before.map(row=>row.slice());
    const values=copy(); values[1][1]='25';
    expect(plan(values)).toEqual({before:{axis:{autoRangeHintY:y}},after:{axis:{autoRangeHintY:null}}});
    expect(axisTicks.matchesXYSourceRangeDefaults(config,plan(values).before)).toBe(true);
    expect(axisTicks.matchesXYSourceRangeDefaults(config,plan(values).after)).toBe(false);
    const changedX=copy(); changedX[1][0]='1.1';
    const expected={before:{axis:{autoRangeHintX:x,autoRangeHintY:y}},after:{axis:{autoRangeHintX:null,autoRangeHintY:null}}};
    expect(plan(changedX)).toEqual(expected);
    const missing=copy(); missing[1][1]='';
    expect(plan(missing)).toEqual(expected);
    expect(axisTicks.planXYSourceRangeDefaults({config:{...config,equalScaleAxes:true},data:values},before,true)).toEqual(expected);
    const renamed=copy(); renamed[0][1]='Renamed';
    expect(plan(renamed)).toBeNull();
    expect(plan(copy())).toBeNull();
    expect(config.axis).toEqual({autoRangeHintX:x,autoRangeHintY:y});
  });

  test.each([{}, { manualMin: 3 }, { manualMax: 19 }, { manualMin: 3, manualMax: 19 }])(
    'a signed explicit origin changes only lattice alignment, not frame or spacing: %j', bounds => {
      const { chartStyle: { axisTicks } } = window.Shared;
      for(const fixedStep of [null, 4]){
        const options = { dataMin: 3, dataMax: 19, targetTickCount: 6, fixedStep, ...bounds };
        const base = axisTicks.buildScale(options);
        const origin = -1;
        const scale = axisTicks.buildScale({ ...options, tickStart: origin });
        expect(scale).toMatchObject({ min: base.min, max: base.max, step: base.step });
        expect(scale.ticks.length).toBeGreaterThan(1);
        expect(scale.ticks.every(tick => tick >= scale.min && tick <= scale.max)).toBe(true);
        for(const tick of scale.ticks){
          const index = (tick - origin) / scale.step;
          expect(index).toBeCloseTo(Math.round(index), 9);
        }
      }
    });

  test('an explicit origin does not fabricate a tick inside a frame containing no lattice point', () => {
    const { chartStyle: { axisTicks } } = window.Shared;
    expect(axisTicks.buildScale({ manualMin: 2, manualMax: 3, fixedStep: 10, tickStart: 0 }))
      .toEqual({ min: 2, max: 3, ticks: [], step: 10 });
  });

  test.each([
    {manualMin:3,manualMax:19},{manualMin:3},{manualMax:19},{}
  ])('automatic origin policy changes only the resolved lattice (%j)', bounds => {
    const {chartStyle}=window.Shared;
    for(const fixedStep of [4,null]){
      const base=chartStyle.axisTicks.buildScale({dataMin:3,dataMax:19,targetTickCount:6,fixedStep,...bounds});
      const original=JSON.parse(JSON.stringify(base));
      for(const policy of ['zero','frame']){
        const settings={tickOriginPolicy:policy,tickStart:null};
        const actual=chartStyle.axisTicks.applyMajorTickOrigin({...base},settings);
        const origin=policy==='zero'?0:original.min;
        const expected=[];
        for(let i=Math.ceil((original.min-origin)/original.step-1e-9);
          i<=Math.floor((original.max-origin)/original.step+1e-9);i++){
          expected.push(Number((origin+i*original.step).toPrecision(12)));
        }
        expect(actual).toMatchObject({min:original.min,max:original.max,step:original.step,ticks:expected});
        expect(settings).toEqual({tickOriginPolicy:policy,tickStart:null});
      }
      expect(chartStyle.axisTicks.applyMajorTickOrigin({...base},{tickOriginPolicy:'frame',tickStart:1})).toEqual(original);
      expect(chartStyle.axisTicks.applyMajorTickOrigin({...base},{tickOriginPolicy:'zero'},true)).toEqual(original);
      expect(chartStyle.axisTicks.applyMajorTickOrigin({...base},{})).toEqual(original);
      expect(base).toEqual(original);
    }
  });

  test('automatic origin policy overrides the observed anchor without retiring the saved frame and step',()=>{
    const {chartStyle}=window.Shared;
    const hint={min:null,max:null,logBase:0,tickInterval:5,tickStart:3};
    const original=chartStyle.axisTicks.buildScale({manualMin:3,manualMax:18,autoRangeHint:hint});
    expect(original.ticks).toEqual([3,8,13,18]);
    const zero=chartStyle.axisTicks.applyMajorTickOrigin({...original},{tickOriginPolicy:'zero'});
    expect(zero).toEqual({...original,ticks:[5,10,15],majorOrigin:0});
    expect(hint).toEqual({min:null,max:null,logBase:0,tickInterval:5,tickStart:3});
    const frame=chartStyle.axisTicks.applyMajorTickOrigin({...zero},{tickOriginPolicy:'frame'});
    expect(frame).toEqual({...original,majorOrigin:3});
    const empty=chartStyle.axisTicks.applyMajorTickOrigin({min:2,max:3,step:10,ticks:[2]},{tickOriginPolicy:'zero'});
    expect(empty.ticks).toEqual([]);
    expect(chartStyle.axisTicks.resolveMajorTickOrigin(empty,{tickOriginPolicy:'zero'})).toBe(0);
  });

  test.each([false,true])('origin preference preserves absence and serializes only selected axes (nested=%s)',nested=>{
    const {chartStyle}=window.Shared;
    const settings={x:{tickOriginPolicy:'zero'},y:{tickOriginPolicy:null}};
    const saved=chartStyle.serializeTickOriginPolicy(settings,nested);
    expect(saved).toEqual(nested?{tickOriginPolicy:{x:'zero'}}:{tickOriginPolicyX:'zero'});
    expect(chartStyle.readTickOriginPolicy(saved,'x',nested)).toBe('zero');
    expect(chartStyle.readTickOriginPolicy(saved,'y',nested)).toBeNull();
    expect(chartStyle.serializeTickOriginPolicy({x:{},y:{}},nested)).toEqual({});
    expect(chartStyle.normalizeTickOriginPolicy('unknown')).toBeNull();
  });

  test('a subnanometric explicit lattice never emits ticks outside its frame', () => {
    const { chartStyle: { axisTicks } } = window.Shared;
    expect(axisTicks.buildScale({ manualMin: 0, manualMax: 3e-10, fixedStep: 1e-10, tickStart: 0 }))
      .toEqual({ min: 0, max: 3e-10, ticks: [0, 1e-10, 2e-10, 3e-10], step: 1e-10 });
  });

  test('uses small spans instead of inflating to unit range', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.002,
      dataMax: 0.018,
      targetTickCount: 6
    });

    expect(scale.ticks.length).toBeGreaterThan(2);
    expect(scale.step).toBeLessThan(0.05);
    expect(scale.max - scale.min).toBeLessThan(0.1);
  });

  test('keeps imported manual bounds and anchors ticks at Prism tick start', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 200,
      dataMax: 400,
      manualMin: 220,
      manualMax: 380,
      targetTickCount: 5,
      fixedStep: 40,
      tickStart: 220
    });

    expect(scale).toMatchObject({ min: 220, max: 380, step: 40 });
    expect(scale.ticks).toEqual([220, 260, 300, 340, 380]);
  });

  test('uses Prism cached automatic bounds without marking them as manual', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0,
      dataMax: 400,
      autoRangeDataMin: 235,
      autoRangeDataMax: 365,
      autoRangeHint: { min: 200, max: 400, tickInterval: 50, tickStart: 200 },
      fixedStep: 50,
      targetTickCount: 5
    });

    expect(scale).toMatchObject({ min: 200, max: 400, step: 50 });
    expect(scale.ticks).toEqual([200, 250, 300, 350, 400]);
  });

  test('keeps missing optional range ticks unset', () => {
    const { chartStyle } = window.Shared;
    expect(chartStyle.axisTicks.normalizeAutoRangeHint({
      min: 0,
      max: 10,
      tickInterval: null,
      tickStart: null
    })).toEqual({ min: 0, max: 10, tickInterval: null, tickStart: null });
  });

  test('ignores a cached automatic range when data no longer fits or the user set manual bounds', () => {
    const { chartStyle } = window.Shared;
    const autoRangeHint = { min: 200, max: 400, tickInterval: 50, tickStart: 200 };
    const expanded = chartStyle.axisTicks.buildScale({
      dataMin: 0,
      dataMax: 450,
      autoRangeDataMin: 235,
      autoRangeDataMax: 450,
      autoRangeHint,
      fixedStep: 50,
      targetTickCount: 5
    });
    const manual = chartStyle.axisTicks.buildScale({
      dataMin: 200,
      dataMax: 400,
      manualMin: 220,
      manualMax: 380,
      autoRangeHint,
      fixedStep: 40,
      tickStart: 220,
      targetTickCount: 5
    });

    expect(expanded.min).toBeLessThanOrEqual(235);
    expect(expanded.max).toBeGreaterThanOrEqual(450);
    expect(manual).toMatchObject({ min: 220, max: 380, step: 40 });
  });

  test.each([2, 10])('log%s cached automatic limits never replace current data extrema', base => {
    const { chartStyle } = window.Shared;
    const transform = value => Math.log(value) / Math.log(base);
    const hint = { min: 1, max: base ** 2, tickStart: 1, tickInterval: 1 };
    const valid = { min: 0, max: 3, ticks: [], step: 1 };
    expect(chartStyle.axisTicks.applyLogTicks(valid, { fallbackMin: 0.1, fallbackMax: 1.8,
      autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
    expect(valid).toMatchObject({ min: 0, max: 2, ticks: [0, 1, 2], step: 1 });
    const stale = { min: 0, max: 3, ticks: [], step: 1 };
    expect(chartStyle.axisTicks.applyLogTicks(stale, { fallbackMin: 0.1, fallbackMax: 2.4,
      autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
    expect(stale.max).toBeGreaterThanOrEqual(2.4);
    const manual = { min: 0, max: 3, ticks: [], step: 1 };
    chartStyle.axisTicks.applyLogTicks(manual, { fallbackMin: 0.1, fallbackMax: 2.4,
      manualMin: 0.3, manualMax: 1.7, autoRangeHint: hint, transformAutoRangeValue: transform });
    expect(manual).toMatchObject({ min: 0.3, max: 1.7 });
  });

  test('rejects invalid projected and excessively dense logarithmic range hints', () => {
    const { chartStyle } = window.Shared;
    const transform = value => value > 0 ? Math.log10(value) : null;
    for(const hint of [{ min: 0, max: 100 }, { min: 1, max: 100, tickInterval: 0.00001 }]){
      const scale = { min: 0, max: 2, ticks: [], step: 1 };
      expect(chartStyle.axisTicks.applyLogTicks(scale, { fallbackMin: 0.2, fallbackMax: 1.8,
        autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
      expect(scale).toMatchObject({ min: 0, max: 2, ticks: [0, 1, 2], step: 1 });
    }
  });

  test('keeps a manual frame whose span is not a multiple of the tick interval', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.4,
      dataMax: 3.5,
      manualMin: 0.3,
      manualMax: 3.7,
      fixedStep: 1,
      targetTickCount: 5
    });

    expect(scale).toMatchObject({ min: 0.3, max: 3.7, step: 1 });
    expect(scale.ticks).toEqual([0.3, 1.3, 2.3, 3.3]);
  });

  test('never emits a tick outside the manual frame', () => {
    const { chartStyle } = window.Shared;
    const cases = [
      { manualMin: 0.3, manualMax: 3.7, fixedStep: 1 },
      { manualMin: 0.1, manualMax: 0.5, fixedStep: 0.3 },
      { manualMin: 0, manualMax: 100, fixedStep: 30 },
      { manualMin: -2.5, manualMax: 2.5, fixedStep: 0.7 },
      { manualMin: 0.3, manualMax: 0.5, fixedStep: 1 }
    ];
    cases.forEach(options => {
      const scale = chartStyle.axisTicks.buildScale({ dataMin: 0, dataMax: 1, ...options });
      expect(scale.min).toBe(options.manualMin);
      expect(scale.max).toBe(options.manualMax);
      expect(scale.ticks.length).toBeGreaterThan(0);
      expect(Math.min(...scale.ticks)).toBeGreaterThanOrEqual(options.manualMin);
      expect(Math.max(...scale.ticks)).toBeLessThanOrEqual(options.manualMax);
    });
  });

  test.each([
    { manualMin: 0, manualMax: 10 },
    { manualMin: 3, manualMax: 29 },
    { manualMin: 0.1, manualMax: 0.5 }
  ])('automatic spacing is determined by the complete manual frame: %j', bounds => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const options = { ...bounds, targetTickCount: 6 };
    const frame = axisTicks.buildScale({
      ...options, dataMin: bounds.manualMin, dataMax: bounds.manualMax
    });
    expect(frame.min).toBe(bounds.manualMin);
    expect(frame.max).toBe(bounds.manualMax);
    expect(frame.ticks.length).toBeGreaterThan(2);
    // Off-frame observations cannot alter the density or anchor of a
    // completely manual axis, including after an ordinary data edit.
    for (const extent of [
      { dataMin: -100000, dataMax: 100000 },
      { dataMin: bounds.manualMin, dataMax: 100000 },
      { dataMin: -100000, dataMax: bounds.manualMax }
    ]) {
      expect(axisTicks.buildScale({ ...options, ...extent })).toEqual(frame);
    }
  });

  test('honours a manual maximum exactly and rounds only the automatic minimum', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.35,
      dataMax: 3.4,
      manualMax: 3.7,
      fixedStep: 1,
      targetTickCount: 5
    });

    expect(scale.max).toBe(3.7);
    expect(scale.ticks[scale.ticks.length - 1]).toBe(3.7);
    expect(scale.min).toBeLessThanOrEqual(0.35);
    expect(scale.ticks.every(tick => tick <= 3.7 && tick >= scale.min)).toBe(true);
  });

  test('honours a manual minimum exactly and rounds only the automatic maximum', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.35,
      dataMax: 3.4,
      manualMin: 0.5,
      fixedStep: 1,
      targetTickCount: 5
    });

    expect(scale.min).toBe(0.5);
    expect(scale.ticks[0]).toBe(0.5);
    expect(scale.max).toBeGreaterThanOrEqual(3.4);
    expect(scale.max - scale.ticks[scale.ticks.length - 1]).toBeLessThan(1e-9);
  });

  test.each([
    [{ manualMin: 3 }, { min: 3, max: 12, ticks: [4, 6, 8, 10, 12], step: 2 }],
    [{ manualMax: 7 }, { min: -4, max: 7, ticks: [-4, -2, 0, 2, 4, 6], step: 2 }]
  ])('saved automatic endpoint remains independent of the opposite manual endpoint: %j', (manual, expected) => {
    const { chartStyle } = window.Shared;
    const hint = Object.freeze({ min: -4, max: 12, tickInterval: 3, tickStart: 1 });
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 2, dataMax: 9, ...manual, autoRangeHint: hint, fixedStep: 2, tickStart: 0
    });
    expect(scale).toMatchObject(expected);
  });

  test.each([2, 10])('log%s retains the automatic endpoint independently of the manual endpoint', base => {
    const { chartStyle } = window.Shared;
    const transform = value => Math.log(value) / Math.log(base);
    const hint = Object.freeze({ min: base ** -2, max: base ** 4, tickInterval: 1, tickStart: 1 });
    for (const [manual, expected] of [
      [{ manualMin: 0.3 }, { min: 0.3, max: 4, ticks: [1, 2, 3, 4], step: 1 }],
      [{ manualMax: 1.7 }, { min: transform(hint.min), max: 1.7, ticks: [-2, -1, 0, 1], step: 1 }]
    ]) {
      const scale = { min: 0.1, max: 2.4, ticks: [], step: 1 };
      expect(chartStyle.axisTicks.applyLogTicks(scale, { fallbackMin: 0.1, fallbackMax: 2.4,
        ...manual, autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
      expect(scale).toMatchObject(expected);
    }
  });

  test.each([
    [{ manualMin: 3 }, 3, 15, 'max', 15],
    [{ manualMax: 7 }, -7, 7, 'min', -7]
  ])('stale automatic endpoint must not clip new data: %j', (manual, dataMin, dataMax, automatic, limit) => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin, dataMax, ...manual, autoRangeHint: { min: -4, max: 12 },
      fixedStep: 2, tickStart: 0
    });
    if (automatic === 'max') expect(scale.max).toBeGreaterThanOrEqual(limit);
    else expect(scale.min).toBeLessThanOrEqual(limit);
    if (manual.manualMin !== undefined) expect(scale.min).toBe(manual.manualMin);
    else expect(scale.max).toBe(manual.manualMax);
  });

  test('retiring one automatic endpoint preserves the opposite endpoint and saved tick hints', () => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const hint = Object.freeze({ min: -4, max: 12, tickInterval: 3, tickStart: 1, logBase: 0 });
    const retained = axisTicks.invalidateAutoRangeHintEndpoint(hint, 'min');
    expect(retained).toEqual({ ...hint, min: null });
    expect(axisTicks.normalizeAutoRangeHint(JSON.parse(JSON.stringify(retained)))).toEqual(retained);
    expect(axisTicks.invalidateAutoRangeHintEndpoint(retained, 'min')).toEqual(retained);
    expect(axisTicks.invalidateAutoRangeHintEndpoint(retained, 'max')).toBeNull();
    expect(axisTicks.normalizeAutoRangeHint({ min: null, max: null })).toBeNull();
    expect(axisTicks.normalizeAutoRangeHint({ max: 12 })).toBeNull();
    expect(axisTicks.normalizeAutoRangeHint({ min: 'invalid', max: 12 })).toBeNull();
    expect(hint.min).toBe(-4);
  });

  test.each([
    ['min', { min: 2, max: 12, ticks: [2, 4, 6, 8, 10, 12], step: 2 }],
    ['max', { min: -4, max: 10, ticks: [-4, -2, 0, 2, 4, 6, 8, 10], step: 2 }]
  ])('cleared %s uses ordinary automatic geometry while retaining the other hint', (endpoint, expected) => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const hint = axisTicks.invalidateAutoRangeHintEndpoint({ min: -4, max: 12 }, endpoint);
    const options = { dataMin: 2, dataMax: 9, fixedStep: 2, tickStart: 0 };
    expect(axisTicks.buildScale({ ...options, autoRangeHint: hint })).toMatchObject(expected);
  });

  test('a partial hint cannot clip new observations or affect a manual endpoint', () => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const options = { dataMin: 2, dataMax: 15, fixedStep: 2, tickStart: 0 };
    const hint = { min: null, max: 12 };
    expect(axisTicks.buildScale({ ...options, autoRangeHint: hint })).toEqual(axisTicks.buildScale(options));
    const manual = { ...options, manualMax: 7 };
    expect(axisTicks.buildScale({ ...manual, autoRangeHint: hint })).toEqual(axisTicks.buildScale(manual));
  });

  test('saved automatic spacing decorates an exact fully manual linear frame', () => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const hint = Object.freeze({ min: null, max: null, logBase: 0, tickInterval: 3, tickStart: 1 });
    const options = { dataMin: -200, dataMax: 300, manualMin: 0, manualMax: 10,
      targetTickCount: 6, autoRangeHint: hint };
    expect(axisTicks.normalizeAutoRangeHint(JSON.parse(JSON.stringify(hint)))).toEqual(hint);
    expect(axisTicks.buildScale(options)).toEqual({
      min: 0, max: 10, step: 3, ticks: [1, 4, 7, 10], savedSpacingApplied: true
    });
    expect(axisTicks.buildScale({ ...options, fixedStep: 2, tickStart: 0 }))
      .toEqual({ min: 0, max: 10, step: 2, ticks: [0, 2, 4, 6, 8, 10], savedSpacingApplied: true });
    expect(axisTicks.invalidateAutoRangeHintEndpoint(hint, 'min')).toBeNull();
    expect(axisTicks.invalidateAutoRangeHintEndpoint(hint, 'max')).toBeNull();
  });

  test('spacing-only hint is not an endpoint hint or an unbounded tick generator', () => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const hint = { min: null, max: null, logBase: 0, tickInterval: 3, tickStart: 1 };
    const automatic = { dataMin: 0, dataMax: 10, targetTickCount: 6 };
    for(const bounds of [{}, { manualMin: 0 }, { manualMax: 10 }]){
      const options = { ...automatic, ...bounds };
      expect(axisTicks.buildScale({ ...options, autoRangeHint: hint })).toEqual(axisTicks.buildScale(options));
    }
    const manual = { ...automatic, manualMin: 0, manualMax: 10 };
    expect(axisTicks.buildScale({ ...manual, autoRangeHint: { ...hint, tickInterval: 0.00001 } }))
      .toEqual(axisTicks.buildScale(manual));
    expect(axisTicks.normalizeAutoRangeHint({ ...hint, tickInterval: null })).toBeNull();
    expect(axisTicks.normalizeAutoRangeHint({ ...hint, logBase: 10 })).toBeNull();
    expect(axisTicks.normalizeAutoRangeHint({ ...hint, logBase: undefined })).toBeNull();
  });

  test.each([2, 10])('log%s ignores dormant linear spacing-only observations', base => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const hint = { min: null, max: null, logBase: 0, tickInterval: 3, tickStart: 1 };
    const options = { fallbackMin: 0, fallbackMax: 3, manualMin: 0, manualMax: 3 };
    const ordinary = { min: 0, max: 3, ticks: [], step: 1 };
    const observed = { ...ordinary, ticks: [] };
    const transform = jest.fn(value => Math.log(value) / Math.log(base));
    expect(axisTicks.applyLogTicks(ordinary, options)).toBe(true);
    expect(axisTicks.applyLogTicks(observed, { ...options, autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
    expect(observed).toEqual(ordinary);
    expect(transform).not.toHaveBeenCalled();
  });

  test.each([2, 10])('log%s partial hint never transforms a missing endpoint', base => {
    const { chartStyle: { axisTicks } } = window.Shared;
    const transform = value => {
      expect(value).not.toBeNull();
      return Math.log(value) / Math.log(base);
    };
    const scale = { min: 0.1, max: 2.4, ticks: [], step: 1 };
    const hint = { min: null, max: base ** 4, tickInterval: 1, tickStart: 1 };
    expect(axisTicks.applyLogTicks(scale, { fallbackMin: 0.1, fallbackMax: 2.4,
      autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
    expect(scale).toMatchObject({ min: 0, max: 4, ticks: [0, 1, 2, 3, 4], step: 1 });
  });
});
