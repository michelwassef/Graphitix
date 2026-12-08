const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box Prism plot style ownership', () => {
  let resolvePlotStyleRecord;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    resolvePlotStyleRecord = window.Components?.box?.__testHooks?.__resolvePlotStyleRecord;
  });

  test('resolves style from the supplied owner and rejects a source mismatch', () => {
    expect(resolvePlotStyleRecord).toEqual(expect.any(Function));
    const owner = {
      tabId: 'owner-a',
      state: {
        prismDatasetPresentation: [
          { plotObjectId: 'plot-17', sourceId: 'source-a', order: 0 }
        ],
        styles: {
          plotStyles: {
            'plot:plot-17': {
              plotObjectId: 'plot-17',
              sourceId: 'source-a',
              traceShapeStyle: { fillPattern: 'prism-19' }
            }
          }
        }
      }
    };

    expect(resolvePlotStyleRecord(owner, {
      plotObjectId: 'plot-17', sourceId: 'source-a'
    })).toBe(owner.state.styles.plotStyles['plot:plot-17']);
    expect(resolvePlotStyleRecord(owner, {
      plotObjectId: 'plot-17', sourceId: 'source-b'
    })).toBeNull();

    const sibling = { ...owner, tabId: 'owner-b', state: { ...owner.state, styles: {
      plotStyles: { 'plot:plot-17': { ...owner.state.styles.plotStyles['plot:plot-17'],
        traceShapeStyle: { fillPattern: 'prism-02' } } }
    } } };
    expect(resolvePlotStyleRecord(sibling, { plotObjectId: 'plot-17' }))
      .toBe(sibling.state.styles.plotStyles['plot:plot-17']);
    expect(resolvePlotStyleRecord(owner, { plotObjectId: 'plot-17' }))
      .toBe(owner.state.styles.plotStyles['plot:plot-17']);

    const foreignStyle = { ...owner, state: { ...owner.state, styles: {
      plotStyles: { 'plot:plot-17': { ...owner.state.styles.plotStyles['plot:plot-17'], sourceId: 'source-b' } }
    } } };
    expect(resolvePlotStyleRecord(foreignStyle, { plotObjectId: 'plot-17' })).toBeNull();
    expect(resolvePlotStyleRecord({ ...owner, state: { ...owner.state, prismDatasetPresentation: [] } },
      { plotObjectId: 'plot-17' })).toBeNull();
    expect(resolvePlotStyleRecord({ ...owner, state: { ...owner.state,
      prismDatasetPresentation: [...owner.state.prismDatasetPresentation, ...owner.state.prismDatasetPresentation] } },
    { plotObjectId: 'plot-17' })).toBeNull();
  });
});
