import type { AccessibilityNode } from '../types/context';

/**
 * A node in the linearized reading order, extending the original
 * accessibility node data with depth and parent context.
 */
export interface LinearNode {
  role: string;
  name: string;
  value?: string;
  description?: string;
  level?: number;
  disabled?: boolean;
  checked?: boolean | 'mixed';
  pressed?: boolean | 'mixed';
  focused?: boolean;
  haspopup?: string;
  required?: boolean;
  expanded?: boolean;
  children?: AccessibilityNode[];
  depth: number;
  parentRole: string | null;
}

/** Roles that are skipped (but their children are still traversed). */
const SKIP_ROLES = new Set(['none', 'presentation']);

/** Generic container roles that are skipped when they have no name. */
const UNNAMED_CONTAINER_ROLES = new Set(['generic', 'group', 'Section']);

/**
 * Check whether a node should be skipped in the linearized output.
 * Skipped nodes' children are still included.
 */
function shouldSkipNode(node: AccessibilityNode): boolean {
  const role = node.role;

  // Skip none/presentation roles
  if (SKIP_ROLES.has(role)) {
    return true;
  }

  // Skip unnamed generic containers
  if (!node.name && UNNAMED_CONTAINER_ROLES.has(role)) {
    return true;
  }

  return false;
}

/**
 * Linearize a hierarchical AccessibilityNode tree into a flat array
 * representing screen reader reading order (depth-first, pre-order).
 *
 * - Nodes with role 'none' or 'presentation' are skipped, but children included.
 * - Unnamed generic containers ('generic', 'group', 'Section') are skipped, but children included.
 * - StaticText/InlineTextBox nodes are deduplicated: if an ancestor StaticText
 *   is already in the output, nested StaticText/InlineTextBox children are skipped.
 */
export function linearize(root: AccessibilityNode): LinearNode[] {
  const result: LinearNode[] = [];
  const staticTextAncestors = new Set<AccessibilityNode>();

  function toLinearNode(node: AccessibilityNode, depth: number, parentRole: string | null): LinearNode {
    return {
      role: node.role,
      name: node.name,
      value: node.value,
      description: node.description,
      level: node.level,
      disabled: node.disabled,
      checked: node.checked,
      pressed: node.pressed,
      focused: node.focused,
      haspopup: node.haspopup,
      children: node.children,
      depth,
      parentRole,
    };
  }

  function walk(node: AccessibilityNode, depth: number, parentRole: string | null, insideStaticText: boolean): void {
    const role = node.role;
    const isStaticTextLike = role === 'StaticText' || role === 'InlineTextBox';

    // Deduplicate: if we're inside a StaticText ancestor, skip nested StaticText/InlineTextBox
    if (insideStaticText && isStaticTextLike) {
      return;
    }

    const trackAsStaticText = role === 'StaticText';
    const childInsideStaticText = insideStaticText || trackAsStaticText;

    if (shouldSkipNode(node)) {
      // Skip this node but traverse children
      if (node.children) {
        for (const child of node.children) {
          walk(child, depth, parentRole, childInsideStaticText);
        }
      }
      return;
    }

    // Add this node to the result
    result.push(toLinearNode(node, depth, parentRole));

    if (trackAsStaticText) {
      staticTextAncestors.add(node);
    }

    // Traverse children
    if (node.children) {
      for (const child of node.children) {
        walk(child, depth + 1, role, childInsideStaticText);
      }
    }

    if (trackAsStaticText) {
      staticTextAncestors.delete(node);
    }
  }

  walk(root, 0, null, false);

  return result;
}
