'use strict';

// Certifies a production Scatter star edit through Prism open, Save As, and reopen.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'artifacts/prism-star-writeback');
const { runNative } = require('./certify-prism-native.cjs');
const quoted = value => {
  if (/['"\r\n]/.test(value)) throw new Error('Native Prism paths cannot contain quotes or line breaks.');
  return `"${value}"`;
};

async function main() {
  await fs.mkdir(output, { recursive: true });
  execFileSync(process.execPath, [path.join(__dirname, 'generate-prism-saveback-candidates.cjs'),
    '--components', 'scatter-star', '--output', output], { stdio: 'inherit' });
  const manifestPath = path.join(output, 'manifest.json');
  const [item] = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const saved = path.join(output, `${item.component}-native-resaved.prism`);
  const sourceImage = path.join(output, 'scatter-star-source.png');
  const openedImage = path.join(output, 'scatter-star-opened.png');
  const reopenedImage = path.join(output, 'scatter-star-reopened.png');
  const source = item.sourceFile;
  await runNative([
    `Open ${quoted(source)}`, 'GoTo G, 1', `ExportPNG ${quoted(sourceImage)} 100`, 'Close',
    `Open ${quoted(item.file)}`, 'GoTo G, 1', `ExportPNG ${quoted(openedImage)} 100`,
    `Save ${quoted(saved)}`, 'Close',
    `Open ${quoted(saved)}`, 'GoTo G, 1', `ExportPNG ${quoted(reopenedImage)} 100`, 'Close'
  ], 'scatter-star-writeback', output);
  execFileSync(process.execPath, [path.join(__dirname, 'generate-prism-saveback-candidates.cjs'),
    '--verify-native', '--output', output], { stdio: 'inherit' });
  const pixelSummary = execFileSync('python', ['-c', [
    'import json,sys,hashlib',
    'from PIL import Image',
    'out={}',
    'for p in sys.argv[1:]:',
    ' im=Image.open(p).convert("RGBA"); raw=im.tobytes()',
    ' out[p]={"size":list(im.size),"sha256":hashlib.sha256(raw).hexdigest(),"redPixels":sum(1 for r,g,b,a in im.getdata() if r>245 and g<12 and b<12 and a>240)}',
    'print(json.dumps(out))'
  ].join('\n'), sourceImage, openedImage, reopenedImage], { encoding: 'utf8' });
  const pixels = JSON.parse(pixelSummary);
  const [before, open, reopen] = [sourceImage, openedImage, reopenedImage].map(file => pixels[file]);
  const passed = open.sha256 !== before.sha256 && open.sha256 === reopen.sha256
    && open.size.join('x') === reopen.size.join('x') && open.redPixels >= 20;
  const report = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  report[0].nativeSaveAsFile = saved;
  report[0].nativeImages = { source: sourceImage, opened: openedImage, reopened: reopenedImage };
  report[0].nativeVisualVerification = { passed,
    sourceChanged: open.sha256 !== before.sha256,
    SaveAsReopenMatches: open.sha256 === reopen.sha256 && open.size.join('x') === reopen.size.join('x'),
    visibleRedMarkerPixels: open.redPixels };
  await fs.writeFile(manifestPath, `${JSON.stringify(report, null, 2)}\n`);
  if (!passed) throw new Error('Native Prism did not retain and visibly render the Scatter star edit.');
  console.log(JSON.stringify(report[0].nativeVisualVerification));
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
