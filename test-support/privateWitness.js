'use strict';
const fs = require('node:fs');
const { parseSkipPolicy } = require('./skipGovernance');

// Public CI cannot redistribute private native references. Release verification
// can require all of them explicitly; a supplied but broken path is always an error.
function privateWitnessUnavailable(...keys) {
  const invalid = keys.filter(key => typeof key !== 'string' || !/^GRAPHITIX_[A-Z0-9_]+$/.test(key));
  if (invalid.length) throw new TypeError('Private witness checks require Graphitix environment keys');
  const missing = keys.filter(key => {
    const filename = process.env[key];
    if (!filename) return true;
    if (!fs.statSync(filename, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`Private witness ${key} is not a readable file`);
    }
    fs.accessSync(filename, fs.constants.R_OK);
    return false;
  });
  if (missing.length && process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES === '1') {
    throw new Error(`Missing required private witness variables: ${missing.join(', ')}`);
  }
  return missing.length > 0;
}

function externalFixtureUnavailable(key, candidatePath) {
  if (typeof key !== 'string' || !/^GRAPHITIX_[A-Z0-9_]+$/.test(key)) {
    throw new TypeError('External fixture checks require a Graphitix environment key');
  }
  if (!process.env[key]) {
    if (process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES === '1') {
      throw new Error(`Missing required external fixture variable: ${key}`);
    }
    return true;
  }
  if (arguments.length < 2) candidatePath = process.env[key];
  if (!candidatePath) throw new Error(`Missing required external fixture path: ${key}`);
  const stat = fs.statSync(candidatePath, { throwIfNoEntry: false });
  if (!stat || (!stat.isFile() && !stat.isDirectory())) {
    throw new Error(`External fixture ${key} is not a readable file or directory`);
  }
  fs.accessSync(candidatePath, fs.constants.R_OK);
  return false;
}

// Jest selects the test or suite registration function at discovery, whereas
// Playwright declares the skip at runtime. Both share path/strict-mode admission.
function privateWitnessTest(testCase, key, kind, reason) {
  const policy = parseSkipPolicy(reason);
  const gate = kind === 'file' ? 'private-native-fixture-provisioning'
    : kind === 'directory' ? 'external-fixture-provisioning' : null;
  if (!gate || policy?.removalGate !== gate) throw new TypeError('Invalid native witness skip policy');
  const missing = kind === 'file' ? privateWitnessUnavailable(key) : externalFixtureUnavailable(key);
  if (!missing && kind === 'directory' && !fs.statSync(process.env[key]).isDirectory()) {
    throw new Error('Private witness ' + key + ' is not a readable directory');
  }
  return missing ? testCase.skip : testCase;
}

module.exports = { privateWitnessUnavailable, externalFixtureUnavailable, privateWitnessTest };
