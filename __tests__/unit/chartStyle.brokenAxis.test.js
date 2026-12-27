describe('shared broken-axis geometry and ticks',()=>{
  let style;
  beforeAll(()=>{
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
    style=window.Shared.chartStyle;
  });
  const first={start:-9,end:-4}, second={start:-3,end:2};
  const geometry=(segments,orientation='horizontal',plotLength=644)=>style.computeBrokenAxisScale({
    dataMin:-9,dataMax:2,segments,plotLength,orientation
  });

  test('legacy segments retain proportional lengths and default 20 px gap',()=>{
    const result=geometry([first,second]);
    expect(result.segments.map(s=>s.lengthPx)).toEqual([312,312]);
    expect(result.valueToPixel(-9,10,644)).toBe(10);
    expect(result.valueToPixel(-4,10,644)).toBe(322);
    expect(result.valueToPixel(-3,10,644)).toBe(342);
    expect(result.valueToPixel(2,10,644)).toBe(654);
  });

  test('arbitrary relative lengths, explicit gap and vertical projection use the same coordinates',()=>{
    const segments=[{...first,lengthWeight:184,gapAfterPx:18},{...second,lengthWeight:3715}];
    const x=geometry(segments,'horizontal',641.84);
    const y=geometry(segments,'vertical',641.84);
    expect(x.segments[0].lengthPx).toBeCloseTo(29.44,10);
    expect(x.segments[1].lengthPx).toBeCloseTo(594.4,10);
    expect(x.segments[1].pixelStart-x.segments[0].pixelEnd).toBeCloseTo(18,10);
    for(const v of [-10,-9,-6,-4,-3.5,-3,0,2,3]){
      expect(x.valueToPixel(v,0,641.84)+y.valueToPixel(v,0,641.84)).toBeCloseTo(641.84,10);
    }
    const resized=geometry(segments,'horizontal',1000);
    expect(resized.segments[0].lengthPx/resized.segments[1].lengthPx).toBeCloseTo(184/3715,12);
    expect(resized.segments[1].pixelStart-resized.segments[0].pixelEnd).toBeCloseTo(18,10);
  });

  test('independent major lattices retain zero and exclude the hidden interval',()=>{
    const original={min:-9,max:2,step:2,ticks:[-9,-7,-5,-3,-1,1]};
    expect(style.resolveBrokenAxisMajorTicks(original,[first,second])).toBe(original.ticks);
    const segments=[{...first,tickInterval:15,tickStart:-9},{...second,tickInterval:1,tickStart:0}];
    const ticks=style.resolveBrokenAxisMajorTicks(original,segments);
    expect(ticks).toEqual([-9,-3,-2,-1,0,1,2]);
    const minor=style.computeBrokenAxisMinorTicks({majorTicks:ticks,min:-9,max:2,scale:'linear',subdivisions:2},geometry(segments));
    expect(minor.every(t=>t>=-3&&t<=2)).toBe(true);
    expect(minor).toHaveLength(10);
    expect(minor[0]).toBeCloseTo(-8/3,12);
    expect(original.ticks).toEqual([-9,-7,-5,-3,-1,1]);
  });

  test('a segment interval override inherits the selected automatic origin, not the first visible tick',()=>{
    const scale=style.axisTicks.applyMajorTickOrigin({min:-9,max:2,step:5,ticks:[-9,-4,1]},
      {tickOriginPolicy:'zero'});
    expect(scale.ticks).toEqual([-5,0]);
    const segments=[{...first,tickInterval:2},{...second,tickInterval:3,tickStart:1}];
    expect(style.resolveBrokenAxisMajorTicks(scale,segments)).toEqual([-8,-6,-4,-2,1]);
  });

  test('normalization copies only supported properties and never mutates the source',()=>{
    const raw=[{...first,lengthWeight:184,tickInterval:2,tickStart:0,gapAfterPx:0,unknown:1},
      {...second,lengthWeight:-1,tickInterval:0,tickStart:NaN,gapAfterPx:-5}];
    expect(style.normalizeBrokenAxisSegments(raw)).toEqual([
      {...first,lengthWeight:184,tickInterval:2,tickStart:0,gapAfterPx:0},second]);
    expect(raw[0].unknown).toBe(1);
    expect(style.normalizeBrokenAxisSegments(JSON.parse(JSON.stringify(raw)))[0]).toEqual(
      {...first,lengthWeight:184,tickInterval:2,tickStart:0,gapAfterPx:0});
  });

  test('oversized gaps cannot create reversed physical segments',()=>{
    const result=geometry([{...first,gapAfterPx:1000},second],'horizontal',20);
    expect(result.segments.every(s=>s.lengthPx>0)).toBe(true);
    expect(result.segments[1].pixelEnd).toBeCloseTo(20,10);
  });
  test('native-length witness and effective bounds never mutate owner segments',()=>{
    const raw=[{...first,lengthWeight:184,gapAfterPx:18.24,showRegularTicks:false},
      {...second,lengthWeight:3601,showRegularTicks:false}];
    const snapshot=JSON.stringify(raw);
    const result=geometry(raw,'horizontal',623.84);
    expect(result.segments[0].lengthPx).toBeCloseTo(29.44,10);
    expect(result.segments[1].lengthPx).toBeCloseTo(576.16,10);
    expect(style.resolveBrokenAxisMajorTicks({min:-9,max:2,ticks:[-9,0,2]},raw)).toEqual([]);
    expect(style.resolveBrokenAxisSegmentsForBounds(raw,{min:-8,max:1})).toEqual([
      {...raw[0],start:-8},{...raw[1],end:1}]);
    expect(JSON.stringify(raw)).toBe(snapshot);
  });

});
