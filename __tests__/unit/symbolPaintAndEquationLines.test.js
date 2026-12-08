'use strict';
const paint = require('../../js/shared/symbolGeometry.js');
require('../../js/shared/axisControls.js');
const extras = global.Shared.axisExtras;

test('marker channels preserve zero, legacy coupled values and independent defaults', () => {
  expect(paint.resolvePaint({alpha:0.3})).toEqual({fillOpacity:0.7,strokeOpacity:0.7});
  expect(paint.resolvePaint({markerFillAlpha:1,markerOutlineAlpha:0,alpha:0.3}))
    .toEqual({fillOpacity:0,strokeOpacity:1});
  expect(paint.resolvePaint({markerFillAlpha:0},{markerFillAlpha:1,markerOutlineAlpha:0.5}))
    .toEqual({fillOpacity:1,strokeOpacity:0.5});
  expect(paint.resolvePaint({markerAlpha:0.5,markerOutlineAlpha:0},null,0,'markerAlpha'))
    .toEqual({fillOpacity:0.5,strokeOpacity:1});
  expect(paint.normalizeAlpha(null)).toBeNull();
});

test('equations clip to the numeric plotting rectangle without changing either range', () => {
  const x = {min:0,max:10}, y = {min:2,max:6};
  expect(extras.clipEquationLine({slope:1,intercept:0},x,y)).toEqual([{x:2,y:2},{x:6,y:6}]);
  expect(extras.clipEquationLine({slope:-1,intercept:8},x,y)).toEqual([{x:2,y:6},{x:6,y:2}]);
  expect(extras.clipEquationLine({slope:0,intercept:3},x,y)).toEqual([{x:0,y:3},{x:10,y:3}]);
  expect(extras.clipEquationLine({slope:0,intercept:7},x,y)).toBeNull();
  expect(x).toEqual({min:0,max:10});
  expect(y).toEqual({min:2,max:6});
  expect(extras.normalizeEquationLines([{slope:'',intercept:0},{slope:Infinity,intercept:0}])).toEqual([]);
  const entry = extras.normalizeEquationLines([{slope:0,intercept:0,lineColor:'#abcdef',lineWidth:2,lineTransparency:25,linePattern:'dotted'}])[0];
  expect(entry).toMatchObject({slope:0,intercept:0,lineColor:'#abcdef',lineWidth:2,lineTransparency:25,linePattern:'dotted'});
});
