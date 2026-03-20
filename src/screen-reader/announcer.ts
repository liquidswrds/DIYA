import type { LinearNode } from './linearizer';

/** Roles that produce no meaningful screen reader announcement. */
const SILENT_ROLES = new Set(['generic', 'InlineTextBox']);

/** Roles considered interactive — these should have accessible names. */
const INTERACTIVE_ROLES = new Set([
  'link', 'button', 'textbox', 'checkbox', 'radio', 'combobox',
  'menuitem', 'tab', 'switch', 'slider', 'spinbutton', 'searchbox',
]);

/** Map of roles to human-readable role descriptions. */
const ROLE_DESCRIPTIONS: Record<string, string> = {
  link: 'link',
  button: 'button',
  textbox: 'edit text',
  checkbox: 'checkbox',
  combobox: 'combo box',
  img: 'image',
  image: 'image',
  radio: 'radio button',
  tab: 'tab',
  menuitem: 'menu item',
  alert: 'alert',
  dialog: 'dialog',
  navigation: 'navigation',
  main: 'main',
  banner: 'banner',
  contentinfo: 'content info',
  complementary: 'complementary',
  search: 'search',
  form: 'form',
  region: 'region',
  Section: 'region',
  list: 'list',
  listitem: 'list item',
  table: 'table',
  grid: 'grid',
  row: 'row',
  cell: 'cell',
  columnheader: 'column header',
  rowheader: 'row header',
  separator: 'separator',
  slider: 'slider',
  spinbutton: 'spin button',
  searchbox: 'search text',
  switch: 'switch',
  treeitem: 'tree item',
  tree: 'tree',
  menu: 'menu',
  menubar: 'menu bar',
  toolbar: 'toolbar',
  tablist: 'tab list',
  tabpanel: 'tab panel',
  status: 'status',
  progressbar: 'progress bar',
  group: 'group',
  RootWebArea: 'web content',
  paragraph: 'paragraph',
};

/**
 * Get the human-readable role description for a node.
 * Heading is special: includes the level number.
 */
function getRoleDescription(node: LinearNode): string {
  if (node.role === 'heading') {
    const level = node.level ?? 2;
    return `heading level ${level}`;
  }
  return ROLE_DESCRIPTIONS[node.role] ?? node.role;
}

/**
 * Collect state annotations for a node.
 * Order: checked/pressed → expanded/collapsed → disabled → required
 */
function getStateAnnotations(node: LinearNode): string[] {
  const states: string[] = [];

  // Checked state (checkbox, radio, switch)
  if (node.checked !== undefined) {
    if (node.checked === 'mixed') {
      states.push('partially checked');
    } else if (node.checked) {
      states.push('checked');
    } else {
      states.push('not checked');
    }
  }

  // Pressed state (toggle buttons)
  if (node.pressed !== undefined) {
    if (node.pressed) {
      states.push('pressed');
    } else {
      states.push('not pressed');
    }
  }

  // Expanded/collapsed state (if haspopup or role is combobox/treeitem)
  if (
    node.expanded !== undefined &&
    (node.haspopup || node.role === 'combobox' || node.role === 'treeitem')
  ) {
    states.push(node.expanded ? 'expanded' : 'collapsed');
  }

  // Disabled state
  if (node.disabled) {
    states.push('unavailable');
  }

  // Required state
  if (node.required) {
    states.push('required');
  }

  return states;
}

/**
 * Check if a node is an interactive element that should have
 * an accessible name but doesn't.
 */
export function isUnlabeled(node: LinearNode): boolean {
  if (!INTERACTIVE_ROLES.has(node.role)) return false;
  return !node.name || node.name.trim() === '';
}

/**
 * Generate the text a screen reader would announce for an accessibility tree node.
 *
 * Pattern: "[role description][, state info], [name][, value]"
 * - StaticText nodes announce only their name (no role prefix).
 * - Generic containers and InlineTextBox return empty string.
 * - Interactive elements with no name announce "[role], unlabeled".
 */
export function generateAnnouncement(node: LinearNode): string {
  // StaticText announces only the name
  if (node.role === 'StaticText') {
    return node.name || '';
  }

  // Silent roles produce no announcement
  if (SILENT_ROLES.has(node.role)) {
    return '';
  }

  const roleDesc = getRoleDescription(node);
  const states = getStateAnnotations(node);
  const name = node.name
    ? node.name
    : INTERACTIVE_ROLES.has(node.role)
      ? 'unlabeled'
      : '';

  const parts: string[] = [roleDesc];

  if (states.length > 0) {
    parts.push(...states);
  }

  if (name) {
    parts.push(name);
  }

  if (node.value) {
    parts.push(node.value);
  }

  return parts.join(', ');
}
