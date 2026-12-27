describe('chartStyle legend viewport', () => {
  function setLegendContentBounds(legend, { x = 0, y = 0, width, height }) {
    Object.assign(legend.dataset, {
      legendContentX: String(x),
      legendContentY: String(y),
      legendContentWidth: String(width),
      legendContentHeight: String(height)
    });
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/graphPresentationToolbar.js');
  });

  test('figure dimension editors keep automatic, zero and physical units distinct', () => {
    const {dimensionField} = window.Shared.chartStyle;
    const input = document.createElement('input');
    dimensionField.configure(input,{unit:'pt',min:1});
    expect(input.title).toContain('72 pt per inch');
    expect(dimensionField.read(input)).toEqual({valid:true,value:null});
    input.value='216.125';
    expect(dimensionField.read(input)).toEqual({valid:true,value:216.125});
    input.value='1.79e308';
    expect(dimensionField.read(input).valid).toBe(false);
    dimensionField.configure(input,{unit:'axis',min:0,positive:true});
    input.value='0';
    expect(dimensionField.read(input).valid).toBe(false);
    dimensionField.configure(input,{unit:'px',min:0});
    expect(dimensionField.read(input)).toEqual({valid:true,value:0});
    expect(input.title).toContain('96 px per inch');
    dimensionField.configure(input,{unit:'bodyPercent',min:0,max:1010000});
    input.value='1010000';
    expect(dimensionField.read(input)).toEqual({valid:true,value:1010000});
    input.value='1010001';
    expect(dimensionField.read(input).valid).toBe(false);
  });

  test('ordinary dimension guidance distinguishes transport limits without clipping imported values',()=>{
    const {dimensionField}=window.Shared.chartStyle;
    const input=document.createElement('input');
    dimensionField.configure(input,{unit:'bodyPercent',min:0,max:1010000,transportRange:true,typical:'100% is one dataset width'});
    expect(input.title).toContain('Representable range (including imported values)');
    expect(input.title).toContain('Typical editing: 100% is one dataset width');
    input.value='1010000';
    expect(dimensionField.read(input)).toEqual({valid:true,value:1010000});
  });

  test('effective geometry remains a projection, not an authored override or a rounded step base',()=>{
    const {dimensionField}=window.Shared.chartStyle;
    const input=document.body.appendChild(document.createElement('input'));
    dimensionField.configure(input,{unit:'pt',min:1});
    dimensionField.project(input,{authored:null,effective:216.125});
    expect(input.value).toBe('');
    expect(input.placeholder).toMatch(/^Auto/);
    expect(input.title).toContain('216.125');
    expect(dimensionField.stepBase(input)).toBe(216.125);
    input.focus();input.value='216.375';
    dimensionField.refreshEffective(input,250);
    expect(input.value).toBe('216.375');
    expect(dimensionField.read(input).value).toBe(216.375);
    dimensionField.restore(input);
    expect(input.value).toBe('');
    expect(dimensionField.stepBase(input)).toBe(250);
    dimensionField.project(input,{authored:250,effective:250});
    expect(input.value).toBe('250');
    expect(dimensionField.read(input).value).toBe(250);
    dimensionField.project(input,{mode:'Inherited',effective:12.125});
    const mirror=document.createElement('input');
    expect(dimensionField.mirror(mirror,input)).toBe(true);
    expect(mirror.value).toBe('');
    expect(mirror.placeholder).toMatch(/^Inherit/);
    expect(dimensionField.stepBase(mirror)).toBe(12.125);
  });

  test('hidden occurrence typography is editable by identity and unresolved rows cannot write',()=>{
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/datasetPresentation.js');
    const {graphPresentationToolbar,datasetPresentation}=window.Shared;
    const id=datasetPresentation.legendOccurrences.key({datasetId:JSON.stringify(['xy-source-dataset-v1','source','raw',[2]])});
    const host=document.body.appendChild(document.createElement('div'));
    const entries=[{label:'Same',occurrenceId:id},{label:'Same',occurrenceId:null}];
    const change=jest.fn(), refresh=jest.fn();
    graphPresentationToolbar.projectLegendOccurrenceControls(host,entries,{[id]:'absent'},null,()=>{},null,{
      read:()=>({fontSize:12,fontWeight:'bold'}),change,refresh});
    const sizes=host.querySelectorAll('[data-legend-font-field="fontSize"]');
    expect(sizes[0].value).toBe('12');
    expect(sizes[1].disabled).toBe(true);
    sizes[0].value='16.5'; sizes[0].dispatchEvent(new Event('change',{bubbles:true}));
    expect(change).toHaveBeenCalledWith(id,'fontSize',16.5);
    sizes[1].dispatchEvent(new Event('change',{bubbles:true}));
    expect(change).toHaveBeenCalledTimes(1);
    sizes[0].value='-1';sizes[0].dispatchEvent(new Event('change',{bubbles:true}));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test('renders both triangle directions in shared legends', () => {
    const layout = window.Shared.chartStyle.computeLegendLayout({ entries: [
      { label: 'Up', shape: 'triangle-up', fill: '#00c000' },
      { label: 'Down', shape: 'triangle-down', fill: '#ff8000' }
    ], fontSize: 12 });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const group = layout.renderer.draw(svg, { x: 0, y: 0 });
    const paths = Array.from(group.querySelectorAll('path'));
    expect(paths).toHaveLength(2);
    const vertices = paths.map(node => node.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number));
    expect(vertices[0][1]).toBeLessThan(vertices[0][3]);
    expect(vertices[1][1]).toBeGreaterThan(vertices[1][3]);
    expect(paths.map(node => node.getAttribute('fill'))).toEqual(['#00c000', '#ff8000']);
  });

  test('hidden occurrences retain their geometry, absent occurrences omit slots, and unresolved entries retain legacy paint', () => {
    const { chartStyle } = window.Shared;
    const entries = ['A','B','C'].map(label=>({label,fill:'#336699'}));
    const draw = entries => {
      const layout = chartStyle.computeLegendLayout({entries,fontSize:12});
      const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
      const group = layout.renderer.draw(svg,{x:0,y:0});
      return {layout,rows:group ? [...group.querySelectorAll(':scope > text')].map(node=>({text:node.textContent,y:node.getAttribute('y'),index:node.dataset.legendFontIndex})) : []};
    };
    const baseline = draw(entries);
    const hidden = draw(entries.map((entry,i)=>({...entry,membership:i===1?'hidden':'visible'})));
    expect(hidden.rows).toEqual([baseline.rows[0],baseline.rows[2]]);
    expect(hidden.layout.renderer.width).toBe(baseline.layout.renderer.width);
    expect(hidden.layout.renderer.height).toBe(baseline.layout.renderer.height);
    const absent = draw(entries.map((entry,i)=>({...entry,membership:i===1?'absent':'unresolved'})));
    expect(absent.rows).toEqual([baseline.rows[0],{...baseline.rows[2],y:baseline.rows[1].y}]);
    const none = draw(entries.map(entry=>({...entry,membership:'hidden'})));
    expect(none.rows).toEqual([]);
    expect(none.layout.renderer.visibleEntryCount).toBe(0);
    expect(none.layout.legendWidthForMargin).toBe(0);
  });

  test('ordinary membership controls keep their identity on state updates and refuse unresolved occurrences',()=>{
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/datasetPresentation.js');
    const {graphPresentationToolbar,datasetPresentation}=window.Shared;
    const id=datasetPresentation.legendOccurrences.key({datasetId:JSON.stringify(['xy-source-dataset-v1','source','raw',[2]])});
    const host=document.createElement('div');
    document.body.append(host);
    const entries=[{label:'Same',occurrenceId:id},{label:'Same',occurrenceId:null}];
    const change=jest.fn();
    graphPresentationToolbar.projectLegendOccurrenceControls(host,entries,null,null,change);
    const [first,second]=host.querySelectorAll('select');
    expect(second.disabled).toBe(true);
    expect(second.value).toBe('unresolved');
    first.value='hidden';
    first.dispatchEvent(new Event('change',{bubbles:true}));
    expect(change).toHaveBeenCalledWith(id,'hidden');
    graphPresentationToolbar.projectLegendOccurrenceControls(host,entries,{[id]:'hidden'},null,change);
    expect(host.querySelector('select')).toBe(first);
    expect(first.value).toBe('hidden');
    second.dispatchEvent(new Event('change',{bubbles:true}));
    expect(change).toHaveBeenCalledTimes(1);
  });

  test('physical legend samples use the plotted radii and reserve their painted bounds independently of line length', () => {
    const { chartStyle } = window.Shared;
    const entries = [2.88, 14].map((radius, index) => ({
      label: `Series ${index}`, fill: '#2468ac',
      swatch: { type: 'line-marker', line: { visible: true, strokeWidth: 1 },
        marker: { shape: 'circle', radius, strokeWidth: 2 } }
    }));
    const renderer = chartStyle.computeLegendLayout({ entries, fontSize: 12,
      legendLayout: { matchMarkers: true, sampleWidthPx: 20.48, sampleGapPx: 11.52, rowGapPx: 4 } }).renderer;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const group = renderer.draw(svg, { x: 0, y: 0 });
    const markers = [...group.querySelectorAll('[data-legend-marker]')];
    const lines = [...group.querySelectorAll('[data-legend-line]')];
    expect(markers.map(marker => Number(marker.getAttribute('r')))).toEqual([2.88, 14]);
    expect(lines).toHaveLength(2);
    for(const line of lines) expect(Number(line.getAttribute('x2')) - Number(line.getAttribute('x1'))).toBeCloseTo(20.48, 10);
    expect(renderer.swatchWidth).toBe(30);
    expect(renderer.rowHeight).toBe(34);
    expect(Number(group.querySelector('text').getAttribute('x'))).toBeCloseTo(41.52);
    const legacy = chartStyle.computeLegendLayout({ entries, fontSize: 12 }).renderer;
    const oldGroup = legacy.draw(svg, { x: 0, y: 0 });
    expect([...oldGroup.querySelectorAll('[data-legend-marker]')].map(marker => Number(marker.getAttribute('r'))))
      .toEqual([2.94, 2.94]);
  });

  test('physical row pitch is independent of marker size until painted content needs more space',()=>{
    const {chartStyle}=window.Shared;
    const render=radii=>chartStyle.computeLegendLayout({fontSize:12,entries:radii.map((radius,i)=>({label:String(i),
      swatch:{type:'line-marker',line:{visible:true,strokeWidth:1},marker:{shape:'circle',radius,strokeWidth:0.5}}})),
      legendLayout:{matchMarkers:true,sampleWidthPx:20.48,sampleGapPx:11.52,rowPitchPx:25.6}}).renderer;
    for(const radii of [[2.88,2.88,2.88],[9.6,9.6,9.6],[2.88,5.76,9.6]]){
      const renderer=render(radii);
      expect(renderer.rowHeight).toBeCloseTo(25.6,8);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      const group=renderer.draw(svg,{x:0,y:0});
      const ys=[...group.querySelectorAll('[data-legend-line]')].map(node=>Number(node.getAttribute('y1')));
      expect(ys).toHaveLength(3);
      expect(ys[1]-ys[0]).toBeCloseTo(25.6,8);
      expect(ys[2]-ys[1]).toBeCloseTo(25.6,8);
    }
    expect(render([2.88,16,9.6]).rowHeight).toBeGreaterThanOrEqual(32.5);
    expect(chartStyle.normalizeLegendLayout({rowGapPx:4,rowPitchPx:25.6})).toEqual({rowPitchPx:25.6});
    expect(chartStyle.normalizeLegendLayout({rowGapPx:4})).toEqual({rowGapPx:4});
  });

  test.each([['star',9],['asterisk',23]])('renders the %s marker in shared legends', (shape,lines) => {
    const layout = window.Shared.chartStyle.computeLegendLayout({ entries: [
      { label: 'Native star', swatch: { type: 'line-marker', line: { visible: false },
        marker: { shape, fill: '#2468ac', stroke: '#123456', strokeWidth: 1 } } }
    ], fontSize: 12 });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const group = layout.renderer.draw(svg, { x: 0, y: 0 });
    const star = group.querySelector('path');
    expect(star).not.toBeNull();
    expect(star.getAttribute('d').match(/L/g)).toHaveLength(lines);
    expect(star.getAttribute('fill')).toBe('#2468ac');
  });

  test.each([['circle-dot',4,0],['square-dot',2,0],['circle-cross',2,2]])(
    'keeps the outline and inner mark of %s', (shape,arcs,lines) => {
      const { chartStyle, symbolGeometry } = window.Shared;
      const layout = chartStyle.computeLegendLayout({ entries: [
        { label: shape, shape, fill: 'none', stroke: '#123456', strokeWidth: 1 }
      ], fontSize: 12 });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const path = layout.renderer.draw(svg, { x: 0, y: 0 }).querySelector('path').getAttribute('d');
      expect(path.match(/A/g)).toHaveLength(arcs);
      expect(path.match(/L/g) || []).toHaveLength(lines);
      const ctx = { moveTo: jest.fn(), arc: jest.fn(), lineTo: jest.fn(), rect: jest.fn(), closePath: jest.fn() };
      symbolGeometry.appendCenteredShape(ctx,shape,10,10,6);
      expect(ctx.arc).toHaveBeenCalledTimes(arcs/2);
      expect(ctx.lineTo).toHaveBeenCalledTimes(lines);
      expect(ctx.rect).toHaveBeenCalledTimes(shape === 'square-dot' ? 1 : 0);
    });

  test('adds legend width outside the canonical plot viewport', () => {
    const { chartStyle } = window.Shared;
    const hidden = chartStyle.computeLegendViewport({
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 0
    });
    const visible = chartStyle.computeLegendViewport({
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 180
    });
    const hiddenMargin = chartStyle.computeBaseMargins({ fontSize: 12, legendWidth: hidden.legendWidth });
    const visibleMargin = chartStyle.computeBaseMargins({ fontSize: 12, legendWidth: visible.legendWidth });

    expect(hidden.width).toBe(640);
    expect(visible.width).toBe(820);
    expect(visible.baseWidth).toBe(hidden.baseWidth);
    expect(visible.height).toBe(hidden.height);
    expect(visible.width - visibleMargin.left - visibleMargin.right)
      .toBe(hidden.width - hiddenMargin.left - hiddenMargin.right);
  });

  test('longer legend labels increase the renderer width', () => {
    const { chartStyle } = window.Shared;
    const short = chartStyle.computeLegendLayout({
      entries: [{ label: 'Control', fill: '#06c' }],
      fontSize: 12
    });
    const long = chartStyle.computeLegendLayout({
      entries: [{ label: 'Control group with a much longer name', fill: '#06c' }],
      fontSize: 12
    });

    expect(long.renderer.width).toBeGreaterThan(short.renderer.width);
    expect(long.legendWidthForMargin).toBeGreaterThan(short.legendWidthForMargin);
    const shortViewport = chartStyle.computeGraphContentViewport({
      baseWidth: 320, baseHeight: 200, legendWidth: short.legendWidthForMargin
    });
    const longViewport = chartStyle.computeGraphContentViewport({
      baseWidth: 320, baseHeight: 200, legendWidth: long.legendWidthForMargin
    });
    expect(longViewport.rightWidth).toBeGreaterThan(shortViewport.rightWidth);
  });

  test('explicit legend wrapping uses owner typography and preserves full labels and authored breaks', () => {
    const { chartStyle } = window.Shared;
    const measure = jest.spyOn(chartStyle,'measureText').mockImplementation((text,font) =>
      String(text).length * (font.includes('20px') ? 10 : 5));
    const entries = [{label:'Mean reaction time\nSecond line',key:'group:0'},
      {label:'Indivisible',key:'group:1'}];
    const options = {entries,fontSize:12,fontStyles:{__legend__:{fontSize:'20px',fontFamily:'Georgia',fontWeight:'bold'}},
      legendLayout:{labelWidthPx:90,lineSpacingPx:24,rowGapPx:5}};
    const renderer = chartStyle.computeLegendLayout(options).renderer;
    expect(renderer.fontSize).toBe(20);
    expect(renderer.entries[0].label).toBe(entries[0].label);
    expect(renderer.entries[0].labelLines).toEqual(['Mean','reaction','time','Second','line']);
    expect(renderer.entries[1].labelLines).toEqual(['Indivisible']);
    expect(renderer.labelLineSpacing).toBe(24);
    expect(renderer.rowHeight).toBe(121);
    expect(measure.mock.calls.some(([,font])=>font==='normal bold 20px Georgia')).toBe(true);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const group=renderer.draw(svg,{x:0,y:0});
    const label=group.querySelector('text');
    expect(label.getAttribute('aria-label')).toBe('Mean reaction time Second line');
    expect([...label.querySelectorAll('tspan')].map(node=>node.getAttribute('dy'))).toEqual(['0','24','24','24','24']);
    expect(entries[0].label).toBe('Mean reaction time\nSecond line');
    const legacy=chartStyle.computeLegendLayout({...options,legendLayout:null}).renderer;
    expect(legacy.fontSize).toBe(12);
    expect(legacy.entries[0].labelLines).toEqual(['Mean reaction time','Second line']);
    expect(chartStyle.normalizeLegendLayout({labelWidthPx:0,lineSpacingPx:''})).toBeNull();
    expect(chartStyle.normalizeLegendLayout({labelWidthPx:'90',lineSpacingPx:'24'})).toEqual({labelWidthPx:90,lineSpacingPx:24});
    measure.mockRestore();
  });

  test('explicit legend layout uses selection font before collection and graph fonts', () => {
    const { chartStyle } = window.Shared;
    const measure = jest.spyOn(chartStyle, 'measureText').mockImplementation((text, font) =>
      String(text).length * (font.includes('30px') ? 10 : 5));
    const options = {
      entries: [{ label: 'Alpha beta gamma' }, { label: 'Alpha beta gamma' }],
      fontSize: 12,
      fontStyles: {
        __graph__: { fontSize: '10px', fontFamily: 'Arial' },
        __legend__: { fontSize: '15px' },
        'legend-0': { fontSize: '30px', fontFamily: 'Georgia', fontWeight: 'bold' }
      },
      legendLayout: { labelWidthPx: 110, rowGapPx: 5 }
    };
    const renderer = chartStyle.computeLegendLayout(options).renderer;
    expect(renderer.entries.map(entry => entry.labelLines)).toEqual([
      ['Alpha beta', 'gamma'], ['Alpha beta gamma']
    ]);
    expect(renderer.entries.map(entry => entry.labelLineSpacing)).toEqual([36, 18]);
    expect(renderer.rowHeight).toBe(71);
    expect(measure.mock.calls.some(([,font]) => font === 'normal bold 30px Georgia')).toBe(true);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const group = renderer.draw(svg, { x: 0, y: 0 });
    expect([...group.querySelectorAll('text:first-of-type tspan')].map(node => node.getAttribute('dy')))
      .toEqual(['0', '36']);
    const legacy = chartStyle.computeLegendLayout({ ...options, legendLayout: null }).renderer;
    expect(legacy.entries.map(entry => entry.labelLines)).toEqual([
      ['Alpha beta gamma'], ['Alpha beta gamma']
    ]);
    expect(legacy.rowHeight).toBe(16);
    measure.mockRestore();
  });

  test('wrapped rich text uses authored run widths and heights at canonical source offsets', () => {
    require('../../js/vendor.js');
    require('../../js/shared/fontControls.js');
    const { chartStyle,fontControls } = window.Shared;
    const measure = jest.spyOn(chartStyle,'measureText').mockImplementation((text,font)=>
      String(text).length*(font.includes('30px') ? 15 : 5));
    const text='Alpha  beta gamma';
    const styles={'legend-0':{fontSize:'10px',inlineSegments:[{start:7,end:11,
      style:{fontFamily:'Georgia',fontSize:'30px',fontWeight:'700'}}]}};
    const renderer=chartStyle.computeLegendLayout({entries:[{label:text},{label:'Peer'}],fontSize:10,
      fontStyles:styles,legendLayout:{labelWidthPx:75,rowGapPx:5}}).renderer;
    expect(renderer.entries[0].labelRanges).toEqual([{text:'Alpha',start:0},{text:'beta',start:7},{text:'gamma',start:12}]);
    expect(renderer.entries[0].labelWidth).toBe(60);
    expect(renderer.entries[0].labelLineSpacing).toBe(36);
    expect(renderer.rowHeight).toBe(107);
    expect(measure.mock.calls.some(([value,font])=>value==='beta'&&font==='normal 700 30px Georgia')).toBe(true);
    expect(fontControls.resolveInlineTextRuns('beta',styles['legend-0'].inlineSegments,7))
      .toEqual([{text:'beta',style:{fontFamily:'Georgia',fontSize:'30px',fontWeight:'700'}}]);
    // Overlapping imported segments follow the established last-range
    // precedence without duplicating any character.
    const runs=fontControls.resolveInlineTextRuns('abcdef',[
      {start:0,end:5,style:{fontWeight:'700'}},{start:2,end:6,style:{fontSize:'24px'}}
    ]);
    expect(runs.map(run=>run.text).join('')).toBe('abcdef');
    expect(runs.filter(run=>run.style?.fontSize).map(run=>run.text).join('')).toBe('cdef');
    measure.mockRestore();
  });

  test('scripted lines reserve measured baseline extents without replacing explicit pitch', () => {
    require('../../js/vendor.js');
    require('../../js/shared/fontControls.js');
    const { chartStyle, fontControls } = window.Shared;
    const width = jest.spyOn(chartStyle,'measureText').mockImplementation(text=>String(text).length*10);
    const bounds = jest.spyOn(fontControls,'measureInlineLineBounds').mockReturnValue([
      {top:-2,bottom:22}, {top:-26,bottom:-2}
    ]);
    const options = {entries:[{label:'down up'}],fontSize:12,
      fontStyles:{'legend-0':{fontSize:'12px',inlineSegments:[
        {start:0,end:4,style:{fontSize:'200%',baselineShift:'sub'}},
        {start:5,end:7,style:{fontSize:'2em',baselineShift:'super'}}]}},
      legendLayout:{labelWidthPx:45,rowGapPx:5}};
    const automatic = chartStyle.computeLegendLayout(options).renderer;
    const entry = automatic.entries[0];
    expect(entry.labelRanges).toEqual([{text:'down',start:0},{text:'up',start:5}]);
    expect(entry.labelLineSpacing).toBeCloseTo(52.8);
    expect(entry.labelFirstLineOffset).toBeCloseTo(-24.4);
    expect(automatic.rowHeight).toBeCloseTo(81.8);
    expect(bounds).toHaveBeenCalledWith(entry.labelRanges,expect.objectContaining({fontSizePx:12}));
    const manual = chartStyle.computeLegendLayout({...options,legendLayout:{...options.legendLayout,lineSpacingPx:18}}).renderer;
    expect(manual.entries[0].labelLineSpacing).toBe(18);
    expect(manual.entries[0].labelContentHeight).toBe(42);
    bounds.mockRestore();
    width.mockRestore();
  });

  test('measures overflow in canonical SVG units and restores the display transform', () => {
    const { chartStyle } = window.Shared;
    const measure = scale => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.style.setProperty('transform', `scale(${scale})`, 'important');
      Object.defineProperty(svg, 'viewBox', { value: { baseVal: { width: 300, height: 200 } } });
      svg.getScreenCTM = () => {
        const factor = Number(svg.style.transform.match(/scale\(([^,)]+)/)?.[1] || 1);
        return { a: factor, d: factor, b: 0, c: 0 };
      };
      svg.getBBox = jest.fn(() => ({
        x: svg.getScreenCTM().a === 1 ? -18.22 : -18.607,
        y: 0, width: 300, height: 200
      }));
      const projection = chartStyle.stageGraphContentViewport({
        svg, baseWidth: 300, baseHeight: 200, refineTitleBounds: false
      });
      expect(projection.commit()).toBe(true);
      expect(svg.getBBox).toHaveBeenCalled();
      expect(svg.style.transform).toBe(`scale(${scale})`);
      expect(svg.style.getPropertyPriority('transform')).toBe('important');
      expect(svg.style.width).toBe('');
      return svg.getAttribute('viewBox');
    };
    expect(measure(0.797)).toBe('-18.22 0 318.22 200');
    expect(measure(0.75)).toBe(measure(0.797));
  });

  test('stages the viewport and commits the visible envelope atomically', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.style.width = '640px';
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageLegendViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 180
    });

    expect(svgBox.style.width).toBe('640px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('');
    expect(svgBox.dataset.graphContentEnvelope).toBeUndefined();
    expect(projection.commit()).toBe(true);
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('180px');
    expect(svgBox.dataset.graphContentEnvelope).toBe('true');
    expect(svg.getAttribute('width')).toBe('820');
    expect(svg.getAttribute('viewBox')).toBe('0 0 820 400');
    expect(svg.dataset.legendBaseWidth).toBe('640');
    expect(plot.dataset.graphContentViewport).toBe('true');
  });

  test('publishes a cleared reserve without replacing the renderer-owned viewBox', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 300, baseHeight: 200, bottomHeight: 30,
      refineContentBounds: false
    }).commit();
    expect(svg.dataset.graphContentReserveBottom).toBe('30');
    svg.setAttribute('viewBox', '0 0 300 205');

    chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 300, baseHeight: 200,
      applySvgViewport: false, refineContentBounds: false
    }).commit();
    expect(svg.getAttribute('viewBox')).toBe('0 0 300 205');
    expect(svg.dataset.graphContentReserveBottom).toBe('0');
    expect(svgBox.dataset.graphContentEnvelope).toBeUndefined();
    expect(svgBox.style.getPropertyValue('--graph-content-extra-bottom')).toBe('');
    expect(plot.dataset.graphContentViewport).toBeUndefined();
  });

  test('settling a staged candidate cannot change the committed plot viewport', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const old = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const candidate = document.createElementNS(old.namespaceURI, 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(old);
    document.body.appendChild(svgBox);
    chartStyle.stageGraphContentViewport({ svgBox, plot, svg: old,
      baseWidth: 100, baseHeight: 100, rightWidth: 40 }).commit();
    const before = [svgBox.outerHTML, plot.getAttribute('style'), old.outerHTML];
    plot.appendChild(candidate);
    candidate.dataset.graphFramePublication = 'staged';
    candidate.getBBox = jest.fn(() => ({ x: -10, y: 0, width: 180, height: 125 }));
    const viewport = chartStyle.stageGraphContentViewport({ svgBox, plot, svg: candidate,
      baseWidth: 100, baseHeight: 100, settleContentBounds: true });
    expect(viewport.measure().rightWidth).toBe(70);
    expect(plot.getAttribute('style')).toBe(before[1]);
    expect(old.outerHTML).toBe(before[2]);
    candidate.remove();
    expect(svgBox.outerHTML).toBe(before[0]);
  });

  test('prepared viewport publishes its final candidate once without remeasurement', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const old = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const candidate = document.createElementNS(old.namespaceURI, 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(old);
    chartStyle.stageGraphContentViewport({ svgBox, plot, svg: old,
      baseWidth: 100, baseHeight: 100, rightWidth: 40 }).commit();
    plot.appendChild(candidate);
    candidate.dataset.graphFramePublication = 'staged';
    candidate.getBBox = jest.fn(() => ({ x: -10, y: 0, width: 180, height: 125 }));
    const projection = chartStyle.stageGraphContentViewport({ svgBox, plot, svg: candidate,
      baseWidth: 100, baseHeight: 100, settleContentBounds: true });
    const before = svgBox.outerHTML;
    const oldStyle = plot.style.cssText;
    const boxStyle = svgBox.style.cssText;
    const plan = { userFrame: { width: 100, height: 100 }, contentEnvelope: {
      minX: 0, minY: 0, maxX: 160, maxY: 100,
      extensionLeft: 0, extensionTop: 0, extensionRight: 60, extensionBottom: 0
    } };
    const receipt = projection.prepare(plan);
    expect(receipt.viewport).toMatchObject({ leftWidth: 10, rightWidth: 70, bottomHeight: 25 });
    expect(Object.isFrozen(receipt.viewport)).toBe(true);
    expect(projection.prepare(plan)).toBe(receipt);
    expect(projection.prepare({ ...plan })).toBeNull();
    expect(plot.style.cssText).toBe(oldStyle);
    expect(svgBox.style.cssText).toBe(boxStyle);
    expect(svgBox.outerHTML).not.toBe(before); // candidate alone has been prepared
    const preparedHtml = svgBox.outerHTML;
    expect(projection.publish({ ...receipt })).toBe(false);
    expect(svgBox.outerHTML).toBe(preparedHtml);
    const measurements = candidate.getBBox.mock.calls.length;
    old.remove();
    candidate.dataset.graphFramePublication = 'committed';
    expect(projection.publish(receipt)).toBe(true);
    expect(plot.style.getPropertyValue('--graph-content-viewport-width')).toBe('170px');
    expect(plot.style.getPropertyValue('--graph-content-viewport-height')).toBe('125px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-left')).toBe('10px');
    expect(candidate.getAttribute('viewBox')).toBe('-10 0 180 125');
    expect(projection.publish(receipt)).toBe(true);
    expect(candidate.getBBox.mock.calls.length).toBe(measurements);
  });

  test('multiline settlement keeps legend edge padding and removes temporary bottom overgrowth', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    const legendRenderer = chartStyle.createLegendRenderer({
      entries: [{ label: 'Legend', fill: '#06c' }],
      fontSize: 12
    });
    const legend = legendRenderer.draw(svg, { x: 150, y: 0, canonicalX: 150, canonicalY: 0 });
    let measurementCount = 0;
    svg.getBBox = jest.fn(() => {
      measurementCount += 1;
      return { x: 0, y: 0, width: 150, height: measurementCount === 1 ? 125 : 120 };
    });

    const viewport = chartStyle.stageGraphContentViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 100,
      baseHeight: 100,
      rightWidth: 60,
      legendWidth: 60,
      bottomHeight: 20,
      settleContentBounds: true,
      settleContentBoundsSides: ['right', 'bottom']
    });
    viewport.commit();

    const expectedLegendReserve = 150 + Number(legend.dataset.legendContentWidth)
      + chartStyle.resolveGraphHorizontalEdgePadding() - 100;
    expect(viewport.getViewport().rightWidth).toBeCloseTo(expectedLegendReserve, 3);
    expect(viewport.getViewport().bottomHeight).toBe(20);
    expect(svg.dataset.legendReserveWidth).toBe(String(expectedLegendReserve));
    expect(svg.dataset.graphContentReserveRight).toBe(String(expectedLegendReserve));
    expect(svg.dataset.graphContentReserveBottom).toBe('20');
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${100 + expectedLegendReserve} 120`);
    expect(measurementCount).toBeGreaterThanOrEqual(3);
    svgBox.remove();
  });

  test('extends the outer viewport when a canonical legend is taller than the graph frame', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    legend.setAttribute('data-legend-viewport-content', 'true');
    legend.dataset.legendCanonicalOriginX = '652';
    legend.dataset.legendCanonicalOriginY = '260';
    setLegendContentBounds(legend, { width: 160, height: 240 });
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.appendChild(legend);

    const projection = chartStyle.stageLegendViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 180
    });

    expect(projection.commit()).toBe(true);
    expect(svg.getAttribute('viewBox')).toBe('0 0 820 500');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-bottom')).toBe('100px');
    expect(plot.style.getPropertyValue('--graph-content-viewport-height')).toBe('500px');
  });

  test('extends bottom content without changing the canonical graph viewport', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageGraphContentViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      rightWidth: 120,
      bottomHeight: 84
    });

    expect(projection.baseWidth).toBe(640);
    expect(projection.baseHeight).toBe(400);
    expect(projection.width).toBe(760);
    expect(projection.height).toBe(484);
    projection.commit();
    expect(svg.getAttribute('viewBox')).toBe('0 0 760 484');
    expect(svg.dataset.graphContentReserveBottom).toBe('84');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-bottom')).toBe('84px');
    expect(plot.style.getPropertyValue('--graph-content-viewport-height')).toBe('484px');
  });

  test('commits the final Cartesian plan envelope after viewport measurement', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 100, baseHeight: 100
    });

    expect(projection.commit({
      userFrame: { width: 100, height: 100 },
      contentEnvelope: {
        minX: -10, minY: -5, maxX: 120, maxY: 130,
        extensionLeft: 10, extensionTop: 5,
        extensionRight: 20, extensionBottom: 30
      }
    })).toBe(true);

    expect(projection.getViewport()).toEqual(expect.objectContaining({
      leftWidth: 10, topHeight: 5, rightWidth: 20, bottomHeight: 30,
      width: 130, height: 135
    }));
    expect(svg.getAttribute('viewBox')).toBe('-10 -5 130 135');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('20px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-bottom')).toBe('30px');
  });

  test('keeps the final measured Cartesian envelope after right-legend refinement', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    legend.setAttribute('data-legend-viewport-content', 'true');
    legend.dataset.legendCanonicalOriginX = '150';
    setLegendContentBounds(legend, { width: 52, height: 20 });
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.appendChild(legend);
    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 100, baseHeight: 100,
      rightWidth: 120, legendWidth: 80
    });

    expect(projection.measure().rightWidth).toBeCloseTo(110, 3);
    projection.commit({
      userFrame: { width: 100, height: 100 },
      titleLineExtensions: { right: 40 },
      contentEnvelope: {
        minX: 0, minY: 0, maxX: 220, maxY: 100,
        extensionLeft: 0, extensionTop: 0,
        extensionRight: 120, extensionBottom: 0
      }
    });

    expect(projection.getViewport().rightWidth).toBeCloseTo(110, 3);
    expect(svg.dataset.graphContentReserveRight).toBe('110');
    expect(svg.getAttribute('viewBox')).toBe('0 0 210 100');
  });

  test.each([
    { targetRatio: 1, expectedWidth: 200, expectedHeight: 100 },
    { targetRatio: 4, expectedWidth: 100, expectedHeight: 200 }
  ])('publishes the locked content projection and display scale together ($targetRatio)', ({
    targetRatio, expectedWidth, expectedHeight
  }) => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    svgBox.dataset.resizerZoomLevel = '2';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.getBoundingClientRect = () => ({ width: 400, height: 200 });
    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 100, baseHeight: 100,
      refineContentBounds: false, lockedContentProjection: { sourceRatio: 1, targetRatio }
    });
    projection.commit();
    const [x, y, width, height] = svg.getAttribute('viewBox').split(' ').map(Number);
    expect([width, height]).toEqual([expectedWidth, expectedHeight]);
    expect(x).toBeLessThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(0);
    expect(x + width).toBeGreaterThanOrEqual(100);
    expect(y + height).toBeGreaterThanOrEqual(100);
    expect((400 / width) / (200 / height)).toBeCloseTo(targetRatio, 6);
    expect(Number(svg.dataset.graphContentRenderedScaleX)).toBeCloseTo(400 / (2 * width), 3);
    expect(Number(svg.dataset.graphContentRenderedScaleY)).toBeCloseTo(200 / (2 * height), 3);
    expect(svg.dataset.graphContentExactProjection).toBe('true');
    expect(svg.style.getPropertyValue('--graph-content-rendered-width')).toBe('400px');
    expect(svg.style.getPropertyValue('--graph-content-rendered-height')).toBe('200px');
    chartStyle.rehydrateGraphContentViewports(svg);
    expect(svg.dataset.graphContentExactProjection).toBe('true');
    expect(svg.style.getPropertyValue('--graph-content-rendered-width')).toBe('400px');
    expect(svg.style.getPropertyValue('--graph-content-rendered-height')).toBe('200px');
    expect(Number(svg.dataset.graphContentReserveLeft) + Number(svg.dataset.graphContentReserveRight))
      .toBeCloseTo(width - 100, 3);
    expect(Number(svg.dataset.graphContentReserveTop) + Number(svg.dataset.graphContentReserveBottom))
      .toBeCloseTo(height - 100, 3);
  });

  test('replanned legend overflow does not count the measured right edge twice', () => {
    const { chartStyle } = window.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS(svg.namespaceURI, 'g');
    legend.dataset.legendViewportContent = 'true';
    legend.dataset.legendCanonicalOriginX = '120';
    setLegendContentBounds(legend, { width: 40, height: 20 });
    svg.appendChild(legend);
    svg.getBBox = () => ({ x: 0, y: 0, width: 160, height: 80 });
    const projection = chartStyle.stageGraphContentViewport({
      svg, baseWidth: 100, baseHeight: 100, rightWidth: 55, legendWidth: 55
    });
    const expected = 60 + chartStyle.resolveGraphHorizontalEdgePadding();
    expect(projection.measure().rightWidth).toBe(expected);
    projection.commit({
      userFrame: { width: 100, height: 100 },
      contentEnvelope: {
        minX: 0, minY: 0, maxX: 160, maxY: 100,
        extensionLeft: 0, extensionTop: 0, extensionRight: 60, extensionBottom: 0
      }
    });
    expect(projection.getViewport().rightWidth).toBe(expected);
  });

  test('final Cartesian publication retains the measured combined rail and actual content extent', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS(svg.namespaceURI, 'g');
    legend.dataset.legendViewportContent = 'true';
    legend.dataset.legendCanonicalOriginX = '316';
    setLegendContentBounds(legend, { width: 148, height: 20 });
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.appendChild(legend);
    svg.getBBox = () => ({ x: -26, y: 0, width: 490, height: 325 });
    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 270, baseHeight: 284,
      rightWidth: 250, legendWidth: 202, leftWidth: 26, bottomHeight: 41
    });
    expect(projection.measure().rightWidth).toBe(202);
    projection.commit({
      userFrame: { width: 270, height: 284 },
      contentEnvelope: {
        minX: -26, minY: 0, maxX: 472, maxY: 325,
        extensionLeft: 26, extensionTop: 0, extensionRight: 202, extensionBottom: 41
      }
    });
    expect(svg.getAttribute('viewBox')).toBe('-26 0 498 325');
    expect(svg.dataset.graphContentReserveRight).toBe('202');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('202px');
  });

  test('a measured content extent beyond the legend rail survives final publication', () => {
    const { chartStyle } = window.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS(svg.namespaceURI, 'g');
    legend.dataset.legendViewportContent = 'true';
    legend.dataset.legendCanonicalOriginX = '110';
    setLegendContentBounds(legend, { width: 20, height: 20 });
    svg.appendChild(legend);
    svg.getBBox = () => ({ x: 0, y: 0, width: 180, height: 100 });
    const projection = chartStyle.stageGraphContentViewport({
      svg, baseWidth: 100, baseHeight: 100, rightWidth: 100, legendWidth: 100
    });
    projection.commit({
      userFrame: { width: 100, height: 100 },
      contentEnvelope: {
        minX: 0, minY: 0, maxX: 200, maxY: 100,
        extensionLeft: 0, extensionTop: 0, extensionRight: 100, extensionBottom: 0
      }
    });
    expect(svg.getAttribute('viewBox')).toBe('0 0 180 100');
  });

  test('a smaller rendered legend replaces its Cartesian estimate without shrinking the graph frame', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    legend.setAttribute('data-legend-viewport-content', 'true');
    legend.dataset.legendCanonicalOriginX = '150';
    setLegendContentBounds(legend, { width: 52, height: 20 });
    legend.getBBox = () => ({ x: 0, y: 0, width: 32, height: 20 });
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.appendChild(legend);

    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 100, baseHeight: 100,
      rightWidth: 120, legendWidth: 120
    });
    projection.commit({
      userFrame: { width: 100, height: 100 },
      contentEnvelope: {
        minX: 0, minY: 0, maxX: 220, maxY: 100,
        extensionLeft: 0, extensionTop: 0,
        extensionRight: 120, extensionBottom: 0
      }
    });

    expect(projection.getViewport().rightWidth).toBeCloseTo(90, 3);
    expect(svg.dataset.legendReserveWidth).toBe('90');
    expect(svg.dataset.graphContentReserveRight).toBe('90');
    expect(svg.getAttribute('viewBox')).toBe('0 0 190 100');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('90px');
  });

  test('does not include the statistical summary in refined graph bounds', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const summary = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    summary.setAttribute('data-stats-figure-summary', '1');
    svg.appendChild(summary);
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.getBBox = jest.fn(() => summary.parentNode
      ? { x: 0, y: 0, width: 640, height: 400 }
      : { x: 0, y: 0, width: 640, height: 120 });

    const projection = chartStyle.stageGraphContentViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 120,
      refineContentBounds: true
    });

    expect(projection.commit()).toBe(true);
    expect(svg.getBBox).toHaveBeenCalled();
    expect(svg.querySelector('g[data-stats-figure-summary="1"]')).toBe(summary);
    expect(svg.dataset.graphContentReserveBottom).toBe('0');
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 120');
  });

  test('excludes a clipped layer from refined graph bounds', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const clipped = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    clipped.setAttribute('data-graph-viewport-exclude', '1');
    svg.appendChild(clipped);
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    // A clipped layer can only paint inside the plot rail, so its far-away marks
    // must not stretch the measured content envelope.
    svg.getBBox = jest.fn(() => clipped.parentNode
      ? { x: 0, y: -900, width: 640, height: 1200 }
      : { x: 0, y: 0, width: 640, height: 120 });

    const projection = chartStyle.stageGraphContentViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 120,
      refineContentBounds: true
    });

    expect(projection.commit()).toBe(true);
    expect(svg.getBBox).toHaveBeenCalled();
    expect(svg.querySelector('g[data-graph-viewport-exclude="1"]')).toBe(clipped);
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 120');
  });

  test.each([['butt', '-2 0 102 100'], ['square', '-2 -2 102 104']])('includes %s presentation stroke ink in the viewport', (cap, expected) => {
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.style.visibility = 'hidden'; // Candidate graph before publication.
    svg.innerHTML = `<g data-presentation-part="frame-extras"><line x1="5" y1="0" x2="5" y2="100" style="stroke:black;stroke-width:4px;stroke-linecap:${cap};visibility:hidden"/></g>`;
    document.body.appendChild(svgBox);
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.getBBox = () => ({x:0,y:0,width:100,height:100});
    const matrix = {a:1,b:0,c:0,d:1,e:-5,f:0};
    svg.getScreenCTM = () => ({inverse:()=>({multiply:()=>matrix})});
    svg.querySelector('line').getScreenCTM = () => matrix;
    const projection = window.Shared.chartStyle.stageGraphContentViewport({svgBox,plot,svg,baseWidth:100,baseHeight:100});
    expect(projection.commit()).toBe(true);
    expect(svg.getAttribute('viewBox')).toBe(expected);
  });

  test('preserves a carried statistical summary envelope during frame staging', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const summary = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    summary.setAttribute('data-stats-figure-summary', '1');
    summary.dataset.statsSummaryReserveBottom = '80';
    svg.dataset.statsFigureSummaryCarried = '1';
    svg.dataset.statsFigureSummaryCarryReserveBottom = '80';
    svg.appendChild(summary);
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageGraphContentViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 120,
      bottomHeight: 20,
      refineContentBounds: false
    });

    expect(projection.commit()).toBe(true);
    expect(projection.measure().bottomHeight).toBe(20);
    expect(projection.getViewport().bottomHeight).toBe(20);
    expect(svg.dataset.graphContentReserveBottom).toBe('100');
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 220');
  });

  test('content envelope can extend on every side without changing the canonical base frame', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg,
      baseWidth: 640,
      baseHeight: 400,
      leftWidth: 45,
      topHeight: 28,
      rightWidth: 90,
      bottomHeight: 72
    });
    expect(projection.commit()).toBe(true);

    expect(svg.dataset.graphContentBaseWidth).toBe('640');
    expect(svg.dataset.graphContentBaseHeight).toBe('400');
    expect(svg.dataset.graphContentReserveLeft).toBe('45');
    expect(svg.dataset.graphContentReserveTop).toBe('28');
    expect(svg.dataset.graphContentReserveRight).toBe('90');
    expect(svg.dataset.graphContentReserveBottom).toBe('72');
    expect(svg.getAttribute('viewBox')).toBe('-45 -28 775 500');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-left')).toBe('45px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-top')).toBe('28px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('90px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-bottom')).toBe('72px');
    expect(svg.style.getPropertyValue('--graph-content-origin-left')).toBe('45px');
    expect(svg.style.getPropertyValue('--graph-content-origin-top')).toBe('28px');
    expect(plot.style.getPropertyValue('--graph-content-viewport-width')).toBe('730px');
    expect(plot.style.getPropertyValue('--graph-content-viewport-height')).toBe('472px');
  });

  test('legend viewport measures graph-title bounds on both horizontal sides', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    title.setAttribute('data-font-role', 'graphTitle');
    title.setAttribute('x', '320');
    title.getBBox = jest.fn(() => ({ x: -45, y: 12, width: 730, height: 22 }));
    svg.appendChild(title);
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageLegendViewport({
      svgBox, plot, svg,
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 24,
      contentBounds: { minX: 0, minY: 0, maxX: 664, maxY: 400 }
    });
    const measured = projection.measure();
    expect(measured.renderedTitleBounds).toEqual({ minX: -45, minY: 12, maxX: 685, maxY: 34 });
    expect(measured.leftWidth).toBe(45);
    expect(measured.rightWidth).toBe(45);
    expect(measured.baseWidth).toBe(640);
    expect(projection.commit()).toBe(true);

    expect(svg.getAttribute('viewBox')).toBe('-45 0 730 400');
    expect(svg.getAttribute('width')).toBe('730');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-left')).toBe('45px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('45px');
    expect(title.getAttribute('x')).toBe('320');
  });

  test('does not reserve hidden graph-title layers', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const hiddenLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    hiddenLayer.style.display = 'none';
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    title.setAttribute('data-font-role', 'graphTitle');
    title.getBBox = jest.fn(() => ({ x: -120, y: 12, width: 880, height: 22 }));
    hiddenLayer.appendChild(title);
    svg.appendChild(hiddenLayer);
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg,
      baseWidth: 640,
      baseHeight: 400,
      refineContentBounds: false
    });
    projection.commit();

    expect(title.getBBox).not.toHaveBeenCalled();
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 400');
  });

  test('final publication measures a graph title added after early layout measurement', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    const projection = chartStyle.stageGraphContentViewport({
      svgBox, plot, svg,
      baseWidth: 640,
      baseHeight: 400,
      refineContentBounds: false
    });
    projection.measure();

    const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    title.setAttribute('data-font-role', 'graphTitle');
    title.setAttribute('x', '320');
    title.getBBox = jest.fn(() => ({ x: -90, y: 12, width: 820, height: 22 }));
    svg.appendChild(title);
    projection.commit({
      userFrame: { width: 640, height: 400 },
      contentEnvelope: {
        minX: 0, minY: 0, maxX: 640, maxY: 400,
        extensionLeft: 0, extensionTop: 0, extensionRight: 0, extensionBottom: 0
      }
    });

    expect(projection.getViewport().renderedTitleBounds).toEqual({ minX: -90, minY: 12, maxX: 730, maxY: 34 });
    expect(svg.getAttribute('viewBox')).toBe('-90 0 820 400');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-left')).toBe('90px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('90px');
  });

  test('removes the transient envelope when the legend is hidden', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    chartStyle.stageLegendViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 180
    }).commit();
    chartStyle.stageLegendViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 0
    }).commit();

    expect(svgBox.dataset.graphContentEnvelope).toBeUndefined();
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('');
    expect(plot.dataset.graphContentViewport).toBeUndefined();
    expect(plot.style.getPropertyValue('--graph-content-viewport-width')).toBe('');
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 400');
  });

  test('rehydrates a cached legend envelope without changing its saved SVG viewport', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const layeredPlot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.dataset.legendBaseWidth = '640';
    svg.dataset.legendBaseHeight = '400';
    svg.dataset.legendReserveWidth = '180';
    svg.setAttribute('viewBox', '-10 -5 840 420');
    svgBox.appendChild(plot);
    plot.appendChild(layeredPlot);
    layeredPlot.appendChild(svg);

    expect(chartStyle.rehydrateLegendViewports(plot)).toBe(1);
    expect(svg.getAttribute('viewBox')).toBe('-10 -5 840 420');
    expect(plot.dataset.graphContentViewport).toBe('true');
    expect(plot.style.getPropertyValue('--graph-content-viewport-width')).toBe('820px');
    expect(layeredPlot.dataset.graphContentViewport).toBeUndefined();
    expect(svgBox.dataset.graphContentEnvelope).toBe('true');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('180px');
  });

  test.each([1, 0.873642])('restores exact fractional viewport slots at scale %s', renderedScale => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 366, baseHeight: 284,
      contentBounds: {minX:-17.7967,minY:-1.1237,maxX:489.3907,maxY:289.7707},
      renderedScale, refineContentBounds:false, refineTitleBounds:false
    }).commit();
    const capture = () => ({viewBox:svg.getAttribute('viewBox'),svg:svg.style.cssText,
      plot:plot.style.cssText,box:svgBox.style.cssText,data:{...svg.dataset}});
    const expected = capture();
    svg.style.cssText = plot.style.cssText = svgBox.style.cssText = '';
    expect(chartStyle.rehydrateGraphContentViewports(plot)).toBe(1);
    expect(capture()).toEqual(expected);
  });

  test.each([0, 24])('restores a settled 2D envelope without remeasuring cached glyphs (carried reserve %s)', carriedReserve => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    const legend = document.createElementNS(svg.namespaceURI, 'g');
    legend.dataset.legendViewportContent = 'true';
    legend.dataset.legendCanonicalOriginX = '110';
    setLegendContentBounds(legend, { width: 40, height: 20 });
    svg.appendChild(legend);
    const title = document.createElementNS(svg.namespaceURI, 'text');
    title.dataset.fontRole = 'graphTitle';
    title.textContent = 'Graph title';
    svg.appendChild(title);
    if(carriedReserve){
      svg.dataset.statsFigureSummaryCarried = '1';
      svg.dataset.statsFigureSummaryCarryReserveBottom = String(carriedReserve);
    }
    chartStyle.stageGraphContentViewport({
      svgBox, plot, svg, baseWidth: 100, baseHeight: 100,
      legendWidth: 58, rightWidth: 58, leftWidth: 12, bottomHeight: 20
    }).commit();
    const expected = {
      viewBox: svg.getAttribute('viewBox'),
      width: svg.getAttribute('width'),
      height: svg.getAttribute('height'),
      data: { ...svg.dataset },
      style: svgBox.style.cssText,
      plotStyle: plot.style.cssText
    };
    // During restore, fonts or the mounted layout may not yet be settled.
    // These measurements belong to a future fresh render, not this cache.
    legend.getBBox = jest.fn(() => ({ x: 0, y: 0, width: 80, height: 20 }));
    title.getBBox = jest.fn(() => ({ x: -40, y: 0, width: 100, height: 20 }));
    svg.getBBox = jest.fn(() => ({ x: -40, y: 0, width: 260, height: 160 }));
    for(let i = 0; i < 2; i += 1){
      expect(chartStyle.rehydrateContentViewports(plot)).toBe(1);
      expect(svg.getAttribute('viewBox')).toBe(expected.viewBox);
      expect(svg.getAttribute('width')).toBe(expected.width);
      expect(svg.getAttribute('height')).toBe(expected.height);
      expect({ ...svg.dataset }).toEqual(expected.data);
      expect(svgBox.style.cssText).toBe(expected.style);
      expect(plot.style.cssText).toBe(expected.plotStyle);
    }
    expect(legend.getBBox).not.toHaveBeenCalled();
    expect(title.getBBox).not.toHaveBeenCalled();
    expect(svg.getBBox).not.toHaveBeenCalled();
  });

  test('rehydrates a 3D envelope idempotently from its authoritative viewport', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    const safeViewport = {
      baseWidth: 820,
      baseHeight: 400,
      minX: -36,
      minY: -36,
      maxX: 856,
      maxY: 436,
      left: 36,
      top: 36,
      right: 36,
      bottom: 36,
      rotationLimits: { x: { min: -Math.PI, max: Math.PI } }
    };
    const projection = chartStyle.stagePlot3dViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      canonicalWidth: 640,
      canonicalHeight: 400,
      legendWidth: 180,
      safeViewport
    });
    projection.commit();
    const initialViewBox = svg.getAttribute('viewBox');
    const initialEnvelope = [
      svgBox.style.getPropertyValue('--graph-content-extra-left'),
      svgBox.style.getPropertyValue('--graph-content-extra-top'),
      svgBox.style.getPropertyValue('--graph-content-extra-right'),
      svgBox.style.getPropertyValue('--graph-content-extra-bottom')
    ];
    svg.getBBox = jest.fn(() => ({ x: -500, y: -500, width: 5000, height: 5000 }));

    expect(chartStyle.rehydrateContentViewports(plot)).toBe(1);
    expect(svg.getAttribute('viewBox')).toBe(initialViewBox);
    expect([
      svgBox.style.getPropertyValue('--graph-content-extra-left'),
      svgBox.style.getPropertyValue('--graph-content-extra-top'),
      svgBox.style.getPropertyValue('--graph-content-extra-right'),
      svgBox.style.getPropertyValue('--graph-content-extra-bottom')
    ]).toEqual(initialEnvelope);
    expect(svg.getBBox).not.toHaveBeenCalled();
    expect(svg.dataset.plot3dViewport).toBe('true');
    expect(svg.dataset.plot3dCanonicalWidth).toBe('640');
    expect(svg.dataset.plot3dViewportWidth).toBe('820');
  });

  test.each([-6, 4])('3D cache restores a measured legend reserve without measuring its delta again (%s)', delta => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS(svg.namespaceURI, 'g');
    legend.dataset.legendViewportContent = 'true';
    legend.dataset.legendContentX = '0';
    legend.dataset.legendContentWidth = '80';
    legend.getBBox = jest.fn(() => ({ x: 0, y: 0, width: 80 + delta, height: 24 }));
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.appendChild(legend);
    chartStyle.stagePlot3dViewport({
      svgBox, plot, svg,
      baseWidth: 270, baseHeight: 284,
      canonicalWidth: 270, canonicalHeight: 284,
      legendWidth: 112,
      safeViewport: { minX: -60, minY: -60, maxX: 330, maxY: 344 }
    }).commit();
    const expected = svg.getAttribute('viewBox');
    const reserve = svg.dataset.plot3dLegendReserveWidth;
    expect(Number(reserve)).toBe(112 + delta);
    expect(expected).toBe(`0 0 ${382 + delta} 284`);
    legend.getBBox.mockClear();
    expect(chartStyle.rehydrateContentViewports(plot)).toBe(1);
    expect(svg.getAttribute('viewBox')).toBe(expected);
    expect(svg.dataset.plot3dLegendReserveWidth).toBe(reserve);
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe(`${reserve}px`);
    expect(legend.getBBox).not.toHaveBeenCalled();
  });

  test('3D titles and legends extend the viewport independently through cache restoration', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    const publish = legendWidth => chartStyle.stagePlot3dViewport({
      svgBox, plot, svg,
      baseWidth: 330, baseHeight: 344,
      canonicalWidth: 346, canonicalHeight: 392,
      legendWidth,
      safeViewport: { titleExtensions: { right: 16, bottom: 48 } }
    }).commit();

    publish(118);
    expect(svg.dataset.plot3dCanonicalWidth).toBe('346');
    expect(svg.dataset.plot3dViewportWidth).toBe('464');
    expect(svg.getAttribute('viewBox')).toBe('0 0 464 392');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('134px');
    expect(chartStyle.rehydratePlot3dViewports(svgBox)).toBe(1);
    expect(svg.getAttribute('viewBox')).toBe('0 0 464 392');
    publish(0);
    expect(svg.dataset.plot3dCanonicalWidth).toBe('346');
    expect(svg.getAttribute('viewBox')).toBe('0 0 346 392');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('16px');
  });

  test('3D graph-title overflow expands the viewport without changing projector safety bounds', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    title.setAttribute('data-font-role', 'graphTitle');
    title.setAttribute('x', '320');
    title.getBBox = jest.fn(() => ({ x: -90, y: 12, width: 840, height: 22 }));
    svg.appendChild(title);
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    const projection = chartStyle.stagePlot3dViewport({
      svgBox, plot, svg,
      baseWidth: 640,
      baseHeight: 400,
      canonicalWidth: 640,
      canonicalHeight: 400,
      legendWidth: 40,
      safeViewport: { minX: -80, minY: -20, maxX: 720, maxY: 420 }
    });

    projection.commit();
    const viewport = projection.getViewport();
    expect(svg.getAttribute('viewBox')).toBe('-90 0 840 400');
    expect(svg.getAttribute('width')).toBe('840');
    expect(viewport.plot3dWidth).toBe(840);
    expect(viewport.plot3dMinX).toBe(-90);
    expect(viewport.plot3dSafeWidth).toBe(800);
    expect(viewport.plot3dGraphTitleReserveLeft).toBe(90);
    expect(viewport.plot3dGraphTitleReserveRight).toBe(70);
    expect(svg.dataset.plot3dCanonicalWidth).toBe('640');
    expect(svg.dataset.plot3dSafeViewportMinX).toBe('-80');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-left')).toBe('90px');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('110px');
    expect(title.getAttribute('x')).toBe('320');
  });

  test('3D legend reserve follows the current rendered font bounds', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    legend.setAttribute('data-legend-viewport-content', 'true');
    setLegendContentBounds(legend, { width: 100, height: 20 });
    legend.getBBox = () => ({ x: 0, y: 0, width: 40, height: 20 });
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.appendChild(legend);

    chartStyle.stagePlot3dViewport({
      svgBox, plot, svg,
      baseWidth: 300, baseHeight: 300,
      canonicalWidth: 300, canonicalHeight: 300,
      legendWidth: 120,
      safeViewport: { minX: 0, minY: 0, maxX: 300, maxY: 300 }
    }).commit();

    expect(svg.dataset.plot3dLegendReserveWidth).toBe('60');
    expect(svg.dataset.graphContentReserveRight).toBe('60');
    expect(svg.getAttribute('viewBox')).toBe('0 0 360 300');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('60px');
  });

  test('3D legend extents always reserve visible space, including older cached opt-outs', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stagePlot3dViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 456,
      baseHeight: 456,
      canonicalWidth: 456,
      canonicalHeight: 456,
      legendWidth: 20.552,
      safeViewport: { minX: 0, minY: 0, maxX: 476.552, maxY: 456 }
    });
    projection.commit();

    expect(svg.getAttribute('viewBox')).toBe('0 0 476.552 456');
    expect(svgBox.dataset.graphContentEnvelope).toBe('true');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('20.552px');

    svg.dataset.plot3dOuterEnvelope = 'false';
    expect(chartStyle.rehydratePlot3dViewports(svgBox)).toBe(1);
    expect(svgBox.dataset.graphContentEnvelope).toBe('true');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('20.552px');
  });

  test('rehydrates a cached 3D viewport without dropping its mounted figure-summary reserve', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    svgBox.className = 'svgbox';
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const summary = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    summary.dataset.statsFigureSummary = '1';
    summary.dataset.statsSummaryReserveBottom = '82';
    svgBox.appendChild(plot);
    plot.appendChild(svg);
    svg.appendChild(summary);

    chartStyle.stagePlot3dViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 456,
      baseHeight: 456,
      canonicalWidth: 456,
      canonicalHeight: 456,
      legendWidth: 20.552,
      safeViewport: { minX: 0, minY: 0, maxX: 476.552, maxY: 456 }
    }).commit();
    Object.assign(svg.dataset, {
      statsFigureSummaryBaseWidth:'456',
      statsFigureSummaryBaseHeight:'456',
      statsFigureSummaryBaseReserveRight:'20.552',
      statsFigureSummaryBaseReserveBottom:'0',
      statsFigureSummaryBaseReserveLeft:'0',
      statsFigureSummaryBaseReserveTop:'0',
      statsFigureSummaryBaseEnvelopeMinX:'0',
      statsFigureSummaryBaseEnvelopeMinY:'0',
      statsFigureSummaryBaseEnvelopeMaxX:'476.552',
      statsFigureSummaryBaseEnvelopeMaxY:'456',
      statsFigureSummaryReserveBottom:'82',
      statsFigureSummaryRenderedScaleX:'1',
      statsFigureSummaryRenderedScaleY:'1'
    });
    chartStyle.stageGraphContentViewport({
      svgBox,
      plot,
      svg,
      baseWidth:456,
      baseHeight:456,
      rightWidth:20.552,
      legendWidth:20.552,
      bottomHeight:82,
      contentBounds:{ minX:0, minY:0, maxX:476.552, maxY:538 },
      refineContentBounds:false,
      refineLegendReserve:false,
      includeCarriedStatsFigureSummary:false
    }).commit();
    const cachedViewBox = svg.getAttribute('viewBox');

    expect(chartStyle.rehydratePlot3dViewports(svgBox)).toBe(1);
    expect(svg.getAttribute('viewBox')).toBe(cachedViewBox);
    expect(svg.getAttribute('height')).toBe('538');
    expect(svg.dataset.graphContentReserveBottom).toBe('82');
    expect(svg.querySelector('g[data-stats-figure-summary="1"]')).toBe(summary);
  });

  test('legend envelope uses the canonical origin rather than a dragged position', () => {
    const { chartStyle } = window.Shared;
    const render = actualX => {
      const svgBox = document.createElement('div');
      svgBox.className = 'svgbox';
      const plot = document.createElement('div');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgBox.appendChild(plot);
      plot.appendChild(svg);
      const renderer = chartStyle.createLegendRenderer({
        entries: [{ label: 'A long legend label', fill: '#06c' }],
        fontSize: 12
      });
      const legend = renderer.draw(svg, { x: actualX, y: 20, canonicalX: 650, canonicalY: 20 });
      legend.getBBox = () => ({ x: 0, y: 0, width: 150, height: 24 });
      chartStyle.stageLegendViewport({
        svgBox, plot, svg, baseWidth: 640, baseHeight: 400, legendWidth: 180
      }).commit();
      return {
        reserve: svg.dataset.legendReserveWidth,
        viewBox: svg.getAttribute('viewBox'),
        envelope: svgBox.style.getPropertyValue('--graph-content-extra-right')
      };
    };

    expect(render(200)).toEqual(render(650));
  });

  test('anchors new legend positions to the stable right reserve and keeps legacy positions readable', () => {
    const { chartStyle } = window.Shared;
    const frame = {
      defaultX: 652,
      defaultY: 40,
      reserveOriginX: 640,
      reserveOriginY: 32,
      reserveScaleX: 12,
      reserveScaleY: 300,
      legacyOriginX: 500,
      legacyOriginY: 32,
      legacyScaleX: 12,
      legacyScaleY: 300
    };

    expect(chartStyle.resolveLegendPosition(null, frame)).toMatchObject({
      x: 652,
      y: 40,
      originX: 640,
      positionAnchor: 'right-reserve'
    });
    const moved = chartStyle.resolveLegendPosition({
      x: 680,
      y: 92,
      relX: 3.333,
      relY: 0.2,
      anchor: 'right-reserve'
    }, { ...frame, reserveOriginX: 700 });
    expect(moved.x).toBeCloseTo(739.996, 3);
    expect(moved.y).toBe(92);
    expect(chartStyle.resolveLegendPosition({ relX: 2, relY: 0.2 }, frame)).toMatchObject({
      x: 524,
      y: 92
    });
  });

  test('identifies legacy legend caches without canonical viewport metadata', () => {
    const { chartStyle } = window.Shared;
    const root = document.createElement('div');
    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    legend.dataset.legendViewportContent = 'true';
    root.appendChild(legend);
    expect(chartStyle.hasCurrentLegendViewportContract(root)).toBe(false);
    legend.dataset.legendCanonicalOriginX = '650';
    expect(chartStyle.hasCurrentLegendViewportContract(root)).toBe(true);
  });

  test('wraps long legends into columns within the available graph height', () => {
    const { chartStyle } = window.Shared;
    const entries = Array.from({ length: 30 }, (_, index) => ({
      key: `sample-${index + 1}`,
      label: `WDBC-M-${String(index + 1).padStart(3, '0')}`,
      fill: '#0055cc'
    }));
    const layout = chartStyle.computeLegendLayout({
      entries,
      fontSize: 12,
      viewportHeight: 400
    });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const group = layout.renderer.draw(svg, { x: 0, y: 0 });

    expect(layout.renderer.columnCount).toBeGreaterThan(1);
    expect(layout.renderer.height).toBeLessThanOrEqual(layout.renderer.maxHeight);
    expect(Number(group.dataset.legendColumnCount)).toBe(layout.renderer.columnCount);
    const textX = Array.from(group.querySelectorAll('text')).map(node => Number(node.getAttribute('x')));
    expect(new Set(textX).size).toBe(layout.renderer.columnCount);
    const columnSizes = Array.from(new Set(textX)).map(x => textX.filter(value => value === x).length);
    expect(Math.max(...columnSizes) - Math.min(...columnSizes)).toBeLessThanOrEqual(1);
  });

  test('ordered scale legends retain their vertical order and width across graph resizing', () => {
    const { chartStyle } = window.Shared;
    const entries = ['High density', 'Medium', 'Low density'].map(label => ({ label }));
    const layouts = [284, 147, 145, 110].map(viewportHeight => chartStyle.computeLegendLayout({
      entries, fontSize: 16, viewportHeight, orderedScale: true
    }));
    for(const layout of layouts){
      expect(layout.renderer.columnCount).toBe(1);
      expect(layout.legendWidthForMargin).toBe(layouts[0].legendWidthForMargin);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const group = layout.renderer.draw(svg, { x: 0, y: 0 });
      expect(Array.from(group.querySelectorAll('text'), node => node.textContent)).toEqual(entries.map(entry => entry.label));
    }
  });

  test('keeps a short-frame legend vertical instead of expanding sideways', () => {
    const { chartStyle } = window.Shared;
    const entries = Array.from({ length: 6 }, (_, index) => ({
      key: `subject-${index + 1}`,
      label: `Subject ${index + 1}`,
      fill: '#0055cc'
    }));
    const layout = chartStyle.computeLegendLayout({
      entries,
      fontSize: 16,
      viewportHeight: 110
    });

    expect(layout.renderer.columnCount).toBe(1);
    expect(layout.renderer.width).toBeLessThan(200);
    expect(layout.renderer.height).toBeGreaterThan(layout.renderer.maxHeight);
  });

  test('uses one canonical horizontal gutter for axes and legends at every font size', () => {
    const { chartStyle } = window.Shared;
    const edge = chartStyle.GRAPH_HORIZONTAL_EDGE_PADDING_PX;

    expect(edge).toBe(8);
    expect(chartStyle.resolveGraphHorizontalEdgePadding()).toBe(edge);
    expect(chartStyle.resolveGraphHorizontalEdgePadding(22)).toBe(22);

    [10, 16, 24].forEach(fontSize => {
      const axisMetrics = chartStyle.createAxisMetrics(fontSize);
      const maxYLabelWidth = 37;
      const tickReserve = maxYLabelWidth + axisMetrics.tickLength + axisMetrics.tickLabelGap;

      [false, true].forEach(hasYTitle => {
        const hidden = chartStyle.computeBaseMargins({
          fontSize,
          legendWidth: 0,
          maxYLabelWidth,
          hasYTitle,
          axisMetrics
        });
        const visible = chartStyle.computeBaseMargins({
          fontSize,
          legendWidth: 180,
          maxYLabelWidth,
          hasYTitle,
          axisMetrics
        });
        const renderedLeftEdge = hasYTitle
          ? hidden.left - tickReserve - axisMetrics.axisTitleGap - fontSize
          : hidden.left - tickReserve;

        expect(renderedLeftEdge).toBeCloseTo(edge, 8);
        expect(hidden.right).toBeCloseTo(edge, 8);
        expect(visible.right - 180).toBeCloseTo(edge, 8);
        expect(visible.left).toBeCloseTo(hidden.left, 8);
      });
    });
  });

  test('tightens a staged legend reserve to the rendered legend edge at commit', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageLegendViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      legendWidth: 180
    });
    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    legend.setAttribute('data-legend-viewport-content', 'true');
    legend.setAttribute('transform', 'translate(650,40)');
    setLegendContentBounds(legend, { width: 100, height: 40 });
    svg.appendChild(legend);

    expect(projection.commit()).toBe(true);
    expect(svg.dataset.legendReserveWidth).toBe('118');
    expect(svg.dataset.graphContentReserveRight).toBe('118');
    expect(svg.getAttribute('viewBox')).toBe('0 0 758 400');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('118px');
  });

  test('preserves non-legend right reserves while tightening the rendered legend tail', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.createElement('div');
    const plot = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBox.appendChild(plot);
    plot.appendChild(svg);

    const projection = chartStyle.stageGraphContentViewport({
      svgBox,
      plot,
      svg,
      baseWidth: 640,
      baseHeight: 400,
      rightWidth: 240,
      legendWidth: 180
    });
    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    legend.setAttribute('data-legend-viewport-content', 'true');
    legend.setAttribute('transform', 'translate(710,40)');
    setLegendContentBounds(legend, { width: 100, height: 40 });
    svg.appendChild(legend);

    projection.commit();
    expect(svg.dataset.legendReserveWidth).toBe('118');
    expect(svg.dataset.graphContentReserveRight).toBe('178');
    expect(svg.getAttribute('viewBox')).toBe('0 0 818 400');
    expect(svgBox.style.getPropertyValue('--graph-content-extra-right')).toBe('178px');
  });

  test('preserves canonical plot height and varies width for equal-aspect plots', () => {
    const { chartStyle } = window.Shared;
    const margin = { top: 40, right: 8, bottom: 70, left: 80 };
    const fitted = chartStyle.fitPlotAspectPreservingHeight(640, 400, margin, 1);

    expect(fitted.margin.left).toBe(80);
    expect(fitted.margin.right).toBe(270);
    expect(fitted.plotW).toBe(290);
    expect(fitted.plotH).toBe(290);
    expect(fitted.rightExtension).toBe(0);
    expect(fitted.renderWidth).toBe(640);
  });

  test('extends only width when the requested aspect is wider than the frame', () => {
    const { chartStyle } = window.Shared;
    const margin = { top: 40, right: 8, bottom: 70, left: 80 };
    const fitted = chartStyle.fitPlotAspectPreservingHeight(640, 400, margin, 3);

    expect(fitted.margin).toEqual(margin);
    expect(fitted.plotW).toBe(870);
    expect(fitted.plotH).toBe(290);
    expect(fitted.rightExtension).toBe(318);
    expect(fitted.renderWidth).toBe(958);
  });

  test('shared legend renderer publishes deterministic local content bounds', () => {
    const { chartStyle } = window.Shared;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const renderer = chartStyle.createLegendRenderer({
      entries: [
        { label: 'Series A', fill: '#0066cc' },
        { label: 'Series B', fill: '#cc3300' }
      ],
      fontSize: 12
    });
    const legend = renderer.draw(svg, { x: 650, y: 40 });

    expect(legend.dataset.legendViewportContent).toBe('true');
    expect(legend.dataset.legendContentX).toBe('0');
    expect(legend.dataset.legendContentY).toBe('0');
    expect(Number(legend.dataset.legendContentWidth)).toBe(renderer.width);
    expect(Number(legend.dataset.legendContentHeight)).toBe(renderer.height);
    expect(Number(legend.dataset.legendContentFontSize)).toBe(renderer.fontSize);
  });

});
