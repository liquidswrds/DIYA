import { dynamicAuditor } from '../../src/auditors/dynamic-auditor';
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

/** Default "clean" page data with no dynamic content or dialogs. */
function cleanDynamicData(overrides: Record<string, unknown> = {}) {
  return {
    liveRegionCount: 0,
    ariaLiveElements: [],
    alertCount: 0,
    statusCount: 0,
    hasDynamicContent: false,
    tableRowCount: 0,
    interactiveElementCount: 0,
    hasSearchWithResults: false,
    dialogCount: 0,
    dialogs: [],
    ...overrides,
  };
}

describe('dynamicAuditor', () => {
  beforeEach(() => {
    mockEvaluate.mockReset();
  });

  it('returns auditorName "dynamic"', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData()));
    expect(result.auditorName).toBe('dynamic');
  });

  it('returns both expected metric keys', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData()));
    expect(result.metrics).toHaveProperty('live_region_coverage');
    expect(result.metrics).toHaveProperty('dialog_score');
  });

  // --- Live region coverage ---

  it('returns live_region_coverage 1.0 when no dynamic content detected', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData()));
    expect(result.metrics.live_region_coverage).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  it('returns live_region_coverage 0 when dynamic content exists but no live regions', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 0,
    })));
    expect(result.metrics.live_region_coverage).toBe(0);
    const liveIssues = result.issues.filter((i) => i.description.includes('live region'));
    expect(liveIssues).toHaveLength(1);
    expect(liveIssues[0].severity).toBe('major');
    expect(liveIssues[0].wcagCriteria).toBe('4.1.3');
  });

  it('returns live_region_coverage 0.5 with 1 live region and dynamic content', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 1,
    })));
    expect(result.metrics.live_region_coverage).toBe(0.5);
  });

  it('returns live_region_coverage 0.75 with 2 live regions and dynamic content', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 2,
    })));
    expect(result.metrics.live_region_coverage).toBe(0.75);
  });

  it('returns live_region_coverage 1.0 with 3+ live regions and dynamic content', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 3,
    })));
    expect(result.metrics.live_region_coverage).toBe(1);
  });

  it('returns live_region_coverage 1.0 with 5 live regions', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 5,
    })));
    expect(result.metrics.live_region_coverage).toBe(1);
  });

  // --- Structural signal detection (REQ-02) ---

  it('scores 0 when table rows signal dynamic content with no live regions', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      tableRowCount: 15,
      liveRegionCount: 0,
    })));
    expect(result.metrics.live_region_coverage).toBe(0);
    const issue = result.issues.find((i) => i.description.includes('dynamic content'));
    expect(issue).toBeDefined();
    expect(issue!.description).toContain('15 table data rows');
  });

  it('scores 0 when high interactive element count signals dynamic content with no live regions', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      interactiveElementCount: 223,
      liveRegionCount: 0,
    })));
    expect(result.metrics.live_region_coverage).toBe(0);
    const issue = result.issues.find((i) => i.description.includes('dynamic content'));
    expect(issue).toBeDefined();
    expect(issue!.description).toContain('223 interactive elements');
  });

  it('scores 0 when search+results pattern signals dynamic content with no live regions', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      hasSearchWithResults: true,
      liveRegionCount: 0,
    })));
    expect(result.metrics.live_region_coverage).toBe(0);
    const issue = result.issues.find((i) => i.description.includes('dynamic content'));
    expect(issue).toBeDefined();
    expect(issue!.description).toContain('search input paired with results region');
  });

  it('includes multiple structural signals in issue description', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      tableRowCount: 50,
      interactiveElementCount: 200,
      hasSearchWithResults: true,
      liveRegionCount: 0,
    })));
    expect(result.metrics.live_region_coverage).toBe(0);
    const issue = result.issues.find((i) => i.description.includes('dynamic content'));
    expect(issue).toBeDefined();
    expect(issue!.description).toContain('50 table data rows');
    expect(issue!.description).toContain('200 interactive elements');
    expect(issue!.description).toContain('search input paired with results region');
  });

  it('scores 1.0 when page has no structural signals and no ARIA dynamic content', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: false,
      tableRowCount: 0,
      interactiveElementCount: 10,
      hasSearchWithResults: false,
    })));
    expect(result.metrics.live_region_coverage).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  it('issue description omits signal detail when hasDynamicContent comes from ARIA signals only', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      tableRowCount: 0,
      interactiveElementCount: 10,
      hasSearchWithResults: false,
      liveRegionCount: 0,
    })));
    expect(result.metrics.live_region_coverage).toBe(0);
    const issue = result.issues.find((i) => i.description.includes('dynamic content'));
    expect(issue).toBeDefined();
    // No structural signal detail in parentheses
    expect(issue!.description).not.toContain('(detected:');
  });

  // --- Dialog score ---

  it('returns dialog_score 1.0 when no dialogs exist', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData()));
    expect(result.metrics.dialog_score).toBe(1);
  });

  it('returns dialog_score 1.0 when all dialogs are fully accessible', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 2,
      dialogs: [
        {
          selector: 'div#modal1',
          hasAriaModal: true,
          hasRoleDialog: true,
          hasAriaLabel: true,
          hasAriaLabelledby: false,
        },
        {
          selector: 'div#modal2',
          hasAriaModal: true,
          hasRoleDialog: true,
          hasAriaLabel: false,
          hasAriaLabelledby: true,
        },
      ],
    })));
    expect(result.metrics.dialog_score).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  it('returns dialog_score 0 when no dialogs are accessible', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 2,
      dialogs: [
        {
          selector: 'div#d1',
          hasAriaModal: false,
          hasRoleDialog: true,
          hasAriaLabel: false,
          hasAriaLabelledby: false,
        },
        {
          selector: 'div#d2',
          hasAriaModal: false,
          hasRoleDialog: true,
          hasAriaLabel: false,
          hasAriaLabelledby: false,
        },
      ],
    })));
    expect(result.metrics.dialog_score).toBe(0);
  });

  it('computes dialog_score as proportion of accessible dialogs', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 4,
      dialogs: [
        // Fully accessible
        { selector: 'div#ok1', hasAriaModal: true, hasRoleDialog: true, hasAriaLabel: true, hasAriaLabelledby: false },
        { selector: 'div#ok2', hasAriaModal: true, hasRoleDialog: true, hasAriaLabel: false, hasAriaLabelledby: true },
        // Missing aria-modal
        { selector: 'div#bad1', hasAriaModal: false, hasRoleDialog: true, hasAriaLabel: true, hasAriaLabelledby: false },
        // Missing label
        { selector: 'div#bad2', hasAriaModal: true, hasRoleDialog: true, hasAriaLabel: false, hasAriaLabelledby: false },
      ],
    })));
    expect(result.metrics.dialog_score).toBeCloseTo(0.5);
  });

  it('generates major issue for dialog missing aria-modal', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 1,
      dialogs: [
        {
          selector: 'div#mymodal',
          hasAriaModal: false,
          hasRoleDialog: true,
          hasAriaLabel: true,
          hasAriaLabelledby: false,
        },
      ],
    })));
    const modalIssues = result.issues.filter((i) => i.description.includes('aria-modal'));
    expect(modalIssues).toHaveLength(1);
    expect(modalIssues[0].severity).toBe('major');
    expect(modalIssues[0].wcagCriteria).toBe('1.3.1');
    expect(modalIssues[0].element).toBe('div#mymodal');
  });

  it('generates major issue for dialog missing accessible label', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 1,
      dialogs: [
        {
          selector: 'div#unlabeled',
          hasAriaModal: true,
          hasRoleDialog: true,
          hasAriaLabel: false,
          hasAriaLabelledby: false,
        },
      ],
    })));
    const labelIssues = result.issues.filter((i) => i.description.includes('no accessible label'));
    expect(labelIssues).toHaveLength(1);
    expect(labelIssues[0].severity).toBe('major');
    expect(labelIssues[0].wcagCriteria).toBe('4.1.2');
    expect(labelIssues[0].element).toBe('div#unlabeled');
  });

  it('generates two issues for dialog missing both aria-modal and label', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 1,
      dialogs: [
        {
          selector: 'div#broken',
          hasAriaModal: false,
          hasRoleDialog: true,
          hasAriaLabel: false,
          hasAriaLabelledby: false,
        },
      ],
    })));
    expect(result.issues).toHaveLength(2);
    expect(result.issues.some((i) => i.description.includes('aria-modal'))).toBe(true);
    expect(result.issues.some((i) => i.description.includes('no accessible label'))).toBe(true);
  });

  // --- Combined scenarios ---

  it('handles page with both dynamic content issues and dialog issues', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 0,
      dialogCount: 1,
      dialogs: [
        {
          selector: 'div#d',
          hasAriaModal: false,
          hasRoleDialog: true,
          hasAriaLabel: false,
          hasAriaLabelledby: false,
        },
      ],
    })));
    expect(result.metrics.live_region_coverage).toBe(0);
    expect(result.metrics.dialog_score).toBe(0);
    // 1 live region issue + 2 dialog issues (missing modal + missing label)
    expect(result.issues).toHaveLength(3);
  });

  it('perfect page: no dynamic content, no dialogs', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData()));
    expect(result.metrics.live_region_coverage).toBe(1);
    expect(result.metrics.dialog_score).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  it('perfect page: dynamic content with sufficient live regions and accessible dialogs', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 3,
      dialogCount: 1,
      dialogs: [
        {
          selector: 'dialog#confirm',
          hasAriaModal: true,
          hasRoleDialog: true,
          hasAriaLabel: true,
          hasAriaLabelledby: false,
        },
      ],
    })));
    expect(result.metrics.live_region_coverage).toBe(1);
    expect(result.metrics.dialog_score).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  // --- Metric types ---

  it('all metric values are numbers', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 1,
      dialogCount: 2,
      dialogs: [
        { selector: 'div#a', hasAriaModal: true, hasRoleDialog: true, hasAriaLabel: true, hasAriaLabelledby: false },
        { selector: 'div#b', hasAriaModal: false, hasRoleDialog: true, hasAriaLabel: false, hasAriaLabelledby: false },
      ],
    })));
    for (const [, value] of Object.entries(result.metrics)) {
      expect(typeof value).toBe('number');
    }
  });

  it('live_region_coverage is between 0 and 1', async () => {
    for (const count of [0, 1, 2, 3, 10]) {
      const result = await dynamicAuditor(makeContext(cleanDynamicData({
        hasDynamicContent: true,
        liveRegionCount: count,
      })));
      expect(result.metrics.live_region_coverage).toBeGreaterThanOrEqual(0);
      expect(result.metrics.live_region_coverage).toBeLessThanOrEqual(1);
    }
  });

  it('dialog_score is between 0 and 1', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 3,
      dialogs: [
        { selector: 'd1', hasAriaModal: true, hasRoleDialog: true, hasAriaLabel: true, hasAriaLabelledby: false },
        { selector: 'd2', hasAriaModal: false, hasRoleDialog: true, hasAriaLabel: false, hasAriaLabelledby: false },
        { selector: 'd3', hasAriaModal: true, hasRoleDialog: true, hasAriaLabel: false, hasAriaLabelledby: true },
      ],
    })));
    expect(result.metrics.dialog_score).toBeGreaterThanOrEqual(0);
    expect(result.metrics.dialog_score).toBeLessThanOrEqual(1);
  });

  // --- Error handling ---

  it('never throws — returns failed AuditResult on Error', async () => {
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

    const result = await dynamicAuditor(ctx);
    expect(result.auditorName).toBe('dynamic');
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

    const result = await dynamicAuditor(ctx);
    expect(result.auditorName).toBe('dynamic');
    expect(result.issues[0].description).toContain('string error');
  });

  // --- Issue quality ---

  it('live region issue recommendation suggests aria-live or role attributes', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      hasDynamicContent: true,
      liveRegionCount: 0,
    })));
    const liveIssue = result.issues.find((i) => i.description.includes('live region'));
    expect(liveIssue).toBeDefined();
    expect(liveIssue!.recommendation).toContain('aria-live');
  });

  it('dialog modal issue recommendation suggests aria-modal', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 1,
      dialogs: [
        { selector: 'div#d', hasAriaModal: false, hasRoleDialog: true, hasAriaLabel: true, hasAriaLabelledby: false },
      ],
    })));
    const modalIssue = result.issues.find((i) => i.description.includes('aria-modal'));
    expect(modalIssue).toBeDefined();
    expect(modalIssue!.recommendation).toContain('aria-modal');
  });

  it('dialog label issue recommendation suggests aria-label or aria-labelledby', async () => {
    const result = await dynamicAuditor(makeContext(cleanDynamicData({
      dialogCount: 1,
      dialogs: [
        { selector: 'div#d', hasAriaModal: true, hasRoleDialog: true, hasAriaLabel: false, hasAriaLabelledby: false },
      ],
    })));
    const labelIssue = result.issues.find((i) => i.description.includes('no accessible label'));
    expect(labelIssue).toBeDefined();
    expect(labelIssue!.recommendation).toContain('aria-label');
  });
});
