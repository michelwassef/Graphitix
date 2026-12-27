describe('fontControls rich math structure preservation', () => {
  const NS = 'http://www.w3.org/2000/svg';

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="workspaceTabsList" class="workspace-tabs-list">
        <button type="button" class="workspace-tab is-active" data-tab-id="tab-scatter-1" aria-selected="true"></button>
      </div>
      <div id="svgbox" class="svgbox" style="width: 100px; height: 100px;">
        <svg></svg>
      </div>
      <div class="workspace-toolbar">
        <div class="workspace-toolbar__section workspace-toolbar__section--dock">
          <button id="scatterFontHost" type="button">Font host</button>
        </div>
      </div>
    `;
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/fontControls.js');
    const svgBox = document.getElementById('svgbox');
    Object.assign(svgBox.dataset, {
      resizerProportionalFontResize: 'true',
      resizerDefaultWidth: '100',
      resizerDefaultHeight: '100',
      graphWidthPx: '100',
      graphHeightPx: '100',
      resizerAspectLocked: 'false',
      resizerLastAxis: 'x'
    });
  });

  test('applying a saved font style does not flatten rich power-of-ten runs', () => {
    const { chartStyle, fontControls } = window.Shared;
    fontControls.importScopeStyles('scatter', {
      xTick: { fontSize: '14px', fontSizeResizeReference: 1 }
    }, { prune: false });

    const svg = document.querySelector('#svgbox svg');
    const text = document.createElementNS(NS, 'text');
    svg.appendChild(text);
    chartStyle.setSvgMathText(text, '10⁻⁴');
    fontControls.markText(text, { scopeId: 'scatter', key: 'xTick', role: 'xTick' });

    const before = Array.from(text.children).map(node => node.textContent);
    fontControls.applySavedStyle(text);

    expect(Array.from(text.children).map(node => node.textContent)).toEqual(['10', '−4']);
    expect(text.children[1].getAttribute('data-math-script')).toBe('super');
    expect(text.children[1].getAttribute('font-size')).toBe('0.75em');
    expect(text.getAttribute('font-size')).toBe('14px');
    expect(chartStyle.readMathText(text)).toBe('10⁻⁴');
    expect(before).toEqual(['10', '−4']);
  });
});
