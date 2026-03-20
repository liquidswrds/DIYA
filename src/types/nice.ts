/**
 * NICE framework coverage types.
 * These types live in src/types/ (not src/nice/) so they are always available
 * even when the optional src/nice/ module is deleted.
 *
 * Uses TKS (Task, Knowledge, Skill) terminology per NIST SP 800-181 Rev 1.
 */

/**
 * Coverage status for a single TKS within a specific role.
 */
export interface TksCoverage {
  tksId: string;
  tksType: 'task' | 'knowledge' | 'skill';
  tksDescription: string;
  roleId: string;
  status: 'accessible' | 'inaccessible' | 'partial' | 'insufficient-data' | 'unmapped' | 'not-mappable' | 'blocked';
  score: number;            // 0-1, min-weighted rollup of task composites for this TKS
  taskCount: number;        // number of tasks mapped to this TKS
  averageConfidence: number; // average confidence of mapped tasks (0-1)
  navComplexity: number;    // average navigational complexity of mapped tasks (0-1)
  hasCriticalBarrier: boolean; // true if any mapped task has a critical barrier
  severityBreakdown: {      // aggregated barrier counts across mapped tasks
    critical: number;
    serious: number;
    moderate: number;
    minor: number;
  };
  blockingIssues: string[]; // aggregated from task scores
}

/**
 * Summary coverage for a single role.
 */
export interface RoleCoverage {
  roleId: string;
  roleTitle: string;
  totalTks: number;
  assessedTks: number;     // TKS items with at least one mapped task
  unmappedTks: number;     // TKS items with no mapped tasks (potentially mappable in future)
  notMappableTks: number;  // TKS items that cannot be assessed via this tool's UI
  accessibleTks: number;   // assessed TKS items with score >= threshold
  inaccessibleTks: number; // assessed TKS items with score < threshold
  partialTks: number;      // assessed TKS items with partial accessibility
  insufficientDataTks: number; // assessed TKS items with confidence < 0.5
  blockedTks: number;      // assessed TKS items with critical barrier in any mapped task
  coverageRatio: number;    // accessible / assessed (0-1)
  overallScore: number;     // average score of assessed TKS items
  assessmentCompleteness: number; // average confidence across assessed TKS items (0-1)
}

/**
 * High-level summary across all roles.
 */
export interface CoverageSummary {
  totalRoles: number;
  totalUniqueTks: number;
  totalAssessed: number;
  totalUnmapped: number;
  totalNotMappable: number;
  totalAccessible: number;
  totalInaccessible: number;
  totalPartial: number;
  totalInsufficientData: number; // count of insufficient-data TKS items
  totalBlocked: number;          // count of blocked TKS items (critical barrier)
  overallCoverageRatio: number;  // accessible / assessed across all roles
  averageTksScore: number;       // mean of all assessed TKS scores (primary metric)
  overallConfidence: number;     // average confidence across all assessed TKS items
  narrative: string;             // Human-readable claim
}

/**
 * Full coverage matrix result.
 */
export interface CoverageMatrix {
  tksCoverages: TksCoverage[];
  roleCoverages: RoleCoverage[];
  summary: CoverageSummary;
}
