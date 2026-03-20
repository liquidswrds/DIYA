import AxeBuilder from '@axe-core/playwright';
import type { Auditor, AuditResult, AuditIssue } from '../types/audit';

/**
 * Maps axe-core impact values to our severity levels.
 */
function mapImpactToSeverity(
  impact: string | null | undefined,
): AuditIssue['severity'] {
  switch (impact) {
    case 'critical':
      return 'critical';
    case 'serious':
      return 'major';
    case 'moderate':
    case 'minor':
    default:
      return 'minor';
  }
}

/**
 * Extracts the WCAG success criterion from axe-core tags.
 * Tags like "wcag131" → "1.3.1", "wcag412" → "4.1.2"
 */
function extractWcagCriteria(tags: string[]): string | undefined {
  for (const tag of tags) {
    // Match tags like wcag131, wcag412, wcag111 (3 digits after "wcag")
    const match = tag.match(/^wcag(\d)(\d)(\d+)$/);
    if (match) {
      return `${match[1]}.${match[2]}.${match[3]}`;
    }
  }
  return undefined;
}

export const wcagBaseline: Auditor = async (context) => {
  try {
    const results = await new AxeBuilder({ page: context.page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();

    const violationsCount = results.violations.length;
    const passesCount = results.passes.length;
    const incompleteCount = results.incomplete.length;
    const total = violationsCount + passesCount;
    const violationRate = total > 0 ? violationsCount / total : 0;

    const issues: AuditIssue[] = [];

    for (const violation of results.violations) {
      for (const node of violation.nodes) {
        issues.push({
          severity: mapImpactToSeverity(violation.impact),
          element: node.target.join(' > '),
          description: `${violation.help} (${violation.id})`,
          wcagCriteria: extractWcagCriteria(violation.tags),
          recommendation: violation.helpUrl,
        });
      }
    }

    return {
      auditorName: 'wcag-baseline',
      metrics: {
        violations_count: violationsCount,
        passes_count: passesCount,
        incomplete_count: incompleteCount,
        violation_rate: violationRate,
      },
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'wcag-baseline',
      metrics: {},
      issues: [
        {
          severity: 'critical',
          element: 'N/A',
          description: `Auditor failed: ${error instanceof Error ? error.message : String(error)}`,
          recommendation:
            'Investigate auditor failure; page may have unexpected structure.',
        },
      ],
    };
    return result;
  }
};
