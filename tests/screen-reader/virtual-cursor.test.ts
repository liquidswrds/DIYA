import { VirtualCursor } from '../../src/screen-reader/virtual-cursor';
import type { LinearNode } from '../../src/screen-reader/linearizer';

// Helper to create LinearNode concisely
function ln(role: string, name: string, opts?: Partial<LinearNode>): LinearNode {
  return { role, name, depth: 0, parentRole: null, ...opts };
}

// A sample linearized node list for testing
function sampleNodes(): LinearNode[] {
  return [
    ln('RootWebArea', 'Page', { depth: 0 }),
    ln('heading', 'Title', { depth: 1, parentRole: 'RootWebArea', level: 1 }),
    ln('paragraph', 'Intro', { depth: 1, parentRole: 'RootWebArea' }),
    ln('link', 'Click me', { depth: 2, parentRole: 'paragraph' }),
    ln('button', 'Submit', { depth: 1, parentRole: 'RootWebArea' }),
    ln('textbox', 'Email', { depth: 1, parentRole: 'RootWebArea' }),
    ln('heading', 'Section', { depth: 1, parentRole: 'RootWebArea', level: 2 }),
  ];
}

// --- Constructor & current ---

describe('VirtualCursor – initial state', () => {
  test('starts at position 0', () => {
    const cursor = new VirtualCursor(sampleNodes());
    expect(cursor.position()).toBe(0);
    expect(cursor.current()!.role).toBe('RootWebArea');
  });

  test('current() returns null for empty array', () => {
    const cursor = new VirtualCursor([]);
    expect(cursor.current()).toBeNull();
  });

  test('isAtStart() is true at position 0', () => {
    const cursor = new VirtualCursor(sampleNodes());
    expect(cursor.isAtStart()).toBe(true);
  });

  test('isAtEnd() is false at position 0 with multiple nodes', () => {
    const cursor = new VirtualCursor(sampleNodes());
    expect(cursor.isAtEnd()).toBe(false);
  });
});

// --- next() and previous() ---

describe('VirtualCursor – next() and previous()', () => {
  test('next() advances cursor and returns new current node', () => {
    const cursor = new VirtualCursor(sampleNodes());
    const node = cursor.next();
    expect(node).not.toBeNull();
    expect(node!.role).toBe('heading');
    expect(cursor.position()).toBe(1);
  });

  test('next() returns null at end of array', () => {
    const nodes = sampleNodes();
    const cursor = new VirtualCursor(nodes);
    // Move to last position
    for (let i = 0; i < nodes.length - 1; i++) {
      cursor.next();
    }
    expect(cursor.isAtEnd()).toBe(true);
    expect(cursor.next()).toBeNull();
    // Position stays at the end
    expect(cursor.position()).toBe(nodes.length - 1);
  });

  test('previous() moves cursor back and returns new current node', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.next(); // position 1
    cursor.next(); // position 2
    const node = cursor.previous();
    expect(node).not.toBeNull();
    expect(node!.role).toBe('heading');
    expect(cursor.position()).toBe(1);
  });

  test('previous() returns null at start of array', () => {
    const cursor = new VirtualCursor(sampleNodes());
    expect(cursor.previous()).toBeNull();
    expect(cursor.position()).toBe(0);
  });

  test('sequential next() traverses entire array', () => {
    const nodes = sampleNodes();
    const cursor = new VirtualCursor(nodes);
    const visited: string[] = [cursor.current()!.role];
    let node = cursor.next();
    while (node !== null) {
      visited.push(node.role);
      node = cursor.next();
    }
    expect(visited).toEqual(nodes.map((n) => n.role));
  });
});

// --- moveTo() ---

describe('VirtualCursor – moveTo()', () => {
  test('moveTo() jumps to the specified index', () => {
    const cursor = new VirtualCursor(sampleNodes());
    const node = cursor.moveTo(3);
    expect(node).not.toBeNull();
    expect(node!.role).toBe('link');
    expect(cursor.position()).toBe(3);
  });

  test('moveTo() with negative index returns null and does not move', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.next(); // position 1
    expect(cursor.moveTo(-1)).toBeNull();
    expect(cursor.position()).toBe(1);
  });

  test('moveTo() with index >= length returns null and does not move', () => {
    const nodes = sampleNodes();
    const cursor = new VirtualCursor(nodes);
    cursor.next(); // position 1
    expect(cursor.moveTo(nodes.length)).toBeNull();
    expect(cursor.position()).toBe(1);
    expect(cursor.moveTo(100)).toBeNull();
    expect(cursor.position()).toBe(1);
  });

  test('moveTo(0) returns the first node', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.next();
    cursor.next();
    const node = cursor.moveTo(0);
    expect(node!.role).toBe('RootWebArea');
    expect(cursor.position()).toBe(0);
  });
});

// --- reset() ---

describe('VirtualCursor – reset()', () => {
  test('reset() returns cursor to position 0', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.next();
    cursor.next();
    cursor.next();
    expect(cursor.position()).toBe(3);
    cursor.reset();
    expect(cursor.position()).toBe(0);
    expect(cursor.current()!.role).toBe('RootWebArea');
  });
});

// --- findNext() ---

describe('VirtualCursor – findNext()', () => {
  test('findNext() skips non-matching nodes and moves to match', () => {
    const cursor = new VirtualCursor(sampleNodes());
    const node = cursor.findNext((n) => n.role === 'link');
    expect(node).not.toBeNull();
    expect(node!.role).toBe('link');
    expect(node!.name).toBe('Click me');
    expect(cursor.position()).toBe(3);
  });

  test('findNext() returns null when no match exists beyond current position', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.moveTo(5); // position 5 (textbox)
    const originalPos = cursor.position();
    const node = cursor.findNext((n) => n.role === 'link');
    expect(node).toBeNull();
    // Cursor should not have moved
    expect(cursor.position()).toBe(originalPos);
  });

  test('findNext() does not match the current node', () => {
    const cursor = new VirtualCursor(sampleNodes());
    // Position at first heading (index 1)
    cursor.next();
    expect(cursor.current()!.role).toBe('heading');
    // findNext heading should find the second heading, not the current one
    const node = cursor.findNext((n) => n.role === 'heading');
    expect(node).not.toBeNull();
    expect(node!.name).toBe('Section');
    expect(cursor.position()).toBe(6);
  });

  test('findNext() with predicate matching multiple nodes finds the first one', () => {
    const nodes = [
      ln('RootWebArea', 'Page'),
      ln('button', 'First'),
      ln('link', 'Link'),
      ln('button', 'Second'),
      ln('button', 'Third'),
    ];
    const cursor = new VirtualCursor(nodes);
    const node = cursor.findNext((n) => n.role === 'button');
    expect(node!.name).toBe('First');
    expect(cursor.position()).toBe(1);
  });
});

// --- findPrevious() ---

describe('VirtualCursor – findPrevious()', () => {
  test('findPrevious() moves backward to matching node', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.moveTo(6); // last node (heading level 2)
    const node = cursor.findPrevious((n) => n.role === 'link');
    expect(node).not.toBeNull();
    expect(node!.name).toBe('Click me');
    expect(cursor.position()).toBe(3);
  });

  test('findPrevious() returns null when no match exists before current position', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.moveTo(1); // heading
    const originalPos = cursor.position();
    const node = cursor.findPrevious((n) => n.role === 'link');
    expect(node).toBeNull();
    expect(cursor.position()).toBe(originalPos);
  });

  test('findPrevious() does not match the current node', () => {
    const cursor = new VirtualCursor(sampleNodes());
    cursor.moveTo(6); // heading at index 6
    const node = cursor.findPrevious((n) => n.role === 'heading');
    expect(node).not.toBeNull();
    expect(node!.name).toBe('Title');
    expect(cursor.position()).toBe(1);
  });

  test('findPrevious() from end finds the closest match before cursor', () => {
    const nodes = [
      ln('RootWebArea', 'Page'),
      ln('button', 'First'),
      ln('button', 'Second'),
      ln('link', 'Link'),
      ln('button', 'Third'),
    ];
    const cursor = new VirtualCursor(nodes);
    cursor.moveTo(4); // Third button
    const node = cursor.findPrevious((n) => n.role === 'button');
    expect(node!.name).toBe('Second');
    expect(cursor.position()).toBe(2);
  });
});

// --- Boundary behavior ---

describe('VirtualCursor – boundary behavior', () => {
  test('cursor does not wrap around at end', () => {
    const nodes = [ln('heading', 'A'), ln('heading', 'B')];
    const cursor = new VirtualCursor(nodes);
    cursor.next(); // position 1
    expect(cursor.next()).toBeNull(); // at end
    expect(cursor.position()).toBe(1);
    // One more next should still be null
    expect(cursor.next()).toBeNull();
    expect(cursor.position()).toBe(1);
  });

  test('cursor does not wrap around at start', () => {
    const nodes = [ln('heading', 'A'), ln('heading', 'B')];
    const cursor = new VirtualCursor(nodes);
    expect(cursor.previous()).toBeNull(); // at start
    expect(cursor.position()).toBe(0);
  });

  test('single-node array: next returns null, previous returns null', () => {
    const cursor = new VirtualCursor([ln('heading', 'Only')]);
    expect(cursor.current()!.name).toBe('Only');
    expect(cursor.isAtStart()).toBe(true);
    expect(cursor.isAtEnd()).toBe(true);
    expect(cursor.next()).toBeNull();
    expect(cursor.previous()).toBeNull();
  });

  test('empty array: all navigation returns null', () => {
    const cursor = new VirtualCursor([]);
    expect(cursor.current()).toBeNull();
    expect(cursor.next()).toBeNull();
    expect(cursor.previous()).toBeNull();
    expect(cursor.findNext(() => true)).toBeNull();
    expect(cursor.findPrevious(() => true)).toBeNull();
    expect(cursor.moveTo(0)).toBeNull();
  });
});
