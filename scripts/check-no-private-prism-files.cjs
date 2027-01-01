'use strict';

const path = require('node:path');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { inspectPublicationTree, assertStaticReferences, assertNoTestApplicationVersion } = require('./pages-publication-contract.cjs');

const root = path.resolve(__dirname, '..');

function gitTrackedFiles() {
  try {
    const tracked = execFileSync('git', ['ls-files', '-z'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
    });
    return tracked.split('\0').filter(Boolean);
  } catch (error) {
    // A downloaded ZIP intentionally has no Git index; the publication tree
    // is still checked, and we do not invent an all-clear for tracked files.
    try {
      execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
        cwd: root, stdio: 'ignore'
      });
    } catch (_missingGit) {
      return null;
    }
    throw new Error(`Could not check tracked native fixtures: ${error.message}`);
  }
}

// The deployment gate inspects the current tracked tree and published runtime.
function findTrackedNativeFixtures(tracked) {
  return tracked.filter(file => /\.(?:prism|pzfx|pzf|pzt|pzc)$/i.test(file));
}

function main() {
  const tracked = gitTrackedFiles();
  const forbidden = findTrackedNativeFixtures(tracked || []);
  if (forbidden.length) {
    throw new Error(`Tracked native Prism files are forbidden (${forbidden.length}):\n${forbidden.map(file => `- ${file}`).join('\n')}`);
  }
  for (const file of tracked || []) {
    const full = path.join(root, file);
    if (/\.(?:[cm]?js|[cm]?ts|py|html?|css|svg|md|txt|json|ya?ml|csv)$/i.test(file)
      && fs.existsSync(full) && fs.lstatSync(full).isFile()) {
      assertNoTestApplicationVersion(file, fs.readFileSync(full));
    }
  }
  // Also reject UNTRACKED private fixtures or secrets that would be copied
  // by the Pages builder; Git status alone cannot establish publication safety.
  inspectPublicationTree(root);
  assertStaticReferences(root);
  console.log(tracked
    ? 'No native Prism files are tracked or present in the published runtime.'
    : 'No private files in the published runtime (Git index unavailable in ZIP).');
}

module.exports={findTrackedNativeFixtures};

if(require.main===module){
  try {
    main();
  } catch (error) {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  }
}
