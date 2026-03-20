import {
  flattenTree,
  findByRole,
  countInteractiveElements,
  getHeadingStructure,
  getLandmarks,
} from '../../src/utils/a11y-tree';
import type { AccessibilityNode } from '../../src/types/context';
import fixture from '../fixtures/example-page-snapshot.json';

const tree = fixture as unknown as AccessibilityNode;

// --- Null / empty input safety ---

describe('null/undefined safety', () => {
  test('flattenTree returns empty array for null', () => {
    expect(flattenTree(null)).toEqual([]);
  });

  test('flattenTree returns empty array for undefined', () => {
    expect(flattenTree(undefined)).toEqual([]);
  });

  test('findByRole returns empty array for null', () => {
    expect(findByRole(null, 'link')).toEqual([]);
  });

  test('countInteractiveElements returns 0 for null', () => {
    expect(countInteractiveElements(null)).toBe(0);
  });

  test('getHeadingStructure returns empty array for null', () => {
    expect(getHeadingStructure(null)).toEqual([]);
  });

  test('getLandmarks returns empty array for null', () => {
    expect(getLandmarks(null)).toEqual([]);
  });
});

// --- flattenTree ---

describe('flattenTree', () => {
  test('root has depth 0', () => {
    const flat = flattenTree(tree);
    expect(flat.length).toBeGreaterThan(0);
    expect(flat[0].depth).toBe(0);
    expect(flat[0].node.role).toBe('RootWebArea');
  });

  test('immediate children have depth 1', () => {
    const flat = flattenTree(tree);
    const depthOneNodes = flat.filter((f) => f.depth === 1);
    expect(depthOneNodes.length).toBeGreaterThan(0);
  });

  test('includes all nodes recursively', () => {
    const flat = flattenTree(tree);
    // The fixture has: RootWebArea > none > none > none > (heading, paragraph, paragraph)
    // Plus their text children — should be many nodes
    expect(flat.length).toBeGreaterThan(5);
  });

  test('single node with no children returns array of length 1', () => {
    const single: AccessibilityNode = { role: 'button', name: 'Click' };
    const flat = flattenTree(single);
    expect(flat).toHaveLength(1);
    expect(flat[0].depth).toBe(0);
  });
});

// --- findByRole ---

describe('findByRole', () => {
  test('finds link in example.com fixture', () => {
    const links = findByRole(tree, 'link');
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0].name).toBe('Learn more');
  });

  test('finds heading in example.com fixture', () => {
    const headings = findByRole(tree, 'heading');
    expect(headings.length).toBe(1);
    expect(headings[0].name).toBe('Example Domain');
  });

  test('is case-insensitive', () => {
    const links = findByRole(tree, 'LINK');
    expect(links.length).toBeGreaterThanOrEqual(1);
  });

  test('returns empty array for non-existent role', () => {
    const buttons = findByRole(tree, 'button');
    expect(buttons).toEqual([]);
  });
});

// --- countInteractiveElements ---

describe('countInteractiveElements', () => {
  test('returns number >= 0', () => {
    const count = countInteractiveElements(tree);
    expect(typeof count).toBe('number');
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('example.com has 1 interactive element (the link)', () => {
    const count = countInteractiveElements(tree);
    expect(count).toBe(1);
  });

  test('counts multiple interactive roles', () => {
    const richTree: AccessibilityNode = {
      role: 'RootWebArea',
      name: 'Test',
      children: [
        { role: 'button', name: 'Save' },
        { role: 'textbox', name: 'Name' },
        { role: 'link', name: 'Home' },
        { role: 'checkbox', name: 'Agree' },
        { role: 'paragraph', name: 'Not interactive' },
      ],
    };
    expect(countInteractiveElements(richTree)).toBe(4);
  });
});

// --- getHeadingStructure ---

describe('getHeadingStructure', () => {
  test('returns headings in document order', () => {
    const headings = getHeadingStructure(tree);
    expect(headings).toEqual([{ level: 1, name: 'Example Domain' }]);
  });

  test('returns empty array for tree with no headings', () => {
    const noHeadings: AccessibilityNode = {
      role: 'RootWebArea',
      name: 'Test',
      children: [{ role: 'paragraph', name: 'text' }],
    };
    expect(getHeadingStructure(noHeadings)).toEqual([]);
  });

  test('preserves order for multiple headings', () => {
    const multiHeading: AccessibilityNode = {
      role: 'RootWebArea',
      name: 'Test',
      children: [
        { role: 'heading', name: 'First', level: 1 },
        { role: 'heading', name: 'Second', level: 2 },
        { role: 'heading', name: 'Third', level: 3 },
      ],
    };
    const result = getHeadingStructure(multiHeading);
    expect(result).toEqual([
      { level: 1, name: 'First' },
      { level: 2, name: 'Second' },
      { level: 3, name: 'Third' },
    ]);
  });
});

// --- getLandmarks ---

describe('getLandmarks', () => {
  test('example.com has no landmarks', () => {
    const landmarks = getLandmarks(tree);
    expect(landmarks).toEqual([]);
  });

  test('detects all landmark roles', () => {
    const landmarkTree: AccessibilityNode = {
      role: 'RootWebArea',
      name: 'Test',
      children: [
        { role: 'banner', name: 'Header' },
        { role: 'navigation', name: 'Nav' },
        { role: 'main', name: 'Main Content' },
        { role: 'contentinfo', name: 'Footer' },
        { role: 'complementary', name: 'Sidebar' },
        { role: 'form', name: 'Search Form' },
        { role: 'region', name: 'Section' },
        { role: 'search', name: 'Search' },
      ],
    };
    const result = getLandmarks(landmarkTree);
    expect(result).toHaveLength(8);
    expect(result.map((l) => l.role)).toEqual([
      'banner',
      'navigation',
      'main',
      'contentinfo',
      'complementary',
      'form',
      'region',
      'search',
    ]);
  });
});
