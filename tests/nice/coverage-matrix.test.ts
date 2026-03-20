import {
  buildCoverageMatrix,
  generateCoverageCsv,
  TksCoverage,
  RoleCoverage,
  CoverageMatrix,
  CoverageSummary,
} from '../../src/nice/coverage-matrix';
import type { NiceRole, NiceTks } from '../../src/nice/nice-framework';
import type { TaskDefinition, TaskAccessibilityScore } from '../../src/nice/task-mapper';

// Helpers to create test data
function makeTks(id: string, type: NiceTks['type'] = 'knowledge', description = `Description for ${id}`): NiceTks {
  return { id, type, description };
}

function makeRole(id: string, title: string, tks: NiceTks[]): NiceRole {
  return { id, title, description: `${title} role`, tks };
}

function makeTask(id: string, name: string, page: string, tks: string[]): TaskDefinition {
  return {
    id,
    name,
    description: `Task: ${name}`,
    page,
    steps: ['Step 1'],
    targetElement: 'button',
    completionIndicator: 'success message',
    tks,
  };
}

function makeTaskScore(
  taskId: string,
  taskName: string,
  composite: number,
  blockingIssues: string[] = [],
  confidence: number = 1.0,
  assessedDimensions: string[] = ['discoverable', 'operable', 'completionFeedback'],
  hasCriticalBarrier: boolean = false,
  severityBreakdown: { critical: number; serious: number; moderate: number; minor: number } = { critical: 0, serious: 0, moderate: 0, minor: 0 },
): TaskAccessibilityScore {
  return {
    taskId,
    taskName,
    discoverable: composite > 0.5 ? 1 : 0,
    operable: composite,
    completionFeedback: composite > 0.3 ? 1 : 0,
    navigationalComplexity: composite > 0.4 ? 0.8 : 0.3,
    composite,
    confidence,
    hasCriticalBarrier,
    severityBreakdown,
    assessedDimensions,
    blockingIssues,
  };
}

describe('coverage-matrix', () => {
  describe('buildCoverageMatrix', () => {
    it('returns empty results for empty inputs', () => {
      const matrix = buildCoverageMatrix([], [], []);
      expect(matrix.tksCoverages).toEqual([]);
      expect(matrix.roleCoverages).toEqual([]);
      expect(matrix.summary.totalRoles).toBe(0);
      expect(matrix.summary.totalUniqueTks).toBe(0);
      expect(matrix.summary.narrative).toBe('No NICE roles were evaluated.');
    });

    it('marks TKS items with no mapped tasks as unmapped', () => {
      const roles = [makeRole('PD-WRL-001', 'Cyber Defense Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
      ])];
      const matrix = buildCoverageMatrix(roles, [], []);

      expect(matrix.tksCoverages).toHaveLength(2);
      expect(matrix.tksCoverages[0].status).toBe('unmapped');
      expect(matrix.tksCoverages[1].status).toBe('unmapped');
      expect(matrix.tksCoverages[0].score).toBe(0);
      expect(matrix.tksCoverages[0].taskCount).toBe(0);
    });

    it('marks TKS items as accessible when task score >= 0.7', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'Test Task', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'Test Task', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('accessible');
      expect(matrix.tksCoverages[0].score).toBe(0.8);
    });

    it('marks TKS items as partial when task score between 0.3 and 0.7', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'Test Task', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'Test Task', 0.5)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('partial');
      expect(matrix.tksCoverages[0].score).toBe(0.5);
    });

    it('marks TKS items as inaccessible when task score < 0.3', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'Test Task', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'Test Task', 0.1)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('inaccessible');
      expect(matrix.tksCoverages[0].score).toBe(0.1);
    });

    it('uses min-weighted rollup when multiple tasks map to same TKS item', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'Task A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'Task B', '/sessions', ['K0001']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'Task A', 0.8),
        makeTaskScore('TASK-002', 'Task B', 0.4),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // min-weighted rollup: (0.4*2 + 0.8) / (2+1) = 1.6/3 ≈ 0.533
      expect(matrix.tksCoverages[0].score).toBeCloseTo(1.6 / 3, 5);
      expect(matrix.tksCoverages[0].taskCount).toBe(2);
      expect(matrix.tksCoverages[0].status).toBe('partial');
    });

    it('collects and deduplicates blocking issues from tasks', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'Task A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'Task B', '/sessions', ['K0001']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'Task A', 0.3, ['Issue A', 'Issue B']),
        makeTaskScore('TASK-002', 'Task B', 0.5, ['Issue B', 'Issue C']),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].blockingIssues).toEqual(['Issue A', 'Issue B', 'Issue C']);
    });

    it('preserves TKS type and description', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('S0025', 'skill', 'Skill 0025 description'),
        makeTks('K0099', 'knowledge', 'Knowledge 0099 description'),
      ])];
      const matrix = buildCoverageMatrix(roles, [], []);

      expect(matrix.tksCoverages[0].tksType).toBe('skill');
      expect(matrix.tksCoverages[0].tksDescription).toBe('Skill 0025 description');
      expect(matrix.tksCoverages[1].tksType).toBe('knowledge');
      expect(matrix.tksCoverages[1].tksDescription).toBe('Knowledge 0099 description');
    });

    it('handles boundary score at exactly 0.7 as accessible', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'Test', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'Test', 0.7)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('accessible');
    });

    it('handles boundary score at exactly 0.3 as partial', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'Test', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'Test', 0.3)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('partial');
    });

    it('handles score of exactly 0 as inaccessible', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'Test', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'Test', 0)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('inaccessible');
      expect(matrix.tksCoverages[0].score).toBe(0);
    });
  });

  describe('roleCoverages', () => {
    it('computes correct role coverage counts', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'), // mapped, accessible
        makeTks('K0002'), // mapped, inaccessible
        makeTks('K0003'), // unmapped
        makeTks('K0004'), // mapped, partial
      ])];
      const tasks = [
        makeTask('TASK-001', 'Task A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'Task B', '/sessions', ['K0002']),
        makeTask('TASK-003', 'Task C', '/sessions', ['K0004']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'Task A', 0.9),
        makeTaskScore('TASK-002', 'Task B', 0.1),
        makeTaskScore('TASK-003', 'Task C', 0.5),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const role = matrix.roleCoverages[0];

      expect(role.totalTks).toBe(4);
      expect(role.assessedTks).toBe(3);
      expect(role.unmappedTks).toBe(1);
      expect(role.accessibleTks).toBe(1);
      expect(role.inaccessibleTks).toBe(1);
      expect(role.partialTks).toBe(1);
      expect(role.insufficientDataTks).toBe(0);
      expect(role.blockedTks).toBe(0);
      expect(role.coverageRatio).toBeCloseTo(1 / 3, 5);
    });

    it('computes coverageRatio as accessible/assessed', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.9), // accessible
        makeTaskScore('TASK-002', 'B', 0.8), // accessible
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.roleCoverages[0].coverageRatio).toBe(1.0);
    });

    it('computes coverageRatio as 0 when no assessed TKS items', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const matrix = buildCoverageMatrix(roles, [], []);
      expect(matrix.roleCoverages[0].coverageRatio).toBe(0);
    });

    it('computes overallScore as average of assessed TKS scores', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
        makeTks('K0003'), // unmapped
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8),
        makeTaskScore('TASK-002', 'B', 0.4),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // overallScore = (0.8 + 0.4) / 2 = 0.6
      expect(matrix.roleCoverages[0].overallScore).toBeCloseTo(0.6, 5);
    });

    it('handles multiple roles independently', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')]),
        makeRole('PD-WRL-004', 'Infra Specialist', [makeTks('K0002')]),
      ];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.9),
        makeTaskScore('TASK-002', 'B', 0.2),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.roleCoverages).toHaveLength(2);
      expect(matrix.roleCoverages[0].accessibleTks).toBe(1);
      expect(matrix.roleCoverages[1].inaccessibleTks).toBe(1);
    });

    it('handles shared TKS item across roles', () => {
      // Same TKS item K0001 in both roles
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')]),
        makeRole('PD-WRL-004', 'Infra', [makeTks('K0001')]),
      ];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);

      // K0001 should appear twice in tksCoverages (once per role)
      expect(matrix.tksCoverages).toHaveLength(2);
      expect(matrix.tksCoverages[0].roleId).toBe('PD-WRL-001');
      expect(matrix.tksCoverages[1].roleId).toBe('PD-WRL-004');
      // But unique TKS count should be 1
      expect(matrix.summary.totalUniqueTks).toBe(1);
    });
  });

  describe('summary', () => {
    it('computes correct totals across all roles', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [
          makeTks('K0001'),
          makeTks('K0002'),
          makeTks('K0003'),
        ]),
        makeRole('PD-WRL-004', 'Infra', [
          makeTks('K0004'),
          makeTks('K0005'),
        ]),
      ];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
        makeTask('TASK-003', 'C', '/sessions', ['K0004']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.9), // accessible
        makeTaskScore('TASK-002', 'B', 0.1), // inaccessible
        makeTaskScore('TASK-003', 'C', 0.5), // partial
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const summary = matrix.summary;

      expect(summary.totalRoles).toBe(2);
      expect(summary.totalUniqueTks).toBe(5);
      expect(summary.totalAssessed).toBe(3);
      expect(summary.totalUnmapped).toBe(2);
      expect(summary.totalAccessible).toBe(1);
      expect(summary.totalInaccessible).toBe(1);
      expect(summary.totalPartial).toBe(1);
      expect(summary.totalInsufficientData).toBe(0);
      expect(summary.overallCoverageRatio).toBeCloseTo(1 / 3, 5);
      // averageTksScore = (0.9 + 0.1 + 0.5) / 3 = 0.5
      expect(summary.averageTksScore).toBeCloseTo(0.5, 5);
      expect(summary.overallConfidence).toBe(1.0);
    });

    it('computes overallCoverageRatio as 0 when no assessed TKS items', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const matrix = buildCoverageMatrix(roles, [], []);
      expect(matrix.summary.overallCoverageRatio).toBe(0);
    });

    it('generates narrative for each role', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Cyber Defense Analyst', [
          makeTks('K0001'),
          makeTks('K0002'),
        ]),
      ];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.9),
        makeTaskScore('TASK-002', 'B', 0.1),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const narrative = matrix.summary.narrative;

      expect(narrative).toContain('blind');
      expect(narrative).toContain('Cyber Defense Analyst');
      expect(narrative).toContain('average TKS accessibility score of 50%');
      expect(narrative).toContain('assessed');
      expect(narrative).toContain('blocked by confirmed inaccessible');
    });

    it('generates narrative with multiple roles', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')]),
        makeRole('PD-WRL-004', 'Infra Specialist', [makeTks('K0002')]),
      ];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.9),
        makeTaskScore('TASK-002', 'B', 0.8),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.summary.narrative).toContain('Analyst');
      expect(matrix.summary.narrative).toContain('Infra Specialist');
    });

    it('generates empty-roles narrative', () => {
      const matrix = buildCoverageMatrix([], [], []);
      expect(matrix.summary.narrative).toBe('No NICE roles were evaluated.');
    });
  });

  describe('confidence and insufficient-data status', () => {
    it('classifies TKS item as insufficient-data when average confidence < 0.5', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'Task A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'Task B', '/sessions', ['K0001']),
        makeTask('TASK-003', 'Task C', '/sessions', ['K0001']),
      ];
      // All tasks with confidence 0.3 (only discoverability assessed)
      const scores = [
        makeTaskScore('TASK-001', 'Task A', 0.8, [], 0.3, ['discoverable']),
        makeTaskScore('TASK-002', 'Task B', 0.7, [], 0.3, ['discoverable']),
        makeTaskScore('TASK-003', 'Task C', 0.9, [], 0.3, ['discoverable']),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('insufficient-data');
      expect(matrix.tksCoverages[0].averageConfidence).toBeCloseTo(0.3, 5);
      // Score uses min-weighted rollup: (0.7*2 + 0.8 + 0.9) / 4 = 0.775
      expect(matrix.tksCoverages[0].score).toBeCloseTo(0.775, 5);
    });

    it('uses normal thresholds when confidence >= 0.5', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      // Confidence 0.8 (disc + oper assessed, not feedback)
      const scores = [makeTaskScore('TASK-001', 'A', 0.5, [], 0.8, ['discoverable', 'operable'])];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('partial');
      expect(matrix.tksCoverages[0].averageConfidence).toBe(0.8);
    });

    it('propagates averageConfidence to TKS coverage', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0001']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8, [], 1.0),
        makeTaskScore('TASK-002', 'B', 0.4, [], 0.3),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // averageConfidence = (1.0 + 0.3) / 2 = 0.65
      expect(matrix.tksCoverages[0].averageConfidence).toBeCloseTo(0.65, 5);
      // 0.65 >= 0.5, so normal threshold applies; score = 0.6 → partial
      expect(matrix.tksCoverages[0].status).toBe('partial');
    });

    it('sets averageConfidence to 0 for unmapped TKS items', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const matrix = buildCoverageMatrix(roles, [], []);
      expect(matrix.tksCoverages[0].averageConfidence).toBe(0);
    });

    it('counts insufficientDataTks on role coverage', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'), // low confidence → insufficient-data
        makeTks('K0002'), // high confidence → accessible
        makeTks('K0003'), // low confidence → insufficient-data
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
        makeTask('TASK-003', 'C', '/sessions', ['K0003']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8, [], 0.3, ['discoverable']),
        makeTaskScore('TASK-002', 'B', 0.9, [], 1.0),
        makeTaskScore('TASK-003', 'C', 0.5, [], 0.3, ['discoverable']),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const role = matrix.roleCoverages[0];
      expect(role.insufficientDataTks).toBe(2);
      expect(role.accessibleTks).toBe(1);
      expect(role.inaccessibleTks).toBe(0);
    });

    it('computes assessmentCompleteness on role coverage', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8, [], 1.0),
        makeTaskScore('TASK-002', 'B', 0.5, [], 0.3),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // assessmentCompleteness = (1.0 + 0.3) / 2 = 0.65
      expect(matrix.roleCoverages[0].assessmentCompleteness).toBeCloseTo(0.65, 5);
    });

    it('computes summary averageTksScore as mean of assessed TKS scores', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
        makeTks('K0003'), // unmapped — excluded from average
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8),
        makeTaskScore('TASK-002', 'B', 0.4),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // averageTksScore = (0.8 + 0.4) / 2 = 0.6
      expect(matrix.summary.averageTksScore).toBeCloseTo(0.6, 5);
    });

    it('computes summary overallConfidence', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8, [], 1.0),
        makeTaskScore('TASK-002', 'B', 0.5, [], 0.3),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // overallConfidence = (1.0 + 0.3) / 2 = 0.65
      expect(matrix.summary.overallConfidence).toBeCloseTo(0.65, 5);
    });

    it('counts totalInsufficientData in summary', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001'), makeTks('K0002')]),
        makeRole('PD-WRL-004', 'Infra', [makeTks('K0003')]),
      ];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
        makeTask('TASK-003', 'C', '/sessions', ['K0003']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8, [], 0.3, ['discoverable']),
        makeTaskScore('TASK-002', 'B', 0.9, [], 1.0),
        makeTaskScore('TASK-003', 'C', 0.5, [], 0.3, ['discoverable']),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.summary.totalInsufficientData).toBe(2);
    });

    it('includes generic disclaimer in narrative when confidence is low without skipInteractive', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8, [], 0.3, ['discoverable'])];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.summary.narrative).toContain('incomplete');
      expect(matrix.summary.narrative).toContain('blocking issues');
      expect(matrix.summary.narrative).not.toContain('--skip-interactive');
    });

    it('includes skip-interactive disclaimer when confidence is low with skipInteractive', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8, [], 0.3, ['discoverable'])];

      const matrix = buildCoverageMatrix(roles, tasks, scores, { skipInteractive: true });
      expect(matrix.summary.narrative).toContain('partial data');
      expect(matrix.summary.narrative).toContain('--skip-interactive');
    });

    it('omits confidence disclaimer when overall confidence is high', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8, [], 1.0)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.summary.narrative).not.toContain('partial data');
      expect(matrix.summary.narrative).not.toContain('--skip-interactive');
      expect(matrix.summary.narrative).not.toContain('incomplete');
    });

    it('handles boundary confidence at exactly 0.5 as sufficient', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8, [], 0.5)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // Confidence 0.5 is NOT < 0.5, so normal thresholds apply
      expect(matrix.tksCoverages[0].status).toBe('accessible');
    });

    it('handles confidence just below 0.5 as insufficient', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8, [], 0.49)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('insufficient-data');
    });

    it('regression: full confidence scores unchanged from Phase 1 behavior', () => {
      // When all auditors are available (confidence = 1.0), behavior is identical to pre-Phase 2
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
        makeTks('K0003'),
        makeTks('K0004'),
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
        makeTask('TASK-003', 'C', '/sessions', ['K0003']),
        makeTask('TASK-004', 'D', '/sessions', ['K0004']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.9, [], 1.0), // accessible
        makeTaskScore('TASK-002', 'B', 0.5, [], 1.0), // partial
        makeTaskScore('TASK-003', 'C', 0.1, [], 1.0), // inaccessible
        makeTaskScore('TASK-004', 'D', 0.0, [], 1.0), // inaccessible
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('accessible');
      expect(matrix.tksCoverages[1].status).toBe('partial');
      expect(matrix.tksCoverages[2].status).toBe('inaccessible');
      expect(matrix.tksCoverages[3].status).toBe('inaccessible');

      const role = matrix.roleCoverages[0];
      expect(role.accessibleTks).toBe(1);
      expect(role.partialTks).toBe(1);
      expect(role.inaccessibleTks).toBe(2);
      expect(role.insufficientDataTks).toBe(0);
      expect(role.blockedTks).toBe(0);
      expect(role.assessmentCompleteness).toBe(1.0);

      expect(matrix.summary.overallConfidence).toBe(1.0);
      expect(matrix.summary.totalInsufficientData).toBe(0);
      expect(matrix.summary.totalBlocked).toBe(0);
    });
  });

  describe('generateCoverageCsv', () => {
    it('produces header row', () => {
      const matrix = buildCoverageMatrix([], [], []);
      const csv = generateCoverageCsv(matrix);
      expect(csv.startsWith('role_id,')).toBe(true);
      expect(csv).toContain('tks_id');
      expect(csv).toContain('status');
      expect(csv).toContain('score');
      expect(csv).toContain('blocking_issues');
    });

    it('produces one row per TKS item per role', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001'), makeTks('K0002')]),
        makeRole('PD-WRL-004', 'Infra', [makeTks('K0003')]),
      ];
      const matrix = buildCoverageMatrix(roles, [], []);
      const csv = generateCoverageCsv(matrix);
      const lines = csv.trim().split('\n');

      // 1 header + 3 data rows
      expect(lines).toHaveLength(4);
      expect(lines[1]).toContain('PD-WRL-001');
      expect(lines[1]).toContain('K0001');
      expect(lines[2]).toContain('K0002');
      expect(lines[3]).toContain('PD-WRL-004');
      expect(lines[3]).toContain('K0003');
    });

    it('includes correct field values', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001', 'skill', 'Test skill')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.85, ['Issue 1'])];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const dataLine = csv.trim().split('\n')[1];

      expect(dataLine).toContain('PD-WRL-001');
      expect(dataLine).toContain('Analyst');
      expect(dataLine).toContain('K0001');
      expect(dataLine).toContain('skill');
      expect(dataLine).toContain('Test skill');
      expect(dataLine).toContain('accessible');
      expect(dataLine).toContain('0.85');
      expect(dataLine).toContain('1'); // taskCount
      expect(dataLine).toContain('Issue 1');
    });

    it('escapes commas in fields', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001', 'knowledge', 'Description with, comma'),
      ])];
      const matrix = buildCoverageMatrix(roles, [], []);
      const csv = generateCoverageCsv(matrix);

      expect(csv).toContain('"Description with, comma"');
    });

    it('escapes double quotes in fields', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001', 'knowledge', 'Has "quotes" inside'),
      ])];
      const matrix = buildCoverageMatrix(roles, [], []);
      const csv = generateCoverageCsv(matrix);

      expect(csv).toContain('"Has ""quotes"" inside"');
    });

    it('ends with trailing newline', () => {
      const matrix = buildCoverageMatrix([], [], []);
      const csv = generateCoverageCsv(matrix);
      expect(csv.endsWith('\n')).toBe(true);
    });

    it('joins multiple blocking issues with semicolons', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.5, ['Issue A', 'Issue B'])];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);

      expect(csv).toContain('Issue A; Issue B');
    });

    it('handles empty blocking issues', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.9, [])];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const dataLine = csv.trim().split('\n')[1];
      const fields = dataLine.split(',');

      // Last field should be empty (no blocking issues)
      expect(fields[fields.length - 1]).toBe('');
    });
  });

  describe('edge cases', () => {
    it('handles tasks with no corresponding score', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      // No task scores provided
      const matrix = buildCoverageMatrix(roles, tasks, []);

      // Task exists but no score → score defaults to 0, confidence defaults to 0
      // With confidence 0 < 0.5, status is 'insufficient-data'
      expect(matrix.tksCoverages[0].score).toBe(0);
      expect(matrix.tksCoverages[0].averageConfidence).toBe(0);
      expect(matrix.tksCoverages[0].status).toBe('insufficient-data');
      expect(matrix.tksCoverages[0].taskCount).toBe(1);
    });

    it('handles tasks mapped to TKS items not in any role', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001', 'K9999']), // K9999 not in any role
      ];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // Only K0001 appears in coverages (roles drive the matrix)
      expect(matrix.tksCoverages).toHaveLength(1);
      expect(matrix.tksCoverages[0].tksId).toBe('K0001');
    });

    it('handles task score of exactly 1.0', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 1.0)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('accessible');
      expect(matrix.tksCoverages[0].score).toBe(1.0);
    });

    it('handles score just below partial threshold', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.29)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('inaccessible');
    });

    it('handles many roles and tasks', () => {
      const items: NiceTks[] = [];
      for (let i = 1; i <= 10; i++) {
        items.push(makeTks(`K${String(i).padStart(4, '0')}`));
      }
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', items.slice(0, 5)),
        makeRole('PD-WRL-004', 'Infra', items.slice(5, 10)),
      ];
      const tasks: TaskDefinition[] = [];
      const scores: TaskAccessibilityScore[] = [];
      for (let i = 1; i <= 5; i++) {
        const id = `TASK-${String(i).padStart(3, '0')}`;
        tasks.push(makeTask(id, `Task ${i}`, '/sessions', [`K${String(i).padStart(4, '0')}`]));
        scores.push(makeTaskScore(id, `Task ${i}`, 0.5 + i * 0.1));
      }

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // 5 TKS items from first role + 5 from second
      expect(matrix.tksCoverages).toHaveLength(10);
      // First role has 5 assessed, second has 0 (tasks map to K0001-K0005 only)
      expect(matrix.roleCoverages[0].assessedTks).toBe(5);
      expect(matrix.roleCoverages[1].unmappedTks).toBe(5);
    });

    it('roleId is correctly set on each TKS coverage', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')]),
        makeRole('PD-WRL-004', 'Infra', [makeTks('K0001')]),
      ];
      const matrix = buildCoverageMatrix(roles, [], []);

      expect(matrix.tksCoverages[0].roleId).toBe('PD-WRL-001');
      expect(matrix.tksCoverages[1].roleId).toBe('PD-WRL-004');
    });
  });

  describe('not-mappable TKS items', () => {
    it('classifies unmapped TKS items in unmappableTks list as not-mappable', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'), // mapped
        makeTks('K0002'), // unmapped + in unmappable list → not-mappable
        makeTks('K0003'), // unmapped + NOT in unmappable list → unmapped
      ])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores, { unmappableTks: ['K0002'] });

      expect(matrix.tksCoverages[0].status).toBe('accessible'); // K0001
      expect(matrix.tksCoverages[1].status).toBe('not-mappable'); // K0002
      expect(matrix.tksCoverages[2].status).toBe('unmapped'); // K0003
    });

    it('counts notMappableTks on role coverage', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'), // mapped
        makeTks('K0002'), // not-mappable
        makeTks('K0003'), // not-mappable
        makeTks('K0004'), // unmapped
      ])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores, { unmappableTks: ['K0002', 'K0003'] });
      const role = matrix.roleCoverages[0];

      expect(role.assessedTks).toBe(1);
      expect(role.notMappableTks).toBe(2);
      expect(role.unmappedTks).toBe(1);
      expect(role.totalTks).toBe(4);
    });

    it('counts totalNotMappable in summary', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001'), makeTks('K0002')]),
        makeRole('PD-WRL-004', 'Infra', [makeTks('K0002'), makeTks('K0003')]),
      ];
      const matrix = buildCoverageMatrix(roles, [], [], { unmappableTks: ['K0002'] });

      // K0002 is not-mappable in both roles
      expect(matrix.summary.totalNotMappable).toBe(2);
      expect(matrix.summary.totalUnmapped).toBe(2); // K0001 + K0003
    });

    it('excludes not-mappable TKS items from averageTksScore calculation', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'), // assessed
        makeTks('K0002'), // not-mappable → excluded from average
      ])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores, { unmappableTks: ['K0002'] });

      // Only K0001 contributes to the average (score = 0.8)
      expect(matrix.summary.averageTksScore).toBe(0.8);
    });

    it('does not classify mapped TKS items as not-mappable even if in unmappable list', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      // K0001 is mapped by a task, so it should be 'accessible' not 'not-mappable'
      const matrix = buildCoverageMatrix(roles, tasks, scores, { unmappableTks: ['K0001'] });

      expect(matrix.tksCoverages[0].status).toBe('accessible');
    });

    it('includes not-mappable count in narrative', () => {
      const roles = [makeRole('PD-WRL-001', 'Cyber Defense Analyst', [
        makeTks('K0001'),
        makeTks('K0002'),
      ])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores, { unmappableTks: ['K0002'] });

      expect(matrix.summary.narrative).toContain('1 not mappable');
      expect(matrix.summary.narrative).toContain('0 unmapped');
    });

    it('works with empty unmappableTks list', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const matrix = buildCoverageMatrix(roles, [], [], { unmappableTks: [] });

      expect(matrix.tksCoverages[0].status).toBe('unmapped');
      expect(matrix.roleCoverages[0].notMappableTks).toBe(0);
      expect(matrix.summary.totalNotMappable).toBe(0);
    });

    it('works when unmappableTks option is omitted', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const matrix = buildCoverageMatrix(roles, [], []);

      expect(matrix.tksCoverages[0].status).toBe('unmapped');
      expect(matrix.roleCoverages[0].notMappableTks).toBe(0);
      expect(matrix.summary.totalNotMappable).toBe(0);
    });
  });

  describe('blocked status and min-weighted rollup', () => {
    it('marks TKS item as blocked when any mapped task has hasCriticalBarrier', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'Task A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'Task B', '/sessions', ['K0001']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'Task A', 0.8),
        makeTaskScore('TASK-002', 'Task B', 0.2, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('blocked');
    });

    it('blocked status takes precedence over score thresholds', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      // High composite but has critical barrier
      const scores = [makeTaskScore('TASK-001', 'A', 0.9, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('blocked');
    });

    it('counts blockedTks on role coverage', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [
        makeTks('K0001'), // blocked
        makeTks('K0002'), // accessible
        makeTks('K0003'), // blocked
      ])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
        makeTask('TASK-003', 'C', '/sessions', ['K0003']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.5, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true),
        makeTaskScore('TASK-002', 'B', 0.8),
        makeTaskScore('TASK-003', 'C', 0.1, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const role = matrix.roleCoverages[0];
      expect(role.blockedTks).toBe(2);
      expect(role.accessibleTks).toBe(1);
    });

    it('counts totalBlocked in summary', () => {
      const roles = [
        makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')]),
        makeRole('PD-WRL-004', 'Infra', [makeTks('K0002')]),
      ];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.5, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true),
        makeTaskScore('TASK-002', 'B', 0.8),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.summary.totalBlocked).toBe(1);
    });

    it('uses min-weighted rollup for 3 tasks: (min*2 + sum_others) / (N+1)', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0001']),
        makeTask('TASK-003', 'C', '/sessions', ['K0001']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.90),
        makeTaskScore('TASK-002', 'B', 0.80),
        makeTaskScore('TASK-003', 'C', 0.40),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // tks_score = (0.40*2 + 0.90 + 0.80) / (3+1) = 2.50/4 = 0.625
      expect(matrix.tksCoverages[0].score).toBeCloseTo(0.625, 5);
      expect(matrix.tksCoverages[0].status).toBe('partial');
    });

    it('min-weighted rollup for single task equals composite', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.75)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // (0.75*2) / 2 = 0.75
      expect(matrix.tksCoverages[0].score).toBe(0.75);
    });

    it('no hasCriticalBarrier means normal status classification', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.1, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], false)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].status).toBe('inaccessible');
    });
  });

  describe('US-017: CSV and JSON export updates', () => {
    it('CSV header includes severity_breakdown, nav_complexity, and has_critical_barrier columns', () => {
      const matrix = buildCoverageMatrix([], [], []);
      const csv = generateCoverageCsv(matrix);
      const header = csv.split('\n')[0];

      expect(header).toContain('nav_complexity');
      expect(header).toContain('has_critical_barrier');
      expect(header).toContain('severity_breakdown');
    });

    it('CSV header has correct full column order', () => {
      const matrix = buildCoverageMatrix([], [], []);
      const csv = generateCoverageCsv(matrix);
      const header = csv.split('\n')[0];

      expect(header).toBe(
        'role_id,role_title,tks_id,tks_type,tks_description,status,score,nav_complexity,has_critical_barrier,task_count,severity_breakdown,blocking_issues'
      );
    });

    it('CSV data rows have same number of columns as header', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001'), makeTks('K0002')])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0002']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8, ['Issue A'], 1.0, ['discoverable', 'operable', 'completionFeedback'], false, { critical: 0, serious: 1, moderate: 0, minor: 0 }),
        makeTaskScore('TASK-002', 'B', 0.4, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true, { critical: 1, serious: 0, moderate: 0, minor: 0 }),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const lines = csv.trim().split('\n');
      const headerColCount = lines[0].split(',').length;

      // Each data row should have the same column count as the header
      for (let i = 1; i < lines.length; i++) {
        // Simple split won't work for quoted fields, but with our test data there are no commas in values
        expect(lines[i].split(',').length).toBe(headerColCount);
      }
    });

    it('CSV includes nav_complexity value in data rows', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const dataLine = csv.trim().split('\n')[1];

      // nav_complexity should be present as a decimal
      expect(dataLine).toContain('0.80'); // navComplexity from makeTaskScore (composite > 0.4 → 0.8)
    });

    it('CSV includes has_critical_barrier as true when blocked', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.5, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const dataLine = csv.trim().split('\n')[1];

      expect(dataLine).toContain('true');
      expect(dataLine).toContain('blocked');
    });

    it('CSV includes has_critical_barrier as false when not blocked', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const dataLine = csv.trim().split('\n')[1];

      expect(dataLine).toContain('false');
    });

    it('CSV includes severity_breakdown in data rows', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.5, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true, { critical: 1, serious: 0, moderate: 2, minor: 0 })];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const dataLine = csv.trim().split('\n')[1];

      expect(dataLine).toContain('critical:1 serious:0 moderate:2 minor:0');
    });

    it('TksCoverage includes navComplexity aggregated from task scores', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0001']),
      ];
      // makeTaskScore with composite > 0.4 gives navComplexity = 0.8, composite <= 0.4 gives 0.3
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8), // navComplexity = 0.8
        makeTaskScore('TASK-002', 'B', 0.3), // navComplexity = 0.3
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      // Average navComplexity = (0.8 + 0.3) / 2 = 0.55
      expect(matrix.tksCoverages[0].navComplexity).toBeCloseTo(0.55, 5);
    });

    it('TksCoverage includes hasCriticalBarrier from any mapped task', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0001']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.8, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], false),
        makeTaskScore('TASK-002', 'B', 0.5, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].hasCriticalBarrier).toBe(true);
    });

    it('TksCoverage hasCriticalBarrier is false when no tasks have critical barriers', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.8, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], false)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].hasCriticalBarrier).toBe(false);
    });

    it('TksCoverage includes aggregated severityBreakdown across tasks', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [
        makeTask('TASK-001', 'A', '/sessions', ['K0001']),
        makeTask('TASK-002', 'B', '/sessions', ['K0001']),
      ];
      const scores = [
        makeTaskScore('TASK-001', 'A', 0.5, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true, { critical: 1, serious: 0, moderate: 2, minor: 0 }),
        makeTaskScore('TASK-002', 'B', 0.8, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], false, { critical: 0, serious: 1, moderate: 0, minor: 1 }),
      ];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      expect(matrix.tksCoverages[0].severityBreakdown).toEqual({
        critical: 1,
        serious: 1,
        moderate: 2,
        minor: 1,
      });
    });

    it('unmapped TksCoverage has zero navComplexity, false hasCriticalBarrier, and zero severityBreakdown', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const matrix = buildCoverageMatrix(roles, [], []);

      expect(matrix.tksCoverages[0].navComplexity).toBe(0);
      expect(matrix.tksCoverages[0].hasCriticalBarrier).toBe(false);
      expect(matrix.tksCoverages[0].severityBreakdown).toEqual({
        critical: 0, serious: 0, moderate: 0, minor: 0,
      });
    });

    it('CSV status column contains blocked for blocked TKS items', () => {
      const roles = [makeRole('PD-WRL-001', 'Analyst', [makeTks('K0001')])];
      const tasks = [makeTask('TASK-001', 'A', '/sessions', ['K0001'])];
      const scores = [makeTaskScore('TASK-001', 'A', 0.5, [], 1.0, ['discoverable', 'operable', 'completionFeedback'], true)];

      const matrix = buildCoverageMatrix(roles, tasks, scores);
      const csv = generateCoverageCsv(matrix);
      const dataLine = csv.trim().split('\n')[1];

      expect(dataLine).toContain('blocked');
    });
  });
});
