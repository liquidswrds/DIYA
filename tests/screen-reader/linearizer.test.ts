import { linearize } from '../../src/screen-reader/linearizer';
import type { LinearNode } from '../../src/screen-reader/linearizer';
import type { AccessibilityNode } from '../../src/types/context';
import fixture from '../fixtures/example-page-snapshot.json';

const tree = fixture as unknown as AccessibilityNode;

// Helper to create nodes concisely
function node(
  role: string,
  name: string,
  opts?: Partial<AccessibilityNode>,
): AccessibilityNode {
  return { role, name, ...opts };
}

// --- Basic traversal ---

describe('linearize – basic traversal', () => {
  test('basic tree flattens to depth-first order', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('heading', 'Title', { level: 1 }),
        node('paragraph', 'Para', {
          children: [node('link', 'Click me')],
        }),
      ],
    });

    const result = linearize(root);
    const roles = result.map((n) => n.role);
    expect(roles).toEqual(['RootWebArea', 'heading', 'paragraph', 'link']);
  });

  test('root-only tree returns single-element array', () => {
    const root = node('RootWebArea', 'Empty page');
    const result = linearize(root);
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('RootWebArea');
    expect(result[0].depth).toBe(0);
    expect(result[0].parentRole).toBeNull();
  });

  test('root with empty children array returns single-element array', () => {
    const root = node('RootWebArea', 'Empty', { children: [] });
    const result = linearize(root);
    expect(result).toHaveLength(1);
  });
});

// --- Skipping none/presentation ---

describe('linearize – role skipping', () => {
  test('role=none nodes are skipped but children included', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('none', '', {
          children: [
            node('heading', 'Title', { level: 1 }),
            node('link', 'Click'),
          ],
        }),
      ],
    });

    const result = linearize(root);
    const roles = result.map((n) => n.role);
    expect(roles).not.toContain('none');
    expect(roles).toContain('heading');
    expect(roles).toContain('link');
  });

  test('role=presentation nodes are skipped but children included', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('presentation', '', {
          children: [node('button', 'Save')],
        }),
      ],
    });

    const result = linearize(root);
    const roles = result.map((n) => n.role);
    expect(roles).not.toContain('presentation');
    expect(roles).toContain('button');
  });
});

// --- Skipping unnamed generic containers ---

describe('linearize – unnamed container skipping', () => {
  test('unnamed generic containers are skipped but children included', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('generic', '', {
          children: [node('button', 'Save')],
        }),
      ],
    });

    const result = linearize(root);
    const roles = result.map((n) => n.role);
    expect(roles).not.toContain('generic');
    expect(roles).toContain('button');
  });

  test('unnamed group is skipped but children included', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('group', '', {
          children: [node('textbox', 'Name')],
        }),
      ],
    });

    const result = linearize(root);
    expect(result.map((n) => n.role)).not.toContain('group');
    expect(result.map((n) => n.role)).toContain('textbox');
  });

  test('unnamed Section is skipped but children included', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('Section', '', {
          children: [node('heading', 'Sec Title', { level: 2 })],
        }),
      ],
    });

    const result = linearize(root);
    expect(result.map((n) => n.role)).not.toContain('Section');
    expect(result.map((n) => n.role)).toContain('heading');
  });

  test('named group is NOT skipped', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('group', 'Options', {
          children: [node('checkbox', 'A')],
        }),
      ],
    });

    const result = linearize(root);
    expect(result.map((n) => n.role)).toContain('group');
  });

  test('named generic is NOT skipped', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('generic', 'Important area', {
          children: [node('button', 'Go')],
        }),
      ],
    });

    const result = linearize(root);
    expect(result.map((n) => n.role)).toContain('generic');
  });
});

// --- StaticText/InlineTextBox deduplication ---

describe('linearize – StaticText deduplication', () => {
  test('StaticText included but nested InlineTextBox children are skipped', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('heading', 'Title', {
          level: 1,
          children: [
            node('StaticText', 'Title', {
              children: [node('InlineTextBox', 'Title')],
            }),
          ],
        }),
      ],
    });

    const result = linearize(root);
    const roles = result.map((n) => n.role);
    expect(roles).toContain('StaticText');
    expect(roles).not.toContain('InlineTextBox');
  });

  test('multiple StaticText siblings each appear once without InlineTextBox children', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('paragraph', 'Para', {
          children: [
            node('StaticText', 'Hello', {
              children: [node('InlineTextBox', 'Hello')],
            }),
            node('StaticText', 'World', {
              children: [node('InlineTextBox', 'World')],
            }),
          ],
        }),
      ],
    });

    const result = linearize(root);
    const staticTexts = result.filter((n) => n.role === 'StaticText');
    const inlineTexts = result.filter((n) => n.role === 'InlineTextBox');
    expect(staticTexts).toHaveLength(2);
    expect(inlineTexts).toHaveLength(0);
  });
});

// --- Depth tracking ---

describe('linearize – depth values', () => {
  test('root has depth 0', () => {
    const result = linearize(tree);
    expect(result[0].depth).toBe(0);
  });

  test('deeply nested tree (5+ levels) preserves correct depth values', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('main', 'Main', {
          children: [
            node('navigation', 'Nav', {
              children: [
                node('list', 'List', {
                  children: [
                    node('listitem', 'Item', {
                      children: [
                        node('link', 'Deep link'),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });

    const result = linearize(root);
    const link = result.find((n) => n.role === 'link');
    expect(link).toBeDefined();
    expect(link!.depth).toBe(5);
  });

  test('skipped nodes do not increment depth for their children', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('none', '', {
          children: [
            node('heading', 'Title', { level: 1 }),
          ],
        }),
      ],
    });

    const result = linearize(root);
    const heading = result.find((n) => n.role === 'heading');
    expect(heading).toBeDefined();
    // The 'none' node is skipped, so heading should inherit the depth
    // that 'none' would have had (depth 1), not depth 2
    expect(heading!.depth).toBe(1);
  });
});

// --- parentRole tracking ---

describe('linearize – parentRole values', () => {
  test('root node has parentRole null', () => {
    const root = node('RootWebArea', 'Test');
    const result = linearize(root);
    expect(result[0].parentRole).toBeNull();
  });

  test('direct children have parentRole of root', () => {
    const root = node('RootWebArea', 'Test', {
      children: [node('heading', 'Title', { level: 1 })],
    });

    const result = linearize(root);
    const heading = result.find((n) => n.role === 'heading');
    expect(heading!.parentRole).toBe('RootWebArea');
  });

  test('nodes have correct parentRole for nested structures', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('main', 'Main', {
          children: [
            node('heading', 'Title', { level: 1 }),
            node('paragraph', 'Text', {
              children: [node('link', 'Click')],
            }),
          ],
        }),
      ],
    });

    const result = linearize(root);
    const heading = result.find((n) => n.role === 'heading');
    const link = result.find((n) => n.role === 'link');
    expect(heading!.parentRole).toBe('main');
    expect(link!.parentRole).toBe('paragraph');
  });

  test('skipped parent passes its own parentRole to children', () => {
    const root = node('RootWebArea', 'Test', {
      children: [
        node('none', '', {
          children: [node('heading', 'Title', { level: 1 })],
        }),
      ],
    });

    const result = linearize(root);
    const heading = result.find((n) => n.role === 'heading');
    // The 'none' node is skipped, so heading gets the parentRole
    // that was passed to 'none' (from its parent RootWebArea), not 'none' itself
    expect(heading!.parentRole).toBe('RootWebArea');
  });
});

// --- No undefined/null entries ---

describe('linearize – output integrity', () => {
  test('returned array contains no undefined or null entries', () => {
    const result = linearize(tree);
    result.forEach((n) => {
      expect(n).toBeDefined();
      expect(n).not.toBeNull();
    });
  });

  test('every node has required fields', () => {
    const result = linearize(tree);
    result.forEach((n) => {
      expect(typeof n.role).toBe('string');
      expect(typeof n.name).toBe('string');
      expect(typeof n.depth).toBe('number');
      expect(n.depth).toBeGreaterThanOrEqual(0);
    });
  });
});

// --- Fixture integration ---

describe('linearize – example-page-snapshot fixture', () => {
  test('linearizes the fixture tree without errors', () => {
    const result = linearize(tree);
    expect(result.length).toBeGreaterThan(0);
  });

  test('fixture linearization skips none roles and includes meaningful nodes', () => {
    const result = linearize(tree);
    const roles = result.map((n) => n.role);
    expect(roles).not.toContain('none');
    expect(roles).toContain('RootWebArea');
    expect(roles).toContain('heading');
    expect(roles).toContain('link');
  });

  test('fixture StaticText/InlineTextBox are properly deduplicated', () => {
    const result = linearize(tree);
    const inlineTextBoxes = result.filter((n) => n.role === 'InlineTextBox');
    expect(inlineTextBoxes).toHaveLength(0);
  });
});
