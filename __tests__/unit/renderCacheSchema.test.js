const COMPONENT_TYPES = ['venn', 'box', 'scatter', 'pca', 'line', 'heatmap', 'surface', 'roc', 'survival', 'hist', 'pie'];
const CURRENT_SCHEMA_VERSION = 8;

describe('Shared.renderCacheSchema', () => {
  let schema;

  beforeEach(() => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/renderCacheSchema.js');
    schema = window.Shared.renderCacheSchema;
    expect(schema.SCHEMA_VERSION).toBe(CURRENT_SCHEMA_VERSION);
  });

  afterEach(() => {
    delete window.Shared;
  });

  test('accepts current owner/component provenance', () => {
    const cache = {
      __graphitixRenderCache: {
        version: CURRENT_SCHEMA_VERSION,
        component: 'box',
        type: 'box',
        tabId: 'workspace-1',
        complete: true
      }
    };

    expect(schema.validate(cache, {
      tabId: 'workspace-1',
      component: 'box'
    }, {
      requireVersion: true,
      requireComplete: true
    })).toEqual(expect.objectContaining({ ok: true }));
  });

  test.each([2, 3, 4, 5, 6, 7])('rejects version-%s caches with obsolete rendering contracts', version => {
    const legacyCache = {
      __graphitixRenderCache: {
        version,
        component: 'box',
        type: 'box',
        tabId: 'workspace-1',
        complete: true
      }
    };

    expect(schema.validate(legacyCache, {
      tabId: 'workspace-1',
      component: 'box'
    }, {
      requireVersion: true,
      requireComplete: true
    })).toEqual(expect.objectContaining({ ok: false, errors: expect.arrayContaining(['version-mismatch']) }));
  });

  test.each(COMPONENT_TYPES)('accepts exact provenance for the %s component cache', component => {
      const cache = {
        __graphitixRenderCache: schema.createMetadata({
          component,
          tabId: `workspace-${component}`,
          complete: true
        })
      };

      expect(schema.validate(cache, {
        tabId: `workspace-${component}`,
        component
      }, {
        requireVersion: true,
        requireComplete: true
      })).toEqual(expect.objectContaining({ ok: true }));
    });

  test.each([
    ['owner alias conflict', {
      tabId: 'workspace-2',
      __graphitixRenderCache: {
        version: CURRENT_SCHEMA_VERSION,
        component: 'box',
        type: 'box',
        tabId: 'workspace-1',
        complete: true
      }
    }, 'owner-alias-conflict'],
    ['component alias conflict', {
      __graphitixRenderCache: {
        version: CURRENT_SCHEMA_VERSION,
        component: 'box',
        type: 'scatter',
        tabId: 'workspace-1',
        complete: true
      }
    }, 'component-alias-conflict'],
    ['missing strict version', {
      __graphitixRenderCache: {
        component: 'box',
        type: 'box',
        tabId: 'workspace-1',
        complete: true
      }
    }, 'version-missing'],
    ['old schema version', {
      __graphitixRenderCache: {
        version: 1,
        component: 'box',
        type: 'box',
        tabId: 'workspace-1',
        complete: true
      }
    }, 'version-mismatch'],
    ['malformed metadata', {
      __graphitixRenderCache: 'not-an-object'
    }, 'missing-metadata'],
    ['missing owner', {
      __graphitixRenderCache: {
        version: CURRENT_SCHEMA_VERSION,
        component: 'box',
        type: 'box',
        complete: true
      }
    }, 'owner-missing'],
    ['missing component', {
      __graphitixRenderCache: {
        version: CURRENT_SCHEMA_VERSION,
        tabId: 'workspace-1',
        complete: true
      }
    }, 'component-missing'],
    ['incomplete cache', {
      __graphitixRenderCache: {
        version: CURRENT_SCHEMA_VERSION,
        component: 'box',
        type: 'box',
        tabId: 'workspace-1',
        complete: false
      }
    }, 'incomplete-cache']
  ])('rejects %s', (_label, cache, expectedError) => {
    const result = schema.validate(cache, {
      tabId: 'workspace-1',
      component: 'box'
    }, {
      requireVersion: true,
      requireComplete: true
    });

    expect(result.ok).toBe(false);
    expect(result.errors).toContain(expectedError);
  });

  test.each(COMPONENT_TYPES)('rejects old and corrupt %s component cache metadata', component => {
    const oldSchema = {
      __graphitixRenderCache: {
        version: 1,
        component,
        type: component,
        tabId: `workspace-${component}`,
        complete: true
      }
    };
    const oldResult = schema.validate(oldSchema, {
      tabId: `workspace-${component}`,
      component
    }, { requireVersion: true, requireComplete: true });
    expect(oldResult.ok).toBe(false);
    expect(oldResult.errors).toContain('version-mismatch');

    const corrupt = {
      __graphitixRenderCache: {
        version: schema.SCHEMA_VERSION,
        component,
        type: component === 'box' ? 'scatter' : 'box',
        tabId: `workspace-${component}`,
        complete: true
      }
    };
    const corruptResult = schema.validate(corrupt, {
      tabId: `workspace-${component}`,
      component
    }, { requireVersion: true, requireComplete: true });
    expect(corruptResult.ok).toBe(false);
    expect(corruptResult.errors).toContain('component-alias-conflict');
  });

  test('rejects a corrupt cache without trusting enumerable aliases', () => {
    const cache = Object.create(null);
    cache.__graphitixRenderCache = Object.create(null);
    cache.__graphitixRenderCache.version = schema.SCHEMA_VERSION;
    cache.__graphitixRenderCache.component = 'box';
    cache.__graphitixRenderCache.type = 'scatter';
    cache.__graphitixRenderCache.tabId = 'workspace-1';
    cache.__graphitixRenderCache.complete = true;

    const result = schema.validate(cache, {
      tabId: 'workspace-1',
      component: 'box'
    }, {
      requireVersion: true,
      requireComplete: true
    });

    expect(result.ok).toBe(false);
    expect(result.errors).toContain('component-alias-conflict');
  });

  test('retains legacy version compatibility only when strict versioning is not requested', () => {
    const legacy = {
      __graphitixRenderCache: {
        type: 'box',
        tabId: 'workspace-1',
        complete: true
      }
    };

    expect(schema.matches(legacy, { tabId: 'workspace-1', component: 'box' }, {
      requireComplete: true
    })).toBe(true);
    expect(schema.matches(legacy, { tabId: 'workspace-1', component: 'box' }, {
      requireVersion: true,
      requireComplete: true
    })).toBe(false);
  });

  test.each(['box', 'line', 'scatter', 'hist', 'roc', 'survival', 'pca', 'pie'])(
    'historical %s automatic minor geometry is not current even with exact provenance', component => {
      const axis = component === 'box'
        ? { minorTicks: { y: true }, minorTickSubdivisions: { y: 'auto' } }
        : { minorTicksY: true, minorTickSubdivisionsY: 'auto' };
      const expected = { tabId: 'workspace-1', component, payload: { type: component, config: { axis } } };
      const fresh = { __graphitixRenderCache: schema.createMetadata({ ...expected, complete: true }) };
      const historical = JSON.parse(JSON.stringify(fresh));
      delete historical.__graphitixRenderCache.minorDensityGeometryVersion;
      const options = { requireVersion: true, requireComplete: true };
      expect(schema.validate(historical, expected, options)).toMatchObject({ ok: false, errors: ['minor-density-geometry-version-mismatch'] });
      expect(schema.validate(fresh, expected, options).ok).toBe(true);
      if (component === 'box') axis.minorTickSubdivisions.y = 4;
      else axis.minorTickSubdivisionsY = 4;
      expect(schema.validate(historical, expected, options).ok).toBe(true);
      if (component === 'box') {
        axis.minorTicks.y = false;
        axis.minorTickSubdivisions.y = 'auto';
      } else {
        axis.minorTicksY = false;
        axis.minorTickSubdivisionsY = 'auto';
      }
      expect(schema.validate(historical, expected, options).ok).toBe(true);
      const rollback = schema.createRollbackView(historical, expected);
      expect(rollback.__graphitixRenderCache.minorDensityGeometryVersion).toBeUndefined();
    });

  test.each(['line','scatter','box'])('historical offset geometry is selectively invalidated for %s', component => {
    const expected={tabId:'workspace-1',component,payload:{type:component,config:{axisPresentation2d:{frameStyle:'offset'}}}};
    const fresh={__graphitixRenderCache:schema.createMetadata({...expected,complete:true})};
    const historical=JSON.parse(JSON.stringify(fresh));
    delete historical.__graphitixRenderCache.xyOffsetGeometryVersion;
    const options={requireVersion:true,requireComplete:true};
    expect(schema.validate(fresh,expected,options).ok).toBe(true);
    expect(schema.validate(historical,expected,options).ok).toBe(component==='box');
    const rollback=schema.createRollbackView(historical,expected);
    expect(rollback.__graphitixRenderCache.xyOffsetGeometryVersion).toBeUndefined();
    expected.payload.config.axisPresentation2d.frameStyle='none';
    expect(schema.validate(historical,expected,options).ok).toBe(true);
  });

  test('unaffected component and historical axis aliases retain selective cache behavior', () => {
    const historical = { __graphitixRenderCache: { version: schema.SCHEMA_VERSION, component: 'line', tabId: 'workspace-1', complete: true } };
    const expected = { tabId: 'workspace-1', component: 'line', payload: { type: 'line', config: { axis: { x: { minorTicks: true, minorSubdivisions: 'auto' } } } } };
    expect(schema.matches(historical, expected, { requireVersion: true })).toBe(false);
    expect(schema.matches(historical, { ...expected, payload: { config: { axis: { minorTicksX: false, x: { minorTicks: true, minorTickSubdivisions: 'auto' } } } } }, { requireVersion: true })).toBe(true);
    const heatmap = { __graphitixRenderCache: { ...historical.__graphitixRenderCache, component: 'heatmap' } };
    expect(schema.matches(heatmap, { ...expected, component: 'heatmap' }, { requireVersion: true })).toBe(true);
  });

  test('presentation normalization does not mutate component-owned provenance', () => {
    const cache = {
      plot: { count: 1 },
      __graphitixRenderCache: {
        version: schema.SCHEMA_VERSION,
        component: 'box',
        type: 'box',
        tabId: 'workspace-1',
        complete: true,
        marker: 'owned'
      }
    };
    const before = JSON.parse(JSON.stringify(cache));

    const normalized = schema.withPresentationMetadata(cache, {
      graphicKey: 'plot',
      reason: 'test-normalize'
    });

    expect(cache).toEqual(before);
    expect(normalized).not.toBe(cache);
    expect(normalized.__graphitixRenderCache).toEqual(expect.objectContaining({
      version: schema.SCHEMA_VERSION,
      component: 'box',
      type: 'box',
      tabId: 'workspace-1',
      complete: true,
      marker: 'owned',
      graphicKey: 'plot',
      previewKey: 'plot',
      reason: 'test-normalize'
    }));
  });

  test('rollback view repairs provenance without mutating the rejected capture', () => {
    const cache = {
      plot: { count: 1 },
      __graphitixRenderCache: {
        version: schema.SCHEMA_VERSION,
        component: 'scatter',
        type: 'scatter',
        tabId: 'workspace-other',
        complete: true
      }
    };
    const before = JSON.parse(JSON.stringify(cache));

    const rollback = schema.createRollbackView(cache, {
      tabId: 'workspace-1',
      component: 'box',
      reason: 'test-rollback'
    });

    expect(cache).toEqual(before);
    expect(rollback).not.toBe(cache);
    expect(rollback.__graphitixRenderCache).toEqual(expect.objectContaining({
      version: schema.SCHEMA_VERSION,
      component: 'box',
      type: 'box',
      tabId: 'workspace-1',
      complete: true,
      rollbackOnly: true,
      reason: 'test-rollback'
    }));
  });
});
