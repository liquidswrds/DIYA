import type { AccessibilityNode } from '../types/context';

export interface FlatNode {
  node: AccessibilityNode;
  depth: number;
}

/**
 * Flatten an accessibility tree into a flat array with depth annotations.
 * Returns an empty array for null/undefined input.
 */
export function flattenTree(node: AccessibilityNode | null | undefined): FlatNode[] {
  if (!node) return [];

  const result: FlatNode[] = [];

  function walk(n: AccessibilityNode, depth: number): void {
    result.push({ node: n, depth });
    if (n.children) {
      for (const child of n.children) {
        walk(child, depth + 1);
      }
    }
  }

  walk(node, 0);
  return result;
}

/**
 * Find all nodes matching a given role (case-insensitive).
 * Returns an empty array for null/undefined input.
 */
export function findByRole(tree: AccessibilityNode | null | undefined, role: string): AccessibilityNode[] {
  if (!tree) return [];

  const lowerRole = role.toLowerCase();
  const flat = flattenTree(tree);
  return flat
    .filter((f) => f.node.role.toLowerCase() === lowerRole)
    .map((f) => f.node);
}

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'combobox',
  'checkbox',
  'radio',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'menuitem',
  'menu',
  'option',
]);

/**
 * Count interactive elements in the tree by role.
 * Returns 0 for null/undefined input.
 */
export function countInteractiveElements(tree: AccessibilityNode | null | undefined): number {
  if (!tree) return 0;

  const flat = flattenTree(tree);
  return flat.filter((f) => INTERACTIVE_ROLES.has(f.node.role.toLowerCase())).length;
}

/**
 * Extract heading structure in document order.
 * Returns an empty array for null/undefined input.
 */
export function getHeadingStructure(tree: AccessibilityNode | null | undefined): { level: number; name: string }[] {
  if (!tree) return [];

  const flat = flattenTree(tree);
  return flat
    .filter((f) => f.node.role.toLowerCase() === 'heading' && f.node.level != null)
    .map((f) => ({ level: f.node.level!, name: f.node.name }));
}

const LANDMARK_ROLES = new Set([
  'banner',
  'navigation',
  'main',
  'contentinfo',
  'complementary',
  'form',
  'region',
  'search',
]);

/**
 * Extract landmark regions from the tree.
 * Returns an empty array for null/undefined input.
 */
export function getLandmarks(tree: AccessibilityNode | null | undefined): { role: string; name: string }[] {
  if (!tree) return [];

  const flat = flattenTree(tree);
  return flat
    .filter((f) => LANDMARK_ROLES.has(f.node.role.toLowerCase()))
    .map((f) => ({ role: f.node.role, name: f.node.name }));
}
