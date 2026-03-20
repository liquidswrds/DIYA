#!/usr/bin/env node
// DIYA — MVP 4 Orchestrator
// Usage:
//   All tools + NICE: npx ts-node src/index.ts [--format json,html,csv]
//   Single tool:      npx ts-node src/index.ts --tool arkime [--format json]
//   Multi tool:       npx ts-node src/index.ts --tool arkime,misp [--format json]
//   Single URL:       npx ts-node src/index.ts --url <url> [--output ./reports] [--format json]
//   No NICE matrix:   npx ts-node src/index.ts --no-nice-matrix
//   Legacy:           npx ts-node src/index.ts <url> [output-path]

import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import { createLogger } from './utils/logger';
import type { LogLevel } from './utils/logger';
import { generateScanDirName } from './utils/scan-dir';
import { AuditorRegistry } from './auditors/registry';
import { crawlPage } from './crawler/page-crawler';
import { authenticate, getContextCredentials } from './crawler/auth-handler';
import type { AuthStrategy } from './crawler/auth-handler';
import { loadToolProfile, loadToolNames } from './config/loader';
import { scorePageResults } from './scoring/scorer';
import type { PageScore } from './scoring/scorer';
import { generateJsonReport, writeJsonReport } from './reporting/json-report';
import type { FullAuditReport } from './reporting/json-report';
import { writeHtmlReport } from './reporting/html-report';
import { writeCsvReports } from './reporting/csv-export';
import { wcagBaseline } from './auditors/wcag-baseline';
import { ariaAuditor } from './auditors/aria-auditor';
import { semanticAuditor } from './auditors/semantic-auditor';
import { keyboardAuditor } from './auditors/keyboard-auditor';
import { formAuditor } from './auditors/form-auditor';
import { dynamicAuditor } from './auditors/dynamic-auditor';
import { interactionCostAuditor } from './auditors/interaction-cost';
import { screenReaderAuditor } from './auditors/screen-reader-auditor';
// NICE types live in src/types/ (always available even if src/nice/ is deleted).
// NICE runtime code is dynamically imported only when --nice-matrix is set.
import type { CoverageMatrix } from './types/nice';
import type { ToolProfile } from './types/config';
import { CrawlerError } from './types/errors';
import * as path from 'path';
import { writeFileSync, mkdirSync } from 'fs';
import 'dotenv/config';

type ReportFormat = 'json' | 'html' | 'csv';

interface CliArgs {
  url?: string;
  tools?: string[];
  config: string;
  pages?: string[];
  output: string;
  format: ReportFormat[];
  skipInteractive: boolean;
  headed: boolean;
  verbose: boolean;
  niceMatrix: boolean;
  niceRoles: string;
  niceTasks: string;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    config: './config/tool-profiles.json',
    output: './reports',
    format: ['json', 'html', 'csv'],
    skipInteractive: false,
    headed: false,
    verbose: false,
    niceMatrix: true,
    niceRoles: './config/nice-pd-roles.json',
    niceTasks: '',
  };

  // Legacy mode: npx ts-node src/index.ts <url> [output-path]
  // Detect by checking if first arg doesn't start with --
  const positionalArgs = argv.slice(2);
  if (positionalArgs.length > 0 && !positionalArgs[0].startsWith('--')) {
    args.url = positionalArgs[0];
    if (positionalArgs[1] && !positionalArgs[1].startsWith('--')) {
      args.output = path.dirname(positionalArgs[1]);
      // Store full path for legacy single-file output
      (args as CliArgs & { legacyOutputPath?: string }).legacyOutputPath = positionalArgs[1];
    }
    return args;
  }

  // Flag-based mode
  for (let i = 2; i < argv.length; i++) {
    const flag = argv[i];
    switch (flag) {
      case '--url':
        args.url = argv[++i];
        break;
      case '--tool':
        args.tools = argv[++i]?.split(',').map((t) => t.trim()).filter(Boolean);
        break;
      case '--config':
        args.config = argv[++i];
        break;
      case '--pages':
        args.pages = argv[++i]?.split(',').map((p) => p.trim());
        break;
      case '--output':
        args.output = argv[++i];
        break;
      case '--format':
        args.format = argv[++i]
          ?.split(',')
          .map((f) => f.trim().toLowerCase()) as ReportFormat[];
        break;
      case '--skip-interactive':
        args.skipInteractive = true;
        break;
      case '--headed':
        args.headed = true;
        break;
      case '--verbose':
        args.verbose = true;
        break;
      case '--nice-matrix':
        args.niceMatrix = true;
        break;
      case '--no-nice-matrix':
        args.niceMatrix = false;
        break;
      case '--nice-roles':
        args.niceRoles = argv[++i];
        break;
      case '--nice-tasks':
        args.niceTasks = argv[++i];
        break;
      case '--help':
        printUsage();
        process.exit(0);
        break;
      default:
        process.stderr.write(`Unknown flag: ${flag}\n`);
        printUsage();
        process.exit(1);
    }
  }

  return args;
}

function printUsage(): void {
  process.stderr.write(`DIYA — Accessibility Audit Tool

Usage:
  npx ts-node src/index.ts [options]              Scan all tools in config
  npx ts-node src/index.ts --tool <names> [opts]  Scan specific tool(s)
  npx ts-node src/index.ts --url <url> [options]  Single URL mode
  npx ts-node src/index.ts <url> [output-path]    (legacy)

Options:
  --url <url>              Single URL mode (overrides --tool)
  --tool <names>           Comma-separated tool names (default: all tools in config)
  --config <path>          Config file path (default: ./config/tool-profiles.json)
  --pages <names>          Comma-separated page name filter
  --output <dir>           Report output directory (default: ./reports)
  --format <types>         Comma-separated: json,html,csv (default: "json,html,csv")
  --skip-interactive       Skip keyboard/dynamic auditors
  --headed                 Visible browser window
  --verbose                Detailed logging
  --nice-matrix            Generate NICE framework coverage matrix (default: on)
  --no-nice-matrix         Disable NICE framework coverage matrix
  --nice-roles <path>      NICE roles config (default: ./config/nice-pd-roles.json)
  --nice-tasks <path>      Task definitions config (default: ./config/<tool>-tasks.json)
  --help                   Show this help message
`);
}

function createRegistry(skipInteractive: boolean): AuditorRegistry {
  const registry = new AuditorRegistry();

  // Non-interactive auditors
  registry.register({ name: 'wcag-baseline', auditor: wcagBaseline, interactive: false });
  registry.register({ name: 'aria', auditor: ariaAuditor, interactive: false });
  registry.register({ name: 'semantic', auditor: semanticAuditor, interactive: false });
  registry.register({ name: 'form', auditor: formAuditor, interactive: false });
  registry.register({ name: 'interaction-cost', auditor: interactionCostAuditor, interactive: false });
  registry.register({ name: 'screen-reader', auditor: screenReaderAuditor, interactive: false });

  // Interactive auditors (skipped with --skip-interactive)
  registry.register({ name: 'dynamic', auditor: dynamicAuditor, interactive: true });
  registry.register({ name: 'keyboard', auditor: keyboardAuditor, interactive: true });

  return registry;
}

function buildAuthStrategy(profile: ToolProfile): AuthStrategy {
  switch (profile.authMethod) {
    case 'form':
      return {
        method: 'form',
        loginUrl: profile.loginUrl!,
        usernameField: profile.usernameField!,
        passwordField: profile.passwordField!,
      };
    case 'cookie':
      return { method: 'cookie', cookieFile: profile.loginUrl ?? '' };
    case 'header':
      return {
        method: 'header',
        headerName: profile.usernameField ?? 'Authorization',
        tokenEnvVar: profile.passwordField ?? 'DIYA_TOKEN',
      };
    case 'digest':
      return { method: 'digest' };
    case 'none':
      return { method: 'none' };
  }
}

function writeReports(
  report: FullAuditReport,
  formats: ReportFormat[],
  outputDir: string,
  filePrefix: string,
  logger: ReturnType<typeof createLogger>,
  niceMatrix?: CoverageMatrix,
): void {
  if (formats.includes('json')) {
    const jsonPath = path.join(outputDir, `${filePrefix}.json`);
    writeJsonReport(report, jsonPath);
    logger.info('JSON report written', { path: jsonPath });
  }
  if (formats.includes('html')) {
    const htmlPath = path.join(outputDir, `${filePrefix}.html`);
    writeHtmlReport(report, htmlPath, niceMatrix);
    logger.info('HTML report written', { path: htmlPath });
  }
  if (formats.includes('csv')) {
    const { issuesPath, metricsPath } = writeCsvReports(report, outputDir);
    logger.info('CSV reports written', { issuesPath, metricsPath });
  }
}

/**
 * Process NICE framework coverage matrix from an audit report.
 * Returns the CoverageMatrix and writes nice-coverage.csv to output directory.
 */
async function processNiceMatrix(
  report: FullAuditReport,
  args: CliArgs,
  logger: ReturnType<typeof createLogger>,
): Promise<CoverageMatrix> {
  // Dynamic require — nice/ module is entirely optional.
  // Using require() with path.join() prevents ts-node from resolving at compile time.
  /* eslint-disable @typescript-eslint/no-var-requires */
  const niceFrameworkMod = require(path.join(__dirname, 'nice', 'nice-framework')) as Record<string, Function>;
  const taskMapperMod = require(path.join(__dirname, 'nice', 'task-mapper')) as Record<string, Function>;
  const coverageMatrixMod = require(path.join(__dirname, 'nice', 'coverage-matrix')) as Record<string, Function>;
  /* eslint-enable @typescript-eslint/no-var-requires */
  const loadNiceRoles = niceFrameworkMod.loadNiceRoles as (path: string) => { id: string; title: string; description: string; tks: { id: string; type: string; description: string }[] }[];
  const loadTaskDefinitions = taskMapperMod.loadTaskDefinitions as (path: string) => { id: string; name: string; tks: string[] }[];
  const loadUnmappableTks = taskMapperMod.loadUnmappableTks as (path: string) => string[];
  const scoreAllTasks = taskMapperMod.scoreAllTasks as (tasks: { id: string; name: string; tks: string[] }[], report: FullAuditReport) => { taskId: string; composite: number; blockingIssues: string[] }[];
  const buildCoverageMatrix = coverageMatrixMod.buildCoverageMatrix as (roles: unknown[], tasks: unknown[], scores: unknown[], options?: { skipInteractive?: boolean; unmappableTks?: string[] }) => CoverageMatrix;
  const generateCoverageCsv = coverageMatrixMod.generateCoverageCsv as (matrix: CoverageMatrix) => string;

  logger.info('Loading NICE framework data', { roles: args.niceRoles, tasks: args.niceTasks });

  const roles = loadNiceRoles(args.niceRoles);
  logger.info('Loaded NICE roles', { count: roles.length });

  const tasks = loadTaskDefinitions(args.niceTasks);
  logger.info('Loaded task definitions', { count: tasks.length });

  const unmappableTks = loadUnmappableTks(args.niceTasks);
  logger.info('Loaded unmappable TKS items', { count: unmappableTks.length });

  const taskScores = scoreAllTasks(tasks, report);
  logger.info('Scored tasks', { count: taskScores.length });

  const matrix = buildCoverageMatrix(roles, tasks, taskScores, { skipInteractive: args.skipInteractive, unmappableTks });
  logger.info('Built coverage matrix', {
    totalRoles: matrix.summary.totalRoles,
    totalAssessed: matrix.summary.totalAssessed,
    totalAccessible: matrix.summary.totalAccessible,
    coverageRatio: matrix.summary.overallCoverageRatio,
  });

  // Write nice-coverage.csv
  const csvContent = generateCoverageCsv(matrix);
  const csvPath = path.join(args.output, 'nice-coverage.csv');
  mkdirSync(args.output, { recursive: true });
  writeFileSync(csvPath, csvContent, 'utf-8');
  logger.info('NICE coverage CSV written', { path: csvPath });

  return matrix;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv);

  const logLevel: LogLevel = args.verbose ? 'debug' : 'info';
  const logger = createLogger(logLevel);

  const registry = createRegistry(args.skipInteractive);
  const headless = !args.headed;

  // Single URL mode
  if (args.url) {
    logger.info('Single URL mode', { url: args.url });

    const context = await crawlPage(args.url, 'audit-target', { headless });

    logger.info('Running auditors', { count: registry.getRegistered().length });
    const results = await registry.runAll(context, logger, {
      skipInteractive: args.skipInteractive,
    });

    const pageScore = scorePageResults('audit-target', results);

    const report = generateJsonReport([pageScore], {
      toolName: 'manual',
      baseUrl: args.url,
      timestamp: new Date().toISOString(),
      auditorCount: results.length,
      pageCount: 1,
    });

    // Legacy mode: use specific file path if provided
    const legacyPath = (args as CliArgs & { legacyOutputPath?: string }).legacyOutputPath;
    if (legacyPath) {
      // Optionally process NICE matrix (writes to legacy output dir)
      if (args.niceMatrix) {
        const niceMatrix = await processNiceMatrix(report, args, logger);
        report.niceCoverage = niceMatrix;
      }
      // Legacy single-file mode: always JSON
      writeJsonReport(report, legacyPath);
      logger.info('Done', { outputPath: legacyPath, score: report.overallScore });
    } else {
      const scanDir = path.join(args.output, generateScanDirName('manual'));
      // Optionally process NICE matrix (writes into scan subdirectory)
      let niceMatrix: CoverageMatrix | undefined;
      if (args.niceMatrix) {
        const niceArgs = { ...args, output: scanDir };
        niceMatrix = await processNiceMatrix(report, niceArgs, logger);
        report.niceCoverage = niceMatrix;
      }
      writeReports(report, args.format, scanDir, 'audit', logger, niceMatrix);
      logger.info('Done', { output: scanDir, formats: args.format, score: report.overallScore });
    }
    await context.page.context().browser()?.close();
    return;
  }

  // Resolve tool list: explicit --tool selection, or all tools from config
  let toolNames: string[];
  if (args.tools && args.tools.length > 0) {
    toolNames = args.tools;
  } else {
    toolNames = loadToolNames(args.config);
    logger.info('No --tool specified, scanning all tools', { tools: toolNames });
  }

  if (toolNames.length === 0) {
    process.stderr.write('No tools found in config file\n');
    process.exit(1);
  }

  logger.info('Config mode', { tools: toolNames, config: args.config });

  // Launch browser once, reuse across all tools
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless });
  } catch (err) {
    throw new CrawlerError(
      `Failed to launch browser: ${err instanceof Error ? err.message : String(err)}`,
      'browser',
    );
  }

  const toolResults: { tool: string; score: number; pages: number; totalPages: number }[] = [];

  for (const toolName of toolNames) {
    logger.info('Starting tool audit', { tool: toolName, progress: `${toolNames.indexOf(toolName) + 1}/${toolNames.length}` });

    try {
      const profile = loadToolProfile(args.config, toolName);
      logger.info('Loaded tool profile', { tool: toolName, baseUrl: profile.baseUrl, authMethod: profile.authMethod, pageCount: profile.pages.length });

      // Filter pages if --pages specified
      let pageDefs = profile.pages;
      if (args.pages) {
        pageDefs = profile.pages.filter((p) => args.pages!.includes(p.name));
        if (pageDefs.length === 0) {
          logger.info('No matching pages for tool, skipping', { tool: toolName, available: profile.pages.map((p) => p.name) });
          continue;
        }
        logger.info('Filtered pages', { tool: toolName, matched: pageDefs.map((p) => p.name) });
      }

      // Create browser context per tool (each tool may have different auth/TLS)
      const authStrategy = buildAuthStrategy(profile);
      const httpCredentials = getContextCredentials(authStrategy, toolName);

      let page: Page;
      try {
        const browserContext = await browser.newContext({
          ...(httpCredentials ? { httpCredentials } : {}),
          ...(profile.tlsInsecure ? { ignoreHTTPSErrors: true } : {}),
        });
        page = await browserContext.newPage();
      } catch (err) {
        logger.error('Failed to create browser context', {
          tool: toolName,
          error: err instanceof Error ? err.message : String(err),
        });
        continue;
      }

      // Authenticate before crawling pages
      if (authStrategy.method !== 'none') {
        logger.info('Authenticating', { tool: toolName, method: authStrategy.method });
        await authenticate(page, authStrategy, logger, toolName);
      }

      // Crawl and audit each page
      const pageScores: PageScore[] = [];
      let totalAuditorResults = 0;

      for (const pageDef of pageDefs) {
        const pageUrl = new URL(pageDef.path, profile.baseUrl).toString();
        logger.info('Crawling page', { tool: toolName, name: pageDef.name, url: pageUrl });

        try {
          const context = await crawlPage(pageUrl, pageDef.name, {
            headless,
            existingPage: page,
          });

          logger.info('Running auditors', { tool: toolName, page: pageDef.name, count: registry.getRegistered().length });
          const results = await registry.runAll(context, logger, {
            skipInteractive: args.skipInteractive,
          });

          totalAuditorResults += results.length;
          const pageScore = scorePageResults(pageDef.name, results, pageDef.path);
          pageScores.push(pageScore);

          logger.info('Page complete', { tool: toolName, page: pageDef.name, score: pageScore.compositeScore });
        } catch (err) {
          logger.error('Page audit failed', {
            tool: toolName,
            page: pageDef.name,
            url: pageUrl,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      // Generate report
      const auditorCount = pageScores.length > 0
        ? Math.round(totalAuditorResults / pageScores.length)
        : registry.getRegistered().length;

      const report = generateJsonReport(pageScores, {
        toolName,
        baseUrl: profile.baseUrl,
        timestamp: new Date().toISOString(),
        auditorCount,
        pageCount: pageScores.length,
      });

      // Resolve scan output subdirectory
      const scanDir = path.join(args.output, generateScanDirName(toolName));

      // Optionally process NICE matrix
      let niceMatrix: CoverageMatrix | undefined;
      if (args.niceMatrix) {
        const niceTasksPath = args.niceTasks || `./config/${toolName}-tasks.json`;
        const niceArgs = { ...args, output: scanDir, niceTasks: niceTasksPath };
        niceMatrix = await processNiceMatrix(report, niceArgs, logger);
        report.niceCoverage = niceMatrix;
      }

      writeReports(report, args.format, scanDir, `${toolName}-audit`, logger, niceMatrix);

      toolResults.push({
        tool: toolName,
        score: report.overallScore,
        pages: pageScores.length,
        totalPages: pageDefs.length,
      });

      logger.info('Tool audit complete', {
        tool: toolName,
        output: scanDir,
        score: report.overallScore,
        pagesAudited: pageScores.length,
        totalPages: pageDefs.length,
      });

      // Close browser context (but not browser)
      await page.context().close().catch(() => {});
    } catch (err) {
      logger.error('Tool audit failed', {
        tool: toolName,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Summary
  if (toolNames.length > 1 && toolResults.length > 0) {
    logger.info('All tools complete', {
      toolsScanned: toolResults.length,
      totalTools: toolNames.length,
      results: toolResults.map((r) => `${r.tool}: ${r.score.toFixed(2)} (${r.pages}/${r.totalPages} pages)`),
    });
  } else if (toolResults.length === 1) {
    logger.info('Done', {
      output: path.join(args.output, generateScanDirName(toolResults[0].tool)),
      formats: args.format,
      score: toolResults[0].score,
      pagesAudited: toolResults[0].pages,
      totalPages: toolResults[0].totalPages,
    });
  }

  // Clean up browser
  await browser.close().catch(() => {});
}

export { parseArgs, createRegistry, buildAuthStrategy, writeReports, processNiceMatrix };
export type { ReportFormat };

// Only run main() when executed directly, not when imported for testing
const isDirectExecution = require.main === module;
if (isDirectExecution) {
  main().catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });
}
