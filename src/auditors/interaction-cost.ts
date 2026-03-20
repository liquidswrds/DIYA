import type { Auditor, AuditResult, AuditIssue } from '../types/audit';
import { flattenTree, countInteractiveElements, getLandmarks } from '../utils/a11y-tree';

/**
 * Interaction cost auditor — analyzes the accessibility tree for screen reader
 * information overload by computing noise ratio and information density.
 *
 * Uses a11y tree utilities only. Does NOT do Tab-press counting (that's in
 * the keyboard auditor). Focused on how much cognitive overhead a screen
 * reader user faces when navigating the page.
 *
 * Metrics (all numbers):
 * - information_density: 0-1 score representing how well-structured the
 *   page content is for screen reader consumption. Higher = better.
 *
 * Scoring approach (four equal-weight sub-scores at 0.25 each):
 * - Node count: pages with excessive nodes create noise
 * - Noise ratio: proportion of generic/presentation nodes that add no value
 * - Named node ratio: nodes without names are noise for screen readers
 * - Landmark structure: well-landmarked pages help screen reader users skip
 *   to relevant sections, reducing effective cost
 *
 * Non-interactive: reads tree structure only.
 */
export const interactionCostAuditor: Auditor = async (context) => {
  try {
    const tree = context.accessibilityTree;
    const flatNodes = flattenTree(tree);
    const totalNodes = flatNodes.length;

    // Empty tree — nothing to evaluate, perfect density (no noise)
    if (totalNodes === 0) {
      return {
        auditorName: 'interaction-cost',
        metrics: { information_density: 1 },
        issues: [],
      };
    }

    const issues: AuditIssue[] = [];

    // Count interactive elements
    const interactiveCount = countInteractiveElements(tree);

    // Count landmarks
    const landmarks = getLandmarks(tree);
    const landmarkCount = landmarks.length;

    // Count nodes with meaningful names (non-empty, non-whitespace)
    const namedNodeCount = flatNodes.filter(
      (f) => f.node.name && f.node.name.trim() !== ''
    ).length;

    // Count "noise" roles — generic/presentation nodes that add no
    // semantic value for screen readers
    const NOISE_ROLES = new Set(['none', 'presentation', 'generic']);
    const noiseNodeCount = flatNodes.filter(
      (f) => NOISE_ROLES.has(f.node.role.toLowerCase())
    ).length;

    // --- Sub-scores ---

    // 1. Node count penalty: excessive nodes create overhead.
    //    Up to 200 nodes = 1.0, 200-500 linear decay, 500+ = 0.0
    const NODE_LOW = 200;
    const NODE_HIGH = 500;
    let nodeCountScore: number;
    if (totalNodes <= NODE_LOW) {
      nodeCountScore = 1;
    } else if (totalNodes >= NODE_HIGH) {
      nodeCountScore = 0;
    } else {
      nodeCountScore = 1 - (totalNodes - NODE_LOW) / (NODE_HIGH - NODE_LOW);
    }

    // 2. Noise ratio: proportion of noise/generic nodes.
    //    Lower noise = better. noiseRatio 0 → 1.0, noiseRatio 0.5+ → 0.0
    const noiseRatio = noiseNodeCount / totalNodes;
    const NOISE_THRESHOLD = 0.5;
    const noiseScore = Math.max(0, 1 - noiseRatio / NOISE_THRESHOLD);

    // 3. Named node ratio: higher is better — more named nodes means
    //    screen reader users get meaningful output.
    const namedRatio = namedNodeCount / totalNodes;

    // 4. Landmark bonus: having landmarks helps users navigate efficiently.
    //    0 landmarks = 0, 1 = 0.5, 2 = 0.75, 3+ = 1.0
    let landmarkScore: number;
    if (landmarkCount >= 3) {
      landmarkScore = 1;
    } else if (landmarkCount >= 2) {
      landmarkScore = 0.75;
    } else if (landmarkCount >= 1) {
      landmarkScore = 0.5;
    } else {
      landmarkScore = 0;
    }

    // Composite: weighted combination
    //   nodeCount: 0.25 — penalizes bloated trees
    //   noise: 0.25 — penalizes generic/presentation clutter
    //   namedRatio: 0.25 — rewards meaningful labeling
    //   landmarks: 0.25 — rewards navigational structure
    const informationDensity =
      nodeCountScore * 0.25 +
      noiseScore * 0.25 +
      namedRatio * 0.25 +
      landmarkScore * 0.25;

    // Clamp to [0, 1]
    const clampedDensity = Math.max(0, Math.min(1, informationDensity));

    // --- Issue generation ---

    if (totalNodes > NODE_HIGH) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: `Accessibility tree contains ${totalNodes} nodes (threshold: ${NODE_HIGH}) — screen reader users face excessive navigation overhead`,
        recommendation: 'Reduce DOM complexity, use progressive disclosure, or hide decorative elements with aria-hidden.',
      });
    } else if (totalNodes > NODE_LOW) {
      issues.push({
        severity: 'minor',
        element: 'page',
        description: `Accessibility tree contains ${totalNodes} nodes — approaching complexity threshold (${NODE_HIGH})`,
        recommendation: 'Consider simplifying page structure to reduce screen reader navigation burden.',
      });
    }

    if (noiseRatio > NOISE_THRESHOLD) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: `${Math.round(noiseRatio * 100)}% of accessibility tree nodes have generic/presentation roles — screen reader users hear excessive non-informative content`,
        recommendation: 'Assign meaningful semantic roles to content elements, or hide decorative elements with aria-hidden="true".',
      });
    } else if (noiseRatio > 0.25) {
      issues.push({
        severity: 'minor',
        element: 'page',
        description: `${Math.round(noiseRatio * 100)}% of accessibility tree nodes have generic/presentation roles`,
        recommendation: 'Consider reducing generic/presentation nodes by using semantic HTML elements.',
      });
    }

    if (landmarkCount === 0 && totalNodes > 50) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: 'Page has no landmark regions — screen reader users cannot skip to content sections',
        wcagCriteria: '1.3.1',
        recommendation: 'Add landmark roles (main, navigation, banner, contentinfo) to help users navigate efficiently.',
      });
    }

    if (interactiveCount > 0 && namedRatio < 0.3) {
      issues.push({
        severity: 'minor',
        element: 'page',
        description: `Only ${Math.round(namedRatio * 100)}% of accessibility tree nodes have meaningful names — screen reader output may be uninformative`,
        recommendation: 'Ensure interactive and content elements have accessible names via labels, text content, or ARIA attributes.',
      });
    }

    return {
      auditorName: 'interaction-cost',
      metrics: {
        information_density: clampedDensity,
      },
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'interaction-cost',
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
