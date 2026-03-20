import { generateHtmlReport, writeHtmlReport } from '../../src/reporting/html-report';
import type { FullAuditReport } from '../../src/reporting/json-report';
import type { CoverageMatrix } from '../../src/types/nice';
import { readFileSync, existsSync, rmSync, mkdirSync } from 'fs';
import { join } from 'path';

function makeReport(overrides: Partial<FullAuditReport> = {}): FullAuditReport {
  return {
    metadata: {
      toolName: 'test-tool',
      baseUrl: 'https://example.com',
      timestamp: '2026-02-10T12:00:00.000Z',
      auditorCount: 4,
      pageCount: 1,
    },
    pages: [
      {
        pageName: 'Home',
        compositeScore: 0.75,
        auditResults: [
          {
            auditorName: 'wcag-baseline',
            score: 0.9,
            metrics: { violations_count: 2, passes_count: 18, violation_rate: 0.1 },
            issues: [
              {
                severity: 'major',
                element: 'img.logo',
                description: 'Image missing alt text',
                wcagCriteria: '1.1.1',
                recommendation: 'Add alt attribute',
              },
            ],
          },
          {
            auditorName: 'aria',
            score: 0.8,
            metrics: { label_coverage_ratio: 0.8 },
            issues: [],
          },
          {
            auditorName: 'keyboard',
            score: 0.6,
            metrics: { reachability_ratio: 0.7 },
            issues: [
              {
                severity: 'critical',
                element: 'button#submit',
                description: 'Button not reachable via Tab',
                recommendation: 'Add tabindex or use native button',
              },
              {
                severity: 'minor',
                element: 'a.skip-link',
                description: 'Missing skip link',
                recommendation: 'Add a skip navigation link',
              },
            ],
          },
        ],
      },
    ],
    overallScore: 0.75,
    issuesSummary: { critical: 1, major: 1, minor: 1, total: 3 },
    ...overrides,
  };
}

describe('generateHtmlReport', () => {
  it('returns a string starting with <!DOCTYPE html>', () => {
    const html = generateHtmlReport(makeReport());
    expect(html.trimStart()).toMatch(/^<!DOCTYPE html>/);
  });

  it('contains the report title', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('DIYA Accessibility Audit Report');
  });

  it('contains the overall score as a percentage', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('75%');
  });

  it('contains metadata: tool name, base URL, timestamp', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('test-tool');
    expect(html).toContain('https://example.com');
    expect(html).toContain('2026-02-10T12:00:00.000Z');
  });

  it('contains page count and auditor count', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('>1</div>');  // pageCount
    expect(html).toContain('>4</div>');  // auditorCount
  });

  it('contains issue summary counts', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('Critical: 1');
    expect(html).toContain('Major: 1');
    expect(html).toContain('Minor: 1');
  });

  it('contains total issues count', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('>3</div>');
  });

  it('contains page name in scores table', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('Home');
  });

  it('contains auditor names as table headers', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('aria');
    expect(html).toContain('keyboard');
    expect(html).toContain('wcag-baseline');
  });

  it('contains per-auditor score percentages', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('90%');  // wcag-baseline score
    expect(html).toContain('80%');  // aria score
    expect(html).toContain('60%');  // keyboard score
  });

  it('contains composite score in scores table', () => {
    const html = generateHtmlReport(makeReport());
    // Composite column header
    expect(html).toContain('Composite');
  });

  it('color-codes score cells with background-color', () => {
    const html = generateHtmlReport(makeReport());
    // 90% = green (#2d7a2d), 60% = yellow (#8a7a00)
    expect(html).toContain('background-color: #2d7a2d');
    expect(html).toContain('background-color: #8a7a00');
  });

  it('contains issues table with all issue details', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('Image missing alt text');
    expect(html).toContain('Button not reachable via Tab');
    expect(html).toContain('Missing skip link');
    expect(html).toContain('img.logo');
    expect(html).toContain('button#submit');
  });

  it('contains WCAG criteria in issues table', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('1.1.1');
  });

  it('shows dash for issues without WCAG criteria', () => {
    const html = generateHtmlReport(makeReport());
    // The keyboard issues have no wcagCriteria
    expect(html).toContain('—');
  });

  it('contains severity labels with CSS classes', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('severity-critical');
    expect(html).toContain('severity-major');
    expect(html).toContain('severity-minor');
  });

  it('contains NICE framework placeholder when no matrix provided', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('NICE Framework Coverage');
    expect(html).toContain('--nice-matrix');
  });

  it('contains recommendation text in issues', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('Add alt attribute');
    expect(html).toContain('Add tabindex or use native button');
  });

  it('sorts issues by page, then severity (critical first), then auditor', () => {
    const html = generateHtmlReport(makeReport());
    const criticalIdx = html.indexOf('Button not reachable via Tab');  // critical
    const majorIdx = html.indexOf('Image missing alt text');            // major
    const minorIdx = html.indexOf('Missing skip link');                 // minor
    expect(criticalIdx).toBeLessThan(majorIdx);
    expect(majorIdx).toBeLessThan(minorIdx);
  });

  it('escapes HTML special characters in issue descriptions', () => {
    const report = makeReport({
      pages: [
        {
          pageName: 'Test <Page>',
          compositeScore: 0.5,
          auditResults: [
            {
              auditorName: 'test',
              score: 0.5,
              metrics: {},
              issues: [
                {
                  severity: 'major',
                  element: '<div class="test">',
                  description: 'Contains <script> & "quotes"',
                  recommendation: "Use 'safe' output",
                },
              ],
            },
          ],
        },
      ],
    });
    const html = generateHtmlReport(report);
    expect(html).toContain('&lt;div class=&quot;test&quot;&gt;');
    expect(html).toContain('Contains &lt;script&gt; &amp; &quot;quotes&quot;');
    expect(html).toContain('Test &lt;Page&gt;');
    expect(html).toContain('Use &#39;safe&#39; output');
  });

  it('handles empty pages array', () => {
    const report = makeReport({
      pages: [],
      overallScore: 0,
      issuesSummary: { critical: 0, major: 0, minor: 0, total: 0 },
    });
    const html = generateHtmlReport(report);
    expect(html).toContain('No pages audited.');
    expect(html).toContain('No issues found.');
  });

  it('handles multiple pages', () => {
    const report = makeReport({
      metadata: { toolName: 'multi', baseUrl: 'http://localhost', timestamp: 'now', auditorCount: 2, pageCount: 2 },
      pages: [
        {
          pageName: 'Page A',
          compositeScore: 0.9,
          auditResults: [
            { auditorName: 'aria', score: 0.9, metrics: {}, issues: [] },
          ],
        },
        {
          pageName: 'Page B',
          compositeScore: 0.3,
          auditResults: [
            { auditorName: 'aria', score: 0.3, metrics: {}, issues: [
              { severity: 'critical', element: 'div', description: 'Bad', recommendation: 'Fix' },
            ]},
          ],
        },
      ],
      overallScore: 0.6,
      issuesSummary: { critical: 1, major: 0, minor: 0, total: 1 },
    });
    const html = generateHtmlReport(report);
    expect(html).toContain('Page A');
    expect(html).toContain('Page B');
    expect(html).toContain('90%');
    expect(html).toContain('30%');
  });

  it('shows skipped auditors as dash in page scores table', () => {
    const report = makeReport({
      pages: [
        {
          pageName: 'Test',
          compositeScore: 0.5,
          auditResults: [
            { auditorName: 'aria', score: 0.5, metrics: {}, issues: [] },
          ],
        },
        {
          pageName: 'Test2',
          compositeScore: 0.5,
          auditResults: [
            { auditorName: 'aria', score: 0.5, metrics: {}, issues: [] },
            { auditorName: 'keyboard', score: 0.5, metrics: {}, issues: [] },
          ],
        },
      ],
    });
    const html = generateHtmlReport(report);
    // Test page doesn't have keyboard auditor, so should show skipped dash
    expect(html).toContain('skipped');
  });

  it('is valid self-contained HTML (contains head, body, style)', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('<head>');
    expect(html).toContain('</head>');
    expect(html).toContain('<body>');
    expect(html).toContain('</body>');
    expect(html).toContain('<style>');
    expect(html).toContain('</style>');
    expect(html).toContain('lang="en"');
    expect(html).toContain('charset="UTF-8"');
  });

  it('uses correct score color ranges', () => {
    // Test the four color ranges: >=0.8 green, >=0.6 yellow, >=0.4 orange, <0.4 red
    const report = makeReport({
      pages: [
        {
          pageName: 'colors',
          compositeScore: 0.5,
          auditResults: [
            { auditorName: 'a', score: 0.85, metrics: {}, issues: [] },  // green
            { auditorName: 'b', score: 0.65, metrics: {}, issues: [] },  // yellow
            { auditorName: 'c', score: 0.45, metrics: {}, issues: [] },  // orange
            { auditorName: 'd', score: 0.2, metrics: {}, issues: [] },   // red
          ],
        },
      ],
    });
    const html = generateHtmlReport(report);
    expect(html).toContain('#2d7a2d');  // green
    expect(html).toContain('#8a7a00');  // yellow
    expect(html).toContain('#b07000');  // orange
    expect(html).toContain('#a02020');  // red
  });

  it('contains footer with DIYA attribution', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('Generated by DIYA');
  });

  it('includes issues count in section heading', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).toContain('Issues (3)');
  });
});

describe('NICE coverage in HTML report', () => {
  function makeCoverageMatrix(): CoverageMatrix {
    return {
      tksCoverages: [
        {
          tksId: 'K0001',
          tksType: 'knowledge',
          tksDescription: 'Knowledge of network protocols',
          roleId: 'PD-WRL-001',
          status: 'accessible',
          score: 0.85,
          taskCount: 3,
          averageConfidence: 1.0,
          navComplexity: 0.8,
          hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 },
          blockingIssues: [],
        },
        {
          tksId: 'S0025',
          tksType: 'skill',
          tksDescription: 'Skill in intrusion detection',
          roleId: 'PD-WRL-001',
          status: 'partial',
          score: 0.5,
          taskCount: 2,
          averageConfidence: 1.0,
          navComplexity: 0.5,
          hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 1, moderate: 0, minor: 0 },
          blockingIssues: ['Low keyboard reachability'],
        },
        {
          tksId: 'S0572',
          tksType: 'skill',
          tksDescription: 'Skill in analyzing packets',
          roleId: 'PD-WRL-001',
          status: 'inaccessible',
          score: 0.1,
          taskCount: 1,
          averageConfidence: 1.0,
          navComplexity: 0.3,
          hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 1, minor: 1 },
          blockingIssues: ['Focus trap detected', 'Missing live regions'],
        },
        {
          tksId: 'K0999',
          tksType: 'knowledge',
          tksDescription: 'Knowledge of unmapped area',
          roleId: 'PD-WRL-001',
          status: 'unmapped',
          score: 0,
          taskCount: 0,
          averageConfidence: 0,
          navComplexity: 0,
          hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 },
          blockingIssues: [],
        },
      ],
      roleCoverages: [
        {
          roleId: 'PD-WRL-001',
          roleTitle: 'Cyber Defense Analyst',
          totalTks: 4,
          assessedTks: 3,
          unmappedTks: 1,
          notMappableTks: 0,
          accessibleTks: 1,
          inaccessibleTks: 1,
          partialTks: 1,
          insufficientDataTks: 0,
          blockedTks: 0,
          coverageRatio: 1 / 3,
          overallScore: 0.483,
          assessmentCompleteness: 1.0,
        },
      ],
      summary: {
        totalRoles: 1,
        totalUniqueTks: 4,
        totalAssessed: 3,
        totalUnmapped: 1,
        totalNotMappable: 0,
        totalAccessible: 1,
        totalInaccessible: 1,
        totalPartial: 1,
        totalInsufficientData: 0,
        totalBlocked: 0,
        overallCoverageRatio: 1 / 3,
        averageTksScore: 0.483,
        overallConfidence: 1.0,
        narrative: 'A blind Cyber Defense Analyst has an average TKS accessibility score of 48% (3 assessed, 0 not mappable, 1 unmapped of 4 total). 33% are blocked by confirmed inaccessible UI elements.',
      },
    };
  }

  it('shows real NICE data when matrix is provided', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    expect(html).toContain('NICE Framework Coverage');
    expect(html).not.toContain('--nice-matrix');
    expect(html).toContain('Cyber Defense Analyst');
    expect(html).toContain('PD-WRL-001');
  });

  it('shows role coverage cards', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    expect(html).toContain('1 accessible');
    expect(html).toContain('1 partial');
    expect(html).toContain('1 inaccessible');
    expect(html).toContain('1 unmapped');
    expect(html).toContain('3 of 4 TKS items assessed');
  });

  it('shows TKS detail rows', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    expect(html).toContain('K0001');
    expect(html).toContain('S0025');
    expect(html).toContain('S0572');
    expect(html).toContain('K0999');
    expect(html).toContain('Knowledge of network protocols');
    expect(html).toContain('Skill in intrusion detection');
  });

  it('shows TKS status badges with correct colors', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    expect(html).toContain('#2d7a2d'); // accessible green
    expect(html).toContain('#a02020'); // inaccessible red
    expect(html).toContain('#888');    // unmapped gray
  });

  it('shows unmapped TKS items with dash score', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    // Find the unmapped row — it should have "—" for score
    const unmappedPattern = /unmapped[\s\S]*?K0999[\s\S]*?—/;
    expect(html).toMatch(unmappedPattern);
  });

  it('shows blocking issues for inaccessible TKS items', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    expect(html).toContain('Focus trap detected');
    expect(html).toContain('Missing live regions');
    expect(html).toContain('Low keyboard reachability');
  });

  it('shows coverage narrative', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    expect(html).toContain('Coverage Narrative');
    expect(html).toContain('A blind Cyber Defense Analyst has an average TKS accessibility score of 48%');
  });

  it('shows overall coverage summary with average TKS score as headline', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    expect(html).toContain('Overall Coverage');
    expect(html).toContain('48%'); // averageTksScore (0.483) as headline
    expect(html).toContain('average TKS accessibility score');
    expect(html).toContain('1 of 3 TKS items fully accessible');
    expect(html).toContain('33%'); // binary ratio as secondary
    expect(html).toContain('4 unique TKS items');
    expect(html).toContain('3 assessed');
    expect(html).toContain('1 unmapped');
  });

  it('escapes HTML special characters in NICE data', () => {
    const matrix = makeCoverageMatrix();
    matrix.tksCoverages[0].tksDescription = 'Knowledge of <script>alert("xss")</script>';
    matrix.tksCoverages[0].blockingIssues = ['Issue with "quotes" & <brackets>'];
    const html = generateHtmlReport(makeReport(), matrix);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp;');
    expect(html).toContain('&lt;brackets&gt;');
  });

  it('handles multiple roles', () => {
    const matrix = makeCoverageMatrix();
    matrix.roleCoverages.push({
      roleId: 'PD-WRL-003',
      roleTitle: 'Cyber Defense Incident Responder',
      totalTks: 10,
      assessedTks: 5,
      unmappedTks: 5,
      notMappableTks: 0,
      accessibleTks: 3,
      inaccessibleTks: 1,
      partialTks: 1,
      insufficientDataTks: 0,
      blockedTks: 0,
      coverageRatio: 0.6,
      overallScore: 0.6,
      assessmentCompleteness: 1.0,
    });
    const html = generateHtmlReport(makeReport(), matrix);
    expect(html).toContain('Cyber Defense Analyst');
    expect(html).toContain('Cyber Defense Incident Responder');
    expect(html).toContain('PD-WRL-003');
  });

  it('shows task count per TKS item', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    // K0001 has 3 tasks, S0025 has 2, S0572 has 1
    expect(html).toMatch(/>3</);
    expect(html).toMatch(/>2</);
  });

  it('shows role card score using overallScore (avg) not coverageRatio (binary)', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    // Role overallScore = 0.483 → 48%, coverageRatio = 1/3 → 33%
    // The role-score div should use overallScore color, which appears as 48%
    expect(html).toContain('48%');
    // The role header row in the TKS detail table should use avg score
    expect(html).toContain('avg score');
  });

  it('shows fully accessible count as secondary metric', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrix());
    // summary.totalAccessible = 1, summary.totalAssessed = 3
    expect(html).toContain('1 of 3 TKS items fully accessible');
  });
});

describe('assessment context banner (REQ-06)', () => {
  function makeCoverageMatrix(overrides: Partial<CoverageMatrix['summary']> = {}): CoverageMatrix {
    return {
      tksCoverages: [],
      roleCoverages: [],
      summary: {
        totalRoles: 1,
        totalUniqueTks: 10,
        totalAssessed: 8,
        totalUnmapped: 2,
        totalNotMappable: 0,
        totalAccessible: 0,
        totalInaccessible: 0,
        totalPartial: 0,
        totalInsufficientData: 8,
        totalBlocked: 0,
        overallCoverageRatio: 0,
        averageTksScore: 0.24,
        overallConfidence: 0.3,
        narrative: 'Test narrative.',
        ...overrides,
      },
    };
  }

  function makeReportWithSkipped(skippedAuditors: string[]): FullAuditReport {
    const auditResults = [
      { auditorName: 'wcag-baseline', score: 0.9, metrics: {}, issues: [] },
      { auditorName: 'aria', score: 0.8, metrics: {}, issues: [] },
      { auditorName: 'semantic', score: 0.7, metrics: {}, issues: [] },
    ];
    for (const name of skippedAuditors) {
      auditResults.push({ auditorName: name, score: 0, metrics: {}, issues: [], skipped: true } as any);
    }
    return makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.8,
        auditResults,
      }],
    });
  }

  it('shows warning banner when keyboard and dynamic auditors are skipped', () => {
    const report = makeReportWithSkipped(['keyboard', 'dynamic']);
    const matrix = makeCoverageMatrix({ overallConfidence: 0.3 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('assessment-banner');
    expect(html).toContain('Partial Assessment');
    expect(html).toContain('dynamic');
    expect(html).toContain('keyboard');
    expect(html).toContain('skipped');
    expect(html).toContain('--skip-interactive');
  });

  it('mentions skipped dimensions (operability, completion feedback)', () => {
    const report = makeReportWithSkipped(['keyboard', 'dynamic']);
    const matrix = makeCoverageMatrix({ overallConfidence: 0.3 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('operability');
    expect(html).toContain('completion feedback');
    expect(html).toContain('discoverability');
  });

  it('shows confidence percentage in banner', () => {
    const report = makeReportWithSkipped(['keyboard', 'dynamic']);
    const matrix = makeCoverageMatrix({ overallConfidence: 0.3 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('Assessment confidence');
    expect(html).toContain('30%');
  });

  it('shows banner when only keyboard is skipped', () => {
    const report = makeReportWithSkipped(['keyboard']);
    const matrix = makeCoverageMatrix({ overallConfidence: 0.5 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('Partial Assessment');
    expect(html).toContain('keyboard');
    expect(html).toContain('operability');
    expect(html).toContain('discoverability and completion feedback');
    expect(html).not.toContain('Not assessed: completion feedback');
  });

  it('does not show banner when confidence >= 0.7 and no auditors skipped', () => {
    const report = makeReport();
    const matrix = makeCoverageMatrix({ overallConfidence: 1.0 });
    const html = generateHtmlReport(report, matrix);
    expect(html).not.toContain('Partial Assessment');
  });

  it('shows banner when confidence < 0.7 even without skipped auditors', () => {
    const report = makeReport();
    const matrix = makeCoverageMatrix({ overallConfidence: 0.5 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('Partial Assessment');
    expect(html).toContain('50%');
    expect(html).not.toContain('--skip-interactive');
    expect(html).toContain('blocking issues');
  });

  it('does not show banner when no matrix is provided', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).not.toContain('Partial Assessment');
  });

  it('has yellow/orange warning styling', () => {
    const report = makeReportWithSkipped(['keyboard', 'dynamic']);
    const matrix = makeCoverageMatrix({ overallConfidence: 0.3 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('#fff3cd');
    expect(html).toContain('#ffc107');
  });

  it('uses singular grammar for single skipped auditor', () => {
    const report = makeReportWithSkipped(['keyboard']);
    const matrix = makeCoverageMatrix({ overallConfidence: 0.5 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('auditor was skipped');
    expect(html).not.toContain('auditors were skipped');
  });

  it('uses plural grammar for multiple skipped auditors', () => {
    const report = makeReportWithSkipped(['keyboard', 'dynamic']);
    const matrix = makeCoverageMatrix({ overallConfidence: 0.3 });
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('auditors were skipped');
  });
});

describe('insufficient-data status styling (REQ-07)', () => {
  function makeCoverageWithInsufficientData(): CoverageMatrix {
    return {
      tksCoverages: [
        {
          tksId: 'K0046',
          tksType: 'knowledge',
          tksDescription: 'Knowledge of network security architecture',
          roleId: 'PD-WRL-001',
          status: 'insufficient-data',
          score: 0.24,
          taskCount: 6,
          averageConfidence: 0.3,
          navComplexity: 0.4,
          hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 1, moderate: 0, minor: 0 },
          blockingIssues: ['Operability not assessed', 'Completion feedback not assessed'],
        },
        {
          tksId: 'K0001',
          tksType: 'knowledge',
          tksDescription: 'Knowledge of network protocols',
          roleId: 'PD-WRL-001',
          status: 'accessible',
          score: 0.85,
          taskCount: 3,
          averageConfidence: 1.0,
          navComplexity: 0.8,
          hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 },
          blockingIssues: [],
        },
        {
          tksId: 'S0025',
          tksType: 'skill',
          tksDescription: 'Skill in intrusion detection',
          roleId: 'PD-WRL-001',
          status: 'inaccessible',
          score: 0.15,
          taskCount: 2,
          averageConfidence: 1.0,
          navComplexity: 0.3,
          hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 1, minor: 0 },
          blockingIssues: ['Focus trap detected'],
        },
      ],
      roleCoverages: [
        {
          roleId: 'PD-WRL-001',
          roleTitle: 'Cyber Defense Analyst',
          totalTks: 3,
          assessedTks: 3,
          unmappedTks: 0,
          notMappableTks: 0,
          accessibleTks: 1,
          inaccessibleTks: 1,
          partialTks: 0,
          insufficientDataTks: 1,
          blockedTks: 0,
          coverageRatio: 1 / 3,
          overallScore: 0.413,
          assessmentCompleteness: 0.77,
        },
      ],
      summary: {
        totalRoles: 1,
        totalUniqueTks: 3,
        totalAssessed: 3,
        totalUnmapped: 0,
        totalNotMappable: 0,
        totalAccessible: 1,
        totalInaccessible: 1,
        totalPartial: 0,
        totalInsufficientData: 1,
        totalBlocked: 0,
        overallCoverageRatio: 1 / 3,
        averageTksScore: 0.413,
        overallConfidence: 0.77,
        narrative: 'Test narrative.',
      },
    };
  }

  it('renders insufficient-data badge with blue-gray color (#5a7d9a)', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageWithInsufficientData());
    expect(html).toContain('background-color: #5a7d9a');
    expect(html).toContain('insufficient-data');
  });

  it('uses distinct color from inaccessible (red) and unmapped (gray)', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageWithInsufficientData());
    // All three statuses present — verify distinct colors
    expect(html).toContain('#5a7d9a'); // insufficient-data blue-gray
    expect(html).toContain('#a02020'); // inaccessible red
    expect(html).toContain('#2d7a2d'); // accessible green
  });

  it('adds tooltip to insufficient-data status badge', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageWithInsufficientData());
    expect(html).toContain('title="Score based on incomplete audit data');
    expect(html).toContain('some auditors were not run');
  });

  it('does not add tooltip to other status badges', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageWithInsufficientData());
    // Find the accessible badge — should not have a title attribute
    const accessibleMatch = html.match(/background-color: #2d7a2d[^>]*>accessible/);
    expect(accessibleMatch).not.toBeNull();
    expect(accessibleMatch![0]).not.toContain('title=');
  });

  it('shows insufficient data count in role card when > 0', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageWithInsufficientData());
    expect(html).toContain('1 insufficient data');
    expect(html).toContain('nice-insufficient-data');
  });

  it('hides insufficient data count in role card when 0', () => {
    const matrix = makeCoverageWithInsufficientData();
    matrix.roleCoverages[0].insufficientDataTks = 0;
    const html = generateHtmlReport(makeReport(), matrix);
    expect(html).not.toContain('insufficient data</span>');
  });

  it('has CSS class for insufficient-data styling in role stats', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageWithInsufficientData());
    expect(html).toContain('.nice-insufficient-data');
    expect(html).toContain('#dde4ea'); // background color
  });

  it('renders insufficient-data TKS score as percentage (not dash)', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageWithInsufficientData());
    // K0046 has score 0.24, should show as 24%
    const k0046Section = html.slice(html.indexOf('K0046'), html.indexOf('K0046') + 800);
    expect(k0046Section).toContain('24%');
  });
});

describe('writeHtmlReport', () => {
  const testDir = join(__dirname, '../tmp-html-report-test');

  beforeEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true });
    }
  });

  afterEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true });
    }
  });

  it('writes a valid HTML file to disk', () => {
    const outputPath = join(testDir, 'report.html');
    const report = makeReport();
    writeHtmlReport(report, outputPath);
    expect(existsSync(outputPath)).toBe(true);
    const content = readFileSync(outputPath, 'utf-8');
    expect(content.trimStart()).toMatch(/^<!DOCTYPE html>/);
    expect(content).toContain('75%');
  });

  it('creates nested directories', () => {
    const outputPath = join(testDir, 'deep', 'nested', 'report.html');
    writeHtmlReport(makeReport(), outputPath);
    expect(existsSync(outputPath)).toBe(true);
  });

  it('overwrites existing file', () => {
    const outputPath = join(testDir, 'report.html');
    writeHtmlReport(makeReport(), outputPath);
    const report2 = makeReport({ overallScore: 0.99 });
    writeHtmlReport(report2, outputPath);
    const content = readFileSync(outputPath, 'utf-8');
    expect(content).toContain('99%');
  });
});

describe('sortable/filterable TKS detail table (REQ-08)', () => {
  function makeCoverageMatrixMultiRole(): CoverageMatrix {
    return {
      tksCoverages: [
        {
          tksId: 'K0001', tksType: 'knowledge', tksDescription: 'Knowledge of network protocols',
          roleId: 'PD-WRL-001', status: 'accessible', score: 0.85, taskCount: 3,
          averageConfidence: 1.0, navComplexity: 0.8, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 }, blockingIssues: [],
        },
        {
          tksId: 'S0025', tksType: 'skill', tksDescription: 'Skill in intrusion detection',
          roleId: 'PD-WRL-001', status: 'partial', score: 0.5, taskCount: 2,
          averageConfidence: 1.0, navComplexity: 0.5, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 1, moderate: 0, minor: 0 }, blockingIssues: ['Low keyboard reachability'],
        },
        {
          tksId: 'S0572', tksType: 'skill', tksDescription: 'Skill in analyzing packets',
          roleId: 'PD-WRL-001', status: 'inaccessible', score: 0.1, taskCount: 1,
          averageConfidence: 1.0, navComplexity: 0.3, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 1, minor: 0 }, blockingIssues: ['Focus trap detected'],
        },
        {
          tksId: 'K0046', tksType: 'knowledge', tksDescription: 'Knowledge of network security',
          roleId: 'PD-WRL-001', status: 'insufficient-data', score: 0.24, taskCount: 6,
          averageConfidence: 0.3, navComplexity: 0.4, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 }, blockingIssues: ['Operability not assessed'],
        },
        {
          tksId: 'K0999', tksType: 'knowledge', tksDescription: 'Knowledge of unmapped area',
          roleId: 'PD-WRL-001', status: 'unmapped', score: 0, taskCount: 0,
          averageConfidence: 0, navComplexity: 0, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 }, blockingIssues: [],
        },
        {
          tksId: 'K0100', tksType: 'knowledge', tksDescription: 'Knowledge of incident response',
          roleId: 'PD-WRL-003', status: 'accessible', score: 0.9, taskCount: 4,
          averageConfidence: 1.0, navComplexity: 0.85, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 }, blockingIssues: [],
        },
      ],
      roleCoverages: [
        {
          roleId: 'PD-WRL-001', roleTitle: 'Cyber Defense Analyst',
          totalTks: 5, assessedTks: 4, unmappedTks: 1, notMappableTks: 0,
          accessibleTks: 1, inaccessibleTks: 1, partialTks: 1, insufficientDataTks: 1,
          blockedTks: 0, coverageRatio: 0.25, overallScore: 0.42, assessmentCompleteness: 0.83,
        },
        {
          roleId: 'PD-WRL-003', roleTitle: 'Cyber Defense Incident Responder',
          totalTks: 1, assessedTks: 1, unmappedTks: 0, notMappableTks: 0,
          accessibleTks: 1, inaccessibleTks: 0, partialTks: 0, insufficientDataTks: 0,
          blockedTks: 0, coverageRatio: 1.0, overallScore: 0.9, assessmentCompleteness: 1.0,
        },
      ],
      summary: {
        totalRoles: 2, totalUniqueTks: 6, totalAssessed: 5, totalUnmapped: 1, totalNotMappable: 0,
        totalAccessible: 2, totalInaccessible: 1, totalPartial: 1, totalInsufficientData: 1,
        totalBlocked: 0, overallCoverageRatio: 0.4, averageTksScore: 0.518, overallConfidence: 0.86,
        narrative: 'Test narrative for multi-role coverage.',
      },
    };
  }

  it('renders filter controls with status buttons', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('tks-controls');
    expect(html).toContain('data-filter-status="all"');
    expect(html).toContain('data-filter-status="accessible"');
    expect(html).toContain('data-filter-status="partial"');
    expect(html).toContain('data-filter-status="inaccessible"');
    expect(html).toContain('data-filter-status="insufficient-data"');
    expect(html).toContain('data-filter-status="unmapped"');
  });

  it('renders role filter dropdown with all roles', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('id="role-filter"');
    expect(html).toContain('All roles');
    expect(html).toContain('Cyber Defense Analyst (PD-WRL-001)');
    expect(html).toContain('Cyber Defense Incident Responder (PD-WRL-003)');
  });

  it('renders search input for TKS ID and description', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('id="tks-search"');
    expect(html).toContain('placeholder="TKS ID or description..."');
  });

  it('renders sort dropdown with all sort options', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('id="tks-sort"');
    expect(html).toContain('value="default"');
    expect(html).toContain('value="score-asc"');
    expect(html).toContain('value="score-desc"');
    expect(html).toContain('value="tks-asc"');
    expect(html).toContain('value="tks-desc"');
    expect(html).toContain('value="status"');
  });

  it('renders count display element', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('id="tks-count"');
  });

  it('adds data attributes to TKS rows for filtering', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('class="tks-row"');
    expect(html).toContain('data-status="accessible"');
    expect(html).toContain('data-status="partial"');
    expect(html).toContain('data-status="inaccessible"');
    expect(html).toContain('data-status="insufficient-data"');
    expect(html).toContain('data-status="unmapped"');
  });

  it('adds data-role attribute to TKS rows and role headers', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('data-role="PD-WRL-001"');
    expect(html).toContain('data-role="PD-WRL-003"');
  });

  it('adds data-tks attribute with TKS IDs', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('data-tks="K0001"');
    expect(html).toContain('data-tks="S0025"');
    expect(html).toContain('data-tks="S0572"');
    expect(html).toContain('data-tks="K0100"');
  });

  it('adds data-score attribute with numeric scores', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('data-score="0.85"');
    expect(html).toContain('data-score="0.5"');
    expect(html).toContain('data-score="0.1"');
    expect(html).toContain('data-score="0.9"');
  });

  it('adds data-description attribute with lowercase text for search', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('data-description="knowledge of network protocols"');
    expect(html).toContain('data-description="skill in intrusion detection"');
  });

  it('includes inline JavaScript for table interactivity', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('<script>');
    expect(html).toContain('getElementById');
    expect(html).toContain('tks-table');
    expect(html).toContain('applyFilters');
    expect(html).toContain('applySort');
  });

  it('has CSS styling for filter controls', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('.tks-controls');
    expect(html).toContain('.filter-btn');
    expect(html).toContain('.filter-btn.active');
    expect(html).toContain('#tks-search');
    expect(html).toContain('.tks-count');
  });

  it('sets "All" as the default active status filter', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('class="filter-btn active" data-filter-status="all"');
  });

  it('gives the TKS table an id for JS targeting', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixMultiRole());
    expect(html).toContain('id="tks-table"');
  });

  it('does not render controls when no NICE matrix is provided', () => {
    const html = generateHtmlReport(makeReport());
    // CSS class names appear in <style> block regardless, so check for actual control elements
    expect(html).not.toContain('id="tks-table"');
    expect(html).not.toContain('id="role-filter"');
    expect(html).not.toContain('id="tks-search"');
    expect(html).not.toContain('data-filter-status=');
  });

  it('escapes HTML in data attributes', () => {
    const matrix = makeCoverageMatrixMultiRole();
    matrix.tksCoverages[0].tksDescription = 'Knowledge of <script>alert("xss")</script>';
    const html = generateHtmlReport(makeReport(), matrix);
    expect(html).toContain('data-description="knowledge of &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"');
  });
});

describe('score bridge explanation (REQ-10)', () => {
  function makeBridgeMatrix(averageTksScore = 0.45): CoverageMatrix {
    return {
      tksCoverages: [
        {
          tksId: 'K0001', tksType: 'knowledge', tksDescription: 'Test TKS',
          roleId: 'PD-WRL-001', status: 'partial', score: averageTksScore,
          taskCount: 2, averageConfidence: 1.0, navComplexity: 0.6, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 }, blockingIssues: [],
        },
      ],
      roleCoverages: [
        {
          roleId: 'PD-WRL-001', roleTitle: 'Cyber Defense Analyst',
          totalTks: 1, assessedTks: 1, unmappedTks: 0, notMappableTks: 0,
          accessibleTks: 0, inaccessibleTks: 0, partialTks: 1,
          insufficientDataTks: 0, blockedTks: 0, coverageRatio: 0,
          overallScore: averageTksScore, assessmentCompleteness: 1.0,
        },
      ],
      summary: {
        totalRoles: 1, totalUniqueTks: 1, totalAssessed: 1, totalUnmapped: 0, totalNotMappable: 0,
        totalAccessible: 0, totalInaccessible: 0, totalPartial: 1,
        totalInsufficientData: 0, totalBlocked: 0, overallCoverageRatio: 0,
        averageTksScore, overallConfidence: 1.0,
        narrative: 'Test narrative.',
      },
    };
  }

  it('renders the bridge section when NICE matrix is present', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix());
    expect(html).toContain('Understanding the Scores');
    expect(html).toContain('score-bridge');
  });

  it('does not render the bridge section when no NICE matrix is provided', () => {
    const html = generateHtmlReport(makeReport());
    expect(html).not.toContain('Understanding the Scores');
  });

  it('displays the audit summary score', () => {
    const report = makeReport({ overallScore: 0.86 });
    const html = generateHtmlReport(report, makeBridgeMatrix());
    expect(html).toContain('Audit Summary Score');
    expect(html).toContain('86%');
  });

  it('displays the NICE coverage score', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix(0.45));
    expect(html).toContain('NICE Coverage Score');
    expect(html).toContain('45%');
  });

  it('explains what the audit summary score measures', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix());
    expect(html).toContain('technical accessibility of the UI');
  });

  it('explains what the NICE coverage score measures', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix());
    expect(html).toContain('cybersecurity TKS items');
  });

  it('explains why the scores can differ', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix());
    expect(html).toContain('different methodologies');
  });

  it('appears before the NICE Framework Coverage section', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix());
    const bridgeIdx = html.indexOf('Understanding the Scores');
    const niceIdx = html.indexOf('NICE Framework Coverage');
    expect(bridgeIdx).toBeGreaterThan(0);
    expect(niceIdx).toBeGreaterThan(bridgeIdx);
  });

  it('appears after the Issues section', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix());
    const issuesIdx = html.indexOf('<h2>Issues');
    const bridgeIdx = html.indexOf('Understanding the Scores');
    expect(issuesIdx).toBeGreaterThan(0);
    expect(bridgeIdx).toBeGreaterThan(issuesIdx);
  });

  it('includes CSS styling for the bridge section', () => {
    const html = generateHtmlReport(makeReport(), makeBridgeMatrix());
    expect(html).toContain('.bridge-comparison');
    expect(html).toContain('.bridge-card');
  });
});

describe('US-016: severity badges, blocked status, and nav complexity', () => {
  function makeCoverageMatrixWithBlocked(): CoverageMatrix {
    return {
      tksCoverages: [
        {
          tksId: 'K0001', tksType: 'knowledge', tksDescription: 'Knowledge of network protocols',
          roleId: 'PD-WRL-001', status: 'accessible', score: 0.85, taskCount: 3,
          averageConfidence: 1.0, navComplexity: 0.8, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 }, blockingIssues: [],
        },
        {
          tksId: 'S0025', tksType: 'skill', tksDescription: 'Skill in intrusion detection',
          roleId: 'PD-WRL-001', status: 'blocked', score: 0.0, taskCount: 2,
          averageConfidence: 1.0, navComplexity: 0.3, hasCriticalBarrier: true,
          severityBreakdown: { critical: 1, serious: 0, moderate: 0, minor: 0 }, blockingIssues: ['[critical] Focus trap detected — keyboard users may become permanently stuck'],
        },
        {
          tksId: 'S0572', tksType: 'skill', tksDescription: 'Skill in analyzing packets',
          roleId: 'PD-WRL-001', status: 'partial', score: 0.5, taskCount: 1,
          averageConfidence: 1.0, navComplexity: 0.5, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 1, moderate: 1, minor: 0 }, blockingIssues: ['[serious] Only 45% of interactive elements are keyboard-reachable', '[moderate] Missing main landmark'],
        },
        {
          tksId: 'K0046', tksType: 'knowledge', tksDescription: 'Knowledge of network security',
          roleId: 'PD-WRL-001', status: 'inaccessible', score: 0.15, taskCount: 2,
          averageConfidence: 1.0, navComplexity: 0.4, hasCriticalBarrier: false,
          severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 1 }, blockingIssues: ['[minor] No skip link detected'],
        },
      ],
      roleCoverages: [
        {
          roleId: 'PD-WRL-001', roleTitle: 'Cyber Defense Analyst',
          totalTks: 4, assessedTks: 4, unmappedTks: 0, notMappableTks: 0,
          accessibleTks: 1, inaccessibleTks: 1, partialTks: 1, insufficientDataTks: 0,
          blockedTks: 1, coverageRatio: 0.25, overallScore: 0.375, assessmentCompleteness: 1.0,
        },
      ],
      summary: {
        totalRoles: 1, totalUniqueTks: 4, totalAssessed: 4, totalUnmapped: 0, totalNotMappable: 0,
        totalAccessible: 1, totalInaccessible: 1, totalPartial: 1, totalInsufficientData: 0,
        totalBlocked: 1, overallCoverageRatio: 0.25, averageTksScore: 0.375, overallConfidence: 1.0,
        narrative: 'Test narrative with blocked TKS.',
      },
    };
  }

  // --- Blocked status ---

  it('renders blocked TKS row with blocked status badge and red color (#c62828)', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('background-color: #c62828');
    expect(html).toContain('>blocked</span>');
  });

  it('renders blocked TKS row with data-status="blocked" attribute', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('data-status="blocked"');
  });

  it('shows blocked count in role card when blockedTks > 0', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('1 blocked');
    expect(html).toContain('nice-blocked');
  });

  it('hides blocked count in role card when blockedTks = 0', () => {
    const matrix = makeCoverageMatrixWithBlocked();
    matrix.roleCoverages[0].blockedTks = 0;
    const html = generateHtmlReport(makeReport(), matrix);
    // The role card should not contain a "blocked" stat span (class="nice-blocked" in HTML body)
    expect(html).not.toContain('"nice-blocked"');
  });

  it('has CSS class .nice-blocked with red styling', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('.nice-blocked');
    expect(html).toContain('#ffcdd2');
  });

  it('shows totalBlocked in summary when > 0', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('1 blocked');
  });

  it('hides totalBlocked from summary when = 0', () => {
    const matrix = makeCoverageMatrixWithBlocked();
    matrix.summary.totalBlocked = 0;
    const html = generateHtmlReport(makeReport(), matrix);
    // The summary line should not include "blocked" (role card might, but summary won't)
    const summarySection = html.slice(html.indexOf('nice-summary'), html.indexOf('role-grid'));
    expect(summarySection).not.toContain('blocked');
  });

  it('includes blocked filter button in TKS table controls', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('data-filter-status="blocked"');
  });

  it('uses distinct color for blocked (#c62828) vs inaccessible (#a02020)', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('#c62828');
    expect(html).toContain('#a02020');
  });

  // --- Barrier severity badges ---

  it('renders critical barrier with red severity badge', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('class="barrier-badge"');
    expect(html).toContain('>critical</span>');
    const badgeMatch = html.match(/barrier-badge[^>]*style="background-color: #c62828[^"]*"[^>]*>critical/);
    expect(badgeMatch).not.toBeNull();
  });

  it('renders serious barrier with orange severity badge', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    const badgeMatch = html.match(/barrier-badge[^>]*style="background-color: #e65100[^"]*"[^>]*>serious/);
    expect(badgeMatch).not.toBeNull();
  });

  it('renders moderate barrier with yellow severity badge', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    const badgeMatch = html.match(/barrier-badge[^>]*style="background-color: #f9a825[^"]*"[^>]*>moderate/);
    expect(badgeMatch).not.toBeNull();
  });

  it('renders minor barrier with gray severity badge', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    const badgeMatch = html.match(/barrier-badge[^>]*style="background-color: #757575[^"]*"[^>]*>minor/);
    expect(badgeMatch).not.toBeNull();
  });

  it('renders barrier description text after severity badge', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('Focus trap detected');
    expect(html).toContain('keyboard-reachable');
    expect(html).toContain('Missing main landmark');
    expect(html).toContain('No skip link detected');
  });

  it('escapes HTML in barrier descriptions', () => {
    const matrix = makeCoverageMatrixWithBlocked();
    matrix.tksCoverages[1].blockingIssues = ['[critical] <script>alert("xss")</script>'];
    const html = generateHtmlReport(makeReport(), matrix);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders plain blocking issues without severity prefix as-is', () => {
    const matrix = makeCoverageMatrixWithBlocked();
    matrix.tksCoverages[1].blockingIssues = ['Plain issue without severity'];
    const html = generateHtmlReport(makeReport(), matrix);
    expect(html).toContain('Plain issue without severity');
    // Should not have a barrier-badge for this issue
    const issueSection = html.slice(html.indexOf('Plain issue without severity') - 200, html.indexOf('Plain issue without severity'));
    expect(issueSection).not.toContain('barrier-badge');
  });

  it('has CSS class .barrier-badge for severity badge styling', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).toContain('.barrier-badge');
  });

  // --- Navigational complexity in assessment banner ---

  it('includes navigational complexity in assessment banner dimensions when semantic is skipped', () => {
    const auditResults = [
      { auditorName: 'wcag-baseline', score: 0.9, metrics: {}, issues: [] },
      { auditorName: 'aria', score: 0.8, metrics: {}, issues: [] },
      { auditorName: 'semantic', score: 0, metrics: {}, issues: [], skipped: true } as any,
    ];
    const report = makeReport({
      pages: [{ pageName: 'Home', compositeScore: 0.8, auditResults }],
    });
    const matrix = makeCoverageMatrixWithBlocked();
    matrix.summary.overallConfidence = 0.3;
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('Partial Assessment');
    expect(html).toContain('semantic');
    expect(html).toContain('navigational complexity');
  });

  it('lists navigational complexity as assessed when semantic auditor is not skipped', () => {
    const auditResults = [
      { auditorName: 'wcag-baseline', score: 0.9, metrics: {}, issues: [] },
      { auditorName: 'aria', score: 0.8, metrics: {}, issues: [] },
      { auditorName: 'keyboard', score: 0, metrics: {}, issues: [], skipped: true } as any,
    ];
    const report = makeReport({
      pages: [{ pageName: 'Home', compositeScore: 0.8, auditResults }],
    });
    const matrix = makeCoverageMatrixWithBlocked();
    matrix.summary.overallConfidence = 0.3;
    const html = generateHtmlReport(report, matrix);
    expect(html).toContain('navigational complexity');
    expect(html).toContain('Not assessed: operability');
  });

  // --- Self-contained HTML ---

  it('remains self-contained with no external CSS/JS dependencies', () => {
    const html = generateHtmlReport(makeReport(), makeCoverageMatrixWithBlocked());
    expect(html).not.toMatch(/link\s+rel="stylesheet"\s+href="http/);
    expect(html).not.toMatch(/src="http/);
    expect(html).toContain('<style>');
    expect(html).toContain('</style>');
  });
});
