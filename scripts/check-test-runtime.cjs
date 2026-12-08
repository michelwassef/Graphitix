'use strict';

const fs = require('fs');
const path = require('path');
const { satisfies } = require('semver');

const rootDir = path.resolve(__dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const range = packageJson.engines?.node;

if (!range || !satisfies(process.versions.node, range)) {
  console.error(`Unsupported Node.js runtime ${process.versions.node}; expected ${range || 'a declared Node engine range'}.`);
  process.exitCode = 1;
} else {
  console.log(`Test runtime supported: Node.js ${process.versions.node} (${range})`);
}
