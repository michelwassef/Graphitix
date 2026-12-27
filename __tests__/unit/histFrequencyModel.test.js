require('../../js/shared/dataTransforms.js');
const model = require('../../js/shared/histFrequencyModel.js');
const series = values => [{key:'a',label:'A',colIndex:0,values}];
const compute = (values,settings,min,max) =>
  model.buildHistFrequencyModel(series(values),{settings,min,max,countInputValue:2});
test('ordinary and cooperative collectors share parsing, physical column identity and missing-value handling',async()=>{
  const matrix=[['A','A',''],[1,'2,5',''],[null,'bad',3],['',4,0],[false,null,'']];
  const expected=[
    {key:'col-0',label:'A',baseLabel:'A',colIndex:0,values:[1]},
    {key:'col-1',label:'A (2)',baseLabel:'A',colIndex:1,values:[2.5,4]},
    {key:'col-2',label:'Column 3',baseLabel:'Column 3',colIndex:2,values:[3,0]}
  ];
  expect(model.collectHistSeries(matrix)).toEqual(expected);
  expect(await model.collectHistSeriesCooperatively(matrix,async()=>true)).toEqual(expected);
  expect(model.getHistObservationExtent(expected)).toEqual({min:0,max:4,count:5});
  const large=[['A'],...Array.from({length:200000},(_,i)=>[i%100])];
  expect(await model.collectHistSeriesCooperatively(large,async()=>false)).toBeNull();
  const collected=model.collectHistSeries(large);
  expect(await model.collectHistSeriesCooperatively(large,async()=>true)).toEqual(collected);
  expect(model.getHistObservationExtent(collected)).toEqual({min:0,max:99,count:200000});
  const result=model.buildHistFrequencyModel(collected,{min:0,max:99,countInputValue:10,settings:{binningMode:'count'}});
  expect(result.series[0].inRangeCount).toBe(200000);
  expect(result.series[0].values.reduce((sum,value)=>sum+value,0)).toBe(200000);
});

test('full-domain auto-frequency proof uses ordinary bins and rejects clipped or unsupported inputs',()=>{
  const matrix=[['A'],[1],[2],[2],[3],[7],[9]];
  const config={plotMode:'histogram',frequency:model.createDefaultHistFrequencySettings(),
    axisLimits:{xMin:0,xMax:10},bins:10};
  const expected=model.buildFullDomainFrequencyView(matrix,config);
  expect(expected.data).toEqual([['Bin center','A (Count)'],[2,3],[4,1],[6,0],[8,1],[10,1]]);
  expect(expected.summary).toEqual({transform:'frequency-table',createMode:'frequency',
    tabulateMode:'count',binningMode:'auto',bins:5,metricLabel:'Count'});
  expect(expected.transformSpec).toEqual({type:'histFrequencyTable',runtimeOnly:true,createMode:'frequency',
    tabulateMode:'count',binningMode:'auto'});
  expect(model.buildFullDomainFrequencyView(matrix,{...config,axisLimits:{xMin:null,xMax:null}})).toEqual(expected);
  for(const axisLimits of [{xMin:2,xMax:10},{xMin:0,xMax:8},{xMin:'0',xMax:10}]){
    expect(model.buildFullDomainFrequencyView(matrix,{...config,axisLimits})).toBeNull();
  }
  expect(model.buildFullDomainFrequencyView(matrix,{...config,frequency:{...config.frequency,binningMode:'count'}})).toBeNull();
  const relative=model.buildFullDomainFrequencyView(matrix,{...config,frequency:{...config.frequency,tabulateMode:'percent'}});
  expect(relative.data.slice(1).map(row=>row[1])).toEqual([50,100/6,0,100/6,100/6]);
  expect(model.buildFullDomainFrequencyView([['A'],[2],[2]],config)).toBeNull();
  expect(model.buildFullDomainFrequencyView([['A'],['=2+2'],[9]],config)).toBeNull();
  expect(model.buildFullDomainFrequencyView([['A','B'],[1,2],[3,4]],config)).toBeNull();
});

test('independent frequency replay covers manual centers and cumulative counts without accepting malformed recipes',()=>{
  const matrix=[['A'],[1],[2],[2],[3],[7],[9]];
  const config={plotMode:'histogram',frequency:model.createDefaultHistFrequencySettings(),
    axisLimits:{xMin:0,xMax:10},bins:10};
  const replay=changes=>model.buildFullDomainFrequencyView(matrix,
    {...config,frequency:{...config.frequency,...changes}});
  expect(replay({firstCenterAuto:false,firstCenter:2}).data.slice(1))
    .toEqual([[2,3],[4,1],[6,0],[8,1],[10,1]]);
  expect(replay({lastCenterAuto:false,lastCenter:6}).data.slice(1))
    .toEqual([[2,3],[4,1],[6,0]]);
  expect(replay({firstCenterAuto:false,firstCenter:2,lastCenterAuto:false,lastCenter:6}).data.slice(1))
    .toEqual([[2,3],[4,1],[6,0]]);
  expect(replay({createMode:'cumulative'}).data.slice(1))
    .toEqual([[2,3],[4,4],[6,4],[8,5],[10,6]]);
  for(const changes of [{firstCenterAuto:false},{firstCenterAuto:'false',firstCenter:2},
    {firstCenterAuto:false,firstCenter:'2'},{firstCenter:'2'},
    {firstCenterAuto:false,firstCenter:8,lastCenterAuto:false,lastCenter:2},
    {createMode:'cumulative',firstCenterAuto:false,firstCenter:2},
    {tabulateMode:'unknown'},{binningMode:'width',manualBinWidth:null},{binningMode:'exact',tabulateMode:'percent'}]){
    expect(replay(changes)).toBeNull();
  }
});

test('native source-only frequency transaction preserves the automatic metadata domain',()=>{
  const matrix=[['A'],[1],[2],[3],[7],[9]];
  const check=values=>model.preservesAutoFrequencyDomain(matrix,[['A'],...values.map(v=>[v])]);
  expect(model.describeAutoFrequencyDomain(matrix)).toEqual({min:1,max:9,count:5,width:2,integer:true,firstCenter:2,lastCenter:10});
  expect(check([1,4,3,7,9])).toBe(true);
  const updated=[['A'],[1],[4],[3],[7],[9]];
  expect(model.preservesAutoFrequencyDomain(matrix,updated,{width:2,firstCenter:2,lastCenter:10})).toBe(true);
  expect(model.preservesAutoFrequencyDomain(matrix,updated,{width:2,firstCenter:0,lastCenter:10})).toBe(false);
  expect(model.preservesAutoFrequencyDomain(matrix,updated,{width:1,firstCenter:2,lastCenter:10})).toBe(false);
  for(const values of [[0,2,3,7,9],[1,2,3,7,10],[1,2,3,7,9,9],[1,2.5,3,7,9],[1,2,3,'',9]]){
    expect(check(values)).toBe(false);
  }
  expect(model.preservesAutoFrequencyDomain([['A'],[1]],[['A'],[1]])).toBe(false);
  const base=model.createDefaultHistFrequencySettings();
  const stablePlan={frequencySettings:base,nativeAutoWidth:2,nativeLattice:{width:2,firstCenter:2,lastCenter:10}};
  const stable=(plan,edited=updated)=>model.preservesFrequencySourceDomain(matrix,edited,plan);
  expect(stable(stablePlan)).toBe(true);
  expect(stable({...stablePlan,frequencySettings:{...base,tabulateMode:'percent'}})).toBe(true);
  expect(stable({...stablePlan,frequencySettings:{...base,binningMode:'exact'}})).toBe(true);
  const custom={...stablePlan,frequencySettings:{...base,binningMode:'width',manualBinWidth:4},
    nativeLattice:{width:4,firstCenter:0,lastCenter:8}};
  expect(stable(custom)).toBe(true);
  expect(stable({...custom,nativeAutoWidth:4})).toBe(false);
  expect(stable({...custom,nativeLattice:stablePlan.nativeLattice})).toBe(false);
  expect(stable(custom,[['A'],[1],[4],[3],[7],[11]])).toBe(false);
  const terminal=[['A'],[1],[2],[3],[9],[7]];
  const cleared=[...terminal.slice(0,-1),['']];
  const clear=(plan,edited=cleared)=>model.preservesFrequencySourceDomain(terminal,edited,plan,{observationCountDelta:-1});
  expect(clear(stablePlan)).toBe(true);
  expect(model.preservesFrequencySourceDomain(terminal,cleared,stablePlan)).toBe(false);
  expect(clear({...stablePlan,frequencySettings:{...base,tabulateMode:'percent'}})).toBe(false);
  expect(clear(custom)).toBe(false);
  expect(clear(stablePlan,[['A'],[1],[2],[3],[7],['']])).toBe(false);
  expect(clear(stablePlan,[['A'],[1],[2],[3],[''],['']])).toBe(false);
  expect(clear({...stablePlan,nativeAutoWidth:4})).toBe(false);
});

test('effective frequency recipe retains dormant owner preferences without changing scientific inputs',()=>{
  const base=model.createDefaultHistFrequencySettings();
  const effective=model.effectiveFrequencyRecipe;
  expect(effective({...base,firstCenter:10,lastCenter:70})).toEqual(base);
  expect(effective({...base,firstCenterAuto:false,firstCenter:10})).toEqual({...base,firstCenterAuto:false,firstCenter:10});
  expect(effective({...base,createMode:'cumulative',firstCenter:10})).toEqual({...base,createMode:'cumulative'});
  expect(effective({...base,firstCenter:'10'})).toBeNull();
  expect(effective({...base,firstCenterAuto:false})).toBeNull();
  expect(effective({...base,tabulateMode:'percent'})).toEqual({...base,tabulateMode:'percent'});
  expect(effective({...base,tabulateMode:'fraction'})).toEqual({...base,tabulateMode:'fraction'});
  expect(effective({...base,tabulateMode:'unknown'})).toBeNull();
  expect(effective({...base,manualBinWidth:4})).toEqual(base);
  expect(effective({...base,binningMode:'width',manualBinWidth:4})).toEqual({...base,binningMode:'width',manualBinWidth:4});
  expect(effective({...base,binningMode:'exact',manualBinWidth:4})).toEqual({...base,binningMode:'exact'});
  expect(effective({...base,binningMode:'width',manualBinWidth:null})).toBeNull();
  expect(effective({...base,binningMode:'exact',firstCenterAuto:false,firstCenter:2})).toBeNull();
  expect(model.describeFrequencyLattice({min:2,max:83},30)).toEqual({width:30,firstCenter:0,lastCenter:90});
  expect(model.describeFrequencyLattice({min:2,max:83},0.0001)).toBeNull();
  expect(effective({...base,createMode:'cumulative',firstCenterAuto:false,firstCenter:10})).toBeNull();
  expect(model.buildHistFrequencyTableViewTitle(base)).toBe('Frequency table');
  expect(model.buildHistFrequencyTableViewTitle({...base,createMode:'cumulative'})).toBe('Cumulative frequency table');
});

test('automatic integer bins and table projection',()=>{
  const values=[1,2,2,3,7,9],result=compute(values,{binningMode:'auto'},1,9);
  expect(model.computeHistAutoBinWidth(series(values),{min:1,max:9})).toBe(2);
  expect(result.edges).toEqual([1,3,5,7,9,11]);
  expect(result.series[0].values).toEqual([3,1,0,1,1]);
  expect(model.buildHistFrequencyTableViewData(result)).toEqual([
    ['Bin center','A (Count)'],[2,3],[4,1],[6,0],[8,1],[10,1]]);
});
test('automatic width honors independent manual first and last centers',()=>{
  const values=[1,2,2,3,7,9];
  const base={binningMode:'auto'};
  const first=compute(values,{...base,firstCenterAuto:false,firstCenter:2},1,9);
  const last=compute(values,{...base,lastCenterAuto:false,lastCenter:6},1,9);
  const both=compute(values,{...base,firstCenterAuto:false,firstCenter:2,lastCenterAuto:false,lastCenter:6},1,9);
  expect(first.centers).toEqual([2,4,6,8,10]);
  expect(first.series[0].values).toEqual([3,1,0,1,1]);
  expect(last.centers).toEqual([2,4,6]);
  expect(last.series[0].values).toEqual([3,1,0]);
  expect(both.centers).toEqual([2,4,6]);
  expect(both.series[0].values).toEqual([3,1,0]);
  expect(compute(values,base,1,9).centers).toEqual([2,4,6,8,10]);
  expect(compute(values,{...base,createMode:'cumulative',firstCenterAuto:false,firstCenter:2},1,9)
    .series[0].values).toEqual([3,4,4,5,6]);
});

test('irregular exact frequencies retain the actual distinct observation values',()=>{
  const values=[2,4,8,8,9,15];
  const result=compute(values,{binningMode:'exact'},2,15);
  expect(result.centers).toEqual([2,4,8,9,15]);
  expect(result.series[0].values).toEqual([1,1,2,1,1]);
  expect(model.buildHistFrequencyTableViewData(result)).toEqual([
    ['Bin center','A (Count)'],[2,1],[4,1],[8,2],[9,1],[15,1]
  ]);
  expect(result.edges).toEqual([1,3,6,8.5,12,18]);
});

test('exact, manual width and count modes remain independent',()=>{
  const exact=compute([0,0,2,4],{binningMode:'exact',createMode:'cumulative',tabulateMode:'percent'},0,4);
  expect(exact.centers).toEqual([0,2,4]);
  expect(exact.series[0].values).toEqual([50,75,100]);
  const width=compute([-1,0,1,2,3,4,5],{binningMode:'width',manualBinWidth:2,
    firstCenterAuto:false,firstCenter:0,lastCenterAuto:false,lastCenter:4},-1,5);
  expect(width.centers).toEqual([0,2,4]);
  expect(width.series[0].values).toEqual([2,2,2]);
  const values=[0,1,2,3,4],settings={binningMode:'count',tabulateMode:'fraction'};
  const first=compute(values,settings,0,4);
  expect(first.series[0].values).toEqual([0.4,0.6]);
  expect(compute([0,0,0,4],settings,0,4).series[0].values).toEqual([0.75,0.25]);
  expect(first.series[0].values).toEqual([0.4,0.6]);
  expect(values).toEqual([0,1,2,3,4]);
});
