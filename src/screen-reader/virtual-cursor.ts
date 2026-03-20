import type { LinearNode } from './linearizer';

/**
 * A stateful cursor that tracks position in a linearized node array,
 * replicating how a screen reader's virtual cursor traverses a page.
 */
export class VirtualCursor {
  private readonly nodes: LinearNode[];
  private index: number;

  constructor(nodes: LinearNode[]) {
    this.nodes = nodes;
    this.index = 0;
  }

  /** Returns the node at the current position, or null if the array is empty. */
  current(): LinearNode | null {
    if (this.nodes.length === 0) return null;
    return this.nodes[this.index];
  }

  /** Advances cursor by 1. Returns the new current node, or null at end. */
  next(): LinearNode | null {
    if (this.index >= this.nodes.length - 1) return null;
    this.index++;
    return this.nodes[this.index];
  }

  /** Moves cursor back by 1. Returns the new current node, or null at start. */
  previous(): LinearNode | null {
    if (this.index <= 0) return null;
    this.index--;
    return this.nodes[this.index];
  }

  /** Jumps to a specific index (bounds-checked). Returns the node or null if out of bounds. */
  moveTo(index: number): LinearNode | null {
    if (index < 0 || index >= this.nodes.length) return null;
    this.index = index;
    return this.nodes[this.index];
  }

  /** Returns the current index. */
  position(): number {
    return this.index;
  }

  /** Returns true if the cursor is at the first node. */
  isAtStart(): boolean {
    return this.index === 0;
  }

  /** Returns true if the cursor is at the last node. */
  isAtEnd(): boolean {
    return this.index >= this.nodes.length - 1;
  }

  /** Moves cursor back to position 0. */
  reset(): void {
    this.index = 0;
  }

  /**
   * Moves cursor forward to the next node matching the predicate.
   * Returns null and stays put if no match found beyond current position.
   */
  findNext(predicate: (node: LinearNode) => boolean): LinearNode | null {
    for (let i = this.index + 1; i < this.nodes.length; i++) {
      if (predicate(this.nodes[i])) {
        this.index = i;
        return this.nodes[i];
      }
    }
    return null;
  }

  /**
   * Moves cursor backward to the previous node matching the predicate.
   * Returns null and stays put if no match found before current position.
   */
  findPrevious(predicate: (node: LinearNode) => boolean): LinearNode | null {
    for (let i = this.index - 1; i >= 0; i--) {
      if (predicate(this.nodes[i])) {
        this.index = i;
        return this.nodes[i];
      }
    }
    return null;
  }
}
