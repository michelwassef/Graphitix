'use strict';

const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box swarm and radius model', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    hooks = global.Components?.box?.__testHooks;
  });

  test('Unified palette projection keeps global point color and indexed overrides', () => {
    expect(hooks.resolveBoxPointPalettePaint(
      { fill: '#009e73' },
      null,
      '#0072b2',
      '#111111'
    )).toEqual({
      fill: '#009e73',
      border: '#111111'
    });
    expect(hooks.resolveBoxPointPalettePaint(
      { fill: '#009e73' },
      { fill: '#d55e00' },
      '#0072b2',
      '#111111'
    )).toEqual({
      fill: '#d55e00',
      border: '#111111'
    });
  });

  test('spacing profile is continuous across sample sizes', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.computeSwarmSpacingProfile).toBe('function');
    const p19 = hooks.computeSwarmSpacingProfile({
      sampleSize: 19,
      enforceNonOverlap: true
    });
    const p20 = hooks.computeSwarmSpacingProfile({
      sampleSize: 20,
      enforceNonOverlap: true
    });
    expect(Number.isFinite(p19?.collisionGapFactor)).toBe(true);
    expect(Number.isFinite(p20?.collisionGapFactor)).toBe(true);
    expect(Math.abs(p19.collisionGapFactor - p20.collisionGapFactor)).toBeLessThan(0.05);
  });

  test('strip min radius floor decays smoothly from low to medium density', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveStripMinRadiusFloor).toBe('function');
    const baseRadius = 5;
    const r11 = Number(hooks.resolveStripMinRadiusFloor(11, baseRadius));
    const r140 = Number(hooks.resolveStripMinRadiusFloor(140, baseRadius));
    expect(r11).toBeCloseTo(5, 4);
    expect(r140).toBeCloseTo(2, 2);
    const r140Scaled = Number(hooks.resolveStripMinRadiusFloor(140, 8));
    expect(r140Scaled).toBeGreaterThan(r140);
    const sampleSizes = [11, 20, 40, 80, 140, 300, 1000];
    const radii = sampleSizes.map(size => Number(hooks.resolveStripMinRadiusFloor(size, baseRadius)));
    for(let i = 1; i < radii.length; i += 1){
      expect(radii[i]).toBeLessThanOrEqual(radii[i - 1] + 1e-6);
    }
    const r139 = Number(hooks.resolveStripMinRadiusFloor(139, baseRadius));
    const r141 = Number(hooks.resolveStripMinRadiusFloor(141, baseRadius));
    expect(Math.abs(r141 - r139)).toBeLessThan(0.1);
  });

  test('responsive point radius reacts to horizontal and vertical resize', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveResponsivePointRadius).toBe('function');
    const base = 5;
    const unit = Number(hooks.resolveResponsivePointRadius(base, {
      scaleW: 1,
      scaleH: 1,
      styleScale: 1,
      styleUnclamped: 1
    }, { min: 0.75, context: 'test-point' }));
    expect(unit).toBeCloseTo(base, 4);
    const shrunkBoth = Number(hooks.resolveResponsivePointRadius(base, {
      scaleW: 0.64,
      scaleH: 0.56,
      styleScale: Math.sqrt(0.64 * 0.56),
      styleUnclamped: Math.sqrt(0.64 * 0.56)
    }, { min: 0.75, context: 'test-point' }));
    expect(shrunkBoth).toBeLessThan(unit * 0.8);
    const anisotropic = Number(hooks.resolveResponsivePointRadius(base, {
      scaleW: 2,
      scaleH: 0.5,
      styleScale: Math.sqrt(2 * 0.5),
      styleUnclamped: Math.sqrt(2 * 0.5)
    }, { min: 0.75, context: 'test-point' }));
    expect(anisotropic).toBeLessThan(unit);
    const grownBoth = Number(hooks.resolveResponsivePointRadius(base, {
      scaleW: 1.5,
      scaleH: 1.4,
      styleScale: Math.sqrt(1.5 * 1.4),
      styleUnclamped: Math.sqrt(1.5 * 1.4)
    }, { min: 0.75, context: 'test-point' }));
    expect(grownBoth).toBeGreaterThan(unit);
  });

  test('smaller initial frames scale automatic points independently of configurable defaults', () => {
    const sizing = global.Shared.boxPointSizing;
    const base = hooks.getBoxDefaultPointRadii();
    for(const [width, height] of [[360, 360], [300, 300], [300, 360], [360, 300]]){
      const info = sizing.buildBoxPointFrameScaleInfo({
        defaultWidth: width, defaultHeight: height, scaleW: 1, scaleH: 1
      }, { width, height });
      const expectedScale = Math.min(width, height) / 360;
      const profile = sizing.resolveBoxSemanticPointResizeProfile({
        categorySpanPx: width, valueSpanPx: height
      }, null, info);
      expect(profile.scale).toBeCloseTo(expectedScale, 10);
      expect(sizing.resolveResponsivePointRadius(base.individual, info)).toBeCloseTo(base.individual * expectedScale, 10);
      expect(sizing.resolveResponsivePointRadius(base.overlay, info)).toBeCloseTo(base.overlay * expectedScale, 10);
      // Saved semantic baselines retain their exact established size.
      const restored = sizing.resolveBoxSemanticPointResizeProfile({
        categorySpanPx: width, valueSpanPx: height
      }, { baseCategorySpanPx: width, baseValueSpanPx: height }, info);
      expect(restored.scale).toBe(1);
    }
  });

  test('automatic overlay points are only 1.5 times smaller than individual values', () => {
    expect(typeof hooks.getBoxDefaultPointRadii).toBe('function');
    const radii = hooks.getBoxDefaultPointRadii();
    expect(radii.individual / radii.overlay).toBeCloseTo(1.5, 8);
  });

  test('hard max half-width keeps strict swarm capped without collapsing points', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.computeSwarmOffsets).toBe('function');
    const pointCount = 12;
    const coords = new Float64Array(pointCount);
    const raws = new Float64Array(pointCount);
    for(let i = 0; i < pointCount; i += 1){
      coords[i] = 42;
      raws[i] = 42;
    }
    const cap = 8;
    const result = hooks.computeSwarmOffsets(
      { coords, raws },
      {
        axisSpacing: 60,
        pointRadius: 4,
        sampleSize: pointCount,
        orientation: 'vertical',
        widthScaleMode: 'density',
        maxHalfWidth: cap,
        hardMaxHalfWidth: cap,
        allowRadiusAdjustment: true,
        skipBucketCentering: false,
        enforceNonOverlap: true
      }
    );
    expect(Array.isArray(result?.offsets)).toBe(true);
    expect(result.maxOffsetUsed).toBeLessThanOrEqual(cap + 1e-6);
    expect(Number.isFinite(Number(result?.adjustedRadius))).toBe(true);
    expect(Number(result.adjustedRadius)).toBeGreaterThan(0.1);
    const distinct = new Set((result.offsets || []).map(v => Math.round((Number(v) || 0) * 1000)));
    expect(distinct.size).toBeGreaterThan(2);
  });

  test('strict spacing behaves consistently around sample-size boundary', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.computeSwarmOffsets).toBe('function');
    const cap = 10;
    const results = [19, 20].map(pointCount => {
      const coords = new Float64Array(pointCount);
      const raws = new Float64Array(pointCount);
      for(let i = 0; i < pointCount; i += 1){
        coords[i] = 30;
        raws[i] = 30;
      }
      const result = hooks.computeSwarmOffsets(
        { coords, raws },
        {
          axisSpacing: 72,
          pointRadius: 4,
          sampleSize: pointCount,
          orientation: 'vertical',
          widthScaleMode: 'density',
          maxHalfWidth: cap,
          hardMaxHalfWidth: cap,
          allowRadiusAdjustment: true,
          skipBucketCentering: false,
          enforceNonOverlap: true
        }
      );
      expect(result.maxOffsetUsed).toBeLessThanOrEqual(cap + 1e-6);
      return result;
    });
    const radius19 = Number(results[0]?.adjustedRadius);
    const radius20 = Number(results[1]?.adjustedRadius);
    expect(Number.isFinite(radius19)).toBe(true);
    expect(Number.isFinite(radius20)).toBe(true);
    expect(Math.abs(radius19 - radius20)).toBeLessThan(0.35);
  });

  test('capped swarm offsets remain centered around zero', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.computeSwarmOffsets).toBe('function');
    const pointCount = 11;
    const coords = new Float64Array(pointCount);
    const raws = new Float64Array(pointCount);
    for(let i = 0; i < pointCount; i += 1){
      coords[i] = 10;
      raws[i] = 10;
    }
    const result = hooks.computeSwarmOffsets(
      { coords, raws },
      {
        axisSpacing: 56,
        pointRadius: 3.5,
        sampleSize: pointCount,
        orientation: 'vertical',
        widthScaleMode: 'density',
        maxHalfWidth: 7.5,
        hardMaxHalfWidth: 7.5,
        allowRadiusAdjustment: true,
        skipBucketCentering: false,
        enforceNonOverlap: true
      }
    );
    const offsets = Array.isArray(result?.offsets) ? result.offsets : [];
    const mean = offsets.length
      ? offsets.reduce((sum, value) => sum + (Number(value) || 0), 0) / offsets.length
      : 0;
    expect(Math.abs(mean)).toBeLessThan(0.5);
  });

  test('strip spread scale keeps full spread when pitch is sufficient', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.computeStripSpreadScale).toBe('function');
    const scale = hooks.computeStripSpreadScale({
      minCenterPitch: 40,
      effectiveRadius: 2,
      maxOffsetUsed: 8,
      gapFactor: 0.10
    });
    expect(scale).toBeCloseTo(1, 6);
  });

  test('strip spread scale compresses when pitch is tight', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.computeStripSpreadScale).toBe('function');
    const scale = hooks.computeStripSpreadScale({
      minCenterPitch: 20,
      effectiveRadius: 2,
      maxOffsetUsed: 8,
      gapFactor: 0.10
    });
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThan(1);
  });

  test('pitch boundary can force narrower clouds with smaller radius', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.computeStripHalfExtentLimit).toBe('function');
    expect(typeof hooks.computeSwarmOffsets).toBe('function');
    const pointCount = 120;
    const coords = new Float64Array(pointCount);
    const raws = new Float64Array(pointCount);
    for(let i = 0; i < pointCount; i += 1){
      coords[i] = 30;
      raws[i] = 30;
    }
    const pointRadius = 4;
    const halfExtentLimit = hooks.computeStripHalfExtentLimit({
      minCenterPitch: 20,
      gapFactor: 0.10,
      minGapPx: 4
    });
    expect(Number.isFinite(halfExtentLimit)).toBe(true);
    expect(halfExtentLimit).toBeGreaterThan(0);
    const maxHalfWidth = Math.max(0, Number(halfExtentLimit) - pointRadius);
    const result = hooks.computeSwarmOffsets(
      { coords, raws },
      {
        axisSpacing: 60,
        pointRadius,
        sampleSize: pointCount,
        orientation: 'vertical',
        widthScaleMode: 'density',
        maxHalfWidth,
        hardMaxHalfWidth: maxHalfWidth,
        allowRadiusAdjustment: true,
        skipBucketCentering: false,
        enforceNonOverlap: true,
        radiusCountExponent: 0.85
      }
    );
    expect(Number.isFinite(Number(result?.adjustedRadius))).toBe(true);
    expect(Number(result.adjustedRadius)).toBeLessThanOrEqual(pointRadius);
    const combinedHalfExtent = (Number(result?.maxOffsetUsed) || 0) + (Number(result?.adjustedRadius) || 0);
    expect(combinedHalfExtent).toBeLessThanOrEqual(Number(halfExtentLimit) + 1e-6);
  });
});
