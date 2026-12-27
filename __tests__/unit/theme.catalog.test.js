describe('Shared.themeCatalog', () => {
  let catalog;

  beforeEach(() => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/theme/themeCatalog.js');
    catalog = window.Shared.themeCatalog;
  });

  test('built-in definitions are available before UI initialization', () => {
    const schemes = catalog.list();
    expect(schemes).toHaveLength(48);
    expect(schemes.map(s => s.id)).toEqual([...new Set(schemes.map(s => s.id))].sort());
    expect(catalog.getScheme('normal')).toBeDefined();
    expect(catalog.getScheme('dark-light')).toBeDefined();
    expect(catalog.registerScheme).toBeUndefined();
    expect(catalog.registerAll).toBeUndefined();
  });

  test('full-resolution perceptual palettes are distinct from historical palettes', () => {
    const oracle = require('../fixtures/prism-quantitative-color-oracle.json');
    for (const [index, name] of ['viridis', 'magma', 'inferno', 'plasma'].entries()) {
      const scheme = catalog.getScheme('surface-' + name + '-256');
      const dark = catalog.getScheme(scheme.id + '-dark');
      expect(scheme.sequential).toEqual(oracle.ramps[index]);
      expect(dark.sequential).toEqual(scheme.sequential);
      expect(scheme.surfaceRamp).toBe(name + '-256');
      if (name !== 'inferno') expect(catalog.getScheme('surface-' + name).sequential.length).toBeLessThan(256);
    }
  });

  test.each(['categorical', 'sequential'])('every scheme has valid non-empty %s colors', property => {
    for (const scheme of catalog.list()) {
      expect(scheme[property].length).toBeGreaterThan(0);
      expect(scheme[property].every(color => /^#[0-9a-f]{6}$/i.test(color))).toBe(true);
    }
  });

  test('every scheme has valid diverging colors, appearance tokens and ramp references', () => {
    for (const scheme of catalog.list()) {
      expect(Object.keys(scheme.diverging).sort()).toEqual(['negative', 'positive', 'zero']);
      expect(Object.keys(scheme.tokens).sort()).toEqual(['axisColor', 'background', 'borderColor', 'gridColor', 'textColor']);
      for (const color of [...Object.values(scheme.diverging), ...Object.values(scheme.tokens)]) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/i);
      }
      expect(scheme.densityPalette).toBeTruthy();
      expect(scheme.surfaceRamp).toBeTruthy();
    }
  });

  test('definitions and their nested values cannot be changed through lookup', () => {
    for (const scheme of catalog.list()) {
      expect(Object.isFrozen(scheme)).toBe(true);
      for (const value of Object.values(scheme)) {
        if (value && typeof value === 'object') expect(Object.isFrozen(value)).toBe(true);
      }
    }
    const original = catalog.getScheme('normal').categorical[0];
    expect(Reflect.set(catalog.getScheme('normal').categorical, 0, '#123456')).toBe(false);
    expect(catalog.getScheme('normal').categorical[0]).toBe(original);
  });

  test('historical scientific colors are independent of mutable legacy globals', () => {
    const previous = window.DEFAULT_SCATTER_COLORS;
    try {
      jest.resetModules();
      delete window.Shared;
      window.DEFAULT_SCATTER_COLORS = ['#abcdef'];
      window.Shared = { palette: { DEFAULT_SCATTER_COLORS: ['#123456'] } };
      require('../../js/shared/theme/themeCatalog.js');
      expect(window.Shared.themeCatalog.getScheme('scientific').categorical[0]).toBe('#0000ff');
    } finally {
      if (previous === undefined) delete window.DEFAULT_SCATTER_COLORS;
      else window.DEFAULT_SCATTER_COLORS = previous;
    }
  });

  test('lookup normalizes IDs, uses explicit fallback and excludes prototype properties', () => {
    expect(catalog.getScheme(' SCIENTIFIC ')).toBe(catalog.getScheme('scientific'));
    expect(catalog.getScheme('missing')).toBeNull();
    expect(catalog.getScheme('missing', 'dark')).toBe(catalog.getScheme('dark'));
    expect(catalog.getScheme('missing', 'also-missing')).toBeNull();
    expect(catalog.getScheme('constructor')).toBeNull();
    expect(catalog.getScheme('__proto__')).toBeNull();
  });

  test('list returns a fresh array without exposing mutable definitions', () => {
    const first = catalog.list();
    const length = first.length;
    first.pop();
    expect(catalog.list()).toHaveLength(length);
    expect(catalog.list()).not.toBe(first);
  });

  test('paired appearances retain their historical palette identity and categorical colors', () => {
    for (const scheme of catalog.list()) {
      const identity = catalog.schemeIdentity(scheme.id);
      for (const appearance of ['light', 'dark']) {
        const pairedId = catalog.composeSchemeId(identity.paletteId, appearance);
        const paired = catalog.getScheme(pairedId);
        expect(paired).not.toBeNull();
        expect(paired.categorical).toEqual(scheme.categorical);
        expect(catalog.schemeIdentity(pairedId)).toEqual({ paletteId: identity.paletteId, appearance });
      }
    }
  });

  test('component overrides are frozen and preserve Box and Venn historical semantics', () => {
    expect(catalog.resolveCategoricalPalette('box', catalog.getScheme('grayscale')))
      .toEqual(['#D1D1D1', '#4d4d4d', '#a6a6a6', '#000000', '#c9c9c9', '#e0e0e0']);
    const vivid = catalog.getScheme('scientific');
    expect(catalog.resolveCategoricalPalette('venn', vivid)).toEqual(['#0000ff', '#ff0000', '#00aa00']);
    expect(Object.isFrozen(catalog.getScientificDefaults('venn').upset)).toBe(true);
    expect(Object.isFrozen(catalog.resolveCategoricalPalette('box', vivid))).toBe(true);
    expect(catalog.getScientificDefaults('missing')).toBeNull();
  });

  describe('setTypeDefault / getTypeDefault', () => {
    test('provides canonical component defaults', () => {
      expect(catalog.getTypeDefault('scatter')).toBe('normal');
      expect(catalog.getTypeDefault('box')).toBe('grayscale');
      expect(catalog.getTypeDefault('surface')).toBe('surface-viridis');
    });

    test('stores and normalizes a type default without changing the catalog', () => {
      const original = catalog.getScheme('normal');
      expect(catalog.setTypeDefault(' SCATTER ', ' DARK ')).toBe(true);
      expect(catalog.getTypeDefault('scatter')).toBe('dark');
      expect(catalog.getScheme('normal')).toBe(original);
    });

    test('supports explicit fallback', () => {
      expect(catalog.getTypeDefault('line', 'dark')).toBe('dark');
      expect(catalog.getTypeDefault('line')).toBe('normal');
    });

    test('rejects empty type or ID', () => {
      expect(catalog.setTypeDefault('', 'dark')).toBe(false);
      expect(catalog.setTypeDefault('scatter', '')).toBe(false);
    });
  });

  test('type options are available before mounting and reflect the single catalog policy', () => {
    const base = ['normal', 'scientific', 'soft', 'grayscale', 'colorblind-8', 'dark'];
    const categorical = [...base, 'tol-bright', 'tol-muted', 'tol-high-contrast', 'aaas', 'jco', 'jama', 'npg'];
    for (const type of ['box', 'line', 'scatter', 'pca', 'hist', 'pie', 'roc', 'survival', 'venn']) {
      expect(catalog.getTypeOptions(type)).toEqual(categorical);
    }
    expect(catalog.getTypeOptions('heatmap')).toEqual(base);
    expect(catalog.getTypeOptions(' SURFACE ')).toEqual(['surface-viridis', 'surface-plasma', 'surface-magma', 'surface-turbo', 'surface-bluered', 'surface-grayscale',
      'surface-viridis-256', 'surface-plasma-256', 'surface-magma-256', 'surface-inferno-256', 'dark']);
    const options = catalog.getTypeOptions('box');
    options.pop();
    expect(catalog.getTypeOptions('box')).toEqual(categorical);
    expect(catalog.getTypeOptions('missing')).toEqual([]);
    expect(catalog.setTypeOptions).toBeUndefined();
  });

  test.each([["tol-bright",7],["tol-muted",9],["tol-high-contrast",3],["aaas",10],["jco",10],["jama",7],["npg",10]])('%s has the documented categorical capacity, independent light/dark identity and no quantitative admission', (id, count) => {
    const palette = catalog.getScheme(id);
    expect(palette.categorical).toHaveLength(count);
    expect(new Set(palette.categorical).size).toBe(count);
    expect(catalog.getScheme(id + '-dark').categorical).toBe(palette.categorical);
    expect(catalog.getTypeOptions('heatmap')).not.toContain(id);
    expect(catalog.getTypeOptions('surface')).not.toContain(id);
  });

  test('Science-inspired AAAS retains the exact upstream order', () => {
    expect(catalog.getScheme('aaas').categorical).toEqual([
      '#3b4992', '#ee0000', '#008b45', '#631879', '#008280',
      '#bb0021', '#5f559b', '#a20056', '#808180', '#1b1919'
    ]);
  });

  test('snapshot is isolated from catalog and later configuration changes', () => {
    const snap = catalog.snapshot();
    snap.schemes.normal.categorical[0] = '#abcdef';
    catalog.setTypeDefault('scatter', 'dark');
    expect(catalog.getScheme('normal').categorical[0]).not.toBe('#abcdef');
    expect(snap.typeDefaults.scatter).toBeUndefined();
    snap.typeOptions.scatter.pop();
    expect(catalog.getTypeOptions('scatter')).toContain('dark');
  });
});


describe('quantitative mapping', () => {
  const { compileScale, normalizePalette, normalizeStyle, editStyle, resamplePalette, MAX_PALETTE_STOPS } = require('../../js/shared/quantitativeRamp.js');
  const triple = ['#000000', '#808080', '#ffffff'];

  test.each([
    [{min:-2.62,max:4.95},[-4.95,4.95],[0,1]],
    [{min:1,max:7},[1,7],[0.5,1]],
    [{min:-7,max:-1},[-7,-1],[0,0.5]],
    [{min:0,max:7},[0,7],[0.5,1]],
    [{min:-7,max:0},[-7,0],[0,0.5]],
    [{min:7,max:7},[7,7],[0.5,0.5]]
  ])('palette-only edits preserve automatic signed domain and endpoint semantics: %j', (stats,bounds,ratios) => {
    const current=normalizeStyle({version:1,palette:triple,scale:{mode:'signed'}});
    const next=editStyle({...current,stats},{palette:resamplePalette(triple,7)});
    expect(next.scale).toEqual(current.scale);
    expect(normalizeStyle(JSON.parse(JSON.stringify(next)))).toEqual(next);
    const before=compileScale(stats,current.palette,current.scale);
    const after=compileScale(stats,next.palette,next.scale);
    expect([after.domain.domainMin,after.domain.domainMax]).toEqual(bounds);
    expect(bounds.map(after.colorForValue)).toEqual(bounds.map(before.colorForValue));
    const colors=compileScale({min:0,max:1},triple).colorForValue;
    expect(bounds.map(after.colorForValue)).toEqual(ratios.map(colors));
    if(bounds[0]<bounds[1]) expect(bounds.map(after.valueToRatio)).toEqual([0,1]);
    const linear=editStyle({...next,stats},{scale:{mode:'linear'}});
    expect(linear.palette).toEqual(next.palette);
    expect(editStyle({...linear,stats},{scale:{mode:'signed'}})).toEqual(next);
    expect(editStyle(next,{missingColor:'#123456'}).scale).toEqual(next.scale);
    expect(editStyle(next,{scale:{interpolation:'toward-next'}}).scale.mode).toBe('signed');
  });

  test('ordinary multi-stop palettes preserve every physical stop and edit only the selected color', () => {
    const palette = Array.from({ length: MAX_PALETTE_STOPS }, (_, i) => '#' + i.toString(16).padStart(2, '0') + '4080');
    const style = normalizeStyle({ version: 1, palette, scale: { mode: 'linear', min: 0, max: 255 } });
    expect(style.palette).toEqual(palette);
    expect(Object.isFrozen(style.palette)).toBe(true);
    expect(style.palette).not.toBe(palette);
    expect(normalizeStyle(JSON.parse(JSON.stringify(style)))).toEqual(style);
    const scale = compileScale({ min: 0, max: 255 }, style.palette, style.scale);
    expect(scale.stops).toHaveLength(256);
    expect(palette.map((_, i) => scale.colorForValue(i))).toEqual(palette.map((_, i) => `rgb(${i},64,128)`));
    const next = editStyle(style, { stop: { index: 127, color: '#123456' } });
    expect(next.palette).toEqual(palette.map((color, i) => i === 127 ? '#123456' : color));
    expect(style.palette).toEqual(palette);
    expect(next.scale).toEqual(style.scale);
    expect(resamplePalette(palette, 256)).toEqual(palette);
    expect(resamplePalette(['#000000','#ffffff'], 6)).toEqual([
      '#000000','#333333','#666666','#999999','#cccccc','#ffffff'
    ]);
    expect(resamplePalette(['#000000','#ffffff'], 256)).toEqual(palette.map((_, i) => '#' + i.toString(16).padStart(2, '0').repeat(3)));
    for(const count of [1,257,2.5,NaN]) expect(()=>resamplePalette(triple,count)).toThrow(RangeError);
    expect(()=>normalizePalette(Array(257).fill('#123456'))).toThrow(TypeError);
    const sparse = ['#000000','#ffffff','#abcdef','#123456'];
    delete sparse[2];
    expect(()=>normalizePalette(sparse)).toThrow(TypeError);
  });

  test.each(require('../fixtures/prism-quantitative-color-oracle.json').cases)(
    'endpoint interpolation matches independent native $name cell colors', ({ values, actual }) => {
      const { ramps } = require('../fixtures/prism-quantitative-color-oracle.json');
      const stats = { min: Math.min(...values), max: Math.max(...values) };
      for(const [index, palette] of ramps.entries()){
        const style = normalizeStyle({ version: 1, palette, scale: { interpolation: 'toward-next' } });
        const scale = compileScale(stats, style.palette, style.scale);
        const hex = rgb => '#' + rgb.match(/\d+/g).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
        expect(values.map(value => hex(scale.colorForValue(value)))).toEqual(actual[index]);
        expect(normalizeStyle(JSON.parse(JSON.stringify(style)))).toEqual(style);
        expect(editStyle(style, { scale: { interpolation: 'nearest' } }).scale).toEqual({ mode: 'linear', min: null, max: null });
      }
    }
  );

  test('endpoint policy preserves extreme, narrow, constant, centered and clipped domain semantics', () => {
    const palette = ['#000000', '#030303'];
    const settings = { interpolation: 'toward-next' };
    const narrowMax = 1 + 2 * Number.EPSILON;
    const cases = [
      [{ min: -Number.MAX_VALUE, max: Number.MAX_VALUE }, settings, 0, 'rgb(2,2,2)'],
      [{ min: 1, max: narrowMax }, settings, 1 + Number.EPSILON, 'rgb(2,2,2)'],
      [{ min: 0, max: 2 * Number.MIN_VALUE }, settings, Number.MIN_VALUE, 'rgb(2,2,2)'],
      [{ min: 7, max: 7 }, settings, 7, 'rgb(2,2,2)'],
      [{ min: -10, max: 20 }, { ...settings, mode: 'centered', center: 2 }, 2, 'rgb(2,2,2)'],
      [{ min: 5, max: 10 }, { ...settings, min: 7, max: 9 }, 5, 'rgb(0,0,0)'],
      [{ min: 5, max: 10 }, { ...settings, min: 7, max: 9 }, 10, 'rgb(3,3,3)']
    ];
    for(const [stats, scale, value, expected] of cases){
      const compiled = compileScale(stats, palette, scale);
      expect(compiled.colorForValue(value)).toBe(expected);
      expect(compiled.colorForValue(NaN)).toBe('#d0d0d0');
    }
    expect(compileScale({ min: null, max: null }, palette, settings)).toBeNull();
    expect(resamplePalette(palette, 5, 'toward-next')).toEqual([
      '#000000', '#010101', '#020202', '#030303', '#030303'
    ]);
    expect(resamplePalette(palette, 5)).toEqual([
      '#000000', '#010101', '#020202', '#020202', '#030303'
    ]);
    expect(() => normalizeStyle({ version: 1, palette, scale: { interpolation: 'unknown' } })).toThrow(RangeError);
    const correlation = require('../../js/shared/heatmapScaleModel.js').createHeatmapCorrelationRamp;
    const style = normalizeStyle({ version: 1, palette, scale: settings });
    expect(correlation(style, false).colorForValue(0.5)).toBe('rgb(3,3,3)');
    expect(correlation(style, true).colorForValue(-0.75)).toBe('rgb(3,3,3)');
  });

  test('center is explicit and independent of palette, clipping and sign', () => {
    const input = { min: -2, max: 10 };
    for (const palette of ['viridis', triple]) {
      const linear = compileScale(input, palette);
      expect(linear.valueToRatio(4)).toBe(0.5);
      const scale = compileScale(input, palette, { mode: 'centered', center: 2, min: -2, max: 10 });
      const ratios = [0, 0.25, 0.5, 0.75, 1];
      expect(ratios.map(scale.ratioToValue)).toEqual([-2, 0, 2, 6, 10]);
      expect([-5, 0, 2, 6, 11].map(scale.valueToRatio)).toEqual(ratios);
      expect(scale.colorForValue(null)).toBe('#d0d0d0');
      expect(scale.colorForValue(-50)).toBe(scale.stops[0].color);
      expect(scale.colorForValue(50)).toBe(scale.stops.at(-1).color);
    }
    expect(compileScale(input, triple, { mode: 'centered', center: 2 }).domain)
      .toEqual({ domainMin: -6, domainMax: 10, domainMode: 'centered' });
  });

  test('constant, empty, extreme and invalid inputs remain distinct', () => {
    const input = { min: 4, max: 4 };
    const scale = compileScale(input, triple);
    expect(scale.valueToRatio(4)).toBe(0.5);
    expect(scale.stops.map(stop => stop.color)).toEqual(['rgb(128,128,128)', 'rgb(128,128,128)']);
    expect(compileScale({ min: null, max: null }, triple)).toBeNull();
    const extreme = compileScale({ min: -1e308, max: 1e308 }, triple);
    expect(extreme.valueToRatio(0)).toBe(0.5);
    expect(extreme.ratioToValue(0.5)).toBe(0);
    for (const options of [{ min: 5 }, { min: 2, max: 1 }, { mode: 'centered', center: 2, max: 2 }, { max: Infinity }]) {
      expect(() => compileScale(input, triple, options)).toThrow(RangeError);
    }
    for (const value of ['missing', ['#ffffff'], ['#fff', '#111111'], Array(3)]) {
      expect(() => normalizePalette(value)).toThrow(TypeError);
    }
    expect(Object.isFrozen(normalizePalette(triple))).toBe(true);
  });

  // Independent Decimal witnesses from the original eight-case audit.
  // The palette window preserves the ideal symmetric distance, even when
  // the full mathematical domain cannot be represented in binary64.
  test.each([
    ["reported", 5e+307, -1e+308, 1.0, -1e+308, 1.7976931348623157e+308, 0.0, 0.9325643782874385],
    ["reflected", -5e+307, -1.0, 1e+308, -1.7976931348623157e+308, 1e+308, 0.06743562171256144, 1.0],
    ["distance_overflow", 1e+308, -1e+308, 1.0, -1e+308, 1.7976931348623157e+308, 0.0, 0.6994232837155789],
    ["distance_overflow_reflected", -1e+308, -1.0, 1e+308, -1.7976931348623157e+308, 1e+308, 0.30057671628442106, 1.0],
    ["center_at_max", 1.7976931348623157e+308, -1.0, 1.0, -1.0, 1.7976931348623157e+308, 0.0, 0.5],
    ["center_at_min", -1.7976931348623157e+308, -1.0, 1.0, -1.7976931348623157e+308, 1.0, 0.5, 1.0],
  ])('centered finite reachability: %s', (_name, center, lo, hi, min, max, paletteMin, paletteMax) => {
    const scale = compileScale({ min: lo, max: hi }, triple, { mode: 'centered', center });
    expect(scale.domain.domainMin).toBe(min);
    expect(scale.domain.domainMax).toBe(max);
    expect(scale.domain.domainMode).toBe('centered');
    // A few rounded half-unit arithmetic operations, not a geometry or
    // archive tolerance. Compare independent dimensionless reference ratios.
    expect(Math.abs(scale.domain.paletteRange[0] - paletteMin)).toBeLessThanOrEqual(4 * Number.EPSILON);
    expect(Math.abs(scale.domain.paletteRange[1] - paletteMax)).toBeLessThanOrEqual(4 * Number.EPSILON);
    expect(scale.colorForValue(center)).toBe('rgb(128,128,128)');
    expect(scale.colorForValue(min)).toBe(scale.stops[0].color);
    expect(scale.colorForValue(max)).toBe(scale.stops.at(-1).color);
    expect(scale.ratioToValue(0)).toBe(min);
    expect(scale.ratioToValue(1)).toBe(max);
    expect(scale.valueToRatio(min)).toBe(0);
    expect(scale.valueToRatio(max)).toBe(1);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(scale.ratioToValue);
    expect(ticks.every(Number.isFinite)).toBe(true);
    expect(ticks).toEqual(ticks.slice().sort((a, b) => a - b));
    expect(scale.stops.every(stop => /^rgb\(\d+,\d+,\d+\)$/.test(stop.color))).toBe(true);
    expect(scale.stops[0].offset).toBe(0);
    expect(scale.stops.at(-1).offset).toBe(100);
    expect(scale.valueToRatio(NaN)).toBeNaN();
    const legend = scale.legendTicks();
    expect(legend).toHaveLength(5);
    expect(legend[0]).toEqual({ value: min, ratio: 0 });
    expect(legend.at(-1)).toEqual({ value: max, ratio: 1 });
    const centerTick = legend.find(tick => tick.value === center);
    const expectedCenterRatio = (0.5 - paletteMin) / (paletteMax - paletteMin);
    expect(centerTick).toBeDefined();
    expect(Math.abs(centerTick.ratio - expectedCenterRatio)).toBeLessThanOrEqual(8 * Number.EPSILON);
    expect(legend.map(tick => tick.ratio)).toEqual(legend.map(tick => tick.ratio).sort((a, b) => a - b));
    expect(legend.every(tick => Number.isFinite(tick.value))).toBe(true);
    for(const tick of legend){
      expect(tick.ratio).toBe(scale.valueToRatio(tick.value));
    }
  });

  test('overflowing extent with an explicit opposite limit retains the real automatic data endpoint', () => {
    const scale = compileScale({ min: -1e308, max: 1 }, triple, {
      mode: 'centered', center: 1e308, max: 1.5e308
    });
    expect(scale.domain).toEqual({ domainMin: -1e308, domainMax: 1.5e308, domainMode: 'centered' });
    expect(scale.colorForValue(1e308)).toBe('rgb(128,128,128)');
  });

  test('automatic limits never lose an observed endpoint through cancellation', () => {
    const scale = compileScale({ min: -1, max: 1 }, triple, { mode: 'centered', center: 5e307 });
    expect(scale.domain.domainMin).toBe(-1);
    expect(scale.domain.domainMax).toBe(1e308);
    expect(scale.colorForValue(5e307)).toBe('rgb(128,128,128)');
  });
});
