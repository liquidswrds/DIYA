import type { AuditResult, AuditIssue } from '../types/audit';

export interface ScoredAuditResult extends AuditResult {
  score: number;     // 0.0 to 1.0
}

export interface PageScore {
  pageName: string;
  pagePath?: string;    // URL path from tool profile (e.g., "/sessions")
  auditResults: ScoredAuditResult[];
  compositeScore: number;
}

// Weights for composite page score — keyboard has highest weight (0.25)
// because unreachable elements can't be compensated by other features.
const AUDITOR_WEIGHTS: Record<string, number> = {
  'wcag-baseline': 0.15,
  'aria': 0.10,
  'semantic': 0.15,
  'keyboard': 0.25,
  'form': 0.10,
  'dynamic': 0.05,
  'interaction-cost': 0.05,
  'screen-reader': 0.15,
};

/**
 * Clamp a number to [0, 1].
 */
function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Compute a score for a single AuditResult based on its auditor-specific metrics.
 * This is the ONE place where auditor-specific metric logic is allowed.
 */
export function scoreAuditResult(result: AuditResult): ScoredAuditResult {
  // Skipped auditors get score 0 and are excluded from composite
  if (result.skipped) {
    return { ...result, score: 0 };
  }

  const m = result.metrics;
  let score: number;

  switch (result.auditorName) {
    case 'wcag-baseline':
      // score = 1 - violation_rate
      score = clamp01(1 - (m.violation_rate ?? 1));
      break;

    case 'aria':
      // label_coverage_ratio * 0.5
      // + (1 - min(hidden_focusable_count, 5)/5) * 0.3
      // + (1 - min(misused_role_count, 5)/5) * 0.2
      score = clamp01(
        (m.label_coverage_ratio ?? 0) * 0.5 +
        (1 - Math.min(m.hidden_focusable_count ?? 0, 5) / 5) * 0.3 +
        (1 - Math.min(m.misused_role_count ?? 0, 5) / 5) * 0.2
      );
      break;

    case 'semantic':
      // heading_hierarchy_ratio * 0.3
      // + has_main_landmark * 0.3
      // + has_nav_landmark * 0.2
      // + has_banner_landmark * 0.2
      score = clamp01(
        (m.heading_hierarchy_ratio ?? 0) * 0.3 +
        (m.has_main_landmark ?? 0) * 0.3 +
        (m.has_nav_landmark ?? 0) * 0.2 +
        (m.has_banner_landmark ?? 0) * 0.2
      );
      break;

    case 'keyboard':
      // reachability_ratio * 0.6
      // + (1 - min(focus_trap_count, 3)/3) * 0.3
      // + has_skip_link * 0.1
      score = clamp01(
        (m.reachability_ratio ?? 0) * 0.6 +
        (1 - Math.min(m.focus_trap_count ?? 0, 3) / 3) * 0.3 +
        (m.has_skip_link ?? 0) * 0.1
      );
      break;

    case 'form':
      // label_association_ratio * 0.6
      // + required_indication_ratio * 0.2
      // + fieldset_ratio * 0.2
      score = clamp01(
        (m.label_association_ratio ?? 0) * 0.6 +
        (m.required_indication_ratio ?? 0) * 0.2 +
        (m.fieldset_ratio ?? 0) * 0.2
      );
      break;

    case 'dynamic':
      // live_region_coverage * 0.5 + dialog_score * 0.5
      score = clamp01(
        (m.live_region_coverage ?? 0) * 0.5 +
        (m.dialog_score ?? 0) * 0.5
      );
      break;

    case 'interaction-cost':
      // information_density (already 0-1)
      score = clamp01(m.information_density ?? 0);
      break;

    case 'screen-reader':
      // Pre-computed score from the auditor (see screen-reader-auditor.ts)
      score = clamp01(m.screen_reader_score ?? 0);
      break;

    default:
      // Unknown auditor: score based on issue count.
      // Fewer issues = higher score. Cap at 20 issues for normalization.
      score = clamp01(1 - Math.min(result.issues.length, 20) / 20);
      break;
  }

  return { ...result, score };
}

/**
 * Score all audit results for a page and compute the weighted composite score.
 * Missing auditors have their weight redistributed proportionally to present auditors.
 */
export function scorePageResults(
  pageName: string,
  results: AuditResult[],
  pagePath?: string,
): PageScore {
  const scoredResults = results.map(scoreAuditResult);

  // Compute composite: weighted average with weight redistribution for missing auditors.
  let totalWeight = 0;
  let weightedSum = 0;

  for (const scored of scoredResults) {
    // Skipped auditors don't participate in composite scoring
    if (scored.skipped) continue;

    const weight = AUDITOR_WEIGHTS[scored.auditorName];
    if (weight !== undefined) {
      totalWeight += weight;
      weightedSum += weight * scored.score;
    }
    // Unknown auditors are scored but don't participate in composite
    // (they have no defined weight).
  }

  // Redistribute: divide by actual weight sum instead of 1.0
  // If no known auditors are present, fall back to simple average.
  let compositeScore: number;
  if (totalWeight > 0) {
    compositeScore = weightedSum / totalWeight;
  } else if (scoredResults.length > 0) {
    compositeScore = scoredResults.reduce((sum, r) => sum + r.score, 0) / scoredResults.length;
  } else {
    compositeScore = 0;
  }

  return {
    pageName,
    ...(pagePath !== undefined ? { pagePath } : {}),
    auditResults: scoredResults,
    compositeScore: clamp01(compositeScore),
  };
}
