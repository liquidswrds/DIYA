import { AuditorRegistry } from '../src/auditors/registry';
import { createNoopLogger } from '../src/utils/logger';
import { scorePageResults } from '../src/scoring/scorer';
import { generateJsonReport, writeJsonReport } from '../src/reporting/json-report';
import { wcagBaseline } from '../src/auditors/wcag-baseline';
import { ariaAuditor } from '../src/auditors/aria-auditor';
import { semanticAuditor } from '../src/auditors/semantic-auditor';
import { keyboardAuditor } from '../src/auditors/keyboard-auditor';
import { formAuditor } from '../src/auditors/form-auditor';
import { dynamicAuditor } from '../src/auditors/dynamic-auditor';
import { interactionCostAuditor } from '../src/auditors/interaction-cost';
import { screenReaderAuditor } from '../src/auditors/screen-reader-auditor';
import { parseArgs, createRegistry, buildAuthStrategy, writeReports, processNiceMatrix } from '../src/index';
import type { ReportFormat } from '../src/index';
import { generateHtmlReport } from '../src/reporting/html-report';
import type { PageAuditContext } from '../src/types/context';
import type { ToolProfile } from '../src/types/config';
import * as fs from 'fs';
import * as path from 'path';

/**
 * These tests verify the orchestrator wiring works correctly
 * by exercising the same sequence as src/index.ts main() but
 * with mocked page context.
 */

const mockContext: PageAuditContext = {
  url: 'https://example.com',
  pageName: 'audit-target',
  accessibilityTree: { role: 'RootWebArea', name: 'Example', children: [] },
  domContent: '<html><body><h1>Example</h1></body></html>',
  page: {
    evaluate: jest.fn().mockResolvedValue({
      interactiveCount: 1,
      labeledCount: 1,
      labelCoverageRatio: 1,
      describedbyInputCount: 0,
      misusedRoleCount: 0,
      liveRegionCount: 0,
      hiddenFocusableCount: 0,
      hiddenFocusableDetails: [],
      misusedRoleDetails: [],
      unlabeledDetails: [],
      hasDynamicContent: false,
    }),
    keyboard: {
      press: jest.fn().mockResolvedValue(undefined),
    },
    $$eval: jest.fn().mockResolvedValue([]),
  } as unknown as PageAuditContext['page'],
  timestamp: new Date().toISOString(),
};

const logger = createNoopLogger();

describe('Orchestrator wiring — all 8 auditors', () => {
  test('all eight auditors can be registered without conflict', () => {
    const registry = createRegistry(false);
    const registered = registry.getRegistered();
    expect(registered).toHaveLength(8);
    expect(registered.map((e) => e.name)).toEqual([
      'wcag-baseline', 'aria', 'semantic', 'form', 'interaction-cost', 'screen-reader', 'dynamic', 'keyboard',
    ]);
  });

  test('registry runAll returns results for all eight auditors', async () => {
    const registry = createRegistry(false);
    const results = await registry.runAll(mockContext, logger);

    expect(results).toHaveLength(8);
    const names = results.map((r) => r.auditorName);
    expect(names).toContain('wcag-baseline');
    expect(names).toContain('aria');
    expect(names).toContain('semantic');
    expect(names).toContain('keyboard');
    expect(names).toContain('form');
    expect(names).toContain('dynamic');
    expect(names).toContain('interaction-cost');
    expect(names).toContain('screen-reader');
  });

  test('all auditor results have metrics and issues arrays', async () => {
    const registry = createRegistry(false);
    const results = await registry.runAll(mockContext, logger);

    for (const result of results) {
      expect(result.metrics).toBeDefined();
      expect(typeof result.metrics).toBe('object');
      expect(Array.isArray(result.issues)).toBe(true);
    }
  });

  test('scorer produces valid PageScore from 8 auditor results', async () => {
    const registry = createRegistry(false);
    const results = await registry.runAll(mockContext, logger);
    const pageScore = scorePageResults('audit-target', results);

    expect(pageScore.pageName).toBe('audit-target');
    expect(pageScore.auditResults).toHaveLength(8);
    expect(pageScore.compositeScore).toBeGreaterThanOrEqual(0);
    expect(pageScore.compositeScore).toBeLessThanOrEqual(1);
  });

  test('each scored result has score between 0 and 1', async () => {
    const registry = createRegistry(false);
    const results = await registry.runAll(mockContext, logger);
    const pageScore = scorePageResults('audit-target', results);

    for (const scored of pageScore.auditResults) {
      expect(scored.score).toBeGreaterThanOrEqual(0);
      expect(scored.score).toBeLessThanOrEqual(1);
    }
  });

  test('JSON report generation produces valid structure with all 8 auditors', async () => {
    const registry = createRegistry(false);
    const results = await registry.runAll(mockContext, logger);
    const pageScore = scorePageResults('audit-target', results);
    const report = generateJsonReport([pageScore], {
      toolName: 'manual',
      baseUrl: 'https://example.com',
      timestamp: new Date().toISOString(),
      auditorCount: 8,
      pageCount: 1,
    });

    expect(report.metadata.toolName).toBe('manual');
    expect(report.metadata.auditorCount).toBe(8);
    expect(report.pages).toHaveLength(1);
    expect(report.overallScore).toBeGreaterThanOrEqual(0);
    expect(report.overallScore).toBeLessThanOrEqual(1);
    expect(report.issuesSummary.total).toBe(
      report.issuesSummary.critical + report.issuesSummary.major + report.issuesSummary.minor,
    );
  });

  test('JSON report can be written and read back', async () => {
    const registry = createRegistry(false);
    const results = await registry.runAll(mockContext, logger);
    const pageScore = scorePageResults('audit-target', results);
    const report = generateJsonReport([pageScore], {
      toolName: 'manual',
      baseUrl: 'https://example.com',
      timestamp: new Date().toISOString(),
      auditorCount: 8,
      pageCount: 1,
    });

    const tmpDir = path.join(__dirname, 'fixtures', 'temp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const tmpFile = path.join(tmpDir, 'orchestrator-test.json');

    try {
      writeJsonReport(report, tmpFile);
      const raw = fs.readFileSync(tmpFile, 'utf-8');
      const parsed = JSON.parse(raw);
      expect(parsed.overallScore).toBe(report.overallScore);
      expect(parsed.pages).toHaveLength(1);
      expect(parsed.issuesSummary.total).toBe(report.issuesSummary.total);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  test('report contains results for all 8 auditors by name', async () => {
    const registry = createRegistry(false);
    const results = await registry.runAll(mockContext, logger);
    const pageScore = scorePageResults('audit-target', results);
    const report = generateJsonReport([pageScore], {
      toolName: 'manual',
      baseUrl: 'https://example.com',
      timestamp: new Date().toISOString(),
      auditorCount: 8,
      pageCount: 1,
    });

    const auditorNames = report.pages[0].auditResults.map((r) => r.auditorName);
    expect(auditorNames).toContain('wcag-baseline');
    expect(auditorNames).toContain('aria');
    expect(auditorNames).toContain('semantic');
    expect(auditorNames).toContain('keyboard');
    expect(auditorNames).toContain('form');
    expect(auditorNames).toContain('dynamic');
    expect(auditorNames).toContain('interaction-cost');
    expect(auditorNames).toContain('screen-reader');
  });

  test('skipInteractive returns all 8 results with keyboard and dynamic marked skipped', async () => {
    const registry = createRegistry(true);
    const results = await registry.runAll(mockContext, logger, { skipInteractive: true });

    // All 8 auditors present: 6 non-interactive run, 2 interactive skipped
    expect(results).toHaveLength(8);
    const names = results.map((r) => r.auditorName);
    expect(names).toContain('wcag-baseline');
    expect(names).toContain('aria');
    expect(names).toContain('semantic');
    expect(names).toContain('form');
    expect(names).toContain('interaction-cost');
    expect(names).toContain('screen-reader');
    expect(names).toContain('dynamic');
    expect(names).toContain('keyboard');

    // Verify dynamic and keyboard are marked as skipped
    const dynamicResult = results.find((r) => r.auditorName === 'dynamic');
    const keyboardResult = results.find((r) => r.auditorName === 'keyboard');
    expect(dynamicResult?.skipped).toBe(true);
    expect(keyboardResult?.skipped).toBe(true);
    expect(dynamicResult?.metrics).toEqual({});
    expect(keyboardResult?.metrics).toEqual({});

    // Non-interactive results are NOT skipped
    const ariaResult = results.find((r) => r.auditorName === 'aria');
    expect(ariaResult?.skipped).toBeUndefined();
  });
});

describe('CLI argument parsing', () => {
  test('legacy mode: positional URL', () => {
    const args = parseArgs(['node', 'index.ts', 'https://example.com']);
    expect(args.url).toBe('https://example.com');
    expect(args.tools).toBeUndefined();
  });

  test('legacy mode: positional URL with output path', () => {
    const args = parseArgs(['node', 'index.ts', 'https://example.com', './reports/out.json']);
    expect(args.url).toBe('https://example.com');
    expect((args as any).legacyOutputPath).toBe('./reports/out.json');
  });

  test('--url flag', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com']);
    expect(args.url).toBe('https://example.com');
  });

  test('--tool flag with single tool', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime']);
    expect(args.tools).toEqual(['arkime']);
    expect(args.url).toBeUndefined();
  });

  test('--tool flag with comma-separated tools', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime,misp']);
    expect(args.tools).toEqual(['arkime', 'misp']);
  });

  test('--tool flag trims whitespace', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', ' arkime , misp , wazuh ']);
    expect(args.tools).toEqual(['arkime', 'misp', 'wazuh']);
  });

  test('--config flag', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime', '--config', './my-config.json']);
    expect(args.config).toBe('./my-config.json');
  });

  test('--pages flag splits comma-separated names', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime', '--pages', 'Sessions,Stats']);
    expect(args.pages).toEqual(['Sessions', 'Stats']);
  });

  test('--pages flag trims whitespace', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime', '--pages', 'Sessions , Stats ']);
    expect(args.pages).toEqual(['Sessions', 'Stats']);
  });

  test('--output flag', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com', '--output', './out']);
    expect(args.output).toBe('./out');
  });

  test('--skip-interactive flag', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com', '--skip-interactive']);
    expect(args.skipInteractive).toBe(true);
  });

  test('--headed flag', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com', '--headed']);
    expect(args.headed).toBe(true);
  });

  test('--verbose flag', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com', '--verbose']);
    expect(args.verbose).toBe(true);
  });

  test('--format flag with single value', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com', '--format', 'html']);
    expect(args.format).toEqual(['html']);
  });

  test('--format flag with multiple comma-separated values', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com', '--format', 'json,html,csv']);
    expect(args.format).toEqual(['json', 'html', 'csv']);
  });

  test('--format flag trims and lowercases', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com', '--format', ' JSON , Html , CSV ']);
    expect(args.format).toEqual(['json', 'html', 'csv']);
  });

  test('--format default is json,html,csv', () => {
    const args = parseArgs(['node', 'index.ts', '--url', 'https://example.com']);
    expect(args.format).toEqual(['json', 'html', 'csv']);
  });

  test('no --tool and no --url leaves tools undefined', () => {
    const args = parseArgs(['node', 'index.ts', '--verbose']);
    expect(args.tools).toBeUndefined();
    expect(args.url).toBeUndefined();
  });

  test('defaults', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime']);
    expect(args.config).toBe('./config/tool-profiles.json');
    expect(args.output).toBe('./reports');
    expect(args.format).toEqual(['json', 'html', 'csv']);
    expect(args.skipInteractive).toBe(false);
    expect(args.headed).toBe(false);
    expect(args.verbose).toBe(false);
    expect(args.pages).toBeUndefined();
  });

  test('all flags combined', () => {
    const args = parseArgs([
      'node', 'index.ts',
      '--tool', 'arkime,wazuh',
      '--config', './cfg.json',
      '--pages', 'A,B,C',
      '--output', './out',
      '--format', 'json,html,csv',
      '--skip-interactive',
      '--headed',
      '--verbose',
    ]);
    expect(args.tools).toEqual(['arkime', 'wazuh']);
    expect(args.config).toBe('./cfg.json');
    expect(args.pages).toEqual(['A', 'B', 'C']);
    expect(args.output).toBe('./out');
    expect(args.format).toEqual(['json', 'html', 'csv']);
    expect(args.skipInteractive).toBe(true);
    expect(args.headed).toBe(true);
    expect(args.verbose).toBe(true);
  });
});

describe('Auth strategy builder', () => {
  test('form auth strategy', () => {
    const profile: ToolProfile = {
      baseUrl: 'http://localhost:8005',
      authMethod: 'form',
      loginUrl: '/auth',
      usernameField: '#user',
      passwordField: '#pass',
      pages: [{ name: 'Home', path: '/' }],
    };
    const strategy = buildAuthStrategy(profile);
    expect(strategy).toEqual({
      method: 'form',
      loginUrl: '/auth',
      usernameField: '#user',
      passwordField: '#pass',
    });
  });

  test('none auth strategy', () => {
    const profile: ToolProfile = {
      baseUrl: 'https://example.com',
      authMethod: 'none',
      pages: [{ name: 'Home', path: '/' }],
    };
    const strategy = buildAuthStrategy(profile);
    expect(strategy).toEqual({ method: 'none' });
  });

  test('cookie auth strategy', () => {
    const profile: ToolProfile = {
      baseUrl: 'https://example.com',
      authMethod: 'cookie',
      loginUrl: './cookies.json',
      pages: [{ name: 'Home', path: '/' }],
    };
    const strategy = buildAuthStrategy(profile);
    expect(strategy).toEqual({ method: 'cookie', cookieFile: './cookies.json' });
  });

  test('header auth strategy', () => {
    const profile: ToolProfile = {
      baseUrl: 'https://example.com',
      authMethod: 'header',
      usernameField: 'X-Api-Key',
      passwordField: 'MY_API_KEY',
      pages: [{ name: 'Home', path: '/' }],
    };
    const strategy = buildAuthStrategy(profile);
    expect(strategy).toEqual({
      method: 'header',
      headerName: 'X-Api-Key',
      tokenEnvVar: 'MY_API_KEY',
    });
  });

  test('digest auth strategy', () => {
    const profile: ToolProfile = {
      baseUrl: 'http://localhost:8005',
      authMethod: 'digest',
      pages: [{ name: 'Sessions', path: '/sessions' }],
    };
    const strategy = buildAuthStrategy(profile);
    expect(strategy).toEqual({ method: 'digest' });
  });

  test('header auth defaults', () => {
    const profile: ToolProfile = {
      baseUrl: 'https://example.com',
      authMethod: 'header',
      pages: [{ name: 'Home', path: '/' }],
    };
    const strategy = buildAuthStrategy(profile);
    expect(strategy).toEqual({
      method: 'header',
      headerName: 'Authorization',
      tokenEnvVar: 'DIYA_TOKEN',
    });
  });
});

describe('Multi-page scoring', () => {
  test('multiple pages produce multi-page report', async () => {
    const registry = createRegistry(false);

    // Simulate 3 pages
    const pageScores = [];
    for (const name of ['Page A', 'Page B', 'Page C']) {
      const results = await registry.runAll(mockContext, logger);
      const score = scorePageResults(name, results);
      pageScores.push(score);
    }

    const report = generateJsonReport(pageScores, {
      toolName: 'test-tool',
      baseUrl: 'https://example.com',
      timestamp: new Date().toISOString(),
      auditorCount: 8,
      pageCount: 3,
    });

    expect(report.metadata.pageCount).toBe(3);
    expect(report.pages).toHaveLength(3);
    expect(report.pages.map((p) => p.pageName)).toEqual(['Page A', 'Page B', 'Page C']);
    expect(report.overallScore).toBeGreaterThanOrEqual(0);
    expect(report.overallScore).toBeLessThanOrEqual(1);
  });

  test('multi-page report aggregates issues across pages', async () => {
    const registry = createRegistry(false);

    const pageScores = [];
    for (const name of ['Page A', 'Page B']) {
      const results = await registry.runAll(mockContext, logger);
      const score = scorePageResults(name, results);
      pageScores.push(score);
    }

    const report = generateJsonReport(pageScores, {
      toolName: 'test-tool',
      baseUrl: 'https://example.com',
      timestamp: new Date().toISOString(),
      auditorCount: 8,
      pageCount: 2,
    });

    // Each page's issues are summed
    expect(report.issuesSummary.total).toBe(
      report.issuesSummary.critical + report.issuesSummary.major + report.issuesSummary.minor,
    );
  });

  test('overallScore averages page composite scores', async () => {
    const registry = createRegistry(false);

    const pageScores = [];
    for (const name of ['Page A', 'Page B']) {
      const results = await registry.runAll(mockContext, logger);
      const score = scorePageResults(name, results);
      pageScores.push(score);
    }

    const report = generateJsonReport(pageScores, {
      toolName: 'test-tool',
      baseUrl: 'https://example.com',
      timestamp: new Date().toISOString(),
      auditorCount: 8,
      pageCount: 2,
    });

    const expectedAvg = (pageScores[0].compositeScore + pageScores[1].compositeScore) / 2;
    expect(report.overallScore).toBeCloseTo(expectedAvg, 10);
  });
});

describe('writeReports — multi-format output', () => {
  const noopLogger = createNoopLogger();

  function makeTestReport() {
    const registry = createRegistry(false);
    // Build a minimal report for testing
    return generateJsonReport([], {
      toolName: 'test',
      baseUrl: 'https://example.com',
      timestamp: '2026-02-10T00:00:00Z',
      auditorCount: 8,
      pageCount: 0,
    });
  }

  const tmpBase = path.join(__dirname, 'fixtures', 'temp', 'format-tests');

  afterAll(() => {
    // Clean up
    if (fs.existsSync(tmpBase)) {
      fs.rmSync(tmpBase, { recursive: true });
    }
  });

  test('json format writes .json file', () => {
    const outDir = path.join(tmpBase, 'json-only');
    const report = makeTestReport();
    writeReports(report, ['json'], outDir, 'test-audit', noopLogger);
    const jsonPath = path.join(outDir, 'test-audit.json');
    expect(fs.existsSync(jsonPath)).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    expect(parsed.metadata.toolName).toBe('test');
  });

  test('html format writes .html file', () => {
    const outDir = path.join(tmpBase, 'html-only');
    const report = makeTestReport();
    writeReports(report, ['html'], outDir, 'test-audit', noopLogger);
    const htmlPath = path.join(outDir, 'test-audit.html');
    expect(fs.existsSync(htmlPath)).toBe(true);
    const content = fs.readFileSync(htmlPath, 'utf-8');
    expect(content).toContain('<!DOCTYPE html>');
    expect(content).toContain('DIYA');
  });

  test('csv format writes issues.csv and metrics.csv', () => {
    const outDir = path.join(tmpBase, 'csv-only');
    const report = makeTestReport();
    writeReports(report, ['csv'], outDir, 'test-audit', noopLogger);
    expect(fs.existsSync(path.join(outDir, 'issues.csv'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'metrics.csv'))).toBe(true);
  });

  test('all three formats produce all output files', () => {
    const outDir = path.join(tmpBase, 'all-formats');
    const report = makeTestReport();
    writeReports(report, ['json', 'html', 'csv'], outDir, 'test-audit', noopLogger);
    expect(fs.existsSync(path.join(outDir, 'test-audit.json'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'test-audit.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'issues.csv'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'metrics.csv'))).toBe(true);
  });

  test('empty format array writes no files', () => {
    const outDir = path.join(tmpBase, 'no-formats');
    const report = makeTestReport();
    writeReports(report, [], outDir, 'test-audit', noopLogger);
    if (fs.existsSync(outDir)) {
      const files = fs.readdirSync(outDir);
      expect(files).toHaveLength(0);
    }
  });

  test('json-only does not write html or csv', () => {
    const outDir = path.join(tmpBase, 'json-no-html-csv');
    const report = makeTestReport();
    writeReports(report, ['json'], outDir, 'test-audit', noopLogger);
    expect(fs.existsSync(path.join(outDir, 'test-audit.json'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'test-audit.html'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'issues.csv'))).toBe(false);
  });

  test('html and csv without json', () => {
    const outDir = path.join(tmpBase, 'html-csv-no-json');
    const report = makeTestReport();
    writeReports(report, ['html', 'csv'], outDir, 'test-audit', noopLogger);
    expect(fs.existsSync(path.join(outDir, 'test-audit.json'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'test-audit.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'issues.csv'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'metrics.csv'))).toBe(true);
  });
});

describe('Orchestrator source code quality', () => {
  const indexSource = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'index.ts'),
    'utf-8',
  );

  test('does not use console.log', () => {
    expect(indexSource).not.toMatch(/console\.log/);
  });

  test('does not use console.error (uses logger or process.stderr)', () => {
    expect(indexSource).not.toMatch(/console\.error/);
  });

  test('uses logger for output', () => {
    expect(indexSource).toMatch(/logger\.info/);
  });

  test('uses process.stderr.write for error output', () => {
    expect(indexSource).toMatch(/process\.stderr\.write/);
  });

  test('does not hardcode URLs in auditor registration', () => {
    const registrationLines = indexSource
      .split('\n')
      .filter((line) => line.includes('registry.register'));
    for (const line of registrationLines) {
      expect(line).not.toMatch(/https?:\/\//);
    }
  });

  test('imports all 8 auditors', () => {
    expect(indexSource).toMatch(/import.*wcagBaseline/);
    expect(indexSource).toMatch(/import.*ariaAuditor/);
    expect(indexSource).toMatch(/import.*semanticAuditor/);
    expect(indexSource).toMatch(/import.*keyboardAuditor/);
    expect(indexSource).toMatch(/import.*formAuditor/);
    expect(indexSource).toMatch(/import.*dynamicAuditor/);
    expect(indexSource).toMatch(/import.*interactionCostAuditor/);
    expect(indexSource).toMatch(/import.*screenReaderAuditor/);
  });

  test('imports auth handler and config loader', () => {
    expect(indexSource).toMatch(/import.*authenticate/);
    expect(indexSource).toMatch(/import.*loadToolProfile/);
  });

  test('imports all three reporters (json, html, csv)', () => {
    expect(indexSource).toMatch(/import.*writeJsonReport/);
    expect(indexSource).toMatch(/import.*writeHtmlReport/);
    expect(indexSource).toMatch(/import.*writeCsvReports/);
  });

  test('supports --format flag', () => {
    expect(indexSource).toMatch(/--format/);
    expect(indexSource).toMatch(/format.*json.*html.*csv/i);
  });

  test('imports crawlPage with existingPage support', () => {
    expect(indexSource).toMatch(/existingPage/);
  });

  test('launches browser once and reuses (chromium.launch called once in multi-page mode)', () => {
    // In multi-page mode, chromium.launch is called once, then existingPage is passed to crawlPage
    expect(indexSource).toMatch(/chromium\.launch/);
    expect(indexSource).toMatch(/existingPage:\s*page/);
  });

  test('uses NICE framework modules via dynamic require (optional module)', () => {
    // NICE runtime code is loaded via require() at runtime (not static import)
    // This makes src/nice/ entirely optional — deleting it doesn't break compilation
    expect(indexSource).toMatch(/require.*nice.*nice-framework/);
    expect(indexSource).toMatch(/require.*nice.*task-mapper/);
    expect(indexSource).toMatch(/require.*nice.*coverage-matrix/);
    expect(indexSource).toMatch(/loadNiceRoles/);
    expect(indexSource).toMatch(/loadTaskDefinitions/);
    expect(indexSource).toMatch(/scoreAllTasks/);
    expect(indexSource).toMatch(/buildCoverageMatrix/);
    expect(indexSource).toMatch(/generateCoverageCsv/);
  });

  test('supports --nice-matrix flag', () => {
    expect(indexSource).toMatch(/--nice-matrix/);
    expect(indexSource).toMatch(/--nice-roles/);
    expect(indexSource).toMatch(/--nice-tasks/);
  });
});

describe('NICE matrix CLI flags', () => {
  test('--nice-matrix flag', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime', '--nice-matrix']);
    expect(args.niceMatrix).toBe(true);
  });

  test('--nice-matrix defaults to true', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime']);
    expect(args.niceMatrix).toBe(true);
  });

  test('--no-nice-matrix disables NICE matrix', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime', '--no-nice-matrix']);
    expect(args.niceMatrix).toBe(false);
  });

  test('--nice-roles flag', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime', '--nice-roles', './my-roles.json']);
    expect(args.niceRoles).toBe('./my-roles.json');
  });

  test('--nice-roles default', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime']);
    expect(args.niceRoles).toBe('./config/nice-pd-roles.json');
  });

  test('--nice-tasks flag', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime', '--nice-tasks', './my-tasks.json']);
    expect(args.niceTasks).toBe('./my-tasks.json');
  });

  test('--nice-tasks defaults to empty when not specified', () => {
    const args = parseArgs(['node', 'index.ts', '--tool', 'arkime']);
    expect(args.niceTasks).toBe('');
  });

  test('all NICE flags combined', () => {
    const args = parseArgs([
      'node', 'index.ts',
      '--tool', 'arkime',
      '--nice-matrix',
      '--nice-roles', './roles.json',
      '--nice-tasks', './tasks.json',
    ]);
    expect(args.niceMatrix).toBe(true);
    expect(args.niceRoles).toBe('./roles.json');
    expect(args.niceTasks).toBe('./tasks.json');
  });
});

describe('processNiceMatrix integration', () => {
  test('processes NICE matrix from a report using real config files', async () => {
    // Build a minimal report with a page that matches one of the task pages
    const report = generateJsonReport(
      [
        {
          pageName: '/sessions',
          compositeScore: 0.7,
          auditResults: [
            {
              auditorName: 'aria',
              score: 0.8,
              metrics: {
                interactive_element_count: 10,
                labeled_element_count: 8,
                label_coverage_ratio: 0.8,
                describedby_input_count: 0,
                misused_role_count: 0,
                live_region_count: 2,
                hidden_focusable_count: 0,
              },
              issues: [],
            },
            {
              auditorName: 'semantic',
              score: 0.7,
              metrics: {
                heading_count: 3,
                heading_skip_count: 0,
                heading_hierarchy_ratio: 1,
                has_main_landmark: 1,
                has_nav_landmark: 1,
                has_banner_landmark: 1,
                landmark_count: 3,
                table_count: 0,
                table_with_th_count: 0,
                table_with_scope_count: 0,
                table_with_caption_count: 0,
              },
              issues: [],
            },
            {
              auditorName: 'keyboard',
              score: 0.9,
              metrics: {
                interactive_dom_count: 10,
                keyboard_reachable_count: 9,
                reachability_ratio: 0.9,
                tab_stop_count: 10,
                focus_trap_count: 0,
                has_skip_link: 1,
                out_of_order_count: 0,
              },
              issues: [],
            },
            {
              auditorName: 'dynamic',
              score: 0.8,
              metrics: {
                live_region_coverage: 0.75,
                dialog_score: 1.0,
              },
              issues: [],
            },
          ],
        },
      ],
      {
        toolName: 'arkime',
        baseUrl: 'http://localhost:8005',
        timestamp: '2026-02-10T00:00:00Z',
        auditorCount: 4,
        pageCount: 1,
      },
    );

    const noopLogger = createNoopLogger();
    const args = {
      niceMatrix: true,
      niceRoles: './config/nice-pd-roles.json',
      niceTasks: './config/arkime-tasks.json',
      output: path.join(__dirname, 'fixtures', 'temp', 'nice-test'),
      config: './config/tool-profiles.json',
      format: ['json'] as ReportFormat[],
      skipInteractive: false,
      headed: false,
      verbose: false,
    };

    const matrix = await processNiceMatrix(report, args, noopLogger);

    // Verify matrix structure
    expect(matrix.roleCoverages.length).toBeGreaterThanOrEqual(7);
    expect(matrix.tksCoverages.length).toBeGreaterThan(0);
    expect(matrix.summary.totalRoles).toBeGreaterThanOrEqual(7);
    expect(matrix.summary.overallCoverageRatio).toBeGreaterThanOrEqual(0);
    expect(matrix.summary.overallCoverageRatio).toBeLessThanOrEqual(1);
    expect(matrix.summary.narrative).toContain('blind');

    // Check CSV was written
    const csvPath = path.join(args.output, 'nice-coverage.csv');
    expect(fs.existsSync(csvPath)).toBe(true);
    const csvContent = fs.readFileSync(csvPath, 'utf-8');
    expect(csvContent).toContain('role_id');
    expect(csvContent).toContain('PD-WRL-001');

    // Clean up
    fs.rmSync(args.output, { recursive: true, force: true });
  });

  test('matrix has both assessed and unmapped TKS items', async () => {
    const report = generateJsonReport([], {
      toolName: 'test',
      baseUrl: 'http://localhost',
      timestamp: '2026-02-10T00:00:00Z',
      auditorCount: 0,
      pageCount: 0,
    });

    const noopLogger = createNoopLogger();
    const args = {
      niceMatrix: true,
      niceRoles: './config/nice-pd-roles.json',
      niceTasks: './config/arkime-tasks.json',
      output: path.join(__dirname, 'fixtures', 'temp', 'nice-test-2'),
      config: './config/tool-profiles.json',
      format: ['json'] as ReportFormat[],
      skipInteractive: false,
      headed: false,
      verbose: false,
    };

    const matrix = await processNiceMatrix(report, args, noopLogger);

    // With no pages in report, tasks score 0, but TKS items mapped to tasks should still be assessed
    expect(matrix.summary.totalAssessed).toBeGreaterThan(0);
    expect(matrix.summary.totalUnmapped).toBeGreaterThan(0);
    expect(matrix.summary.totalAssessed + matrix.summary.totalUnmapped).toBeGreaterThan(0);

    // Clean up
    fs.rmSync(args.output, { recursive: true, force: true });
  });
});
