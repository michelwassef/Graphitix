'use strict';

require('../../js/shared/axisControls.js');

const shading = global.Shared.axisExtras;
const boundary = (value, extra = {}) => ({ value, showLine: true, showTick: false, ...extra });

function render(entries, options = {}) {
  const regions = [];
  const count = shading.renderShading({
    entries, axis: 'x', axisMin: 0, axisMax: 10,
    toPixel: x => x * 10,
    plotStart: 20, plotEnd: 120,
    addRect: rectangle => regions.push(rectangle),
    ...options
  });
  expect(count).toBe(regions.length);
  return regions;
}

describe('axis shading shared by Box, Scatter and Line', () => {
  test('disabled by default and requires two visible reference lines', () => {
    expect(render([boundary(2), boundary(6)])).toHaveLength(0);
    expect(render([boundary(2, { shadeToNext: true })])).toHaveLength(0);
    expect(render([boundary(2, { shadeToNext: true }), boundary(6, { showLine: false })])).toHaveLength(0);
  });

  test('shades to the next greater reference line regardless of insertion order', () => {
    const regions = render([
      boundary(9), boundary(3, { shadeToNext: true, shadeColor: '#E877AA', shadeOpacity: 40 }),
      boundary(6), boundary(1)
    ]);
    expect(regions).toHaveLength(1);
    expect(regions[0]).toMatchObject({ x: 30, y: 20, width: 30, height: 100,
      fill: '#e877aa', 'fill-opacity': 0.4, 'pointer-events': 'none',
      'data-axis-shade': 'x' });
  });

  test('an explicit band keeps its own endpoint with hidden boundary strokes', () => {
    const entries = shading.sanitizeEntries(JSON.parse(JSON.stringify([
      boundary(2, { showLine: false, shadeToNext: true, shadeEnd: 7, shadeColor: '#b1e2d0', shadeOpacity: 50 }),
      boundary(4), boundary(7, { showLine: false })
    ])));
    expect(render(entries)).toEqual([expect.objectContaining({
      x: 20, width: 50, fill: '#b1e2d0', 'fill-opacity': 0.5
    })]);
  });

  test('clips to current axis range and skips out-of-range or zero-size bands', () => {
    expect(render([boundary(-4, { shadeToNext: true }), boundary(4)]))
      .toEqual([expect.objectContaining({ x: 0, width: 40 })]);
    expect(render([boundary(11, { shadeToNext: true }), boundary(15)])).toHaveLength(0);
    expect(render([boundary(4, { shadeToNext: true }), boundary(4)])).toHaveLength(0);
  });

  test('splits fill across broken axis without painting in removed gaps', () => {
    const regions = render([boundary(2, { shadeToNext: true }), boundary(8)], {
      visibleSegments: [{ start: 0, end: 4 }, { start: 6, end: 10 }]
    });
    expect(regions).toHaveLength(2);
    expect(regions.map(region => [region.x, region.width])).toEqual([[20, 20], [60, 20]]);
  });

  test('uses transformed coordinates on log axes and rejects invalid non-positive data', () => {
    const regions = render([boundary(1, { shadeToNext: true }), boundary(100)], {
      axisMin: 0, axisMax: 2,
      toScaleValue: value => value > 0 ? Math.log10(value) : null,
      toPixel: value => value * 60
    });
    expect(regions).toEqual([expect.objectContaining({ x: 0, width: 120 })]);
    expect(render([boundary(-1, { shadeToNext: true }), boundary(100)], {
      axisMin: 0, axisMax: 2,
      toScaleValue: value => value > 0 ? Math.log10(value) : null
    })).toHaveLength(0);
  });

  test('uses the identical custom log projection for reference lines and X/Y fills', () => {
    const entries = [boundary(1, { shadeToNext: true }), boundary(7)];
    const projections = [
      value => value > 0 ? Math.log2(value) : NaN,
      value => value >= 0 ? Math.log2(value + 1) : NaN
    ];
    for (const toScaleValue of projections) {
      for (const axis of ['x', 'y']) {
        const toPixel = axis === 'x' ? value => 20 + 30 * value : value => 220 - 30 * value;
        const pixels = [];
        const result = shading.renderLinearExtras({
          entries, logScale: true, axisMin: 0, axisMax: 4,
          toScaleValue, toPixel,
          onLine: ({ pixel }) => pixels.push(pixel)
        });
        expect(result.lines).toBe(2);
        expect(pixels).toHaveLength(2);
        const bands = render(entries, {
          axis, axisMin: 0, axisMax: 4,
          toScaleValue, toPixel, plotStart: 30, plotEnd: 130
        });
        expect(bands).toHaveLength(1);
        const fill = bands[0];
        const low = Math.min(...pixels);
        const high = Math.max(...pixels);
        if (axis === 'x') {
          expect(fill.x).toBeCloseTo(low, 10);
          expect(fill.x + fill.width).toBeCloseTo(high, 10);
        } else {
          expect(fill.y).toBeCloseTo(low, 10);
          expect(fill.y + fill.height).toBeCloseTo(high, 10);
        }
      }
    }
  });

  test('renders a vertical fill with transparent edges and clamps invalid style values', () => {
    const result = render([boundary(2, { shadeToNext: true, shadeColor: 'invalid', shadeOpacity: 200 }), boundary(6)], {
      axis: 'y', toPixel: v => 200 - v * 10
    });
    expect(result).toEqual([expect.objectContaining({ x: 20, y: 140, width: 100, height: 40,
      fill: '#82c8b6', 'fill-opacity': 1, 'data-axis-shade': 'y' })]);
  });

  test('survives JSON archive serialization and sanitization', () => {
    const original = shading.sanitizeEntries([boundary(2, {
      shadeToNext: true, shadeColor: '#2188bb', shadeOpacity: 38
    }), boundary(6)]);
    const reopened = shading.sanitizeEntries(JSON.parse(JSON.stringify(original)));
    expect(reopened).toEqual(original);
    expect(render(reopened)).toHaveLength(1);
  });
});
