import { ariaAuditor } from '../../src/auditors/aria-auditor';
import type { PageAuditContext } from '../../src/types/context';

const mockEvaluate = jest.fn();

function makeContext(evaluateResult: unknown): PageAuditContext {
  return {
    url: 'https://example.com',
    pageName: 'test',
    accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
    domContent: '<html></html>',
    page: {
      evaluate: mockEvaluate.mockResolvedValue(evaluateResult),
    } as unknown as PageAuditContext['page'],
    timestamp: new Date().toISOString(),
  };
}

/** Default "clean" page data returned by page.evaluate */
function cleanPageData(overrides: Record<string, unknown> = {}) {
  return {
    interactiveCount: 0,
    labeledCount: 0,
    describedbyCount: 0,
    misusedRoleCount: 0,
    misusedRoleDetails: [],
    liveRegionCount: 0,
    hiddenFocusableCount: 0,
    hiddenFocusableDetails: [],
    hasDynamicContent: false,
    ...overrides,
  };
}

describe('ariaAuditor', () => {
  beforeEach(() => {
    mockEvaluate.mockReset();
  });

  it('returns auditorName "aria"', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData()));
    expect(result.auditorName).toBe('aria');
  });

  it('returns correct metrics for a clean page with no interactive elements', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData()));
    expect(result.metrics.interactive_element_count).toBe(0);
    expect(result.metrics.labeled_element_count).toBe(0);
    expect(result.metrics.label_coverage_ratio).toBe(1); // 0 interactive = 1.0 (no problem)
    expect(result.metrics.describedby_input_count).toBe(0);
    expect(result.metrics.misused_role_count).toBe(0);
    expect(result.metrics.live_region_count).toBe(0);
    expect(result.metrics.hidden_focusable_count).toBe(0);
    expect(result.issues).toHaveLength(0);
  });

  it('computes label_coverage_ratio correctly', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      interactiveCount: 10,
      labeledCount: 7,
    })));
    expect(result.metrics.label_coverage_ratio).toBe(0.7);
  });

  it('label_coverage_ratio is between 0 and 1', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      interactiveCount: 5,
      labeledCount: 3,
    })));
    expect(result.metrics.label_coverage_ratio).toBeGreaterThanOrEqual(0);
    expect(result.metrics.label_coverage_ratio).toBeLessThanOrEqual(1);
  });

  it('generates critical issue for aria-hidden with focusable descendants', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      hiddenFocusableCount: 1,
      hiddenFocusableDetails: [{ container: 'div#modal', focusable: 'button#close' }],
    })));
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].element).toBe('div#modal');
    expect(result.issues[0].description).toContain('aria-hidden="true"');
    expect(result.issues[0].description).toContain('button#close');
    expect(result.issues[0].wcagCriteria).toBe('4.1.2');
  });

  it('generates major issue for role="button" without tabindex', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      misusedRoleCount: 2,
      misusedRoleDetails: [
        { selector: 'div.action-btn' },
        { selector: 'span#submit' },
      ],
    })));
    const misusedIssues = result.issues.filter(
      (i) => i.description.includes('role="button"'),
    );
    expect(misusedIssues).toHaveLength(2);
    expect(misusedIssues[0].severity).toBe('major');
    expect(misusedIssues[0].element).toBe('div.action-btn');
    expect(misusedIssues[0].wcagCriteria).toBe('2.1.1');
    expect(misusedIssues[1].element).toBe('span#submit');
  });

  it('generates major issue for unlabeled interactive elements', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      interactiveCount: 8,
      labeledCount: 5,
    })));
    const unlabeledIssue = result.issues.find(
      (i) => i.description.includes('lack accessible names'),
    );
    expect(unlabeledIssue).toBeDefined();
    expect(unlabeledIssue!.severity).toBe('major');
    expect(unlabeledIssue!.description).toContain('3 interactive element(s)');
    expect(unlabeledIssue!.wcagCriteria).toBe('4.1.2');
  });

  it('does not generate unlabeled issue when all elements are labeled', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      interactiveCount: 5,
      labeledCount: 5,
    })));
    const unlabeledIssue = result.issues.find(
      (i) => i.description.includes('lack accessible names'),
    );
    expect(unlabeledIssue).toBeUndefined();
  });

  it('generates major issue when page has dynamic content but no live regions', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      liveRegionCount: 0,
      hasDynamicContent: true,
    })));
    const liveIssue = result.issues.find(
      (i) => i.description.includes('no aria-live regions'),
    );
    expect(liveIssue).toBeDefined();
    expect(liveIssue!.severity).toBe('major');
    expect(liveIssue!.wcagCriteria).toBe('4.1.3');
  });

  it('does not generate live region issue when live regions exist', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      liveRegionCount: 2,
      hasDynamicContent: true,
    })));
    const liveIssue = result.issues.find(
      (i) => i.description.includes('no aria-live regions'),
    );
    expect(liveIssue).toBeUndefined();
  });

  it('does not generate live region issue when no dynamic content', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      liveRegionCount: 0,
      hasDynamicContent: false,
    })));
    const liveIssue = result.issues.find(
      (i) => i.description.includes('no aria-live regions'),
    );
    expect(liveIssue).toBeUndefined();
  });

  it('all metric values are numbers', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      interactiveCount: 10,
      labeledCount: 7,
      describedbyCount: 2,
      misusedRoleCount: 1,
      liveRegionCount: 3,
      hiddenFocusableCount: 0,
    })));
    for (const [, value] of Object.entries(result.metrics)) {
      expect(typeof value).toBe('number');
    }
  });

  it('returns all 7 expected metric keys', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData()));
    const expectedKeys = [
      'interactive_element_count',
      'labeled_element_count',
      'label_coverage_ratio',
      'describedby_input_count',
      'misused_role_count',
      'live_region_count',
      'hidden_focusable_count',
    ];
    for (const key of expectedKeys) {
      expect(result.metrics).toHaveProperty(key);
    }
  });

  it('multiple hidden_focusable containers generate one issue each', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      hiddenFocusableCount: 3,
      hiddenFocusableDetails: [
        { container: 'div#a', focusable: 'button' },
        { container: 'div#b', focusable: 'input' },
        { container: 'span#c', focusable: 'a' },
      ],
    })));
    const criticalIssues = result.issues.filter((i) => i.severity === 'critical');
    expect(criticalIssues).toHaveLength(3);
  });

  it('never throws — returns failed AuditResult on error', async () => {
    const ctx: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
      domContent: '<html></html>',
      page: {
        evaluate: jest.fn().mockRejectedValue(new Error('page crashed')),
      } as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    };

    const result = await ariaAuditor(ctx);
    expect(result.auditorName).toBe('aria');
    expect(result.metrics).toEqual({});
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('page crashed');
  });

  it('never throws — handles non-Error thrown values', async () => {
    const ctx: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
      domContent: '<html></html>',
      page: {
        evaluate: jest.fn().mockRejectedValue('string error'),
      } as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    };

    const result = await ariaAuditor(ctx);
    expect(result.auditorName).toBe('aria');
    expect(result.issues[0].description).toContain('string error');
  });

  it('combines all issue types in a complex page scenario', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      interactiveCount: 20,
      labeledCount: 15,
      misusedRoleCount: 2,
      misusedRoleDetails: [
        { selector: 'div.btn1' },
        { selector: 'div.btn2' },
      ],
      hiddenFocusableCount: 1,
      hiddenFocusableDetails: [
        { container: 'div#hidden', focusable: 'button' },
      ],
      liveRegionCount: 0,
      hasDynamicContent: true,
    })));

    // 1 critical (hidden focusable) + 2 major (misused roles) + 1 major (unlabeled) + 1 major (no live regions)
    expect(result.issues).toHaveLength(5);
    expect(result.issues.filter((i) => i.severity === 'critical')).toHaveLength(1);
    expect(result.issues.filter((i) => i.severity === 'major')).toHaveLength(4);
  });

  it('describedby_input_count is passed through correctly', async () => {
    const result = await ariaAuditor(makeContext(cleanPageData({
      describedbyCount: 5,
    })));
    expect(result.metrics.describedby_input_count).toBe(5);
  });
});
