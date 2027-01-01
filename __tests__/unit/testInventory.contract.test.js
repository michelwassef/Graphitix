'use strict';
const { isGovernedE2ESkip, isGovernedJestSkip, parseSkipPolicy } = require('../../test-support/skipGovernance.js');

const path = require('path');
const fs = require('fs');
const {
  EXPECTED_COMPONENT_TYPES,
  collectStaticInventory,
  collectSkipDeclarations,
  findDuplicateJestProjectPaths,
  validateSuppressedFailurePolicy
} = require('../../scripts/test-inventory.cjs');
const { buildFileManifest, validateManifest } = require('../../test-support/testManifest.js');
const { getScenarioIdsForFile } = require('../../test-support/scenarioCatalog.js');
const { summarizeTestOrganization, validateTestOrganization } = require('../../test-support/testOrganization.js');
const { renderInventoryCsv } = require('../../scripts/generate-testing-inventory.cjs');

describe('test inventory static contract', () => {
  test('generated CSV retains CRLF line endings', () => {
    const csv = renderInventoryCsv({ manifest: { entries: [] } });
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.replace(/\r\n/g, '')).not.toContain('\n');
  });

  test('has no undiscovered Jest-style specs and uses the canonical catalog', () => {
    const inventory = collectStaticInventory(path.resolve(__dirname, '../..'));

    expect(inventory.files.orphanJestSpecs).toBe(0);
    expect(inventory.catalog.types).toEqual(EXPECTED_COMPONENT_TYPES);
    expect(inventory.catalog.frozen).toBe(true);
    expect(inventory.patterns.componentMatrixArrays.count).toBe(0);
    expect(inventory.catalog.workerSourceTypes).toEqual(inventory.catalog.workerCatalogTypes);
    expect(inventory.catalog.impactMapComponentTypes).toEqual(EXPECTED_COMPONENT_TYPES);
    expect(inventory.organization.legacyRootSuites).toEqual([]);
    expect(inventory.organization.oversizedLegacyRoot).toEqual([]);
    expect(inventory.organization.oversized.length).toBeGreaterThan(0);
    expect(inventory.patterns.directComponentBootstraps.every(record => record.review)).toBe(true);
  });

  test('Jest wildcard discovery is rooted in the canonical test tree', () => {
    const { projects } = require('../../jest.config.js');
    for (const project of projects) {
      for (const pattern of project.testMatch.filter(value => value.includes('*'))) {
        expect(pattern.startsWith('<rootDir>/__tests__/')).toBe(true);
      }
    }
  });

  test('rejects ungrouped suites even when they are below the oversized limit', () => {
    const organization = summarizeTestOrganization([
      { file: '__tests__/root.test.js', lines: 40 },
      { file: 'e2e/root.spec.js', lines: 55 }
    ]);

    expect(organization.legacyRootSuites.map(suite => suite.file)).toEqual([
      '__tests__/root.test.js', 'e2e/root.spec.js'
    ]);
    expect(validateTestOrganization(organization)).toEqual([
      'test suites must be grouped beneath a layer or capability directory: __tests__/root.test.js, e2e/root.spec.js'
    ]);
  });

  test('rejects Jest files discovered in more than one project', () => {
    expect(findDuplicateJestProjectPaths({
      unit: ['shared.test.js', 'unit.test.js'],
      architecture: ['shared.test.js'],
      dom: ['dom.test.js']
    })).toEqual([
      { file: 'shared.test.js', projects: ['unit', 'architecture'] }
    ]);
  });

  test('permits empty catches only in the bounded diagnostic probe', () => {
    expect(validateSuppressedFailurePolicy([
      { file: 'e2e/diagnostics/box-scatter.render-cache-lifecycle.diagnostic.spec.js', count: 2 }
    ])).toEqual([]);
    expect(validateSuppressedFailurePolicy([
      { file: 'e2e/scatter/scatter.tab-grid-leak.repro.spec.js', count: 1 }
    ])).toEqual([
      'E2E spec suppresses failures outside reviewed diagnostics: e2e/scatter/scatter.tab-grid-leak.repro.spec.js'
    ]);
    expect(validateSuppressedFailurePolicy([
      { file: 'e2e/diagnostics/box-scatter.render-cache-lifecycle.diagnostic.spec.js', count: 3 }
    ])).toEqual([
      'E2E diagnostic exceeds its reviewed empty-catch allowance: e2e/diagnostics/box-scatter.render-cache-lifecycle.diagnostic.spec.js'
    ]);
  });

  test('reports the high-risk test patterns needed for migration tracking', () => {
    const inventory = collectStaticInventory(path.resolve(__dirname, '../..'));

    expect(inventory.patterns.e2eWaitForTimeout.count).toBe(0);
    expect(inventory.patterns.e2eSetTimeout.count).toBeGreaterThan(0);
    expect(inventory.patterns.e2ePageEvaluate.count).toBeGreaterThan(0);
    expect(inventory.patterns.e2eArtifactWrites.count).toBeGreaterThan(0);
    expect(inventory.patterns.e2eFixedArtifactPaths.count).toBe(0);
    expect(inventory.patterns.looseTestFixtures.count).toBe(0);
    expect(inventory.patterns.unversionedTestFixtures.count).toBe(0);
    expect(inventory.patterns.legacyFixtureDirectories.count).toBe(0);
    expect(inventory.patterns.jestProductionRequires.count).toBeGreaterThan(0);
    expect(inventory.patterns.jestSourceReads.count).toBeGreaterThan(0);
    expect(inventory.patterns.jestFileReads.count).toBe(
      inventory.patterns.jestSourceReads.count
      + inventory.patterns.jestFixtureReads.count
      + inventory.patterns.jestGeneratedArtifactReads.count
    );
    expect(inventory.patterns.jestFixtureReads.count).toBeGreaterThan(0);
    expect(inventory.patterns.jestGeneratedArtifactReads.count).toBeGreaterThan(0);
    expect(inventory.patterns.lifecycleSourceTextReads).toEqual({ count: 0, files: [] });
    expect(inventory.patterns.e2eContractWaitForTimeout.count).toBe(0);
    expect(inventory.patterns.e2eContractSetTimeout.count).toBe(0);
    expect(inventory.patterns.e2eContractSuppressedFailures.count).toBe(0);
  });

  test('requires every conditional skip to state its reason and governed browser or fixture scope', () => {
    const inventory = collectStaticInventory(path.resolve(__dirname, '../..'));
    expect(inventory.patterns.fixmes.count).toBe(0);
    for (const fileRecord of inventory.patterns.skipDeclarations.files) {
      for (const match of fileRecord.matches) {
        expect(match.reasonText || /,\s*['"`][^'"`\r\n]+['"`]/.test(match.text)).toBeTruthy();
        expect(match.skipPolicy).toEqual({
          issueId: expect.any(String),
          owner: expect.any(String),
          expiresOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          removalGate: expect.any(String)
        });
        if (fileRecord.file.startsWith('e2e/')) {
          expect(isGovernedE2ESkip(match)).toBe(true);
        } else {
          expect(isGovernedJestSkip(match, fileRecord.file)).toBe(true);
        }
      }
    }
  });

  test('private witness provisioning distinguishes optional, mandatory and broken inputs', () => {
    const os = require('node:os');
    const { privateWitnessUnavailable, privateWitnessTest } = require('../../test-support/privateWitness');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'graphitix-witness-'));
    const filename = path.join(directory, 'fixture.prism');
    const original = process.env;
    const key = 'GRAPHITIX_TEST_PRIVATE_WITNESS';
    try {
      process.env = { ...original };
      delete process.env[key];
      delete process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES;
      expect(() => privateWitnessUnavailable('UNRELATED_FLAG')).toThrow(TypeError);
      expect(privateWitnessUnavailable(key)).toBe(true);
      const registration = Object.assign(() => {}, { skip: () => {} });
      const policy = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
      expect(privateWitnessTest(registration, key, 'file', policy)).toBe(registration.skip);
      expect(() => privateWitnessTest(registration, key, 'file', 'not governed')).toThrow(TypeError);
      process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES = '1';
      expect(() => privateWitnessUnavailable(key)).toThrow(key);
      expect(() => privateWitnessTest(registration, key, 'file', policy)).toThrow(key);
      process.env[key] = filename;
      expect(() => privateWitnessUnavailable(key)).toThrow(key);
      fs.writeFileSync(filename, 'test');
      expect(privateWitnessUnavailable(key)).toBe(false);
      expect(privateWitnessTest(registration, key, 'file', policy)).toBe(registration);
      expect(() => privateWitnessTest(registration, key, 'directory', '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Private native reference directory unavailable.')).toThrow(key);
      process.env[key] = directory;
      expect(() => privateWitnessUnavailable(key)).toThrow(key);
    } finally {
      process.env = original;
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test('discovers bare skip references, conditional aliases, and governed registrations', () => {
    const os = require('node:os');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'graphitix-skip-ast-'));
    const filename = 'fixture.test.js';
    try {
      fs.writeFileSync(path.join(directory, filename), [
        'const select = missing ? test : test.skip;',
        'const alias = test["skip"];',
        'test.skip("direct", () => {});',
        'privateWitnessTest(test, "GRAPHITIX_TEST_PRIVATE", "file", "[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Private native file unavailable.")("native", () => {});',
        'privateWitnessTest(describe, "GRAPHITIX_TEST_PRIVATE_SUITE", "file", "[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Private native file unavailable.")("native suite", () => {});',
        '// test.skip("comment");',
        'const literal = "test.skip()";',
        'expect(privateWitnessTest(fakeTest, key, "file", reason)).toBe(fakeTest);'
      ].join('\n'));
      const matches = collectSkipDeclarations([filename], directory).files[0].matches;
      expect(matches.map(match => match.registration)).toEqual([
        'unreviewed-reference', 'unreviewed-reference', 'direct', 'privateWitnessTest', 'privateWitnessTest'
      ]);
      expect(matches.map(match => isGovernedJestSkip(match, filename))).toEqual([false,false,false,true,true]);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test('private witness scope does not admit arbitrary skip conditions', () => {
    const policy = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning]';
    const governed = text => isGovernedE2ESkip({
      text,
      skipPolicy: parseSkipPolicy(text),
      privateWitnessCheck: /privateWitnessUnavailable\s*\(/.test(text),
      fixtureProvisioningCondition: /privateWitnessUnavailable\s*\(/.test(text)
    });
    expect(governed(`test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_A', 'GRAPHITIX_PRISM_B'), '${policy} Missing fixture');`)).toBe(true);
    expect(governed(`test.skip(true, '${policy} Broken test');`)).toBe(false);
    expect(governed(`test.skip(!fixture, '${policy} Missing fixture');`)).toBe(false);
    expect(isGovernedE2ESkip({
      skipPolicy: parseSkipPolicy(policy), privateWitnessCheck: true,
      fixtureProvisioningCondition: false
    })).toBe(false);
  });

  test('resolves policy constants and dynamic private witness keys through the AST', () => {
    const rootDir = path.resolve(__dirname, '../..');
    const declarations = collectSkipDeclarations(
      ['e2e/prism/prism.automatic-statistical-results.spec.js'], rootDir
    ).files[0].matches;
    const skips = declarations.filter(match => match.text === 'test.skip(privateWitnessUnavailable(key),skipReason)');
    expect(skips.length).toBeGreaterThan(0);
    for (const skip of skips) {
      expect(skip.skipPolicy?.removalGate).toBe('private-native-fixture-provisioning');
      expect(skip.reasonText).toMatch(/\[skip-policy/);
      expect(isGovernedE2ESkip(skip)).toBe(true);
    }
  });

  test('external fixture policy accepts only a missing fixture path condition', () => {
    const policy = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning]';
    expect(isGovernedE2ESkip({
      skipPolicy: parseSkipPolicy(policy), externalFixtureCheck: true,
      fixtureProvisioningCondition: true
    })).toBe(true);
    expect(isGovernedE2ESkip({
      skipPolicy: parseSkipPolicy(policy), externalFixtureCheck: false
    })).toBe(false);
  });

  test('external fixture checks reject unrelated flags and enforce strict paths', () => {
    const os = require('node:os');
    const { externalFixtureUnavailable } = require('../../e2e/helpers/privateWitness');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'graphitix-external-fixture-'));
    const key = 'GRAPHITIX_TEST_EXTERNAL_FIXTURE';
    const original = process.env;
    try {
      process.env = { ...original };
      delete process.env[key];
      delete process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES;
      expect(() => externalFixtureUnavailable('UNRELATED_FLAG')).toThrow(TypeError);
      expect(externalFixtureUnavailable(key)).toBe(true);
      process.env[key] = path.join(directory, 'missing');
      expect(() => externalFixtureUnavailable(key)).toThrow(key);
      process.env[key] = directory;
      expect(() => externalFixtureUnavailable(key, path.join(directory, 'missing'))).toThrow(key);
      delete process.env[key];
      process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES = '1';
      expect(() => externalFixtureUnavailable(key)).toThrow(key);
      process.env[key] = directory;
      expect(externalFixtureUnavailable(key)).toBe(false);
      expect(() => externalFixtureUnavailable(key, path.join(directory, 'missing'))).toThrow(key);
      fs.writeFileSync(path.join(directory, 'fixture.prism'), 'fixture');
      expect(externalFixtureUnavailable(key, path.join(directory, 'fixture.prism'))).toBe(false);
    } finally {
      process.env = original;
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test('requires explicit scenario ownership for every discovered file', () => {
    const inventory = collectStaticInventory(path.resolve(__dirname, '../..'));
    const discovered = [...inventory._files.jestTests, ...inventory._files.e2eSpecs].sort();
    const unmapped = discovered.filter(file => getScenarioIdsForFile(file).length === 0);
    expect(unmapped).toEqual([]);
  });

  test('correctness suites require the catalogued example action instead of optional clicks', () => {
    const rootDir = path.resolve(__dirname, '../..');
    const inventory = collectStaticInventory(rootDir);
    const legacyOptionalCallers = inventory._files.e2eSpecs.filter(file =>
      fs.readFileSync(path.join(rootDir, file), 'utf8').includes('clickExampleButtonIfPresent'));
    const driver = fs.readFileSync(path.join(rootDir, 'e2e/helpers/uiDriver.js'), 'utf8');
    const workspaceDriver = fs.readFileSync(path.join(rootDir, 'e2e/helpers/workspaceDriver.js'), 'utf8');

    expect(legacyOptionalCallers).toEqual([]);
    expect(driver).not.toContain('options.optional');
    expect(workspaceDriver).toContain('async function clickExpectedExampleButton');
    expect(workspaceDriver).not.toContain('optional: true');
  });

  test('every discovered browser suite has source-backed or reviewed setup classification', () => {
    const rootDir = path.resolve(__dirname, '../..');
    const staticInventory = collectStaticInventory(rootDir);
    const entries = buildFileManifest({ rootDir, e2ePaths: staticInventory._files.e2eSpecs });
    const reviewedInSuite = entries
      .filter(entry => entry.setupClassification === 'declared-in-suite')
      .map(entry => [entry.file, entry.setupEvidence]);

    expect(validateManifest(entries, { requireReviewedSetupClassification: true })).toEqual([]);
    expect(reviewedInSuite).toEqual([[
      'e2e/diagnostics/vendor.runtime.smoke.spec.js',
      expect.arrayContaining([expect.stringMatching(/^reviewed-in-suite:/)])
    ]]);
    expect(entries.some(entry => entry.setupClassification === 'ui')).toBe(true);
    expect(entries.some(entry => entry.setupClassification === 'api')).toBe(true);
    expect(entries.some(entry => entry.setupClassification === 'mixed')).toBe(true);
  });
});
