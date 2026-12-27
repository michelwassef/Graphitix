function readBlobBuffer(blob) {
  if (blob && typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Failed to read Blob'));
    reader.readAsArrayBuffer(blob);
  });
}

function readBlobText(blob) {
  return readBlobBuffer(blob).then(buffer => new TextDecoder('latin1').decode(new Uint8Array(buffer)));
}

function parseEmfRecordTypes(buffer) {
  const view = new DataView(buffer);
  const records = [];
  let offset = 0;
  while (offset + 8 <= view.byteLength) {
    const type = view.getUint32(offset, true);
    const size = view.getUint32(offset + 4, true);
    if (!size || offset + size > view.byteLength) break;
    records.push(type);
    offset += size;
  }
  return records;
}

describe('exporter math typography behavior', () => {
  const NS = 'http://www.w3.org/2000/svg';

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/exportProjection.js');
    require('../../js/shared/exporter.js');
  });

  afterEach(() => {
    delete global.Shared;
    delete window.Shared;
    delete window.Image;
    delete global.Image;
  });

  function makeRichSvg() {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '160');
    svg.setAttribute('height', '48');
    svg.setAttribute('viewBox', '0 0 160 48');
    const text = document.createElementNS(NS, 'text');
    text.setAttribute('x', '6');
    text.setAttribute('y', '30');
    text.setAttribute('font-family', 'Arial');
    text.setAttribute('font-size', '12');
    text.setAttribute('fill', '#000000');
    window.Shared.chartStyle.setSvgMathText(text, '1.23 × 10⁻⁴');
    svg.appendChild(text);
    return svg;
  }

  test('SVG export keeps true superscript runs and normalizes nested em offsets from computed font sizes', () => {
    const svg = makeRichSvg();
    const outer = document.createElementNS(NS, 'g');
    outer.setAttribute('font-size', '20');
    const chained = document.createElementNS(NS, 'text');
    chained.setAttribute('x', '5');
    chained.setAttribute('y', '30');
    chained.setAttribute('font-size', '0.8em');
    chained.setAttribute('dominant-baseline', 'text-before-edge');
    const span = document.createElementNS(NS, 'tspan');
    span.setAttribute('dy', '0.5em');
    span.textContent = 'A';
    chained.appendChild(span);
    outer.appendChild(chained);
    svg.appendChild(outer);

    const xml = window.Shared.exporter.svgElementToXml(svg, 'math-typography-export');
    const parsed = new DOMParser().parseFromString(xml, 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    expect(xml).not.toContain('·');

    const richText = Array.from(parsed.querySelectorAll('text'))
      .find(node => (node.textContent || '').includes('1.23'));
    expect(richText).toBeTruthy();
    const richSpans = Array.from(richText.querySelectorAll('tspan'));
    expect(richSpans).toHaveLength(2);
    expect(richSpans.map(node => node.textContent)).toEqual(['1.23 × 10', '−4']);
    expect(richSpans[1].getAttribute('font-size')).toBe('0.75em');
    expect(richSpans[1].getAttribute('dy')).toBe('-4.2003');
    expect(richText.getAttribute('aria-label')).toBe('1.23 × 10^(-4)');
    expect(window.Shared.chartStyle.readMathText(richText)).toBe('1.23 × 10⁻⁴');

    const chainedText = Array.from(parsed.querySelectorAll('text'))
      .find(node => node.textContent === 'A');
    expect(chainedText).toBeTruthy();
    expect(chainedText.hasAttribute('dominant-baseline')).toBe(false);
    expect(Number(chainedText.getAttribute('y'))).toBeCloseTo(42.8, 5);
    expect(chainedText.querySelector('tspan')?.getAttribute('dy')).toBe('8');
  });

  test('rich text SVG uses the raster-backed fallback in PDF and EMF instead of flattening runs', async () => {
    const exporter = window.Shared.exporter;
    const svg = makeRichSvg();
    const xml = exporter.svgElementToXml(svg, 'math-raster-fallback');
    const plainXml = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="48" viewBox="0 0 160 48"><text x="6" y="30" font-family="Arial" font-size="12">1.23 x 10-4</text></svg>`;

    const originalCreateElement = document.createElement.bind(document);
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    window.Image = global.Image = class {
      constructor() {
        this.width = 160;
        this.height = 48;
      }
      decode() {
        return Promise.resolve();
      }
    };
    const createElementSpy = jest.spyOn(document, 'createElement').mockImplementation(tagName => {
      const element = originalCreateElement(tagName);
      if (String(tagName).toLowerCase() !== 'canvas') {
        return element;
      }
      const context = {
        scale() {},
        save() {},
        restore() {},
        fillRect() {},
        drawImage() {},
        getImageData() {
          const width = Math.max(1, element.width | 0);
          const height = Math.max(1, element.height | 0);
          return { data: new Uint8ClampedArray(width * height * 4) };
        }
      };
      element.getContext = () => context;
      element.toBlob = callback => callback({
        type: 'image/jpeg',
        arrayBuffer: async () => jpegBytes.buffer.slice(0)
      });
      return element;
    });
    try {
      const richEmf = await exporter.svgStringToEmfBlob(xml, { width: 160, height: 48 });
      expect(parseEmfRecordTypes(await readBlobBuffer(richEmf))).toContain(81);
      const richPdf = await readBlobText(await exporter.svgStringToPdfBlob(xml, {
        width: 160, height: 48, pngScale: 1
      }));
      expect(richPdf).toContain('/Subtype /Image');

      const plainEmf = await exporter.svgStringToEmfBlob(plainXml, { width: 160, height: 48 });
      expect(parseEmfRecordTypes(await readBlobBuffer(plainEmf))).not.toContain(81);
      const plainPdf = await readBlobText(await exporter.svgStringToPdfBlob(plainXml, {
        width: 160, height: 48, pngScale: 1
      }));
      expect(plainPdf).not.toContain('/Subtype /Image');
    } finally {
      createElementSpy.mockRestore();
    }
  });
});
