import { interactionCostAuditor } from '../../src/auditors/interaction-cost';
import type { PageAuditContext } from '../../src/types/context';
import type { AccessibilityNode } from '../../src/types/context';

/**
 * Helper to build a PageAuditContext with a given a11y tree.
 * The interaction-cost auditor only uses context.accessibilityTree,
 * so page/domContent are minimal mocks.
 */
function makeContext(tree: AccessibilityNode): PageAuditContext {
  return {
    url: 'https://example.com',
    pageName: 'test',
    accessibilityTree: tree,
    domContent: '<html></html>',
    page: {} as unknown as PageAuditContext['page'],
    timestamp: new Date().toISOString(),
  };
}

/** Create a simple node with optional children. */
function node(
  role: string,
  name: string,
  children?: AccessibilityNode[]
): AccessibilityNode {
  return { role, name, ...(children ? { children } : {}) };
}

/** Create a tree root with N generic (noise) children. */
function treeWithNoiseNodes(count: number): AccessibilityNode {
  const children: AccessibilityNode[] = [];
  for (let i = 0; i < count; i++) {
    children.push(node('generic', ''));
  }
  return node('RootWebArea', 'Test', children);
}

/** Create a tree root with N named content nodes. */
function treeWithNamedNodes(count: number): AccessibilityNode {
  const children: AccessibilityNode[] = [];
  for (let i = 0; i < count; i++) {
    children.push(node('StaticText', `Content item ${i}`));
  }
  return node('RootWebArea', 'Test', children);
}

/** Generate a large tree with a specified total node count. */
function largeFlatTree(totalChildren: number): AccessibilityNode {
  const children: AccessibilityNode[] = [];
  for (let i = 0; i < totalChildren; i++) {
    children.push(node('StaticText', `Node ${i}`));
  }
  return node('RootWebArea', 'Test Page', children);
}

describe('interactionCostAuditor', () => {
  it('returns auditorName "interaction-cost"', async () => {
    const result = await interactionCostAuditor(makeContext(node('RootWebArea', 'Test')));
    expect(result.auditorName).toBe('interaction-cost');
  });

  it('returns the information_density metric key', async () => {
    const result = await interactionCostAuditor(makeContext(node('RootWebArea', 'Test')));
    expect(result.metrics).toHaveProperty('information_density');
  });

  it('returns information_density as a number', async () => {
    const result = await interactionCostAuditor(makeContext(node('RootWebArea', 'Test')));
    expect(typeof result.metrics.information_density).toBe('number');
  });

  it('returns information_density between 0 and 1', async () => {
    const result = await interactionCostAuditor(makeContext(node('RootWebArea', 'Test')));
    expect(result.metrics.information_density).toBeGreaterThanOrEqual(0);
    expect(result.metrics.information_density).toBeLessThanOrEqual(1);
  });

  // --- Empty / minimal trees ---

  it('returns 1.0 for empty tree (zero children)', async () => {
    // A single root node with no children = very simple = perfect density
    const tree = node('RootWebArea', 'Test');
    const result = await interactionCostAuditor(makeContext(tree));
    // Single named node, low count → should score high
    expect(result.metrics.information_density).toBeGreaterThanOrEqual(0.5);
    expect(result.issues).toHaveLength(0);
  });

  // --- Node count scoring ---

  it('scores higher for small trees (under 200 nodes)', async () => {
    const tree = treeWithNamedNodes(50);
    const result = await interactionCostAuditor(makeContext(tree));
    // 51 total nodes, all named, no noise → high score
    expect(result.metrics.information_density).toBeGreaterThanOrEqual(0.5);
  });

  it('scores lower for large trees (over 500 nodes)', async () => {
    const tree = largeFlatTree(500);
    const result = await interactionCostAuditor(makeContext(tree));
    // 501 total nodes → node count penalty kicks in fully
    // But nodes are all named, no noise → partial offset
    expect(result.metrics.information_density).toBeLessThan(0.8);
  });

  it('generates major issue for trees exceeding 500 nodes', async () => {
    const tree = largeFlatTree(500);
    const result = await interactionCostAuditor(makeContext(tree));
    const majorIssues = result.issues.filter((i) => i.severity === 'major');
    expect(majorIssues.length).toBeGreaterThanOrEqual(1);
    expect(majorIssues.some((i) => i.description.includes('nodes'))).toBe(true);
  });

  it('generates minor issue for trees between 200-500 nodes', async () => {
    const tree = largeFlatTree(300);
    const result = await interactionCostAuditor(makeContext(tree));
    const minorIssues = result.issues.filter((i) => i.severity === 'minor');
    expect(minorIssues.some((i) => i.description.includes('approaching'))).toBe(true);
  });

  // --- Noise ratio scoring ---

  it('penalizes high proportion of generic/presentation nodes', async () => {
    // Tree with mostly noise nodes
    const tree = treeWithNoiseNodes(100);
    const result = await interactionCostAuditor(makeContext(tree));
    // 100/101 noise ratio → heavy penalty
    expect(result.metrics.information_density).toBeLessThan(0.5);
  });

  it('generates issue for noise ratio above 50%', async () => {
    const children: AccessibilityNode[] = [];
    // 60 noise + 40 named = 100 children + 1 root = 101 total
    for (let i = 0; i < 60; i++) children.push(node('generic', ''));
    for (let i = 0; i < 40; i++) children.push(node('StaticText', `Text ${i}`));
    const tree = node('RootWebArea', 'Test', children);

    const result = await interactionCostAuditor(makeContext(tree));
    const majorIssues = result.issues.filter(
      (i) => i.severity === 'major' && i.description.includes('generic/presentation')
    );
    expect(majorIssues).toHaveLength(1);
  });

  it('generates minor issue for noise ratio between 25-50%', async () => {
    const children: AccessibilityNode[] = [];
    // 30 noise + 69 named = 99 children + 1 root = 100 total → 30% noise
    for (let i = 0; i < 30; i++) children.push(node('generic', ''));
    for (let i = 0; i < 69; i++) children.push(node('StaticText', `Text ${i}`));
    const tree = node('RootWebArea', 'Test', children);

    const result = await interactionCostAuditor(makeContext(tree));
    const minorIssues = result.issues.filter(
      (i) => i.severity === 'minor' && i.description.includes('generic/presentation')
    );
    expect(minorIssues).toHaveLength(1);
  });

  it('no noise issue when noise ratio is low', async () => {
    const tree = treeWithNamedNodes(20);
    const result = await interactionCostAuditor(makeContext(tree));
    const noiseIssues = result.issues.filter(
      (i) => i.description.includes('generic/presentation')
    );
    expect(noiseIssues).toHaveLength(0);
  });

  // --- Landmark scoring ---

  it('rewards pages with landmarks', async () => {
    const tree = node('RootWebArea', 'Test', [
      node('banner', 'Header'),
      node('navigation', 'Nav'),
      node('main', 'Main Content', [
        node('StaticText', 'Hello'),
      ]),
    ]);
    const result = await interactionCostAuditor(makeContext(tree));
    // 3 landmarks → full landmark bonus
    expect(result.metrics.information_density).toBeGreaterThanOrEqual(0.5);
  });

  it('generates issue for no landmarks on large pages', async () => {
    // 60 nodes, no landmarks
    const tree = largeFlatTree(60);
    const result = await interactionCostAuditor(makeContext(tree));
    const landmarkIssues = result.issues.filter(
      (i) => i.description.includes('landmark')
    );
    expect(landmarkIssues.length).toBeGreaterThanOrEqual(1);
  });

  it('no landmark issue for small pages without landmarks', async () => {
    // 10 nodes, no landmarks → too small to worry
    const tree = treeWithNamedNodes(10);
    const result = await interactionCostAuditor(makeContext(tree));
    const landmarkIssues = result.issues.filter(
      (i) => i.description.includes('landmark')
    );
    expect(landmarkIssues).toHaveLength(0);
  });

  // --- Named node ratio ---

  it('rewards high named-node ratio', async () => {
    // All nodes have names
    const tree = treeWithNamedNodes(30);
    const resultGood = await interactionCostAuditor(makeContext(tree));

    // Most nodes unnamed
    const treeBad = treeWithNoiseNodes(30);
    const resultBad = await interactionCostAuditor(makeContext(treeBad));

    expect(resultGood.metrics.information_density).toBeGreaterThan(
      resultBad.metrics.information_density
    );
  });

  it('generates issue when named ratio is below 30% with interactive elements', async () => {
    const children: AccessibilityNode[] = [];
    // 2 buttons (interactive, named) + 30 unnamed generic nodes
    children.push(node('button', 'Submit'));
    children.push(node('button', 'Cancel'));
    for (let i = 0; i < 30; i++) children.push(node('generic', ''));
    const tree = node('RootWebArea', 'Test', children);

    const result = await interactionCostAuditor(makeContext(tree));
    const namedIssues = result.issues.filter(
      (i) => i.description.includes('meaningful names')
    );
    expect(namedIssues).toHaveLength(1);
  });

  // --- Well-structured page (no issues) ---

  it('produces no issues for a well-structured small page', async () => {
    const tree = node('RootWebArea', 'Test Page', [
      node('banner', 'Site Header'),
      node('navigation', 'Main Nav', [
        node('link', 'Home'),
        node('link', 'About'),
      ]),
      node('main', 'Content', [
        node('heading', 'Welcome'),
        node('StaticText', 'This is the page content.'),
        node('button', 'Get Started'),
      ]),
    ]);

    const result = await interactionCostAuditor(makeContext(tree));
    expect(result.issues).toHaveLength(0);
    expect(result.metrics.information_density).toBeGreaterThanOrEqual(0.7);
  });

  // --- presentation role counted as noise ---

  it('counts "presentation" and "none" roles as noise', async () => {
    const tree = node('RootWebArea', 'Test', [
      node('presentation', ''),
      node('none', ''),
      node('StaticText', 'Content'),
    ]);
    const result = await interactionCostAuditor(makeContext(tree));
    // 2 noise nodes out of 4 total = 50% noise
    expect(result.metrics.information_density).toBeLessThan(1);
  });

  // --- Combined complex scenario ---

  it('handles complex page with mixed good and bad signals', async () => {
    const children: AccessibilityNode[] = [];
    // Landmarks (good)
    children.push(node('banner', 'Header'));
    children.push(node('main', 'Content'));
    // Named content (good)
    for (let i = 0; i < 20; i++) children.push(node('StaticText', `Para ${i}`));
    // Interactive (good)
    children.push(node('button', 'Action'));
    children.push(node('link', 'More'));
    // Noise (bad)
    for (let i = 0; i < 15; i++) children.push(node('generic', ''));

    const tree = node('RootWebArea', 'Test Page', children);
    const result = await interactionCostAuditor(makeContext(tree));

    expect(result.metrics.information_density).toBeGreaterThan(0.3);
    expect(result.metrics.information_density).toBeLessThan(1);
    expect(result.auditorName).toBe('interaction-cost');
  });

  // --- Error handling ---

  it('returns failed result on Error thrown', async () => {
    // Simulate error by providing a context where tree processing fails
    const badContext: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      // accessibilityTree getter throws
      get accessibilityTree(): AccessibilityNode {
        throw new Error('Tree extraction failed');
      },
      domContent: '<html></html>',
      page: {} as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    } as unknown as PageAuditContext;

    const result = await interactionCostAuditor(badContext);
    expect(result.auditorName).toBe('interaction-cost');
    expect(result.metrics).toEqual({});
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('Tree extraction failed');
  });

  it('returns failed result on non-Error thrown', async () => {
    const badContext: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      get accessibilityTree(): AccessibilityNode {
        throw 'string error';
      },
      domContent: '<html></html>',
      page: {} as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    } as unknown as PageAuditContext;

    const result = await interactionCostAuditor(badContext);
    expect(result.auditorName).toBe('interaction-cost');
    expect(result.metrics).toEqual({});
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('string error');
  });

  // --- Bounds validation ---

  it('information_density is always between 0 and 1 for any tree', async () => {
    const trees = [
      node('RootWebArea', 'Test'), // single node
      treeWithNamedNodes(10),      // small named
      treeWithNoiseNodes(100),     // heavy noise
      largeFlatTree(600),          // very large
      node('RootWebArea', 'Test', [ // with landmarks
        node('main', 'Main'),
        node('banner', 'Header'),
        node('navigation', 'Nav'),
      ]),
    ];

    for (const tree of trees) {
      const result = await interactionCostAuditor(makeContext(tree));
      expect(result.metrics.information_density).toBeGreaterThanOrEqual(0);
      expect(result.metrics.information_density).toBeLessThanOrEqual(1);
    }
  });

  // --- All issues have required fields ---

  it('all issues have valid severity, element, description, and recommendation', async () => {
    // A noisy large page to trigger multiple issues
    const children: AccessibilityNode[] = [];
    for (let i = 0; i < 510; i++) children.push(node('generic', ''));
    children.push(node('button', 'Click'));
    const tree = node('RootWebArea', 'Test', children);

    const result = await interactionCostAuditor(makeContext(tree));
    for (const issue of result.issues) {
      expect(['critical', 'major', 'minor']).toContain(issue.severity);
      expect(issue.element.length).toBeGreaterThan(0);
      expect(issue.description.length).toBeGreaterThan(0);
      expect(issue.recommendation.length).toBeGreaterThan(0);
    }
  });
});
