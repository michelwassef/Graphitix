'use strict';

require('../../js/shared/axisControls.js');

const shading = global.Shared.axisExtras;

describe('reference-line paint order', () => {
  test('shared background keeps shading behind lines, both behind arbitrary pre-existing and subsequent features', () => {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    const existingCurve = document.createElementNS(namespace, 'path');
    svg.appendChild(existingCurve);

    const { shadingLayer, lineLayer } = shading.createReferenceBackgroundLayers(svg);
    expect([...svg.children]).toEqual([shadingLayer, lineLayer, existingCurve]);
    expect(shadingLayer.getAttribute('data-layer')).toBe('axis-reference-shading');
    expect(lineLayer.getAttribute('data-layer')).toBe('axis-reference-lines');
    expect(shadingLayer.style.pointerEvents).toBe('none');

    const band = document.createElementNS(namespace, 'rect');
    shadingLayer.appendChild(band);
    const reference = document.createElementNS(namespace, 'line');
    lineLayer.appendChild(reference);
    const dataSeries = document.createElementNS(namespace, 'path');
    const errorBar = document.createElementNS(namespace, 'line');
    svg.append(dataSeries, errorBar);

    const paintedBefore = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    for (const plotted of [existingCurve, dataSeries, errorBar]) {
      expect(paintedBefore(band, plotted)).toBe(true);
      expect(paintedBefore(reference, plotted)).toBe(true);
    }
    expect(paintedBefore(band, reference)).toBe(true);
    expect(shadingLayer.ownerSVGElement).toBe(svg);
    expect(lineLayer.ownerSVGElement).toBe(svg);
  });

  test('the same reference backgrounds remain beneath Box grid, data and overlays', () => {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    const { shadingLayer, lineLayer } = shading.createReferenceBackgroundLayers(svg);
    const createLayer = name => {
      const layer = document.createElementNS(namespace, 'g');
      layer.setAttribute('data-layer', name);
      svg.appendChild(layer);
      return layer;
    };
    const grid = createLayer('box-grid');
    const data = createLayer('box-data');
    const axes = createLayer('box-axis');
    const annotations = createLayer('box-significance');
    expect([...svg.children]).toEqual([
      shadingLayer, lineLayer, grid, data, axes, annotations
    ]);
    grid.style.display = 'none';
    expect(shadingLayer.style.display).not.toBe('none');
    expect(lineLayer.style.display).not.toBe('none');
  });

  test('each SVG owns independent background layers', () => {
    const namespace = 'http://www.w3.org/2000/svg';
    const first = document.createElementNS(namespace, 'svg');
    const second = document.createElementNS(namespace, 'svg');
    const firstLayers = shading.createReferenceBackgroundLayers(first);
    const secondLayers = shading.createReferenceBackgroundLayers(second);
    expect(firstLayers.shadingLayer).not.toBe(secondLayers.shadingLayer);
    expect(firstLayers.lineLayer).not.toBe(secondLayers.lineLayer);
    expect([...first.children]).toEqual([firstLayers.shadingLayer, firstLayers.lineLayer]);
    expect([...second.children]).toEqual([secondLayers.shadingLayer, secondLayers.lineLayer]);
  });
});
