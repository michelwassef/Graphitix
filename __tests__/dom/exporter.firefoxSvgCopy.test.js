describe('exporter Firefox SVG copy handling', () => {
  const originalUserAgent = global.navigator.userAgent;

  function setUserAgent(value) {
    Object.defineProperty(global.navigator, 'userAgent', {
      configurable: true,
      value
    });
  }

  afterEach(() => {
    jest.resetModules();
    setUserAgent(originalUserAgent);
  });

  test('disables SVG copy options in Firefox and exposes a tooltip explanation', () => {
    jest.resetModules();
    setUserAgent('Mozilla/5.0 Firefox/120.0');
    document.body.innerHTML = '<div id="exports"></div><svg id="svg"></svg>';
    require('../../js/shared/menuKeyboard.js');
    require('../../js/shared/menuPosition.js');
    require('../../js/shared/exporter.js');

    window.Shared.exporter.mountSvgControls({
      container: '#exports',
      getSvg: () => document.getElementById('svg'),
      fileName: 'chart',
      hybridOptions: {
        label: 'SVG (points as PNG)',
        layers: [{ selector: 'g', label: 'points' }]
      }
    });

    const copyMenu = document.querySelector('.export-select-wrapper[data-action-key="copy"]');
    const svgOption = copyMenu.querySelector('[data-format="svg"]');
    const hybridOption = copyMenu.querySelector('[data-format="svg-hybrid"]');

    expect(svgOption.disabled).toBe(true);
    expect(hybridOption.disabled).toBe(true);
    expect(svgOption.title).toContain('not supported in Firefox');
    expect(hybridOption.title).toContain('not supported in Firefox');
    expect(document.querySelector('.export-select-wrapper[data-action-key="copy"] .export-select-note')).toBeNull();
  });

  test('keeps SVG copy options enabled outside Firefox', () => {
    jest.resetModules();
    setUserAgent('Mozilla/5.0 Chrome/125.0 Safari/537.36');
    document.body.innerHTML = '<div id="exports"></div><svg id="svg"></svg>';
    require('../../js/shared/menuKeyboard.js');
    require('../../js/shared/menuPosition.js');
    require('../../js/shared/exporter.js');

    window.Shared.exporter.mountSvgControls({
      container: '#exports',
      getSvg: () => document.getElementById('svg'),
      fileName: 'chart',
      hybridOptions: {
        label: 'SVG (points as PNG)',
        layers: [{ selector: 'g', label: 'points' }]
      }
    });

    const copyMenu = document.querySelector('.export-select-wrapper[data-action-key="copy"]');
    expect(copyMenu.querySelector('[data-format="svg"]').disabled).toBe(false);
    expect(copyMenu.querySelector('[data-format="svg-hybrid"]').disabled).toBe(false);
    expect(document.querySelector('.export-select-wrapper[data-action-key="copy"] .export-select-note')).toBeNull();
  });

  test('copies only the high-resolution PNG in Firefox', async () => {
    jest.resetModules();
    setUserAgent('Mozilla/5.0 Firefox/120.0');
    document.body.innerHTML = '<div id="exports"></div><svg id="svg" width="120" height="80"><rect width="120" height="80" fill="#147bd1"></rect></svg>';
    const originalClipboard = global.navigator.clipboard;
    const originalClipboardItem = global.ClipboardItem;
    const originalImage = global.Image;
    const writeMock = jest.fn(items => Promise.all(Object.values(items[0].items)));
    class TestClipboardItem {
      constructor(items) {
        this.items = items;
      }
    }
    global.Image = class TestImage {
      width = 120;
      height = 80;
      decode() { return Promise.resolve(); }
      set src(value) { this.source = value; }
    };
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      scale: jest.fn(),
      drawImage: jest.fn(),
      save: jest.fn(),
      fillRect: jest.fn(),
      restore: jest.fn()
    });
    jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
      callback(new Blob([new Uint8Array(this.width)], { type: 'image/png' }));
    });
    Object.defineProperty(global.navigator, 'clipboard', {
      configurable: true,
      value: { write: writeMock }
    });
    global.ClipboardItem = TestClipboardItem;
    require('../../js/shared/menuKeyboard.js');
    require('../../js/shared/menuPosition.js');
    require('../../js/shared/exporter.js');
    window.Shared.exporter.mountSvgControls({
      container: '#exports',
      getSvg: () => document.getElementById('svg'),
      fileName: 'chart'
    });

    try {
      const copyMenu = document.querySelector('.export-select-wrapper[data-action-key="copy"]');
      copyMenu.querySelector('.export-select').click();
      copyMenu.querySelector('[data-format="png"]').click();

      expect(writeMock).toHaveBeenCalledTimes(1);
      const [pngBlob, htmlBlob] = await writeMock.mock.results[0].value;
      expect(Object.keys(writeMock.mock.calls[0][0][0].items)).toEqual([
        'image/png',
        'text/html'
      ]);
      expect(pngBlob.size).toBe(375);
      expect(htmlBlob.type).toBe('text/html');
      const clipboardHtml = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsText(htmlBlob);
      });
      expect(clipboardHtml).toContain('data:image/png;base64,');
      expect(clipboardHtml).toContain('width="120" height="80"');
      expect(clipboardHtml).toContain('width:120px;height:80px');
      expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(global.navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard
      });
      global.ClipboardItem = originalClipboardItem;
      global.Image = originalImage;
      jest.restoreAllMocks();
    }
  });
});
