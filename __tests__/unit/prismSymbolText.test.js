const { projectSymbolText } = require('../../js/shared/prismBinary.js');

const run = (start, family, status = 'resolved-storage-reference') => ({ start, family, status, bold: true });

test('normalizes legacy Symbol runs only and preserves native offsets and styling', () => {
  const runs = [run(0, 'Arial'), run(3, 'Symbol'), run(5, 'Arial')];
  const projected = projectSymbolText('q (q\uf071) q', runs);
  expect(projected.displayValue).toBe('q (\u03b8\u03b8) q');
  expect(projected.displayRuns).toEqual([runs[0], { ...runs[1], family: null }, runs[2]]);
  expect(runs[1].family).toBe('Symbol');
});

test('does not infer a Symbol font or reinterpret a run with unmapped legacy bytes', () => {
  expect(projectSymbolText('q', [run(0, null, 'unresolved-font-reference')]).displayValue).toBe('q');
  const symbol = run(0, 'Symbol');
  expect(projectSymbolText('q\uf080', [symbol])).toEqual({ displayValue: 'q\uf080', displayRuns: [symbol] });
  expect(projectSymbolText('\u03b8', [symbol]).displayValue).toBe('\u03b8');
});

test('projects native UTF-8 byte offsets without mutating native runs', () => {
  const value = 'Reference Ratio (\uf071)';
  const runs = [run(0, 'Arial'), run(17, 'Symbol'), run(20, 'Arial')];
  const encoding = { codePage: 65001, recordSize: Buffer.byteLength(value, 'utf8') };
  const projected = projectSymbolText(value, runs, encoding);
  expect(projected.displayValue).toBe('Reference Ratio (\u03b8)');
  expect(projected.displayRuns.map(item => item.start)).toEqual([0, 17, 18]);
  expect(runs.map(item => item.start)).toEqual([0, 17, 20]);
  expect(projectSymbolText(value, [runs[0], run(18, 'Symbol')], encoding))
    .toEqual({ displayValue: value, displayRuns: [] });
});
