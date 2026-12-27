describe('chartStyle proportional font resize tab-scoped isolation', () => {
  function setActiveTab(tabId){
    const tabs = Array.from(document.querySelectorAll('.workspace-tab[data-tab-id]'));
    tabs.forEach(btn => {
      const isActive = btn.dataset.tabId === tabId;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="workspaceTabsList" class="workspace-tabs-list">
        <button type="button" class="workspace-tab is-active" data-tab-id="tab-a" aria-selected="true"></button>
        <button type="button" class="workspace-tab" data-tab-id="tab-b" aria-selected="false"></button>
      </div>
      <div id="fontResizeSvg" class="svgbox"></div>
      <input id="fontResizeFont" type="range" value="12" min="6" max="36" />
    `;
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
  });

  test('same scope id does not share proportional font resize state across tabs', () => {
    const chartStyle = window.Shared?.chartStyle;
    const svgBox = document.getElementById('fontResizeSvg');
    const scopeId = 'boxGraphPanel';

    setActiveTab('tab-a');
    chartStyle.setProportionalFontResize(true, { scopeId, svgBox, force: true });
    expect(chartStyle.isProportionalFontResizeEnabled({ scopeId, svgBox })).toBe(true);

    setActiveTab('tab-b');
    expect(chartStyle.isProportionalFontResizeEnabled({ scopeId, svgBox })).toBe(false);
    chartStyle.setProportionalFontResize(true, { scopeId, svgBox, force: true });
    expect(chartStyle.isProportionalFontResizeEnabled({ scopeId, svgBox })).toBe(true);

    setActiveTab('tab-a');
    expect(chartStyle.isProportionalFontResizeEnabled({ scopeId, svgBox })).toBe(true);

    setActiveTab('tab-b');
    chartStyle.setProportionalFontResize(false, { scopeId, svgBox, force: true });
    expect(chartStyle.isProportionalFontResizeEnabled({ scopeId, svgBox })).toBe(false);

    setActiveTab('tab-a');
    expect(chartStyle.isProportionalFontResizeEnabled({ scopeId, svgBox })).toBe(true);
  });

  test('restores saved policy and registered control without rebasing fonts or broadcasting edits', () => {
    const { chartStyle } = window.Shared;
    const make = tabId => {
      const root = document.createElement('div');
      root.dataset.workspaceTabId = tabId;
      root.innerHTML = '<div class="svgbox"></div><input type="checkbox">';
      document.body.appendChild(root);
      const svgBox = root.firstChild, input = root.lastChild;
      Object.assign(svgBox.dataset, {
        resizerProportionalFontResizeScope: `boxGraphPanel::@tab:${tabId}`,
        resizerProportionalFontResize: 'true', fontBasePt: '7', fontDisplayPt: '9',
        resizerFontResizeBaseWidth: '336', resizerFontResizeBaseHeight: '300'
      });
      chartStyle.registerProportionalFontResizeControl(input, { svgBox, tabId });
      return {svgBox, input, tabId};
    };
    const a = make('tab-a'), b = make('tab-b');
    expect(a.input.checked).toBe(true);
    expect(b.input.checked).toBe(true);
    const listener = jest.fn();
    chartStyle.onProportionalFontResizeChange(listener, {origin: 'test'});
    a.svgBox.dataset.resizerProportionalFontResize = 'false';
    const before = {...a.svgBox.dataset};
    expect(chartStyle.restoreProportionalFontResize(a.svgBox, {tabId: a.tabId})).toBe(true);
    expect(a.input.checked).toBe(false);
    expect(chartStyle.isProportionalFontResizeEnabled(a)).toBe(false);
    expect(b.input.checked).toBe(true);
    expect(chartStyle.isProportionalFontResizeEnabled(b)).toBe(true);
    expect({...a.svgBox.dataset}).toEqual(before);
    expect(listener).not.toHaveBeenCalled();
  });

});
