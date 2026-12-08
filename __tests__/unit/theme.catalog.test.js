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
    expect(schemes).toHaveLength(40);
    expect(schemes.map(s => s.id)).toEqual([...new Set(schemes.map(s => s.id))].sort());
    expect(catalog.getScheme('normal')).toBeDefined();
    expect(catalog.getScheme('dark-light')).toBeDefined();
    expect(catalog.registerScheme).toBeUndefined();
    expect(catalog.registerAll).toBeUndefined();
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
    expect(catalog.getTypeOptions(' SURFACE ')).toEqual(['surface-viridis', 'surface-plasma', 'surface-magma', 'surface-turbo', 'surface-bluered', 'surface-grayscale', 'dark']);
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
