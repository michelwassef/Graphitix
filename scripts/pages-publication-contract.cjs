'use strict';

// The publication boundary is the static artifact, not the Git index. Both
// GitHub Pages checks and the ZIP-based release workflow use this contract.
const fs = require('node:fs');
const path = require('node:path');

const RUNTIME_ENTRIES = Object.freeze([
  'index.html', 'css', 'js', 'libs', 'assets',
  'LICENSE', 'README.md', '.nojekyll'
]);
const ROOT_REFERENCE_FILES = new Set(['manifest.webmanifest']);
const PUBLIC_DIRECTORIES = new Set(['css', 'js', 'libs', 'assets']);
const PRIVATE_EXTENSIONS = new Set(['.prism', '.pzfx', '.pzf', '.pzt', '.pzc', '.pem', '.key', '.p12', '.pfx']);
const TEST_APPLICATION_VERSION = /\bPrism[\s_-]+(?:version\s+)?\d+\.\d+(?:\.\d+)*\b/i;
const TEXT_SOURCE = /\.(?:[cm]?js|[cm]?ts|py|html?|css|svg|md|txt|json|ya?ml|csv)$/i;

function assertNoTestApplicationVersion(relativePath, bytes) {
  if (TEST_APPLICATION_VERSION.test(relativePath)
    || (TEXT_SOURCE.test(relativePath) && TEST_APPLICATION_VERSION.test(bytes.toString('utf8')))) {
    throw new Error(`Prism application version cannot be published: ${relativePath}`);
  }
}
const PRIVATE_FILENAMES = /^(?:\.env(?:\..*)?|id_rsa(?:\.pub)?|id_ed25519(?:\.pub)?|credentials(?:\.json)?|\.ds_store)$/i;

function assertPublicFile(relativePath) {
  const value = String(relativePath || '');
  if (!value || value.includes('\\') || /[\x00-\x1f\x7f]/.test(value) || value.startsWith('/') || value.startsWith('~')
    || /^[A-Za-z]:/.test(value) || value.split('/').some(segment => !segment || segment === '.' || segment === '..')) {
    throw new Error(`Unsafe publication path: ${value}`);
  }
  const first = value.split('/')[0];
  if (!PUBLIC_DIRECTORIES.has(first) && !ROOT_REFERENCE_FILES.has(value)
    && !RUNTIME_ENTRIES.includes(value)) {
    throw new Error(`Unapproved publication path: ${value}`);
  }
  const basename = path.posix.basename(value);
  if (PRIVATE_EXTENSIONS.has(path.posix.extname(value).toLowerCase())
    || PRIVATE_FILENAMES.test(basename)) {
    throw new Error(`Private file cannot be published: ${value}`);
  }
  return value;
}

function parseStaticReference(rawRef) {
  const raw = String(rawRef || '').trim();
  if (!raw || /^(?:https?:|data:|#|mailto:|tel:|blob:)/i.test(raw)) {
    return null;
  }
  if (raw.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(raw)) {
    throw new Error(`Unsafe HTML reference: ${raw}`);
  }
  const reference = raw.split(/[?#]/)[0];
  let decoded;
  try {
    decoded = decodeURIComponent(reference);
  } catch (_error) {
    throw new Error(`Invalid HTML reference encoding: ${raw}`);
  }
  if (decoded.includes('\0') || /[?#]/.test(decoded)) {
    throw new Error(`Unsafe HTML reference: ${raw}`);
  }
  return assertPublicFile(decoded);
}

function collectStaticReferences(html) {
  const attributes = String(html || '').matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi);
  return Array.from(new Set(Array.from(attributes, match =>
    parseStaticReference(match[1] ?? match[2] ?? match[3])).filter(Boolean)));
}

function inspectPublicationEntry(root, relativePath) {
  const relative = assertPublicFile(relativePath);
  const full = path.join(root, ...relative.split('/'));
  const info = fs.lstatSync(full);
  if (info.isSymbolicLink()) {
    throw new Error(`Symbolic link cannot be published: ${relative}`);
  }
  if (info.isDirectory()) {
    for (const name of fs.readdirSync(full).sort()) {
      inspectPublicationEntry(root, `${relative}/${name}`);
    }
  } else if (!info.isFile()) {
    throw new Error(`Non-file publication entry: ${relative}`);
  } else if (TEXT_SOURCE.test(relative)) {
    assertNoTestApplicationVersion(relative, fs.readFileSync(full));
  }
}

function inspectPublicationTree(root, entries = RUNTIME_ENTRIES) {
  for (const entry of entries) {
    inspectPublicationEntry(root, entry);
  }
}

function assertStaticReferences(root, html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')) {
  const refs = collectStaticReferences(html);
  for (const ref of refs) {
    const full = path.join(root, ...ref.split('/'));
    if (!fs.existsSync(full)) {
      throw new Error(`Missing publication reference: ${ref}`);
    }
    inspectPublicationEntry(root, ref);
  }
  return refs;
}

module.exports = {
  RUNTIME_ENTRIES,
  ROOT_REFERENCE_FILES,
  assertPublicFile,
  assertNoTestApplicationVersion,
  parseStaticReference,
  collectStaticReferences,
  inspectPublicationEntry,
  inspectPublicationTree,
  assertStaticReferences
};
