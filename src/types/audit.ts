import type { PageAuditContext } from './context';

export interface AuditIssue {
  severity: 'critical' | 'major' | 'minor';
  element: string;               // CSS selector, a11y tree path, or description
  description: string;
  wcagCriteria?: string;         // e.g. "1.3.1"
  recommendation: string;
}

export interface AuditResult {
  auditorName: string;
  metrics: Record<string, number>;   // raw metrics only, no strings
  issues: AuditIssue[];
  skipped?: boolean;                 // true when auditor was skipped (e.g. --skip-interactive)
}

export type Auditor = (context: PageAuditContext) => Promise<AuditResult>;
