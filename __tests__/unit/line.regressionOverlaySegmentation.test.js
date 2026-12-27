const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Line regression overlay segmentation', () => {
  beforeEach(() => {
    jest.resetModules();
    global.Main = {};
    global.Components = {};
    global.Shared = {};
    loadComponentTestBootstrap('line');
  });

  test('overlay scopes inherit authored global paint without manufacturing sibling overrides', () => {
    const model=window.Shared.lineOverlayModel;
    const globalTrend={color:'#000000',thickness:2.8744,transparency:0,pattern:'solid'};
    const globalCI={color:'#123456',thickness:2,transparency:20,pattern:'dotted'};
    const explicit={color:'#ff0000',thickness:1,transparency:0,pattern:'dashed'};
    const styles=model.sanitizeLineOverlayStylesMap({trend:globalTrend,confidence:globalCI,
      bySeries:{A:{trend:explicit},B:{}}});
    expect(styles.bySeries).toEqual({A:{trend:explicit}});
    expect(model.resolveLineOverlayStyle(styles,'trend','A')).toEqual(explicit);
    expect(model.resolveLineOverlayStyle(styles,'trend','B')).toEqual(globalTrend);
    expect(model.resolveLineOverlayStyle(styles,'confidence','A')).toEqual(globalCI);
    const next=model.sanitizeLineOverlayStylesMap({...styles,trend:{...globalTrend,thickness:4}});
    expect(model.resolveLineOverlayStyle(next,'trend','B').thickness).toBe(4);
    expect(model.resolveLineOverlayStyle(next,'trend','A')).toEqual(explicit);
    expect(model.sanitizeLineOverlayStylesMap(next)).toEqual(next);
  });

  test('saved raw Line residuals are independently verified, not trusted as cached output', async () => {
    const {prismDocument, regressionTools, dataViewPersistence} = window.Shared;
    const line = window.Components.line;
    const payload = {type:'line', data:[['Time','Group 1 title',''],['1','23','28'],['2','35','41'],['3','51','61']],
      config:{viewMode:'2d',tableFormat:'grouped',replicates:2,
        regression:{mode:'linear',observationUnit:'individual',confidenceLevel:95,curveConfidenceLevel:90}}};
    const raw = {id:'raw',kind:'raw',revision:3,data:payload.data};
    const residual = {id:'residual',kind:'derived',readOnly:false,replayable:false,sourceViewId:'raw',
      sourceDatasetRevision:3,computationKey:'line:residuals',title:'Residuals',
      transformSpec:{type:'residuals',runtimeOnly:true,numericalVersion:dataViewPersistence.REGRESSION_RESIDUAL_VERSION}};
    const calculate = () => {
      const model = line.__testHooks.build2dSeriesDataModel(payload.data,{replicates:2});
      const series = line.__testHooks.projectStatisticalSeries(model.seriesWithData,'individual');
      return line.__testHooks.buildResidualsMatrix(payload.data, series.map(entry=>({...entry,
        regression:regressionTools.fitRegression(entry.points.filter(Boolean),{mode:'linear',alpha:.05,
          observationUnit:'individual',fitSpec:regressionTools.curveConfidenceFitSpec('linear','ols',90)})})),2);
    };
    residual.data = calculate();
    payload.dataViews = {views:[raw,residual]};
    expect(line.verifySavedRawRegressionViews(payload,{})).toEqual(['residual']);
    const proof = await prismDocument.createSavebackProof(payload,{});
    expect(proof.verifiedPrimaryViewDefinitionHash).toMatch(/^[a-f0-9]{64}$/);
    payload.data[2][1]='37';
    raw.revision++;
    residual.sourceDatasetRevision=raw.revision;
    residual.data=calculate();
    const compare=()=>prismDocument.compareSavebackProof(proof,payload,{});
    expect((await compare()).changedPaths).toEqual(['/payload/data']);
    residual.title='Edited';
    expect((await compare()).valid).toBe(false);
    residual.title='Residuals';
    raw.revision++;
    expect((await compare()).valid).toBe(false);
    raw.revision--;
    expect(line.verifySavedRawRegressionViews(payload,{sort:[{colId:'c0',sort:'desc'}]})).toEqual([]);
    residual.data[1][1]+=1;
    expect((await compare()).valid).toBe(false);
  });

  test('common overlay stroke normalization retains component defaults and legacy values', () => {
    const { chartStyle, lineOverlayModel } = window.Shared;
    const fallback = { thickness: 1.5, transparency: 85, pattern: 'dashed' };
    expect(chartStyle.normalizeXYRegressionOverlayKey(' CONFIDENCE ')).toBe('confidence');
    expect(chartStyle.normalizeXYRegressionOverlayKey('unknown')).toBeNull();
    expect(chartStyle.normalizeXYRegressionStroke({}, fallback)).toEqual(fallback);
    expect(chartStyle.normalizeXYRegressionStroke({
      thickness: '-2', transparency: 120, linePattern: 'CONTINUOUS'
    }, fallback)).toEqual({ thickness: 0, transparency: 100, pattern: 'solid' });
    expect(chartStyle.normalizeXYRegressionStroke({
      thickness: null, transparency: null, pattern: 'invalid'
    }, fallback)).toEqual({ thickness: 0, transparency: 0, pattern: 'solid' });
    expect(lineOverlayModel.sanitizeLineOverlayStyleEntry({
      color: 'AUTO', colorIntent: 'explicit'
    }, 'trend')).toEqual({ color: 'auto', thickness: 1, transparency: 0, pattern: 'dashed' });
  });

  test('fitted trends do not bridge an unsampled broken X axis', () => {
    const build = window.Components.line.__testHooks.buildRegressionTrendPath;
    const points = [1,2,8,9].map(x => ({x,y:x}));
    const project = {projectX:x=>x,projectY:y=>y};
    const scale = {isBroken:true,segments:[{start:0,end:3},{start:7,end:10}]};
    expect(build(points,project).d).toBe('M1,1 L2,2 L8,8 L9,9');
    expect(build(points,{...project,brokenXScale:scale})).toEqual({
      d:'M1,1 L2,2 M8,8 L9,9',commandCount:4,segmentCount:2
    });
  });

  test('shared interval geometry preserves a ribbon and two separate open boundaries',()=>{
    const build=window.Shared.chartStyle.buildXYRegressionIntervalPaths;
    const samples=[{x:1,ciLow:2,ciHigh:4},{x:2,ciLow:3,ciHigh:5},
      {x:3,ciLow:NaN,ciHigh:6},{x:4,ciLow:5,ciHigh:7},{x:5,ciLow:6,ciHigh:8}];
    const options={lowerKey:'ciLow',upperKey:'ciHigh',projectX:x=>x,projectY:y=>10-y};
    const result=build(samples,options);
    expect(result).toEqual({fill:'M1,6 L2,5 L2,7 L1,8 Z M4,3 L5,2 L5,4 L4,5 Z',
      lower:'M1,8 L2,7 M4,5 L5,4',upper:'M1,6 L2,5 M4,3 L5,2',segmentCount:2});
    expect(build(samples.filter(s=>s.x!==3),{...options,segmentForX:x=>x<=2?0:1})).toEqual(result);
    expect(build(samples,{...options,minX:1,maxX:2})).toEqual({
      fill:'M1,6 L2,5 L2,7 L1,8 Z',lower:'M1,8 L2,7',upper:'M1,6 L2,5',segmentCount:1});
    expect(build([{x:1,ciLow:4,ciHigh:2},{x:2,ciLow:2,ciHigh:4}],options)).toBeNull();
    expect(build(samples,{...options,projectY:()=>null})).toBeNull();
    expect(samples[2].ciLow).toBeNaN();
  });

  test('shared XY dash projection preserves the prior Line and Scatter geometry', () => {
    const dash = window.Shared.chartStyle.xyRegressionPatternToDasharray;
    expect(dash('solid', 2)).toBe('');
    expect(dash('continuous', 2)).toBe('');
    expect(dash('dashed', 2.8744)).toBe('11 7');
    expect(dash('dotted', 1.9168)).toBe('2 4');
    expect(dash('DOTTED', 4.7896)).toBe('5 11');
    expect(dash('dashed', 0)).toBe('2 2');
    expect(dash('dotted', NaN)).toBe('1 2');
    expect(dash('unknown', 1)).toBe('');
  });

  test('shared interval painter preserves legacy and draws separate open boundaries',()=>{
    const api=window.Shared.chartStyle,model=window.Shared.lineOverlayModel;
    const {JSDOM}=require('jsdom');
    const dom=new JSDOM('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>');
    const layer=dom.window.document.querySelector('g');
    const geometry={fill:'M1,2 L3,4 L3,6 L1,5 Z',lower:'M1,5 L3,6',upper:'M1,2 L3,4'};
    const style={color:'#112233',thickness:2,transparency:85,pattern:'dotted'};
    const options={color:style.color,defaultTransparency:85,
      register:(el,part)=>{el.dataset.part=part;}};
    const [legacy]=api.appendXYRegressionIntervalPaths(layer,geometry,style,options);
    expect(layer.children).toHaveLength(1);
    expect(legacy.getAttribute('d')).toBe(geometry.fill);
    expect(legacy.getAttribute('stroke')).toBe(style.color);
    expect(legacy.getAttribute('stroke-opacity')).toBe(legacy.getAttribute('fill-opacity'));
    const authored=model.sanitizeLineOverlayStyleEntry({...style,boundaryMode:'curves',
      boundaryColor:'#aabbcc',boundaryTransparency:10,fillVisible:false},'confidence');
    expect(model.sanitizeLineOverlayStyleEntry(authored,'confidence')).toEqual(authored);
    const [ribbon,boundary]=api.appendXYRegressionIntervalPaths(layer,geometry,authored,options);
    expect(ribbon.getAttribute('fill')).toBe('none');
    expect(ribbon.getAttribute('stroke')).toBe('none');
    expect(boundary.getAttribute('d')).toBe(geometry.lower+' '+geometry.upper);
    expect(boundary.getAttribute('stroke')).toBe('#aabbcc');
    expect(boundary.getAttribute('stroke-opacity')).toBe('0.9');
    expect(api.appendXYRegressionIntervalPaths(layer,geometry,{...authored,boundaryVisible:false},options)).toHaveLength(1);
    expect(model.sanitizeLineOverlayStyleEntry(authored,'trend')).not.toHaveProperty('boundaryMode');
  });

  test('manual axis bounds reject hidden trend samples before the clamping projector runs', () => {
    const hooks = window.Components.line.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 100 },
      { x: 2, y: 150 },
      { x: 3, y: 220 },
      { x: 4, y: 240 }
    ], {
      xMin: 0,
      xMax: 5,
      yMin: 0,
      yMax: 200,
      projectX: value => value,
      // Line's production projector clamps, so hidden samples must be filtered first.
      projectY: value => Math.min(200, Math.max(0, value))
    });

    expect(path).toEqual({
      d: 'M1,100 L2,150',
      commandCount: 2,
      segmentCount: 1
    });
    expect(path.d).not.toContain(',200');
  });

  test('a nonlinear trend that leaves and re-enters the visible range restarts its SVG subpath', () => {
    const hooks = window.Components.line.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 100 },
      { x: 2, y: 120 },
      { x: 3, y: 220 },
      { x: 4, y: 230 },
      { x: 5, y: 140 },
      { x: 6, y: 160 }
    ], {
      xMin: 0,
      xMax: 7,
      yMin: 0,
      yMax: 200,
      projectX: value => value,
      projectY: value => value
    });

    expect(path).toEqual({
      d: 'M1,100 L2,120 M5,140 L6,160',
      commandCount: 4,
      segmentCount: 2
    });
  });

  test('broken-axis gaps also terminate and restart the trend path', () => {
    const hooks = window.Components.line.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 100 },
      { x: 2, y: 120 },
      { x: 3, y: 150 },
      { x: 4, y: 180 },
      { x: 5, y: 190 }
    ], {
      xMin: 0,
      xMax: 6,
      yMin: 0,
      yMax: 200,
      isYVisible: value => value < 130 || value > 170,
      projectX: value => value,
      projectY: value => value
    });

    expect(path).toEqual({
      d: 'M1,100 L2,120 M4,180 L5,190',
      commandCount: 4,
      segmentCount: 2
    });
  });

  test('connection controls and rendering resolve the same source identity, even with missing plot IDs', () => {
    const hooks = window.Components.line.__testHooks;
    const options = {prismDatasetPresentation:[
      {sourceId:'A',index:0,connectLines:false},
      {sourceId:'B',index:1,connectLines:true}
    ],prismDatasetIds:['A','B'],seriesStyles:{}};
    expect(hooks.resolveSeriesConnection(options,{sourceId:'B',index:1,name:'same'},false)).toBe(true);
    expect(hooks.resolveSeriesConnection(options,{sourceId:'A',index:0,name:'same'},false)).toBe(false);
    expect(hooks.resolveSeriesConnection(options,{sourceId:'missing',index:0,name:'same'},false)).toBe(true);
    expect(hooks.createSeriesPresentation(['same','same'],options).map(entry=>entry.connectLines)).toEqual([false,true]);
    const override = {...options,seriesStyles:{'plot:20':{connectLines:false}},
      prismDatasetPresentation:[{sourceId:'B',plotObjectId:20,index:1,connectLines:true}]};
    expect(hooks.resolveSeriesConnection(override,{plotObjectId:20,sourceId:'B',index:1,name:'same'},false)).toBe(false);
  });
});
