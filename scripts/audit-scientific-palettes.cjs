#!/usr/bin/env node
'use strict';

// Research-only screening of opaque sRGB swatches, not an accessibility certification.
// Usage: node scripts/audit-scientific-palettes.cjs [path/to/OctavaPlot/palettes.ts]
// The optional third-party file is parsed as text, never executed or bundled.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

global.window = global;
require('../js/shared/theme/themeCatalog.js');
const catalog = global.Shared.themeCatalog;

// Machado, Oliveira & Fernandes (2009), doi:10.1109/TVCG.2009.113.
// Severity 1.0; linear sRGB; clamp simulated channels before Lab conversion.
// Coefficients cross-checked against published secondary reproductions;
// primary supplementary site unavailable during this audit.
const matrices = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]
};
const threshold = 10; // Historic comparison heuristic only; no universal guarantee.
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const clamp = x => Math.max(0, Math.min(1, x));
const luminance = rgb => dot(rgb, [0.2126, 0.7152, 0.0722]);

function linearRgb(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  return [1, 3, 5].map(i => {
    const s = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
}

function lab(rgb) {
  const xyz = [
    dot(rgb, [0.4124564, 0.3575761, 0.1804375]) / 0.95047,
    dot(rgb, [0.2126729, 0.7151522, 0.072175]),
    dot(rgb, [0.0193339, 0.119192, 0.9503041]) / 1.08883
  ];
  const [x, y, z] = xyz.map(v => v > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function minimumPair(values, count) {
  let distance = Infinity;
  let pair = null;
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      const d = Math.hypot(...values[i].map((v, k) => v - values[j][k]));
      if (d < distance) {
        distance = d;
        pair = [i + 1, j + 1];
      }
    }
  }
  return { distance, pair };
}

function summarize(colors) {
  const rgbs = colors.map(linearRgb);
  const simulations = Object.fromEntries(Object.entries(matrices).map(([name, matrix]) =>
    [name, rgbs.map(rgb => lab(matrix.map(row => clamp(dot(row, rgb)))))]));
  const normal = rgbs.map(lab);
  const grayscale = rgbs.map(rgb => lab(Array(3).fill(luminance(rgb))));
  const prefixResults = [];
  let passingPrefix = 1;
  for (let count = 2; count <= colors.length; count++) {
    const deficiencies = Object.entries(simulations).map(([vision, values]) =>
      ({ vision, ...minimumPair(values, count) }));
    const worst = deficiencies.reduce((a, b) => a.distance <= b.distance ? a : b);
    if (passingPrefix === count - 1 && worst.distance >= threshold) passingPrefix = count;
    prefixResults.push({
      count, worstCvd: worst, normal: minimumPair(normal, count),
      grayscale: minimumPair(grayscale, count), byDeficiency: deficiencies
    });
  }
  const contrast = rgbs.map(rgb => {
    const y = luminance(rgb);
    return { white: 1.05 / (y + 0.05), black: (y + 0.05) / 0.05 };
  });
  return { colors, passingPrefix, prefixResults, contrast };
}

// Reference checks for standard sRGB/D65 values, independent of palette choices.
assert.deepEqual(linearRgb('#000000'), [0, 0, 0]);
assert.deepEqual(linearRgb('#ffffff'), [1, 1, 1]);
assert.ok(Math.abs(lab(linearRgb('#ffffff'))[0] - 100) < 0.001);
const red = lab(linearRgb('#ff0000'));
[53.2408, 80.0925, 67.2032].forEach((value, i) => assert.ok(Math.abs(red[i] - value) < 0.001));
assert.ok(Math.abs(luminance(linearRgb('#777777')) - 0.184475) < 0.000001);
assert.equal(minimumPair([[0, 0, 0], [3, 4, 0]], 2).distance, 5);
assert.equal(summarize(['#000000', '#ffffff']).passingPrefix, 2);

const graphitix = Object.fromEntries(['normal', 'scientific', 'soft', 'grayscale', 'colorblind-8', 'dark']
  .map(id => [id, summarize(catalog.getScheme(id).categorical)]));
graphitix['box-grayscale'] = summarize(catalog.resolveCategoricalPalette('box', catalog.getScheme('grayscale')));

// Research candidates only; not registered as runtime palettes.
// Tol values and order: https://sronpersonalpages.nl/~pault/ (figures 1, 2, 4).
// Dark2: ColorBrewer 2.0, 8-class set, https://github.com/axismaps/colorbrewer.
const candidateColors = {
  'okabe-ito-reordered': ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#000000', '#E69F00', '#56B4E9', '#F0E442'],
  'tol-bright': ['#4477AA', '#EE6677', '#228833', '#CCBB44', '#66CCEE', '#AA3377', '#BBBBBB'],
  'tol-high-contrast': ['#004488', '#DDAA33', '#BB5566'],
  'tol-muted': ['#CC6677', '#332288', '#DDCC77', '#117733', '#88CCEE', '#882255', '#44AA99', '#999933', '#AA4499'],
  'brewer-dark2-8': ['#1B9E77', '#D95F02', '#7570B3', '#E7298A', '#66A61E', '#E6AB02', '#A6761D', '#666666']
};
const candidates = Object.fromEntries(Object.entries(candidateColors).map(([id, colors]) => [id, summarize(colors)]));

const externalFile = process.argv[2];
let external = null;
if (externalFile) {
  const source = fs.readFileSync(externalFile, 'utf8');
  const matches = [...source.matchAll(/id:\s*'([^']+)'\s*,(?:(?!\bid:)[\s\S])*?colors:\s*\[([^\]]+)\]/g)];
  const entries = matches.map(([, id, list]) => [id, summarize(list.match(/#[0-9a-f]{6}/gi) || [])]);
  assert.ok(entries.length > 0, 'No literal palette arrays in input');
  assert.equal(new Set(entries.map(([id]) => id)).size, entries.length);
  assert.ok(entries.every(([, p]) => p.colors.length >= 2), 'Unexpected empty/one-color entry');
  external = {
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    count: entries.length,
    prefixAtLeast4: entries.filter(([, p]) => p.passingPrefix >= 4).length,
    prefixAtLeast6: entries.filter(([, p]) => p.passingPrefix >= 6).length,
    palettes: Object.fromEntries(entries)
  };
}

console.log(JSON.stringify({
  method: 'Opaque sRGB; D65 CIELAB; Machado full-severity matrices; Delta E76; prefix heuristic >=10; WCAG contrast against white/black; no mark or print certification',
  graphitix, candidates, octavaplot: external
}, null, 2));
