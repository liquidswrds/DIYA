import type { Auditor, AuditResult, AuditIssue } from '../types/audit';
import {
  linearize,
  VirtualCursor,
  ScreenReaderNavigator,
  isUnlabeled,
} from '../screen-reader';
import type { LinearNode } from '../screen-reader';

/** Interactive roles that should have accessible names. */
const INTERACTIVE_ROLES = new Set([
  'link', 'button', 'textbox', 'checkbox', 'radio', 'combobox',
  'menuitem', 'tab', 'switch', 'slider', 'spinbutton', 'searchbox',
]);

/** Landmark roles (always landmarks). */
const ALWAYS_LANDMARK_ROLES = new Set([
  'navigation', 'main', 'banner', 'contentinfo', 'complementary', 'search',
]);

/** Landmark roles that require a name. */
const NAMED_LANDMARK_ROLES = new Set(['form', 'region']);

/** Max unlabeled interactive issues to report (prevents report bloat). */
const MAX_UNLABELED_ISSUES = 20;

/** Check if a node is a landmark. */
function isLandmark(node: LinearNode): boolean {
  if (ALWAYS_LANDMARK_ROLES.has(node.role)) return true;
  if (NAMED_LANDMARK_ROLES.has(node.role) && node.name) return true;
  return false;
}

/**
 * Compute heading structure score (0-1).
 * 1.0 = has H1 + no heading level skips.
 * 0.0 = no headings.
 */
function computeHeadingStructureScore(headings: LinearNode[]): { score: number; skipCount: number; hasH1: boolean } {
  if (headings.length === 0) {
    return { score: 0, skipCount: 0, hasH1: false };
  }

  const hasH1 = headings.some((h) => h.level === 1);
  let skipCount = 0;

  for (let i = 1; i < headings.length; i++) {
    const prevLevel = headings[i - 1].level ?? 2;
    const currLevel = headings[i].level ?? 2;
    // A skip is when we go deeper by more than 1 level (e.g., H1→H3 or H2→H5)
    if (currLevel > prevLevel + 1) {
      skipCount++;
    }
  }

  // Score: start at 1.0, penalize for missing H1 and skips
  let score = 1.0;
  if (!hasH1) score -= 0.3;
  // Each skip penalizes proportionally
  if (headings.length > 1) {
    const skipRatio = skipCount / (headings.length - 1);
    score -= skipRatio * 0.7;
  }

  return { score: Math.max(0, Math.min(1, score)), skipCount, hasH1 };
}

/**
 * Compute the ratio of linearized nodes that are descendants of a landmark.
 * Uses the depth/parentRole heuristic: a node is "inside" a landmark if
 * any ancestor in the linearized order was a landmark at a lesser depth.
 */
function computeLandmarkCoverageRatio(nodes: LinearNode[]): number {
  if (nodes.length === 0) return 0;

  // Track active landmark depths — a node is covered if there's an active
  // landmark at a lesser depth.
  const landmarkDepthStack: number[] = [];
  let coveredCount = 0;

  for (const node of nodes) {
    // Pop landmarks that are no longer ancestors (their depth >= current node depth)
    while (landmarkDepthStack.length > 0 && landmarkDepthStack[landmarkDepthStack.length - 1] >= node.depth) {
      landmarkDepthStack.pop();
    }

    if (isLandmark(node)) {
      landmarkDepthStack.push(node.depth);
      coveredCount++; // Landmarks themselves are covered
    } else if (landmarkDepthStack.length > 0) {
      coveredCount++;
    }
  }

  return coveredCount / nodes.length;
}

/**
 * Screen reader auditor — simulates screen reader navigation patterns
 * on the CDP accessibility tree and produces metrics/issues reflecting
 * real-world screen reader usability.
 *
 * Non-interactive: operates only on the accessibility tree, no page interaction.
 */
export const screenReaderAuditor: Auditor = async (context) => {
  try {
    const tree = context.accessibilityTree;
    const nodes = linearize(tree);
    const issues: AuditIssue[] = [];

    // Empty tree — minimal result
    if (nodes.length === 0) {
      return {
        auditorName: 'screen-reader',
        metrics: {
          heading_nav_count: 0,
          heading_skip_count: 0,
          heading_structure_score: 0,
          landmark_count: 0,
          landmark_coverage_ratio: 0,
          unlabeled_interactive_count: 0,
          unlabeled_interactive_ratio: 0,
          announcement_quality_score: 0,
          reading_order_node_count: 0,
        },
        issues: [],
      };
    }

    const cursor = new VirtualCursor(nodes);
    const navigator = new ScreenReaderNavigator(cursor, nodes);

    // --- Heading analysis ---
    const headings = navigator.getHeadingList();
    const { score: headingStructureScore, skipCount: headingSkipCount, hasH1 } =
      computeHeadingStructureScore(headings);

    // --- Landmark analysis ---
    const landmarks = navigator.getLandmarkList();
    const landmarkCount = landmarks.length;
    const landmarkCoverageRatio = computeLandmarkCoverageRatio(nodes);

    // --- Unlabeled interactive elements ---
    const interactiveNodes = nodes.filter((n) => INTERACTIVE_ROLES.has(n.role));
    const totalInteractive = interactiveNodes.length;
    const unlabeledNodes = interactiveNodes.filter(isUnlabeled);
    const unlabeledInteractiveCount = unlabeledNodes.length;
    const unlabeledInteractiveRatio = totalInteractive > 0
      ? unlabeledInteractiveCount / totalInteractive
      : 0;
    const announcementQualityScore = 1 - unlabeledInteractiveRatio;

    // --- Metrics ---
    const metrics: Record<string, number> = {
      heading_nav_count: headings.length,
      heading_skip_count: headingSkipCount,
      heading_structure_score: headingStructureScore,
      landmark_count: landmarkCount,
      landmark_coverage_ratio: landmarkCoverageRatio,
      unlabeled_interactive_count: unlabeledInteractiveCount,
      unlabeled_interactive_ratio: unlabeledInteractiveRatio,
      announcement_quality_score: announcementQualityScore,
      reading_order_node_count: nodes.length,
    };

    // --- Issue generation ---

    // Critical: unlabeled interactive elements (up to MAX_UNLABELED_ISSUES)
    for (let i = 0; i < Math.min(unlabeledNodes.length, MAX_UNLABELED_ISSUES); i++) {
      const node = unlabeledNodes[i];
      issues.push({
        severity: 'critical',
        element: `${node.role}${node.description ? ` (${node.description})` : ''}`,
        description: `Interactive ${node.role} element has no accessible name — screen reader users cannot identify this control`,
        wcagCriteria: '4.1.2',
        recommendation: `Add an accessible name via aria-label, aria-labelledby, or visible text content for this ${node.role}.`,
      });
    }

    // Major: heading level skips
    for (let i = 1; i < headings.length; i++) {
      const prevLevel = headings[i - 1].level ?? 2;
      const currLevel = headings[i].level ?? 2;
      if (currLevel > prevLevel + 1) {
        issues.push({
          severity: 'major',
          element: `heading level ${currLevel} "${headings[i].name || '(unnamed)'}"`,
          description: `Heading skips from level ${prevLevel} to level ${currLevel} — screen reader heading navigation becomes unreliable`,
          wcagCriteria: '1.3.1',
          recommendation: `Use sequential heading levels (H${prevLevel} → H${prevLevel + 1}) to maintain a navigable document outline.`,
        });
      }
    }

    // Major: no H1 heading
    if (!hasH1 && headings.length > 0) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: 'Page has no H1 heading — screen reader users expect a top-level heading to identify the page',
        wcagCriteria: '1.3.1',
        recommendation: 'Add an H1 heading at the top of the main content area.',
      });
    }

    // Major: no H1 when there are no headings at all (different case)
    if (headings.length === 0) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: 'Page has no headings — screen reader heading navigation (H key) finds nothing',
        wcagCriteria: '1.3.1',
        recommendation: 'Add heading elements (H1-H6) to create a navigable document structure.',
      });
    }

    // Major: no landmarks
    const hasMain = landmarks.some((l) => l.role === 'main');
    const hasNav = landmarks.some((l) => l.role === 'navigation');
    const hasBanner = landmarks.some((l) => l.role === 'banner');
    if (!hasMain && !hasNav && !hasBanner && landmarkCount === 0) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: 'Page has no landmarks (no main, navigation, or banner) — screen reader landmark navigation (D key) finds nothing',
        wcagCriteria: '1.3.1',
        recommendation: 'Add landmark regions using HTML5 semantic elements (<main>, <nav>, <header>) or ARIA landmark roles.',
      });
    }

    // Minor: content outside landmarks
    if (landmarkCount > 0 && landmarkCoverageRatio < 1.0) {
      const uncoveredPercent = Math.round((1 - landmarkCoverageRatio) * 100);
      issues.push({
        severity: 'minor',
        element: 'page',
        description: `${uncoveredPercent}% of page content exists outside any landmark region — screen reader users may miss this content when using landmark navigation`,
        wcagCriteria: '1.3.1',
        recommendation: 'Wrap all page content within landmark regions (main, nav, header, footer, aside, etc.).',
      });
    }

    // --- Score formula ---
    const hasAnyLandmark = landmarkCount > 0 ? 1 : 0;
    const score =
      headingStructureScore * 0.25 +
      landmarkCoverageRatio * 0.25 +
      announcementQualityScore * 0.35 +
      hasAnyLandmark * 0.15;

    // Store score in metrics for the scorer to use
    metrics.screen_reader_score = Math.max(0, Math.min(1, score));

    return {
      auditorName: 'screen-reader',
      metrics,
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'screen-reader',
      metrics: {},
      issues: [
        {
          severity: 'critical',
          element: 'N/A',
          description: `Auditor failed: ${error instanceof Error ? error.message : String(error)}`,
          recommendation: 'Investigate auditor failure; page may have unexpected structure.',
        },
      ],
    };
    return result;
  }
};
