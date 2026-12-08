'use strict';

const { expectClose, loadStatsHooks, runPythonOracle, testWithOracle } = require('../../test-support/statsComponentDifferentialSuite');

describe('Cox delayed-entry reference checks', () => {
  let survivalHooks;

  beforeEach(() => {
    survivalHooks = loadStatsHooks().survivalHooks;
  });

  test('finite delayed-entry optimum continues past likelihood stabilization', () => {
    const records = values => values.map(([time, event, entry]) => ({ time, event: !!event, entry }));
    const series = [
      { name: 'Control', records: records([[2,1,0],[4,1,1],[6,0,0],[7,1,2],[9,1,4],[12,0,3],[13,1,5],[15,0,2]]) },
      { name: 'Treatment', records: records([[3,0,0],[6,1,1],[8,0,2],[10,1,0],[12,1,3],[13,0,6],[15,1,4],[16,0,3]]) }
    ];
    const actual = survivalHooks.fitCoxModel({ series }, { enabled: true });
    expect(actual.diagnostics).toMatchObject({ converged: true, likelihoodConverged: true, inferenceAvailable: true });
    expect(actual.diagnostics.iterations).toBeGreaterThan(3);
    // Independent statsmodels PHReg (Efron; strict entry < event risk sets).
    const reference = { beta: -0.4814832037394759, hazardRatio: 0.6178662902578385,
      se: 0.675275740073257, p: 0.4758351264018009 };
    for (const [field, expected] of Object.entries(reference)) {
      expectClose(actual.coefficients[0][field], expected, `Cox ${field}`, { abs: 1e-10, rel: 1e-9 });
    }
    const unfinished = survivalHooks.fitCoxModel({ series }, { enabled: true, maxIterations: 3 });
    expect(unfinished.diagnostics).toMatchObject({ converged: false, likelihoodConverged: true, inferenceAvailable: false });
    expect(unfinished.coefficients[0].p).toBeNaN();
  });

  testWithOracle('1200 tied-time observations match statsmodels with left truncation', () => {
    const series = [
      { name: 'Control', records: [] },
      { name: 'Treatment', records: [] }
    ];
    const time = [];
    const entry = [];
    const event = [];
    const covariates = [];
    for(let index = 0; index < 1200; index += 1){
      const group = index % 2;
      const cycle = Math.floor(index / 200);
      const baseTime = (index % 200) / 10 + 0.5 + cycle * 0.1;
      const observedEvent = index % 3 === 0;
      const entryTime = observedEvent ? 0 : Math.max(0, baseTime - 0.25);
      const exitTime = Number(baseTime.toFixed(3));
      const delayedEntry = Number(entryTime.toFixed(3));
      series[group].records.push({ time: exitTime, event: observedEvent, entry: delayedEntry });
      time.push(exitTime);
      entry.push(delayedEntry);
      event.push(observedEvent ? 1 : 0);
      covariates.push([group]);
    }

    const actual = survivalHooks.fitCoxModel({ series }, { enabled: true });
    const reference = runPythonOracle([{
      id: 'cox-delayed-entry-1200',
      operation: 'survival_cox_efron',
      payload: { time, entry, event, covariates }
    }]).find(result => result.id === 'cox-delayed-entry-1200')?.result;

    expect(actual.available).toBe(true);
    expect(actual.debug.recordCount).toBe(1200);
    expect(reference).toMatchObject({ available: true, delayedEntry: true, n: 1200, events: 400, ties: 'efron' });
    expectClose(actual.coefficients[0].beta, reference.coefficients[0], 'Cox delayed-entry beta', { abs: 1e-5, rel: 1e-4 });
    expectClose(actual.diagnostics.logLikelihood, reference.logLikelihood, 'Cox delayed-entry log likelihood', { abs: 1e-5, rel: 1e-5 });
    expectClose(actual.diagnostics.likelihoodRatio.statistic, reference.likelihoodRatioStatistic, 'Cox delayed-entry likelihood ratio', { abs: 1e-5, rel: 1e-5 });
    expectClose(actual.diagnostics.likelihoodRatio.p, reference.likelihoodRatioPValue, 'Cox delayed-entry LR p-value', { abs: 1e-6, rel: 1e-5 });

    const proportionalHazards = actual.diagnostics.proportionalHazards;
    expect(proportionalHazards).toMatchObject({
      transform: 'event-time midranks',
      eventCount: 400,
      eventTimeCount: expect.any(Number)
    });
    expect(proportionalHazards.available).toBe(true);
    // Independently verified against the finite-difference Efron log-likelihood.
    expectClose(proportionalHazards.global.statistic, 0.00778871945797, 'Tied-event score witness', { abs: 1e-9, rel: 0 });
    const proportionalHazardsReference = runPythonOracle([{
      id: 'cox-ph-rank-score-1200',
      operation: 'survival_cox_ph_rank_score',
      payload: {
        time,
        entry,
        event,
        covariates,
        beta: actual.coefficients.map(coefficient => coefficient.beta)
      }
    }]).find(result => result.id === 'cox-ph-rank-score-1200')?.result;
    expect(proportionalHazardsReference?.available).toBe(true);
    expectClose(proportionalHazards.global.statistic, proportionalHazardsReference.statistic, 'Cox PH global score statistic', { abs: 1e-7, rel: 1e-6 });
    expectClose(proportionalHazards.global.p, proportionalHazardsReference.p, 'Cox PH global score p-value', { abs: 1e-9, rel: 1e-6 });
    expectClose(proportionalHazards.terms[0].statistic, proportionalHazardsReference.termStatistics[0], 'Cox PH term score statistic', { abs: 1e-7, rel: 1e-6 });
    expectClose(proportionalHazards.terms[0].p, proportionalHazardsReference.termPValues[0], 'Cox PH term p-value', { abs: 1e-9, rel: 1e-6 });
  });

  testWithOracle('rank-time interaction score test matches an independent NumPy reference', () => {
    const series = [
      { name: 'Control', records: [] },
      { name: 'Treatment', records: [] }
    ];
    const time = [];
    const entry = [];
    const event = [];
    const covariates = [];
    let seed = 20261025;
    const random = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for(let index = 0; index < 240; index += 1){
      const group = random() < 0.5 ? 1 : 0;
      const exitTime = Number((-Math.log(Math.max(random(), 1e-12)) / 0.03).toFixed(6));
      const delayedEntry = Number((random() * Math.min(exitTime * 0.4, 2)).toFixed(6));
      series[group].records.push({ time: exitTime, event: true, entry: delayedEntry });
      time.push(exitTime);
      entry.push(delayedEntry);
      event.push(1);
      covariates.push([group]);
    }

    const actual = survivalHooks.fitCoxModel({ series }, { enabled: true, maxIterations: 100 });
    expect(actual.available).toBe(true);
    expect(actual.converged).toBe(true);
    const proportionalHazards = actual.diagnostics.proportionalHazards;
    expect(proportionalHazards?.available).toBe(true);
    const reference = runPythonOracle([{
      id: 'cox-ph-rank-score-overlap',
      operation: 'survival_cox_ph_rank_score',
      payload: {
        time,
        entry,
        event,
        covariates,
        beta: actual.coefficients.map(coefficient => coefficient.beta)
      }
    }]).find(result => result.id === 'cox-ph-rank-score-overlap')?.result;

    expect(reference).toMatchObject({ available: true, df: 1, transform: 'event-time midranks' });
    expectClose(proportionalHazards.global.statistic, reference.statistic, 'Cox PH global score statistic', { abs: 1e-8, rel: 1e-7 });
    expectClose(proportionalHazards.global.p, reference.p, 'Cox PH global score p-value', { abs: 1e-10, rel: 1e-7 });
    expectClose(proportionalHazards.terms[0].statistic, reference.termStatistics[0], 'Cox PH term score statistic', { abs: 1e-8, rel: 1e-7 });
    expectClose(proportionalHazards.terms[0].p, reference.termPValues[0], 'Cox PH term p-value', { abs: 1e-10, rel: 1e-7 });
    expectClose(proportionalHazards.terms[0].adjustedP, reference.termAdjustedPValues[0], 'Cox PH adjusted term p-value', { abs: 1e-10, rel: 1e-7 });
  });
});
