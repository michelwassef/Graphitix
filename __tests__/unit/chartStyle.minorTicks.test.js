describe('shared minor tick spacing',()=>{
  let style;
  beforeAll(()=>{
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
    style=window.Shared.chartStyle;
  });
  const ticks=options=>style.computeMinorTickPositions(options);
  const close=(actual,expected)=>{
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value,i)=>expect(value).toBeCloseTo(expected[i],12));
  };
  const expectedDecade=start=>Array.from({length:8},(_,i)=>start+Math.log10(i+2));

  test('explicit Auto uses powers-of-ten coordinates without transforming data',()=>{
    const options={majorTicks:[-10,-9],min:-10,max:-9,scale:'linear',notation:'power10',subdivisions:8};
    const snapshot=JSON.stringify(options);
    close(ticks({...options,spacing:'auto'}),expectedDecade(-10));
    close(ticks({...options,spacing:'logarithmic'}),expectedDecade(-10));
    close(ticks({...options,spacing:'equal'}),Array.from({length:8},(_,i)=>-10+(i+1)/9));
    close(ticks(options),ticks({...options,spacing:'equal'}));
    expect(JSON.stringify(options)).toBe(snapshot);
  });

  test('minor marks use flat caps without extending their calculated length',()=>{
    expect(style.resolveMinorTickStyle({tickLength:6,strokeWidth:1})).toEqual({
      length:3,strokeWidth:0.75,opacity:0.85,strokeLinecap:'butt'
    });
    expect(style.resolveMinorTickStyle({tickLength:10,strokeWidth:4,opacity:1})).toEqual({
      length:6,strokeWidth:3.75,opacity:1,strokeLinecap:'butt'
    });
  });

  test('ordinary minor appearance can match the axis at a precise percentage of major reach',()=>{
    const styleFor = options => style.resolveMinorTickStyle({ tickLength: 6, strokeWidth: 1.9168, ...options });
    expect(styleFor({ majorTickLength: 8.16, minorTickLengthPercent: 4.48 / 8.16 * 100, minorTickStroke: 'axis' }))
      .toEqual({ length: 4.48, strokeWidth: 1.9168, opacity: 1, strokeLinecap: 'butt' });
    const matched = styleFor({ majorTickLength: 8.64, minorTickLengthPercent: 4.96 / 8.64 * 100, minorTickStroke: 'axis', strokeWidth: 2.8744 });
    expect(matched.length).toBeCloseTo(4.96, 12);
    expect(matched.strokeWidth).toBe(2.8744);
    expect(styleFor({ majorTickLength: 10 })).toEqual(styleFor({}));
    expect(styleFor({ majorTickLength: 10, minorTickLengthPercent: 50 }).length).toBe(5);
    expect(styleFor({ minorTickStroke: 'axis' }).opacity).toBe(1);
    expect(style.serializeAxisTickAppearance({ x: {}, y: {} })).toEqual({});
    expect(style.serializeAxisTickAppearance({ x: { minorTickLengthPercent: 50, minorTickStroke: 'axis' }, y: {} }))
      .toEqual({ minorTickLengthPercentX: 50, minorTickStrokeX: 'axis' });
    expect(style.readAxisTickAppearance({ minorTickLengthPercentX: null, x: { minorTickLengthPercent: 50 } }, 'x'))
      .toEqual({ minorTickLengthPercent: null, minorTickStroke: null, tickLengthReference: null });
    for(const invalid of [-1, 0, 101, Infinity, NaN, 'invalid']) {
      expect(style.normalizeMinorTickLengthPercent(invalid)).toBeNull();
    }
  });

  test('edge-relative reach follows the axis stroke without changing the editable extension',()=>{
    const options = {majorTickLength: 7.2, minorTickLengthPercent: 100 * 22 / 45, minorTickStroke: 'axis', tickLengthReference: 'edge'};
    for(const [width, major, minor] of [[1.92, 8.16, 4.48], [2.88, 8.64, 4.96]]) {
      expect(style.resolveTickReach(7.2, width, 'edge')).toBeCloseTo(major, 12);
      expect(style.resolveMinorTickStyle({...options, strokeWidth: width}).length).toBeCloseTo(minor, 12);
      expect(style.resolveTickReach(7.2, width, null)).toBe(7.2);
    }
    expect(style.serializeAxisTickAppearance({x: {tickLengthReference: 'edge'}, y: {}})).toEqual({tickLengthReferenceX: 'edge'});
  });

  test('label layout counts square caps once after scaling, including edge-relative ticks',()=>{
    for(const scale of [0.75, 1, 2]){
      const info = { styleScale: scale };
      const gap = width => style.createAxisMetrics(16, info, width).tickLabelGap;
      expect(gap(0.5)).toBe(gap(1));
      for(const width of [1, 1.92, 6, 10]){
        expect(gap(width) - gap(1)).toBeCloseTo((width - 1) / 2, 12);
        expect(style.resolveMajorTickLayoutLength(7, width, null)).toBe(7);
        expect(style.resolveMajorTickLayoutLength(7, width, 'edge') + gap(width))
          .toBeCloseTo(7 + width / 2 + gap(1), 12);
      }
    }
  });

  test('ordinary linear minor ticks remain evenly spaced',()=>{
    const options={majorTicks:[0,10],subdivisions:4,scale:'linear'};
    for(const notation of ['decimal','scientific','auto','logarithm']){
      expect(ticks({...options,notation,spacing:'auto'})).toEqual([2,4,6,8]);
    }
    expect(ticks(options)).toEqual([2,4,6,8]);
  });

  test.each([-300,-10,0,200])('legacy real-log spacing works at exponent %s',start=>{
    const options={majorTicks:[start,start+1],scale:'log',logBase:10,
      domainMin:10**start,domainMax:10**(start+1),subdivisions:4};
    close(ticks(options),expectedDecade(start));
    close(ticks({...options,spacing:'logarithmic',subdivisions:8}),expectedDecade(start));
  });

  test('explicit logarithmic count and base are independent of axis notation',()=>{
    const options={majorTicks:[-2,-1],scale:'log',logBase:2,subdivisions:3,spacing:'logarithmic'};
    close(ticks(options),[1.25,1.5,1.75].map(v=>-2+Math.log2(v)));
    close(ticks({...options,spacing:'equal'}),[-1.75,-1.5,-1.25]);
    close(ticks({...options,scale:'linear',subdivisions:1}),[-2+Math.log10(5.5)]);
  });

  test('fractional and multiple-decade intervals interpolate original units stably',()=>{
    const options={scale:'linear',spacing:'logarithmic',subdivisions:2};
    close(ticks({...options,majorTicks:[0,.1]}),[1/3,2/3].map(f=>Math.log10(1+f*(10**.1-1))));
    close(ticks({...options,majorTicks:[0,2]}),[1/3,2/3].map(f=>Math.log10(1+99*f)));
    const extreme=ticks({...options,majorTicks:[-1000,1000]});
    close(extreme,[1000+Math.log10(1/3),1000+Math.log10(2/3)]);
  });

  test('duplicates, ordering and cropped bounds do not invent ticks',()=>{
    close(ticks({majorTicks:[-9,-10,-10],min:-9.8,max:-9.5,scale:'linear',spacing:'logarithmic',subdivisions:8}),
      [-10+Math.log10(2),-10+Math.log10(3)]);
    expect(ticks({majorTicks:[1,1]})).toEqual([]);
  });

  test.each([
    [0,12,5,4], [0,16,5,0], [0,25,10,9],
    [0,2.4975,.999,9], [0,2.5025,1.001,0],
    [-5,30,15,4], [180,420,120,9]
  ])('automatic count uses the visible major lattice (%s..%s, step %s)',(min,max,majorStep,count)=>{
    const majorTicks=style.axisTicks.buildAnchoredMajorTicks(min,max,majorStep,0);
    const opts = {majorTicks,min,max,majorStep,majorOrigin:0,axisLengthPx:192,subdivisions:'auto',spacing:'equal',scale:'linear'};
    expect(style.resolveMinorTickCount(opts)).toBe(count);
    const expected=[];
    for(let i=Math.floor(min/majorStep)-1;i<=Math.ceil(max/majorStep);i++){
      for(let j=1;j<=count;j++){
        const v=majorStep*(i+j/(count+1));
        if(v>min+1e-10&&v<=max+1e-10) expected.push(Math.min(v,max));
      }
    }
    close(ticks({...opts,extent:'full'}),expected);
  });

  test.each([
    [9,5,95.84,0],[9,5,96,4],
    [12,5,191.84,0],[12,5,192,4],
    [15,5,287.84,0],[15,5,288,4],
    [16,5,288,4],[20,5,384,4],[30,10,288,9],
    [30,5,576,4],[2,5,576,0]
  ])('automatic density uses unzoomed physical length (%s, %s, %s)',(max,majorStep,axisLengthPx,count)=>{
    const opts = {min:0,max,majorStep,majorOrigin:0,majorTicks:style.axisTicks.buildAnchoredMajorTicks(0,max,majorStep,0),
      axisLengthPx,subdivisions:'auto',spacing:'equal',scale:'linear',extent:'full'};
    expect(style.resolveMinorTickCount(opts)).toBe(count);
    expect(style.resolveMinorTickCount({...opts,subdivisions:4})).toBe(4);
  });

  test('fixed count uses the same range as owner normalization and the control',()=>{
    const opts = {majorTicks:[0,10],min:0,max:10,majorStep:10,subdivisions:12,axisLengthPx:1};
    expect(style.normalizeMinorTickCount(12)).toBe(9);
    expect(style.resolveMinorTickCount(opts)).toBe(9);
    expect(ticks(opts)).toEqual([1,2,3,4,5,6,7,8,9]);
    expect(style.resolveMinorTickCount({...opts,subdivisions:'auto',axisLengthPx:undefined})).toBe(0);
  });

  test('broken axis automatic density uses each segment length instead of the full plot',()=>{
    const opts = {min:0,max:35,majorTicks:[0,5,10,20,25,30,35],majorStep:5,majorOrigin:0,
      axisLengthPx:500,subdivisions:'auto',spacing:'equal',extent:'full'};
    const broken = {segments:[{start:0,end:10,lengthPx:191.84},{start:20,end:35,lengthPx:288}]};
    expect(style.computeBrokenAxisMinorTicks(opts,broken)).toEqual([21,22,23,24,26,27,28,29,31,32,33,34]);
  });

  test('count, spacing, and partial interval extent are independent preferences',()=>{
    const opts = {min:2,max:18,majorTicks:[5,10,15],majorStep:5,axisLengthPx:192,subdivisions:4,spacing:'equal'};
    expect(ticks(opts)).toEqual([6,7,8,9,11,12,13,14]);
    expect(ticks({...opts,extent:'full'})).toEqual([3,4,6,7,8,9,11,12,13,14,16,17,18]);
    expect(ticks({...opts,extent:'full',subdivisions:1})).toEqual([2.5,7.5,12.5,17.5]);
    expect(ticks({...opts,subdivisions:'auto'})).toEqual(ticks(opts));
    const shifted={min:2,max:9,majorTicks:[3,8],majorStep:5,majorOrigin:3,subdivisions:4,spacing:'equal',extent:'full'};
    expect(ticks(shifted)).toEqual([4,5,6,7,9]);
    expect(ticks({...shifted,majorTicks:[8],min:5})).toEqual([6,7,9]);
    expect(ticks({...shifted,majorTicks:[],min:4,max:7})).toEqual([5,6,7]);
  });

  test('automatic density uses displayed units, not normalized probability',()=>{
    const opts = {min:0,max:1,majorTicks:[0,.5,1],majorStep:.5,axisLengthPx:192,subdivisions:'auto'};
    expect(style.resolveMinorTickCount({...opts,displayMultiplier:100})).toBe(9);
    expect(style.resolveMinorTickCount({...opts,max:.5,majorStep:.25,majorTicks:[0,.25,.5],displayMultiplier:100})).toBe(4);
    expect(style.resolveMinorTickCount({...opts,majorStep:.25,majorTicks:[0,.25,.5],displayMultiplier:100})).toBe(0);
    expect(style.resolveMinorTickCount({majorTicks:[0,1],majorStep:1,scale:'log',logBase:10,subdivisions:'auto'})).toBe(8);
  });

  test('full extent uses a coherent lattice even at tiny scales, not a synthetic endpoint',()=>{
    const opts={min:2e-12,max:18e-12,majorTicks:[5e-12,10e-12,15e-12],majorStep:5e-12,subdivisions:4,spacing:'equal',extent:'full'};
    const actual=ticks(opts);
    expect(actual.map(v=>Math.round(v/1e-12))).toEqual([3,4,6,7,8,9,11,12,13,14,16,17,18]);
    expect(ticks({...opts,min:0,max:21,majorTicks:[0,5,11,15],majorStep:5})).toEqual(ticks({...opts,min:0,max:21,majorTicks:[0,5,11,15],majorStep:5,extent:null}));
    expect(ticks({...opts,min:0,max:21,majorTicks:[0,5,15,20],majorStep:5})).toEqual(ticks({...opts,min:0,max:21,majorTicks:[0,5,15,20],majorStep:5,extent:null}));
  });

  test('full extent does not bridge broken-axis gaps or hidden regular segments',()=>{
    const opts={min:0,max:25,majorTicks:[0,5,15,20,25],majorStep:5,subdivisions:4,spacing:'equal',extent:'full'};
    const broken={segments:[{start:0,end:7},{start:12,end:25,tickInterval:5,tickStart:0}]};
    expect(style.computeBrokenAxisMinorTicks(opts,broken)).toEqual([1,2,3,4,6,7,13,14,16,17,18,19,21,22,23,24]);
    expect(style.computeBrokenAxisMinorTicks(opts,{segments:[broken.segments[0],{...broken.segments[1],showRegularTicks:false}]})).toEqual([1,2,3,4,6,7]);
  });
});
