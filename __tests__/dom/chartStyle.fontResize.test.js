describe('chartStyle proportional font resize behavior', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="testContainer">
        <div id="testSvg" class="svgbox"></div>
        <input id="testFont" type="range" value="12" min="6" max="36" />
      </div>
    `;
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
  });

  test.each([false, true])('font candidate preparation leaves committed metadata intact (manual baseline: %s)', pending => {
    const { chartStyle } = window.Shared;
    const svgBox = document.getElementById('testSvg');
    const input = document.getElementById('testFont');
    Object.assign(svgBox.dataset, { resizerRenderedRawStyleScale: '1', resizerRenderedStyleScale: '1',
      resizerDefaultWidth: '300', resizerDefaultHeight: '300', resizerProportionalFontResize: 'true',
      resizerAspectLocked: 'true', resizerFontResizeBaseWidth: '300', resizerFontResizeBaseHeight: '300', fontBasePt: '12' });
    if(pending) Object.assign(input.dataset, { fontBasePt: '15', fontDisplayPt: '15', fontResizeBaselinePending: 'true' });
    const before = svgBox.outerHTML;
    const inputBefore = input.outerHTML;
    const opts = { svgBox, input, rawSize: pending ? 15 : 12, width: 255, height: 334, zoomScale: 1 };
    const prepared = chartStyle.prepareScaledFontSize(opts);
    const projected = chartStyle.projectPreparedFontSizeDataset(prepared, svgBox, { ...svgBox.dataset });
    expect(svgBox.outerHTML).toBe(before);
    expect(input.outerHTML).toBe(inputBefore);
    expect(chartStyle.projectPreparedFontSizeDataset(prepared, document.createElement('div'), {})).toBeNull();
    expect(chartStyle.publishPreparedFontSize({ ...prepared })).toBe(false);
    expect(projected.resizerRenderedRawStyleScale).toBe(String(prepared.scaleInfo.rawStyleScale));
    if(pending){
      expect(prepared.scaleInfo.fontResizeScale).toBe(1);
      expect(projected.fontBasePt).toBe('15');
      expect(projected.resizerFontResizeBaseWidth).toBe('255');
      expect(projected.resizerFontResizeBaseHeight).toBe('334');
    }
    expect(chartStyle.publishPreparedFontSize(prepared)).toBe(true);
    expect({ ...svgBox.dataset }).toEqual(projected);
    expect(input.dataset.fontDisplayPt).toBe(String(prepared.displayPt));
    expect(input.dataset.fontResizeBaselinePending).toBeUndefined();
    expect(chartStyle.publishPreparedFontSize(prepared)).toBe(false);
  });

  test('proportional font resize is opt-in and independent from lock ratio', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.getElementById('testSvg');
    const fontInput = document.getElementById('testFont');
    const scopeId = 'testScope';

    svgBox.dataset.resizerResized = 'true';
    svgBox.dataset.resizerProportionalFontResizeScope = scopeId;
    svgBox.dataset.resizerProportionalFontResize = 'false';
    svgBox.dataset.resizerAspectLocked = 'false';
    svgBox.dataset.resizerLastAxis = 'x';
    svgBox.dataset.resizerUnlockedStyleScaleBase = '1';
    fontInput.dataset.fontBasePt = fontInput.value;

    chartStyle.setProportionalFontResize(false, { scopeId, svgBox, force: true });

    const defaultWidth = 600;
    const defaultHeight = 400;
    const resizedWidth = 900;
    const resizedHeight = 400;

    const disabled = chartStyle.prepareScaledFontSize({
      rawSize: fontInput.value,
      width: resizedWidth,
      height: resizedHeight,
      defaultWidth,
      defaultHeight,
      svgBox,
      input: fontInput,
      scopeId
    });
    expect(chartStyle.publishPreparedFontSize(disabled)).toBe(true);

    expect(disabled.proportionalFontResize).toBe(false);
    expect(disabled.scaledPx).toBeCloseTo(disabled.px, 5);
    expect(disabled.scaleInfo.styleScale).toBeCloseTo(1, 5);
    expect(disabled.scaleInfo.fontResizeScale).toBeCloseTo(1.5, 5);

    chartStyle.setProportionalFontResize(true, { scopeId, svgBox, force: true });

    const enabled = chartStyle.prepareScaledFontSize({
      rawSize: fontInput.value,
      width: resizedWidth,
      height: resizedHeight,
      defaultWidth,
      defaultHeight,
      svgBox,
      input: fontInput,
      scopeId
    });
    expect(chartStyle.publishPreparedFontSize(enabled)).toBe(true);

    expect(enabled.proportionalFontResize).toBe(true);
    expect(enabled.scaledPx).toBeCloseTo(Math.round(enabled.px * 1.5), 5);

    svgBox.dataset.resizerAspectLocked = 'true';
    svgBox.dataset.resizerLastAxis = 'both';
    delete svgBox.dataset.resizerUnlockedStyleScaleBase;
    const enabledAspectLocked = chartStyle.prepareScaledFontSize({
      rawSize: fontInput.value,
      width: resizedWidth,
      height: 600,
      defaultWidth,
      defaultHeight,
      svgBox,
      input: fontInput,
      scopeId
    });
    expect(chartStyle.publishPreparedFontSize(enabledAspectLocked)).toBe(true);

    expect(enabledAspectLocked.proportionalFontResize).toBe(true);
    expect(enabledAspectLocked.scaleInfo.aspectLocked).toBe(true);
    expect(enabledAspectLocked.scaleInfo.fontResizeScale).toBeCloseTo(1.5, 5);
    expect(enabledAspectLocked.scaledPx).toBeCloseTo(Math.round(enabledAspectLocked.px * 1.5), 5);
  });


  test('toggle commits the current displayed font size and current graph size as the next baseline', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.getElementById('testSvg');
    const fontInput = document.getElementById('testFont');
    const scopeId = 'testScope';
    const defaultWidth = 600;
    const defaultHeight = 400;

    svgBox.dataset.resizerProportionalFontResizeScope = scopeId;
    svgBox.dataset.resizerAspectLocked = 'false';
    svgBox.dataset.resizerLastAxis = 'x';
    svgBox.dataset.resizerBaseWidth = String(defaultWidth);
    svgBox.dataset.resizerBaseHeight = String(defaultHeight);
    fontInput.dataset.fontBasePt = '12';

    chartStyle.setProportionalFontResize(true, { scopeId, svgBox, force: true });
    const shrunk = chartStyle.prepareScaledFontSize({
      rawSize: fontInput.value,
      width: 300,
      height: defaultHeight,
      defaultWidth,
      defaultHeight,
      svgBox,
      input: fontInput,
      scopeId
    });
    expect(chartStyle.publishPreparedFontSize(shrunk)).toBe(true);

    expect(shrunk.proportionalFontResize).toBe(true);
    expect(shrunk.displayPt).toBeCloseTo(6, 1);

    svgBox.dataset.resizerBaseWidth = '300';
    svgBox.dataset.resizerBaseHeight = String(defaultHeight);
    chartStyle.setProportionalFontResize(false, { scopeId, svgBox });

    const disabledAfterToggle = chartStyle.prepareScaledFontSize({
      rawSize: fontInput.value,
      width: 900,
      height: defaultHeight,
      defaultWidth,
      defaultHeight,
      svgBox,
      input: fontInput,
      scopeId
    });
    expect(chartStyle.publishPreparedFontSize(disabledAfterToggle)).toBe(true);

    expect(disabledAfterToggle.proportionalFontResize).toBe(false);
    expect(disabledAfterToggle.displayPt).toBeCloseTo(shrunk.displayPt, 5);
    expect(Number(svgBox.dataset.fontBasePt)).toBeCloseTo(shrunk.displayPt, 5);

    svgBox.dataset.resizerBaseWidth = '900';
    chartStyle.setProportionalFontResize(true, { scopeId, svgBox });
    const enlargedFromCommittedBaseline = chartStyle.prepareScaledFontSize({
      rawSize: fontInput.value,
      width: 1200,
      height: defaultHeight,
      defaultWidth,
      defaultHeight,
      svgBox,
      input: fontInput,
      scopeId
    });
    expect(chartStyle.publishPreparedFontSize(enlargedFromCommittedBaseline)).toBe(true);

    expect(enlargedFromCommittedBaseline.proportionalFontResize).toBe(true);
    const expectedRoundedPt = chartStyle.pxToPt(Math.round(chartStyle.ptToPx(shrunk.displayPt) * (1200 / 900)));
    expect(enlargedFromCommittedBaseline.displayPt).toBeCloseTo(expectedRoundedPt, 5);
  });

  test('aspect lock style baseline preserves non-text style scale while exposing raw font resize scale', () => {
    const { chartStyle } = window.Shared;
    const svgBox = document.getElementById('testSvg');

    const rawScale = Math.sqrt((566 / 427) * (340 / 427));
    svgBox.dataset.resizerAspectLocked = 'true';
    svgBox.dataset.resizerLockedStyleScaleBase = String(rawScale);

    const initial = chartStyle.computeResizeScale({
      width: 566,
      height: 340,
      defaultWidth: 427,
      defaultHeight: 427,
      svgBox
    });
    expect(svgBox.dataset.resizerRenderedRawStyleScale).toBeUndefined();
    const prepared = chartStyle.prepareScaledFontSize({ rawSize: 12, width: 566, height: 340, defaultWidth: 427, defaultHeight: 427, svgBox });
    expect(chartStyle.publishPreparedFontSize(prepared)).toBe(true);
    expect(Number(svgBox.dataset.resizerRenderedRawStyleScale)).toBeCloseTo(rawScale, 5);
    expect(Number(svgBox.dataset.resizerRenderedStyleScale)).toBeCloseTo(1, 5);
    const tinyResize = chartStyle.computeResizeScale({
      width: 563,
      height: 338,
      defaultWidth: 427,
      defaultHeight: 427,
      svgBox
    });

    expect(initial.styleScale).toBeCloseTo(1, 5);
    expect(initial.fontResizeScale).toBeCloseTo(rawScale, 5);
    expect(tinyResize.styleScale).toBeGreaterThan(0.98);
    expect(tinyResize.styleScale).toBeLessThan(1.01);
  });

  test('locked-ratio legend layout uses resolved font size without double-scaling proportional fonts', () => {
    const { chartStyle } = window.Shared;
    const entries = [{ label: 'Treatment', fill: '#377eb8' }];

    const locked = chartStyle.computeLegendLayout({
      entries,
      fontSize: 12,
      scaleInfo: {
        aspectLocked: true,
        proportionalFontResize: false,
        styleScale: 1.5
      }
    });

    expect(locked.renderer.fontSize).toBe(12);
    expect(locked.renderer.swatchSize).toBe(Math.round(12 * 0.6));
    expect(locked.legendGapPx).toBeGreaterThan(0);

    const proportional = chartStyle.computeLegendLayout({
      entries,
      fontSize: 18,
      scaleInfo: {
        aspectLocked: true,
        proportionalFontResize: true,
        styleScale: 1.5
      }
    });

    expect(proportional.renderer.fontSize).toBe(18);
    expect(proportional.renderer.swatchSize).toBe(Math.round(18 * 0.6));

    const unlocked = chartStyle.computeLegendLayout({
      entries,
      fontSize: 12,
      scaleInfo: {
        aspectLocked: false,
        proportionalFontResize: false,
        styleScale: 1.5
      }
    });

    expect(unlocked.renderer.fontSize).toBe(12);
  });

  test('scoped font metrics apply graph, collection, then selection styles', () => {
    const { chartStyle } = window.Shared;
    const styles = {
      __graph__: { fontSize: '12px', fontFamily: 'Arial' },
      __scale__: { fontSize: '18px', fontFamily: 'Georgia' },
      scaleMax: { fontSize: '20px' }
    };

    const scale = chartStyle.resolveScopedLabelMeasureFont({
      styles,
      collection: 'scale',
      fallbackPx: 10
    });
    const selected = chartStyle.resolveScopedLabelMeasureFont({
      styles,
      collection: 'scale',
      role: 'scaleMax',
      fallbackPx: 10
    });

    expect(scale.fontSizePx).toBe(18);
    expect(scale.fontFamily).toBe('Georgia');
    expect(selected.fontSizePx).toBe(20);
  });

  test('title layout metrics preserve line breaks and account for larger inline runs', () => {
    const { chartStyle } = window.Shared;
    const layout = chartStyle.resolveTitleBlockLayout({
      text: 'First\r\nsecond',
      role: 'graphTitle',
      fallbackPx: 12,
      styles: {
        __graph__: { fontSize: '12px' },
        graphTitle: { inlineSegments: [{ start: 0, end: 5, style: { fontSize: '24px' } }] }
      }
    });
    expect(layout.text).toBe('First\nsecond');
    expect(layout.fontSize).toBe(24);
    expect(layout.lineHeight).toBeCloseTo(24);
  });
});
