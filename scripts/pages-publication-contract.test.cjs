'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  RUNTIME_ENTRIES,
  parseStaticReference,
  collectStaticReferences,
  inspectPublicationTree,
  assertStaticReferences
} = require('./pages-publication-contract.cjs');

const root = path.resolve(__dirname, '..');

function fixture(callback) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'graphitix-pages-'));
  try {
    for (const entry of RUNTIME_ENTRIES) {
      const location = path.join(temp, entry);
      fs.mkdirSync(path.dirname(location), { recursive: true });
      if (['css', 'js', 'libs', 'assets'].includes(entry)) {
        fs.mkdirSync(location);
      } else {
        fs.writeFileSync(location, entry === 'index.html'
          ? '<script src="js/app.js"></script><link rel="manifest" href="manifest.webmanifest">'
          : 'fixture');
      }
    }
    fs.writeFileSync(path.join(temp, 'js/app.js'), '/*fixture*/');
    fs.writeFileSync(path.join(temp, 'manifest.webmanifest'), '{}');
    return callback(temp);
  } finally {
    fs.rmSync(temp, { force: true, recursive: true });
  }
}

test('current runtime has valid publishable assets and static references', () => {
  inspectPublicationTree(root);
  const refs = assertStaticReferences(root);
  assert.ok(refs.includes('manifest.webmanifest'));
  assert.ok(refs.some(ref => ref.startsWith('js/')));
});

test('rejects traversal, encoded traversal, network-path and local protocol references', () => {
  const unsafe = [
    '../private.prism', 'js/../../secrets.txt', 'js/%2e%2e/private.txt',
    'js/%2e%2e%2fprivate.txt', '%2fetc%2fpasswd', '/etc/passwd',
    '\\server\\file', '//server/file', 'file:///etc/passwd',
    'javascript:alert(1)', 'not-public.txt', 'js/file%00.txt'
  ];
  unsafe.forEach(ref => assert.throws(() => parseStaticReference(ref), undefined, ref));
  assert.equal(parseStaticReference('https://example.org/site.css'), null);
  assert.equal(parseStaticReference('#anchor'), null);
  assert.equal(parseStaticReference('js/main.js?version=2#cache'), 'js/main.js');
});

test('deduplicates references and requires real public assets', () => {
  assert.deepEqual(collectStaticReferences(`<img src="assets/a.svg"><img src='assets/a.svg'><img src=assets/a.svg>`), ['assets/a.svg']);
  fixture(temp => {
    assert.equal(assertStaticReferences(temp).length, 2);
    fs.writeFileSync(path.join(temp, 'index.html'), '<img src="assets/missing.png">');
    assert.throws(() => assertStaticReferences(temp), /Missing publication reference/);
    fs.writeFileSync(path.join(temp, 'index.html'), '<img src="..%2fprivate.txt">');
    assert.throws(() => assertStaticReferences(temp), /Unsafe publication path/);
  });
});

test('rejects untracked private fixtures and secrets in runtime, independently of Git', () => {
  fixture(temp => {
    inspectPublicationTree(temp);
    const sensitive = path.join(temp, 'assets', 'untracked-sample.prism');
    fs.writeFileSync(sensitive, 'SECRET');
    assert.throws(() => inspectPublicationTree(temp), /Private file cannot be published/);
    fs.rmSync(sensitive);
    const report = path.join(temp, 'assets', 'test-report.txt');
    fs.writeFileSync(report, 'Tested with Prism ' + [99, 1, 2].join('.'));
    assert.throws(() => inspectPublicationTree(temp), /Prism application version cannot be published/);
    fs.rmSync(report);
    fs.writeFileSync(path.join(temp, 'js', '.env.production'), 'SECRET');
    assert.throws(() => inspectPublicationTree(temp), /Private file cannot be published/);
  });
});

test('rejects symlinked runtime entries instead of following them out of the tree', () => {
  fixture(temp => {
    const secret = path.join(temp, 'outside-secret');
    fs.mkdirSync(secret);
    fs.writeFileSync(path.join(secret, 'private.txt'), 'SECRET');
    const link = path.join(temp, 'assets', 'linked-data');
    // Windows directory junctions exercise the same lstat link rejection
    // without requiring Developer Mode or administrator privileges.
    fs.symlinkSync(secret, link, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => inspectPublicationTree(temp), /Symbolic link cannot be published/);
  });
});
