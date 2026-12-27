// DataPipeline tests

describe('DataPipeline', () => {
  beforeAll(() => {
    require('../../js/shared/dataPipeline.js');
  });

  it('should expose the DataPipeline factory', () => {
    expect(window.Shared).toBeDefined();
    expect(window.Shared.DataPipeline).toBeDefined();
    expect(typeof window.Shared.DataPipeline.create).toBe('function');
  });

  it('projects duration cells in graph units and displays elapsed time without wrapping', () => {
    const formats = window.Shared.columnFormats;
    const format = formats.normalizeDurationFormat({ type: 'duration', unit: 'minutes', inputUnit: 'hours' });
    expect(formats.project('27:30:00', format)).toBe(1650);
    expect(formats.project(27.5, format)).toBe(1650);
    expect(formats.project('−0:00:00.5', format)).toBe(-0.5 / 60);
    expect(formats.project('0:60', format)).toBeNull();
    expect(formats.project('', format)).toBeNull();
    expect(formats.display(27.5, format)).toBe('27:30:00');
    expect(formats.formatTick(1650, format)).toBe('27:30');
  });

  it('keeps bounds and shaded references at the same elapsed times after a unit change', () => {
    const formats = window.Shared.columnFormats;
    const hours = formats.fromPrism({ kind: 'elapsed-time', viewStorage: 'numeric-hours' });
    const minutes = { ...hours, unit: 'minutes' };
    const axis = {
      manualMin: '6', manualMax: '36', tickInterval: 3, tickStart: 9,
      additionalTicks: [{ value: 18, shadeEnd: 30 }]
    };
    expect(formats.rebaseDurationAxis(hours, minutes, axis)).toMatchObject({
      manualMin: 360, manualMax: 2160, tickInterval: 180, tickStart: 540,
      additionalTicks: [{ value: 1080, shadeEnd: 1800 }]
    });
    expect(axis.manualMin).toBe('6');
    const partial = { min: null, max: 36, tickStart: 9, tickInterval: 3, logBase: 2 };
    expect(formats.rebaseDurationAxis(hours, minutes, { autoRangeHint: partial }, { logarithmic: true }).autoRangeHint)
      .toEqual({ min: null, max: 2160, tickStart: 540, tickInterval: 3, logBase: 2 });
    expect(partial).toEqual({ min: null, max: 36, tickStart: 9, tickInterval: 3, logBase: 2 });
  });

  it('rebases saved spacing in its own coordinate system even when dormant', () => {
    const formats = window.Shared.columnFormats;
    const hours = formats.fromPrism({ kind: 'elapsed-time', viewStorage: 'numeric-hours' });
    const minutes = { ...hours, unit: 'minutes' };
    const linearHint = { min: null, max: null, logBase: 0, tickInterval: 3, tickStart: 1 };
    const logHint = { min: 1, max: 36, logBase: 10, tickInterval: 1, tickStart: 1 };
    expect(formats.rebaseDurationAxis(hours, minutes, { autoRangeHint: linearHint }, { logarithmic: true }).autoRangeHint)
      .toEqual({ ...linearHint, tickInterval: 180, tickStart: 60 });
    expect(formats.rebaseDurationAxis(hours, minutes, { autoRangeHint: logHint }, { logarithmic: false }).autoRangeHint)
      .toEqual({ ...logHint, min: 60, max: 2160, tickStart: 60 });
  });

  it('should be lazy until a terminal operation is called', () => {
    let calls = 0;
    const pipeline = window.Shared.DataPipeline.create([1, 2, 3])
      .map((value) => {
        calls += 1;
        return value * 2;
      });

    expect(calls).toBe(0);
    const result = pipeline.toArray();
    expect(result).toEqual([2, 4, 6]);
    expect(calls).toBe(3);
  });

  it('should cache results when the signature is unchanged', () => {
    let calls = 0;
    const pipeline = window.Shared.DataPipeline.create([1, 2])
      .map((value) => {
        calls += 1;
        return value + 1;
      });

    expect(pipeline.toArray()).toEqual([2, 3]);
    expect(pipeline.toArray()).toEqual([2, 3]);
    expect(calls).toBe(2);
  });

  it('should invalidate cache and recompute when requested', () => {
    let calls = 0;
    const pipeline = window.Shared.DataPipeline.create([1, 2])
      .map((value) => {
        calls += 1;
        return value * 3;
      });

    pipeline.toArray();
    expect(calls).toBe(2);
    pipeline.invalidate('test');
    pipeline.toArray();
    expect(calls).toBe(4);
  });

  it('should respect explicit source signatures', () => {
    let signature = 1;
    let calls = 0;
    const source = () => ({
      data: [5, 6],
      signature
    });
    const pipeline = window.Shared.DataPipeline.create(source)
      .map((value) => {
        calls += 1;
        return value + 1;
      });

    expect(pipeline.toArray()).toEqual([6, 7]);
    expect(calls).toBe(2);
    signature = 2;
    expect(pipeline.toArray()).toEqual([6, 7]);
    expect(calls).toBe(4);
  });

  it('should support flatMap and unique steps', () => {
    const pipeline = window.Shared.DataPipeline.create([1, 2, 2])
      .flatMap((value) => [value, value + 1])
      .unique();

    expect(pipeline.toArray()).toEqual([1, 2, 3]);
  });
});
