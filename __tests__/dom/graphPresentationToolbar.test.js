describe('Format toolbar graph presentation controls', () => {
  let toolbar;
  let panel;
  let host;
  let target;
  let tab;
  let positions;
  let layout;
  let commits;

  function field(name, role) {
    return role
      ? panel.ownerDocument.querySelector(`[data-title-position-role="${role}"][data-title-position-field="${name}"]`)
      : panel.ownerDocument.querySelector(`[data-legend-layout-field="${name}"]`);
  }

  function group(name) {
    return panel.ownerDocument.querySelector(`[data-presentation-panel="${name}"]`);
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    require('../../js/shared/workspaceToolbarAccess.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/datasetPresentation.js');
    require('../../js/shared/cartesianAxisPresentation.js');
    require('../../js/shared/graphPresentationToolbar.js');
    toolbar = window.Shared.graphPresentationToolbar;
    tab = { id: 'tab-1', type: 'scatter' };
    window.Main = { session: { getActiveTab: () => tab } };
    host = document.createElement('div');
    host.className = 'font-toolbar-host font-toolbar-host--visible';
    panel = document.createElement('div');
    panel.className = 'workspace-toolbar__panel font-controls-panel';
    panel.hidden = false;
    host.appendChild(panel);
    document.body.appendChild(host);
    host.append(...toolbar.ensure(panel));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    target = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    target.dataset.fontScope = 'scatter';
    target.dataset.fontRole = 'graphTitle';
    svg.appendChild(target);
    document.body.appendChild(svg);
    positions = {};
    layout = null;
    commits = [];
    toolbar.register('scatter', {
      titlePositions: () => ({ positions }),
      commitTitlePosition: (tabId, role, value) => {
        commits.push(['title', tabId, role, value]);
        positions = { ...positions, [role]: value };
      },
      legendLayout: () => ({ value: layout, available: true }),
      commitLegendLayout: (tabId, value) => {
        commits.push(['legendLayout', tabId, value]);
        layout = value;
      },
      legendEntries: () => ({
        tab, isActive: () => true, isLive: () => true, read: () => null,
        candidates: () => [
          { occurrenceId: 'entry-1', legendSlot: 0, label: 'Alpha', membershipEditable: true }
        ],
        captureInitialPayload: () => null, project: () => {}, afterCommit: () => {}
      })
    });
  });

  afterEach(() => {
    delete window.Main;
  });

  test('title and legend controls are dedicated panels after the Font panel', () => {
    const panels = toolbar.panels(panel);
    expect(panels).toEqual([group('title'), group('legend')]);
    expect(toolbar.ensure(panel)).toEqual(panels);
    expect(Array.from(host.children)).toEqual([panel, group('title'), group('legend')]);
    expect(group('title').querySelector('.workspace-toolbar__panel-title').textContent).toBe('Title');
    expect(group('legend').querySelector('.workspace-toolbar__panel-title').textContent).toBe('Legend');
    expect(group('title').classList.contains('graph-presentation-panel')).toBe(true);
    expect(group('legend').classList.contains('graph-presentation-panel')).toBe(true);
    expect(panel.querySelector('[data-graph-presentation-toolbar]')).toBeNull();
    expect(panel.querySelector('[data-presentation-panel]')).toBeNull();
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: false });
    expect(group('title').hidden).toBe(false);
    expect(group('legend').hidden).toBe(true);
  });

  test('legend appearance fields mount before the Legend panel layout controls', () => {
    const appearance = ['border', 'pattern', 'transparency'].map(key => {
      const field = document.createElement('label');
      field.dataset.legendAppearanceField = key;
      panel.appendChild(field);
      return field;
    });
    expect(toolbar.mountLegendAppearance(panel, appearance)).toBe(true);
    expect(toolbar.mountLegendAppearance(panel, appearance)).toBe(true);
    const row = group('legend').querySelector('.graph-presentation-panel__row');
    const order = Array.from(row.children).map(node => {
      if(node.dataset.legendAppearanceField) return node.dataset.legendAppearanceField;
      if(node.dataset.presentationEntries) return 'entries';
      return node.querySelector('[data-legend-layout-field]')?.dataset.legendLayoutField || '';
    });
    expect(order).toEqual([
      'border', 'pattern', 'transparency', 'entries',
      'sampleWidthPx', 'matchMarkers', 'sampleGapPx', 'rowSpacingMode',
      'rowGapPx', 'rowPitchPx', 'labelWidthPx', 'lineSpacingPx'
    ]);
    expect(panel.childElementCount).toBe(0);
    expect(panel.contains(appearance[0])).toBe(false);
    expect(appearance[0].parentNode).toBe(row);
  });

  test('title positions project and commit physical distances without mutating previous values', () => {
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: false });
    expect(field('mode', 'title').value).toBe('auto');
    expect(field('distance', 'title').hidden).toBe(true);

    field('mode', 'xLabel').value = 'outer-edge';
    field('mode', 'xLabel').dispatchEvent(new Event('change', { bubbles: true }));
    expect(commits).toEqual([['title', 'tab-1', 'xLabel',
      { mode: 'distance', reference: 'outer-edge', distancePx: 20 }]]);
    expect(field('distance', 'xLabel').hidden).toBe(false);
    expect(field('distance', 'xLabel').value).toBe('20');

    field('distance', 'xLabel').value = '32.64';
    field('distance', 'xLabel').dispatchEvent(new Event('change', { bubbles: true }));
    expect(positions.xLabel).toEqual({ mode: 'distance', reference: 'outer-edge', distancePx: 32.64 });
    expect(field('mode', 'xLabel').value).toBe('outer-edge');

    positions.yLabel = { x: 5, y: 3, relX: 0, relY: 0 };
    positions.title = { mode: 'distance', reference: 'center', distancePx: 18 };
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: false });
    expect(field('mode', 'yLabel').value).toBe('free');
    expect(field('mode', 'title').value).toBe('center');
    expect(field('distance', 'title').value).toBe('18');

    positions.title = { mode: 'distance', reference: 'outer-edge', distancePx: 12 };
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: false });
    expect(field('mode', 'title').value).toBe('center');
    expect(field('distance', 'title').value).toBe('12');

    field('mode', 'title').value = 'auto';
    field('mode', 'title').dispatchEvent(new Event('change', { bubbles: true }));
    expect(positions.title).toBeNull();
  });

  test('component title roles hide unsupported title position fields', () => {
    tab = { id: 'tab-pie', type: 'pie' };
    target.dataset.fontScope = 'pie';
    toolbar.register('pie', {
      titlePositions: () => ({ positions: { title: { mode: 'distance', reference: 'center', distancePx: 14 } }, roles: ['title'] }),
      commitTitlePosition: (tabId, role, value) => commits.push(['title', tabId, role, value])
    });
    toolbar.sync({ target, scopeId: 'pie', legendSelected: false });
    expect(group('title').hidden).toBe(false);
    expect(field('mode', 'title').hidden).toBe(false);
    expect(field('mode', 'title').value).toBe('center');
    expect(field('distance', 'title').hidden).toBe(false);
    expect(field('mode', 'xLabel').disabled).toBe(true);
    expect(field('mode', 'xLabel').closest('.graph-presentation-toolbar__field').hidden).toBe(true);
    expect(field('mode', 'yLabel').disabled).toBe(true);
    expect(field('mode', 'yLabel').closest('.graph-presentation-toolbar__field').hidden).toBe(true);
    field('distance', 'title').value = '22';
    field('distance', 'title').dispatchEvent(new Event('change', { bubbles: true }));
    expect(commits).toEqual([['title', 'tab-pie', 'title',
      { mode: 'distance', reference: 'center', distancePx: 22 }]]);
  });

  test('legend layout controls project authored values and couple the spacing constraint', () => {
    target.dataset.fontRole = 'legend';
    layout = { sampleWidthPx: 32, rowGapPx: 10 };
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: true });
    expect(group('title').hidden).toBe(true);
    expect(group('legend').hidden).toBe(false);
    expect(field('sampleWidthPx').closest('[data-presentation-panel="legend"]')).toBe(group('legend'));
    expect(field('sampleWidthPx').value).toBe('32');
    expect(field('rowSpacingMode').value).toBe('rowGapPx');
    expect(field('rowGapPx').disabled).toBe(false);
    expect(field('rowGapPx').value).toBe('10');
    expect(field('rowPitchPx').disabled).toBe(true);
    expect(field('rowPitchPx').closest('label').hidden).toBe(true);

    field('rowSpacingMode').value = 'rowPitchPx';
    field('rowSpacingMode').dispatchEvent(new Event('change', { bubbles: true }));
    expect(layout).toEqual({ sampleWidthPx: 32, rowPitchPx: 1 });
    expect(field('rowPitchPx').disabled).toBe(false);
    expect(field('rowPitchPx').value).toBe('1');
    expect(field('rowGapPx').closest('label').hidden).toBe(true);

    field('sampleGapPx').value = '16';
    field('sampleGapPx').dispatchEvent(new Event('change', { bubbles: true }));
    field('matchMarkers').checked = true;
    field('matchMarkers').dispatchEvent(new Event('change', { bubbles: true }));
    expect(layout).toEqual({ sampleWidthPx: 32, sampleGapPx: 16, matchMarkers: true, rowPitchPx: 1 });
    expect(field('rowSpacingMode').value).toBe('rowPitchPx');

    field('rowSpacingMode').value = 'auto';
    field('rowSpacingMode').dispatchEvent(new Event('change', { bubbles: true }));
    expect(layout).toEqual({ sampleWidthPx: 32, sampleGapPx: 16, matchMarkers: true });
    expect(field('rowPitchPx').closest('label').hidden).toBe(true);
  });

  test('legend entries open as a dropdown in the Legend panel', () => {
    target.dataset.fontRole = 'legend';
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: true });
    const toggle = group('legend').querySelector('[data-legend-entries-toggle]');
    const dropdown = group('legend').querySelector('[data-legend-membership-controls]');
    expect(toggle).not.toBeNull();
    expect(dropdown).not.toBeNull();
    expect(dropdown.hidden).toBe(true);
    expect(dropdown.closest('[data-presentation-panel="legend"]')).toBe(group('legend'));
    toggle.click();
    expect(dropdown.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(dropdown.querySelector('[data-legend-occurrence-id]')).not.toBeNull();
    const entriesField = toggle.closest('[data-presentation-entries]');
    expect(group('legend').contains(entriesField)).toBe(true);
    entriesField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dropdown.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  test('hiding the toolbar clears legend entry owner callbacks', () => {
    target.dataset.fontRole = 'legend';
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: true });
    group('legend').querySelector('[data-legend-entries-toggle]').click();
    const fields = group('legend').querySelector('.legend-occurrence-controls__fields');
    expect(typeof fields.onLegendMembershipChange).toBe('function');
    toolbar.hide();
    expect(fields.onLegendMembershipChange).toBeNull();
    expect(fields.onLegendTextChange).toBeNull();
    expect(fields.onLegendFontChange).toBeNull();
    expect(fields.refreshLegendFonts).toBeNull();
  });

  test('a redraw-detached target keeps the legend context and hides for non-SVG targets', () => {
    target.dataset.fontRole = 'legend';
    toolbar.sync({ target, scopeId: 'scatter', legendSelected: true });
    expect(group('legend').hidden).toBe(false);
    target.remove();
    toolbar.refresh();
    expect(group('legend').hidden).toBe(false);
    const notes = document.createElement('div');
    notes.contentEditable = 'true';
    document.body.appendChild(notes);
    toolbar.sync({ target: notes, scopeId: 'scatter', legendSelected: false });
    expect(group('title').hidden).toBe(true);
    expect(group('legend').hidden).toBe(true);
    expect(panel.dataset.graphPresentation).toBeUndefined();
  });
});
