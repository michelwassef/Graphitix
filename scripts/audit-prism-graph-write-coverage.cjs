'use strict';

// Build a work queue from atlas observations, the live writer route table,
// and native batch reports. Route matches never imply a writable profile.
const fs = require('node:fs');
const path = require('node:path');
const { contract, classifyPath } = require('../js/shared/prismCapabilities.js');

const [catalogPath, ...reports] = process.argv.slice(2);
if (!catalogPath) throw new Error('Pass the atlas parameter-catalog.json and optional native-report.json files.');
const load = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const catalog = load(catalogPath);
const root = '/payload/config/';
const classifications = {
  range: (axis, upper) => [axis + 'Min', axis + 'Max', 'axis/tickInterval/' + axis, 'axis/tickStart/' + axis],
  scale: (axis, upper) => ['log' + upper, 'logBase' + upper],
  numberFormat: axis => ['axis/notation/' + axis],
  nativeLength: axis => ['axis/prismAxisTargetPx/' + axis],
  gridEnabled: () => ['showGrid'],
  tickTypography: axis => ['fontSize', 'fontWeight', 'fontFamily', 'fontStyle', 'fill'].map(field => `fontStyles/${axis}Tick/${field}`)
};
const titleRoles = ['graphTitle', 'xTitle', 'yTitle'];
const titlePaths = fields => titleRoles.flatMap(label => fields.map(field => `fontStyles/${label}/${field}`));
const titleRunPaths = fields => titleRoles.flatMap(label => fields.map(field => `fontStyles/${label}/inlineSegments/0/style/${field}`));
const plotStyleCrosswalk = {
  BarBoxBordercolor: ['shapeStyles/0/borderColor', 'seriesStyles/Series/lineStroke'],
  bordercolor: ['shapeStyles/0/borderColor', 'pointStyles/0/borderColor'],
  connectlinecolor: ['seriesStyles/Series/lineStroke'],
  errorcolor: ['summaryStyles/0/color'],
  fillcolor: ['shapeStyles/0/fill', 'labelStyles/Series/fill'],
  patterncolor: ['shapeStyles/0/fillPatternColor'],
  symbolBorderColor: ['pointStyles/0/borderColor', 'labelStyles/Series/borderColor'],
  symbolcolor: ['pointStyles/0/fill', 'labelStyles/Series/fill']
};
// These SEDObject leaves are shared low-level style records. Their owner is
// resolved by the graph-object/plot map in prismCodec; keep candidate Graphitix
// paths broad here and let native reports prove which owner paths have passed.
const objectStyleCrosswalk = {
  'PCFF_BorderStyle::bordercolor': [
    'shapeStyles/0/borderColor', 'pointStyles/0/borderColor', 'labelStyles/Series/borderColor',
    'seriesStyles/Series/lineStroke', 'seriesStyles/Series/markerStroke'
  ],
  'PCFF_FillStyle::fillcolor': [
    'shapeStyles/0/fill', 'pointStyles/0/fill', 'labelStyles/Series/fill',
    'seriesStyles/Series/fill', 'seriesStyles/Series/markerFill'
  ],
  'PCFF_FillStyle::patterncolor': [
    'shapeStyles/0/fillPatternColor', 'plotStyles/plot:object/traceShapeStyle/fillPatternColor'
  ],
  'PCFF_FillStyle::symbolcolor': [
    'pointStyles/0/fill', 'labelStyles/Series/fill', 'seriesStyles/Series/markerFill'
  ],
  'PCFF_LineStyle::linecolor': [
    'seriesStyles/Series/lineStroke', 'seriesStyles/Series/markerStroke', 'summaryStyles/0/color'
  ]
};

// The Atlas records these older mirrors separately from PCFF_Plot even though
// the current style adapter routes their Graphitix owner through the same plot
// style codec.
const legacyPlotPointCrosswalk = {
  'IPPlotPointFmt::BarBoxBordercolor': ['shapeStyles/0/borderColor', 'seriesStyles/Series/lineStroke'],
  'IPPlotPointFmt::barcolor': ['shapeStyles/0/borderColor', 'seriesStyles/Series/lineStroke'],
  'IPPlotPointFmt::barfillcolor': ['shapeStyles/0/fill', 'seriesStyles/Series/fill'],
  'IPPlotPointFmt::bordercolor': ['shapeStyles/0/borderColor', 'pointStyles/0/borderColor'],
  'IPPlotPointFmt::connectlinecolor': ['seriesStyles/Series/lineStroke'],
  'IPPlotPointFmt::curvecolor': ['seriesStyles/Series/lineStroke'],
  'IPPlotPointFmt::errorcolor': ['summaryStyles/0/color'],
  'IPPlotPointFmt::fillcolor': ['shapeStyles/0/fill', 'pointStyles/0/fill'],
  'IPPlotPointFmt::patterncolor': ['shapeStyles/0/fillPatternColor'],
  'IPPlotPointFmt::symbolBorderColor': ['pointStyles/0/borderColor'],
  'IPPlotPointFmt::symbolcolor': ['pointStyles/0/fill']
};

function graphScope(entry) {
  return /PCFF_RowTitles|PCFF_TOBJ/.test(entry.nativeKey || '') ? 'table-or-text-object' : 'graph';
}

function writeGap(entry) {
  const key = entry.role || entry.nativeKey || '';
  if (/^secondaryY\./.test(key)) {
    return 'Graphitix has no secondary Y axis model; this needs shared owner state, controls, rendering and layout before Prism encoding.';
  }
  if (entry.nativeKey === 'PCFF_ATick::patterncolor') {
    return 'Graphitix axis shading has color and opacity but no pattern ink field.';
  }
  if (entry.nativeKey === 'PCFF_Graph::bkgndcolor') {
    return 'Current graph controls have no owner-scoped background setting; global theme color is not equivalent.';
  }
  if (entry.id === 'text-property:10') {
    return 'The title writer chooses UTF-8 automatically when edited text needs it; code page is not a separate control.';
  }
  if (entry.id === 'text-property:6') {
    return 'Native rotation includes axis-role orientation and non-graph text; only active editable graph-label rotation belongs in scope.';
  }
  if (entry.id === 'text-property:3') return 'The native property meaning is unresolved; do not encode it by guess.';
  if (graphScope(entry) !== 'graph') return 'This belongs to table styling or a separate text object, not an ordinary graph setting.';
  return '';
}

function candidatePaths(entry) {
  const role = entry.role || '';
  const nativeKey = entry.nativeKey || '';
  if (objectStyleCrosswalk[entry.nativeKey]) return objectStyleCrosswalk[entry.nativeKey];
  if (legacyPlotPointCrosswalk[entry.nativeKey]) return legacyPlotPointCrosswalk[entry.nativeKey];
  if (/^PCFF_ATick::(?:fillcolor|fillcolor_p6|gridcolor)$/.test(nativeKey)) {
    return ['axis/additionalTicks'];
  }
  if (entry.nativeKey === 'IPGAxSeg::textcolor') return ['fontStyles/xTick/fill', 'fontStyles/yTick/fill'];
  if (entry.nativeKey === 'PCFF_PiePlotData::clInnerBorderColor') return ['borderColor'];
  if (entry.nativeKey === 'PCFF_PiePlotData::clOuterBorderColor') return ['outerBorderColor'];
  if (/PCFF_PieSlice::fillcolor$/.test(entry.nativeKey || '')) return ['colors/SliceName'];
  if (entry.id === 'text-property:0') return [...titlePaths(['fontFamily']), ...titleRunPaths(['fontFamily'])];
  if (entry.id === 'text-property:4' || entry.id === 'text-property:8') return [...titlePaths(['fill']), ...titleRunPaths(['fill'])];
  if (entry.id === 'text-property:2') return [...titlePaths(['fontWeight', 'fontStyle']), ...titleRunPaths(['fontWeight', 'fontStyle'])];
  if (entry.id === 'text-property:7') return titleRunPaths(['baselineShift']);
  if (entry.id === 'text-property:1' || entry.id === 'text-property:9') return titlePaths(['fontSize']);
  if (entry.id === 'text-property:10') return ['title', 'xLabel', 'yLabel'];
  const plotKey = /^PCFF_Plot::(.+)$/.exec(nativeKey)?.[1];
  if (plotKey) return plotStyleCrosswalk[plotKey] || [];
  if (entry.nativeKey === 'PCFF_Graph::bkgndcolor') return ['backgroundColor'];
  if (entry.path === '/PCFF_GridLine_Array/[]') return ['gridStyle/color', 'gridStyle/transparency'];
  const axisRole = /^(x|primaryY)\.(\w+)$/.exec(role);
  if (axisRole && Object.hasOwn(classifications, axisRole[2])) {
    const axis = axisRole[1] === 'x' ? 'x' : 'y';
    return classifications[axisRole[2]](axis, axis.toUpperCase());
  }
  if (role === 'graph.frameVisible') return ['showFrame', 'axisPresentation2d/frameStyle'];
  if (role === 'text.typography') {
    return titlePaths(['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fill']);
  }
  if (role === 'plot.style') {
    return ['groupLayout', 'errorMode', 'labelStyles/Series/shape', 'labelStyles/Series/size', 'labelStyles/Series/fill',
      'labelStyles/Series/borderColor', 'labelStyles/Series/borderWidth', 'labelStyles/Series/alpha'];
  }
  return [];
}

function priority(entry) {
  const key = entry.role || entry.nativeKey || '';
  if (['text-property:0', 'text-property:1', 'text-property:2', 'text-property:4', 'text-property:8', 'text-property:9'].includes(entry.id)
    || key === 'text.typography' || key.endsWith('.tickTypography') || key === 'IPGAxSeg::textcolor') return 1;
  if (/^(?:x|primaryY|secondaryY)\.|^graph\.frame|PCFF_(?:ATick|Axis)/.test(key)) return 2;
  if (key === 'plot.style' || /PCFF_(?:Plot|LineStyle|FillStyle|BorderStyle)/.test(key)) return 3;
  return 5;
}

const nativeResults = reports.flatMap(filename => {
  const report = load(filename);
  return report.cases.map(item => ({
    report: filename, prism: report.prism, case: item.component, passed: item.passed,
    fields: item.readback?.fields || [], visibleOmissions: item.omissions || []
  }));
});

const routeKey = path => path.replace(
  /\/(labelStyles|seriesStyles|pointStyles|shapeStyles|summaryStyles|plotStyles|colors|borderColors|groupShapes|labelColors|labelShapes|labelStrokeWidth|labelOpacity|inlineSegments)\/[^/]+(?=\/|$)/,
  '/$1/*'
);
const verifiedRoutes = new Map();
for (const item of nativeResults) {
  if (!item.passed) continue;
  for (const field of item.fields) {
    if (!field.passed) continue;
    const key = routeKey(field.path);
    const evidence = verifiedRoutes.get(key) || new Set();
    evidence.add(item.case);
    verifiedRoutes.set(key, evidence);
  }
}

const inventory = [
  ...catalog.decodedSemanticContracts.map(entry => ({ ...entry, inventory: 'semantic' })),
  ...catalog.namedBinaryProperties.map(entry => ({ ...entry, inventory: 'property-tree' })),
  ...catalog.nativeTextProperties.map(entry => ({ ...entry, inventory: 'text' }))
].map(entry => {
  const routes = candidatePaths(entry).map(suffix => {
    const payloadPath = root + suffix;
    const writer = classifyPath(payloadPath);
    return { path: payloadPath, writer: writer?.writer || null, baselineReader: writer?.baselineReader || null,
      nativeExamples: [...(verifiedRoutes.get(routeKey(payloadPath)) || [])] };
  });
  const hasRoute = routes.some(route => route.writer);
  const needsProfileAudit = routes.some(route => !route.writer || !route.nativeExamples.length);
  const scope = graphScope(entry);
  const gap = writeGap(entry);
  return {
    priority: priority(entry), inventory: entry.inventory, property: entry.path || entry.id || entry.role,
    scope, writeGap: gap || null,
    profile: entry.interpretationProfile ?? null, valueMode: entry.valueMode ?? entry.effectiveMode ?? null,
    meaning: entry.meaning ?? null, authority: entry.authority ?? null,
    atlasStatus: entry.readStatus ?? 'observed',
    occurrences: entry.occurrences, routes,
    evidence: Array.isArray(entry.evidence) ? entry.evidence.slice(0, 1) : entry.evidence,
    status: scope !== 'graph' ? 'outside-graph-setting-scope'
      : !hasRoute ? 'needs-owner-and-writer-crosswalk'
      : needsProfileAudit ? 'partially-routed-or-verified' : 'native-examples-verified-profile-coverage-open'
  };
}).sort((left, right) => left.priority - right.priority || right.occurrences - left.occurrences
  || left.property.localeCompare(right.property));

console.log(JSON.stringify({
  scope: 'Atlas graph observations plus current routing and supplied native receipts. Unmapped entries are open audit work.',
  catalogPath: path.resolve(catalogPath),
  graphWriterPatterns: contract.fields.filter(field => field.scope === 'graph'),
  nativeResults, inventory
}, (key, value) => value instanceof RegExp ? value.source : value, 2));
