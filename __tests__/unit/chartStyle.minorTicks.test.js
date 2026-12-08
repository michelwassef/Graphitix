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
});
