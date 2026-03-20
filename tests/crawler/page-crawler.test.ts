import { buildAccessibilityTree, isHashOnlyNavigation } from '../../src/crawler/page-crawler';
import type { AccessibilityNode } from '../../src/types/context';
import { CrawlerError } from '../../src/types/errors';

// Helper to create minimal CDP-shaped nodes for unit tests.
// Real CDP nodes have more fields (ignored, backendDOMNodeId, etc.)
// but buildAccessibilityTree only reads the fields we provide.
function cdpNode(partial: Record<string, unknown>) {
  return partial as any;
}

// ─── buildAccessibilityTree unit tests ───────────────────────────────

describe('buildAccessibilityTree', () => {
  it('returns fallback root for empty input', () => {
    const tree = buildAccessibilityTree([]);
    expect(tree.role).toBe('RootWebArea');
    expect(tree.name).toBe('');
  });

  it('returns fallback root for null-ish input', () => {
    const tree = buildAccessibilityTree(null as any);
    expect(tree.role).toBe('RootWebArea');
  });

  it('builds a single-node tree', () => {
    const tree = buildAccessibilityTree([
      cdpNode({
        nodeId: '1',
        role: { value: 'RootWebArea' },
        name: { value: 'Test Page' },
        childIds: [],
      }),
    ]);
    expect(tree.role).toBe('RootWebArea');
    expect(tree.name).toBe('Test Page');
    expect(tree.children).toBeUndefined();
  });

  it('builds a parent-child tree', () => {
    const tree = buildAccessibilityTree([
      cdpNode({
        nodeId: '1',
        role: { value: 'RootWebArea' },
        name: { value: 'Root' },
        childIds: ['2', '3'],
      }),
      cdpNode({
        nodeId: '2',
        role: { value: 'heading' },
        name: { value: 'Title' },
        childIds: [],
        properties: [
          { name: 'level', value: { type: 'integer', value: 1 } },
        ],
      }),
      cdpNode({
        nodeId: '3',
        role: { value: 'link' },
        name: { value: 'Click me' },
        childIds: [],
      }),
    ]);

    expect(tree.role).toBe('RootWebArea');
    expect(tree.children).toHaveLength(2);
    expect(tree.children![0].role).toBe('heading');
    expect(tree.children![0].name).toBe('Title');
    expect(tree.children![0].level).toBe(1);
    expect(tree.children![1].role).toBe('link');
    expect(tree.children![1].name).toBe('Click me');
  });

  it('extracts boolean properties', () => {
    const tree = buildAccessibilityTree([
      cdpNode({
        nodeId: '1',
        role: { value: 'checkbox' },
        name: { value: 'Agree' },
        childIds: [],
        properties: [
          { name: 'checked', value: { type: 'tristate', value: 'true' } },
          { name: 'disabled', value: { type: 'boolean', value: true } },
          { name: 'focused', value: { type: 'boolean', value: false } },
        ],
      }),
    ]);

    expect(tree.checked).toBe(true);
    expect(tree.disabled).toBe(true);
    expect(tree.focused).toBe(false);
  });

  it('extracts mixed tristate', () => {
    const tree = buildAccessibilityTree([
      cdpNode({
        nodeId: '1',
        role: { value: 'checkbox' },
        name: { value: 'Select All' },
        childIds: [],
        properties: [
          { name: 'checked', value: { type: 'tristate', value: 'mixed' } },
        ],
      }),
    ]);

    expect(tree.checked).toBe('mixed');
  });

  it('extracts string/token properties', () => {
    const tree = buildAccessibilityTree([
      cdpNode({
        nodeId: '1',
        role: { value: 'combobox' },
        name: { value: 'Search' },
        childIds: [],
        properties: [
          { name: 'autocomplete', value: { type: 'token', value: 'list' } },
          { name: 'hasPopup', value: { type: 'token', value: 'listbox' } },
          { name: 'orientation', value: { type: 'token', value: 'vertical' } },
          { name: 'invalid', value: { type: 'token', value: 'true' } },
        ],
      }),
    ]);

    expect(tree.autocomplete).toBe('list');
    expect(tree.haspopup).toBe('listbox');
    expect(tree.orientation).toBe('vertical');
    expect(tree.invalid).toBe('true');
  });

  it('extracts value and description', () => {
    const tree = buildAccessibilityTree([
      cdpNode({
        nodeId: '1',
        role: { value: 'textbox' },
        name: { value: 'Email' },
        value: { value: 'user@test.com' },
        description: { value: 'Enter your email address' },
        childIds: [],
      }),
    ]);

    expect(tree.value).toBe('user@test.com');
    expect(tree.description).toBe('Enter your email address');
  });

  it('handles missing role/name gracefully', () => {
    const tree = buildAccessibilityTree([
      cdpNode({
        nodeId: '1',
        childIds: [],
      }),
    ]);

    expect(tree.role).toBe('none');
    expect(tree.name).toBe('');
  });

  it('builds deep nested tree', () => {
    const tree = buildAccessibilityTree([
      cdpNode({ nodeId: '1', role: { value: 'RootWebArea' }, name: { value: '' }, childIds: ['2'] }),
      cdpNode({ nodeId: '2', role: { value: 'none' }, name: { value: '' }, childIds: ['3'] }),
      cdpNode({ nodeId: '3', role: { value: 'heading' }, name: { value: 'Deep' }, childIds: [], properties: [{ name: 'level', value: { type: 'integer', value: 2 } }] }),
    ]);

    expect(tree.children![0].children![0].role).toBe('heading');
    expect(tree.children![0].children![0].name).toBe('Deep');
    expect(tree.children![0].children![0].level).toBe(2);
  });

  it('ignores child IDs that do not exist in the node map', () => {
    const tree = buildAccessibilityTree([
      cdpNode({ nodeId: '1', role: { value: 'RootWebArea' }, name: { value: '' }, childIds: ['2', '999'] }),
      cdpNode({ nodeId: '2', role: { value: 'link' }, name: { value: 'Valid' }, childIds: [] }),
    ]);

    expect(tree.children).toHaveLength(1);
    expect(tree.children![0].name).toBe('Valid');
  });
});

// ─── isHashOnlyNavigation unit tests ─────────────────────────────────

describe('isHashOnlyNavigation', () => {
  it('returns true for same-origin hash-only change', () => {
    expect(isHashOnlyNavigation(
      'https://app.example.com/ui/#/overview',
      'https://app.example.com/ui/#/settings',
    )).toBe(true);
  });

  it('returns true when navigating from no-hash to hash on same page', () => {
    expect(isHashOnlyNavigation(
      'https://app.example.com/ui/',
      'https://app.example.com/ui/#/dashboard',
    )).toBe(true);
  });

  it('returns false for different origins', () => {
    expect(isHashOnlyNavigation(
      'https://app.example.com/ui/#/overview',
      'https://other.example.com/ui/#/settings',
    )).toBe(false);
  });

  it('returns false for different pathnames', () => {
    expect(isHashOnlyNavigation(
      'https://app.example.com/ui/#/overview',
      'https://app.example.com/admin/#/settings',
    )).toBe(false);
  });

  it('returns false when target has no hash', () => {
    expect(isHashOnlyNavigation(
      'https://app.example.com/ui/#/overview',
      'https://app.example.com/ui/',
    )).toBe(false);
  });

  it('returns false for completely different URLs', () => {
    expect(isHashOnlyNavigation(
      'https://app.example.com/ui/',
      'https://other-site.com/page',
    )).toBe(false);
  });

  it('returns false for invalid URLs', () => {
    expect(isHashOnlyNavigation('not-a-url', 'also-not-a-url')).toBe(false);
  });
});

// ─── crawlPage integration tests ────────────────────────────────────

describe('crawlPage', () => {
  // These tests launch a real browser so they need longer timeout
  jest.setTimeout(30_000);

  // Dynamically import to avoid module-level side effects in unit test suite
  let crawlPage: typeof import('../../src/crawler/page-crawler').crawlPage;

  beforeAll(async () => {
    const mod = await import('../../src/crawler/page-crawler');
    crawlPage = mod.crawlPage;
  });

  it('crawls example.com and returns a valid PageAuditContext', async () => {
    const ctx = await crawlPage('https://example.com', 'test-page');

    try {
      // Basic structure
      expect(ctx.url).toBe('https://example.com');
      expect(ctx.pageName).toBe('test-page');

      // Accessibility tree
      expect(ctx.accessibilityTree).toBeDefined();
      expect(ctx.accessibilityTree.role).toContain('WebArea');

      // DOM content
      expect(ctx.domContent).toBeDefined();
      expect(ctx.domContent.length).toBeGreaterThan(0);
      expect(
        ctx.domContent.startsWith('<!') || ctx.domContent.startsWith('<html')
      ).toBe(true);

      // Timestamp is valid ISO 8601
      expect(ctx.timestamp).toBeDefined();
      const parsed = new Date(ctx.timestamp);
      expect(parsed.toISOString()).toBe(ctx.timestamp);

      // Page is live
      expect(ctx.page).toBeDefined();
    } finally {
      // Always clean up browser
      await ctx.page.context().browser()?.close();
    }
  });

  it('throws CrawlerError for unreachable URL', async () => {
    await expect(
      crawlPage('https://nonexistent.invalid', 'bad-page')
    ).rejects.toThrow(CrawlerError);

    await expect(
      crawlPage('https://nonexistent.invalid', 'bad-page')
    ).rejects.toMatchObject({ url: 'https://nonexistent.invalid' });
  });

  it('returns tree with at least one heading for example.com', async () => {
    const ctx = await crawlPage('https://example.com', 'heading-test');

    try {
      // Walk tree to find a heading
      function findHeading(node: AccessibilityNode): boolean {
        if (node.role.toLowerCase() === 'heading') return true;
        if (node.children) {
          return node.children.some(findHeading);
        }
        return false;
      }

      expect(findHeading(ctx.accessibilityTree)).toBe(true);
    } finally {
      await ctx.page.context().browser()?.close();
    }
  });
});
