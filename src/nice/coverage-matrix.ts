import type { NiceRole, NiceTks } from './nice-framework';
import type { TaskDefinition, TaskAccessibilityScore } from './task-mapper';

// Re-export coverage types from src/types/nice.ts (the canonical location).
// This allows consumers to import from either location.
export type { TksCoverage, RoleCoverage, CoverageMatrix, CoverageSummary } from '../types/nice';
import type { TksCoverage, RoleCoverage, CoverageMatrix, CoverageSummary } from '../types/nice';

/** Threshold for considering a TKS "accessible" (score >= this value) */
const ACCESSIBLE_THRESHOLD = 0.7;

/** Threshold for "partial" accessibility (score >= this and < ACCESSIBLE_THRESHOLD) */
const PARTIAL_THRESHOLD = 0.3;

/** Confidence below this threshold marks a TKS as "insufficient-data" */
const CONFIDENCE_THRESHOLD = 0.5;

/**
 * Build the coverage matrix by aggregating task accessibility scores
 * into TKS-level and role-level coverage.
 */
export function buildCoverageMatrix(
  roles: NiceRole[],
  tasks: TaskDefinition[],
  taskScores: TaskAccessibilityScore[],
  options?: { skipInteractive?: boolean; unmappableTks?: string[] },
): CoverageMatrix {
  // Build a lookup: taskId → TaskAccessibilityScore
  const scoreMap = new Map<string, TaskAccessibilityScore>();
  for (const ts of taskScores) {
    scoreMap.set(ts.taskId, ts);
  }

  // Build a lookup: tksId → TaskDefinition[]
  const tksToTasks = new Map<string, TaskDefinition[]>();
  for (const task of tasks) {
    for (const tksId of task.tks) {
      const existing = tksToTasks.get(tksId) || [];
      existing.push(task);
      tksToTasks.set(tksId, existing);
    }
  }

  // Build set of unmappable TKS IDs for O(1) lookup
  const unmappableSet = new Set(options?.unmappableTks ?? []);

  const tksCoverages: TksCoverage[] = [];
  const roleCoverages: RoleCoverage[] = [];

  for (const role of roles) {
    let assessedCount = 0;
    let unmappedCount = 0;
    let notMappableCount = 0;
    let accessibleCount = 0;
    let inaccessibleCount = 0;
    let partialCount = 0;
    let insufficientDataCount = 0;
    let blockedCount = 0;
    let scoreSum = 0;
    let confidenceSum = 0;

    for (const item of role.tks) {
      const coverage = computeTksCoverage(item, role.id, tksToTasks, scoreMap, unmappableSet);
      tksCoverages.push(coverage);

      if (coverage.status === 'not-mappable') {
        notMappableCount++;
      } else if (coverage.status === 'unmapped') {
        unmappedCount++;
      } else {
        assessedCount++;
        scoreSum += coverage.score;
        confidenceSum += coverage.averageConfidence;

        if (coverage.status === 'blocked') {
          blockedCount++;
        } else if (coverage.status === 'accessible') {
          accessibleCount++;
        } else if (coverage.status === 'partial') {
          partialCount++;
        } else if (coverage.status === 'insufficient-data') {
          insufficientDataCount++;
        } else {
          inaccessibleCount++;
        }
      }
    }

    const coverageRatio = assessedCount > 0 ? accessibleCount / assessedCount : 0;
    const overallScore = assessedCount > 0 ? scoreSum / assessedCount : 0;
    const assessmentCompleteness = assessedCount > 0 ? confidenceSum / assessedCount : 0;

    roleCoverages.push({
      roleId: role.id,
      roleTitle: role.title,
      totalTks: role.tks.length,
      assessedTks: assessedCount,
      unmappedTks: unmappedCount,
      notMappableTks: notMappableCount,
      accessibleTks: accessibleCount,
      inaccessibleTks: inaccessibleCount,
      partialTks: partialCount,
      insufficientDataTks: insufficientDataCount,
      blockedTks: blockedCount,
      coverageRatio,
      overallScore,
      assessmentCompleteness,
    });
  }

  const summary = buildSummary(roleCoverages, tksCoverages, options?.skipInteractive ?? false);

  return { tksCoverages, roleCoverages, summary };
}

/**
 * Compute coverage for a single TKS within a role.
 */
function computeTksCoverage(
  item: NiceTks,
  roleId: string,
  tksToTasks: Map<string, TaskDefinition[]>,
  scoreMap: Map<string, TaskAccessibilityScore>,
  unmappableSet: Set<string>,
): TksCoverage {
  const mappedTasks = tksToTasks.get(item.id) || [];

  if (mappedTasks.length === 0) {
    // Distinguish between "not yet mapped" and "cannot be mapped"
    const status = unmappableSet.has(item.id) ? 'not-mappable' : 'unmapped';
    return {
      tksId: item.id,
      tksType: item.type,
      tksDescription: item.description,
      roleId,
      status,
      score: 0,
      taskCount: 0,
      averageConfidence: 0,
      navComplexity: 0,
      hasCriticalBarrier: false,
      severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 },
      blockingIssues: [],
    };
  }

  // Compute min-weighted TKS rollup score and check for critical barriers
  const composites: number[] = [];
  let confidenceSum = 0;
  let navComplexitySum = 0;
  let scoredCount = 0;
  let anyCriticalBarrier = false;
  const aggSeverity = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  const allIssues: string[] = [];

  for (const task of mappedTasks) {
    const taskScore = scoreMap.get(task.id);
    if (taskScore) {
      composites.push(taskScore.composite);
      confidenceSum += taskScore.confidence;
      navComplexitySum += taskScore.navigationalComplexity;
      scoredCount++;
      if (taskScore.hasCriticalBarrier) {
        anyCriticalBarrier = true;
      }
      if (taskScore.severityBreakdown) {
        aggSeverity.critical += taskScore.severityBreakdown.critical;
        aggSeverity.serious += taskScore.severityBreakdown.serious;
        aggSeverity.moderate += taskScore.severityBreakdown.moderate;
        aggSeverity.minor += taskScore.severityBreakdown.minor;
      }
      allIssues.push(...taskScore.blockingIssues);
    }
  }

  // Min-weighted rollup: weakest task gets 2x weight
  // tks_score = (min_score * 2 + sum_others) / (N + 1)
  let tksScore = 0;
  if (composites.length > 0) {
    const minScore = Math.min(...composites);
    const sumOthers = composites.reduce((s, c) => s + c, 0) - minScore;
    tksScore = (minScore * 2 + sumOthers) / (composites.length + 1);
  }
  const averageConfidence = scoredCount > 0 ? confidenceSum / scoredCount : 0;

  // Classify status: blocked takes highest precedence, then confidence, then score thresholds
  let status: TksCoverage['status'];
  if (anyCriticalBarrier) {
    status = 'blocked';
  } else if (averageConfidence < CONFIDENCE_THRESHOLD) {
    status = 'insufficient-data';
  } else if (tksScore >= ACCESSIBLE_THRESHOLD) {
    status = 'accessible';
  } else if (tksScore >= PARTIAL_THRESHOLD) {
    status = 'partial';
  } else {
    status = 'inaccessible';
  }

  // Deduplicate blocking issues
  const uniqueIssues = Array.from(new Set(allIssues));

  return {
    tksId: item.id,
    tksType: item.type,
    tksDescription: item.description,
    roleId,
    status,
    score: tksScore,
    taskCount: mappedTasks.length,
    averageConfidence,
    navComplexity: scoredCount > 0 ? navComplexitySum / scoredCount : 0,
    hasCriticalBarrier: anyCriticalBarrier,
    severityBreakdown: aggSeverity,
    blockingIssues: uniqueIssues,
  };
}

/**
 * Build the high-level summary across all roles.
 */
function buildSummary(
  roleCoverages: RoleCoverage[],
  tksCoverages: TksCoverage[],
  skipInteractive: boolean,
): CoverageSummary {
  // Count unique TKS items across all roles (same TKS in different roles counted once)
  const uniqueTksIds = new Set<string>();
  for (const kc of tksCoverages) {
    uniqueTksIds.add(kc.tksId);
  }

  const totalAssessed = roleCoverages.reduce((s, r) => s + r.assessedTks, 0);
  const totalUnmapped = roleCoverages.reduce((s, r) => s + r.unmappedTks, 0);
  const totalNotMappable = roleCoverages.reduce((s, r) => s + r.notMappableTks, 0);
  const totalAccessible = roleCoverages.reduce((s, r) => s + r.accessibleTks, 0);
  const totalInaccessible = roleCoverages.reduce((s, r) => s + r.inaccessibleTks, 0);
  const totalPartial = roleCoverages.reduce((s, r) => s + r.partialTks, 0);
  const totalInsufficientData = roleCoverages.reduce((s, r) => s + r.insufficientDataTks, 0);
  const totalBlocked = roleCoverages.reduce((s, r) => s + r.blockedTks, 0);
  const overallCoverageRatio = totalAssessed > 0 ? totalAccessible / totalAssessed : 0;

  // Compute average TKS score and confidence across all assessed (non-unmapped, non-not-mappable) TKS coverages
  const assessedTks = tksCoverages.filter(kc => kc.status !== 'unmapped' && kc.status !== 'not-mappable');
  const averageTksScore = assessedTks.length > 0
    ? assessedTks.reduce((s, kc) => s + kc.score, 0) / assessedTks.length
    : 0;
  const overallConfidence = assessedTks.length > 0
    ? assessedTks.reduce((s, kc) => s + kc.averageConfidence, 0) / assessedTks.length
    : 0;

  const narrative = generateNarrative(roleCoverages, overallConfidence, skipInteractive);

  return {
    totalRoles: roleCoverages.length,
    totalUniqueTks: uniqueTksIds.size,
    totalAssessed,
    totalUnmapped,
    totalNotMappable,
    totalAccessible,
    totalInaccessible,
    totalPartial,
    totalInsufficientData,
    totalBlocked,
    overallCoverageRatio,
    averageTksScore,
    overallConfidence,
    narrative,
  };
}

/**
 * Generate a human-readable narrative claim about role coverage.
 */
function generateNarrative(
  roleCoverages: RoleCoverage[],
  overallConfidence: number,
  skipInteractive: boolean,
): string {
  if (roleCoverages.length === 0) {
    return 'No NICE roles were evaluated.';
  }

  const parts: string[] = [];

  for (const role of roleCoverages) {
    const avgScorePct = role.assessedTks > 0
      ? (role.overallScore * 100).toFixed(0)
      : '0';
    const blockedPct = role.assessedTks > 0
      ? ((role.inaccessibleTks / role.assessedTks) * 100).toFixed(0)
      : '0';
    const insufficientPct = role.assessedTks > 0
      ? ((role.insufficientDataTks / role.assessedTks) * 100).toFixed(0)
      : '0';

    let roleLine =
      `A blind ${role.roleTitle} has an average TKS accessibility score of ${avgScorePct}% ` +
      `(${role.assessedTks} assessed, ${role.notMappableTks} not mappable, ${role.unmappedTks} unmapped of ${role.totalTks} total).`;

    if (role.insufficientDataTks > 0) {
      roleLine += ` ${insufficientPct}% of assessed TKS items have insufficient data for reliable classification.`;
    }
    if (Number(blockedPct) > 0) {
      roleLine += ` ${blockedPct}% are blocked by confirmed inaccessible UI elements.`;
    }

    parts.push(roleLine);
  }

  // Add confidence disclaimer when overall confidence is low
  if (overallConfidence < CONFIDENCE_THRESHOLD) {
    if (skipInteractive) {
      parts.push(
        'Assessment based on partial data (keyboard and dynamic content auditors were not run). ' +
        'Scores reflect discoverability only. Run without --skip-interactive for complete assessment.'
      );
    } else {
      parts.push(
        'Assessment data is incomplete for some TKS items. Check blocking issues for details.'
      );
    }
  }

  return parts.join(' ');
}

/**
 * Generate CSV rows for the coverage matrix.
 * Returns CSV string with header: role_id, role_title, tks_id, tks_type, tks_description, status, score,
 * nav_complexity, has_critical_barrier, task_count, severity_breakdown, blocking_issues
 */
export function generateCoverageCsv(matrix: CoverageMatrix): string {
  const header = 'role_id,role_title,tks_id,tks_type,tks_description,status,score,nav_complexity,has_critical_barrier,task_count,severity_breakdown,blocking_issues';
  const rows = [header];

  for (const kc of matrix.tksCoverages) {
    const roleCoverage = matrix.roleCoverages.find(r => r.roleId === kc.roleId);
    const roleTitle = roleCoverage ? escapeCsvField(roleCoverage.roleTitle) : '';
    const sb = kc.severityBreakdown;
    const severityStr = `critical:${sb.critical} serious:${sb.serious} moderate:${sb.moderate} minor:${sb.minor}`;
    rows.push([
      escapeCsvField(kc.roleId),
      roleTitle,
      escapeCsvField(kc.tksId),
      escapeCsvField(kc.tksType),
      escapeCsvField(kc.tksDescription),
      escapeCsvField(kc.status),
      kc.score.toFixed(2),
      kc.navComplexity.toFixed(2),
      String(kc.hasCriticalBarrier),
      String(kc.taskCount),
      escapeCsvField(severityStr),
      escapeCsvField(kc.blockingIssues.join('; ')),
    ].join(','));
  }

  return rows.join('\n') + '\n';
}

/**
 * Escape a CSV field per RFC 4180.
 */
function escapeCsvField(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return '"' + value.replace(/"/g, '""') + '"';
  }
  return value;
}
