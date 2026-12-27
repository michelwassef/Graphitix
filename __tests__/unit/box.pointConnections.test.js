const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box point connection helpers', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    hooks = window.Components?.box?.__testHooks;
  });

  test('connection eligibility matches graph/point mode combinations', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.isBoxPointConnectionModeEligible).toBe('function');

    expect(hooks.isBoxPointConnectionModeEligible('strip', 'none')).toBe(true);
    expect(hooks.isBoxPointConnectionModeEligible('box', 'overlay')).toBe(true);
    expect(hooks.isBoxPointConnectionModeEligible('box', 'side')).toBe(true);
    expect(hooks.isBoxPointConnectionModeEligible('box', 'none')).toBe(false);
    expect(hooks.isBoxPointConnectionModeEligible('violin', 'outliers')).toBe(false);
  });

  test('path builder links only consecutive traces and skips gaps', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.buildBoxConnectedPointPathFromTraceMaps).toBe('function');

    const traceMaps = [
      new Map([
        ['5', { x: 1, y: 1 }],
        ['12', { x: 2, y: 2 }]
      ]),
      new Map([
        ['5', { x: 3, y: 3 }],
        ['20', { x: 7, y: 7 }]
      ]),
      new Map([
        ['5', { x: 5, y: 5 }],
        ['12', { x: 6, y: 6 }],
        ['20', { x: 9, y: 9 }]
      ])
    ];

    const info = hooks.buildBoxConnectedPointPathFromTraceMaps(traceMaps);
    expect(info.rowCount).toBe(3);
    expect(info.segmentCount).toBe(2);
    expect(info.pointCount).toBe(5);
    expect(info.d).toBe('M 1 1 L 3 3 L 5 5 M 7 7 L 9 9');
  });
});

describe('ordinary summary connection topology',()=>{
  let paths;
  beforeAll(()=>{
    jest.resetModules();
    loadComponentTestBootstrap('box');
    paths=window.Components.box.__testHooks.buildBoxSummaryConnectionPaths;
  });
  const trace=(group,slot,value,plot)=>({groupIndex:group,replicateIndex:slot,
    columnIndex:group*5+slot,plotObjectId:plot,__summarySpec:{mode:'mean-sd',centerValue:value}});
  const project=(t,value)=>({x:t.replicateIndex,y:value});
  test('uses physical series and condition identities, splits missing slots and ignores draw order',()=>{
    const input=[trace(1,2,12,'b'),trace(0,4,4,'a'),trace(0,0,0,'a'),
      trace(1,0,10,'b'),trace(0,3,3,'a'),trace(1,1,11,'b'),trace(0,1,1,'a')];
    const byGroup=new Map(paths(input,{grouped:true,project}).map(p=>[p.groupIndex,p]));
    expect(byGroup.get(0)).toMatchObject({plotObjectId:'a',d:'M 0 0 L 1 1 M 3 3 L 4 4',segmentCount:2});
    expect(byGroup.get(1)).toMatchObject({plotObjectId:'b',d:'M 0 10 L 1 11 L 2 12',segmentCount:1});
  });
  test('refuses ambiguous physical slots or conflicting native plot identities',()=>{
    expect(paths([trace(0,0,1,'a'),trace(0,0,2,'a'),trace(0,1,3,'a')],{grouped:true,project})).toEqual([]);
    expect(paths([trace(0,0,1,'a'),trace(0,1,2,'b')],{grouped:true,project})).toEqual([]);
  });
  test('Column honors owner order and missing slots; entered summaries use dataset indices',()=>{
    const raw=[{columnIndex:4,__summarySpec:{mode:'mean-point',centerValue:5}},
      {columnIndex:0,__summarySpec:{mode:'mean-point',centerValue:1}},
      {columnIndex:2,__summarySpec:{mode:'mean-point',centerValue:3}}];
    const p=(t,value)=>({x:value,y:value});
    expect(paths(raw,{columnOrder:[2,4,1,0],project:p})[0].d).toBe('M 3 3 L 5 5');
    const entered=[{datasetIndex:0,enteredSummary:{},__summarySpec:{mode:'entered',centerValue:1}},
      {datasetIndex:2,enteredSummary:{},__summarySpec:{mode:'entered',centerValue:3}}];
    expect(paths(entered,{project:p})).toEqual([]);
    entered.push({datasetIndex:3,enteredSummary:{},__summarySpec:{mode:'entered',centerValue:4}});
    expect(paths(entered,{project:p})[0].d).toBe('M 3 3 L 4 4');
  });
});
