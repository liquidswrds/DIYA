import type { LinearNode } from './linearizer';
import { VirtualCursor } from './virtual-cursor';

/** Landmark roles that are always landmarks regardless of name. */
const ALWAYS_LANDMARK_ROLES = new Set([
  'navigation', 'main', 'banner', 'contentinfo', 'complementary', 'search',
]);

/** Landmark roles that require a name to be considered landmarks. */
const NAMED_LANDMARK_ROLES = new Set(['form', 'region']);

/** Roles considered form fields for F-key navigation. */
const FORM_FIELD_ROLES = new Set([
  'textbox', 'checkbox', 'radio', 'combobox',
  'spinbutton', 'slider', 'searchbox', 'switch',
]);

/** Check if a node is a landmark. */
function isLandmark(node: LinearNode): boolean {
  if (ALWAYS_LANDMARK_ROLES.has(node.role)) return true;
  if (NAMED_LANDMARK_ROLES.has(node.role) && node.name) return true;
  return false;
}

/**
 * Screen reader quick navigation commands that wrap a VirtualCursor.
 * Replicates heading (H), landmark (D), link (K), button (B),
 * form field (F), and table (T) navigation.
 */
export class ScreenReaderNavigator {
  private readonly cursor: VirtualCursor;
  private readonly nodes: LinearNode[];

  constructor(cursor: VirtualCursor, nodes: LinearNode[]) {
    this.cursor = cursor;
    this.nodes = nodes;
  }

  // --- Heading navigation ---

  moveToNextHeading(): LinearNode | null {
    return this.cursor.findNext((n) => n.role === 'heading');
  }

  moveToPreviousHeading(): LinearNode | null {
    return this.cursor.findPrevious((n) => n.role === 'heading');
  }

  moveToNextHeadingLevel(level: number): LinearNode | null {
    return this.cursor.findNext((n) => n.role === 'heading' && n.level === level);
  }

  moveToPreviousHeadingLevel(level: number): LinearNode | null {
    return this.cursor.findPrevious((n) => n.role === 'heading' && n.level === level);
  }

  // --- Landmark navigation ---

  moveToNextLandmark(): LinearNode | null {
    return this.cursor.findNext(isLandmark);
  }

  moveToPreviousLandmark(): LinearNode | null {
    return this.cursor.findPrevious(isLandmark);
  }

  // --- Link navigation ---

  moveToNextLink(): LinearNode | null {
    return this.cursor.findNext((n) => n.role === 'link');
  }

  moveToPreviousLink(): LinearNode | null {
    return this.cursor.findPrevious((n) => n.role === 'link');
  }

  // --- Button navigation ---

  moveToNextButton(): LinearNode | null {
    return this.cursor.findNext((n) => n.role === 'button');
  }

  moveToPreviousButton(): LinearNode | null {
    return this.cursor.findPrevious((n) => n.role === 'button');
  }

  // --- Form field navigation ---

  moveToNextFormField(): LinearNode | null {
    return this.cursor.findNext((n) => FORM_FIELD_ROLES.has(n.role));
  }

  moveToPreviousFormField(): LinearNode | null {
    return this.cursor.findPrevious((n) => FORM_FIELD_ROLES.has(n.role));
  }

  // --- Table navigation ---

  moveToNextTable(): LinearNode | null {
    return this.cursor.findNext((n) => n.role === 'table' || n.role === 'grid');
  }

  moveToPreviousTable(): LinearNode | null {
    return this.cursor.findPrevious((n) => n.role === 'table' || n.role === 'grid');
  }

  // --- List methods (do NOT move the cursor) ---

  getHeadingList(): LinearNode[] {
    return this.nodes.filter((n) => n.role === 'heading');
  }

  getLandmarkList(): LinearNode[] {
    return this.nodes.filter(isLandmark);
  }

  getLinkList(): LinearNode[] {
    return this.nodes.filter((n) => n.role === 'link');
  }
}
