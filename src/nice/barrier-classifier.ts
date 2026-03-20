import type { ScoredAuditResult } from '../scoring/scorer';

/**
 * A classified barrier with severity tier, weight, and dimensional assignment.
 * Weights follow the Deque/axe-core empirical 10:7:3:1 ratio.
 */
export interface ClassifiedBarrier {
  severity: 'critical' | 'serious' | 'moderate' | 'minor';
  weight: 10 | 7 | 3 | 1;
  incidence: number;        // 0-1: how strongly the barrier manifests
  source: string;           // which auditor metric triggered it
  description: string;      // human-readable explanation
  dimension: 'discoverable' | 'operable' | 'completionFeedback' | 'navigationalComplexity';
}

/**
 * Extract a metric value from a specific auditor's results.
 * Returns undefined if the auditor is missing or was skipped.
 */
function getMetric(
  results: ScoredAuditResult[],
  auditorName: string,
  metricName: string,
): number | undefined {
  const auditor = results.find(r => r.auditorName === auditorName);
  if (!auditor || auditor.skipped) return undefined;
  return auditor.metrics[metricName];
}

/**
 * Classify audit results into severity-tiered barriers using thresholds
 * derived from Deque/axe-core research. Pure function with no side effects —
 * reads audit metrics and returns classified barriers.
 *
 * Severity weights follow the 10:7:3:1 ratio (critical:serious:moderate:minor).
 * Thresholds are mutually exclusive within the same metric (e.g., reachability_ratio
 * < 0.30 is critical, 0.30–0.50 is serious, but not both).
 *
 * Critical barriers (weight 10):
 *   - focus_trap_count > 0
 *   - reachability_ratio < 0.30
 *   - label_coverage_ratio < 0.20
 *
 * Serious barriers (weight 7):
 *   - reachability_ratio 0.30–0.50
 *   - label_coverage_ratio 0.20–0.40
 *   - live_region_coverage = 0
 *
 * Moderate barriers (weight 3):
 *   - label_coverage_ratio 0.40–0.70
 *   - missing main landmark
 *   - out_of_order_count > 0
 *   - dialog_score < 0.50
 *
 * Minor barriers (weight 1):
 *   - missing skip link
 *   - heading_hierarchy_ratio < 1.0
 *   - fieldset_ratio < 0.50
 */
export function classifyBarriers(auditResults: ScoredAuditResult[]): ClassifiedBarrier[] {
  const barriers: ClassifiedBarrier[] = [];

  // --- Critical barriers (weight 10) ---

  // Focus traps: any focus trap is a critical operability barrier
  const focusTrapCount = getMetric(auditResults, 'keyboard', 'focus_trap_count');
  if (focusTrapCount !== undefined && focusTrapCount > 0) {
    barriers.push({
      severity: 'critical',
      weight: 10,
      incidence: Math.min(focusTrapCount * 0.5, 1.0),
      source: 'keyboard.focus_trap_count',
      description: `${focusTrapCount} focus trap(s) detected — keyboard users may become permanently stuck`,
      dimension: 'operable',
    });
  }

  // Reachability: < 0.30 is critical, 0.30–0.50 is serious (mutually exclusive)
  const reachabilityRatio = getMetric(auditResults, 'keyboard', 'reachability_ratio');
  if (reachabilityRatio !== undefined) {
    if (reachabilityRatio < 0.30) {
      barriers.push({
        severity: 'critical',
        weight: 10,
        incidence: 1 - reachabilityRatio,
        source: 'keyboard.reachability_ratio',
        description: `Only ${(reachabilityRatio * 100).toFixed(0)}% of interactive elements are keyboard-reachable — most UI is inaccessible`,
        dimension: 'operable',
      });
    } else if (reachabilityRatio < 0.50) {
      barriers.push({
        severity: 'serious',
        weight: 7,
        incidence: 1 - reachabilityRatio,
        source: 'keyboard.reachability_ratio',
        description: `Only ${(reachabilityRatio * 100).toFixed(0)}% of interactive elements are keyboard-reachable`,
        dimension: 'operable',
      });
    }
  }

  // Label coverage: < 0.20 is critical, 0.20–0.40 is serious, 0.40–0.70 is moderate
  const labelCoverage = getMetric(auditResults, 'aria', 'label_coverage_ratio');
  if (labelCoverage !== undefined) {
    if (labelCoverage < 0.20) {
      barriers.push({
        severity: 'critical',
        weight: 10,
        incidence: 1 - labelCoverage,
        source: 'aria.label_coverage_ratio',
        description: `Label coverage is ${(labelCoverage * 100).toFixed(0)}% — most interactive elements lack accessible names`,
        dimension: 'discoverable',
      });
    } else if (labelCoverage < 0.40) {
      barriers.push({
        severity: 'serious',
        weight: 7,
        incidence: 1 - labelCoverage,
        source: 'aria.label_coverage_ratio',
        description: `Label coverage is ${(labelCoverage * 100).toFixed(0)}% — many interactive elements lack accessible names`,
        dimension: 'discoverable',
      });
    } else if (labelCoverage < 0.70) {
      barriers.push({
        severity: 'moderate',
        weight: 3,
        incidence: 1 - labelCoverage,
        source: 'aria.label_coverage_ratio',
        description: `Label coverage is ${(labelCoverage * 100).toFixed(0)}% — some interactive elements lack accessible names`,
        dimension: 'discoverable',
      });
    }
  }

  // --- Serious barriers (weight 7) ---

  // Live region coverage = 0 (no announcements for dynamic content)
  const liveRegionCoverage = getMetric(auditResults, 'dynamic', 'live_region_coverage');
  if (liveRegionCoverage !== undefined && liveRegionCoverage === 0) {
    barriers.push({
      severity: 'serious',
      weight: 7,
      incidence: 1.0,
      source: 'dynamic.live_region_coverage',
      description: 'No ARIA live regions detected — dynamic content changes will not be announced to screen readers',
      dimension: 'completionFeedback',
    });
  }

  // --- Moderate barriers (weight 3) ---

  // Missing main landmark
  const hasMainLandmark = getMetric(auditResults, 'semantic', 'has_main_landmark');
  if (hasMainLandmark !== undefined && hasMainLandmark === 0) {
    barriers.push({
      severity: 'moderate',
      weight: 3,
      incidence: 1.0,
      source: 'semantic.has_main_landmark',
      description: 'Missing main landmark — screen reader users cannot jump to main content',
      dimension: 'navigationalComplexity',
    });
  }

  // Out-of-order tab stops
  const outOfOrderCount = getMetric(auditResults, 'keyboard', 'out_of_order_count');
  if (outOfOrderCount !== undefined && outOfOrderCount > 0) {
    barriers.push({
      severity: 'moderate',
      weight: 3,
      incidence: Math.min(outOfOrderCount / 10, 1.0),
      source: 'keyboard.out_of_order_count',
      description: `${outOfOrderCount} out-of-order tab stop(s) — keyboard navigation order is confusing`,
      dimension: 'operable',
    });
  }

  // Dialog score < 0.50
  const dialogScore = getMetric(auditResults, 'dynamic', 'dialog_score');
  if (dialogScore !== undefined && dialogScore < 0.50) {
    barriers.push({
      severity: 'moderate',
      weight: 3,
      incidence: 1 - dialogScore,
      source: 'dynamic.dialog_score',
      description: `Dialog accessibility score is ${(dialogScore * 100).toFixed(0)}% — dialogs may not be properly announced`,
      dimension: 'completionFeedback',
    });
  }

  // --- Minor barriers (weight 1) ---

  // Missing skip link
  const hasSkipLink = getMetric(auditResults, 'keyboard', 'has_skip_link');
  if (hasSkipLink !== undefined && hasSkipLink === 0) {
    barriers.push({
      severity: 'minor',
      weight: 1,
      incidence: 1.0,
      source: 'keyboard.has_skip_link',
      description: 'No skip link detected — keyboard users must tab through all navigation to reach main content',
      dimension: 'navigationalComplexity',
    });
  }

  // Heading hierarchy ratio < 1.0
  const headingHierarchyRatio = getMetric(auditResults, 'semantic', 'heading_hierarchy_ratio');
  if (headingHierarchyRatio !== undefined && headingHierarchyRatio < 1.0) {
    barriers.push({
      severity: 'minor',
      weight: 1,
      incidence: 1 - headingHierarchyRatio,
      source: 'semantic.heading_hierarchy_ratio',
      description: `Heading hierarchy has gaps (ratio: ${(headingHierarchyRatio * 100).toFixed(0)}%) — screen reader heading navigation is less effective`,
      dimension: 'navigationalComplexity',
    });
  }

  // Fieldset ratio < 0.50
  const fieldsetRatio = getMetric(auditResults, 'form', 'fieldset_ratio');
  if (fieldsetRatio !== undefined && fieldsetRatio < 0.50) {
    barriers.push({
      severity: 'minor',
      weight: 1,
      incidence: 1 - fieldsetRatio,
      source: 'form.fieldset_ratio',
      description: `Fieldset grouping ratio is ${(fieldsetRatio * 100).toFixed(0)}% — related form fields may lack proper grouping`,
      dimension: 'discoverable',
    });
  }

  return barriers;
}
