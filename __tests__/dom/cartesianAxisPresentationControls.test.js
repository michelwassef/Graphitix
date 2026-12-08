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
    expect(host.querySelectorAll('select[aria-label]')).toHaveLength(2);
    expect(host.querySelector('[data-axis-presentation-field="gapPx"]').getAttribute('aria-label')).toBeTruthy();
  });

  test('role hiding disables selection without affecting the other owner', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.append(svg);
    const roles = model.createRoleGroups(svg, { frameStyle: 'offset', axisVisibility: 'y' }, { gap: 12 });
    expect(roles.x.getAttribute('display')).toBe('none');
    expect(roles.x.getAttribute('pointer-events')).toBe('none');
    expect(roles.y.hasAttribute('display')).toBe(false);
    expect(roles.y.getAttribute('transform')).toBe('translate(-12 0)');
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
