const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box bar negative-value geometry', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    hooks = window.Components?.box?.__testHooks;
  });

  test.each([1, 2, 4])('ordinary interleaved layout retains exact legacy slots for %i visible groups', count => {
    const groups = Array.from({length:count}, (_, index) => index * 2);
    const input = {plotSpan: 330, marginStart: 17, axisCount: 4, datasetSpacing: 0.8,
      usesGroupedSpacing: true, activeGroupIndices: groups};
    const plan = hooks.planBoxCategoricalLayout(input);
    const span = 330 * 0.8;
    const pitch = span / (3 + 2 * (2 / 3));
    const local = count > 1 ? (pitch - pitch * 0.25) / count : pitch;
    const expectedTicks = Array.from({length:4}, (_, index) => 17 + pitch * (2 / 3) + index * pitch);
    expect(plan.plotUsed).toBe(span);
    expect(plan.plotEnd).toBe(17 + span);
    expect(plan.bandSize).toBe(pitch);
    expect(plan.resolveLocalBandSize()).toBe(local);
    expect(plan.tickCenters).toEqual(expectedTicks);
    const reversed = hooks.planBoxCategoricalLayout({...input, bottomUp:true});
    for(let categoryIndex = 0; categoryIndex < 4; categoryIndex++){
      for(const [slot, groupIndex] of groups.entries()){
        const trace = {categoryIndex, groupIndex};
        const expected = expectedTicks[categoryIndex] + (slot - (count - 1) / 2) * local;
        expect(plan.resolveCenter(trace)).toBe(expected);
        expect(reversed.resolveCenter(trace)).toBe(17 + plan.plotEnd - expected);
      }
    }
    expect(reversed.tickCenters).toEqual(expectedTicks.map(center => 17 + plan.plotEnd - center));
  });

  test('separated layout retains its exact legacy group gaps, edge inset and local band', () => {
    const units = hooks.computeSeparatedCategoryUnits([0, 0, 2, 2, 4, 4]);
    const input = {plotSpan: 240, marginStart: 19, axisCount:6, datasetSpacing:1, separatedCategoryUnits:units};
    const plan = hooks.planBoxCategoricalLayout(input);
    const expected = [0,1,2.5,3.5,5,6].map(center => 19 + (center + 2 / 3) * (240 / (6 + 4 / 3)));
    expected.forEach((center,index) => {
      expect(plan.tickCenters[index]).toBeCloseTo(center, 12);
      expect(plan.resolveCenter({categoryIndex:index})).toBe(plan.tickCenters[index]);
    });
    expect(plan.resolveLocalBandSize()).toBeCloseTo(240 / (6 + 4 / 3), 12);
    expect(plan.plotEnd).toBe(259);
    const reversed = hooks.planBoxCategoricalLayout({...input, bottomUp:true});
    expect(reversed.tickCenters).toEqual(plan.tickCenters.map(center => 19 + 259 - center));
  });

  test('single, superimposed and one-active-group layouts retain identical categorical positions', () => {
    const input = {plotSpan: 240, marginStart: 19, axisCount:3, datasetSpacing:1};
    const single = hooks.planBoxCategoricalLayout(input);
    const grouped = hooks.planBoxCategoricalLayout({...input, usesGroupedSpacing:true, activeGroupIndices:[7]});
    expect(grouped.tickCenters).toEqual(single.tickCenters);
    expect(grouped.resolveLocalBandSize()).toBe(single.resolveLocalBandSize());
    for(let categoryIndex=0; categoryIndex<3; categoryIndex++){
      expect(grouped.resolveCenter({categoryIndex,groupIndex:7})).toBe(single.resolveCenter({categoryIndex}));
    }
    const narrower=hooks.planBoxCategoricalLayout({...input, datasetSpacing:.5});
    expect(narrower.plotUsed).toBe(120);
    expect(narrower.resolveLocalBandSize()).toBe(single.resolveLocalBandSize()/2);
    expect(single.plotUsed).toBe(240);
  });

  test('interleaved spacing ratios redistribute slots inside the same painted rail', () => {
    const input={plotSpan: 300, marginStart:17, axisCount:4, datasetSpacing:.8,
      usesGroupedSpacing:true, activeGroupIndices:[0,2,4,6]};
    const spacing={betweenClusters:5/3,endInset:.7};
    const plan=hooks.planBoxCategoricalLayout({...input,groupSpacing:spacing});
    const pitch=plan.resolveLocalBandSize();
    const centers=Array.from({length:4},(_,categoryIndex)=>input.activeGroupIndices.map(groupIndex=>plan.resolveCenter({categoryIndex,groupIndex})));
    expect(plan.plotUsed).toBe(240);
    expect(plan.plotEnd).toBe(257);
    expect((centers[0][0]-17)/pitch).toBeCloseTo(.7,12);
    expect((257-centers[3][3])/pitch).toBeCloseTo(.7,12);
    expect((centers[1][0]-centers[0][3])/pitch).toBeCloseTo(5/3,12);
    expect((centers[0][1]-centers[0][0])/pitch).toBeCloseTo(1,12);
    expect(plan.tickCenters[0]).toBeCloseTo((centers[0][0]+centers[0][3])/2,12);
    const reversed=hooks.planBoxCategoricalLayout({...input,groupSpacing:spacing,bottomUp:true});
    expect(reversed.tickCenters).toEqual(plan.tickCenters.map(x=>17+257-x));
    const auto=hooks.planBoxCategoricalLayout(input);
    const one=hooks.planBoxCategoricalLayout({...input,activeGroupIndices:[4],groupSpacing:spacing});
    expect(one.tickCenters).toEqual(auto.tickCenters);
    expect(hooks.normalizeBoxGroupSpacing({betweenClusters:0,endInset:-1})).toBeNull();
    expect(hooks.normalizeBoxGroupSpacing({betweenClusters:2})).toEqual({version:2,additionalGapPercent:150,edgeGapPercent:null});
  });

  test('partial spacing overrides preserve the other automatic ratio, including zero allocation', () => {
    const input={plotSpan: 320,marginStart:11,axisCount:3,datasetSpacing:1,usesGroupedSpacing:true,activeGroupIndices:[0,1,2]};
    const first=p=>p.resolveCenter({categoryIndex:0,groupIndex:0});
    const between=p=>(p.resolveCenter({categoryIndex:1,groupIndex:0})-p.resolveCenter({categoryIndex:0,groupIndex:2}))/p.resolveLocalBandSize();
    const auto=hooks.planBoxCategoricalLayout(input);
    const gap=hooks.planBoxCategoricalLayout({...input,groupSpacing:{betweenClusters:2}});
    const edge=hooks.planBoxCategoricalLayout({...input,groupSpacing:{endInset:.8}});
    expect((first(gap)-11)/gap.resolveLocalBandSize()).toBeCloseTo((first(auto)-11)/auto.resolveLocalBandSize(),12);
    expect(between(edge)).toBeCloseTo(between(auto),12);
    const zero=hooks.planBoxCategoricalLayout({...input,plotSpan:0,groupSpacing:{endInset:.8}});
    expect(zero.plotUsed).toBe(0);
    expect(zero.tickCenters).toEqual([11,11,11]);
    expect(zero.resolveLocalBandSize()).toBe(0);
  });

  test.each([0,25,50,100,200])('legacy adjacent gap %i%% migrates without changing original slots or rails', gap => {
    const input={plotSpan:300,marginStart:17,axisCount:3,datasetSpacing:.8,
      usesGroupedSpacing:true,activeGroupIndices:[0,2],groupSpacing:{betweenClusters:1.75,endInset:.8}};
    const original=hooks.planBoxCategoricalLayout(input);
    const plan=hooks.planBoxCategoricalLayout({...input,groupSpacing:{...input.groupSpacing,adjacentGapPercent:gap}});
    const pitch=plan.resolveLocalBandSize();
    const body=hooks.resolveBoxCategoricalBodySpan(plan.resolveBodyBandSize(),'none');
    expect((pitch-body)/body*100).toBeCloseTo(gap,10);
    plan.tickCenters.forEach((value,i)=>expect(value).toBeCloseTo(original.tickCenters[i],10));
    expect(plan.plotEnd).toBe(original.plotEnd);
    expect(pitch).toBeCloseTo(original.resolveLocalBandSize(),10);
    expect(plan.resolveCenter({categoryIndex:1,groupIndex:2})).toBeCloseTo(original.resolveCenter({categoryIndex:1,groupIndex:2}),10);
    expect(hooks.resolveBoxBodyBandForPresentation(plan,'strip','overlay')).toBe(pitch);
    expect(hooks.resolveBoxBodyBandForPresentation(plan,'box','overlay')).toBe(plan.resolveBodyBandSize());
    expect(hooks.resolveBoxBodyBandForPresentation(plan,'violin','side')).toBeLessThanOrEqual(pitch);
    expect(hooks.resolveBoxCategoricalBodySpan(hooks.resolveBoxBodyBandForPresentation(plan,'box','side'),'side')).toBeLessThan(pitch);
  });

  test('adjacent gap normalization preserves legacy defaults and dormant single/separated layouts', () => {
    expect(hooks.normalizeBoxGroupSpacing({adjacentGapPercent:50})).toBeNull();
    expect(hooks.normalizeBoxGroupSpacing({adjacentGapPercent:0})).toEqual({version:2,additionalGapPercent:null,edgeGapPercent:null,adjacentGapPercent:0,autoGapBasisPercent:0});
    expect(hooks.normalizeBoxGroupSpacing({adjacentGapPercent:-1})).toBeNull();
    expect(hooks.normalizeBoxGroupSpacing({adjacentGapPercent:10001})).toBeNull();
    expect(hooks.normalizeBoxGroupSpacing({betweenClusters:2,adjacentGapPercent:50})).toEqual({version:2,additionalGapPercent:150,edgeGapPercent:null});
    const input={plotSpan:240,marginStart:17,axisCount:3,datasetSpacing:1,groupSpacing:{adjacentGapPercent:0}};
    for(const extra of [{usesGroupedSpacing:true,activeGroupIndices:[2]},{separatedCategoryUnits:hooks.computeSeparatedCategoryUnits([0,0,2])}]){
      const plan=hooks.planBoxCategoricalLayout({...input,...extra});
      expect(plan.resolveBodyBandSize()).toBe(plan.resolveLocalBandSize());
    }
    const zero=hooks.planBoxCategoricalLayout({...input,plotSpan:0,usesGroupedSpacing:true,activeGroupIndices:[0,2]});
    expect(zero.resolveBodyBandSize()).toBe(0);
  });

  test.each([0,25,50,100,200])('canonical %i%% gap uses independent body-relative dimensions',gap=>{
    const input={plotSpan:192,marginStart:17,axisCount:3,datasetSpacing:1,usesGroupedSpacing:true,activeGroupIndices:[0,2]};
    const spacing={version:2,adjacentGapPercent:gap,additionalGapPercent:100,edgeGapPercent:50};
    const plan=hooks.planBoxCategoricalLayout({...input,groupSpacing:spacing});
    const w=hooks.resolveBoxCategoricalBodySpan(plan.resolveBodyBandSize(),'none');
    const expected=192/(6+5*gap/100+2+1);
    expect(w).toBeCloseTo(expected,10);
    const centers=[0,1,2].flatMap(categoryIndex=>[0,2].map(groupIndex=>plan.resolveCenter({categoryIndex,groupIndex})));
    expect((centers[1]-centers[0]-w)/w*100).toBeCloseTo(gap,9);
    expect((centers[2]-centers[1]-(centers[1]-centers[0]))/w*100).toBeCloseTo(100,9);
    expect((centers[0]-17-w/2)/w*100).toBeCloseTo(50,9);
    expect((209-centers[5]-w/2)/w*100).toBeCloseTo(50,9);
    expect(plan.plotEnd).toBe(209);
    const reversed=hooks.planBoxCategoricalLayout({...input,groupSpacing:spacing,bottomUp:true});
    centers.forEach((x,i)=>expect(reversed.resolveCenter({categoryIndex:Math.floor(i/2),groupIndex:[0,2][i%2]})).toBeCloseTo(226-x,10));
  });

  test('legacy automatic gaps retain their archived basis and adapt to the active group count',()=>{
    const migrate=hooks.normalizeBoxGroupSpacing;
    const legacy={adjacentGapPercent:100};
    const canonical=migrate(legacy);
    expect(canonical).toEqual({version:2,additionalGapPercent:null,edgeGapPercent:null,adjacentGapPercent:100,autoGapBasisPercent:100});
    expect(migrate(canonical)).toEqual(canonical);
    expect(migrate({version:2,adjacentGapPercent:50})).toBeNull();
    expect(migrate({betweenClusters:1.75,endInset:.8,adjacentGapPercent:0})).toEqual({version:2,additionalGapPercent:75,edgeGapPercent:30,adjacentGapPercent:0});
    for(const n of [2,3,7]){
      const input={plotSpan:226,marginStart:17,axisCount:3,datasetSpacing:1,usesGroupedSpacing:true,activeGroupIndices:Array.from({length:n},(_,i)=>i)};
      const old=hooks.planBoxCategoricalLayout(input);
      const restored=hooks.planBoxCategoricalLayout({...input,groupSpacing:canonical});
      expect(restored.tickCenters).toEqual(old.tickCenters);
      expect(restored.resolveLocalBandSize()).toBe(old.resolveLocalBandSize());
      const edited=hooks.planBoxCategoricalLayout({...input,groupSpacing:{...canonical,adjacentGapPercent:0}});
      const w=hooks.resolveBoxCategoricalBodySpan(edited.resolveBodyBandSize(),'none');
      const first=edited.resolveCenter({categoryIndex:0,groupIndex:0});
      const last=edited.resolveCenter({categoryIndex:0,groupIndex:n-1});
      const next=edited.resolveCenter({categoryIndex:1,groupIndex:0});
      expect((next-last-w)/w).toBeCloseTo(n*2/3,10);
      expect((first-17-w/2)/w).toBeCloseTo((.5+7*n/18)*2-.5,10);
      expect(edited.tickCenters).not.toEqual(old.tickCenters);
    }
    const max=migrate({betweenClusters:100,endInset:100,adjacentGapPercent:10000});
    expect(migrate(max)).toEqual(max);
  });

  test('one-sided error bars extend away from zero', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveDisplayedBarErrorInterval).toBe('function');

    expect(hooks.resolveDisplayedBarErrorInterval(4, 3, 5, 'upper')).toEqual({
      startValue: 4,
      endValue: 5,
      showStartCap: false
    });
    expect(hooks.resolveDisplayedBarErrorInterval(-4, -5, -3, 'upper')).toEqual({
      startValue: -4,
      endValue: -5,
      showStartCap: false
    });
  });

  test('linear axes crossing zero render the shared dotted reference line for bars', () => {
    expect(typeof hooks.shouldRenderBoxZeroReferenceLine).toBe('function');
    expect(hooks.shouldRenderBoxZeroReferenceLine(false, { min: -15, max: 20 })).toBe(true);
    expect(hooks.shouldRenderBoxZeroReferenceLine(false, { min: 0, max: 20 })).toBe(false);
    expect(hooks.shouldRenderBoxZeroReferenceLine(false, { min: -15, max: 0 })).toBe(false);
    expect(hooks.shouldRenderBoxZeroReferenceLine(true, { min: -15, max: 20 })).toBe(false);
  });

  test('two-sided error bars retain the full ordered interval', () => {
    expect(hooks.resolveDisplayedBarErrorInterval(-4, -5, -3, 'both')).toEqual({
      startValue: -5,
      endValue: -3,
      showStartCap: true
    });
  });
});
