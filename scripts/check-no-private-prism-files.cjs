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

// A clean index does not establish a clean public commit history: files
// deleted by later commits remain downloadable from earlier commits.
function assertNoReachableNativeFixtureHistory(cwd, ref = 'HEAD') {
  const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
  if (shallow !== 'false') throw new Error('Complete Git history is required for native fixture privacy verification.');
  const pathspecs=['prism','pzfx','pzf','pzt','pzc'].map(ext=>`:(glob,icase)**/*.${ext}`);
  const witness=execFileSync('git',['rev-list','--max-count=1','--full-history',ref,'--',...pathspecs],{
    cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']
  }).trim();
  if(witness) throw new Error('Reachable Git history contains native Prism fixtures. Do not publish this ref.');
}

function main() {
  const tracked = gitTrackedFiles();
  const forbidden = (tracked || []).filter(file => /\.(?:prism|pzfx|pzf|pzt|pzc)$/i.test(file));
  if (forbidden.length) {
    throw new Error(`Tracked native Prism files are forbidden (${forbidden.length}):\n${forbidden.map(file => `- ${file}`).join('\n')}`);
  }
  if(tracked) assertNoReachableNativeFixtureHistory(root);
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

module.exports={assertNoReachableNativeFixtureHistory};

if(require.main===module){
  try {
    main();
  } catch (error) {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  }
}
