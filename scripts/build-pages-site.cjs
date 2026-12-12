'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureGeneratedAssets } = require('./generate-welcome-example-thumbnails.cjs');
const { generateReadmeExamples } = require('./generate-readme-examples.cjs');
const {
  RUNTIME_ENTRIES,
  assertStaticReferences,
  inspectPublicationTree
} = require('./pages-publication-contract.cjs');

const root = path.resolve(__dirname, '..');
const output = path.join(root, '_site');

function copyEntry(relativePath) {
  const source = path.join(root, relativePath);
  const target = path.join(output, relativePath);
  if (!fs.existsSync(source)) {
    throw new Error(`Missing required runtime entry: ${relativePath}`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

async function main() {
  // Check the full source tree BEFORE publishing any bytes. The build never
  // follows source symlinks, or copies arbitrary relative HTML references.
  inspectPublicationTree(root);
  const references = assertStaticReferences(root);
  await ensureGeneratedAssets();
  inspectPublicationTree(root);
  assertStaticReferences(root);
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output, { recursive: true });
  RUNTIME_ENTRIES.forEach(copyEntry);
  references.filter(ref => !fs.existsSync(path.join(output, ref))).forEach(copyEntry);
  await generateReadmeExamples(output);
  inspectPublicationTree(output);
  assertStaticReferences(output);
  console.log(`Built GitHub Pages site in ${path.relative(root, output)}`);
}

main().catch(error => {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
});
