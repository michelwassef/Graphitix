'use strict';

const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { RUNTIME_ENTRIES, inspectPublicationTree, assertStaticReferences } = require('./pages-publication-contract.cjs');

const root = path.resolve(__dirname, '..');
const forbiddenPaths = [
  '.claude', '.vscode', 'coverage', 'artifacts', 'tmp',
  'playwright-report', 'test-results', 'desktop/app',
  'desktop/dist', 'scripts/__pycache__'
];

function assertUntracked(relativePath) {
  const trackedFiles = execFileSync('git', ['ls-files', '--cached', '--', relativePath], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).split(/\r?\n/).filter(Boolean);
  if (trackedFiles.length) {
    throw new Error(`Publication artifact is tracked: ${trackedFiles.join(', ')}`);
  }
}

function hasGitIndex() {
  try {
    return execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
    }).trim() === 'true';
  } catch (_error) {
    return false;
  }
}

function main() {
  // Archive-based release validation has no Git index. In both environments,
  // the actual published source tree remains authoritative.
  if (hasGitIndex()) {
    forbiddenPaths.forEach(assertUntracked);
  }
  inspectPublicationTree(root, RUNTIME_ENTRIES);
  assertStaticReferences(root);
  console.log('GitHub Pages readiness checks passed.');
}

main();
