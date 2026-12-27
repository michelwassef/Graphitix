describe('shared math typography', () => {
  const NS = 'http://www.w3.org/2000/svg';

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/chartStyle.js');
  });

  afterEach(() => {
    delete global.Shared;
    delete window.Shared;
  });

  test('splits power-of-ten notation without touching surrounding text or larger numbers', () => {
    const { chartStyle } = window.Shared;

    expect(chartStyle.splitPower10Runs('1.23 × 10⁻⁴')).toEqual([
      { text: '1.23 × 10', superscript: false },
      { text: '−4', superscript: true }
    ]);
    expect(chartStyle.splitPower10Runs('10^(-8.5) M')).toEqual([
      { text: '10', superscript: false },
      { text: '−8.5', superscript: true },
      { text: ' M', superscript: false }
    ]);
    expect(chartStyle.splitPower10Runs('110⁻⁴ and 10')).toEqual([
      { text: '110⁻⁴ and 10', superscript: false }
    ]);
    expect(chartStyle.getAccessibleMathText('p < 1 × 10⁻⁴; y = 10^(4.5)'))
      .toBe('p < 1 × 10^(-4); y = 10^(4.5)');
  });

  test('renders power-of-ten exponents as true raised SVG runs with structure metadata and accessible labels', () => {
    const { chartStyle } = window.Shared;
    const text = document.createElementNS(NS, 'text');
    chartStyle.setSvgMathText(text, '1.23 × 10⁻⁴');

    expect(text.getAttribute('data-font-preserve-structure')).toBe('children');
    expect(text.getAttribute('aria-label')).toBe('1.23 × 10^(-4)');
    const children = Array.from(text.children);
    expect(children.map(node => node.textContent)).toEqual(['1.23 × 10', '−4']);
    expect(children.every(node => node.getAttribute('data-font-structure-part') === 'math-run')).toBe(true);
    expect(children.map(node => node.getAttribute('data-font-structure-text'))).toEqual(['1.23 × 10', '−4']);
    expect(children[0].hasAttribute('dy')).toBe(false);
    expect(children[0].hasAttribute('font-size')).toBe(false);
    expect(children[1].getAttribute('data-math-script')).toBe('super');
    expect(children[1].getAttribute('font-size')).toBe('0.75em');
    expect(children[1].getAttribute('dy')).toBe('-0.4667em');
    expect(chartStyle.readMathText(text)).toBe('1.23 × 10⁻⁴');
  });

  test('returns to the baseline after an exponent and supports fractional caret notation', () => {
    const { chartStyle } = window.Shared;
    const text = document.createElementNS(NS, 'text');
    chartStyle.setSvgMathText(text, '10^(-8.5) M');

    const children = Array.from(text.children);
    expect(children.map(node => node.textContent)).toEqual(['10', '−8.5', ' M']);
    expect(children[1].getAttribute('font-size')).toBe('0.75em');
    expect(children[1].getAttribute('dy')).toBe('-0.4667em');
    expect(children[2].getAttribute('dy')).toBe('0.35em');
    expect(text.getAttribute('aria-label')).toBe('10^(-8.5) M');
    expect(chartStyle.readMathText(text)).toBe('10^(-8.5) M');
  });

  test('clears rich runs and accessibility markers when reused plain text is written', () => {
    const { chartStyle } = window.Shared;
    const text = document.createElementNS(NS, 'text');
    chartStyle.setSvgMathText(text, '10⁻⁴');
    expect(text.children).toHaveLength(2);

    chartStyle.setSvgMathText(text, 'p = 0.01');
    expect(text.textContent).toBe('p = 0.01');
    expect(text.children).toHaveLength(0);
    expect(text.hasAttribute('aria-label')).toBe(false);
    expect(text.hasAttribute('data-font-preserve-structure')).toBe(false);
  });

  test('clears owned markers after clone or serialization reuse while preserving unrelated aria labels', () => {
    const { chartStyle } = window.Shared;
    const text = document.createElementNS(NS, 'text');
    chartStyle.setSvgMathText(text, '10⁻⁴');
    const clone = text.cloneNode(true);
    expect(clone.getAttribute('aria-label')).toBe('10^(-4)');

    chartStyle.setSvgMathText(clone, 'p = 0.01');
    expect(clone.textContent).toBe('p = 0.01');
    expect(clone.hasAttribute('aria-label')).toBe(false);
    expect(clone.hasAttribute('data-font-preserve-structure')).toBe(false);
    expect(clone.children).toHaveLength(0);

    const labeled = document.createElementNS(NS, 'text');
    labeled.setAttribute('aria-label', 'Move x-axis title');
    chartStyle.setSvgMathText(labeled, '0.5');
    expect(labeled.getAttribute('aria-label')).toBe('Move x-axis title');
    expect(labeled.textContent).toBe('0.5');
  });

  test('recognizes raised tspan runs after data attributes are stripped', () => {
    const { chartStyle } = window.Shared;
    const text = document.createElementNS(NS, 'text');
    chartStyle.setSvgMathText(text, '1.23 × 10⁻⁴');
    const exponent = text.querySelector('tspan[data-math-script="super"]');
    exponent.removeAttribute('data-math-script');
    expect(exponent.getAttribute('dy')).toBe('-0.4667em');
    expect(chartStyle.readMathText(text)).toBe('1.23 × 10⁻⁴');
  });

  test('lays out multiline rich runs with cumulative relative offsets', () => {
    const { chartStyle } = window.Shared;
    const text = document.createElementNS(NS, 'text');
    chartStyle.appendMathTextLines(text, ['p = 1.2 × 10⁻⁴', 'next'], {
      x: 50,
      lineHeightEm: 1.2,
      partName: 'line-fragment',
      markLineStart: true,
      ariaLabel: 'p = 1.2 × 10^(-4) next'
    });

    const children = Array.from(text.children);
    expect(children.map(node => node.textContent)).toEqual([
      'p = 1.2 × 10', '−4', 'next'
    ]);
    expect(children[0].getAttribute('x')).toBe('50');
    expect(children[0].getAttribute('dy')).toBe('0');
    expect(children[0].getAttribute('data-stats-line-start')).toBe('1');
    expect(children[1].getAttribute('dy')).toBe('-0.4667em');
    expect(children[1].getAttribute('data-math-script')).toBe('super');
    expect(children[2].getAttribute('x')).toBe('50');
    expect(children[2].getAttribute('dy')).toBe('1.55em');
    expect(children[2].getAttribute('data-stats-line-start')).toBe('1');
    expect(children[2].hasAttribute('data-math-script')).toBe(false);
    expect(text.getAttribute('aria-label')).toBe('p = 1.2 × 10^(-4) next');
    expect(chartStyle.readMathText(text)).toBe('p = 1.2 × 10⁻⁴next');
  });

  test('renders semantic sup elements in HTML and reconstructs canonical plain text', () => {
    const { chartStyle } = window.Shared;
    const cell = document.createElement('td');
    chartStyle.setHtmlMathText(cell, '1.87499 × 10⁻⁶²');

    const sup = cell.querySelector('sup.stats-math-sup');
    expect(sup).toBeTruthy();
    expect(sup.textContent).toBe('−62');
    expect(sup.getAttribute('data-math-script')).toBe('super');
    expect(cell.textContent).toBe('1.87499 × 10−62');
    expect(chartStyle.readMathText(cell)).toBe('1.87499 × 10⁻⁶²');

    chartStyle.setHtmlMathText(cell, '10^(-8.5)');
    expect(cell.querySelector('sup').textContent).toBe('−8.5');
    expect(chartStyle.readMathText(cell)).toBe('10^(-8.5)');

    chartStyle.setHtmlMathText(cell, 'p = 0.01');
    expect(cell.querySelector('sup')).toBeNull();
    expect(cell.textContent).toBe('p = 0.01');
  });

  test('measures base and exponent runs at their true relative font sizes', () => {
    const { chartStyle } = window.Shared;
    const fonts = [];
    const ctx = {
      font: '',
      measureText(value) {
        fonts.push(this.font);
        const match = String(this.font).match(/(\d+(?:\.\d+)?)px/);
        const size = match ? Number(match[1]) : 12;
        return { width: String(value).length * size };
      }
    };
    chartStyle._canvas = { getContext: () => ctx };

    expect(chartStyle.measureText('10⁻⁴', '12px Arial')).toBe(42);
    expect(chartStyle.measureText('10^(4.5)', '12px Arial')).toBe(51);
    expect(chartStyle.measureText('abc', '12px Arial')).toBe(36);
    expect(fonts).toContain('9px Arial');

    chartStyle._canvas = { getContext: () => null };
    expect(chartStyle.measureText('10⁻⁴', '12px Arial')).toBe(28);
    expect(chartStyle.measureText('abc', '12px Arial')).toBe(24);
  });
});
