'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { parse } = require('espree');
const { COMPONENT_CATALOG } = require('../test-support/componentCatalog.js');
const { COMPONENT_RULES } = require('../test-support/impactMap.js');
const {
  buildFileManifest,
  summarizeManifest,
  validateManifest
} = require('../test-support/testManifest.js');
const {
  summarizeTestOrganization,
  validateTestOrganization
} = require('../test-support/testOrganization.js');
const {
  collectDirectComponentBootstraps,
  validatePartialBootstrapReview
} = require('../test-support/partialBootstrapReview.js');
const { SCENARIO_CATALOG } = require('../test-support/scenarioCatalog.js');
const { parseSkipPolicy, isGovernedE2ESkip, isGovernedJestSkip } = require('../test-support/skipGovernance.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const JEST_PROJECT_NAMES = Object.freeze(require('../jest.config.js').projects.map(project => project.displayName));
const EXPECTED_COMPONENT_TYPES = [
  'venn', 'box', 'scatter', 'pca', 'line', 'heatmap',
  'surface', 'roc', 'survival', 'hist', 'pie'
];
const JEST_FIXTURE_READ_FILES = new Set([
  '__tests__/architecture/box.stripDatasetGap.regression.test.js',
  '__tests__/architecture/box.stripRadius.regression.test.js',
  '__tests__/dom/colorSchemes.customChoice.test.js',
  '__tests__/unit/forecast.regression.test.js',
  '__tests__/integration/pca.view.test.js',
  '__tests__/unit/regression.catalog.test.js',
  '__tests__/dom/tableImport.prism.test.js'
]);
const JEST_GENERATED_ARTIFACT_READ_FILES = new Set([
  '__tests__/architecture/generateComponentContracts.check.test.js',
  '__tests__/unit/jestShardRunner.contract.test.js',
  '__tests__/unit/testLaneRunner.contract.test.js',
  '__tests__/unit/vendorProvenance.contract.test.js',
  '__tests__/unit/welcome.example-assets.test.js'
]);
const LIFECYCLE_SOURCE_CONTRACT_FILES = new Set([
  '__tests__/dom/componentLifecycle.core.cache-and-editing.test.js',
  '__tests__/dom/componentLifecycle.core.cleanup-and-publication.test.js',
  '__tests__/dom/componentLifecycle.core.runtime-ownership.test.js'
]);
const E2E_EMPTY_CATCH_ALLOWANCES = new Map([
  // Diagnostic probes keep collecting evidence after optional readiness signals time out.
  ['e2e/diagnostics/box-scatter.render-cache-lifecycle.diagnostic.spec.js', 2]
]);

function toRelative(filePath, rootDir = ROOT_DIR) {
  return path.relative(rootDir, filePath).split(path.sep).join('/');
}

function walkFiles(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(absolute));
    } else if (entry.isFile()) {
      files.push(absolute);
    }
  }
  return files.sort();
}

function readSourceLines(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const lines = text.split(/\r?\n/);
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}

function countMatches(filePaths, pattern, rootDir = ROOT_DIR) {
  let count = 0;
  const files = [];
  for (const relative of filePaths) {
    const absolute = path.resolve(rootDir, relative);
    const text = fs.readFileSync(absolute, 'utf8');
    const matches = text.match(pattern) || [];
    if (matches.length > 0) {
      count += matches.length;
      files.push({ file: relative, count: matches.length });
    }
  }
  return { count, files };
}

function collectJestFileReads(filePaths, rootDir = ROOT_DIR) {
  const buckets = {
    sourceContracts: [],
    fixtures: [],
    generatedArtifacts: []
  };
  let totalCount = 0;

  for (const relative of filePaths) {
    const absolute = path.resolve(rootDir, relative);
    const text = fs.readFileSync(absolute, 'utf8');
    const matches = Array.from(text.matchAll(/\breadFileSync\s*\(/g)).map(match => ({
      file: relative,
      line: text.slice(0, match.index).split(/\r?\n/).length,
      text: text.split(/\r?\n/)[text.slice(0, match.index).split(/\r?\n/).length - 1].trim()
    }));
    if (matches.length === 0) continue;

    let bucket = 'sourceContracts';
    if (JEST_FIXTURE_READ_FILES.has(relative)) bucket = 'fixtures';
    if (JEST_GENERATED_ARTIFACT_READ_FILES.has(relative)) bucket = 'generatedArtifacts';
    buckets[bucket].push(...matches);
    totalCount += matches.length;
  }

  const toSummary = records => ({
    count: records.length,
    files: Array.from(new Set(records.map(record => record.file))).map(file => ({
      file,
      count: records.filter(record => record.file === file).length,
      lines: records.filter(record => record.file === file).map(record => record.line)
    }))
  });

  return {
    count: totalCount,
    sourceContracts: toSummary(buckets.sourceContracts),
    fixtures: toSummary(buckets.fixtures),
    generatedArtifacts: toSummary(buckets.generatedArtifacts)
  };
}

function collectSkipDeclarations(filePaths, rootDir = ROOT_DIR) {
  const files = [];
  let count = 0;
  for (const relative of filePaths) {
    const source = fs.readFileSync(path.resolve(rootDir, relative), 'utf8');
    if (!/\b(?:skip|privateWitnessTest|pythonOracleTest)\b/.test(source)) continue;
    const tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module', loc: true, range: true });
    const stringBindings = new Map();
    for (const statement of tree.body) {
      if (statement.type !== 'VariableDeclaration') continue;
      for (const declaration of statement.declarations) {
        if (declaration.id?.type === 'Identifier' && declaration.init?.type === 'Literal'
          && typeof declaration.init.value === 'string') {
          stringBindings.set(declaration.id.name, declaration.init.value);
        }
      }
    }
    const resolveString = node => node?.type === 'Literal' && typeof node.value === 'string'
      ? node.value
      : node?.type === 'Identifier' ? stringBindings.get(node.name) : undefined;
    const containsPrivateWitnessCheck = (node) => {
      if (!node || typeof node !== 'object') return false;
      if (Array.isArray(node)) return node.some(containsPrivateWitnessCheck);
      if (node.type === 'CallExpression' && node.callee?.type === 'Identifier'
        && node.callee.name === 'privateWitnessUnavailable') return true;
      return Object.entries(node).some(([key, value]) => key !== 'loc' && key !== 'range'
        && containsPrivateWitnessCheck(value));
    };
    const isFlag = node => ['Identifier', 'MemberExpression'].includes(node?.type)
      || (node?.type === 'UnaryExpression' && node.operator === '!' && isFlag(node.argument))
      || (node?.type === 'BinaryExpression' && ['===', '!==', '==', '!='].includes(node.operator)
        && [node.left, node.right].some(part => part?.type === 'Identifier')
        && [node.left, node.right].some(part => part?.type === 'Literal'))
      || (node?.type === 'CallExpression' && node.callee?.type === 'MemberExpression'
        && node.callee.property?.name === 'includes' && node.callee.object?.type === 'ArrayExpression'
        && node.callee.object.elements.length > 0
        && node.callee.object.elements.every(part => part?.type === 'Literal' && typeof part.value === 'string'));
    const isMissingFixturePredicate = node => {
      return node?.type === 'CallExpression' && node.callee?.type === 'Identifier'
        && node.callee.name === 'externalFixtureUnavailable'
        && node.arguments.length >= 1 && node.arguments[0]?.type === 'Literal'
        && typeof node.arguments[0].value === 'string'
        && /^GRAPHITIX_[A-Z0-9_]+$/.test(node.arguments[0].value)
        || node?.type === 'CallExpression' && node.callee?.type === 'Identifier'
          && node.callee.name === 'externalFixtureUnavailable'
          && node.arguments.length >= 1 && node.arguments[0]?.type === 'Identifier';
    };
    const containsExternalFixtureCheck = node => {
      if (!node || typeof node !== 'object') return false;
      if (Array.isArray(node)) return node.some(containsExternalFixtureCheck);
      if (isMissingFixturePredicate(node)) return true;
      return Object.entries(node).some(([key, value]) => key !== 'loc' && key !== 'range'
        && containsExternalFixtureCheck(value));
    };
    const isWitnessKeyArgument = node => {
      if (!node) return false;
      if (node.type === 'Literal') return typeof node.value === 'string' && /^GRAPHITIX_[A-Z0-9_]+$/.test(node.value);
      if (['Identifier', 'MemberExpression'].includes(node.type)) return true;
      if (node.type === 'SpreadElement') return isWitnessKeyArgument(node.argument);
      if (node.type === 'ArrayExpression') return node.elements.every(isWitnessKeyArgument);
      if (node.type === 'ConditionalExpression') return isFlag(node.test)
        && isWitnessKeyArgument(node.consequent) && isWitnessKeyArgument(node.alternate);
      return false;
    };
    const isPrivateWitnessCall = node => node?.type === 'CallExpression'
      && node.callee?.type === 'Identifier' && node.callee.name === 'privateWitnessUnavailable'
      && node.arguments.length > 0 && node.arguments.every(isWitnessKeyArgument);
    const isFixtureProvisioningCondition = node => {
      if (isPrivateWitnessCall(node) || isMissingFixturePredicate(node)) return true;
      if (!node || typeof node !== 'object') return false;
      if (node.type === 'LogicalExpression' && node.operator === '||') {
        return isFixtureProvisioningCondition(node.left) && isFixtureProvisioningCondition(node.right);
      }
      if (node.type === 'LogicalExpression' && node.operator === '&&') {
        return isFlag(node.left) && isFixtureProvisioningCondition(node.right);
      }
      if (node.type === 'ConditionalExpression') {
        return isFlag(node.test) && isFixtureProvisioningCondition(node.consequent)
          && isFixtureProvisioningCondition(node.alternate);
      }
      return false;
    };
    const matches = [];
    function visit(node, parent = null) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(child => visit(child, parent)); return; }
      const skipMember = node.type === 'MemberExpression'
        && ['test', 'it', 'describe'].includes(node.object?.name)
        && (node.computed ? node.property?.value === 'skip' : node.property?.name === 'skip');
      if (skipMember) {
        const direct = parent?.type === 'CallExpression' && parent.callee === node;
        const declaration = direct ? parent : node;
        const text = source.slice(...declaration.range);
        const condition = direct ? declaration.arguments[0] : null;
        const reasonText = direct ? resolveString(declaration.arguments[1]) : undefined;
        matches.push({
          line: declaration.loc.start.line, text, reasonText,
          registration: direct ? 'direct' : 'unreviewed-reference',
          privateWitnessCheck: containsPrivateWitnessCheck(condition),
          externalFixtureCheck: containsExternalFixtureCheck(condition),
          fixtureProvisioningCondition: isFixtureProvisioningCondition(condition),
          skipPolicy: parseSkipPolicy(text) || parseSkipPolicy(reasonText)
        });
      }
      // Registration selectors return a test function: a direct invocation
      // or a bound registration alias. Calls exercising the selector itself
      // (e.g. expect(selector(fakeTest, ...))) do not register a test.
      const selectsRegistration = (parent?.type === 'CallExpression' && parent.callee === node)
        || (parent?.type === 'VariableDeclarator' && parent.init === node);
      if (selectsRegistration && node.type === 'CallExpression'
        && ['privateWitnessTest', 'pythonOracleTest'].includes(node.callee?.name)) {
        const native = node.callee.name === 'privateWitnessTest';
        const text = source.slice(...node.range);
        const reasonText = resolveString(node.arguments[native ? 3 : 1]);
        const kind = native ? resolveString(node.arguments[2]) : null;
        matches.push({
          line: node.loc.start.line, text, reasonText,
          registration: node.callee.name,
          fixtureKind: kind,
          validRegistration: ['test', 'describe'].includes(node.arguments[0]?.name)
            && (native ? node.arguments.length === 4 && isWitnessKeyArgument(node.arguments[1])
              && ['file', 'directory'].includes(kind) : node.arguments.length === 2),
          skipPolicy: parseSkipPolicy(reasonText)
        });
      }
      for (const [key, value] of Object.entries(node)) {
        if (key !== 'loc' && key !== 'range') visit(value, node);
      }
    }
    visit(tree);
    if (matches.length) {
      count += matches.length;
      files.push({ file: relative, matches });
    }
  }
  return { count, files };
}

function collectArtifactWrites(filePaths, rootDir = ROOT_DIR) {
  const records = [];
  const patterns = [
    /\btestInfo\.(?:attach|outputPath|outputDir)\s*\(/,
    /\b(?:writeFileSync|writeFile|copyFileSync|createWriteStream)\s*\(/,
    /\b(?:artifacts|test-results|playwright-report)\b/
  ];
  for (const relative of filePaths) {
    const text = fs.readFileSync(path.resolve(rootDir, relative), 'utf8');
    const lines = text.split(/\r?\n/);
    const matches = [];
    lines.forEach((line, index) => {
      if (!patterns.some(pattern => pattern.test(line))) return;
      matches.push({ line: index + 1, text: line.trim() });
    });
    if (matches.length > 0) records.push({ file: relative, matches });
  }
  return {
    count: records.reduce((total, record) => total + record.matches.length, 0),
    files: records
  };
}

function collectFixedScratchPaths(filePaths, rootDir = ROOT_DIR) {
  const sourceMatches = countMatches(
    filePaths,
    /path\.resolve\(__dirname,\s*(?:['"]\.\.['"],\s*)?['"]\.tmp[^'"]*['"]\s*\)/g,
    rootDir
  );
  const generatedDirectories = [
    '.tmp',
    'e2e/.tmp',
    '__tests__/tab-isolation-regression/artifacts'
  ].filter(relative => fs.existsSync(path.resolve(rootDir, relative)));
  return {
    count: sourceMatches.count + generatedDirectories.length,
    files: [
      ...sourceMatches.files,
      ...generatedDirectories.map(file => ({ file, count: 1 }))
    ]
  };
}

function validateSuppressedFailurePolicy(records = []) {
  const failures = [];
  for (const record of records) {
    const allowance = E2E_EMPTY_CATCH_ALLOWANCES.get(record.file);
    if (allowance === undefined) {
      failures.push(`E2E spec suppresses failures outside reviewed diagnostics: ${record.file}`);
    } else if (record.count > allowance) {
      failures.push(`E2E diagnostic exceeds its reviewed empty-catch allowance: ${record.file}`);
    }
  }
  return failures;
}

function collectLooseTestFixtures(rootDir = ROOT_DIR) {
  const testsDirectory = path.join(rootDir, '__tests__');
  if (!fs.existsSync(testsDirectory)) {
    return { count: 0, files: [] };
  }
  const fixtureExtensions = new Set(['.csv', '.graph', '.prism', '.pzfx', '.zip']);
  const files = fs.readdirSync(testsDirectory, { withFileTypes: true })
    .filter(entry => entry.isFile() && fixtureExtensions.has(path.extname(entry.name).toLowerCase()))
    .map(entry => toRelative(path.join(testsDirectory, entry.name), rootDir));
  return { count: files.length, files: files.map(file => ({ file, count: 1 })) };
}

function collectUnversionedTestFixtures(rootDir = ROOT_DIR) {
  const fixturesDirectory = path.join(rootDir, '__tests__', 'fixtures');
  const fixtureExtensions = new Set(['.csv', '.graph', '.prism', '.pzfx', '.zip']);
  const prefix = '__tests__/fixtures/';
  const files = walkFiles(fixturesDirectory)
    .filter(file => fixtureExtensions.has(path.extname(file).toLowerCase()))
    .map(file => toRelative(file, rootDir))
    .filter(relative => {
      const fixtureRelative = relative.startsWith(prefix) ? relative.slice(prefix.length) : relative;
      return !/^[^/]+\/v\d+(?:\/|$)/i.test(fixtureRelative);
    });
  return { count: files.length, files: files.map(file => ({ file, count: 1 })) };
}

function collectLegacyFixtureDirectories(rootDir = ROOT_DIR) {
  const directories = ['prism files']
    .filter(relative => fs.existsSync(path.resolve(rootDir, relative)));
  return {
    count: directories.length,
    files: directories.map(file => ({ file, count: 1 }))
  };
}

function collectComponentBootstrapRecords(filePaths, rootDir = ROOT_DIR) {
  const records = [];
  for (const relative of filePaths) {
    const text = fs.readFileSync(path.resolve(rootDir, relative), 'utf8');
    const requires = Array.from(text.matchAll(/require\s*\(\s*['"]([^'"]*js\/components\/[^'"]+)['"]\s*\)/g))
      .map(match => match[1]);
    if (requires.length > 0) records.push({ file: relative, requires });
  }
  return collectDirectComponentBootstraps(records);
}

function collectWorkerComponentTypes(rootDir = ROOT_DIR) {
  return COMPONENT_CATALOG
    .filter(component => {
      const componentPath = path.join(rootDir, 'js', 'components', `${component.type}.js`);
      if (!fs.existsSync(componentPath)) return false;
      return /Shared\.Workers|\b[A-Za-z]+Worker\b|\bWorker\b/.test(fs.readFileSync(componentPath, 'utf8'));
    })
    .map(component => component.type);
}

function collectStaticInventory(rootDir = ROOT_DIR) {
  const testFiles = walkFiles(path.join(rootDir, '__tests__'))
    .filter(file => /\.(?:test|spec)\.js$/.test(file))
    .map(file => toRelative(file, rootDir));
  const jestFiles = testFiles.filter(file => file.endsWith('.test.js'));
  const orphanJestSpecs = testFiles.filter(file => file.endsWith('.spec.js'));
  const e2eSpecs = walkFiles(path.join(rootDir, 'e2e'))
    .filter(file => file.endsWith('.spec.js'))
    .map(file => toRelative(file, rootDir));
  const contractSpecs = e2eSpecs.filter(file => /\.contract\.spec\.js$/.test(file));
  const testTree = walkFiles(path.join(rootDir, '__tests__'))
    .filter(file => file.endsWith('.js'))
    .map(file => toRelative(file, rootDir));
  const e2eTree = walkFiles(path.join(rootDir, 'e2e'))
    .filter(file => file.endsWith('.js'))
    .map(file => toRelative(file, rootDir));

  const staticFiles = {
    jestTests: jestFiles,
    orphanJestSpecs,
    e2eSpecs,
    testTree,
    e2eTree
  };
  const organization = summarizeTestOrganization([
    ...jestFiles.map(file => ({ file, lines: readSourceLines(path.resolve(rootDir, file)) })),
    ...e2eSpecs.map(file => ({ file, lines: readSourceLines(path.resolve(rootDir, file)) }))
  ]);
  const jestFileReads = collectJestFileReads(jestFiles, rootDir);
  const skipDeclarations = collectSkipDeclarations([...jestFiles, ...e2eSpecs], rootDir);
  const lifecycleTextReads = {
    count: jestFileReads.sourceContracts.files
      .filter(record => LIFECYCLE_SOURCE_CONTRACT_FILES.has(record.file))
      .reduce((total, record) => total + record.count, 0),
    files: jestFileReads.sourceContracts.files
      .filter(record => LIFECYCLE_SOURCE_CONTRACT_FILES.has(record.file))
  };

  return {
    files: {
      jestTestFiles: jestFiles.length,
      testFilesPresent: testFiles.length,
      orphanJestSpecs: orphanJestSpecs.length,
      e2eSpecs: e2eSpecs.length,
      testTreeJavaScript: testTree.length,
      e2eTreeJavaScript: e2eTree.length
    },
    lines: {
      jestSpecs: jestFiles.reduce((sum, file) => sum + readSourceLines(path.resolve(rootDir, file)), 0),
      testTree: testTree.reduce((sum, file) => sum + readSourceLines(path.resolve(rootDir, file)), 0),
      e2eSpecs: e2eSpecs.reduce((sum, file) => sum + readSourceLines(path.resolve(rootDir, file)), 0),
      e2eTree: e2eTree.reduce((sum, file) => sum + readSourceLines(path.resolve(rootDir, file)), 0)
    },
    organization,
    patterns: {
      e2eWaitForTimeout: countMatches(e2eSpecs, /\bwaitForTimeout\s*\(/g, rootDir),
      e2eSetTimeout: countMatches(e2eSpecs, /\bsetTimeout\s*\(/g, rootDir),
      e2ePageEvaluate: countMatches(e2eSpecs, /\bpage\.evaluate\s*\(/g, rootDir),
      // Playwright locator actions are awaited; this metric targets the
      // synchronous element.click() calls used inside page.evaluate setup.
      e2eDirectDomClicks: countMatches(e2eSpecs, /(?<!await )\b(?:button|element|node)\.click\s*\(/g, rootDir),
      e2eSuppressedFailures: countMatches(e2eSpecs, /\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\)/g, rootDir),
      e2eArtifactWrites: collectArtifactWrites(e2eSpecs, rootDir),
      e2eFixedArtifactPaths: countMatches(e2eSpecs, /path\.resolve\(\s*(?:process\.cwd\(\)\s*,\s*)?['"](?:artifacts|test-results)['"]/g, rootDir),
      e2eContractWaitForTimeout: countMatches(contractSpecs, /\bwaitForTimeout\s*\(/g, rootDir),
      e2eContractSetTimeout: countMatches(contractSpecs, /(?<![\w.])setTimeout\s*\(/g, rootDir),
      e2eContractSuppressedFailures: countMatches(contractSpecs, /\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\)/g, rootDir),
      jestProductionRequires: countMatches(jestFiles, /require\(\s*['"](?:\.\.\/)+js\//g, rootDir),
      jestBeforeEach: countMatches(jestFiles, /\bbeforeEach\s*\(/g, rootDir),
      jestAfterEach: countMatches(jestFiles, /\bafterEach\s*\(/g, rootDir),
      jestFileReads,
      jestSourceReads: jestFileReads.sourceContracts,
      jestFixtureReads: jestFileReads.fixtures,
      jestGeneratedArtifactReads: jestFileReads.generatedArtifacts,
      lifecycleSourceTextReads: lifecycleTextReads,
      conditionalSkips: { count: skipDeclarations.count, files: skipDeclarations.files.map(record => ({ file: record.file, count: record.matches.length })) },
      skipDeclarations,
      fixmes: countMatches([...jestFiles, ...e2eSpecs], /\b(?:test|describe)\.fixme\s*\(/g, rootDir),
      fixedScratchPaths: collectFixedScratchPaths(e2eSpecs, rootDir),
      looseTestFixtures: collectLooseTestFixtures(rootDir),
      unversionedTestFixtures: collectUnversionedTestFixtures(rootDir),
      legacyFixtureDirectories: collectLegacyFixtureDirectories(rootDir),
      componentMatrixArrays: countMatches([...testTree, ...e2eTree], /COMPONENT_MATRIX\s*=\s*\[/g, rootDir),
      directComponentBootstraps: collectComponentBootstrapRecords(jestFiles, rootDir)
    },
    catalog: {
      count: COMPONENT_CATALOG.length,
      types: COMPONENT_CATALOG.map(component => component.type),
      frozen: Object.isFrozen(COMPONENT_CATALOG),
      workerSourceTypes: collectWorkerComponentTypes(rootDir),
      workerCatalogTypes: COMPONENT_CATALOG
        .filter(component => component.capabilities.worker === true)
        .map(component => component.type),
      impactMapComponentTypes: Array.from(new Set(COMPONENT_RULES
        .map(rule => rule.component)
        .filter(Boolean)))
    },
    _files: staticFiles
  };
}

function runNodeCli(rootDir, args) {
  const result = spawnSync(process.execPath, args, {
    cwd: rootDir,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed with status ${result.status}: ${process.execPath} ${args.join(' ')}\n${result.stderr || result.stdout}`);
  }
  return `${result.stdout || ''}${result.stderr || ''}`;
}

function parseJestDiscovery(output) {
  const start = output.indexOf('[');
  const end = output.lastIndexOf(']');
  if (start < 0 || end < start) {
    throw new Error('Jest discovery did not return a JSON array.');
  }
  return JSON.parse(output.slice(start, end + 1)).map(file => String(file));
}

function stripAnsi(text) {
  return String(text || '').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
}

function parsePlaywrightDiscovery(output) {
  const clean = stripAnsi(output);
  const match = clean.match(/Total:\s*(\d+)\s+tests?\s+in\s+(\d+)\s+files?/i);
  if (!match) {
    throw new Error('Playwright discovery did not report a total.');
  }
  return { tests: Number(match[1]), files: Number(match[2]) };
}

function findDuplicateJestProjectPaths(projectPaths = {}) {
  const owners = new Map();
  for (const [project, paths] of Object.entries(projectPaths || {})) {
    for (const file of paths || []) {
      const normalized = String(file);
      const projects = owners.get(normalized) || [];
      projects.push(project);
      owners.set(normalized, projects);
    }
  }
  return Array.from(owners.entries())
    .filter(([, projects]) => projects.length > 1)
    .map(([file, projects]) => ({ file, projects }));
}

function collectFrameworkDiscovery(rootDir = ROOT_DIR) {
  const jestCli = path.join(rootDir, 'node_modules', 'jest', 'bin', 'jest.js');
  const playwrightCli = path.join(rootDir, 'node_modules', '@playwright', 'test', 'cli.js');
  if (!fs.existsSync(jestCli) || !fs.existsSync(playwrightCli)) {
    throw new Error('Dependencies are not installed; framework discovery cannot run.');
  }
  const jestPaths = parseJestDiscovery(runNodeCli(rootDir, [jestCli, '--listTests', '--json']));
  const projectPaths = Object.fromEntries(JEST_PROJECT_NAMES.map(project => [
    project,
    parseJestDiscovery(runNodeCli(rootDir, [jestCli, '--selectProjects', project, '--listTests', '--json']))
  ]));
  const relativeProjectPaths = Object.fromEntries(Object.entries(projectPaths).map(([project, paths]) => [
    project,
    paths.map(file => toRelative(file, rootDir))
  ]));
  const playwright = parsePlaywrightDiscovery(runNodeCli(rootDir, [playwrightCli, 'test', '--list', '--project=chromium']));
  return {
    jest: {
      files: jestPaths.length,
      paths: jestPaths.map(file => toRelative(file, rootDir)),
      projectPaths: relativeProjectPaths,
      duplicateProjectPaths: findDuplicateJestProjectPaths(relativeProjectPaths)
    },
    playwright: {
      chromium: playwright,
      firefox: { status: 'deferred', tests: null, files: null }
    }
  };
}

function validateInventory(inventory) {
  const failures = [];
  const staticData = inventory.static;
  const discovery = inventory.discovery;
  const incompleteScenarioMetadata = SCENARIO_CATALOG
    .filter(scenario => !(scenario.requirement && scenario.capability && scenario.evidence))
    .map(scenario => scenario.id);
  if (incompleteScenarioMetadata.length > 0) {
    failures.push(`scenario catalog entries lack explicit requirement metadata: ${incompleteScenarioMetadata.join(', ')}`);
  }
  failures.push(...validateTestOrganization(staticData.organization));
  failures.push(...validatePartialBootstrapReview(staticData.patterns.directComponentBootstraps));
  failures.push(...validateSuppressedFailurePolicy(staticData.patterns.e2eSuppressedFailures.files));
  const discoveredJest = new Set(discovery.jest.paths);
  const missingJest = staticData._files.jestTests.filter(file => !discoveredJest.has(file));
  if (staticData.files.orphanJestSpecs > 0) {
    failures.push(`orphan Jest-style specs: ${staticData._files.orphanJestSpecs.join(', ')}`);
  }
  if (missingJest.length > 0) {
    failures.push(`Jest test files not discovered: ${missingJest.join(', ')}`);
  }
  if (discovery.jest.files !== staticData.files.jestTestFiles) {
    failures.push(`Jest discovery count ${discovery.jest.files} differs from ${staticData.files.jestTestFiles} test files`);
  }
  for (const duplicate of discovery.jest.duplicateProjectPaths || []) {
    failures.push(`Jest test belongs to multiple projects: ${duplicate.file} (${duplicate.projects.join(', ')})`);
  }
  if (discovery.playwright.chromium.files !== staticData.files.e2eSpecs) {
    failures.push(`Chromium discovery files ${discovery.playwright.chromium.files} differs from ${staticData.files.e2eSpecs} E2E specs`);
  }
  if (!staticData.catalog.frozen || staticData.catalog.types.join('|') !== EXPECTED_COMPONENT_TYPES.join('|')) {
    failures.push('component catalog is incomplete, reordered, or mutable');
  }
  if (staticData.catalog.workerSourceTypes.join('|') !== staticData.catalog.workerCatalogTypes.join('|')) {
    failures.push('component worker capability catalog differs from component source');
  }
  if (staticData.catalog.impactMapComponentTypes.join('|') !== EXPECTED_COMPONENT_TYPES.join('|')) {
    failures.push('changed-path impact map does not cover every component');
  }
  if (staticData.patterns.componentMatrixArrays.count > 0) {
    failures.push('component matrix array definitions remain outside the canonical catalog');
  }
  if (staticData.patterns.e2eContractWaitForTimeout.count > 0) {
    failures.push('contract specs contain arbitrary page.waitForTimeout calls');
  }
  if (staticData.patterns.e2eContractSetTimeout.count > 0) {
    failures.push('contract specs contain unclassified timer-based waits');
  }
  if (staticData.patterns.e2eContractSuppressedFailures.count > 0) {
    failures.push('contract specs suppress failures with empty catch handlers');
  }
  if (staticData.patterns.e2eFixedArtifactPaths.count > 0) {
    failures.push('E2E specs write artifacts outside per-test output paths');
  }
  if (staticData.patterns.lifecycleSourceTextReads.count > 0) {
    const files = staticData.patterns.lifecycleSourceTextReads.files.map(record => record.file).join(', ');
    failures.push(`lifecycle contracts must use runtime behavior or AST queries instead of direct source-text assertions: ${files}`);
  }
  if (staticData.patterns.looseTestFixtures.count > 0) {
    failures.push(`test fixtures remain loose under __tests__: ${staticData.patterns.looseTestFixtures.files.map(file => file.file).join(', ')}`);
  }
  if (staticData.patterns.unversionedTestFixtures.count > 0) {
    failures.push(`data fixtures are outside a named version directory: ${staticData.patterns.unversionedTestFixtures.files.map(file => file.file).join(', ')}`);
  }
  if (staticData.patterns.legacyFixtureDirectories.count > 0) {
    failures.push(`legacy repository fixture directories remain: ${staticData.patterns.legacyFixtureDirectories.files.map(file => file.file).join(', ')}`);
  }
  for (const fileRecord of staticData.patterns.skipDeclarations.files) {
    for (const match of fileRecord.matches) {
      if (!(match.reasonText || /,\s*['"`][^'"`\r\n]+['"`]/.test(match.text))) {
        failures.push(`conditional skip has no explicit reason: ${fileRecord.file}:${match.line}`);
      }
      if (!match.skipPolicy) {
        failures.push(`conditional skip has no governance metadata: ${fileRecord.file}:${match.line}`);
      }
      if (fileRecord.file.startsWith('e2e/')) {
        if (!isGovernedE2ESkip(match)) {
          failures.push('E2E skip lacks a governed browser or private-witness condition: ' + fileRecord.file + ':' + match.line);
        }
      } else if (!isGovernedJestSkip(match, fileRecord.file)) {
        failures.push('Jest skip lacks a governed witness or oracle registration: ' + fileRecord.file + ':' + match.line);
      }
    }
  }
  if (staticData.patterns.fixmes.count > 0) {
    failures.push('test.fixme/describe.fixme declarations require explicit migration review');
  }
  if (inventory.manifest?.entries) {
    failures.push(...validateManifest(inventory.manifest.entries, {
      requireCriticalScenarioCoverage: true,
      requireReviewedSetupClassification: true
    }));
    const componentMatrix = inventory.manifest.summary.componentMatrix || {};
    for (const componentType of EXPECTED_COMPONENT_TYPES) {
      if (!componentMatrix[componentType]) {
        failures.push(`component matrix has no evidence row: ${componentType}`);
      }
    }
    if (inventory.manifest.entries.length !== discovery.jest.files + staticData.files.e2eSpecs) {
      failures.push('generated manifest does not cover every discovered test file');
    }
    const unmapped = inventory.manifest.entries
      .filter(entry => entry.status === 'legacy-unmapped')
      .map(entry => entry.file);
    if (unmapped.length > 0) {
      failures.push(`unmapped discovered tests require reviewed scenario IDs: ${unmapped.join(', ')}`);
    }
  }
  return failures;
}

function buildInventory(rootDir = ROOT_DIR) {
  const staticInventory = collectStaticInventory(rootDir);
  const discovery = collectFrameworkDiscovery(rootDir);
  const manifestEntries = buildFileManifest({
    rootDir,
    jestPaths: discovery.jest.paths,
    e2ePaths: staticInventory._files.e2eSpecs
  });
  const manifest = {
    summary: summarizeManifest(manifestEntries),
    entries: manifestEntries
  };
  return {
    schemaVersion: 1,
    static: staticInventory,
    discovery,
    manifest,
    checks: validateInventory({ static: staticInventory, discovery, manifest })
  };
}

function printHuman(inventory, check) {
  const { static: staticData, discovery } = inventory;
  console.log(`Jest: ${discovery.jest.files} discovered (${staticData.files.jestTestFiles} .test.js files)`);
  console.log(`Playwright: Chromium ${discovery.playwright.chromium.tests} tests / ${discovery.playwright.chromium.files} files; Firefox discovery deferred`);
  console.log(`E2E waits: waitForTimeout=${staticData.patterns.e2eWaitForTimeout.count}, setTimeout=${staticData.patterns.e2eSetTimeout.count}`);
  console.log(`E2E shortcuts: direct DOM clicks=${staticData.patterns.e2eDirectDomClicks.count}, suppressed failures=${staticData.patterns.e2eSuppressedFailures.count}, contract waits=${staticData.patterns.e2eContractWaitForTimeout.count}, contract timers=${staticData.patterns.e2eContractSetTimeout.count}`);
  console.log(`Jest file reads: source contracts=${staticData.patterns.jestSourceReads.count}, fixtures=${staticData.patterns.jestFixtureReads.count}, generated artifacts=${staticData.patterns.jestGeneratedArtifactReads.count}`);
  console.log(`Catalog: ${staticData.catalog.types.join(', ')}`);
  console.log(`Manifest: ${inventory.manifest.summary.total} files, ${inventory.manifest.summary.unmapped} legacy-unmapped`);
  const requirementEvidence = inventory.manifest.summary.requirementEvidence;
  console.log(`Requirement evidence: ${requirementEvidence.explicitMappings} explicit / ${requirementEvidence.inferredMappings} inferred; critical ${requirementEvidence.mappedCriticalScenarioIds.length}/${requirementEvidence.criticalScenarioIds.length}`);
  for (const [componentType, row] of Object.entries(inventory.manifest.summary.componentMatrix || {})) {
    const gaps = row.unexplainedFeatureGaps.length ? row.unexplainedFeatureGaps.join('|') : 'none';
    console.log(`Component evidence ${componentType}: direct=${row.directScenarioIds.length}, wildcard=${row.wildcardScenarioIds.length}, unexplained=${gaps}`);
  }
  if (check) {
    if (inventory.checks.length > 0) {
      for (const failure of inventory.checks) console.error(`FAIL ${failure}`);
      process.exitCode = 1;
    } else {
      console.log('Inventory checks passed.');
    }
  }
}

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  const inventory = buildInventory(ROOT_DIR);
  if (args.has('--json')) {
    const output = { ...inventory };
    delete output.static._files;
    delete output.discovery.jest.paths;
    delete output.discovery.jest.projectPaths;
    delete output.manifest.entries;
    console.log(JSON.stringify(output, null, 2));
  } else {
    printHuman(inventory, args.has('--check'));
  }
  if (args.has('--check') && inventory.checks.length > 0) {
    process.exitCode = 1;
  }
}

module.exports = {
  EXPECTED_COMPONENT_TYPES,
  collectStaticInventory,
  collectSkipDeclarations,
  collectFrameworkDiscovery,
  findDuplicateJestProjectPaths,
  validateSuppressedFailurePolicy,
  validateInventory,
  buildInventory
};
