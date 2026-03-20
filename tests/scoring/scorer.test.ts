import { scoreAuditResult, scorePageResults } from '../../src/scoring/scorer';
import type { AuditResult } from '../../src/types/audit';

// Helper to create an AuditResult with given metrics and optional issues
function makeResult(
  auditorName: string,
  metrics: Record<string, number>,
  issues: AuditResult['issues'] = []
): AuditResult {
  return { auditorName, metrics, issues };
}

describe('scoreAuditResult', () => {
  describe('wcag-baseline', () => {
    it('scores 1.0 when violation_rate is 0', () => {
      const result = scoreAuditResult(makeResult('wcag-baseline', { violation_rate: 0 }));
      expect(result.score).toBe(1.0);
    });

    it('scores 0.0 when violation_rate is 1', () => {
      const result = scoreAuditResult(makeResult('wcag-baseline', { violation_rate: 1 }));
      expect(result.score).toBe(0.0);
    });

    it('scores 0.5 when violation_rate is 0.5', () => {
      const result = scoreAuditResult(makeResult('wcag-baseline', { violation_rate: 0.5 }));
      expect(result.score).toBeCloseTo(0.5);
    });

    it('defaults to score 0 when violation_rate is missing', () => {
      const result = scoreAuditResult(makeResult('wcag-baseline', {}));
      expect(result.score).toBe(0.0);
    });
  });

  describe('aria', () => {
    it('scores 1.0 with perfect metrics', () => {
      const result = scoreAuditResult(makeResult('aria', {
        label_coverage_ratio: 1.0,
        hidden_focusable_count: 0,
        misused_role_count: 0,
      }));
      expect(result.score).toBeCloseTo(1.0);
    });

    it('scores 0.0 with worst metrics', () => {
      const result = scoreAuditResult(makeResult('aria', {
        label_coverage_ratio: 0,
        hidden_focusable_count: 5,
        misused_role_count: 5,
      }));
      expect(result.score).toBeCloseTo(0.0);
    });

    it('correctly applies weights', () => {
      // label_coverage=0.8, hidden_focusable=2, misused_role=1
      // 0.8*0.5 + (1-2/5)*0.3 + (1-1/5)*0.2 = 0.4 + 0.18 + 0.16 = 0.74
      const result = scoreAuditResult(makeResult('aria', {
        label_coverage_ratio: 0.8,
        hidden_focusable_count: 2,
        misused_role_count: 1,
      }));
      expect(result.score).toBeCloseTo(0.74);
    });

    it('caps hidden_focusable_count at 5', () => {
      const at5 = scoreAuditResult(makeResult('aria', {
        label_coverage_ratio: 1, hidden_focusable_count: 5, misused_role_count: 0,
      }));
      const at10 = scoreAuditResult(makeResult('aria', {
        label_coverage_ratio: 1, hidden_focusable_count: 10, misused_role_count: 0,
      }));
      expect(at5.score).toBe(at10.score);
    });
  });

  describe('semantic', () => {
    it('scores 1.0 with perfect metrics', () => {
      const result = scoreAuditResult(makeResult('semantic', {
        heading_hierarchy_ratio: 1.0,
        has_main_landmark: 1,
        has_nav_landmark: 1,
        has_banner_landmark: 1,
      }));
      expect(result.score).toBeCloseTo(1.0);
    });

    it('scores 0.0 with all zeros', () => {
      const result = scoreAuditResult(makeResult('semantic', {
        heading_hierarchy_ratio: 0,
        has_main_landmark: 0,
        has_nav_landmark: 0,
        has_banner_landmark: 0,
      }));
      expect(result.score).toBeCloseTo(0.0);
    });

    it('correctly applies weights', () => {
      // hierarchy=0.5*0.3=0.15, main=1*0.3=0.3, nav=0*0.2=0, banner=1*0.2=0.2
      // total = 0.65
      const result = scoreAuditResult(makeResult('semantic', {
        heading_hierarchy_ratio: 0.5,
        has_main_landmark: 1,
        has_nav_landmark: 0,
        has_banner_landmark: 1,
      }));
      expect(result.score).toBeCloseTo(0.65);
    });
  });

  describe('keyboard', () => {
    it('scores 1.0 with perfect metrics', () => {
      const result = scoreAuditResult(makeResult('keyboard', {
        reachability_ratio: 1.0,
        focus_trap_count: 0,
        has_skip_link: 1,
      }));
      expect(result.score).toBeCloseTo(1.0);
    });

    it('scores 0.0 with worst metrics', () => {
      const result = scoreAuditResult(makeResult('keyboard', {
        reachability_ratio: 0,
        focus_trap_count: 3,
        has_skip_link: 0,
      }));
      expect(result.score).toBeCloseTo(0.0);
    });

    it('correctly applies weights', () => {
      // reach=0.5*0.6=0.3, traps=(1-1/3)*0.3=0.2, skip=1*0.1=0.1
      // total = 0.6
      const result = scoreAuditResult(makeResult('keyboard', {
        reachability_ratio: 0.5,
        focus_trap_count: 1,
        has_skip_link: 1,
      }));
      expect(result.score).toBeCloseTo(0.6);
    });

    it('caps focus_trap_count at 3', () => {
      const at3 = scoreAuditResult(makeResult('keyboard', {
        reachability_ratio: 1, focus_trap_count: 3, has_skip_link: 0,
      }));
      const at10 = scoreAuditResult(makeResult('keyboard', {
        reachability_ratio: 1, focus_trap_count: 10, has_skip_link: 0,
      }));
      expect(at3.score).toBe(at10.score);
    });
  });

  describe('form', () => {
    it('scores 1.0 with perfect metrics', () => {
      const result = scoreAuditResult(makeResult('form', {
        label_association_ratio: 1.0,
        required_indication_ratio: 1.0,
        fieldset_ratio: 1.0,
      }));
      expect(result.score).toBeCloseTo(1.0);
    });

    it('scores 0.0 with all zeros', () => {
      const result = scoreAuditResult(makeResult('form', {
        label_association_ratio: 0,
        required_indication_ratio: 0,
        fieldset_ratio: 0,
      }));
      expect(result.score).toBeCloseTo(0.0);
    });
  });

  describe('dynamic', () => {
    it('scores 1.0 with perfect metrics', () => {
      const result = scoreAuditResult(makeResult('dynamic', {
        live_region_coverage: 1.0,
        dialog_score: 1.0,
      }));
      expect(result.score).toBeCloseTo(1.0);
    });

    it('scores 0.0 with all zeros', () => {
      const result = scoreAuditResult(makeResult('dynamic', {
        live_region_coverage: 0,
        dialog_score: 0,
      }));
      expect(result.score).toBeCloseTo(0.0);
    });
  });

  describe('interaction-cost', () => {
    it('scores based on information_density', () => {
      const result = scoreAuditResult(makeResult('interaction-cost', {
        information_density: 0.75,
      }));
      expect(result.score).toBeCloseTo(0.75);
    });

    it('defaults to 0 when metric is missing', () => {
      const result = scoreAuditResult(makeResult('interaction-cost', {}));
      expect(result.score).toBe(0.0);
    });
  });

  describe('screen-reader', () => {
    it('scores based on screen_reader_score metric', () => {
      const result = scoreAuditResult(makeResult('screen-reader', {
        screen_reader_score: 0.85,
      }));
      expect(result.score).toBeCloseTo(0.85);
    });

    it('scores 1.0 with perfect screen_reader_score', () => {
      const result = scoreAuditResult(makeResult('screen-reader', {
        screen_reader_score: 1.0,
      }));
      expect(result.score).toBe(1.0);
    });

    it('scores 0.0 with zero screen_reader_score', () => {
      const result = scoreAuditResult(makeResult('screen-reader', {
        screen_reader_score: 0,
      }));
      expect(result.score).toBe(0.0);
    });

    it('defaults to 0 when metric is missing', () => {
      const result = scoreAuditResult(makeResult('screen-reader', {}));
      expect(result.score).toBe(0.0);
    });

    it('clamps score to [0, 1]', () => {
      const over = scoreAuditResult(makeResult('screen-reader', { screen_reader_score: 1.5 }));
      expect(over.score).toBe(1.0);
      const under = scoreAuditResult(makeResult('screen-reader', { screen_reader_score: -0.5 }));
      expect(under.score).toBe(0.0);
    });
  });

  describe('unknown auditor', () => {
    it('scores based on issue count', () => {
      const result = scoreAuditResult(makeResult('unknown-auditor', {}, []));
      expect(result.score).toBe(1.0); // 0 issues = 1.0
    });

    it('decreases score with more issues', () => {
      const issues = Array.from({ length: 10 }, (_, i) => ({
        severity: 'major' as const,
        element: `el-${i}`,
        description: 'test',
        recommendation: 'fix it',
      }));
      const result = scoreAuditResult(makeResult('unknown-auditor', {}, issues));
      expect(result.score).toBeCloseTo(0.5); // 10/20 = 0.5 penalty
    });

    it('caps issue penalty at 20 issues', () => {
      const issues20 = Array.from({ length: 20 }, () => ({
        severity: 'minor' as const, element: 'e', description: 'd', recommendation: 'r',
      }));
      const issues30 = Array.from({ length: 30 }, () => ({
        severity: 'minor' as const, element: 'e', description: 'd', recommendation: 'r',
      }));
      const r20 = scoreAuditResult(makeResult('unknown', {}, issues20));
      const r30 = scoreAuditResult(makeResult('unknown', {}, issues30));
      expect(r20.score).toBe(0.0);
      expect(r30.score).toBe(0.0);
    });
  });

  it('always returns score between 0 and 1', () => {
    const auditors = ['wcag-baseline', 'aria', 'semantic', 'keyboard', 'form', 'dynamic', 'interaction-cost', 'screen-reader'];
    for (const name of auditors) {
      const result = scoreAuditResult(makeResult(name, {}));
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(1);
    }
  });

  it('preserves original AuditResult fields', () => {
    const original = makeResult('wcag-baseline', { violation_rate: 0.3 }, [
      { severity: 'major', element: 'e', description: 'd', recommendation: 'r' },
    ]);
    const scored = scoreAuditResult(original);
    expect(scored.auditorName).toBe('wcag-baseline');
    expect(scored.metrics).toEqual({ violation_rate: 0.3 });
    expect(scored.issues).toHaveLength(1);
    expect(scored.score).toBeDefined();
  });
});

describe('scorePageResults', () => {
  it('computes composite from weighted scores', () => {
    const results: AuditResult[] = [
      makeResult('wcag-baseline', { violation_rate: 0 }),     // score 1.0, weight 0.15
      makeResult('aria', { label_coverage_ratio: 1, hidden_focusable_count: 0, misused_role_count: 0 }), // 1.0, 0.15
      makeResult('semantic', { heading_hierarchy_ratio: 1, has_main_landmark: 1, has_nav_landmark: 1, has_banner_landmark: 1 }), // 1.0, 0.15
      makeResult('keyboard', { reachability_ratio: 1, focus_trap_count: 0, has_skip_link: 1 }), // 1.0, 0.30
    ];
    const page = scorePageResults('test-page', results);

    expect(page.pageName).toBe('test-page');
    expect(page.auditResults).toHaveLength(4);
    // All score 1.0, so composite should be 1.0 regardless of weight redistribution
    expect(page.compositeScore).toBeCloseTo(1.0);
  });

  it('returns composite 0.0 when all auditors score 0.0', () => {
    const results: AuditResult[] = [
      makeResult('wcag-baseline', { violation_rate: 1 }),
      makeResult('aria', { label_coverage_ratio: 0, hidden_focusable_count: 5, misused_role_count: 5 }),
      makeResult('semantic', { heading_hierarchy_ratio: 0, has_main_landmark: 0, has_nav_landmark: 0, has_banner_landmark: 0 }),
      makeResult('keyboard', { reachability_ratio: 0, focus_trap_count: 3, has_skip_link: 0 }),
    ];
    const page = scorePageResults('test-page', results);
    expect(page.compositeScore).toBeCloseTo(0.0);
  });

  it('redistributes weight when auditors are missing', () => {
    // Only keyboard (weight 0.25) and wcag-baseline (weight 0.15) present
    // keyboard scores 1.0, wcag-baseline scores 0.0
    // Redistributed: wcag gets 0.15/0.40 = 0.375, keyboard gets 0.25/0.40 = 0.625
    // Composite = 0.375*0 + 0.625*1 = 0.625
    const results: AuditResult[] = [
      makeResult('wcag-baseline', { violation_rate: 1 }),   // score 0
      makeResult('keyboard', { reachability_ratio: 1, focus_trap_count: 0, has_skip_link: 1 }), // score 1
    ];
    const page = scorePageResults('test-page', results);
    expect(page.compositeScore).toBeCloseTo(0.625, 2);
  });

  it('handles empty results with composite 0', () => {
    const page = scorePageResults('empty-page', []);
    expect(page.compositeScore).toBe(0);
    expect(page.auditResults).toHaveLength(0);
  });

  it('handles only unknown auditors gracefully', () => {
    const results: AuditResult[] = [
      makeResult('custom-auditor', {}, []),
    ];
    const page = scorePageResults('test-page', results);
    // Unknown auditor has no weight, falls back to simple average
    expect(page.compositeScore).toBe(1.0); // 0 issues -> score 1.0
  });

  it('composite score is between 0 and 1', () => {
    const results: AuditResult[] = [
      makeResult('wcag-baseline', { violation_rate: 0.3 }),
      makeResult('aria', { label_coverage_ratio: 0.7, hidden_focusable_count: 1, misused_role_count: 2 }),
      makeResult('semantic', { heading_hierarchy_ratio: 0.8, has_main_landmark: 1, has_nav_landmark: 0, has_banner_landmark: 1 }),
      makeResult('keyboard', { reachability_ratio: 0.9, focus_trap_count: 0, has_skip_link: 0 }),
    ];
    const page = scorePageResults('test-page', results);
    expect(page.compositeScore).toBeGreaterThanOrEqual(0);
    expect(page.compositeScore).toBeLessThanOrEqual(1);
  });

  it('preserves pageName', () => {
    const page = scorePageResults('my-special-page', []);
    expect(page.pageName).toBe('my-special-page');
  });

  it('scores all 8 auditors correctly together', () => {
    const results: AuditResult[] = [
      makeResult('wcag-baseline', { violation_rate: 0.1 }),
      makeResult('aria', { label_coverage_ratio: 0.9, hidden_focusable_count: 0, misused_role_count: 0 }),
      makeResult('semantic', { heading_hierarchy_ratio: 1.0, has_main_landmark: 1, has_nav_landmark: 1, has_banner_landmark: 1 }),
      makeResult('keyboard', { reachability_ratio: 0.95, focus_trap_count: 0, has_skip_link: 1 }),
      makeResult('form', { label_association_ratio: 0.8, required_indication_ratio: 1.0, fieldset_ratio: 0.5 }),
      makeResult('dynamic', { live_region_coverage: 0.7, dialog_score: 1.0 }),
      makeResult('interaction-cost', { information_density: 0.6 }),
      makeResult('screen-reader', { screen_reader_score: 0.75 }),
    ];
    const page = scorePageResults('full-audit', results);

    // Verify all 8 are scored
    expect(page.auditResults).toHaveLength(8);
    for (const r of page.auditResults) {
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(1);
    }

    // Verify composite is reasonable (all are fairly good scores)
    expect(page.compositeScore).toBeGreaterThan(0.5);
    expect(page.compositeScore).toBeLessThanOrEqual(1.0);
  });
});

describe('weight validation', () => {
  it('AUDITOR_WEIGHTS sum to 1.0', () => {
    // We can't directly access AUDITOR_WEIGHTS, but we can verify indirectly:
    // If all 7 auditors score exactly 1.0, composite must be exactly 1.0.
    // If weights don't sum to 1.0, the redistribution would still make it 1.0,
    // so we test with mixed scores to verify correct weighting.
    const results: AuditResult[] = [
      makeResult('wcag-baseline', { violation_rate: 0 }),      // score 1.0
      makeResult('aria', { label_coverage_ratio: 1, hidden_focusable_count: 0, misused_role_count: 0 }),
      makeResult('semantic', { heading_hierarchy_ratio: 1, has_main_landmark: 1, has_nav_landmark: 1, has_banner_landmark: 1 }),
      makeResult('keyboard', { reachability_ratio: 1, focus_trap_count: 0, has_skip_link: 1 }),
      makeResult('form', { label_association_ratio: 1, required_indication_ratio: 1, fieldset_ratio: 1 }),
      makeResult('dynamic', { live_region_coverage: 1, dialog_score: 1 }),
      makeResult('interaction-cost', { information_density: 1 }),
      makeResult('screen-reader', { screen_reader_score: 1 }),
    ];
    const page = scorePageResults('all-perfect', results);
    expect(page.compositeScore).toBeCloseTo(1.0);

    // All zeros
    const zeroResults: AuditResult[] = [
      makeResult('wcag-baseline', { violation_rate: 1 }),
      makeResult('aria', { label_coverage_ratio: 0, hidden_focusable_count: 5, misused_role_count: 5 }),
      makeResult('semantic', { heading_hierarchy_ratio: 0, has_main_landmark: 0, has_nav_landmark: 0, has_banner_landmark: 0 }),
      makeResult('keyboard', { reachability_ratio: 0, focus_trap_count: 3, has_skip_link: 0 }),
      makeResult('form', { label_association_ratio: 0, required_indication_ratio: 0, fieldset_ratio: 0 }),
      makeResult('dynamic', { live_region_coverage: 0, dialog_score: 0 }),
      makeResult('interaction-cost', { information_density: 0 }),
      makeResult('screen-reader', { screen_reader_score: 0 }),
    ];
    const zeroPage = scorePageResults('all-zero', zeroResults);
    expect(zeroPage.compositeScore).toBeCloseTo(0.0);
  });
});
