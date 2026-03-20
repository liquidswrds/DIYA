import type { FullAuditReport } from './json-report';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';

/**
 * Escape a value for CSV: wrap in double quotes if it contains
 * commas, double quotes, or newlines. Double quotes are escaped by doubling them.
 */
function escapeCsv(value: string): string {
  if (value.includes('"') || value.includes(',') || value.includes('\n') || value.includes('\r')) {
    return '"' + value.replace(/"/g, '""') + '"';
  }
  return value;
}

/**
 * Generate issues.csv content from a FullAuditReport.
 * Columns: page, severity, auditor, element, description, wcag_criteria, recommendation
 */
export function generateIssuesCsv(report: FullAuditReport): string {
  const header = 'page,severity,auditor,element,description,wcag_criteria,recommendation';
  const rows: string[] = [header];

  for (const page of report.pages) {
    for (const result of page.auditResults) {
      for (const issue of result.issues) {
        rows.push([
          escapeCsv(page.pageName),
          escapeCsv(issue.severity),
          escapeCsv(result.auditorName),
          escapeCsv(issue.element),
          escapeCsv(issue.description),
          escapeCsv(issue.wcagCriteria ?? ''),
          escapeCsv(issue.recommendation),
        ].join(','));
      }
    }
  }

  return rows.join('\n') + '\n';
}

/**
 * Generate metrics.csv content from a FullAuditReport.
 * Columns: page, auditor, metric_name, value
 */
export function generateMetricsCsv(report: FullAuditReport): string {
  const header = 'page,auditor,metric_name,value';
  const rows: string[] = [header];

  for (const page of report.pages) {
    for (const result of page.auditResults) {
      const metricNames = Object.keys(result.metrics).sort();
      for (const name of metricNames) {
        rows.push([
          escapeCsv(page.pageName),
          escapeCsv(result.auditorName),
          escapeCsv(name),
          String(result.metrics[name]),
        ].join(','));
      }
    }
  }

  return rows.join('\n') + '\n';
}

/**
 * Write issues.csv and metrics.csv to the given output directory.
 * Creates the directory if it doesn't exist.
 */
export function writeCsvReports(
  report: FullAuditReport,
  outputDir: string
): { issuesPath: string; metricsPath: string } {
  mkdirSync(outputDir, { recursive: true });

  const issuesPath = join(outputDir, 'issues.csv');
  const metricsPath = join(outputDir, 'metrics.csv');

  writeFileSync(issuesPath, generateIssuesCsv(report), 'utf-8');
  writeFileSync(metricsPath, generateMetricsCsv(report), 'utf-8');

  return { issuesPath, metricsPath };
}
