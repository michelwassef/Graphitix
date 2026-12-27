describe('ordinary XY uncertainty paint',()=>{
  let style;
  beforeAll(()=>{
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
    style=window.Shared.chartStyle;
  });
  const fallback={color:'#000000',opacity:0.8,width:1};
  test('legacy defaults and explicit zero remain distinct',()=>{
    expect(style.resolveXYUncertaintyPaint({},'bars',fallback)).toEqual(fallback);
    expect(style.resolveXYUncertaintyPaint({errorBarOpacity:0,errorBarWidth:0},'bars',fallback))
      .toEqual({color:'#000000',opacity:0,width:0});
    expect(style.resolveXYUncertaintyPaint({errorBarOpacity:null,errorBarWidth:null},'bars',fallback)).toEqual(fallback);
  });
  test('independent paint does not depend on marker, line or overlay style',()=>{
    const series={errorBarColor:'#c00000',errorBarOpacity:0.6,errorBarWidth:2,
      uncertaintyBandColor:'#00c000',uncertaintyBandOpacity:0.4,
      markerFill:'#ffffff',lineStroke:'#aaaaaa',markerFillAlpha:0,lineAlpha:1};
    const original=JSON.stringify(series);
    expect(style.resolveXYUncertaintyPaint(series,'bars',fallback)).toEqual({color:'#c00000',opacity:0.6,width:2});
    expect(style.resolveXYUncertaintyPaint(series,'band',fallback)).toEqual({color:'#00c000',opacity:0.4});
    expect(style.resolveXYUncertaintyPaint({errorBarColor:'#c00000'},'band',fallback)).toEqual({color:'#000000',opacity:0.8});
    expect(JSON.stringify(series)).toBe(original);
  });
});
