import { semanticAuditor } from '../../src/auditors/semantic-auditor';
import type { PageAuditContext } from '../../src/types/context';
import type { AccessibilityNode } from '../../src/types/context';

const mockEvaluate = jest.fn();

/** Default "clean" table data returned by page.evaluate */
function cleanTableData(overrides: Record<string, unknown> = {}) {
  return {
    tableCount: 0,
    tableWithThCount: 0,
    tableWithScopeCount: 0,
    tableWithCaptionCount: 0,
    tableDetails: [],
    ...overrides,
  };
}

function makeContext(
  tree: AccessibilityNode,
  tableData: unknown = cleanTableData(),
): PageAuditContext {
  return {
    url: 'https://example.com',
    pageName: 'test',
    accessibilityTree: tree,
    domContent: '<html></html>',
    page: {
      evaluate: mockEvaluate.mockResolvedValue(tableData),
    } as unknown as PageAuditContext['page'],
    timestamp: new Date().toISOString(),
  };
}

/** Build a minimal a11y tree with specified headings and landmarks */
function buildTree(options: {
  headings?: { level: number; name: string }[];
  landmarks?: { role: string; name: string }[];
}): AccessibilityNode {
  const children: AccessibilityNode[] = [];

  if (options.landmarks) {
    for (const lm of options.landmarks) {
      children.push({ role: lm.role, name: lm.name, children: [] });
    }
  }

  if (options.headings) {
    for (const h of options.headings) {
      children.push({ role: 'heading', name: h.name, level: h.level, children: [] });
    }
  }

  return { role: 'RootWebArea', name: 'Test', children };
}

describe('semanticAuditor', () => {
  beforeEach(() => {
    mockEvaluate.mockReset();
  });

  it('returns auditorName "semantic"', async () => {
    const result = await semanticAuditor(makeContext(buildTree({})));
    expect(result.auditorName).toBe('semantic');
  });

  it('returns correct metrics for an empty page (no headings, landmarks, tables)', async () => {
    const result = await semanticAuditor(makeContext(buildTree({})));
    expect(result.metrics.heading_count).toBe(0);
    expect(result.metrics.heading_skip_count).toBe(0);
    expect(result.metrics.heading_hierarchy_ratio).toBe(1); // 1 - 0/max(0,1)
    expect(result.metrics.has_main_landmark).toBe(0);
    expect(result.metrics.has_nav_landmark).toBe(0);
    expect(result.metrics.has_banner_landmark).toBe(0);
    expect(result.metrics.landmark_count).toBe(0);
    expect(result.metrics.table_count).toBe(0);
    expect(result.metrics.table_with_th_count).toBe(0);
    expect(result.metrics.table_with_scope_count).toBe(0);
    expect(result.metrics.table_with_caption_count).toBe(0);
  });

  it('counts headings correctly', async () => {
    const tree = buildTree({
      headings: [
        { level: 1, name: 'Title' },
        { level: 2, name: 'Section' },
        { level: 2, name: 'Another Section' },
      ],
    });
    const result = await semanticAuditor(makeContext(tree));
    expect(result.metrics.heading_count).toBe(3);
    expect(result.metrics.heading_skip_count).toBe(0);
    expect(result.metrics.heading_hierarchy_ratio).toBe(1);
  });

  it('detects heading level skip (h1 → h3)', async () => {
    const tree = buildTree({
      headings: [
        { level: 1, name: 'Title' },
        { level: 2, name: 'Section' },
        { level: 4, name: 'Skipped h3' },
      ],
    });
    const result = await semanticAuditor(makeContext(tree));
    expect(result.metrics.heading_skip_count).toBe(1);
    expect(result.metrics.heading_hierarchy_ratio).toBe(1 - 1 / 3);

    const skipIssue = result.issues.find((i) => i.description.includes('Heading level skipped'));
    expect(skipIssue).toBeDefined();
    expect(skipIssue!.severity).toBe('major');
    expect(skipIssue!.description).toContain('h2');
    expect(skipIssue!.description).toContain('h4');
    expect(skipIssue!.wcagCriteria).toBe('1.3.1');
  });

  it('detects multiple heading level skips', async () => {
    const tree = buildTree({
      headings: [
        { level: 1, name: 'Title' },
        { level: 3, name: 'Skip 1' },
        { level: 3, name: 'Same level' },
        { level: 6, name: 'Skip 2' },
      ],
    });
    const result = await semanticAuditor(makeContext(tree));
    expect(result.metrics.heading_skip_count).toBe(2);

    const skipIssues = result.issues.filter((i) => i.description.includes('Heading level skipped'));
    expect(skipIssues).toHaveLength(2);
  });

  it('does not flag heading level decreasing (h3 → h2 is not a skip)', async () => {
    const tree = buildTree({
      headings: [
        { level: 1, name: 'Title' },
        { level: 3, name: 'Sub' },
        { level: 2, name: 'Back up' },
      ],
    });
    const result = await semanticAuditor(makeContext(tree));
    // h1→h3 is one skip, h3→h2 is fine (going back up)
    expect(result.metrics.heading_skip_count).toBe(1);
  });

  it('detects main, nav, and banner landmarks', async () => {
    const tree = buildTree({
      landmarks: [
        { role: 'main', name: 'Main Content' },
        { role: 'navigation', name: 'Site Nav' },
        { role: 'banner', name: 'Header' },
      ],
    });
    const result = await semanticAuditor(makeContext(tree));
    expect(result.metrics.has_main_landmark).toBe(1);
    expect(result.metrics.has_nav_landmark).toBe(1);
    expect(result.metrics.has_banner_landmark).toBe(1);
    expect(result.metrics.landmark_count).toBe(3);
  });

  it('generates major issue when main landmark is missing', async () => {
    const tree = buildTree({
      landmarks: [{ role: 'navigation', name: 'Nav' }],
    });
    const result = await semanticAuditor(makeContext(tree));
    expect(result.metrics.has_main_landmark).toBe(0);

    const mainIssue = result.issues.find((i) => i.description.includes('main landmark'));
    expect(mainIssue).toBeDefined();
    expect(mainIssue!.severity).toBe('major');
  });

  it('generates minor issue when navigation landmark is missing', async () => {
    const tree = buildTree({
      landmarks: [{ role: 'main', name: 'Content' }],
    });
    const result = await semanticAuditor(makeContext(tree));
    expect(result.metrics.has_nav_landmark).toBe(0);

    const navIssue = result.issues.find((i) => i.description.includes('navigation landmark'));
    expect(navIssue).toBeDefined();
    expect(navIssue!.severity).toBe('minor');
  });

  it('counts table metrics correctly', async () => {
    const tableData = cleanTableData({
      tableCount: 3,
      tableWithThCount: 2,
      tableWithScopeCount: 1,
      tableWithCaptionCount: 1,
      tableDetails: [
        { selector: 'table#data1', hasTh: true, hasScope: true, hasCaption: true },
        { selector: 'table#data2', hasTh: true, hasScope: false, hasCaption: false },
        { selector: 'table:nth-of-type(3)', hasTh: false, hasScope: false, hasCaption: false },
      ],
    });
    const result = await semanticAuditor(makeContext(buildTree({}), tableData));
    expect(result.metrics.table_count).toBe(3);
    expect(result.metrics.table_with_th_count).toBe(2);
    expect(result.metrics.table_with_scope_count).toBe(1);
    expect(result.metrics.table_with_caption_count).toBe(1);
  });

  it('generates major issue for table without <th>', async () => {
    const tableData = cleanTableData({
      tableCount: 1,
      tableDetails: [
        { selector: 'table#sessions', hasTh: false, hasScope: false, hasCaption: false },
      ],
    });
    const result = await semanticAuditor(makeContext(buildTree({}), tableData));

    const thIssue = result.issues.find((i) => i.description.includes('no <th>'));
    expect(thIssue).toBeDefined();
    expect(thIssue!.severity).toBe('major');
    expect(thIssue!.element).toBe('table#sessions');
    expect(thIssue!.wcagCriteria).toBe('1.3.1');
  });

  it('generates minor issue for table <th> without scope', async () => {
    const tableData = cleanTableData({
      tableCount: 1,
      tableDetails: [
        { selector: 'table#data', hasTh: true, hasScope: false, hasCaption: false },
      ],
    });
    const result = await semanticAuditor(makeContext(buildTree({}), tableData));

    const scopeIssue = result.issues.find((i) => i.description.includes('scope'));
    expect(scopeIssue).toBeDefined();
    expect(scopeIssue!.severity).toBe('minor');
    expect(scopeIssue!.element).toBe('table#data');
  });

  it('does not generate table issue when th has scope', async () => {
    const tableData = cleanTableData({
      tableCount: 1,
      tableDetails: [
        { selector: 'table#good', hasTh: true, hasScope: true, hasCaption: true },
      ],
    });
    const result = await semanticAuditor(makeContext(buildTree({}), tableData));

    const tableIssues = result.issues.filter(
      (i) => i.description.includes('<th>') || i.description.includes('scope'),
    );
    expect(tableIssues).toHaveLength(0);
  });

  it('all metric values are numbers', async () => {
    const tree = buildTree({
      headings: [{ level: 1, name: 'Title' }],
      landmarks: [{ role: 'main', name: 'Main' }],
    });
    const tableData = cleanTableData({ tableCount: 1, tableWithThCount: 1 });
    const result = await semanticAuditor(makeContext(tree, tableData));

    for (const [, value] of Object.entries(result.metrics)) {
      expect(typeof value).toBe('number');
    }
  });

  it('returns all 11 expected metric keys', async () => {
    const result = await semanticAuditor(makeContext(buildTree({})));
    const expectedKeys = [
      'heading_count',
      'heading_skip_count',
      'heading_hierarchy_ratio',
      'has_main_landmark',
      'has_nav_landmark',
      'has_banner_landmark',
      'landmark_count',
      'table_count',
      'table_with_th_count',
      'table_with_scope_count',
      'table_with_caption_count',
    ];
    for (const key of expectedKeys) {
      expect(result.metrics).toHaveProperty(key);
    }
  });

  it('heading_hierarchy_ratio is between 0 and 1', async () => {
    const tree = buildTree({
      headings: [
        { level: 1, name: 'Title' },
        { level: 4, name: 'Skip' },
      ],
    });
    const result = await semanticAuditor(makeContext(tree));
    expect(result.metrics.heading_hierarchy_ratio).toBeGreaterThanOrEqual(0);
    expect(result.metrics.heading_hierarchy_ratio).toBeLessThanOrEqual(1);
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

    const result = await semanticAuditor(ctx);
    expect(result.auditorName).toBe('semantic');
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

    const result = await semanticAuditor(ctx);
    expect(result.auditorName).toBe('semantic');
    expect(result.issues[0].description).toContain('string error');
  });

  it('combines heading, landmark, and table issues in a complex scenario', async () => {
    const tree = buildTree({
      headings: [
        { level: 1, name: 'Title' },
        { level: 3, name: 'Skip' },
      ],
      // No main, no nav → 2 landmark issues
    });
    const tableData = cleanTableData({
      tableCount: 2,
      tableDetails: [
        { selector: 'table#a', hasTh: false, hasScope: false, hasCaption: false },
        { selector: 'table#b', hasTh: true, hasScope: false, hasCaption: false },
      ],
    });
    const result = await semanticAuditor(makeContext(tree, tableData));

    // 1 heading skip (major) + 1 missing main (major) + 1 missing nav (minor)
    // + 1 table no th (major) + 1 table no scope (minor)
    expect(result.issues).toHaveLength(5);
    expect(result.issues.filter((i) => i.severity === 'major')).toHaveLength(3);
    expect(result.issues.filter((i) => i.severity === 'minor')).toHaveLength(2);
  });

  it('does not generate issues when page has complete structure', async () => {
    const tree = buildTree({
      headings: [
        { level: 1, name: 'Title' },
        { level: 2, name: 'Section' },
        { level: 3, name: 'Subsection' },
      ],
      landmarks: [
        { role: 'main', name: 'Content' },
        { role: 'navigation', name: 'Nav' },
        { role: 'banner', name: 'Header' },
      ],
    });
    const tableData = cleanTableData({
      tableCount: 1,
      tableWithThCount: 1,
      tableWithScopeCount: 1,
      tableWithCaptionCount: 1,
      tableDetails: [
        { selector: 'table#data', hasTh: true, hasScope: true, hasCaption: true },
      ],
    });
    const result = await semanticAuditor(makeContext(tree, tableData));
    expect(result.issues).toHaveLength(0);
    expect(result.metrics.heading_hierarchy_ratio).toBe(1);
    expect(result.metrics.has_main_landmark).toBe(1);
    expect(result.metrics.has_nav_landmark).toBe(1);
    expect(result.metrics.has_banner_landmark).toBe(1);
  });
});
