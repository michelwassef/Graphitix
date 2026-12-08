'use strict';
const summary = require('../../js/shared/summaryData.js');
require('../../js/shared/exampleDatasets.js');
const examples = global.Shared.exampleDatasets;
const cases = [
  ['box','column',6,10], ['box','grouped',6,10],
  ['scatter','xy',4,3], ['scatter','xy-labelled',4,3], ['line','xy',2,3]
];
const schema = (layout, center, uncertainty, sampleSize) => ({
  layout,datasets:2,format:{version:1,kind:'summary',center,uncertainty,sampleSize},
  ...(['column','grouped'].includes(layout)?{orientation:'rows'}:{}),
  ...(layout==='grouped'?{conditionsPerGroup:2}:{})
});

test.each(cases)('%s %s: every entered format produces complete valid records', (type,layout,count,n) => {
  for(const [center,uncertainties] of Object.entries(summary.formats)){
    for(const uncertainty of uncertainties){
      for(const sampleSize of [true,false]){
        const source = schema(layout,center,uncertainty,sampleSize);
        const first = examples.getSummary(type,source);
        expect(first).toEqual(examples.getSummary(type,source));
        expect(first.schema.format).toEqual(source.format);
        expect(first.schema.datasets).toBe(count);
        const reader = summary.createSourceReader(first.schema);
        for(const {record} of reader.records(first.matrix)){
          for(const cell of Object.values(record.cells)) expect(cell.status).toBe('valid');
          if(sampleSize) expect(record.cells.n.value).toBe(n);
        }
        expect(first.notes).toContain('Individual observations are not retained.');
      }
    }
  }
});

test('ToothGrowth independent numerical reference and group titles', () => {
  const box = examples.getSummary('box',schema('column','mean','sd',true));
  expect(box.matrix[1][0]).toBeCloseTo(7.98,12);
  expect(box.matrix[2][0]).toBeCloseTo(2.746634304016463,12);
  expect(box.matrix[3]).toEqual(Array(6).fill(10));
  const grouped = examples.getSummary('box',schema('grouped','mean','sem',true));
  expect(grouped.schema.conditionsPerGroup).toBe(3);
  expect(grouped.matrix[0]).toEqual(['Ascorbic acid','','','Orange juice','','']);
  expect(grouped.matrix[2]).toEqual(box.matrix[1]);
  expect(grouped.matrix[3][0]).toBeCloseTo(0.8685620300243385,12);
});

test('XY prefixes, biological replicates and independent time points', () => {
  const scatter = examples.getSummary('scatter',schema('xy-labelled','mean','sd',true));
  expect(scatter.matrix[0].slice(0,3)).toEqual(['Concentration','log10 concentration (µM)','Alpelisib']);
  expect(scatter.matrix[1].slice(0,2)).toEqual(['3.33 nM',-2.477991]);
  expect(scatter.matrix[1][2]).toBeCloseTo((0.993278+0.991043+0.997452)/3,12);
  const line = examples.getSummary('line',schema('xy','median','limits',true));
  expect(line.matrix[1].slice(0,5)).toEqual([0.25,1.85,1.5,2.05,3]);
  expect(line.matrix[2].slice(0,5)).toEqual([0.5,1.04,0.94,1.39,3]);
});

test('zero, missing and singleton observations are not fabricated', () => {
  const example = {data:[['A','B','C'],[0,4,''],[2,'',null],['',null,'']],meta:{}};
  const source = schema('column','mean','sd',true);
  expect(summary.projectExample('box',source,example).matrix).toEqual([
    ['A','B','C'],[1,4,''],[Math.sqrt(2),'',''],[2,1,'']
  ]);
  const median = summary.projectExample('box',schema('column','median','se-median',true),
    {data:[['A'],[1],[2],[3]],meta:{}});
  // Exact bootstrap median SE for 3 observations is sqrt(14/27).
  expect(median.matrix[2][0]).toBeCloseTo(Math.sqrt(14/27),1);
});
