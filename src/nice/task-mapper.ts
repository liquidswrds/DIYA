import { ConfigError } from '../types/errors';
import type { FullAuditReport } from '../reporting/json-report';
import type { PageScore, ScoredAuditResult } from '../scoring/scorer';
import { classifyBarriers } from './barrier-classifier';
import type { ClassifiedBarrier } from './barrier-classifier';
import * as fs from 'fs';

export interface TaskDefinition {
  id: string;
  name: string;
  description: string;
  page: string;
  steps: string[];
  targetElement: string;
  completionIndicator: string;
  tks: string[];
}

export interface UnmappableTksCategory {
  description: string;
  tks: string[];
}

export interface TasksData {
  source: string;
  tool: string;
  tasks: TaskDefinition[];
  unmappableTks?: {
    description: string;
    categories: Record<string, UnmappableTksCategory>;
  };
}

export interface TaskAccessibilityScore {
  taskId: string;
  taskName: string;
  discoverable: number;    // 0-1: can the target element be found in a11y tree?
  operable: number;        // 0-1: proportion of steps achievable via keyboard
  completionFeedback: number;  // 0-1: is task completion announced via ARIA live region?
  navigationalComplexity: number; // 0-1: how efficiently can a screen reader user navigate?
  composite: number;           // weighted average of available dimensions (weight redistribution)
  confidence: number;          // 0-1: fraction of weighted dimensions assessed (sum of available weights)
  hasCriticalBarrier: boolean; // true if any dimension was forced to 0 by a critical barrier
  severityBreakdown: {         // counts of classified barriers by severity tier
    critical: number;
    serious: number;
    moderate: number;
    minor: number;
  };
  assessedDimensions: string[];// e.g., ["discoverable"] or ["discoverable", "operable", "completionFeedback"]
  blockingIssues: string[];
}

/** Internal result from a dimension estimator, including availability signal. */
interface DimensionEstimate {
  score: number;
  issues: string[];
  available: boolean;  // false when required auditor was skipped/missing
}

// Weights for the scoring dimensions (US-015: includes navigationalComplexity)
const DIMENSION_WEIGHTS = {
  discoverable: 0.25,
  operable: 0.40,
  navigationalComplexity: 0.15,
  completionFeedback: 0.20,
} as const;

/**
 * Compute a severity-weighted dimension score from classified barriers.
 * WCAG 3.0 critical error override: if any barrier is critical, score = 0.
 * Otherwise: max(0, 1 - SUM(weight * incidence) / SUM(weight))
 */
function computeDimensionScore(barriers: ClassifiedBarrier[]): number {
  if (barriers.length === 0) return 1.0;
  if (barriers.some(b => b.severity === 'critical')) return 0;
  const weightedIncidence = barriers.reduce((sum, b) => sum + b.weight * b.incidence, 0);
  const totalWeight = barriers.reduce((sum, b) => sum + b.weight, 0);
  return Math.max(0, 1 - weightedIncidence / totalWeight);
}

const TASK_ID_PATTERN = /^TASK-\d{3}$/;

/**
 * Load and validate task definitions from a JSON file.
 */
export function loadTaskDefinitions(path: string): TaskDefinition[] {
  let raw: string;
  try {
    raw = fs.readFileSync(path, 'utf-8');
  } catch {
    throw new ConfigError(`Cannot read task definitions file: ${path}`, 'tasks-path');
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigError(`Invalid JSON in task definitions file: ${path}`, 'tasks-json');
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ConfigError('Task definitions file must be a JSON object', 'tasks-format');
  }

  const obj = data as Record<string, unknown>;

  if (!Array.isArray(obj.tasks)) {
    throw new ConfigError('Task definitions file must contain a "tasks" array', 'tasks');
  }

  const tasks: TaskDefinition[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < obj.tasks.length; i++) {
    const task = obj.tasks[i];
    if (typeof task !== 'object' || task === null || Array.isArray(task)) {
      throw new ConfigError(`Task at index ${i} must be an object`, `tasks[${i}]`);
    }

    const t = task as Record<string, unknown>;

    if (typeof t.id !== 'string' || t.id.length === 0) {
      throw new ConfigError(`Task at index ${i} must have a non-empty "id" string`, `tasks[${i}].id`);
    }

    if (!TASK_ID_PATTERN.test(t.id)) {
      throw new ConfigError(
        `Task id "${t.id}" does not match expected format TASK-000`,
        `tasks[${i}].id`,
      );
    }

    if (seenIds.has(t.id)) {
      throw new ConfigError(`Duplicate task id "${t.id}"`, `tasks[${i}].id`);
    }
    seenIds.add(t.id);

    if (typeof t.name !== 'string' || t.name.length === 0) {
      throw new ConfigError(`Task "${t.id}" must have a non-empty "name" string`, `tasks[${i}].name`);
    }

    if (typeof t.description !== 'string' || t.description.length === 0) {
      throw new ConfigError(`Task "${t.id}" must have a non-empty "description" string`, `tasks[${i}].description`);
    }

    if (typeof t.page !== 'string' || t.page.length === 0) {
      throw new ConfigError(`Task "${t.id}" must have a non-empty "page" string`, `tasks[${i}].page`);
    }

    if (!Array.isArray(t.steps) || t.steps.length === 0) {
      throw new ConfigError(`Task "${t.id}" must have a non-empty "steps" array`, `tasks[${i}].steps`);
    }

    for (let j = 0; j < t.steps.length; j++) {
      if (typeof t.steps[j] !== 'string' || (t.steps[j] as string).length === 0) {
        throw new ConfigError(
          `Step ${j} in task "${t.id}" must be a non-empty string`,
          `tasks[${i}].steps[${j}]`,
        );
      }
    }

    if (typeof t.targetElement !== 'string' || t.targetElement.length === 0) {
      throw new ConfigError(`Task "${t.id}" must have a non-empty "targetElement" string`, `tasks[${i}].targetElement`);
    }

    if (typeof t.completionIndicator !== 'string' || t.completionIndicator.length === 0) {
      throw new ConfigError(`Task "${t.id}" must have a non-empty "completionIndicator" string`, `tasks[${i}].completionIndicator`);
    }

    if (!Array.isArray(t.tks) || t.tks.length === 0) {
      throw new ConfigError(`Task "${t.id}" must have a non-empty "tks" array`, `tasks[${i}].tks`);
    }

    for (let j = 0; j < t.tks.length; j++) {
      if (typeof t.tks[j] !== 'string' || !/^[TKS]\d{4}$/.test(t.tks[j] as string)) {
        throw new ConfigError(
          `TKS "${t.tks[j]}" in task "${t.id}" does not match expected format [TKS]0000`,
          `tasks[${i}].tks[${j}]`,
        );
      }
    }

    tasks.push({
      id: t.id,
      name: t.name,
      description: t.description,
      page: t.page,
      steps: t.steps as string[],
      targetElement: t.targetElement,
      completionIndicator: t.completionIndicator,
      tks: t.tks as string[],
    });
  }

  return tasks;
}

/**
 * Load the flat set of unmappable TKS IDs from a task definitions file.
 * Returns an empty array if the file has no unmappableTks section.
 */
export function loadUnmappableTks(path: string): string[] {
  let raw: string;
  try {
    raw = fs.readFileSync(path, 'utf-8');
  } catch {
    return [];
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return [];
  }

  const obj = data as Record<string, unknown>;
  const section = obj.unmappableTks;
  if (typeof section !== 'object' || section === null || Array.isArray(section)) {
    return [];
  }

  const sectionObj = section as Record<string, unknown>;
  const categories = sectionObj.categories;
  if (typeof categories !== 'object' || categories === null || Array.isArray(categories)) {
    return [];
  }

  const ids = new Set<string>();
  for (const cat of Object.values(categories as Record<string, unknown>)) {
    if (typeof cat === 'object' && cat !== null && !Array.isArray(cat)) {
      const catObj = cat as Record<string, unknown>;
      if (Array.isArray(catObj.tks)) {
        for (const id of catObj.tks) {
          if (typeof id === 'string' && /^[TKS]\d{4}$/.test(id)) {
            ids.add(id);
          }
        }
      }
    }
  }

  return Array.from(ids).sort();
}

/**
 * Find the PageScore for a given task's page path.
 * Uses multi-strategy matching: stored pagePath, case-insensitive name,
 * compact matching (spaces/hyphens removed), and suffix matching.
 * Returns undefined if no matching page found.
 */
function findPageScore(report: FullAuditReport, pagePath: string): PageScore | undefined {
  const normalized = pagePath.replace(/^\//, '').toLowerCase();
  const compactPath = normalized.replace(/[\s\-_]/g, '');

  return report.pages.find(p => {
    // Direct match on stored path (if available)
    if (p.pagePath) {
      const storedNorm = p.pagePath.replace(/^\//, '').toLowerCase();
      if (storedNorm === normalized) return true;
    }

    // Case-insensitive name matching
    const nameLower = p.pageName.toLowerCase();
    if (nameLower === normalized) return true;

    // Compact matching: "SPI View" → "spiview" matches "/spiview" → "spiview"
    const compactName = nameLower.replace(/[\s\-_]/g, '');
    if (compactName === compactPath) return true;

    // Suffix matching (case-insensitive)
    if (nameLower.endsWith(normalized)) return true;

    return false;
  });
}

/**
 * Get a specific auditor's scored result from a PageScore.
 */
function getAuditorResult(page: PageScore, auditorName: string): ScoredAuditResult | undefined {
  return page.auditResults.find(r => r.auditorName === auditorName);
}

/**
 * Estimate discoverability (0-1) for a task using severity-weighted barrier scoring.
 * Score is derived from classified barriers in the 'discoverable' dimension.
 * Critical barriers force score to 0 (WCAG 3.0 critical error override).
 */
function estimateDiscoverable(page: PageScore, task: TaskDefinition, barriers: ClassifiedBarrier[]): DimensionEstimate {
  const ariaResult = getAuditorResult(page, 'aria');
  const semanticResult = getAuditorResult(page, 'semantic');

  if (!ariaResult && !semanticResult) {
    return {
      score: 0,
      issues: [`No ARIA or semantic audit data for page "${task.page}" — cannot assess discoverability of "${task.targetElement}"`],
      available: false,
    };
  }

  const dimensionBarriers = barriers.filter(b => b.dimension === 'discoverable');
  const score = computeDimensionScore(dimensionBarriers);
  const issues = dimensionBarriers.map(b => b.description);

  return { score, issues, available: true };
}

/**
 * Estimate operability (0-1) for a task using severity-weighted barrier scoring.
 * Score is derived from classified barriers in the 'operable' dimension.
 * Critical barriers force score to 0 (WCAG 3.0 critical error override).
 */
function estimateOperable(page: PageScore, task: TaskDefinition, barriers: ClassifiedBarrier[]): DimensionEstimate {
  const keyboardResult = getAuditorResult(page, 'keyboard');

  if (!keyboardResult || keyboardResult.skipped) {
    return {
      score: 0,
      issues: [`Keyboard auditor not available for page "${task.page}" — operability not assessed`],
      available: false,
    };
  }

  const dimensionBarriers = barriers.filter(b => b.dimension === 'operable');
  const score = computeDimensionScore(dimensionBarriers);
  const issues = dimensionBarriers.map(b => b.description);

  return { score, issues, available: true };
}

/** Keywords in completionIndicator that suggest a dynamic in-page update */
const DYNAMIC_UPDATE_KEYWORDS = [
  'update', 'display', 'visible', 'appear', 'show', 'render',
  'refresh', 'populate', 'change', 'filter', 'reorder', 'load',
];

/** Keywords that suggest the completion involves a dialog or modal */
const DIALOG_KEYWORDS = [
  'dialog', 'modal', 'confirmation', 'alert', 'prompt', 'popup', 'overlay',
];

/** Keywords that suggest the completion involves page navigation */
const NAVIGATION_KEYWORDS = [
  'redirect', 'navigate', 'page', 'login', 'sign in', 'logged in',
];

/**
 * Classify what type of completion feedback the task expects based on its
 * completionIndicator text. Returns weights for each feedback channel.
 */
function classifyCompletionType(indicator: string): {
  needsLiveRegion: number;
  needsDialog: number;
  isNavigation: number;
} {
  const lower = indicator.toLowerCase();

  const dynamicMatch = DYNAMIC_UPDATE_KEYWORDS.some(kw => lower.includes(kw));
  const dialogMatch = DIALOG_KEYWORDS.some(kw => lower.includes(kw));
  const navMatch = NAVIGATION_KEYWORDS.some(kw => lower.includes(kw));

  // If navigation is detected as the sole feedback, the page change itself is observable
  if (navMatch && !dynamicMatch && !dialogMatch) {
    return { needsLiveRegion: 0, needsDialog: 0, isNavigation: 1 };
  }

  // If dialog is the primary feedback mechanism, weight it heavily.
  // Dynamic keywords like "appears" may describe the dialog itself, not a separate update.
  if (dialogMatch) {
    return {
      needsLiveRegion: dynamicMatch && !dialogMatch ? 0.3 : 0,
      needsDialog: 1,
      isNavigation: navMatch ? 0.3 : 0,
    };
  }

  // Default: most completions involve dynamic in-page updates needing live regions
  return {
    needsLiveRegion: 1,
    needsDialog: 0,
    isNavigation: navMatch ? 0.3 : 0,
  };
}

/**
 * Estimate completion feedback (0-1) for a task using severity-weighted barrier scoring.
 * Navigation-based completions are inherently observable (score = 1.0).
 * For dynamic/dialog completions, score is derived from classified barriers
 * in the 'completionFeedback' dimension.
 */
function estimateCompletionFeedback(page: PageScore, task: TaskDefinition, barriers: ClassifiedBarrier[]): DimensionEstimate {
  const completionType = classifyCompletionType(task.completionIndicator);

  // Navigation-based completion is inherently observable (page change) — always available
  if (completionType.isNavigation === 1) {
    return { score: 1, issues: [], available: true };
  }

  const dynamicResult = getAuditorResult(page, 'dynamic');

  // If dynamic auditor was skipped or unavailable
  if (!dynamicResult || dynamicResult.skipped) {
    if (completionType.needsLiveRegion > 0 || completionType.needsDialog > 0) {
      return {
        score: 0,
        issues: [
          `Dynamic content auditor not available for page "${task.page}" — ` +
          `completion feedback not assessed for "${task.completionIndicator}"`,
        ],
        available: false,
      };
    }
    return { score: completionType.isNavigation, issues: [], available: true };
  }

  const dimensionBarriers = barriers.filter(b => b.dimension === 'completionFeedback');
  const score = computeDimensionScore(dimensionBarriers);
  const issues = dimensionBarriers.map(b => b.description);

  return { score, issues, available: true };
}

/**
 * Estimate navigational complexity (0-1) for a task.
 * Measures how efficiently a screen reader user can navigate to and within
 * the task's UI region, drawing on WebAIM survey findings.
 *
 * Sub-signals:
 *   heading    (0.30): min(heading_count / 3, 1) * heading_hierarchy_ratio
 *   landmark   (0.30): has_main * 0.5 + has_nav * 0.3 + has_banner * 0.2
 *   tab_depth  (0.25): 1 - min(log2(interactive_count) / 8, 0.6) [+0.15 skip link]
 *   mode_switch(0.15): max(0, 1 - max(0, steps - 4) * 0.15)
 */
function estimateNavigationalComplexity(page: PageScore, task: TaskDefinition): DimensionEstimate {
  const semanticResult = getAuditorResult(page, 'semantic');

  if (!semanticResult || semanticResult.skipped) {
    return {
      score: 0,
      issues: [
        `Semantic auditor not available for page "${task.page}" — navigational complexity not assessed`,
      ],
      available: false,
    };
  }

  const headingCount = semanticResult.metrics.heading_count ?? 0;
  const headingHierarchyRatio = semanticResult.metrics.heading_hierarchy_ratio ?? 0;
  const hasMain = semanticResult.metrics.has_main_landmark ?? 0;
  const hasNav = semanticResult.metrics.has_nav_landmark ?? 0;
  const hasBanner = semanticResult.metrics.has_banner_landmark ?? 0;

  const keyboardResult = getAuditorResult(page, 'keyboard');
  const ariaResult = getAuditorResult(page, 'aria');

  const interactiveCount = ariaResult?.metrics.interactive_element_count ?? 0;
  const hasSkipLink = (keyboardResult && !keyboardResult.skipped)
    ? (keyboardResult.metrics.has_skip_link ?? 0)
    : 0;

  // Sub-signal 1: Heading availability (weight 0.30)
  const headingSignal = Math.min(headingCount / 3, 1) * headingHierarchyRatio;

  // Sub-signal 2: Landmark structure (weight 0.30)
  const landmarkSignal = hasMain * 0.5 + hasNav * 0.3 + hasBanner * 0.2;

  // Sub-signal 3: Tab order depth (weight 0.25)
  const log2Count = interactiveCount > 0 ? Math.log2(interactiveCount) : 0;
  let tabDepthSignal = 1 - Math.min(log2Count / 8, 0.6);
  if (hasSkipLink > 0) {
    tabDepthSignal = Math.min(tabDepthSignal + 0.15, 1.0);
  }

  // Sub-signal 4: Mode switches (weight 0.15)
  const stepCount = task.steps.length;
  const modeSwitchSignal = Math.max(0, 1 - Math.max(0, stepCount - 4) * 0.15);

  const score =
    0.30 * headingSignal +
    0.30 * landmarkSignal +
    0.25 * tabDepthSignal +
    0.15 * modeSwitchSignal;

  const issues: string[] = [];
  if (headingCount === 0) {
    issues.push('No headings found — screen reader heading navigation unavailable');
  }
  if (hasMain === 0) {
    issues.push('Missing main landmark — cannot jump to primary content region');
  }

  return { score: Math.max(0, Math.min(1, score)), issues, available: true };
}

/**
 * Score a single task's accessibility using existing audit report data.
 */
export function scoreTask(
  task: TaskDefinition,
  report: FullAuditReport
): TaskAccessibilityScore {
  const page = findPageScore(report, task.page);

  if (!page) {
    // No audit data for this task's page
    return {
      taskId: task.id,
      taskName: task.name,
      discoverable: 0,
      operable: 0,
      completionFeedback: 0,
      navigationalComplexity: 0,
      composite: 0,
      confidence: 0,
      hasCriticalBarrier: false,
      severityBreakdown: { critical: 0, serious: 0, moderate: 0, minor: 0 },
      assessedDimensions: [],
      blockingIssues: [`No audit data available for page "${task.page}"`],
    };
  }

  const barriers = classifyBarriers(page.auditResults);

  const disc = estimateDiscoverable(page, task, barriers);
  const oper = estimateOperable(page, task, barriers);
  const fb = estimateCompletionFeedback(page, task, barriers);
  const nav = estimateNavigationalComplexity(page, task);

  const allIssues: string[] = [...disc.issues, ...oper.issues, ...fb.issues, ...nav.issues];

  // Weight redistribution: only include available dimensions in composite.
  // Same pattern as page-level scorer in scorer.ts (lines 130-156).
  let totalWeight = 0;
  let weightedSum = 0;
  const assessedDimensions: string[] = [];

  if (disc.available) {
    totalWeight += DIMENSION_WEIGHTS.discoverable;
    weightedSum += DIMENSION_WEIGHTS.discoverable * disc.score;
    assessedDimensions.push('discoverable');
  } else {
    allIssues.push('Discoverability dimension not assessed — no ARIA/semantic audit data');
  }

  if (oper.available) {
    totalWeight += DIMENSION_WEIGHTS.operable;
    weightedSum += DIMENSION_WEIGHTS.operable * oper.score;
    assessedDimensions.push('operable');
  } else {
    allIssues.push('Operability dimension not assessed — keyboard auditor was skipped');
  }

  if (nav.available) {
    totalWeight += DIMENSION_WEIGHTS.navigationalComplexity;
    weightedSum += DIMENSION_WEIGHTS.navigationalComplexity * nav.score;
    assessedDimensions.push('navigationalComplexity');
  } else {
    allIssues.push('Navigational complexity dimension not assessed — semantic auditor was skipped');
  }

  if (fb.available) {
    totalWeight += DIMENSION_WEIGHTS.completionFeedback;
    weightedSum += DIMENSION_WEIGHTS.completionFeedback * fb.score;
    assessedDimensions.push('completionFeedback');
  } else {
    allIssues.push('Completion feedback dimension not assessed — dynamic auditor was skipped');
  }

  const composite = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const confidence = totalWeight; // 0-1: sum of weights of assessed dimensions

  // hasCriticalBarrier: true if any classified barrier has severity "critical"
  const hasCriticalBarrier = barriers.some(b => b.severity === 'critical');

  // Count barriers by severity tier
  const severityBreakdown = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const b of barriers) {
    severityBreakdown[b.severity]++;
  }

  return {
    taskId: task.id,
    taskName: task.name,
    discoverable: disc.score,
    operable: oper.score,
    completionFeedback: fb.score,
    navigationalComplexity: nav.score,
    composite: Math.max(0, Math.min(1, composite)),
    confidence,
    hasCriticalBarrier,
    severityBreakdown,
    assessedDimensions,
    blockingIssues: allIssues,
  };
}

/**
 * Score all tasks against an audit report.
 */
export function scoreAllTasks(
  tasks: TaskDefinition[],
  report: FullAuditReport
): TaskAccessibilityScore[] {
  return tasks.map(task => scoreTask(task, report));
}

/**
 * Get tasks associated with a specific TKS ID.
 */
export function getTasksForTks(
  tasks: TaskDefinition[],
  tksId: string
): TaskDefinition[] {
  return tasks.filter(t => t.tks.includes(tksId));
}

/**
 * Get all unique TKS IDs referenced across all tasks.
 */
export function getMappedTksIds(tasks: TaskDefinition[]): string[] {
  const ids = new Set<string>();
  for (const task of tasks) {
    for (const item of task.tks) {
      ids.add(item);
    }
  }
  return Array.from(ids).sort();
}
