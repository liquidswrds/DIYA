import { classifyBarriers, ClassifiedBarrier } from '../../src/nice/barrier-classifier';
import type { ScoredAuditResult } from '../../src/scoring/scorer';

// --- Helpers ---

function makeScoredResult(
  auditorName: string,
  metrics: Record<string, number>,
  opts?: { skipped?: boolean },
): ScoredAuditResult {
  return {
    auditorName,
    metrics,
    issues: [],
    score: 0.8,
    ...(opts?.skipped !== undefined ? { skipped: opts.skipped } : {}),
  };
}

function findBarrier(
  barriers: ClassifiedBarrier[],
  source: string,
): ClassifiedBarrier | undefined {
  return barriers.find(b => b.source === source);
}

// --- classifyBarriers tests ---

describe('classifyBarriers', () => {
  describe('critical barriers (weight 10)', () => {
    it('classifies focus_trap_count > 0 as critical', () => {
      const results = [
        makeScoredResult('keyboard', {
          focus_trap_count: 2,
          reachability_ratio: 0.90,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const trap = findBarrier(barriers, 'keyboard.focus_trap_count');

      expect(trap).toBeDefined();
      expect(trap!.severity).toBe('critical');
      expect(trap!.weight).toBe(10);
      expect(trap!.dimension).toBe('operable');
      expect(trap!.incidence).toBe(1.0); // 2 * 0.5 = 1.0
    });

    it('caps focus trap incidence at 1.0 for many traps', () => {
      const results = [
        makeScoredResult('keyboard', {
          focus_trap_count: 5,
          reachability_ratio: 0.90,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const trap = findBarrier(barriers, 'keyboard.focus_trap_count');

      expect(trap!.incidence).toBe(1.0);
    });

    it('classifies reachability_ratio < 0.30 as critical', () => {
      const results = [
        makeScoredResult('keyboard', {
          reachability_ratio: 0.20,
          focus_trap_count: 0,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const reach = findBarrier(barriers, 'keyboard.reachability_ratio');

      expect(reach).toBeDefined();
      expect(reach!.severity).toBe('critical');
      expect(reach!.weight).toBe(10);
      expect(reach!.incidence).toBeCloseTo(0.80);
      expect(reach!.dimension).toBe('operable');
    });

    it('classifies label_coverage_ratio < 0.20 as critical', () => {
      const results = [
        makeScoredResult('aria', {
          label_coverage_ratio: 0.10,
          interactive_element_count: 20,
        }),
      ];

      const barriers = classifyBarriers(results);
      const label = findBarrier(barriers, 'aria.label_coverage_ratio');

      expect(label).toBeDefined();
      expect(label!.severity).toBe('critical');
      expect(label!.weight).toBe(10);
      expect(label!.incidence).toBeCloseTo(0.90);
      expect(label!.dimension).toBe('discoverable');
    });
  });

  describe('serious barriers (weight 7)', () => {
    it('classifies reachability_ratio 0.30–0.50 as serious', () => {
      const results = [
        makeScoredResult('keyboard', {
          reachability_ratio: 0.45,
          focus_trap_count: 0,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const reach = findBarrier(barriers, 'keyboard.reachability_ratio');

      expect(reach).toBeDefined();
      expect(reach!.severity).toBe('serious');
      expect(reach!.weight).toBe(7);
      expect(reach!.incidence).toBeCloseTo(0.55);
      expect(reach!.dimension).toBe('operable');
    });

    it('classifies label_coverage_ratio 0.20–0.40 as serious', () => {
      const results = [
        makeScoredResult('aria', {
          label_coverage_ratio: 0.30,
          interactive_element_count: 20,
        }),
      ];

      const barriers = classifyBarriers(results);
      const label = findBarrier(barriers, 'aria.label_coverage_ratio');

      expect(label).toBeDefined();
      expect(label!.severity).toBe('serious');
      expect(label!.weight).toBe(7);
      expect(label!.incidence).toBeCloseTo(0.70);
      expect(label!.dimension).toBe('discoverable');
    });

    it('classifies live_region_coverage = 0 as serious', () => {
      const results = [
        makeScoredResult('dynamic', {
          live_region_coverage: 0,
          dialog_score: 0.80,
        }),
      ];

      const barriers = classifyBarriers(results);
      const live = findBarrier(barriers, 'dynamic.live_region_coverage');

      expect(live).toBeDefined();
      expect(live!.severity).toBe('serious');
      expect(live!.weight).toBe(7);
      expect(live!.incidence).toBe(1.0);
      expect(live!.dimension).toBe('completionFeedback');
    });

    it('does NOT classify live_region_coverage > 0 as a barrier', () => {
      const results = [
        makeScoredResult('dynamic', {
          live_region_coverage: 0.50,
          dialog_score: 0.80,
        }),
      ];

      const barriers = classifyBarriers(results);
      const live = findBarrier(barriers, 'dynamic.live_region_coverage');

      expect(live).toBeUndefined();
    });
  });

  describe('moderate barriers (weight 3)', () => {
    it('classifies label_coverage_ratio 0.40–0.70 as moderate', () => {
      const results = [
        makeScoredResult('aria', {
          label_coverage_ratio: 0.60,
          interactive_element_count: 20,
        }),
      ];

      const barriers = classifyBarriers(results);
      const label = findBarrier(barriers, 'aria.label_coverage_ratio');

      expect(label).toBeDefined();
      expect(label!.severity).toBe('moderate');
      expect(label!.weight).toBe(3);
      expect(label!.incidence).toBeCloseTo(0.40);
      expect(label!.dimension).toBe('discoverable');
    });

    it('classifies missing main landmark as moderate', () => {
      const results = [
        makeScoredResult('semantic', {
          has_main_landmark: 0,
          heading_count: 3,
          heading_hierarchy_ratio: 1.0,
        }),
      ];

      const barriers = classifyBarriers(results);
      const main = findBarrier(barriers, 'semantic.has_main_landmark');

      expect(main).toBeDefined();
      expect(main!.severity).toBe('moderate');
      expect(main!.weight).toBe(3);
      expect(main!.incidence).toBe(1.0);
      expect(main!.dimension).toBe('navigationalComplexity');
    });

    it('classifies out_of_order_count > 0 as moderate', () => {
      const results = [
        makeScoredResult('keyboard', {
          out_of_order_count: 5,
          focus_trap_count: 0,
          reachability_ratio: 0.90,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const order = findBarrier(barriers, 'keyboard.out_of_order_count');

      expect(order).toBeDefined();
      expect(order!.severity).toBe('moderate');
      expect(order!.weight).toBe(3);
      expect(order!.incidence).toBe(0.5); // 5 / 10
      expect(order!.dimension).toBe('operable');
    });

    it('classifies dialog_score < 0.50 as moderate', () => {
      const results = [
        makeScoredResult('dynamic', {
          dialog_score: 0.30,
          live_region_coverage: 0.50,
        }),
      ];

      const barriers = classifyBarriers(results);
      const dialog = findBarrier(barriers, 'dynamic.dialog_score');

      expect(dialog).toBeDefined();
      expect(dialog!.severity).toBe('moderate');
      expect(dialog!.weight).toBe(3);
      expect(dialog!.incidence).toBeCloseTo(0.70);
      expect(dialog!.dimension).toBe('completionFeedback');
    });
  });

  describe('minor barriers (weight 1)', () => {
    it('classifies missing skip link as minor', () => {
      const results = [
        makeScoredResult('keyboard', {
          has_skip_link: 0,
          focus_trap_count: 0,
          reachability_ratio: 0.90,
          out_of_order_count: 0,
        }),
      ];

      const barriers = classifyBarriers(results);
      const skip = findBarrier(barriers, 'keyboard.has_skip_link');

      expect(skip).toBeDefined();
      expect(skip!.severity).toBe('minor');
      expect(skip!.weight).toBe(1);
      expect(skip!.incidence).toBe(1.0);
      expect(skip!.dimension).toBe('navigationalComplexity');
    });

    it('classifies heading_hierarchy_ratio < 1.0 as minor', () => {
      const results = [
        makeScoredResult('semantic', {
          heading_hierarchy_ratio: 0.80,
          heading_count: 5,
          has_main_landmark: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const heading = findBarrier(barriers, 'semantic.heading_hierarchy_ratio');

      expect(heading).toBeDefined();
      expect(heading!.severity).toBe('minor');
      expect(heading!.weight).toBe(1);
      expect(heading!.incidence).toBeCloseTo(0.20);
      expect(heading!.dimension).toBe('navigationalComplexity');
    });

    it('classifies fieldset_ratio < 0.50 as minor', () => {
      const results = [
        makeScoredResult('form', {
          fieldset_ratio: 0.30,
          label_association_ratio: 0.80,
        }),
      ];

      const barriers = classifyBarriers(results);
      const fieldset = findBarrier(barriers, 'form.fieldset_ratio');

      expect(fieldset).toBeDefined();
      expect(fieldset!.severity).toBe('minor');
      expect(fieldset!.weight).toBe(1);
      expect(fieldset!.incidence).toBeCloseTo(0.70);
      expect(fieldset!.dimension).toBe('discoverable');
    });
  });

  describe('no barriers', () => {
    it('returns empty array when no issues above any threshold', () => {
      const results = [
        makeScoredResult('keyboard', {
          reachability_ratio: 0.95,
          focus_trap_count: 0,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
        makeScoredResult('aria', {
          label_coverage_ratio: 0.85,
          interactive_element_count: 20,
        }),
        makeScoredResult('semantic', {
          has_main_landmark: 1,
          heading_hierarchy_ratio: 1.0,
          heading_count: 5,
        }),
        makeScoredResult('dynamic', {
          live_region_coverage: 0.80,
          dialog_score: 0.90,
        }),
        makeScoredResult('form', {
          fieldset_ratio: 0.70,
          label_association_ratio: 0.90,
        }),
      ];

      const barriers = classifyBarriers(results);
      expect(barriers).toEqual([]);
    });

    it('returns empty array for empty audit results', () => {
      const barriers = classifyBarriers([]);
      expect(barriers).toEqual([]);
    });
  });

  describe('skipped auditors', () => {
    it('ignores metrics from skipped auditors', () => {
      const results = [
        makeScoredResult('keyboard', {
          reachability_ratio: 0.10,
          focus_trap_count: 5,
        }, { skipped: true }),
      ];

      const barriers = classifyBarriers(results);
      expect(barriers).toEqual([]);
    });
  });

  describe('mutual exclusivity of severity tiers', () => {
    it('reachability_ratio < 0.30 produces only critical, not serious', () => {
      const results = [
        makeScoredResult('keyboard', {
          reachability_ratio: 0.25,
          focus_trap_count: 0,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const reachBarriers = barriers.filter(b => b.source === 'keyboard.reachability_ratio');

      expect(reachBarriers).toHaveLength(1);
      expect(reachBarriers[0].severity).toBe('critical');
    });

    it('label_coverage_ratio < 0.20 produces only critical, not serious or moderate', () => {
      const results = [
        makeScoredResult('aria', {
          label_coverage_ratio: 0.15,
          interactive_element_count: 10,
        }),
      ];

      const barriers = classifyBarriers(results);
      const labelBarriers = barriers.filter(b => b.source === 'aria.label_coverage_ratio');

      expect(labelBarriers).toHaveLength(1);
      expect(labelBarriers[0].severity).toBe('critical');
    });

    it('label_coverage_ratio in serious range produces only serious, not moderate', () => {
      const results = [
        makeScoredResult('aria', {
          label_coverage_ratio: 0.35,
          interactive_element_count: 10,
        }),
      ];

      const barriers = classifyBarriers(results);
      const labelBarriers = barriers.filter(b => b.source === 'aria.label_coverage_ratio');

      expect(labelBarriers).toHaveLength(1);
      expect(labelBarriers[0].severity).toBe('serious');
    });
  });

  describe('multiple barriers from same page', () => {
    it('classifies multiple barriers across different auditors', () => {
      const results = [
        makeScoredResult('keyboard', {
          focus_trap_count: 1,
          reachability_ratio: 0.80,
          out_of_order_count: 3,
          has_skip_link: 0,
        }),
        makeScoredResult('aria', {
          label_coverage_ratio: 0.55,
          interactive_element_count: 20,
        }),
        makeScoredResult('semantic', {
          has_main_landmark: 0,
          heading_hierarchy_ratio: 0.70,
          heading_count: 4,
        }),
        makeScoredResult('dynamic', {
          live_region_coverage: 0,
          dialog_score: 0.40,
        }),
        makeScoredResult('form', {
          fieldset_ratio: 0.20,
        }),
      ];

      const barriers = classifyBarriers(results);

      // Should find: focus_trap (critical), label_coverage (moderate),
      // out_of_order (moderate), missing_skip_link (minor),
      // missing_main_landmark (moderate), heading_hierarchy (minor),
      // live_region (serious), dialog_score (moderate), fieldset (minor)
      expect(barriers.length).toBe(9);

      const critical = barriers.filter(b => b.severity === 'critical');
      const serious = barriers.filter(b => b.severity === 'serious');
      const moderate = barriers.filter(b => b.severity === 'moderate');
      const minor = barriers.filter(b => b.severity === 'minor');

      expect(critical).toHaveLength(1);  // focus_trap
      expect(serious).toHaveLength(1);   // live_region_coverage = 0
      expect(moderate).toHaveLength(4);  // label_coverage, main_landmark, out_of_order, dialog_score
      expect(minor).toHaveLength(3);     // skip_link, heading_hierarchy, fieldset
    });
  });

  describe('boundary values', () => {
    it('reachability_ratio exactly 0.30 is NOT critical (boundary)', () => {
      const results = [
        makeScoredResult('keyboard', {
          reachability_ratio: 0.30,
          focus_trap_count: 0,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const reach = findBarrier(barriers, 'keyboard.reachability_ratio');

      expect(reach).toBeDefined();
      expect(reach!.severity).toBe('serious');
    });

    it('reachability_ratio exactly 0.50 is NOT a barrier', () => {
      const results = [
        makeScoredResult('keyboard', {
          reachability_ratio: 0.50,
          focus_trap_count: 0,
          out_of_order_count: 0,
          has_skip_link: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const reach = findBarrier(barriers, 'keyboard.reachability_ratio');

      expect(reach).toBeUndefined();
    });

    it('label_coverage_ratio exactly 0.70 is NOT a barrier', () => {
      const results = [
        makeScoredResult('aria', {
          label_coverage_ratio: 0.70,
          interactive_element_count: 10,
        }),
      ];

      const barriers = classifyBarriers(results);
      const label = findBarrier(barriers, 'aria.label_coverage_ratio');

      expect(label).toBeUndefined();
    });

    it('heading_hierarchy_ratio exactly 1.0 is NOT a barrier', () => {
      const results = [
        makeScoredResult('semantic', {
          heading_hierarchy_ratio: 1.0,
          has_main_landmark: 1,
        }),
      ];

      const barriers = classifyBarriers(results);
      const heading = findBarrier(barriers, 'semantic.heading_hierarchy_ratio');

      expect(heading).toBeUndefined();
    });

    it('fieldset_ratio exactly 0.50 is NOT a barrier', () => {
      const results = [
        makeScoredResult('form', {
          fieldset_ratio: 0.50,
        }),
      ];

      const barriers = classifyBarriers(results);
      const fieldset = findBarrier(barriers, 'form.fieldset_ratio');

      expect(fieldset).toBeUndefined();
    });

    it('dialog_score exactly 0.50 is NOT a barrier', () => {
      const results = [
        makeScoredResult('dynamic', {
          dialog_score: 0.50,
          live_region_coverage: 0.50,
        }),
      ];

      const barriers = classifyBarriers(results);
      const dialog = findBarrier(barriers, 'dynamic.dialog_score');

      expect(dialog).toBeUndefined();
    });
  });
});
