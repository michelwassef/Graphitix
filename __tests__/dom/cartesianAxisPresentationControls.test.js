'use strict';

describe('2D Cartesian axis editor', () => {
  let model;
  let editor;
  beforeEach(() => {
    jest.resetModules();
    delete window.Shared;
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    require('../../js/shared/cartesianAxisPresentation.js');
    require('../../js/shared/cartesianAxisPresentationControls.js');
    model = window.Shared.cartesianAxisPresentation;
    editor = window.Shared.cartesianAxisPresentationControls;
  });

  test('mount is idempotent and each owner has independent controls', () => {
    const a = document.querySelector('#a');
    const b = document.querySelector('#b');
    editor.mount(a);
    editor.mount(a);
    editor.mount(b);
    expect(a.querySelectorAll('[data-axis-presentation-field="frameStyle"]')).toHaveLength(1);
    editor.project(a, { frameStyle: 'inward', axisVisibility: 'neither', scaleBars: { enabled: true } });
    editor.project(b, { frameStyle: 'none', axisVisibility: 'both' });
    expect(editor.read(a).frameStyle).toBe('inward');
    expect(editor.read(b).frameStyle).toBe('none');
    expect(editor.read(a).scaleBars.enabled).toBe(true);
    expect(editor.read(b).scaleBars.enabled).toBe(false);
  });

  test('conditional options and accessibility reflect frame and visibility', () => {
    const host = document.querySelector('#a');
    editor.project(host, { frameStyle: 'offset', axisVisibility: 'x', offset: { mode: 'manual', gapPx: 16 } });
    expect(host.querySelector('details').hidden).toBe(false);
    expect(host.querySelector('[data-axis-presentation-conditional="offset"]').hidden).toBe(false);
    expect(host.querySelector('[data-axis-presentation-conditional="scaleBars"]').hidden).toBe(false);
    expect(editor.read(host).offset.gapPx).toBe(16);
    editor.project(host, model.normalize({ frameStyle: 'none', axisVisibility: 'both' }));
    expect(host.querySelector('details').hidden).toBe(true);
    expect(host.querySelectorAll('.cartesian-axis-presentation__row select[aria-label]')).toHaveLength(2);
    expect(host.querySelector('[data-axis-presentation-field="gapPx"]').getAttribute('aria-label')).toBeTruthy();
  });

  test('role hiding disables selection without affecting the other owner', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.append(svg);
    const roles = model.createRoleGroups(svg, { frameStyle: 'offset', axisVisibility: 'y' }, { gap: 12 });
    expect(roles.x.getAttribute('display')).toBe('none');
    expect(roles.x.getAttribute('pointer-events')).toBe('none');
    expect(roles.y.hasAttribute('display')).toBe(false);
    expect(roles.y.parentNode.getAttribute('transform')).toBe('translate(-12 0)');
    expect(roles.xTitle.hasAttribute('display')).toBe(false);
    expect(roles.yTitle.hasAttribute('display')).toBe(false);
    expect(svg.querySelector('[data-axis-presentation-role="x"]').hasAttribute('display')).toBe(false);
  });

  test.each(['both', 'x', 'y', 'neither'])('axis visibility %s keeps title layers independent', axisVisibility => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const roles = model.createRoleGroups(svg, { frameStyle: 'offset', axisVisibility }, { gap: 10 });
    const expected = { x: axisVisibility === 'both' || axisVisibility === 'x', y: axisVisibility === 'both' || axisVisibility === 'y' };

    for(const axis of ['x', 'y']){
      const role = svg.querySelector(`[data-axis-presentation-role="${axis}"]`);
      expect(role.getAttribute('transform')).toBe(axis === 'x' ? 'translate(0 10)' : 'translate(-10 0)');
      expect(role.getAttribute('display')).toBeNull();
      expect(role.querySelector('[data-axis-presentation-layer="geometry"]').getAttribute('display'))
        .toBe(expected[axis] ? null : 'none');
      expect(role.querySelector('[data-axis-presentation-layer="title"]').getAttribute('display')).toBeNull();
      expect(roles[axis]).toBe(role.querySelector('[data-axis-presentation-layer="geometry"]'));
      expect(roles[`${axis}Title`]).toBe(role.querySelector('[data-axis-presentation-layer="title"]'));
    }
  });

  test('published scale-bar diagnostics follow the rendered owner and survive SVG restoration', () => {
    const a = document.querySelector('#a');
    const b = document.querySelector('#b');
    for(const root of [a,b]) root.innerHTML = '<div data-cartesian-axis-presentation-host="line"></div><svg id="lineSvg"></svg>';
    const host = root => root.querySelector('[data-cartesian-axis-presentation-host]');
    const value = {axisVisibility:'neither', scaleBars:{enabled:true,bars:{x:{length:2},y:{length:100}}}};
    editor.project(host(a),value);
    editor.project(host(b),value);
    const svg = a.querySelector('svg');
    const p = model.plan(value,{plotRect:{x:50,y:20,width:240,height:140},yUnitPx:10});
    model.paint(p,{parent:svg});
    expect(p.scaleBarStatus).toEqual({x:'unrepresentable-length',y:'exceeds-plot'});
    editor.projectPublishedBars(a,'line');
    const message = (root,axis) => root.querySelector(`[data-scale-bar-render-status-message="${axis}"]`);
    expect(message(a,'x').textContent).toContain('linear, unbroken');
    expect(message(a,'y').textContent).toContain('exceeds the plot span');
    expect(message(b,'x').hidden).toBe(true);
    expect(svg.querySelectorAll('[data-presentation-part="scale-bar"]')).toHaveLength(0);
    b.querySelector('svg').replaceWith(svg.cloneNode(true));
    editor.projectPublishedBars(b,'line');
    expect(message(b,'y').textContent).toBe(message(a,'y').textContent);
    expect(editor.read(host(b)).scaleBars.bars.y.length).toBe(100);
  });

  test('effective length guidance removes floating-point noise without rounding the step base',()=>{
    const root=document.querySelector('#a');
    root.innerHTML='<div data-cartesian-axis-presentation-host="line"></div><svg id="lineSvg"></svg>';
    const host=root.firstElementChild;
    editor.project(host,{axisVisibility:'neither',scaleBars:{enabled:true,axes:'x'}});
    const svg=root.querySelector('svg');
    const exact=5.000000000000001;
    svg.setAttribute('data-scale-bar-render-status-x','rendered');
    svg.setAttribute('data-scale-bar-effective-units-x',String(exact));
    const bar=document.createElementNS(svg.namespaceURI,'line');
    bar.setAttribute('data-presentation-part','scale-bar');
    bar.setAttribute('data-frame-edge','x');
    svg.append(bar);
    editor.projectPublishedBars(root,'line');
    const input=host.querySelector('[data-axis-presentation-field="scaleBarXLength"]');
    expect(host.querySelector('[data-scale-bar-render-status-message="x"]').textContent).toContain('Effective length: 5 axis units.');
    expect(input.value).toBe('');
    expect(window.Shared.chartStyle.dimensionField.stepBase(input)).toBe(exact);
    expect(editor.read(host).scaleBars.bars?.x?.length).toBeUndefined();
  });

  test('independent scale-bar axes and end caps are ordinary editable owner settings', () => {
    const a = document.querySelector('#a');
    const b = document.querySelector('#b');
    editor.project(a, { axisVisibility: 'neither', scaleBars: { enabled: true, axes: 'x', endCaps: false } });
    editor.project(b, { axisVisibility: 'neither', scaleBars: { enabled: true } });
    const field = (host, key) => host.querySelector(`[data-axis-presentation-field="${key}"]`);
    expect(field(a, 'scaleBarAxes').value).toBe('x');
    expect(field(a, 'scaleBarCaps').checked).toBe(false);
    expect(field(b, 'scaleBarAxes').value).toBe('both');
    expect(field(b, 'scaleBarCaps').checked).toBe(true);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const options = { plotRect: { x: 50, y: 20, width: 240, height: 140 }, xTicks: [50, 110, 170], yTicks: [20, 55, 90] };
    const paint = value => model.paint(model.plan(value, options), { parent: svg, strokeWidth: 2.88 });
    const x = paint(editor.read(a));
    expect(x.querySelectorAll('[data-presentation-part="scale-bar"]')).toHaveLength(1);
    expect(x.querySelector('[data-presentation-part="scale-bar"]').getAttribute('data-frame-edge')).toBe('x');
    expect(x.querySelector('[data-presentation-part="scale-bar"]').getAttribute('stroke-linecap')).toBe('butt');
    expect(x.querySelectorAll('[data-presentation-part="scale-bar-cap"]')).toHaveLength(0);
    const legacy = paint(editor.read(b));
    expect(legacy.querySelectorAll('[data-presentation-part="scale-bar"]')).toHaveLength(2);
    expect(legacy.querySelectorAll('[data-presentation-part="scale-bar-cap"]')).toHaveLength(4);
    field(a, 'scaleBarAxes').value = 'y';
    field(a, 'scaleBarCaps').checked = true;
    expect(editor.read(a).scaleBars).toEqual({ enabled: true, axes: 'y' });
    expect(editor.read(b).scaleBars).toEqual({ enabled: true });
    field(a, 'axisVisibility').value = 'x';
    editor.refreshConditional(a);
    expect(editor.read(a).scaleBars).toEqual({ enabled: true });
    expect(a.querySelector('[data-axis-presentation-conditional="scaleBarAxes"]').hidden).toBe(true);
  });

  test('shared-corner bar placement is physical, owner-local and resettable', () => {
    const host = document.querySelector('#a');
    const original = { axisVisibility: 'neither', scaleBars: { enabled: true, endCaps: false } };
    editor.project(host, original);
    const field = name => host.querySelector(`[data-axis-presentation-field="${name}"]`);
    field('scaleBarPositionMode').value = 'manual';
    field('scaleBarX').value = '-24';
    field('scaleBarY').value = '20.5';
    const edited = editor.read(host, original);
    expect(edited.scaleBars.position).toEqual({ xPx: -24, yPx: 20.5 });
    const parent = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const options = { plotRect: { x: 50, y: 20, width: 240, height: 140 }, xTicks: [50, 110], yTicks: [20, 55] };
    const group = model.paint(model.plan(edited, options), { parent });
    const bars = [...group.querySelectorAll('[data-presentation-part="scale-bar"]')];
    expect(bars.map(bar => ['x1','y1','x2','y2'].map(key => Number(bar.getAttribute(key))))).toEqual([
      [26, 180.5, 86, 180.5], [26, 180.5, 26, 145.5]
    ]);
    expect(original.scaleBars.position).toBeUndefined();
    editor.project(host, edited);
    expect(field('scaleBarX').value).toBe('-24');
    field('scaleBarPositionMode').value = 'auto';
    expect(editor.read(host, edited).scaleBars).toEqual(original.scaleBars);
  });

  test('independent origins and data lengths survive editing, resizing and owner projection', () => {
    const a=document.querySelector('#a'), b=document.querySelector('#b');
    const original={axisVisibility:'neither',scaleBars:{enabled:true,endCaps:false}};
    editor.project(a,original); editor.project(b,original);
    const field=(host,key)=>host.querySelector(`[data-axis-presentation-field="${key}"]`);
    field(a,'scaleBarXAnchorMode').value='manual';field(a,'scaleBarYAnchorMode').value='manual';
    for(const [key,value] of Object.entries({XLength:3,XAnchorX:18,XAnchorY:20,YLength:5,YAnchorX:-22,YAnchorY:-8})){
      field(a,'scaleBar'+key).value=String(value);
    }
    const edited=editor.read(a,original);
    expect(edited.scaleBars.bars).toEqual({x:{anchor:{xPx:18,yPx:20},length:3},y:{anchor:{xPx:-22,yPx:-8},length:5}});
    expect(editor.read(b,original).scaleBars).toEqual(original.scaleBars);
    editor.project(a,edited);
    expect(editor.read(a,edited)).toEqual(edited);
    const parent=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const capture=(width,height)=>{
      const rect={x:50,y:20,width,height};
      const p=model.plan(edited,{plotRect:rect,xUnitPx:width/12,yUnitPx:height/10});
      const group=model.paint(p,{parent});
      return [...group.querySelectorAll('[data-presentation-part="scale-bar"]')].map(n=>['x1','y1','x2','y2'].map(k=>Number(n.getAttribute(k))));
    };
    expect(capture(240,140)).toEqual([[68,180,128,180],[28,152,28,82]]);
    expect(capture(480,280)).toEqual([[68,320,188,320],[28,292,28,152]]);
    expect(model.plan(edited,{plotRect:{x:50,y:20,width:240,height:140},xTicks:[50,110],yTicks:[20,55]}).scaleBars).toEqual({x:null,y:null});
    field(a,'scaleBarXAnchorMode').value='inherit';field(a,'scaleBarYAnchorMode').value='inherit';
    for(const key of ['XLength','XAnchorX','XAnchorY','YLength','YAnchorX','YAnchorY']) field(a,'scaleBar'+key).value='';
    expect(editor.read(a,edited).scaleBars).toEqual(original.scaleBars);
  });

  test('automatic corner and manual bar overrides retain distinct owner semantics', () => {
    const a=document.querySelector('#a'), b=document.querySelector('#b');
    const automaticPosition={xPx:-89.76,yPx:83.04};
    const original={axisVisibility:'neither',scaleBars:{enabled:true,endCaps:false,automaticPosition,
      bars:{x:{anchor:{xPx:-67.52,yPx:65.28}}}}};
    const field=(host,key)=>host.querySelector(`[data-axis-presentation-field="${key}"]`);
    editor.project(a,original); editor.project(b,{axisVisibility:'neither',scaleBars:{enabled:true}});
    expect(field(a,'scaleBarPositionMode').value).toBe('auto');
    expect(field(a,'scaleBarXAnchorX').value).toBe('-67.52');
    expect(field(a,'scaleBarYAnchorX').value).toBe('');
    expect(a.querySelector('[data-scale-bar-effective-origin="x"]').textContent).toBe('Effective origin (independent): X -67.52 px, Y 65.28 px');
    expect(a.querySelector('[data-scale-bar-effective-origin="y"]').textContent).toBe('Effective origin (automatic): X -89.76 px, Y 83.04 px');
    expect(b.querySelector('[data-scale-bar-effective-origin="y"]').textContent).not.toContain('-89.76');
    expect(editor.read(a,original)).toEqual(model.normalize(original));
    const parent=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const capture=(value,height)=>{
      const rect={x:120,y:20,width:192,height};
      const group=model.paint(model.plan(value,{plotRect:rect,xIntervalPx:64,yIntervalPx:height/3}),{parent});
      return [...group.querySelectorAll('[data-presentation-part="scale-bar"]')].map(n=>
        ['x1','y1','x2','y2'].map(key=>Number(Number(n.getAttribute(key)).toFixed(8))));
    };
    expect(capture(original,192)).toEqual([[52.48,277.28,116.48,277.28],[30.24,295.04,30.24,231.04]]);
    expect(capture(original,288)).toEqual([[52.48,373.28,116.48,373.28],[30.24,391.04,30.24,295.04]]);
    field(a,'scaleBarXAnchorMode').value='inherit';
    const reset=editor.read(a,original);
    expect(reset.scaleBars).toEqual({enabled:true,endCaps:false,automaticPosition});
    editor.project(a,reset);
    expect(a.querySelector('[data-scale-bar-effective-origin="x"]').textContent).toContain('(automatic): X -89.76 px');
    expect(capture(reset,192)).toEqual([[30.24,295.04,94.24,295.04],[30.24,295.04,30.24,231.04]]);
    field(a,'scaleBarYAnchorMode').value='manual';field(a,'scaleBarYAnchorY').value='70';
    expect(editor.read(a,reset).scaleBars.bars).toEqual({y:{anchor:{xPx:-89.76,yPx:70}}});
    expect(editor.read(b).scaleBars).toEqual({enabled:true});
    expect(original.scaleBars.bars.x.anchor).toEqual({xPx:-67.52,yPx:65.28});
  });

  test('categorical axes have no numeric scale-bar editor; flipping preserves the owner setting', () => {
    const host = document.querySelector('#a');
    const original = {axisVisibility:'neither',scaleBars:{enabled:true,axes:'y',bars:{y:{length:2}}}};
    const fields = axis => host.querySelector(`[data-scale-bar-axis="${axis}"]`);
    const select = () => host.querySelector('[data-axis-presentation-field="scaleBarAxes"]');
    editor.project(host,original,{numericX:false});
    expect(fields('x').hidden).toBe(true);
    expect(fields('y').hidden).toBe(false);
    expect(select().querySelector('[value="x"]').disabled).toBe(true);
    expect(editor.read(host,original)).toEqual(model.normalize(original));
    editor.project(host,original,{numericY:false});
    expect(fields('y').hidden).toBe(true);
    expect(select().querySelector('[value="y"]').disabled).toBe(true);
    expect(editor.read(host,original)).toEqual(model.normalize(original));
    select().value='x';
    editor.refreshConditional(host);
    expect(fields('x').hidden).toBe(false);
    expect(editor.read(host,original).scaleBars).toEqual({enabled:true,axes:'x',bars:{y:{length:2}}});
  });

  test('explicit minor appearance is applied to the matching mirrored axis only', () => {
    const parent = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const plan = model.plan({frameStyle: 'mirrored'}, {plotRect: {x: 50, y: 20, width: 240, height: 140}, xTicks: [50, 110, 170, 230, 290], yTicks: [20, 55, 90, 125, 160],
      xMinorTicks: [65], yMinorTicks: [40], xMinorTickLength: 4.48, yMinorTickLength: 3});
    const style = {length: 4.48, strokeWidth: 1.9168, opacity: 1, strokeLinecap: 'butt'};
    model.paint(plan, {parent, stroke: '#000', strokeWidth: 1.9168, minorTickStyles: {x: style}});
    const x = parent.querySelector('[data-presentation-part="mirror-minor-tick"][data-frame-edge="top"]');
    const y = parent.querySelector('[data-presentation-part="mirror-minor-tick"][data-frame-edge="right"]');
    expect(Math.abs(Number(x.getAttribute('y2')) - Number(x.getAttribute('y1')))).toBeCloseTo(4.48, 12);
    expect(x.getAttribute('stroke-width')).toBe('1.9168');
    expect(x.getAttribute('opacity')).toBe('1');
    expect(x.getAttribute('stroke-linecap')).toBe('butt');
    expect(y.getAttribute('stroke-width')).toBeNull();
    expect(y.getAttribute('opacity')).toBeNull();
    expect(y.getAttribute('stroke-linecap')).toBe('square');
    expect(Math.abs(Number(y.getAttribute('x2')) - Number(y.getAttribute('x1')))).toBe(3);
  });

  test('edge-relative major style preserves exact reach and leaves the other mirrored axis unchanged', () => {
    const parent = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const plan = model.plan({frameStyle: 'mirrored'}, {
      plotRect: {x: 50, y: 20, width: 240, height: 140},
      xTicks: [50, 110, 170], yTicks: [20, 55, 90], xTickLength: 7.2, yTickLength: 6
    });
    const style = {length: 8.16, strokeWidth: 1.92, opacity: 1, strokeLinecap: 'butt'};
    model.paint(plan, {parent, strokeWidth: 1.92, majorTickStyles: {x: style}});
    const top = [...parent.querySelectorAll('[data-presentation-part="mirror-tick"][data-frame-edge="top"]')];
    const right = [...parent.querySelectorAll('[data-presentation-part="mirror-tick"][data-frame-edge="right"]')];
    expect(top).toHaveLength(3);
    expect(right).toHaveLength(3);
    for(const mark of top){
      expect(Math.abs(Number(mark.getAttribute('y2')) - Number(mark.getAttribute('y1')))).toBeCloseTo(8.16, 12);
      expect(mark.getAttribute('stroke-width')).toBe('1.92');
      expect(mark.getAttribute('stroke-linecap')).toBe('butt');
      expect(mark.getAttribute('opacity')).toBe('1');
    }
    for(const mark of right){
      expect(Math.abs(Number(mark.getAttribute('x2')) - Number(mark.getAttribute('x1')))).toBe(6);
      expect(mark.getAttribute('stroke-width')).toBeNull();
      expect(mark.getAttribute('stroke-linecap')).toBe('square');
      expect(mark.getAttribute('opacity')).toBeNull();
    }
  });

  test('shared frame paints both major and minor mirrored ticks with inward direction', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.append(svg);
    const plan = model.plan({ frameStyle: 'inward' }, {
      plotRect: { x: 10, y: 20, width: 100, height: 80 },
      xTicks: [10, 60, 110], yTicks: [20, 60, 100],
      xMinorTicks: [35], yMinorTicks: [40], xTickLength: 8, yTickLength: 9,
      xMinorTickLength: 4, yMinorTickLength: 5
    });
    model.paint(plan, { parent: svg });
    expect(svg.querySelectorAll('[data-presentation-part="mirror-tick"]')).toHaveLength(6);
    expect(svg.querySelectorAll('[data-presentation-part="mirror-minor-tick"]')).toHaveLength(2);
    const top = svg.querySelector('[data-frame-edge="top"][data-presentation-part="mirror-tick"]');
    expect(Number(top.getAttribute('y2'))).toBeGreaterThan(Number(top.getAttribute('y1')));
  });
});
