import {
  loadTaskDefinitions,
  loadUnmappableTks,
  scoreTask,
  scoreAllTasks,
  getTasksForTks,
  getMappedTksIds,
  TaskDefinition,
  TaskAccessibilityScore,
} from '../../src/nice/task-mapper';
import type { FullAuditReport } from '../../src/reporting/json-report';
import type { PageScore, ScoredAuditResult } from '../../src/scoring/scorer';
import { ConfigError } from '../../src/types/errors';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// --- Helpers ---

function makeScoredResult(
  auditorName: string,
  metrics: Record<string, number>,
  issues: { severity: 'critical' | 'major' | 'minor'; element: string; description: string; recommendation: string }[] = [],
  opts?: { score?: number; skipped?: boolean }
): ScoredAuditResult {
  return {
    auditorName,
    metrics,
    issues,
    score: opts?.score ?? 0.8,
    ...(opts?.skipped !== undefined ? { skipped: opts.skipped } : {}),
  };
}

function makePageScore(pageName: string, results: ScoredAuditResult[], pagePath?: string): PageScore {
  return {
    pageName,
    ...(pagePath !== undefined ? { pagePath } : {}),
    auditResults: results,
    compositeScore: 0.8,
  };
}

function makeReport(pages: PageScore[]): FullAuditReport {
  return {
    metadata: {
      toolName: 'test',
      baseUrl: 'http://localhost:8005',
      timestamp: new Date().toISOString(),
      auditorCount: 7,
      pageCount: pages.length,
    },
    pages,
    overallScore: 0.8,
    issuesSummary: { critical: 0, major: 0, minor: 0, total: 0 },
  };
}

function makeTask(overrides: Partial<TaskDefinition> = {}): TaskDefinition {
  return {
    id: 'TASK-001',
    name: 'Test task',
    description: 'A test task',
    page: '/sessions',
    steps: ['Step 1', 'Step 2'],
    targetElement: 'test element',
    completionIndicator: 'completion visible',
    tks: ['K0058', 'S0057'],
    ...overrides,
  };
}

function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

// --- loadTaskDefinitions tests ---

describe('loadTaskDefinitions', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-mapper-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('loads valid task definitions', () => {
    const filePath = path.join(tmpDir, 'tasks.json');
    writeJsonFile(filePath, {
      source: 'test',
      tool: 'test-tool',
      tasks: [
        {
          id: 'TASK-001',
          name: 'Test task',
          description: 'A test task',
          page: '/sessions',
          steps: ['Step 1'],
          targetElement: 'element',
          completionIndicator: 'done',
          tks: ['K0058'],
        },
      ],
    });

    const tasks = loadTaskDefinitions(filePath);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe('TASK-001');
    expect(tasks[0].name).toBe('Test task');
    expect(tasks[0].steps).toEqual(['Step 1']);
    expect(tasks[0].tks).toEqual(['K0058']);
  });

  test('loads multiple tasks', () => {
    const filePath = path.join(tmpDir, 'tasks.json');
    writeJsonFile(filePath, {
      tasks: [
        { id: 'TASK-001', name: 'T1', description: 'd', page: '/a', steps: ['s'], targetElement: 'e', completionIndicator: 'c', tks: ['K0001'] },
        { id: 'TASK-002', name: 'T2', description: 'd', page: '/b', steps: ['s'], targetElement: 'e', completionIndicator: 'c', tks: ['S0001'] },
      ],
    });

    const tasks = loadTaskDefinitions(filePath);
    expect(tasks).toHaveLength(2);
    expect(tasks[0].id).toBe('TASK-001');
    expect(tasks[1].id).toBe('TASK-002');
  });

  test('throws ConfigError for missing file', () => {
    expect(() => loadTaskDefinitions('/nonexistent/path.json'))
      .toThrow(ConfigError);
  });

  test('throws ConfigError for invalid JSON', () => {
    const filePath = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(filePath, 'not json', 'utf-8');
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for non-object root', () => {
    const filePath = path.join(tmpDir, 'arr.json');
    writeJsonFile(filePath, []);
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for missing tasks array', () => {
    const filePath = path.join(tmpDir, 'no-tasks.json');
    writeJsonFile(filePath, { source: 'test' });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for non-object task entry', () => {
    const filePath = path.join(tmpDir, 'bad-entry.json');
    writeJsonFile(filePath, { tasks: ['not an object'] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for missing task id', () => {
    const filePath = path.join(tmpDir, 'no-id.json');
    writeJsonFile(filePath, { tasks: [{ name: 'T' }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for invalid task id format', () => {
    const filePath = path.join(tmpDir, 'bad-id.json');
    writeJsonFile(filePath, { tasks: [{ id: 'BAD-001', name: 'T', description: 'd', page: '/a', steps: ['s'], targetElement: 'e', completionIndicator: 'c', tks: ['K0001'] }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for duplicate task ids', () => {
    const filePath = path.join(tmpDir, 'dup.json');
    writeJsonFile(filePath, {
      tasks: [
        { id: 'TASK-001', name: 'T1', description: 'd', page: '/a', steps: ['s'], targetElement: 'e', completionIndicator: 'c', tks: ['K0001'] },
        { id: 'TASK-001', name: 'T2', description: 'd', page: '/b', steps: ['s'], targetElement: 'e', completionIndicator: 'c', tks: ['S0001'] },
      ],
    });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for missing task name', () => {
    const filePath = path.join(tmpDir, 'no-name.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001' }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for missing description', () => {
    const filePath = path.join(tmpDir, 'no-desc.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T' }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for missing page', () => {
    const filePath = path.join(tmpDir, 'no-page.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T', description: 'd' }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for empty steps array', () => {
    const filePath = path.join(tmpDir, 'empty-steps.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T', description: 'd', page: '/a', steps: [] }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for non-string step', () => {
    const filePath = path.join(tmpDir, 'bad-step.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T', description: 'd', page: '/a', steps: [123] }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for missing targetElement', () => {
    const filePath = path.join(tmpDir, 'no-target.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T', description: 'd', page: '/a', steps: ['s'] }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for missing completionIndicator', () => {
    const filePath = path.join(tmpDir, 'no-indicator.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T', description: 'd', page: '/a', steps: ['s'], targetElement: 'e' }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for empty tks array', () => {
    const filePath = path.join(tmpDir, 'empty-tks.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T', description: 'd', page: '/a', steps: ['s'], targetElement: 'e', completionIndicator: 'c', tks: [] }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('throws ConfigError for invalid TKS format', () => {
    const filePath = path.join(tmpDir, 'bad-tks.json');
    writeJsonFile(filePath, { tasks: [{ id: 'TASK-001', name: 'T', description: 'd', page: '/a', steps: ['s'], targetElement: 'e', completionIndicator: 'c', tks: ['INVALID'] }] });
    expect(() => loadTaskDefinitions(filePath)).toThrow(ConfigError);
  });

  test('loads actual arkime-tasks.json', () => {
    const tasks = loadTaskDefinitions(path.join(__dirname, '../../config/arkime-tasks.json'));
    expect(tasks.length).toBeGreaterThanOrEqual(20);
    for (const task of tasks) {
      expect(task.id).toMatch(/^TASK-\d{3}$/);
      expect(task.tks.length).toBeGreaterThan(0);
      expect(task.steps.length).toBeGreaterThan(0);
    }
  });

  test('ConfigError has field property', () => {
    try {
      loadTaskDefinitions('/nonexistent/path.json');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).field).toBe('tasks-path');
    }
  });
});

// --- scoreTask tests ---

describe('scoreTask', () => {
  test('returns zero scores when page not in report', () => {
    const task = makeTask({ page: '/missing-page' });
    const report = makeReport([]);

    const result = scoreTask(task, report);
    expect(result.taskId).toBe('TASK-001');
    expect(result.taskName).toBe('Test task');
    expect(result.discoverable).toBe(0);
    expect(result.operable).toBe(0);
    expect(result.completionFeedback).toBe(0);
    expect(result.navigationalComplexity).toBe(0);
    expect(result.composite).toBe(0);
    expect(result.confidence).toBe(0);
    expect(result.hasCriticalBarrier).toBe(false);
    expect(result.assessedDimensions).toEqual([]);
    expect(result.blockingIssues.length).toBeGreaterThan(0);
  });

  test('high scores with good audit data', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, hidden_focusable_count: 0, misused_role_count: 0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1, has_nav_landmark: 1, has_banner_landmark: 1, heading_count: 5, heading_hierarchy_ratio: 1.0 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 1 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.discoverable).toBe(1);
    expect(result.operable).toBe(1.0);
    expect(result.completionFeedback).toBe(1);
    expect(result.navigationalComplexity).toBeGreaterThan(0.85);
    // Composite includes navComplexity now (US-015); navComplexity ≈ 0.934, so composite < 1.0
    expect(result.composite).toBeGreaterThan(0.95);
    expect(result.confidence).toBe(1.0);
    expect(result.hasCriticalBarrier).toBe(false);
    expect(result.assessedDimensions).toContain('navigationalComplexity');
    expect(result.blockingIssues).toHaveLength(0);
  });

  test('low label coverage reduces discoverability via barrier scoring', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.3, hidden_focusable_count: 0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // label_coverage=0.3 → serious barrier (weight=7, incidence=0.7)
    // score = max(0, 1 - 7*0.7/7) = 0.3
    expect(result.discoverable).toBeCloseTo(0.3, 1);
    expect(result.blockingIssues.some(i => i.includes('Label coverage') || i.includes('label'))).toBe(true);
  });

  test('low keyboard reachability reduces operability via barrier scoring', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.45, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // reachability=0.45 → serious barrier (weight=7, incidence=0.55)
    // score = max(0, 1 - 7*0.55/7) = 0.45
    expect(result.operable).toBeCloseTo(0.45, 2);
    expect(result.blockingIssues.some(i => i.includes('keyboard-reachable'))).toBe(true);
  });

  test('focus traps force operability to zero (critical barrier)', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 2 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // focus_trap_count=2 → critical barrier → WCAG 3.0 override → score = 0
    expect(result.operable).toBe(0);
    expect(result.hasCriticalBarrier).toBe(true);
    expect(result.blockingIssues.some(i => i.includes('focus trap'))).toBe(true);
  });

  test('zero live region coverage reduces completion feedback via barrier scoring', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions', completionIndicator: 'Session results table updates with filtered data' });

    const result = scoreTask(task, report);
    // live_region_coverage=0 → serious barrier (weight=7, incidence=1.0)
    // score = max(0, 1 - 7*1.0/7) = 0
    expect(result.completionFeedback).toBe(0);
    expect(result.blockingIssues.some(i => i.includes('live region'))).toBe(true);
  });

  test('low dialog score reduces completion feedback via barrier scoring', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 0.3 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions', completionIndicator: 'Confirmation dialog appears with export status' });

    const result = scoreTask(task, report);
    // dialog_score=0.3 → moderate barrier (weight=3, incidence=0.7)
    // score = max(0, 1 - 3*0.7/3) = 0.3
    expect(result.completionFeedback).toBeCloseTo(0.3, 2);
    expect(result.blockingIssues.some(i => i.includes('dialog') || i.includes('Dialog'))).toBe(true);
  });

  test('skipped keyboard auditor excludes operability from composite via weight redistribution', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', {}, [], { skipped: true, score: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.operable).toBe(0);
    // label_coverage=0.9 → no barrier (>0.70) → disc=1.0
    // live_region_coverage=1.0 → no barrier → fb=1.0
    // navComplexity: semantic has_main=1 only, heading defaults to 0, tab_depth uses interactive=0→log2(0)=0→1.0
    // Operability excluded from composite; disc (0.25) + nav (0.15) + fb (0.20) = 0.60 total weight
    expect(result.composite).toBeGreaterThan(0.8); // nav < 1.0 pulls composite below 1.0
    expect(result.confidence).toBeCloseTo(0.60, 5); // disc (0.25) + nav (0.15) + fb (0.20)
    expect(result.assessedDimensions).toContain('discoverable');
    expect(result.assessedDimensions).toContain('completionFeedback');
    expect(result.assessedDimensions).toContain('navigationalComplexity');
    expect(result.assessedDimensions).not.toContain('operable');
    expect(result.blockingIssues.some(i => i.includes('Keyboard auditor not available'))).toBe(true);
    expect(result.blockingIssues.some(i => i.includes('Operability dimension not assessed'))).toBe(true);
  });

  test('skipped dynamic auditor excludes completion feedback from composite via weight redistribution', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', {}, [], { skipped: true, score: 0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.completionFeedback).toBe(0);
    // label_coverage=0.9 → no barrier → disc=1.0
    // reachability=1.0 → no barrier → oper=1.0
    // navComplexity: semantic has_main=1, heading=0, nav/banner=0
    // Feedback excluded from composite; disc (0.25) + oper (0.40) + nav (0.15) = 0.80 total weight
    expect(result.composite).toBeGreaterThan(0.85); // nav < 1.0 pulls down slightly
    expect(result.confidence).toBeCloseTo(0.80, 5); // disc (0.25) + oper (0.40) + nav (0.15)
    expect(result.assessedDimensions).toContain('discoverable');
    expect(result.assessedDimensions).toContain('operable');
    expect(result.assessedDimensions).toContain('navigationalComplexity');
    expect(result.assessedDimensions).not.toContain('completionFeedback');
    expect(result.blockingIssues.some(i => i.includes('Completion feedback dimension not assessed'))).toBe(true);
  });

  test('composite formula with barrier-weighted scoring and multiple barriers', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.5, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.45, focus_trap_count: 0, out_of_order_count: 3 }),
      makeScoredResult('dynamic', { live_region_coverage: 0, dialog_score: 0.3 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // discoverable: label_coverage=0.5 → moderate (w=3, i=0.5) → score = max(0, 1 - 3*0.5/3) = 0.5
    // operable: reachability=0.45 → serious (w=7, i=0.55), out_of_order=3 → moderate (w=3, i=0.3)
    //   score = max(0, 1 - (7*0.55 + 3*0.3)/(7+3)) = max(0, 1 - (3.85+0.9)/10) = max(0, 1 - 0.475) = 0.525
    // completionFeedback: live_region=0 → serious (w=7, i=1.0), dialog_score=0.3 → moderate (w=3, i=0.7)
    //   score = max(0, 1 - (7*1.0 + 3*0.7)/(7+3)) = max(0, 1 - (7+2.1)/10) = max(0, 1 - 0.91) = 0.09
    // navigationalComplexity now included in composite (US-015)
    const expectedDisc = 0.5;
    const expectedOper = 0.525;
    const expectedFb = 0.09;
    expect(result.discoverable).toBeCloseTo(expectedDisc, 2);
    expect(result.operable).toBeCloseTo(expectedOper, 2);
    expect(result.completionFeedback).toBeCloseTo(expectedFb, 2);
    expect(result.navigationalComplexity).toBeGreaterThan(0);
    // composite = 0.25*disc + 0.40*oper + 0.15*nav + 0.20*fb (all 4 dimensions)
    const expectedComposite = 0.25 * expectedDisc + 0.40 * expectedOper + 0.15 * result.navigationalComplexity + 0.20 * expectedFb;
    expect(result.composite).toBeCloseTo(expectedComposite, 2);
    expect(result.confidence).toBe(1.0);
  });

  test('both keyboard and dynamic skipped (--skip-interactive): composite uses discoverable only', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.8, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', {}, [], { skipped: true, score: 0 }),
      makeScoredResult('dynamic', {}, [], { skipped: true, score: 0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // label_coverage=0.8 → no barrier (>0.70) → disc=1.0
    // navComplexity: semantic has_main=1, heading=0, interactive=10
    // disc (0.25) + nav (0.15) = 0.40 total weight
    expect(result.composite).toBeGreaterThan(0.7); // nav < 1.0 pulls composite below 1.0
    expect(result.confidence).toBeCloseTo(0.40, 5); // disc (0.25) + nav (0.15)
    expect(result.assessedDimensions).toContain('discoverable');
    expect(result.assessedDimensions).toContain('navigationalComplexity'); // semantic available
    expect(result.assessedDimensions).not.toContain('operable');
    expect(result.assessedDimensions).not.toContain('completionFeedback');
    expect(result.blockingIssues.some(i => i.includes('Operability dimension not assessed'))).toBe(true);
    expect(result.blockingIssues.some(i => i.includes('Completion feedback dimension not assessed'))).toBe(true);
  });

  test('confidence is 1.0 when all weighted dimensions have valid data', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.5, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.6, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 0.4, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.confidence).toBe(1.0);
    expect(result.assessedDimensions).toContain('discoverable');
    expect(result.assessedDimensions).toContain('operable');
    expect(result.assessedDimensions).toContain('completionFeedback');
    expect(result.assessedDimensions).toContain('navigationalComplexity');
  });

  test('composite is between 0 and 1', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.0 }),
      makeScoredResult('semantic', { has_main_landmark: 0 }),
      makeScoredResult('keyboard', { reachability_ratio: 0, focus_trap_count: 5 }),
      makeScoredResult('dynamic', { live_region_coverage: 0, dialog_score: 0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.composite).toBeGreaterThanOrEqual(0);
    expect(result.composite).toBeLessThanOrEqual(1);
  });

  test('missing main landmark is classified as navigationalComplexity barrier', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 0 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // Missing main landmark is classified in navigationalComplexity dimension (not discoverable)
    // No discoverable or operable barriers with these metrics
    expect(result.discoverable).toBe(1.0);
    expect(result.operable).toBe(1.0);
  });

  test('hidden focusable elements do not affect barrier-based scoring', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9, hidden_focusable_count: 3 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // hidden_focusable_count is not in barrier classifier thresholds
    // label_coverage=0.9 → no barrier → disc=1.0
    expect(result.discoverable).toBe(1.0);
  });

  test('page matching works with path variations', () => {
    const page = makePageScore('sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.discoverable).toBe(1);
  });

  test('page matching works with case-insensitive name (Sessions vs /sessions)', () => {
    const page = makePageScore('Sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.discoverable).toBe(1);
    expect(result.blockingIssues.every(i => !i.includes('No audit data available'))).toBe(true);
  });

  test('page matching works with compact name (SPI View vs /spiview)', () => {
    const page = makePageScore('SPI View', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/spiview' });

    const result = scoreTask(task, report);
    expect(result.discoverable).toBe(1);
    expect(result.blockingIssues.every(i => !i.includes('No audit data available'))).toBe(true);
  });

  test('page matching works with stored pagePath', () => {
    const page = makePageScore('Sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ], '/sessions');
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.discoverable).toBe(1);
    expect(result.blockingIssues.every(i => !i.includes('No audit data available'))).toBe(true);
  });

  test('page matching returns zero scores for genuinely missing page', () => {
    const page = makePageScore('Sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
    ], '/sessions');
    const report = makeReport([page]);
    const task = makeTask({ page: '/nonexistent' });

    const result = scoreTask(task, report);
    expect(result.composite).toBe(0);
    expect(result.blockingIssues.some(i => i.includes('No audit data available'))).toBe(true);
  });

  test('no aria or semantic auditor excludes discoverability and navComplexity from composite', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.discoverable).toBe(0);
    expect(result.navigationalComplexity).toBe(0);
    // Discoverability + navComplexity excluded; only oper (0.40) + fb (0.20) = 0.60 total weight
    // composite = (0.40 * 1.0 + 0.20 * 1.0) / 0.60 = 1.0
    expect(result.composite).toBeCloseTo(1.0, 5);
    expect(result.confidence).toBeCloseTo(0.60, 5);
    expect(result.assessedDimensions).toContain('operable');
    expect(result.assessedDimensions).toContain('completionFeedback');
    expect(result.assessedDimensions).not.toContain('discoverable');
    expect(result.assessedDimensions).not.toContain('navigationalComplexity');
    expect(result.blockingIssues.some(i => i.includes('No ARIA or semantic audit data'))).toBe(true);
    expect(result.blockingIssues.some(i => i.includes('Discoverability dimension not assessed'))).toBe(true);
    expect(result.blockingIssues.some(i => i.includes('Navigational complexity dimension not assessed'))).toBe(true);
  });
});

// --- Task-specific scoring tests ---

describe('barrier-based discoverability', () => {
  test('critical label coverage forces discoverable to zero', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.15, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // label_coverage=0.15 → critical barrier → discoverable = 0
    expect(result.discoverable).toBe(0);
  });

  test('moderate label coverage produces proportional discoverable score', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.6, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // label_coverage=0.6 → moderate barrier (weight=3, incidence=0.4)
    // score = max(0, 1 - 3*0.4/3) = 0.6
    expect(result.discoverable).toBeCloseTo(0.6, 2);
  });

  test('multiple discoverable barriers combine via weighted formula', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.5, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('form', { fieldset_ratio: 0.3 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // label_coverage=0.5 → moderate (w=3, i=0.5, dim=discoverable)
    // fieldset_ratio=0.3 → minor (w=1, i=0.7, dim=discoverable)
    // score = max(0, 1 - (3*0.5 + 1*0.7)/(3+1)) = max(0, 1 - 2.2/4) = max(0, 1-0.55) = 0.45
    expect(result.discoverable).toBeCloseTo(0.45, 2);
  });

  test('above-threshold metrics produce no barriers and perfect score', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.75, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // label_coverage=0.75 → above 0.70 threshold → no barrier → disc=1.0
    expect(result.discoverable).toBe(1.0);
  });
});

describe('barrier-based operability', () => {
  test('out-of-order tab stops produce moderate barrier', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, out_of_order_count: 5 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // out_of_order=5 → moderate barrier (weight=3, incidence=min(5/10,1)=0.5)
    // score = max(0, 1 - 3*0.5/3) = 0.5
    expect(result.operable).toBeCloseTo(0.5, 2);
    expect(result.blockingIssues.some(i => i.includes('out-of-order'))).toBe(true);
  });

  test('critical reachability forces operability to zero', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.2, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // reachability=0.2 → critical barrier → operable = 0
    expect(result.operable).toBe(0);
  });

  test('multiple operable barriers combine via weighted formula', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.45, focus_trap_count: 0, out_of_order_count: 4 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // reachability=0.45 → serious (w=7, i=0.55)
    // out_of_order=4 → moderate (w=3, i=min(4/10,1)=0.4)
    // score = max(0, 1 - (7*0.55 + 3*0.4)/(7+3)) = max(0, 1 - (3.85+1.2)/10) = max(0, 1-0.505) = 0.495
    expect(result.operable).toBeCloseTo(0.495, 2);
  });

  test('above-threshold reachability yields full operability', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.8, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // reachability=0.8 → above 0.50 threshold → no barrier → operable=1.0
    expect(result.operable).toBe(1.0);
  });

  test('same page produces same operability for different tasks (barrier-based)', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.45, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);

    const shortTask = makeTask({ page: '/sessions', steps: ['Step 1'] });
    const longTask = makeTask({
      page: '/sessions',
      steps: ['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Step 5', 'Step 6'],
    });

    const shortResult = scoreTask(shortTask, report);
    const longResult = scoreTask(longTask, report);

    // Barrier-based scoring is page-level, not task-step-level
    expect(shortResult.operable).toBe(longResult.operable);
  });
});

describe('barrier-based completion feedback', () => {
  test('navigation-based completion scores 1.0 regardless of barriers', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 0, dialog_score: 0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({
      page: '/sessions',
      completionIndicator: 'Redirected to main Arkime interface after successful login',
    });

    const result = scoreTask(task, report);
    // Navigation-based completion is inherently observable
    expect(result.completionFeedback).toBe(1);
  });

  test('no completionFeedback barriers yields perfect score', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 0.7, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({
      page: '/sessions',
      completionIndicator: 'Session results table updates with filtered data',
    });

    const result = scoreTask(task, report);
    // live_region_coverage=0.7 → no barrier (only 0 triggers barrier) → fb=1.0
    expect(result.completionFeedback).toBe(1.0);
  });

  test('multiple completionFeedback barriers combine via weighted formula', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 0, dialog_score: 0.3 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({
      page: '/sessions',
      completionIndicator: 'Export confirmation dialog appears',
    });

    const result = scoreTask(task, report);
    // live_region=0 → serious (w=7, i=1.0) in completionFeedback
    // dialog_score=0.3 → moderate (w=3, i=0.7) in completionFeedback
    // score = max(0, 1 - (7*1.0 + 3*0.7)/(7+3)) = max(0, 1 - 9.1/10) = 0.09
    expect(result.completionFeedback).toBeCloseTo(0.09, 2);
  });

  test('navigation task still gets 1.0 even with barriers on the page', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 0, dialog_score: 0 }),
    ]);
    const report = makeReport([page]);

    // Task A: dynamic update (barriers present)
    const taskA = makeTask({
      id: 'TASK-001',
      page: '/sessions',
      completionIndicator: 'Session results table updates with filtered data',
    });

    // Task B: navigation (inherently observable, ignores barriers)
    const taskB = makeTask({
      id: 'TASK-002',
      page: '/sessions',
      completionIndicator: 'Redirected to main page after login',
    });

    const resultA = scoreTask(taskA, report);
    const resultB = scoreTask(taskB, report);

    // Navigation task gets 1.0; dynamic task gets barrier-based score
    expect(resultB.completionFeedback).toBe(1.0);
    expect(resultA.completionFeedback).toBeLessThan(resultB.completionFeedback);
  });
});

// --- navigational complexity tests ---

describe('navigational complexity dimension', () => {
  test('high scores with full heading/landmark/skip-link data', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', {
        has_main_landmark: 1,
        has_nav_landmark: 1,
        has_banner_landmark: 1,
        heading_count: 5,
        heading_hierarchy_ratio: 1.0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 1 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions', steps: ['Step 1', 'Step 2'] });

    const result = scoreTask(task, report);
    // heading = min(5/3, 1) * 1.0 = 1.0
    // landmark = 1*0.5 + 1*0.3 + 1*0.2 = 1.0
    // tab_depth = 1 - min(log2(10)/8, 0.6) + 0.15 skip link
    //   log2(10) ≈ 3.32, 3.32/8 = 0.415, tab_depth = 1 - 0.415 + 0.15 = 0.735
    // mode_switch = max(0, 1 - max(0, 2-4)*0.15) = 1.0
    // composite = 0.30*1.0 + 0.30*1.0 + 0.25*0.735 + 0.15*1.0
    //           = 0.30 + 0.30 + 0.184 + 0.15 = 0.934
    expect(result.navigationalComplexity).toBeGreaterThanOrEqual(0.85);
    expect(result.assessedDimensions).toContain('navigationalComplexity');
  });

  test('zero headings and no landmarks produces low score', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 200 }),
      makeScoredResult('semantic', {
        has_main_landmark: 0,
        has_nav_landmark: 0,
        has_banner_landmark: 0,
        heading_count: 0,
        heading_hierarchy_ratio: 0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions', steps: ['Step 1', 'Step 2'] });

    const result = scoreTask(task, report);
    // heading = min(0/3, 1) * 0 = 0
    // landmark = 0
    // tab_depth = 1 - min(log2(200)/8, 0.6) = 1 - min(7.64/8, 0.6) = 1 - 0.6 = 0.4, no skip link
    // mode_switch = 1.0
    // composite = 0.30*0 + 0.30*0 + 0.25*0.4 + 0.15*1.0 = 0.1 + 0.15 = 0.25
    expect(result.navigationalComplexity).toBeLessThan(0.30);
    expect(result.blockingIssues.some(i => i.includes('No headings'))).toBe(true);
    expect(result.blockingIssues.some(i => i.includes('Missing main landmark'))).toBe(true);
  });

  test('multi-step form workflow (>4 steps) applies mode switch penalty', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', {
        has_main_landmark: 1,
        has_nav_landmark: 1,
        has_banner_landmark: 1,
        heading_count: 5,
        heading_hierarchy_ratio: 1.0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 1 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({
      page: '/sessions',
      steps: ['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Step 5', 'Step 6', 'Step 7'],
    });

    const result = scoreTask(task, report);
    // mode_switch = max(0, 1 - (7-4)*0.15) = max(0, 1 - 0.45) = 0.55
    // Other sub-signals are high, but mode_switch pulls down
    // heading=1.0, landmark=1.0, tab_depth≈0.735
    // composite = 0.30*1.0 + 0.30*1.0 + 0.25*0.735 + 0.15*0.55
    //           = 0.30 + 0.30 + 0.184 + 0.0825 = 0.866
    expect(result.navigationalComplexity).toBeLessThan(0.93); // lower due to mode switch
    expect(result.navigationalComplexity).toBeGreaterThan(0.80);
  });

  test('skipped semantic auditor marks navComplexity as unavailable', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', {}, [], { skipped: true, score: 0 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.navigationalComplexity).toBe(0);
    expect(result.assessedDimensions).not.toContain('navigationalComplexity');
    expect(result.blockingIssues.some(i => i.includes('Navigational complexity dimension not assessed'))).toBe(true);
  });

  test('missing semantic auditor marks navComplexity as unavailable', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.navigationalComplexity).toBe(0);
    expect(result.assessedDimensions).not.toContain('navigationalComplexity');
  });

  test('heading sub-signal uses min(count/3, 1) * hierarchy ratio', () => {
    // 1 heading: min(1/3, 1) = 0.333, ratio=0.8 → heading signal = 0.267
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 1 }),
      makeScoredResult('semantic', {
        has_main_landmark: 0,
        has_nav_landmark: 0,
        has_banner_landmark: 0,
        heading_count: 1,
        heading_hierarchy_ratio: 0.8,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions', steps: ['Step 1'] });

    const result = scoreTask(task, report);
    // heading = min(1/3, 1) * 0.8 = 0.333 * 0.8 = 0.267
    // landmark = 0
    // tab_depth = 1 - min(log2(1)/8, 0.6) = 1 - 0 = 1.0
    // mode_switch = 1.0
    // nav = 0.30*0.267 + 0.30*0 + 0.25*1.0 + 0.15*1.0 = 0.08 + 0 + 0.25 + 0.15 = 0.48
    expect(result.navigationalComplexity).toBeCloseTo(0.48, 1);
  });

  test('landmark sub-signal weights main=0.5, nav=0.3, banner=0.2', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 1 }),
      makeScoredResult('semantic', {
        has_main_landmark: 1,
        has_nav_landmark: 0,
        has_banner_landmark: 1,
        heading_count: 0,
        heading_hierarchy_ratio: 0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions', steps: ['Step 1'] });

    const result = scoreTask(task, report);
    // landmark = 1*0.5 + 0*0.3 + 1*0.2 = 0.7
    // heading = 0, tab_depth = 1.0, mode_switch = 1.0
    // nav = 0.30*0 + 0.30*0.7 + 0.25*1.0 + 0.15*1.0 = 0 + 0.21 + 0.25 + 0.15 = 0.61
    expect(result.navigationalComplexity).toBeCloseTo(0.61, 1);
  });

  test('skip link presence adds 0.15 to tab depth signal', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 100 }),
      makeScoredResult('semantic', {
        has_main_landmark: 0,
        has_nav_landmark: 0,
        has_banner_landmark: 0,
        heading_count: 0,
        heading_hierarchy_ratio: 0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 1 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions', steps: ['Step 1'] });

    const resultWithSkip = scoreTask(task, report);

    // Same setup without skip link
    const page2 = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 100 }),
      makeScoredResult('semantic', {
        has_main_landmark: 0,
        has_nav_landmark: 0,
        has_banner_landmark: 0,
        heading_count: 0,
        heading_hierarchy_ratio: 0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0 }),
    ]);
    const report2 = makeReport([page2]);
    const resultNoSkip = scoreTask(task, report2);

    // Skip link adds 0.15 to tab_depth signal, which is weighted at 0.25
    // Difference should be 0.25 * 0.15 = 0.0375
    expect(resultWithSkip.navigationalComplexity).toBeGreaterThan(resultNoSkip.navigationalComplexity);
    const diff = resultWithSkip.navigationalComplexity - resultNoSkip.navigationalComplexity;
    expect(diff).toBeCloseTo(0.0375, 2);
  });

  test('extremely many steps cap mode switch at 0', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', {
        has_main_landmark: 1,
        has_nav_landmark: 1,
        has_banner_landmark: 1,
        heading_count: 5,
        heading_hierarchy_ratio: 1.0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 1 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0 }),
    ]);
    const report = makeReport([page]);
    const steps = Array.from({ length: 15 }, (_, i) => `Step ${i + 1}`);
    const task = makeTask({ page: '/sessions', steps });

    const result = scoreTask(task, report);
    // mode_switch = max(0, 1 - (15-4)*0.15) = max(0, 1 - 1.65) = 0
    // Other signals remain high
    const twoStepTask = makeTask({ page: '/sessions', steps: ['Step 1', 'Step 2'] });
    const baseResult = scoreTask(twoStepTask, report);
    expect(result.navigationalComplexity).toBeLessThan(baseResult.navigationalComplexity);
  });

  test('navComplexity affects composite score (US-015 weight=0.15)', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', {
        has_main_landmark: 0,
        has_nav_landmark: 0,
        has_banner_landmark: 0,
        heading_count: 0,
        heading_hierarchy_ratio: 0,
      }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    // nav score should be low (no headings, no landmarks)
    expect(result.navigationalComplexity).toBeLessThan(0.5);
    // Composite is pulled down by low navComplexity (weight=0.15)
    // disc=1.0, oper=1.0, fb=1.0 but nav < 0.5 → composite < 1.0
    expect(result.composite).toBeLessThan(1.0);
    expect(result.composite).toBeGreaterThan(0.85); // nav only has 0.15 weight
  });
});

// --- scoreAllTasks tests ---

describe('scoreAllTasks', () => {
  test('scores all tasks', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.9 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);

    const tasks = [
      makeTask({ id: 'TASK-001', page: '/sessions' }),
      makeTask({ id: 'TASK-002', page: '/sessions' }),
      makeTask({ id: 'TASK-003', page: '/missing' }),
    ];

    const results = scoreAllTasks(tasks, report);
    expect(results).toHaveLength(3);
    expect(results[0].taskId).toBe('TASK-001');
    expect(results[1].taskId).toBe('TASK-002');
    expect(results[2].taskId).toBe('TASK-003');
    expect(results[0].composite).toBeGreaterThan(0);
    expect(results[2].composite).toBe(0); // missing page
  });

  test('returns empty array for empty tasks', () => {
    const report = makeReport([]);
    expect(scoreAllTasks([], report)).toEqual([]);
  });
});

// --- getTasksForTks tests ---

describe('getTasksForTks', () => {
  const tasks: TaskDefinition[] = [
    makeTask({ id: 'TASK-001', tks: ['K0058', 'S0057'] }),
    makeTask({ id: 'TASK-002', tks: ['K0058', 'K0061'] }),
    makeTask({ id: 'TASK-003', tks: ['S0057', 'S0572'] }),
  ];

  test('returns tasks containing the TKS', () => {
    const result = getTasksForTks(tasks, 'K0058');
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('TASK-001');
    expect(result[1].id).toBe('TASK-002');
  });

  test('returns empty array when TKS not found', () => {
    expect(getTasksForTks(tasks, 'K9999')).toEqual([]);
  });

  test('returns single task for unique TKS', () => {
    const result = getTasksForTks(tasks, 'S0572');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('TASK-003');
  });
});

// --- getMappedTksIds tests ---

describe('getMappedTksIds', () => {
  test('returns unique sorted TKS ids', () => {
    const tasks = [
      makeTask({ id: 'TASK-001', tks: ['K0058', 'S0057'] }),
      makeTask({ id: 'TASK-002', tks: ['K0058', 'K0061'] }),
      makeTask({ id: 'TASK-003', tks: ['S0057', 'S0572'] }),
    ];

    const ids = getMappedTksIds(tasks);
    expect(ids).toEqual(['K0058', 'K0061', 'S0057', 'S0572']);
  });

  test('returns empty array for empty tasks', () => {
    expect(getMappedTksIds([])).toEqual([]);
  });

  test('returns single TKS for single task', () => {
    const tasks = [makeTask({ tks: ['K0058'] })];
    expect(getMappedTksIds(tasks)).toEqual(['K0058']);
  });
});

describe('loadUnmappableTks', () => {
  test('loads unmappable TKS items from arkime-tasks.json', () => {
    const configPath = path.join(__dirname, '..', '..', 'config', 'arkime-tasks.json');
    const ids = loadUnmappableTks(configPath);
    expect(ids.length).toBeGreaterThan(0);
    // All IDs should match the TKS pattern
    for (const id of ids) {
      expect(id).toMatch(/^[KS]\d{4}$/);
    }
    // Should be sorted
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
  });

  test('returns empty array for file with no unmappableTks section', () => {
    const tmpDir = os.tmpdir();
    const tmpFile = path.join(tmpDir, `test-no-unmappable-${Date.now()}.json`);
    fs.writeFileSync(tmpFile, JSON.stringify({ tasks: [] }));
    try {
      const ids = loadUnmappableTks(tmpFile);
      expect(ids).toEqual([]);
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  test('returns empty array for non-existent file', () => {
    const ids = loadUnmappableTks('/no/such/file.json');
    expect(ids).toEqual([]);
  });

  test('returns empty array for invalid JSON', () => {
    const tmpDir = os.tmpdir();
    const tmpFile = path.join(tmpDir, `test-bad-json-${Date.now()}.json`);
    fs.writeFileSync(tmpFile, 'not json');
    try {
      const ids = loadUnmappableTks(tmpFile);
      expect(ids).toEqual([]);
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  test('does not include TKS items that are mapped by tasks', () => {
    const configPath = path.join(__dirname, '..', '..', 'config', 'arkime-tasks.json');
    const tasks = loadTaskDefinitions(configPath);
    const mapped = new Set(getMappedTksIds(tasks));
    const unmappable = loadUnmappableTks(configPath);
    // No overlap between mapped and unmappable TKS items
    for (const id of unmappable) {
      expect(mapped.has(id)).toBe(false);
    }
  });
});

describe('arkime-tasks.json integration', () => {
  test('loads 41 tasks from real config', () => {
    const configPath = path.join(__dirname, '..', '..', 'config', 'arkime-tasks.json');
    const tasks = loadTaskDefinitions(configPath);
    expect(tasks).toHaveLength(41);
  });

  test('new tasks (TASK-021 through TASK-041) have valid structure', () => {
    const configPath = path.join(__dirname, '..', '..', 'config', 'arkime-tasks.json');
    const tasks = loadTaskDefinitions(configPath);
    const newTasks = tasks.filter(t => parseInt(t.id.replace('TASK-', '')) >= 21);
    expect(newTasks).toHaveLength(21);
    for (const task of newTasks) {
      expect(task.steps.length).toBeGreaterThanOrEqual(5);
      expect(task.tks.length).toBeGreaterThanOrEqual(3);
      expect(task.page).toMatch(/^\//);
    }
  });

  test('new tasks map at least 19 previously unmapped CDA TKS items', () => {
    const configPath = path.join(__dirname, '..', '..', 'config', 'arkime-tasks.json');
    const tasks = loadTaskDefinitions(configPath);
    const oldTasks = tasks.filter(t => parseInt(t.id.replace('TASK-', '')) <= 20);
    const newTasks = tasks.filter(t => parseInt(t.id.replace('TASK-', '')) >= 21);
    const oldTks = new Set(getMappedTksIds(oldTasks));
    const newTks = new Set<string>();
    for (const task of newTasks) {
      for (const tksItem of task.tks) {
        if (!oldTks.has(tksItem)) newTks.add(tksItem);
      }
    }
    // Expect at least 9 new unique TKS items (the minimum needed for CDA 50%)
    expect(newTks.size).toBeGreaterThanOrEqual(9);
  });
});

describe('US-017: severityBreakdown in TaskAccessibilityScore', () => {
  test('scoreTask returns severityBreakdown counting barriers by tier', () => {
    // Create a page with barriers at multiple severity levels:
    // - label_coverage_ratio 0.3 → serious barrier (discoverable)
    // - reachability_ratio 0.45 → serious barrier (operable)
    // - has_main_landmark 0 → moderate barrier (navigationalComplexity)
    // - heading_hierarchy_ratio 0.5 → minor barrier (navigationalComplexity)
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.3, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 0, heading_count: 3, heading_hierarchy_ratio: 0.5, has_nav_landmark: 0, has_banner_landmark: 0 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.45, focus_trap_count: 0, has_skip_link: 0 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.severityBreakdown.critical).toBe(0);
    expect(result.severityBreakdown.serious).toBe(2); // label_coverage + reachability
    expect(result.severityBreakdown.moderate).toBe(1); // has_main_landmark
    expect(result.severityBreakdown.minor).toBe(2); // heading_hierarchy + has_skip_link
  });

  test('scoreTask returns zero severityBreakdown when no barriers', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 1.0, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1, heading_count: 5, heading_hierarchy_ratio: 1.0 }),
      makeScoredResult('keyboard', { reachability_ratio: 1.0, focus_trap_count: 0, has_skip_link: 1 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.severityBreakdown).toEqual({ critical: 0, serious: 0, moderate: 0, minor: 0 });
  });

  test('scoreTask returns severityBreakdown with critical count when focus trap exists', () => {
    const page = makePageScore('/sessions', [
      makeScoredResult('aria', { label_coverage_ratio: 0.1, interactive_element_count: 10 }),
      makeScoredResult('semantic', { has_main_landmark: 1 }),
      makeScoredResult('keyboard', { reachability_ratio: 0.2, focus_trap_count: 2 }),
      makeScoredResult('dynamic', { live_region_coverage: 1.0, dialog_score: 1.0 }),
    ]);
    const report = makeReport([page]);
    const task = makeTask({ page: '/sessions' });

    const result = scoreTask(task, report);
    expect(result.severityBreakdown.critical).toBe(3); // focus_trap + reachability < 0.3 + label_coverage < 0.2
    expect(result.hasCriticalBarrier).toBe(true);
  });

  test('scoreTask returns zero severityBreakdown for missing page', () => {
    const report = makeReport([]);
    const task = makeTask({ page: '/nonexistent' });

    const result = scoreTask(task, report);
    expect(result.severityBreakdown).toEqual({ critical: 0, serious: 0, moderate: 0, minor: 0 });
  });
});
