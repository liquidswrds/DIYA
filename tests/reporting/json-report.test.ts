import { generateJsonReport, writeJsonReport, FullAuditReport, ReportMetadata } from '../../src/reporting/json-report';
import type { PageScore, ScoredAuditResult } from '../../src/scoring/scorer';
import type { CoverageMatrix } from '../../src/types/nice';
import { readFileSync, existsSync, rmSync, mkdirSync } from 'fs';
import { join } from 'path';

function makeScoredResult(
  auditorName: string,
  score: number,
  issues: { severity: 'critical' | 'major' | 'minor' }[] = []
): ScoredAuditResult {
  return {
    auditorName,
    score,
    metrics: {},
    issues: issues.map((i) => ({
      severity: i.severity,
      element: 'test-element',
      description: `Test issue (${i.severity})`,
      recommendation: 'Fix it',
    })),
  };
}

function makePageScore(
  pageName: string,
  compositeScore: number,
  results: ScoredAuditResult[]
): PageScore {
  return { pageName, compositeScore, auditResults: results };
}

function makeCoverageMatrix(): CoverageMatrix {
  return {
    tksCoverages: [
      {
        tksId: 'K0001',
        tksType: 'knowledge',
        tksDescription: 'Knowledge of network protocols',
        roleId: 'PD-WRL-001',
        status: 'accessible',
        score: 0.8,
        taskCount: 3,
        averageConfidence: 1.0,
        navComplexity: 0.75,
        hasCriticalBarrier: false,
        severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 },
        blockingIssues: [],
      },
      {
        tksId: 'S0001',
        tksType: 'skill',
        tksDescription: 'Skill in packet analysis',
        roleId: 'PD-WRL-001',
        status: 'partial',
        score: 0.3,
        taskCount: 2,
        averageConfidence: 0.8,
        navComplexity: 0.5,
        hasCriticalBarrier: false,
        severityBreakdown: { critical: 0, serious: 1, moderate: 1, minor: 0 },
        blockingIssues: ['Low contrast on filter controls'],
      },
    ],
    roleCoverages: [
      {
        roleId: 'PD-WRL-001',
        roleTitle: 'Cyber Defense Analyst',
        totalTks: 5,
        assessedTks: 2,
        unmappedTks: 3,
        notMappableTks: 0,
        accessibleTks: 1,
        inaccessibleTks: 0,
        partialTks: 1,
        insufficientDataTks: 0,
        blockedTks: 0,
        coverageRatio: 0.5,
        overallScore: 0.55,
        assessmentCompleteness: 0.9,
      },
    ],
    summary: {
      totalRoles: 1,
      totalUniqueTks: 5,
      totalAssessed: 2,
      totalUnmapped: 3,
      totalNotMappable: 0,
      totalAccessible: 1,
      totalInaccessible: 0,
      totalPartial: 1,
      totalInsufficientData: 0,
      totalBlocked: 0,
      overallCoverageRatio: 0.5,
      averageTksScore: 0.55,
      overallConfidence: 0.9,
      narrative: 'A Cyber Defense Analyst has an average TKS accessibility score of 55%.',
    },
  };
}

const baseMetadata: ReportMetadata = {
  toolName: 'test-tool',
  baseUrl: 'https://example.com',
  timestamp: '2026-02-10T12:00:00.000Z',
  auditorCount: 4,
  pageCount: 1,
};

describe('generateJsonReport', () => {
  it('returns valid FullAuditReport structure', () => {
    const page = makePageScore('home', 0.8, [
      makeScoredResult('wcag-baseline', 0.9),
    ]);
    const report = generateJsonReport([page], baseMetadata);

    expect(report).toHaveProperty('metadata');
    expect(report).toHaveProperty('pages');
    expect(report).toHaveProperty('overallScore');
    expect(report).toHaveProperty('issuesSummary');
    expect(report.issuesSummary).toHaveProperty('critical');
    expect(report.issuesSummary).toHaveProperty('major');
    expect(report.issuesSummary).toHaveProperty('minor');
    expect(report.issuesSummary).toHaveProperty('total');
  });

  it('passes through metadata unchanged', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);

    expect(report.metadata).toEqual(baseMetadata);
  });

  it('passes through pages unchanged', () => {
    const results = [makeScoredResult('aria', 0.7)];
    const page = makePageScore('sessions', 0.7, results);
    const report = generateJsonReport([page], baseMetadata);

    expect(report.pages).toHaveLength(1);
    expect(report.pages[0].pageName).toBe('sessions');
    expect(report.pages[0].compositeScore).toBe(0.7);
    expect(report.pages[0].auditResults).toHaveLength(1);
  });

  it('computes overallScore as average of page composite scores', () => {
    const page1 = makePageScore('home', 0.8, []);
    const page2 = makePageScore('sessions', 0.6, []);
    const meta = { ...baseMetadata, pageCount: 2 };
    const report = generateJsonReport([page1, page2], meta);

    expect(report.overallScore).toBeCloseTo(0.7, 10);
  });

  it('overallScore is 0 for empty pages array', () => {
    const meta = { ...baseMetadata, pageCount: 0 };
    const report = generateJsonReport([], meta);

    expect(report.overallScore).toBe(0);
  });

  it('overallScore equals single page composite when only one page', () => {
    const page = makePageScore('home', 0.85, []);
    const report = generateJsonReport([page], baseMetadata);

    expect(report.overallScore).toBeCloseTo(0.85, 10);
  });

  it('overallScore is between 0 and 1 for valid inputs', () => {
    const page1 = makePageScore('a', 0.0, []);
    const page2 = makePageScore('b', 1.0, []);
    const report = generateJsonReport([page1, page2], { ...baseMetadata, pageCount: 2 });

    expect(report.overallScore).toBeGreaterThanOrEqual(0);
    expect(report.overallScore).toBeLessThanOrEqual(1);
  });

  it('counts issues by severity across all pages and auditors', () => {
    const results1 = [
      makeScoredResult('wcag-baseline', 0.5, [
        { severity: 'critical' },
        { severity: 'major' },
      ]),
      makeScoredResult('aria', 0.6, [
        { severity: 'minor' },
        { severity: 'critical' },
      ]),
    ];
    const results2 = [
      makeScoredResult('keyboard', 0.4, [
        { severity: 'major' },
        { severity: 'major' },
        { severity: 'minor' },
      ]),
    ];
    const page1 = makePageScore('home', 0.5, results1);
    const page2 = makePageScore('sessions', 0.4, results2);
    const report = generateJsonReport([page1, page2], { ...baseMetadata, pageCount: 2 });

    expect(report.issuesSummary.critical).toBe(2);
    expect(report.issuesSummary.major).toBe(3);
    expect(report.issuesSummary.minor).toBe(2);
  });

  it('issuesSummary.total equals sum of critical + major + minor', () => {
    const results = [
      makeScoredResult('wcag-baseline', 0.5, [
        { severity: 'critical' },
        { severity: 'major' },
        { severity: 'minor' },
        { severity: 'minor' },
      ]),
    ];
    const page = makePageScore('home', 0.5, results);
    const report = generateJsonReport([page], baseMetadata);

    expect(report.issuesSummary.total).toBe(
      report.issuesSummary.critical +
      report.issuesSummary.major +
      report.issuesSummary.minor
    );
    expect(report.issuesSummary.total).toBe(4);
  });

  it('issuesSummary is all zeros when no issues', () => {
    const page = makePageScore('home', 1.0, [
      makeScoredResult('wcag-baseline', 1.0),
      makeScoredResult('aria', 1.0),
    ]);
    const report = generateJsonReport([page], baseMetadata);

    expect(report.issuesSummary).toEqual({
      critical: 0,
      major: 0,
      minor: 0,
      total: 0,
    });
  });

  it('issuesSummary.total equals count of all issues across all pages', () => {
    const page1 = makePageScore('a', 0.5, [
      makeScoredResult('x', 0.5, [{ severity: 'critical' }, { severity: 'minor' }]),
    ]);
    const page2 = makePageScore('b', 0.5, [
      makeScoredResult('y', 0.5, [{ severity: 'major' }]),
      makeScoredResult('z', 0.5, [{ severity: 'minor' }, { severity: 'minor' }]),
    ]);
    const report = generateJsonReport([page1, page2], { ...baseMetadata, pageCount: 2 });

    // Total issues: 2 + 1 + 2 = 5
    expect(report.issuesSummary.total).toBe(5);
  });

  it('output is valid JSON (round-trip through stringify/parse)', () => {
    const results = [
      makeScoredResult('wcag-baseline', 0.9, [{ severity: 'minor' }]),
    ];
    const page = makePageScore('home', 0.9, results);
    const report = generateJsonReport([page], baseMetadata);

    const json = JSON.stringify(report, null, 2);
    const parsed = JSON.parse(json) as FullAuditReport;

    expect(parsed.overallScore).toBeCloseTo(report.overallScore, 10);
    expect(parsed.issuesSummary.total).toBe(report.issuesSummary.total);
    expect(parsed.pages).toHaveLength(1);
    expect(parsed.metadata.toolName).toBe('test-tool');
  });

  it('handles multiple pages with varying issue counts', () => {
    const pages: PageScore[] = [];
    for (let i = 0; i < 5; i++) {
      const issues = Array.from({ length: i }, () => ({ severity: 'major' as const }));
      pages.push(makePageScore(`page-${i}`, 0.5, [
        makeScoredResult(`auditor-${i}`, 0.5, issues),
      ]));
    }
    const report = generateJsonReport(pages, { ...baseMetadata, pageCount: 5 });

    // 0 + 1 + 2 + 3 + 4 = 10 total issues
    expect(report.issuesSummary.total).toBe(10);
    expect(report.issuesSummary.major).toBe(10);
    expect(report.pages).toHaveLength(5);
  });

  it('niceCoverage is undefined by default', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);

    expect(report.niceCoverage).toBeUndefined();
  });

  it('niceCoverage can be assigned to the report', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);

    const matrix: CoverageMatrix = makeCoverageMatrix();
    report.niceCoverage = matrix;

    expect(report.niceCoverage).toBeDefined();
    expect(report.niceCoverage!.summary.totalRoles).toBe(1);
    expect(report.niceCoverage!.roleCoverages).toHaveLength(1);
    expect(report.niceCoverage!.tksCoverages).toHaveLength(2);
  });

  it('niceCoverage includes summary, roleCoverages, and tksCoverages', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);
    report.niceCoverage = makeCoverageMatrix();

    const nc = report.niceCoverage!;
    // Summary fields
    expect(nc.summary).toHaveProperty('totalRoles');
    expect(nc.summary).toHaveProperty('totalAssessed');
    expect(nc.summary).toHaveProperty('averageTksScore');
    expect(nc.summary).toHaveProperty('overallConfidence');
    expect(nc.summary).toHaveProperty('totalInsufficientData');
    expect(nc.summary).toHaveProperty('narrative');

    // Role coverage fields
    expect(nc.roleCoverages[0]).toHaveProperty('roleId');
    expect(nc.roleCoverages[0]).toHaveProperty('assessmentCompleteness');

    // TKS coverage fields
    expect(nc.tksCoverages[0]).toHaveProperty('tksId');
    expect(nc.tksCoverages[0]).toHaveProperty('status');
    expect(nc.tksCoverages[0]).toHaveProperty('averageConfidence');
    expect(nc.tksCoverages[0]).toHaveProperty('blockingIssues');
    // US-017: new TKS coverage fields
    expect(nc.tksCoverages[0]).toHaveProperty('navComplexity');
    expect(nc.tksCoverages[0]).toHaveProperty('hasCriticalBarrier');
    expect(nc.tksCoverages[0]).toHaveProperty('severityBreakdown');
  });

  it('niceCoverage round-trips through JSON serialization', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);
    report.niceCoverage = makeCoverageMatrix();

    const json = JSON.stringify(report, null, 2);
    const parsed = JSON.parse(json) as FullAuditReport;

    expect(parsed.niceCoverage).toBeDefined();
    expect(parsed.niceCoverage!.summary.totalRoles).toBe(1);
    expect(parsed.niceCoverage!.summary.averageTksScore).toBeCloseTo(0.55, 10);
    expect(parsed.niceCoverage!.roleCoverages).toHaveLength(1);
    expect(parsed.niceCoverage!.tksCoverages).toHaveLength(2);
    expect(parsed.niceCoverage!.tksCoverages[0].tksId).toBe('K0001');
    expect(parsed.niceCoverage!.tksCoverages[1].status).toBe('partial');
    // US-017: new fields round-trip
    expect(parsed.niceCoverage!.tksCoverages[0].navComplexity).toBe(0.75);
    expect(parsed.niceCoverage!.tksCoverages[0].hasCriticalBarrier).toBe(false);
    expect(parsed.niceCoverage!.tksCoverages[0].severityBreakdown).toEqual({ critical: 0, serious: 0, moderate: 0, minor: 0 });
    expect(parsed.niceCoverage!.tksCoverages[1].severityBreakdown).toEqual({ critical: 0, serious: 1, moderate: 1, minor: 0 });
  });

  it('niceCoverage is omitted from JSON when undefined', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);

    const json = JSON.stringify(report, null, 2);
    expect(json).not.toContain('niceCoverage');
  });
});

describe('writeJsonReport', () => {
  const tmpDir = join(__dirname, '..', 'tmp-json-report-test');
  const tmpFile = join(tmpDir, 'nested', 'test-report.json');

  afterEach(() => {
    if (existsSync(tmpDir)) {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('writes valid JSON file to disk', () => {
    const page = makePageScore('home', 0.8, [
      makeScoredResult('wcag-baseline', 0.9, [{ severity: 'minor' }]),
    ]);
    const report = generateJsonReport([page], baseMetadata);

    writeJsonReport(report, tmpFile);

    expect(existsSync(tmpFile)).toBe(true);
    const content = readFileSync(tmpFile, 'utf-8');
    const parsed = JSON.parse(content) as FullAuditReport;
    expect(parsed.overallScore).toBeCloseTo(0.8, 10);
    expect(parsed.issuesSummary.total).toBe(1);
  });

  it('creates parent directories if they do not exist', () => {
    const deepPath = join(tmpDir, 'a', 'b', 'c', 'report.json');
    const report = generateJsonReport([], { ...baseMetadata, pageCount: 0 });

    writeJsonReport(report, deepPath);

    expect(existsSync(deepPath)).toBe(true);
  });

  it('writes with indent 2 formatting', () => {
    const report = generateJsonReport([], { ...baseMetadata, pageCount: 0 });
    writeJsonReport(report, tmpFile);

    const content = readFileSync(tmpFile, 'utf-8');
    // indent 2 means the second line starts with two spaces
    const lines = content.split('\n');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[1]).toMatch(/^ {2}/);
  });

  it('writes niceCoverage to disk when present', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);
    report.niceCoverage = makeCoverageMatrix();

    writeJsonReport(report, tmpFile);

    const content = readFileSync(tmpFile, 'utf-8');
    const parsed = JSON.parse(content) as FullAuditReport;
    expect(parsed.niceCoverage).toBeDefined();
    expect(parsed.niceCoverage!.summary.averageTksScore).toBeCloseTo(0.55, 10);
    expect(parsed.niceCoverage!.tksCoverages).toHaveLength(2);
    expect(parsed.niceCoverage!.roleCoverages[0].roleId).toBe('PD-WRL-001');
  });

  it('does not write niceCoverage key when undefined', () => {
    const page = makePageScore('home', 0.8, []);
    const report = generateJsonReport([page], baseMetadata);

    writeJsonReport(report, tmpFile);

    const content = readFileSync(tmpFile, 'utf-8');
    expect(content).not.toContain('niceCoverage');
  });

  it('overwrites existing file', () => {
    const report1 = generateJsonReport(
      [makePageScore('v1', 0.5, [])],
      baseMetadata
    );
    const report2 = generateJsonReport(
      [makePageScore('v2', 0.9, [])],
      baseMetadata
    );

    writeJsonReport(report1, tmpFile);
    writeJsonReport(report2, tmpFile);

    const content = readFileSync(tmpFile, 'utf-8');
    const parsed = JSON.parse(content) as FullAuditReport;
    expect(parsed.pages[0].pageName).toBe('v2');
  });
});
