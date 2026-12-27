describe('componentLayout root hydration', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="vennPage" class="workspace-page">
        <div class="wrap" style="display:flex;flex-direction:row">
          <div id="vennInputPanel" class="panel">
            <div id="vennTablePanel" class="venn-table-panel"></div>
            <details id="vennNumericMode"></details>
          </div>
          <div id="vennPanelResizer" class="panel-resizer"></div>
          <div id="vennGraphPanel" class="panel">
            <div class="svgbox"></div>
          </div>
        </div>
      </div>
    `;
    window.Shared = {
      chartStyle: {},
      graphSizing: {},
      isDebugEnabled: () => false
    };
    require('../../js/shared/componentLayout.js');
  });

  test('rendered theme marker and envelope are not restored from legacy root layout', () => {
    const root = document.getElementById('vennPage');
    const box = root.querySelector('.svgbox');
    box.dataset.colorScheme = 'normal-dark';
    box.dataset.graphContentEnvelope = 'true';
    window.Shared.componentLayout.hydrateRootFromState('venn', root, {
      version: 1, component: 'venn',
      svgBox: { dataset: { colorScheme: 'grayscale', graphContentEnvelope: 'false' } }
    });
    expect(box.dataset.colorScheme).toBe('normal-dark');
    expect(box.dataset.graphContentEnvelope).toBe('true');
  });

  test('applies the workspace split to Venn outer panels, not its nested table', () => {
    const root = document.getElementById('vennPage');
    const inputPanel = root.querySelector('#vennInputPanel');
    const table = root.querySelector('#vennTablePanel');
    const graphPanel = root.querySelector('#vennGraphPanel');

    window.Shared.componentLayout.hydrateRootFromState('venn', root, {
      version: 1,
      component: 'venn',
      workspace: { version: 1, tableFraction: 0.42 }
    });

    expect(inputPanel.style.flex).toBe('0.42 1 0px');
    expect(table.style.flex).toBe('');
    expect(Number(graphPanel.style.flexGrow)).toBeCloseTo(0.58);
  });
});



describe('componentLayout portable Match Styles intent', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Shared = {isDebugEnabled: () => false};
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/resizer.js');
    require('../../js/shared/graphSizing.js');
    require('../../js/shared/componentLayout.js');
  });

  function layout(id, width, font, options = {}) {
    const zoom = options.zoom || 1;
    return {
      version:1,component:'box',minSvgWidth:id === 'target' ? 110 : 220,
      workspace:{version:1,tableFraction:options.fraction ?? 0.4},
      graphView:{version:1,mode:'manual',zoomLevel:zoom},
      svgBox:{style:{width:`${width*zoom}px`,height:`${300*zoom}px`},dataset:{
        graphWidthPx:String(width),graphHeightPx:'300',resizerBaseWidth:String(width),resizerBaseHeight:'300',
        resizerDefaultWidth:'300',resizerDefaultHeight:'300',resizerMinWidth:'90',resizerMinHeight:'90',
        resizerMaxWidth:'900',resizerMaxHeight:'900',resizerZoomLevel:String(zoom),resizerAspectLocked:'false',
        resizerProportionalFontResize:options.proportional ? 'true':'false',
        resizerProportionalFontResizeScope:`boxGraphPanel::@tab:${id}`,
        workspaceTabId:id,fontBasePt:String(font),fontDisplayPt:String(font),
        resizerFontResizeBaseWidth:String(width),resizerFontResizeBaseHeight:'300',
        cartesianLegendOffsetX:id === 'target'?'10':'50',resizerUnlockedStyleScaleBase:id === 'target'?'1':'1.4'
      }},graphPanel:{dataset:{workspaceTabId:id}},tablePanel:{dataset:{workspaceTabId:id}}
    };
  }

  test('matches frame, viewing intent and panel split without importing foreign owner or font state', () => {
    const target=layout('target',300,12,{proportional:true,zoom:1.5});
    const source=layout('source',420,7,{fraction:0.65});
    source.graphView={version:1,mode:'fit'};
    source.workspace.lastExpandedTableFraction=0.65;
    source.svgBox.dataset.resizerDefaultWidth='500';
    const before=JSON.stringify([source,target]);
    const next=window.Shared.componentLayout.prepareMatchedLayout(target,{sourceLayout:source});
    expect(next.graphView).toEqual({version:1,mode:'fit'});
    expect(next.workspace).toEqual(source.workspace);
    expect(next.minSvgWidth).toBe(110);
    expect(next.svgBox.style).toMatchObject({width:'420px',height:'300px'});
    expect(next.svgBox.dataset).toMatchObject({graphWidthPx:'420',resizerBaseWidth:'420',
      resizerZoomLevel:'1',resizerDefaultWidth:'300',fontBasePt:'12',fontDisplayPt:'12',
      resizerProportionalFontResize:'true',resizerProportionalFontResizeScope:'boxGraphPanel::@tab:target',
      resizerFontResizeBaseWidth:'300',resizerFontResizeBaseHeight:'300',workspaceTabId:'target',
      cartesianLegendOffsetX:'10',resizerUnlockedStyleScaleBase:'1'});
    expect(next.graphPanel).toEqual(target.graphPanel);
    expect(JSON.stringify([source,target])).toBe(before);
  });

  test('font-only and combined choices rebase at the target prepared unzoomed frame', () => {
    const target=layout('target',300,12,{proportional:true,zoom:1.5});
    const source=layout('source',420,7,{zoom:2});
    const plan=window.Shared.componentLayout.prepareMatchedLayout;
    const fonts=plan(target,{fontPt:7});
    expect(fonts.graphView).toEqual(target.graphView);
    expect(fonts.svgBox.style).toEqual(target.svgBox.style);
    expect(fonts.svgBox.dataset).toMatchObject({fontBasePt:'7',fontDisplayPt:'7',resizerFontResizeBaseWidth:'300',resizerProportionalFontResize:'true'});
    const combined=plan(target,{sourceLayout:source,fontPt:7});
    expect(combined.svgBox.style).toMatchObject({width:'840px',height:'600px'});
    expect(combined.svgBox.dataset).toMatchObject({fontBasePt:'7',fontDisplayPt:'7',resizerFontResizeBaseWidth:'420',resizerFontResizeBaseHeight:'300',resizerProportionalFontResize:'true'});
    expect(target.svgBox.dataset.fontBasePt).toBe('12');
  });

  test('identical portable intent is a no-op despite different owner and typography', () => {
    const target=layout('target',300,12,{proportional:true});
    const source=layout('source',300,7);
    expect(window.Shared.componentLayout.prepareMatchedLayout(target,{sourceLayout:source})).toEqual(target);
  });

  test('requires real saved frame dimensions rather than default or active-owner fallback', () => {
    const target=layout('target',300,12);
    const plan=window.Shared.componentLayout.prepareMatchedLayout;
    expect(plan(target,{sourceLayout:{svgBox:{dataset:{resizerDefaultWidth:'300',resizerDefaultHeight:'300'}}}})).toBeNull();
    expect(plan(null,{fontPt:7})).toBeNull();
    expect(plan(target,{fontPt:NaN})).toBeNull();
  });

  test('matches legacy panel split and viewing intent without copying panel owner metadata', () => {
    const target=layout('target',300,12,{zoom:1.5});
    const source=layout('source',300,7,{zoom:2});
    delete source.graphView;
    delete source.workspace;
    source.tablePanel.style={width:'200px'};
    source.graphPanel.style={width:'600px'};
    const next=window.Shared.componentLayout.prepareMatchedLayout(target,{sourceLayout:source});
    expect(next.workspace).toEqual({version:1,tableFraction:0.25});
    expect(next.graphView).toEqual({version:1,mode:'manual',zoomLevel:2});
    expect(next.svgBox.style.width).toBe('600px');
    expect(next.graphPanel.dataset).toEqual(target.graphPanel.dataset);
  });
});
