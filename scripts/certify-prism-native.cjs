'use strict';

// Native Prism is the rendering oracle. PZC scripts open only fixture copies,
// export actual Prism plots, Save As, close, reopen, and export again.
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { chromium } = require('@playwright/test');
const root = path.resolve(__dirname, '..');
const outputFlag = process.argv.indexOf('--output');
const output = outputFlag >= 0 ? path.resolve(process.argv[outputFlag + 1])
  : path.join(root, 'artifacts/prism-exchange-audit', new Date().toISOString().replace(/[:.]/g, '-'));
const prism = process.env.PRISM_EXE;

async function runNative(commands, stage, directory = output) {
  if (!prism) throw new Error('Set PRISM_EXE to the local Prism executable.');
  const running = execFileSync('tasklist', ['/FI', 'IMAGENAME eq prism.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
  if (/^"prism\.exe"/im.test(running)) throw new Error('Close the existing Prism session before native certification; it was left untouched.');
  const marker = path.join(directory, `${stage}-completed-${Date.now()}.txt`);
  const script = path.join(directory, `${stage}-${Date.now()}.pzc`);
  await fs.writeFile(script, [...commands, `OpenOutput ${quoted(marker)}, Clear`, 'WText %S', 'CloseOutput', 'Exit'].join('\r\n') + '\r\n');
  const child = spawn(prism, [`@${script}`], { windowsHide: true, stdio: 'ignore' });
  let launchError, exited = false, exitCode;
  child.on('error', error => { launchError = error; });
  child.on('exit', code => { exited = true; exitCode = code; });
  const deadline = Date.now() + Number(process.env.PRISM_TIMEOUT_MS || 180000);
  try { while (true) {
    if (launchError) throw launchError;
    const completed = await fs.stat(marker).catch(() => null);
    if (completed && exited) {
      if (exitCode !== 0) throw new Error(`Prism ended unsuccessfully; inspect ${script.replace(/\.pzc$/, '.log')}.`);
      return { marker, script };
    }
    const log = await fs.readFile(script.replace(/\.pzc$/, '.log'), 'utf8').catch(error => {
      if(error.code === 'ENOENT') return ''; throw error;
    });
    if(/^\s*Unknown Command\s*$|^PROBLEM! Not completed because of error\./m.test(log)){
      throw new Error(`Prism rejected its script; inspect ${script.replace(/\.pzc$/, '.log')}.`);
    }
    if (exited && !completed || Date.now() > deadline) throw new Error(`Prism did not complete; inspect ${script.replace(/\.pzc$/, '.log')}. User windows were left untouched.`);
    await new Promise(resolve => { setTimeout(resolve, 250); });
  } } catch(error) {
    // This runner exclusively owns the child launched after the session guard.
    // A rejected command stops scripting but can leave that process alive.
    // End only this child, never an enumerated or pre-existing Prism process.
    if(!exited && child.pid){
      child.kill();
      if(!exited)await Promise.race([new Promise(resolve=>{ child.once('exit',resolve); }),new Promise(resolve=>{ setTimeout(resolve,2000); })]);
    }
    throw error;
  }
}

async function resolveNativeGraphNumbers(cases) {
  const Zip = require('../libs/jszip.min.js');
  const jobs = [];
  for (const item of cases.filter(item => item.resolveGraphUid)) {
    for (const kind of ['source', 'candidate']) {
      const file = kind === 'source' ? item.sourceFile : item.file;
      const zip = await Zip.loadAsync(await fs.readFile(file), { checkCRC32: true });
      const document = JSON.parse(await zip.file('document.json').async('string'));
      const graphIds = document.sheets?.graphs;
      if (!Array.isArray(graphIds) || !graphIds.includes(item.graphId)) throw new Error('Requested native graph UID is absent.');
      const mapped = path.join(output, `${item.component}-${kind}-identity.prism`);
      jobs.push({ item, kind, mapped, graphIds });
    }
  }
  if (!jobs.length) return;
  const commands = [];
  for (const job of jobs) {
    commands.push(`Open ${quoted(job.kind === 'source' ? job.item.sourceFile : job.item.file)}`);
    for (let i = 1; i <= job.graphIds.length; i++) commands.push(`GoTo G, ${i}`, `SetSheetTitle "GTCERT_${i}"`);
    commands.push(`Save ${quoted(job.mapped)}`, 'Close');
  }
  await runNative(commands, 'identity');
  for (const job of jobs) {
    const zip = await Zip.loadAsync(await fs.readFile(job.mapped), { checkCRC32: true });
    const document = JSON.parse(await zip.file('document.json').async('string'));
    if (JSON.stringify([...document.sheets.graphs].sort()) !== JSON.stringify([...job.graphIds].sort())) throw new Error('Native identity mapping changed graph ownership.');
    const sheet = JSON.parse(await zip.file(`graphs/${job.item.graphId}/sheet.json`).async('string'));
    const title = Object.hasOwn(document.sheetAttributesMap?.[job.item.graphId] || {}, 'title')
      ? document.sheetAttributesMap[job.item.graphId].title : sheet.title;
    const match = /^GTCERT_(\d+)$/.exec(title);
    if (!match) throw new Error('Native graph identification failed.');
    job.item[job.kind === 'source' ? 'sourceGraphNumber' : 'graphNumber'] = Number(match[1]);
  }
}

function quoted(value) {
  if (/["\r\n]/.test(value)) throw new Error('Prism script paths cannot contain quotes or line breaks.');
  return `"${value}"`;
}

async function comparePixels(page, first, second, plotOnly = false) {
  const encoded = await Promise.all([first, second].map(async file => (await fs.readFile(file)).toString('base64')));
  return page.evaluate(async ({ images, plotOnly }) => {
    const frames = await Promise.all(images.map(async encoded => {
      const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return { width: image.width, height: image.height, pixels: context.getImageData(0, 0, image.width, image.height).data };
    }));
    const [left, right] = frames;
    if (left.width !== right.width || left.height !== right.height) return { sameSize: false, changedPixels: null };
    let changedPixels = 0;
    const x0 = plotOnly ? Math.floor(left.width * 0.12) : 0;
    const x1 = plotOnly ? Math.floor(left.width * 0.74) : left.width;
    const y0 = plotOnly ? Math.floor(left.height * 0.17) : 0;
    const y1 = plotOnly ? Math.floor(left.height * 0.82) : left.height;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * left.width + x) * 4;
      if ([0, 1, 2, 3].some(channel => left.pixels[i + channel] !== right.pixels[i + channel])) changedPixels++;
    }
    return { sameSize: true, width: left.width, height: left.height, changedPixels };
  }, { images: encoded, plotOnly });
}

async function checkRenderedColors(page, file, checks) {
  if (!Array.isArray(checks) || !checks.length) return null;
  for (const check of checks) {
    if (!Array.isArray(check.rgb) || check.rgb.length !== 3
      || !check.rgb.every(value => Number.isInteger(value) && value >= 0 && value <= 255)
      || !Number.isInteger(check.minPixels) || check.minPixels < 1
      || (check.region != null && !['plot', 'full'].includes(check.region))
      || (check.maxSourcePixels != null && (!Number.isInteger(check.maxSourcePixels) || check.maxSourcePixels < 0))) {
      throw new Error('Invalid expected Prism render color.');
    }
  }
  const encoded = (await fs.readFile(file)).toString('base64');
  return page.evaluate(async ({ encoded, checks }) => {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    return checks.map(check => {
      const full = check.region === 'full';
      const x0 = full ? 0 : Math.floor(image.width * 0.12);
      const x1 = full ? image.width : Math.floor(image.width * 0.74);
      const y0 = full ? 0 : Math.floor(image.height * 0.17);
      const y1 = full ? image.height : Math.floor(image.height * 0.82);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const index = (y * image.width + x) * 4;
          if (check.rgb.every((value, channel) => Math.abs(pixels[index + channel] - value) <= 2)) count++;
        }
      }
      return { label: check.label, rgb: check.rgb, count, minPixels: check.minPixels, passed: count >= check.minPixels };
    });
  }, { encoded, checks });
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Native Prism certification requires Windows and licensed Prism.');
  await fs.access(prism);
  await fs.mkdir(output, { recursive: true });
  const manifestFile = path.join(output, 'manifest.json');
  const componentsFlag = process.argv.indexOf('--components');
  const componentArgs = componentsFlag >= 0 ? process.argv.slice(componentsFlag, componentsFlag + 2) : [];
  const customFlag = process.argv.indexOf('--graph-cases');
  const customArgs = customFlag >= 0 ? process.argv.slice(customFlag, customFlag + 2) : [];
  // Existing manifests can be supplied by browser checks using real controls.
  if (!process.argv.includes('--existing-manifest')) {
    execFileSync(process.execPath, [path.join(root, 'scripts/generate-prism-saveback-candidates.cjs'),
      '--output', output, ...componentArgs, ...customArgs], { stdio: 'inherit' });
  }
  let cases = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
  if (componentsFlag >= 0) {
    const selected = new Set(String(process.argv[componentsFlag + 1] || '').split(',').map(value => value.trim()).filter(Boolean));
    if (!selected.size) throw new Error('--components requires a comma-separated component list.');
    cases = cases.filter(item => selected.has(item.component));
    if (cases.length !== selected.size) throw new Error('Every requested native certification component must exist exactly once.');
    await fs.writeFile(manifestFile, `${JSON.stringify(cases, null, 2)}\n`);
  }
  if (!cases.length) throw new Error('No Prism cases were supplied.');
  await resolveNativeGraphNumbers(cases);
  await fs.writeFile(manifestFile, `${JSON.stringify(cases, null, 2)}\n`);
  const commands = [];
  for (const item of cases) {
    const base = path.join(output, item.component);
    if (item.presentationReferenceFile) {
      for (const [input, image] of [[item.styleOnlyFile, `${base}-presentation.png`],
        [item.presentationReferenceFile, `${base}-presentation-reference.png`]]) {
        commands.push(`Open ${quoted(input)}`, `GoTo G, ${item.graphNumber || 1}`, `ExportPNG ${quoted(image)}`, 'Close');
      }
    }
    if (item.requestedDataEdits?.length) {
      commands.push(`Open ${quoted(item.styleOnlyFile)}`, `GoTo D, ${item.tableNumber || 1}`);
      for (const edit of item.requestedDataEdits) commands.push(`Import ${quoted(edit.importFile)}, ${edit.nativeRow}, ${edit.nativeColumn}`);
      commands.push(`GoTo G, ${item.graphNumber || 1}`, `ExportPNG ${quoted(`${base}-reference.png`)}`, 'Close');
    }
    for (const [input, image] of [[item.sourceFile, `${base}-source.png`], [item.file, `${base}-candidate.png`]]) {
      commands.push(`Open ${quoted(input)}`, `GoTo G, ${input === item.sourceFile ? item.sourceGraphNumber || item.graphNumber || 1 : item.graphNumber || 1}`, `ExportPNG ${quoted(image)}`);
      if (input === item.file) commands.push(`Save ${quoted(`${base}-native-resaved.prism`)}`);
      commands.push('Close');
    }
    commands.push(`Open ${quoted(`${base}-native-resaved.prism`)}`, `GoTo G, ${item.graphNumber || 1}`,
      `ExportPNG ${quoted(`${base}-reopened.png`)}`, 'Close');
    for (const [index, omission] of (item.renderOmissions || []).entries()) {
      commands.push(`Open ${quoted(omission.file)}`, `GoTo G, ${item.graphNumber || 1}`,
        `ExportPNG ${quoted(`${base}-omission-${index}.png`)}`, 'Close');
    }
  }
  const started = Date.now();
  const { script } = await runNative(commands, 'native');
  execFileSync(process.execPath, [path.join(root, 'scripts/generate-prism-saveback-candidates.cjs'),
    '--verify-native', '--report-only', '--output', output], { stdio: 'inherit' });
  cases = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
  const browser = await chromium.launch();
  const report = { script, started: new Date(started).toISOString(),
    scope: 'Native Prism renders and Save As/reopen; semantic readback; no certification of omitted settings or versions.', cases: [] };
  try {
    const page = await browser.newPage();
    for (const item of cases) {
      const base = path.join(output, item.component);
      const retained = await comparePixels(page, `${base}-candidate.png`, `${base}-reopened.png`);
      const changed = await comparePixels(page, `${base}-source.png`, `${base}-candidate.png`);
      const dataReference = item.requestedDataEdits?.length
        ? await comparePixels(page, `${base}-reference.png`, `${base}-candidate.png`) : null;
      const presentationReference = item.presentationReferenceFile
        ? await comparePixels(page, `${base}-presentation.png`, `${base}-presentation-reference.png`, item.referencePlotOnly !== false) : null;
      const checks = item.visibleColorChecks;
      const visibleColors = await checkRenderedColors(page, `${base}-candidate.png`, checks);
      if (visibleColors && checks.some(check => check.maxSourcePixels != null)) {
        const sourceColors = await checkRenderedColors(page, `${base}-source.png`, checks);
        visibleColors.forEach((result, index) => {
          const max = checks[index].maxSourcePixels;
          if (max == null) return;
          result.sourcePixels = sourceColors[index].count;
          result.maxSourcePixels = max;
          result.passed = result.passed && result.sourcePixels <= max;
        });
      }
      const omissions = await Promise.all((item.renderOmissions || []).map(async ({path}, index) => {
        const image = `${base}-omission-${index}.png`;
        const pixels = await comparePixels(page, `${base}-candidate.png`, image);
        return { path, image, ...pixels, passed: !pixels.sameSize || pixels.changedPixels > 0 };
      }));
      report.cases.push({ component: item.component, requestedFields: item.requestedEdits.length,
        requestedDataFields: item.requestedDataEdits?.length || 0,
        semanticVerified: item.nativeVerification?.passed === true, readback: item.nativeVerification,
        graphOnlyIntegrity: item.graphOnlyIntegrity, retained, changed,
        images: { source: `${base}-source.png`, candidate: `${base}-candidate.png`, reopened: `${base}-reopened.png` },
        dataReference, presentationReference, visibleColors, omissions,
        passed: item.nativeVerification?.passed === true && retained.sameSize && retained.changedPixels === 0
          && (!changed.sameSize || changed.changedPixels > 0)
          && (!visibleColors || visibleColors.every(check => check.passed))
          && omissions.every(check => check.passed)
          && (!presentationReference || presentationReference.sameSize && presentationReference.changedPixels === 0)
          && (!dataReference || dataReference.sameSize && dataReference.changedPixels === 0) });
    }
  } finally { await browser.close(); }
  await fs.writeFile(path.join(output, 'native-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (report.cases.some(item => !item.passed)) throw new Error(`Native render verification failed; inspect ${output}.`);
  console.log(`Native Prism: ${report.cases.length} cases passed their selected render and reopen checks. Evidence: ${output}`);
}
if(require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { runNative };
