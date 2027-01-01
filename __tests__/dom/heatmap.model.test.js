'use strict';

const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Heatmap model and layout helpers', () => {
  let hooks;

  beforeEach(() => {
    jest.resetModules();
    global.Shared = window.Shared = {};
    global.Components = window.Components = {};
    global.Main = window.Main = {};
    loadComponentTestBootstrap('heatmap');
    hooks = global.Components.heatmap.__testHooks;
  });

  test('label collision planning uses physical pitch and owner overrides without changing dimensions', () => {
    const projection={cellHeight:20,cellWidth:20,rowLabelHeights:[12,12,12],columnLabelSpans:[40,40,40],
      rowLabelDisplaySizeOverrides:[false,true,false]};
    const original=JSON.stringify(projection);
    expect(hooks.resolveLabelCollisions(projection,{x:1,y:1,rowLabel:1,columnLabel:1})).toEqual({rows:0,columns:2});
    expect(hooks.resolveLabelCollisions(projection,{x:1,y:1,rowLabel:1,columnLabel:0.4})).toEqual({rows:0,columns:0});
    expect(hooks.resolveLabelCollisions(projection,{x:1,y:0.25,rowLabel:0.25,columnLabel:0.4})).toEqual({rows:2,columns:0});
    expect(JSON.stringify(projection)).toBe(original);
  });

  test('label reserves measure the owner collection and individual font faces at their resolved layout sizes', () => {
    const { chartStyle, fontControls } = window.Shared;
    const styles = {
      __graph__: { fontFamily: 'Arial', fontSize: '14px' },
      '__collection__:rowLabels': { fontWeight: 'bold' },
      '__collection__:columnLabels': { fontFamily: 'Courier New' },
      'row-label-1': { fontStyle: 'italic', fontSize: '28px', fontSizeDisplayScaleReference: 1 }
    };
    const exportStyles = jest.spyOn(fontControls, 'exportScopeStyles').mockReturnValue(styles);
    const measure = jest.spyOn(chartStyle, 'measureText').mockImplementation((label, font) =>
      label.length * (font.includes('bold') ? 9 : 7));
    try {
      const metrics = hooks.resolveLabelMetrics({
        ownerTabId: 'owner-a', rowLabels: ['Repeated', 'Repeated'], columnLabels: ['Other'],
        baseLabelFontSize: 12, scaledFontSize: 12
      });
      expect(exportStyles).toHaveBeenCalledWith('heatmap', { tabId: 'owner-a' });
      expect(measure).toHaveBeenCalledWith('Repeated', 'normal bold 14px Arial');
      expect(measure).toHaveBeenCalledWith('Repeated', 'italic bold 14px Arial');
      expect(measure).toHaveBeenCalledWith('Other', 'normal normal 14px Courier New');
      expect(metrics.rowFontSizes).toEqual([14, 28]);
      expect(metrics.maxRowFontSize).toBe(14);
      expect(metrics.maxRowLabelWidth).toBe(72);
      expect(metrics.maxColumnLabelWidth).toBe(35);
    } finally {
      measure.mockRestore();
      exportStyles.mockRestore();
    }
  });

  test('versioned scales share inverse ticks, clipping and colors across both graph engines', () => {
    const kernel = window.Shared.quantitativeRamp;
    const model = window.Shared.heatmapScaleModel;
    const palette = ['#000000','#808080','#ffffff'];
    const style = kernel.normalizeStyle({version:1, palette, scale:{mode:'centered',center:2,min:-4,max:10}});
    const stats = { min:-20, max:30 };
    const heat = hooks.createValueColorScale(hooks.resolveValueScaleStats(stats,style.scale,style),style,2);
    expect(heat.ticks.map(t=>t.value)).toEqual([-4,-1,2,6,10]);
    expect(heat.ticks.map(t=>heat.valueToRatio(t.value))).toEqual([0,0.25,0.5,0.75,1]);
    expect([-20,-1,2,6,30,NaN].map(heat.colorForValue)).toEqual([
      'rgb(0,0,0)','rgb(64,64,64)','rgb(128,128,128)','rgb(192,192,192)','rgb(255,255,255)','#d0d0d0'
    ]);
    const signed = model.createHeatmapCorrelationRamp(style,false);
    const absolute = model.createHeatmapCorrelationRamp(style,true);
    expect([-1,0,1].map(signed.colorForValue)).toEqual(heat.stops.map(s=>s.color));
    expect(absolute.colorForValue(-0.5)).toBe('rgb(128,128,128)');
    expect(absolute.colorForValue(-1)).toBe('rgb(255,255,255)');
    expect(model.normalizeHeatmapPalette(JSON.parse(JSON.stringify(style)))).toEqual(style);
    expect(()=>model.normalizeHeatmapPalette({...style,version:2})).toThrow(TypeError);
    expect(()=>kernel.editStyle(style,{stop:{index:4,color:'#ffffff'}})).toThrow(RangeError);
    expect(()=>kernel.editStyle({...style,stats},{scale:{min:2}})).toThrow(RangeError);
    const linear = kernel.editStyle(style,{scale:{mode:'linear',min:0,max:null}});
    expect(linear.scale).toEqual({mode:'linear',min:0,max:null});
    expect(()=>kernel.editStyle({...linear,stats},{scale:{min:31}})).toThrow(RangeError);
    const clipped = hooks.createValueColorScale({min:-8,max:-1},linear,2);
    expect(clipped.ticks.map(t=>t.value)).toEqual([0]);
    expect(clipped.colorForValue(-2)).toBe('rgb(0,0,0)');
    expect(hooks.createValueColorScale({min:null,max:null},linear,2).ticks).toEqual([]);
    const constant = hooks.createValueColorScale({min:7,max:7},kernel.editStyle(linear,{scale:{min:null}}),2);
    expect(constant.ticks.map(t=>t.value)).toEqual([7]);
    expect(constant.colorForValue(7)).toBe('rgb(128,128,128)');
  });

  test('legacy correlation scales retain their domain for explicit color-bar ticks', () => {
    const model = window.Shared.heatmapScaleModel;
    const palette = model.DEFAULT_HEATMAP_PALETTE;
    const signed = model.createHeatmapCorrelationRamp(palette, false, 5);
    const absolute = model.createHeatmapCorrelationRamp(palette, true, 5);

    expect(signed.domain).toMatchObject({ domainMin: -1, domainMax: 1 });
    expect(signed.legendTicks().map(tick => tick.value)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(absolute.domain).toMatchObject({ domainMin: 0, domainMax: 1 });
    expect(absolute.legendTicks().map(tick => tick.value)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  test('Data-values colors and legend share one canonical numeric domain', () => {
    const palette = { negative: '#0000ff', zero: '#ffffff', positive: '#ff0000' };
    const resolved = hooks.resolveValueScaleStats({ min: -2.62, max: 4.95 }, {});
    const scale = hooks.createValueColorScale(resolved, palette, 2);
    const mapper = hooks.createValueColorMapper(resolved, palette);

    expect(resolved).toMatchObject({
      min: -2.62,
      max: 4.95,
      domainMin: -4.95,
      domainMax: 4.95,
      domainMode: 'diverging'
    });
    expect(scale.ticks[0].value).toBe(-4.95);
    expect(scale.ticks.at(-1).value).toBe(4.95);
    expect(scale.valueToRatio(-4.95)).toBe(0);
    expect(scale.valueToRatio(4.95)).toBe(1);
    expect(mapper(-4.95)).toBe('rgb(0,0,255)');
    expect(mapper(4.95)).toBe('rgb(255,0,0)');
  });

  test.each([false,true])('correlation palette migration preserves the value policy and separate historical selections (preset=%s)', preset=>{
    const model=window.Shared.heatmapScaleModel, kernel=window.Shared.quantitativeRamp;
    const stats={min:-12,max:20};
    const colors={negative:'#0103ff',zero:'#ffffff',positive:'#ff0103',...(preset?{valueRamp:'viridis'}:{})};
    const valueScale={mode:'centered',center:2,min:-4,max:10};
    const before=model.readQuantitativeStyle(colors,valueScale,false,stats);
    const corr=model.readQuantitativeStyle(colors,valueScale,true,{});
    expect(corr.scale).toEqual(before.scale);
    const migrated=model.editQuantitativeStyle(colors,valueScale,true,{},
      {palette:kernel.resamplePalette(corr.palette,7)});
    expect(migrated.valueScale).toBeNull();
    expect(migrated.colors.scale).toEqual(before.scale);
    const restored=model.normalizeHeatmapPalette(JSON.parse(JSON.stringify(migrated.colors)));
    expect(restored).toEqual(migrated.colors);
    const value=model.readQuantitativeStyle(restored,null,false,stats);
    expect(value.palette).toEqual(preset?before.palette:kernel.resamplePalette(corr.palette,7));
    const correlation=model.readQuantitativeStyle(restored,null,true,{});
    expect(correlation.palette).toHaveLength(7);
    const ramp=model.createHeatmapCorrelationRamp(restored,true);
    expect(ramp.colorForValue(0)).toBe('rgb(255,255,255)');
    expect(model.createHeatmapCorrelationRamp(restored,false,3).legendTicks()).toHaveLength(3);
    const changed=model.editQuantitativeStyle(restored,null,false,stats,{scale:{mode:'linear',min:null,max:null}});
    expect(model.createHeatmapCorrelationRamp(changed.colors,true).colorForValue(0)).toBe(ramp.colorForValue(0));
    expect(model.readQuantitativeStyle(changed.colors,null,true,{}).palette).toEqual(correlation.palette);
    expect(()=>model.editQuantitativeStyle(restored,null,true,{}, {scale:{min:0}})).toThrow(RangeError);
  });

  test('missing-value paint is independent of valid zero and preserves legacy defaults', () => {
    const kernel = window.Shared.quantitativeRamp;
    const model = window.Shared.heatmapScaleModel;
    const base = kernel.normalizeStyle({version:1,palette:'magma-256',scale:{mode:'linear',min:0,max:10}});
    const styled = kernel.editStyle(base,{missingColor:'#FFFFFF'});
    expect(styled.missingColor).toBe('#ffffff');
    expect(kernel.editStyle(styled,{palette:'viridis-256'}).missingColor).toBe('#ffffff');
    const legacy = hooks.createValueColorScale({min:0,max:10},base,2);
    const current = hooks.createValueColorScale({min:0,max:10},styled,2);
    expect(legacy.colorForValue(NaN)).toBe('#d0d0d0');
    expect(current.colorForValue(NaN)).toBe('#ffffff');
    expect(current.colorForValue(0)).toBe(legacy.colorForValue(0));
    expect(current.colorForValue(0)).not.toBe(current.colorForValue(NaN));
    expect(model.normalizeHeatmapPalette(JSON.parse(JSON.stringify(styled)))).toEqual(styled);
    expect(kernel.editStyle(styled,{missingColor:null})).toEqual(base);
    expect(()=>kernel.editStyle(base,{missingColor:'bad'})).toThrow();
  });

  test('out-of-range paint is editable and retains finite observations and inclusive endpoints', () => {
    const kernel = window.Shared.quantitativeRamp;
    const model = window.Shared.heatmapScaleModel;
    const base = kernel.normalizeStyle({version:1,palette:'magma-256',missingColor:'#ffffff',scale:{mode:'linear',min:0,max:10}});
    const masked = kernel.editStyle(base,{scale:{outOfRange:'missing'}});
    const stats={min:-5,max:20};
    const original=model.createHeatmapValueRamp(stats,base);
    const edited=model.createHeatmapValueRamp(stats,masked);
    expect(edited.domain).toEqual(original.domain);
    expect(edited.colorForValue(-1)).toBe('#ffffff');
    expect(edited.colorForValue(11)).toBe('#ffffff');
    for(const value of [0,5,10]) expect(edited.colorForValue(value)).toBe(original.colorForValue(value));
    expect(original.colorForValue(-1)).toBe(original.colorForValue(0));
    expect(original.colorForValue(11)).toBe(original.colorForValue(10));
    expect(model.normalizeHeatmapPalette(JSON.parse(JSON.stringify(masked)))).toEqual(masked);
    expect(kernel.editStyle(masked,{scale:{outOfRange:'clip'}})).toEqual(base);
    expect(()=>kernel.editStyle(base,{scale:{outOfRange:'invalid'}})).toThrow(RangeError);
    expect(model.createHeatmapCorrelationRamp(masked,false).colorForValue(-1)).not.toBe('#ffffff');
  });

  test('linear Heatmap legends use readable intervals across native ranges and preserve narrow precision',()=>{
    const kernel=window.Shared.quantitativeRamp;
    const palette=kernel.normalizeStyle({version:1,palette:'magma-256',scale:{mode:'linear',min:null,max:null}});
    const examples=[
      [{min:-5,max:100.5},[0,50,100]],
      [{min:1,max:100.49875621120898},[20,40,60,80,100]],
      [{min:0,max:12.220201853215574},[0,5,10]],
      [{min:0,max:7.055336829505576},[0,2,4,6]],
      [{min:0,max:1.0897247358851683},[0,0.5,1]],
      [{min:12.125,max:24.875},[15,20]],
      [{min:0.024267432020506192,max:0.049602929114586324},[0.03,0.04]]
    ];
    for(const [range,expected] of examples){
      const scale=hooks.createValueColorScale(range,palette,2);
      expect(scale.ticks.map(tick=>tick.value)).toEqual(expected);
    }
    expect(hooks.createValueColorScale({min:0,max:1.0897247358851683},palette,2).ticks.map(tick=>tick.label))
      .toEqual(['0','0.5','1.0']);
    const manual=kernel.editStyle(palette,{scale:{min:12.125,max:24.875}});
    expect(hooks.createValueColorScale({min:0,max:100},manual,2,2).ticks.map(tick=>tick.value)).toEqual([15,20]);
    expect(hooks.createValueColorScale({min:0,max:12.220201853215574},palette,2,3).ticks.map(tick=>tick.value))
      .toEqual([0,5,10]);
    expect(hooks.createValueColorScale({min:0,max:10},{negative:'#0000ff',zero:'#ffffff',positive:'#ff0000'},2,3)
      .ticks.map(tick=>tick.value)).toEqual([0,5,10]);
    const narrow=hooks.createValueColorScale({min:0.21417407806334932,max:0.21417407806334957},palette,2);
    expect(narrow.ticks).toHaveLength(5);
    expect(narrow.ticks.map(tick=>tick.label)).toEqual(Array(5).fill('0.214174078'));
    const narrowNative=hooks.createValueColorScale({min:0.6057757718118852,max:0.6057757718118859},palette,2,3);
    expect(narrowNative.ticks).toHaveLength(3);
    expect(narrowNative.ticks.map(tick=>tick.label)).toEqual(Array(3).fill('0.605775772'));
  });

  test('manual endpoint profiles reproduce independently rendered Prism cell colors', () => {
    const model=window.Shared.heatmapScaleModel;
    const {profiles}=require('../fixtures/prism-grouped-reduction-range-oracle.json');
    for(const profile of Object.values(profiles)){
      const style=model.normalizeHeatmapPalette({version:1,palette:'magma-256',missingColor:'#ffffff',scale:{
        mode:'linear',min:profile.autoMin?null:profile.range[0],max:profile.autoMax?null:profile.range[1],
        interpolation:'toward-next',outOfRange:'missing'}});
      const mapper=model.createHeatmapValueRamp({min:-5,max:100.5},style);
      const colors=profile.values.map(row=>row.map(value=>{
        const color=mapper.colorForValue(value===null?NaN:value);
        return color.startsWith('#')?color:'#'+color.match(/\d+/g).map(channel=>Number(channel).toString(16).padStart(2,'0')).join('');
      }));
      expect(colors).toEqual(profile.colors);
    }
  });

  test('custom and all-negative Data-values domains keep endpoints, ticks, and colors aligned', () => {
    const palette = { negative: '#0000ff', zero: '#ffffff', positive: '#ff0000' };
    const custom = hooks.resolveValueScaleStats(
      { min: -10, max: 8 },
      { min: -2, max: 4 }
    );
    expect(custom).toMatchObject({ min: -2, max: 4, domainMin: -4, domainMax: 4 });

    const negative = hooks.resolveValueScaleStats({ min: -10, max: -2 }, {});
    const scale = hooks.createValueColorScale(negative, palette, 2);
    const mapper = hooks.createValueColorMapper(negative, palette);
    expect(scale.ticks.map(tick => tick.value)).toEqual([-10, -8, -6, -4, -2]);
    expect(scale.valueToRatio(-10)).toBe(0);
    expect(scale.valueToRatio(-2)).toBe(1);
    expect(mapper(-10)).toBe('rgb(0,0,255)');
    expect(mapper(-2)).toBe('rgb(255,255,255)');

    const positive = hooks.resolveValueScaleStats({ min: 2, max: 10 }, {});
    const positiveScale = hooks.createValueColorScale(positive, palette, 2);
    const positiveMapper = hooks.createValueColorMapper(positive, palette);
    expect(positiveScale.ticks.map(tick => tick.value)).toEqual([2, 4, 6, 8, 10]);
    expect(positiveMapper(2)).toBe('rgb(255,255,255)');
    expect(positiveMapper(10)).toBe('rgb(255,0,0)');
  });

  test('ordinary value and correlation ramps share stops and preserve legacy rounding and missing cells', () => {
    const model = window.Shared.heatmapScaleModel;
    const palette = { negative: '#0103ff', zero: '#ffffff', positive: '#ff0103' };
    const signed = model.createHeatmapValueRamp({ min: -2, max: 4 }, palette);
    const correlation = model.createHeatmapCorrelationRamp(palette, false);
    expect(signed.stops).toEqual(correlation.stops);
    expect(signed.stops).toEqual([
      { offset: 0, color: 'rgb(1,3,255)' },
      { offset: 50, color: 'rgb(255,255,255)' },
      { offset: 100, color: 'rgb(255,1,3)' }
    ]);
    for(const value of [-8, -4, -2, 0, 2, 4, 8]){
      expect(signed.colorForValue(value)).toBe(correlation.colorForValue(value / 4));
    }
    expect(signed.colorForValue(-2)).toBe('rgb(128,129,255)');
    expect(signed.colorForValue(2)).toBe('rgb(255,128,129)');
    const absolute = model.createHeatmapCorrelationRamp(palette, true);
    expect(absolute.colorForValue(-0.5)).toBe(absolute.colorForValue(0.5));
    const negative = model.createHeatmapValueRamp({ min: -10, max: -2 }, palette);
    expect(negative.colorForValue(-6)).toBe('rgb(128,129,255)');
    for(const missing of [NaN, null, undefined, '0.5']){
      expect(negative.colorForValue(missing)).toBe('#d0d0d0');
      expect(correlation.colorForValue(missing)).toBe('#d0d0d0');
      expect(absolute.colorForValue(missing)).toBe('#d0d0d0');
    }
    const constant = model.createHeatmapValueRamp({ min: 7, max: 7 }, palette);
    expect(constant.domain.domainMode).toBe('constant');
    expect(constant.colorForValue(7)).toBe('rgb(255,255,255)');
    expect(constant.stops[0].color).toBe(constant.colorForValue(7));
    expect(constant.valueToRatio(7)).toBe(0);
  });

  test('ordinary preset ramps have an explicit linear value domain and independent correlation colors', () => {
    const model = window.Shared.heatmapScaleModel;
    const palette = { negative:'#0103ff', zero:'#ffffff', positive:'#ff0103', valueRamp:'viridis' };
    const custom = { negative:palette.negative, zero:palette.zero, positive:palette.positive };
    expect(model.normalizeHeatmapPalette(palette)).toEqual(palette);
    expect(model.normalizeHeatmapPalette({...palette,valueRamp:'unknown'})).toEqual(custom);
    expect(model.normalizeHeatmapPalette({...palette,valueRamp:''})).toEqual(custom);
    const resolved = hooks.resolveValueScaleStats({min:-2,max:6},{},palette);
    expect(resolved).toMatchObject({domainMin:-2,domainMax:6,domainMode:'linear'});
    const scale = hooks.createValueColorScale(resolved,palette,2);
    expect(scale.ticks.map(t=>t.value)).toEqual([-2,0,2,4,6]);
    expect(scale.stops.map(s=>s.color)).toEqual(['rgb(68,1,84)','rgb(59,82,139)','rgb(33,144,141)','rgb(93,200,99)','rgb(253,231,37)']);
    expect([-20,-2,0,2,4,6,20].map(scale.colorForValue)).toEqual([
      'rgb(68,1,84)','rgb(68,1,84)','rgb(59,82,139)','rgb(33,144,141)',
      'rgb(93,200,99)','rgb(253,231,37)','rgb(253,231,37)'
    ]);
    const ids = window.Shared.quantitativeRamp.listPresetRampIds();
    expect(ids).toEqual(['grayscale','viridis','plasma','magma','turbo','bluered',
      'viridis-256','magma-256','inferno-256','plasma-256']);
    for(const id of ids){
      const p = {...palette,valueRamp:id};
      const constant = hooks.createValueColorScale({min:7,max:7},p,2);
      expect(constant.ticks.map(t=>t.value)).toEqual([7]);
      expect(constant.valueToRatio(7)).toBe(0.5);
      expect(constant.stops.map(s=>s.color)).toEqual([constant.colorForValue(7),constant.colorForValue(7)]);
      for(const missing of [null,undefined,NaN,Infinity,'7']){
        expect(constant.colorForValue(missing)).toBe('#d0d0d0');
        expect(scale.colorForValue(missing)).toBe('#d0d0d0');
      }
      for(const absolute of [false,true]){
        const a=model.createHeatmapCorrelationRamp(p,absolute),b=model.createHeatmapCorrelationRamp(custom,absolute);
        expect(a.stops).toEqual(b.stops);
        for(const v of [-1,-0.5,0,0.5,1,NaN]) expect(a.colorForValue(v)).toBe(b.colorForValue(v));
      }
    }
    const payload={type:'heatmap',config:{colors:palette}};
    const themed=window.Shared.colorSchemes.applyToPayload('heatmap',payload,'scientific');
    expect(themed.config.colors.valueRamp).toBe('viridis');
    const appearance=window.Shared.colorSchemes.applyAppearanceToPayload('heatmap',payload,'dark');
    expect(appearance.config.colors).toEqual(palette);
    expect(payload.config.colors).toEqual(palette);
  });

  test('heavy Data-values canvas scene uses bounded display geometry', () => {
    const layout = hooks.resolveHeavySceneLayout({
      frameWidth: 396,
      frameHeight: 338,
      rowCount: 7358,
      columnCount: 3,
      maxRowLabelWidth: 70,
      maxColumnLabelWidth: 90,
      maxRowLabelFontSize: 16,
      maxColumnLabelFontSize: 16,
      titleFontSize: 16,
      showRowDendrogram: true,
      showColumnDendrogram: true
    });

    expect(layout.normalized).toBe(true);
    expect(layout.totalWidth).toBe(396);
    expect(layout.totalHeight).toBe(338);
    expect(layout.heatmapWidth).toBeGreaterThan(40);
    expect(layout.heatmapHeight).toBeGreaterThan(60);
    expect(layout.cellWidth).toBeCloseTo(layout.heatmapWidth / 3, 8);
    expect(layout.cellHeight).toBeCloseTo(layout.heatmapHeight / 7358, 8);
    expect(layout.labelPaddingX).toBeCloseTo(layout.labelPaddingY, 8);
    expect(layout.labelMatrixGapDisplayPx).toBeCloseTo(layout.labelPaddingY, 8);
    expect(layout.scaleGapDisplayPx).toBeGreaterThanOrEqual(20);
    expect(layout.scaleGapDisplayPx).toBeLessThanOrEqual(30);
    expect(layout.dataStartX + layout.heatmapWidth + layout.labelColumnWidth + layout.scalePadding + layout.scaleWidth + layout.scaleLabelGap)
      .toBeLessThanOrEqual(layout.totalWidth);
    expect(layout.dataStartX - layout.rowDendroWidth).toBe(layout.matrixLeft);
    expect(layout.dataStartY + layout.heatmapHeight + layout.columnDendroHeight + layout.dendrogramPadding)
      .toBeLessThanOrEqual(layout.totalHeight);
  });

  test('fixed matrix extent preserves square cell pitch across independent dimensions', () => {
    const options = { cellSize: 60, matrixExtentPt: 216, scaledFontSize: 16,
      maxRowLabelWidth: 60, maxColumnLabelWidth: 80,
      drawableFrame: { width: 640, height: 480 } };
    for (const [rowCount, columnCount, expected] of [[4, 4, 72], [5, 4, 57.6], [3, 4, 72], [2, 8, 36]]) {
      const layout = hooks.resolveLogicalSceneLayout({ ...options, rowCount, columnCount });
      expect(layout.cellWidth).toBeCloseTo(expected, 10);
      expect(layout.cellHeight).toBeCloseTo(expected, 10);
      expect(Math.max(layout.heatmapWidth, layout.heatmapHeight)).toBeCloseTo(288, 10);
      expect(hooks.resolveLogicalSceneLayout({ ...options, rowCount, columnCount,
        drawableFrame: {width:180,height:240},rendererAspectLocked:true })).toEqual(layout);
    }
    expect(hooks.resolveLogicalSceneLayout({ ...options, rowCount: 5, columnCount: 4, matrixExtentPt: null }).cellWidth).toBe(60);
    for (const invalid of ['', null, undefined, -1, Infinity, 'invalid']) {
      expect(hooks.normalizeControls({ matrixExtentPt: invalid }).matrixExtentPt).toBeNull();
    }
    expect(hooks.normalizeControls({ matrixExtentPt: 216.12 }).matrixExtentPt).toBe(216.12);
  });

  test('physical label bands and color bar dimensions compose without changing square matrix pitch', () => {
    const options = { rowCount:5, columnCount:4, matrixExtentPt:216, scaledFontSize:16,
      maxRowLabelWidth:60, maxColumnLabelWidth:80, showRowDendrogram:true, showColumnDendrogram:true };
    const baseline = hooks.resolveLogicalSceneLayout(options);
    const matrixAppearance = {rowLabels:'left',columnLabels:'bottom',columnRotation:'horizontal',
      colorBarWidthPx:24,colorBarGapPx:16,colorBarTickPx:0};
    const layout = hooks.resolveLogicalSceneLayout({...options,matrixAppearance});
    expect(layout.cellWidth).toBe(baseline.cellWidth);
    expect(layout.cellHeight).toBe(baseline.cellHeight);
    expect(layout.dataStartX).toBe(layout.matrixLeft+layout.labelColumnWidth);
    expect(layout.rightMatrixBand).toBe(layout.rowDendroWidth);
    expect(layout.scaleWidth).toBe(24);
    expect(layout.scalePadding).toBe(16);
    expect(layout.scaleTickLength).toBe(0);
    const scene = {...layout,matrixAppearance,rowCount:5};
    expect(hooks.resolveLabelPlacement(scene,'row',0)).toEqual({
      x:layout.dataStartX-layout.labelPaddingX,y:layout.dataStartY+layout.cellHeight/2,anchor:'end',rotation:0});
    expect(hooks.resolveLabelPlacement(scene,'column',0)).toEqual({
      x:layout.dataStartX+layout.cellWidth/2,y:layout.dataStartY+layout.heatmapHeight+layout.labelPaddingY,
      anchor:'middle',rotation:0,baseline:'text-before-edge'});
    expect(hooks.resolveLogicalSceneLayout({...options,matrixAppearance,drawableFrame:{width:160,height:200}})).toEqual(layout);
    expect(hooks.normalizeControls({matrixAppearance:{colorBarWidthPx:'',colorBarGapPx:'-1',colorBarTickPx:'0'}}).matrixAppearance)
      .toMatchObject({colorBarWidthPx:null,colorBarGapPx:null,colorBarTickPx:0,colorBarTickCount:null});
    expect(hooks.normalizeControls({matrixAppearance:{colorBarTickCount:'3'}}).matrixAppearance.colorBarTickCount).toBe(3);
    for(const invalid of ['',null,1,11,2.5,'many']){
      expect(hooks.normalizeControls({matrixAppearance:{colorBarTickCount:invalid}}).matrixAppearance.colorBarTickCount).toBeNull();
    }
  });

  test('hidden row labels remove only their rail and preserve automatic or explicit scale spacing', () => {
    const options = {
      rowCount: 218, columnCount: 3, cellSize: 60, scaledFontSize: 12,
      titleFontSize: 14, maxRowLabelWidth: 42, maxColumnLabelWidth: 36,
      drawableFrame: {width: 420, height: 320}
    };
    const visible = hooks.resolveHeavySceneLayout(options);
    const hidden = hooks.resolveHeavySceneLayout({
      ...options,
      matrixAppearance: {rowLabels: 'hidden'}
    });
    expect(hooks.normalizeControls({matrixAppearance: {rowLabels: 'hidden'}}).matrixAppearance.rowLabels)
      .toBe('hidden');
    expect(hidden.labelColumnWidth).toBe(0);
    expect(hidden.rightMatrixBand).toBe(0);
    expect(hidden.scaleGapDisplayPx).toBeGreaterThanOrEqual(20);
    expect(hooks.resolveHeavySceneLayout({
      ...options, matrixAppearance: {rowLabels: 'hidden', colorBarGapPx: 0}
    }).scaleGapDisplayPx).toBe(0);
    expect(hidden.rowLabelDisplayScale).toBe(1);
    expect(hidden.dataStartX).toBe(hidden.matrixLeft);
    expect(hidden.heatmapWidth).toBeGreaterThan(visible.heatmapWidth);

    const fixedMatrix = {...options, matrixExtentPt: 216, matrixAppearance: {rowLabels: 'hidden'}};
    const noTitle = hooks.resolveLogicalSceneLayout(fixedMatrix);
    const square = hooks.resolveLogicalSceneLayout({...fixedMatrix, matrixExtentPt:144,
      matrixAppearance:{squareFrame:true,rowLabels:'hidden'}});
    expect([square.heatmapWidth,square.heatmapHeight,square.cellWidth,square.cellHeight])
      .toEqual([192,192,64,192/218]);
    expect(noTitle.cellWidth).toBe(noTitle.cellHeight);
  });

  test('locked correlation reserves the displayed label extent without a width-boundary collapse', () => {
    let previousWidth = null;
    for(let labelWidth = 80; labelWidth <= 400; labelWidth += 16){
      const layout = hooks.resolveLogicalSceneLayout({
        rowCount: 3, columnCount: 3, cellSize: 60,
        scaledFontSize: 16, titleFontSize: 16, scaleFontSize: 14,
        maxRowLabelFontSize: 16, maxColumnLabelFontSize: 16,
        maxRowLabelWidth: labelWidth, maxColumnLabelWidth: labelWidth,
        showRowDendrogram: true, showColumnDendrogram: true,
        rendererAspectLocked: true,
        drawableFrame: { width: 330, height: 344 }
      });
      const scale = Math.min(330 / layout.totalWidth, 344 / layout.totalHeight);
      const displayedLabelWidth = labelWidth * layout.rowLabelDisplayScale;
      expect(layout.labelRowHeight * scale).toBeGreaterThanOrEqual(displayedLabelWidth);
      expect(layout.labelColumnWidth * scale).toBeGreaterThanOrEqual(displayedLabelWidth);
      expect(Math.abs(layout.scalePadding * scale - layout.scaleGapDisplayPx)).toBeLessThan(.1);
      expect(layout.matrixTop * scale).toBeGreaterThanOrEqual(51.99);
      const matrixWidth = layout.heatmapWidth * scale;
      if(previousWidth !== null){
        expect(matrixWidth).toBeLessThanOrEqual(previousWidth + .1);
      }
      previousWidth = matrixWidth;
    }
  });

  test('correlation legend title reflects the plotted metric', () => {
    const resolveTitle = hooks.resolveCorrelationLegendTitle;
    expect(resolveTitle).toBeTruthy();
    expect(resolveTitle('pearson')).toEqual({
      method: 'pearson',
      text: 'Pearson correlation',
      lines: ['Pearson', 'correlation']
    });
    expect(resolveTitle('spearman')).toEqual({
      method: 'spearman',
      text: 'Spearman correlation',
      lines: ['Spearman', 'correlation']
    });
  });

  test('render-runtime ownership clones cached models unless live retention is explicit', () => {
    const model = {
      type: 'values',
      rowLabels: ['R1'],
      cells: [[{ value: 1 }]]
    };
    const isolated = hooks.createRenderRuntime({ lastRenderModel: model });
    expect(isolated.lastRenderModel).toEqual(model);
    expect(isolated.lastRenderModel).not.toBe(model);
    expect(isolated.lastRenderModel.cells).not.toBe(model.cells);

    model.cells[0][0].value = 9;
    expect(isolated.lastRenderModel.cells[0][0].value).toBe(1);

    const retained = hooks.createRenderRuntime({ lastRenderModel: model }, { retainModel: true });
    expect(retained.lastRenderModel).toBe(model);
  });

  test.each([1e-200,1e200])('Heatmap coefficients and SD transforms preserve measurement scale %s',scale=>{
    const x=[1,2,3,4].map(v=>v*scale);
    for(const method of ['pearson','uncentered']){
      const entry=hooks.calculateCorrelationEntry(x,x,method);
      expect(entry.count).toBe(4);
      expect(entry.corr).toBe(1);
    }
    const data=[['Gene','A','B','C','D'],['keep',...x],['constant',scale,scale,scale,scale]];
    const raw=hooks.parseHeatmapInputData(data);
    const processed=hooks.prepareProcessedDataFromRaw(raw,{filters:{sdEnabled:true,sdThreshold:scale},adjust:{normalizeRows:true}});
    expect(processed.ok).toBe(true);
    expect(processed.matrix).toHaveLength(1);
    expect(processed.rowLabels).toEqual(['keep']);
    const expected=[-1.5,-0.5,0.5,1.5].map(v=>v/Math.sqrt(5/3));
    processed.matrix[0].forEach((v,i)=>expect(v).toBeCloseTo(expected[i],12));
    expect(raw.matrix[0]).toEqual(x);
  });
  test('Spearman coefficient uses only pairwise complete observations',()=>{
    const entry=hooks.calculateCorrelationEntry([1,2,3,4,NaN],[1,NaN,2,3,4],'spearman');
    expect(entry.count).toBe(3);
    expect(entry.corr).toBe(1);
  });

  test('declared result roles preserve numeric titles and entirely missing axes',()=>{
    const data=[['Condition','1','2','3'],['1',0,null,'1,5'],['2',null,null,null],['3',4,null,2]];
    const raw=hooks.parseHeatmapInputData(data,{rowLabels:true,preserveEmptyAxes:true});
    expect(raw.rowLabels).toEqual(['1','2','3']);
    expect(raw.columnLabels).toEqual(['1','2','3']);
    expect(raw.matrix).toEqual([[0,NaN,1.5],[NaN,NaN,NaN],[4,NaN,2]]);
    expect(raw.columnMeta.map(item=>item.originalIndex)).toEqual([1,2,3]);
    const processed=hooks.prepareProcessedDataFromRaw(raw,{adjust:{logTransform:true,logPlusOne:true}});
    expect(processed.ok).toBe(true);
    expect(processed.rowLabels).toEqual(raw.rowLabels);
    expect(processed.columnLabels).toEqual(raw.columnLabels);
    expect(processed.matrix).toEqual([[0,NaN,Math.log(2.5)/Math.log(2)],[NaN,NaN,NaN],[Math.log(5)/Math.log(2),NaN,Math.log(3)/Math.log(2)]]);
    expect(raw.matrix[0][2]).toBe(1.5);
    const empty=hooks.prepareProcessedDataFromRaw(hooks.parseHeatmapInputData([['Row','A'],['1',null]],{rowLabels:true,preserveEmptyAxes:true}),{});
    expect(empty.ok).toBe(true);
    expect(empty.matrix).toEqual([[NaN]]);
    expect(empty.stats.finiteCount).toBe(0);
  });

  test('untyped input retains inference and pruning with physical column identities',()=>{
    const raw=hooks.parseHeatmapInputData([['Gene','A','Empty','B'],['x',1,null,2],['empty',null,null,null],['y',3,null,4]]);
    expect(raw.rowLabels).toEqual(['x','y']);
    expect(raw.rowMeta.map(item=>item.originalIndex)).toEqual([0,2]);
    expect(raw.columnMeta.map(item=>item.originalIndex)).toEqual([1,3]);
    expect(raw.removedEmptyColumns).toBe(1);
    expect(hooks.parseHeatmapInputData([['1','2'],['3','4']]).matrix).toEqual([[3,4]]);
    expect(hooks.parseHeatmapInputData([['Gene','A'],['x',null]])).toBeNull();
  });

});
