import { generateIssuesCsv, generateMetricsCsv, writeCsvReports } from '../../src/reporting/csv-export';
import type { FullAuditReport } from '../../src/reporting/json-report';
import type { ScoredAuditResult } from '../../src/scoring/scorer';
import { readFileSync, rmSync, existsSync } from 'fs';
import { join } from 'path';

// Helper to build a minimal report for testing
function makeReport(overrides?: Partial<FullAuditReport>): FullAuditReport {
  return {
    metadata: {
      toolName: 'test',
      baseUrl: 'https://example.com',
      timestamp: '2026-02-10T00:00:00.000Z',
      auditorCount: 1,
      pageCount: 1,
    },
    pages: [],
    overallScore: 0,
    issuesSummary: { critical: 0, major: 0, minor: 0, total: 0 },
    ...overrides,
  };
}

function makeScoredResult(overrides?: Partial<ScoredAuditResult>): ScoredAuditResult {
  return {
    auditorName: 'test-auditor',
    metrics: {},
    issues: [],
    score: 1.0,
    ...overrides,
  };
}

describe('generateIssuesCsv', () => {
  it('returns header row when report has no pages', () => {
    const csv = generateIssuesCsv(makeReport());
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe('page,severity,auditor,element,description,wcag_criteria,recommendation');
  });

  it('returns header row when auditors have no issues', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 1.0,
        auditResults: [makeScoredResult()],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(1);
  });

  it('generates one row per issue', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          auditorName: 'aria',
          issues: [
            { severity: 'critical', element: 'div#main', description: 'Missing label', wcagCriteria: '1.3.1', recommendation: 'Add aria-label' },
            { severity: 'minor', element: 'span.icon', description: 'Decorative element', recommendation: 'Add aria-hidden' },
          ],
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(3); // header + 2 issues
  });

  it('includes correct field values', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [{
        pageName: 'Sessions',
        compositeScore: 0.7,
        auditResults: [makeScoredResult({
          auditorName: 'keyboard',
          issues: [
            { severity: 'critical', element: 'button.submit', description: 'Not reachable', wcagCriteria: '2.1.1', recommendation: 'Add tabindex' },
          ],
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines[1]).toBe('Sessions,critical,keyboard,button.submit,Not reachable,2.1.1,Add tabindex');
  });

  it('handles missing wcagCriteria with empty string', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          issues: [
            { severity: 'major', element: 'div', description: 'Issue', recommendation: 'Fix it' },
          ],
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    // wcag_criteria should be empty between the last two commas
    expect(lines[1]).toContain('Issue,,Fix it');
  });

  it('escapes values containing commas', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          issues: [
            { severity: 'major', element: 'div, span', description: 'Multiple elements', recommendation: 'Fix' },
          ],
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines[1]).toContain('"div, span"');
  });

  it('escapes values containing double quotes', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          issues: [
            { severity: 'major', element: 'div[role="button"]', description: 'Misused role', recommendation: 'Fix' },
          ],
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines[1]).toContain('"div[role=""button""]"');
  });

  it('escapes values containing newlines', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          issues: [
            { severity: 'major', element: 'div', description: 'Line 1\nLine 2', recommendation: 'Fix' },
          ],
        })],
      }],
    }));
    expect(csv).toContain('"Line 1\nLine 2"');
  });

  it('handles multiple pages with multiple auditors', () => {
    const csv = generateIssuesCsv(makeReport({
      pages: [
        {
          pageName: 'Page A',
          compositeScore: 0.5,
          auditResults: [
            makeScoredResult({ auditorName: 'aria', issues: [
              { severity: 'critical', element: 'a', description: 'Issue 1', recommendation: 'Fix 1' },
            ]}),
            makeScoredResult({ auditorName: 'semantic', issues: [
              { severity: 'minor', element: 'h1', description: 'Issue 2', recommendation: 'Fix 2' },
            ]}),
          ],
        },
        {
          pageName: 'Page B',
          compositeScore: 0.8,
          auditResults: [
            makeScoredResult({ auditorName: 'keyboard', issues: [
              { severity: 'major', element: 'input', description: 'Issue 3', recommendation: 'Fix 3' },
            ]}),
          ],
        },
      ],
    }));
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(4); // header + 3 issues
    expect(lines[1]).toContain('Page A');
    expect(lines[1]).toContain('aria');
    expect(lines[2]).toContain('Page A');
    expect(lines[2]).toContain('semantic');
    expect(lines[3]).toContain('Page B');
    expect(lines[3]).toContain('keyboard');
  });

  it('ends with a newline', () => {
    const csv = generateIssuesCsv(makeReport());
    expect(csv.endsWith('\n')).toBe(true);
  });
});

describe('generateMetricsCsv', () => {
  it('returns header row when report has no pages', () => {
    const csv = generateMetricsCsv(makeReport());
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe('page,auditor,metric_name,value');
  });

  it('returns header row when auditors have no metrics', () => {
    const csv = generateMetricsCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 1.0,
        auditResults: [makeScoredResult({ metrics: {} })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(1);
  });

  it('generates one row per metric', () => {
    const csv = generateMetricsCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.8,
        auditResults: [makeScoredResult({
          auditorName: 'aria',
          metrics: { label_coverage_ratio: 0.85, misused_role_count: 2, hidden_focusable_count: 0 },
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(4); // header + 3 metrics
  });

  it('includes correct field values', () => {
    const csv = generateMetricsCsv(makeReport({
      pages: [{
        pageName: 'Sessions',
        compositeScore: 0.7,
        auditResults: [makeScoredResult({
          auditorName: 'keyboard',
          metrics: { reachability_ratio: 0.75 },
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines[1]).toBe('Sessions,keyboard,reachability_ratio,0.75');
  });

  it('sorts metric names alphabetically', () => {
    const csv = generateMetricsCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          auditorName: 'test',
          metrics: { z_metric: 3, a_metric: 1, m_metric: 2 },
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines[1]).toContain('a_metric');
    expect(lines[2]).toContain('m_metric');
    expect(lines[3]).toContain('z_metric');
  });

  it('handles multiple pages with multiple auditors', () => {
    const csv = generateMetricsCsv(makeReport({
      pages: [
        {
          pageName: 'Page A',
          compositeScore: 0.5,
          auditResults: [
            makeScoredResult({ auditorName: 'aria', metrics: { label_coverage_ratio: 0.9 } }),
            makeScoredResult({ auditorName: 'semantic', metrics: { heading_count: 5 } }),
          ],
        },
        {
          pageName: 'Page B',
          compositeScore: 0.8,
          auditResults: [
            makeScoredResult({ auditorName: 'keyboard', metrics: { reachability_ratio: 0.6, tab_stop_count: 12 } }),
          ],
        },
      ],
    }));
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(5); // header + 4 metrics
    expect(lines[1]).toContain('Page A');
    expect(lines[1]).toContain('aria');
    expect(lines[2]).toContain('Page A');
    expect(lines[2]).toContain('semantic');
    expect(lines[3]).toContain('Page B');
    expect(lines[4]).toContain('Page B');
  });

  it('handles integer and floating-point metric values', () => {
    const csv = generateMetricsCsv(makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          metrics: { count: 42, ratio: 0.333 },
        })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines[1]).toContain(',42');
    expect(lines[2]).toContain(',0.333');
  });

  it('escapes page names with commas', () => {
    const csv = generateMetricsCsv(makeReport({
      pages: [{
        pageName: 'Page A, Section 1',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({ metrics: { count: 1 } })],
      }],
    }));
    const lines = csv.trim().split('\n');
    expect(lines[1]).toContain('"Page A, Section 1"');
  });

  it('ends with a newline', () => {
    const csv = generateMetricsCsv(makeReport());
    expect(csv.endsWith('\n')).toBe(true);
  });
});

describe('writeCsvReports', () => {
  const testDir = join(__dirname, '../../tmp/test-csv-output');

  afterEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true });
    }
  });

  it('creates output directory if it does not exist', () => {
    const report = makeReport({
      pages: [{
        pageName: 'Home',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          metrics: { count: 1 },
          issues: [{ severity: 'minor', element: 'div', description: 'Issue', recommendation: 'Fix' }],
        })],
      }],
    });
    const result = writeCsvReports(report, testDir);
    expect(existsSync(result.issuesPath)).toBe(true);
    expect(existsSync(result.metricsPath)).toBe(true);
  });

  it('returns correct file paths', () => {
    const result = writeCsvReports(makeReport(), testDir);
    expect(result.issuesPath).toBe(join(testDir, 'issues.csv'));
    expect(result.metricsPath).toBe(join(testDir, 'metrics.csv'));
  });

  it('writes valid issues.csv content', () => {
    const report = makeReport({
      pages: [{
        pageName: 'Test',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          auditorName: 'aria',
          issues: [{ severity: 'critical', element: 'btn', description: 'No label', wcagCriteria: '4.1.2', recommendation: 'Add label' }],
        })],
      }],
    });
    const { issuesPath } = writeCsvReports(report, testDir);
    const content = readFileSync(issuesPath, 'utf-8');
    const lines = content.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('page,severity,auditor,element,description,wcag_criteria,recommendation');
    expect(lines[1]).toBe('Test,critical,aria,btn,No label,4.1.2,Add label');
  });

  it('writes valid metrics.csv content', () => {
    const report = makeReport({
      pages: [{
        pageName: 'Test',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({
          auditorName: 'semantic',
          metrics: { heading_count: 3 },
        })],
      }],
    });
    const { metricsPath } = writeCsvReports(report, testDir);
    const content = readFileSync(metricsPath, 'utf-8');
    const lines = content.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('page,auditor,metric_name,value');
    expect(lines[1]).toBe('Test,semantic,heading_count,3');
  });

  it('creates nested directories', () => {
    const nestedDir = join(testDir, 'deep', 'nested', 'dir');
    const result = writeCsvReports(makeReport(), nestedDir);
    expect(existsSync(result.issuesPath)).toBe(true);
    expect(existsSync(result.metricsPath)).toBe(true);
  });

  it('overwrites existing files', () => {
    writeCsvReports(makeReport({
      pages: [{
        pageName: 'First',
        compositeScore: 0.5,
        auditResults: [makeScoredResult({ metrics: { x: 1 } })],
      }],
    }), testDir);

    writeCsvReports(makeReport({
      pages: [{
        pageName: 'Second',
        compositeScore: 0.8,
        auditResults: [makeScoredResult({ metrics: { y: 2 } })],
      }],
    }), testDir);

    const content = readFileSync(join(testDir, 'metrics.csv'), 'utf-8');
    expect(content).toContain('Second');
    expect(content).not.toContain('First');
  });
});
