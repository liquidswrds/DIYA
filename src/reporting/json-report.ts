import type { PageScore } from '../scoring/scorer';
import type { AuditIssue } from '../types/audit';
import type { CoverageMatrix } from '../types/nice';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';

export interface ReportMetadata {
  toolName: string;
  baseUrl: string;
  timestamp: string;
  auditorCount: number;
  pageCount: number;
}

export interface FullAuditReport {
  metadata: ReportMetadata;
  pages: PageScore[];
  overallScore: number;
  issuesSummary: {
    critical: number;
    major: number;
    minor: number;
    total: number;
  };
  niceCoverage?: CoverageMatrix;
}

export function generateJsonReport(
  pages: PageScore[],
  metadata: ReportMetadata
): FullAuditReport {
  // Compute overall score: average of page composite scores
  const overallScore =
    pages.length > 0
      ? pages.reduce((sum, p) => sum + p.compositeScore, 0) / pages.length
      : 0;

  // Aggregate issue counts across all pages and auditors
  let critical = 0;
  let major = 0;
  let minor = 0;

  for (const page of pages) {
    for (const result of page.auditResults) {
      for (const issue of result.issues) {
        switch (issue.severity) {
          case 'critical':
            critical++;
            break;
          case 'major':
            major++;
            break;
          case 'minor':
            minor++;
            break;
        }
      }
    }
  }

  return {
    metadata,
    pages,
    overallScore,
    issuesSummary: {
      critical,
      major,
      minor,
      total: critical + major + minor,
    },
  };
}

export function writeJsonReport(
  report: FullAuditReport,
  outputPath: string
): void {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(report, null, 2), 'utf-8');
}
