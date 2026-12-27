'use strict';

describe('2D Cartesian axis presentation contract', () => {
  let api;
  const rect = { x: 50, y: 20, width: 240, height: 140 };
  const ticks = { xTicks: [50, 110, 170, 230, 290], yTicks: [20, 55, 90, 125, 160] };
  beforeEach(() => {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/cartesianAxisPresentation.js');
    api = window.Shared.cartesianAxisPresentation;
  });

  test('legacy migration is exact and richer styles are not reduced to a boolean', () => {
    expect(api.fromControls({ showFrame: false }).frameStyle).toBe('none');
    expect(api.fromControls({ showFrame: true }).frameStyle).toBe('plain');
    expect(api.fromControls({ showFrame: false, axisPresentation2d: { frameStyle: 'inward' } }).frameStyle).toBe('inward');
    expect(api.toLegacyShowFrame({ frameStyle: 'offset' })).toBe(false);
    expect(api.toLegacyShowFrame({ frameStyle: 'mirrored' })).toBe(true);
    expect(api.normalize({ frameStyle: '__unknown', axisVisibility: 'unknown', offset: { mode: 'manual', gapPx: -8 } }))
      .toMatchObject({ frameStyle: 'none', axisVisibility: 'both', offset: { mode: 'auto', gapPx: null } });
  });

  test.each(apiFrameVisibilityMatrix())('frame %s, visibility %s never changes the plot rectangle', (frameStyle, axisVisibility) => {
    const plan = api.plan({ frameStyle, axisVisibility }, { plotRect: rect, ...ticks });
    expect(plan.rect).toEqual({ ...rect, right: 290, bottom: 160 });
    expect(plan.visible.x).toBe(axisVisibility === 'both' || axisVisibility === 'x');
    expect(plan.visible.y).toBe(axisVisibility === 'both' || axisVisibility === 'y');
    expect(plan.frameSides).toEqual(['plain', 'mirrored', 'inward'].includes(frameStyle) ? ['top', 'right'] : []);
    expect(plan.mirroredDirection).toBe(frameStyle === 'mirrored' ? -1 : frameStyle === 'inward' ? 1 : 0);
  });

  test('offset is bounded, explicit and does not move marks or mutate owner settings', () => {
    const value = { frameStyle: 'offset', offset: { mode: 'manual', gapPx: 400 } };
    const plan = api.plan(value, { plotRect: rect, ...ticks });
    expect(plan.offsets).toEqual({ x: 35, y: -35 });
    expect(value.offset.gapPx).toBe(400);
    expect(api.plan({ frameStyle: 'offset' }, { plotRect: rect, ...ticks }).offsets).toEqual({ x: 10, y: -10 });
    expect(api.plan(value, { plotRect: { x: 0, y: 0, width: 0, height: 10 } })).toBeNull();
  });

  test('minor tick positions are clipped and distinct from major tick positions', () => {
    const plan = api.plan({ frameStyle: 'inward' }, {
      plotRect: rect, ...ticks,
      xMinorTicks: [0, 65, 95, 315, NaN], yMinorTicks: [5, 40, 145, 500],
      xTickLength: 8, yTickLength: 7, xMinorTickLength: 3, yMinorTickLength: 4
    });
    expect(plan.minorX).toEqual([65, 95]);
    expect(plan.minorY).toEqual([40, 145]);
    expect(plan.xMinorTickLength).toBe(3);
    expect(plan.yMinorTickLength).toBe(4);
  });

  test('scale bars are shown only for hidden numerical axes with real major intervals', () => {
    const presentation = { axisVisibility: 'neither', scaleBars: { enabled: true } };
    expect(api.plan(presentation, { plotRect: rect, ...ticks }).scaleBars).toEqual({ x: 60, y: 35 });
    expect(api.plan(presentation, { plotRect: rect, ...ticks, numericX: false }).scaleBars).toEqual({ x: null, y: 35 });
    expect(api.plan(presentation, { plotRect: rect, ...ticks, numericY: false }).scaleBars).toEqual({ x: 60, y: null });
    expect(api.plan({ ...presentation, axisVisibility: 'both' }, { plotRect: rect, ...ticks }).scaleBars).toEqual({ x: null, y: null });
  });

  test('a linear bar uses the resolved major interval even with only one visible tick', () => {
    const value = { axisVisibility: 'neither', scaleBars: { enabled: true } };
    const xIntervalPx = api.linearIntervalPixels({ min: 0, max: 15, step: 3 }, 288);
    const yIntervalPx = api.linearIntervalPixels({ min: 0, max: 15, step: 3 }, 192);
    expect(api.plan(value, { plotRect: {x: 0, y: 0, width: 288, height: 192},
      xTicks: [0], yTicks: [0], xIntervalPx, yIntervalPx }).scaleBars).toEqual({ x: 57.6, y: 38.4 });
    expect(api.linearIntervalPixels({ min: 0, max: 0, step: 3 }, 192)).toBeNull();
  });

  test('normalization never shares mutable state across owners', () => {
    const a = api.normalize({ frameStyle: 'plain' });
    const b = api.normalize({ frameStyle: 'plain' });
    a.offset.mode = 'manual';
    a.scaleBars.enabled = true;
    expect(b.offset.mode).toBe('auto');
    expect(b.scaleBars.enabled).toBe(false);
  });
});

function apiFrameVisibilityMatrix() {
  return ['none', 'offset', 'plain', 'mirrored', 'inward']
    .flatMap(frame => ['both', 'x', 'y', 'neither'].map(visibility => [frame, visibility]));
}
