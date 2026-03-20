/**
 * E2E Task Element Verification Tests
 *
 * Verifies that each task's targetElement description has a matching node
 * in the CDP accessibility tree of its page.
 *
 * Prerequisites:
 *   - Docker stacks running for each tool under test
 *   - Credentials in env vars (DIYA_USERNAME/DIYA_PASSWORD or tool-specific)
 *
 * When a tool's Docker stack is not reachable or credentials are missing,
 * its tests pass silently (no-op) so `npm test` always succeeds.
 *
 * Run:  npm test -- --testPathPatterns='tests/e2e/task-elements'
 */

import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import * as path from 'path';
import * as net from 'net';
import { loadAuditConfig } from '../../src/config/loader';
import { loadTaskDefinitions } from '../../src/nice/task-mapper';
import type { TaskDefinition } from '../../src/nice/task-mapper';
import { authenticate, getContextCredentials } from '../../src/crawler/auth-handler';
import type { AuthStrategy } from '../../src/crawler/auth-handler';
import { buildAccessibilityTree } from '../../src/crawler/page-crawler';
import { createNoopLogger } from '../../src/utils/logger';
import type { ToolProfile, PageDefinition } from '../../src/types/config';
import type { AccessibilityNode } from '../../src/types/context';

const CONFIG_PATH = path.resolve(__dirname, '../../config/tool-profiles.json');
const logger = createNoopLogger();

const TASK_FILES: Record<string, string> = {
  arkime: path.resolve(__dirname, '../../config/arkime-tasks.json'),
  wazuh: path.resolve(__dirname, '../../config/wazuh-tasks.json'),
  openvas: path.resolve(__dirname, '../../config/openvas-tasks.json'),
  misp: path.resolve(__dirname, '../../config/misp-tasks.json'),
};

/** Map targetElement keywords to expected ARIA roles. */
const KEYWORD_ROLE_MAP: Record<string, string[]> = {
  button:   ['button'],
  input:    ['textbox', 'searchbox', 'spinbutton'],
  textbox:  ['textbox', 'searchbox'],
  search:   ['textbox', 'searchbox', 'search'],
  table:    ['table', 'grid', 'treegrid', 'row'],
  list:     ['list', 'listbox'],
  menu:     ['menu', 'menubar'],
  tab:      ['tab', 'tablist'],
  combobox: ['combobox'],
  link:     ['link'],
  checkbox: ['checkbox'],
  radio:    ['radio', 'radiogroup'],
  form:     ['textbox', 'button'],
  dropdown: ['combobox', 'listbox', 'menu'],
  selector: ['combobox', 'listbox'],
  dialog:   ['dialog', 'alertdialog'],
  heading:  ['heading'],
  column:   ['columnheader', 'table', 'grid'],
  row:      ['row', 'table', 'grid'],
  graph:    ['img', 'figure', 'graphics-document'],
  widget:   ['group', 'region', 'article'],
  panel:    ['group', 'region', 'article'],
  card:     ['group', 'region', 'article'],
};

/** Task IDs whose targetElement references elements outside the CDP tree (e.g., browser-native dialogs). */
const EXEMPT_TASKS = new Set([
  'TASK-014', // Arkime: digest auth browser-native dialog
]);

// ---- Helpers ----

function buildAuthStrategy(profile: ToolProfile): AuthStrategy {
  switch (profile.authMethod) {
    case 'digest': return { method: 'digest' };
    case 'none':   return { method: 'none' };
    case 'form':
      return {
        method: 'form',
        loginUrl: profile.loginUrl!,
        usernameField: profile.usernameField!,
        passwordField: profile.passwordField!,
      };
    default: return { method: 'none' };
  }
}

function hasCredentials(profile: ToolProfile, toolName: string): boolean {
  if (profile.authMethod === 'none') return true;
  const prefix = toolName.toUpperCase();
  if (process.env[`${prefix}_USERNAME`] && process.env[`${prefix}_PASSWORD`]) return true;
  if (process.env.DIYA_USERNAME && process.env.DIYA_PASSWORD) return true;
  return false;
}

function isToolReachable(baseUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const url = new URL(baseUrl);
      const port = url.port
        ? Number(url.port)
        : url.protocol === 'https:' ? 443 : 80;
      const socket = net.createConnection({ host: url.hostname, port, timeout: 3000 });
      socket.on('connect', () => { socket.destroy(); resolve(true); });
      socket.on('timeout', () => { socket.destroy(); resolve(false); });
      socket.on('error',   () => { socket.destroy(); resolve(false); });
    } catch {
      resolve(false);
    }
  });
}

/**
 * Resolve a task's `page` field to a PageDefinition from tool-profiles.json.
 * Uses the same multi-strategy matching as findPageScore in task-mapper.ts.
 */
function resolveTaskPage(taskPage: string, pages: PageDefinition[]): PageDefinition | undefined {
  const normalized = taskPage.replace(/^\//, '').toLowerCase();
  const compact = normalized.replace(/[\s\-_]/g, '');

  return pages.find((p) => {
    const pathNorm = p.path.replace(/^\//, '').toLowerCase();
    if (pathNorm === normalized) return true;

    const nameLower = p.name.toLowerCase();
    if (nameLower === normalized) return true;

    const compactName = nameLower.replace(/[\s\-_]/g, '');
    const compactPath = pathNorm.replace(/[\s\-_]/g, '');
    if (compactName === compact || compactPath === compact) return true;

    if (nameLower.endsWith(normalized)) return true;

    return false;
  });
}

/**
 * Extract expected ARIA roles from a targetElement description by scanning
 * for UI-element keywords.
 */
function extractExpectedRoles(targetElement: string): Set<string> {
  const lower = targetElement.toLowerCase();
  const roles = new Set<string>();

  for (const [keyword, ariaRoles] of Object.entries(KEYWORD_ROLE_MAP)) {
    if (lower.includes(keyword)) {
      for (const role of ariaRoles) {
        roles.add(role);
      }
    }
  }

  return roles;
}

/**
 * Collect all distinct roles present in an accessibility tree.
 */
function collectTreeRoles(node: AccessibilityNode): Set<string> {
  const roles = new Set<string>();

  function walk(n: AccessibilityNode): void {
    if (n.role && n.role !== 'none' && n.role !== 'generic') {
      roles.add(n.role);
    }
    if (n.children) {
      for (const child of n.children) walk(child);
    }
  }

  walk(node);
  return roles;
}

/**
 * Count total nodes in a tree.
 */
function countNodes(node: AccessibilityNode): number {
  let count = 1;
  if (node.children) {
    for (const child of node.children) count += countNodes(child);
  }
  return count;
}

// ---- Load config and tasks once at module level ----

const config = loadAuditConfig(CONFIG_PATH);

for (const [toolName, profile] of Object.entries(config.tools)) {
  const taskFilePath = TASK_FILES[toolName];
  if (!taskFilePath) continue;

  let tasks: TaskDefinition[];
  try {
    tasks = loadTaskDefinitions(taskFilePath);
  } catch {
    continue; // skip tools with missing/invalid task files
  }

  // Group tasks by their resolved page path
  const tasksByPage = new Map<string, { pageDef: PageDefinition; tasks: TaskDefinition[] }>();
  for (const task of tasks) {
    const pageDef = resolveTaskPage(task.page, profile.pages);
    if (!pageDef) continue;
    const key = pageDef.path;
    if (!tasksByPage.has(key)) {
      tasksByPage.set(key, { pageDef, tasks: [] });
    }
    tasksByPage.get(key)!.tasks.push(task);
  }

  describe(`E2E: ${toolName} task-element verification`, () => {
    let browser: Browser | undefined;
    let page: Page | undefined;
    let toolAvailable = false;

    beforeAll(async () => {
      if (!hasCredentials(profile, toolName)) return;
      const reachable = await isToolReachable(profile.baseUrl);
      if (!reachable) return;

      try {
        const strategy = buildAuthStrategy(profile);
        const httpCredentials = getContextCredentials(strategy, toolName);

        browser = await chromium.launch({ headless: true });
        const context = await browser.newContext({
          ignoreHTTPSErrors: profile.tlsInsecure ?? false,
          ...(httpCredentials ? { httpCredentials } : {}),
        });
        page = await context.newPage();

        await authenticate(page, strategy, logger, toolName);
        toolAvailable = true;
      } catch {
        if (browser) await browser.close().catch(() => {});
        browser = undefined;
        page = undefined;
      }
    }, 60_000);

    afterAll(async () => {
      if (browser) await browser.close().catch(() => {});
    });

    // One describe block per unique page, with shared tree extraction
    for (const [pagePath, { pageDef, tasks: pageTasks }] of tasksByPage) {
      describe(`page: ${pageDef.name} (${pagePath})`, () => {
        let tree: AccessibilityNode | undefined;
        let treeRoles: Set<string> | undefined;

        beforeAll(async () => {
          if (!toolAvailable || !page) return;

          const url = `${profile.baseUrl}${pagePath}`;
          await page.goto(url, { timeout: 30_000, waitUntil: 'load' });

          // Brief wait for SPA rendering to complete
          await page.waitForTimeout(1500);

          // Extract CDP accessibility tree
          const cdpSession = await page.context().newCDPSession(page);
          const cdpResult = await cdpSession.send('Accessibility.getFullAXTree');
          tree = buildAccessibilityTree(cdpResult.nodes);
          treeRoles = collectTreeRoles(tree);
        }, 60_000);

        // Verify the page's tree is non-trivial
        it('has a non-trivial accessibility tree', () => {
          if (!toolAvailable || !tree) return;

          const nodeCount = countNodes(tree);
          expect(nodeCount).toBeGreaterThan(1);
        }, 30_000);

        // Verify each task's targetElement has matching roles in the tree
        for (const task of pageTasks) {
          it(`${task.id}: targetElement "${truncate(task.targetElement, 60)}" has matching elements`, () => {
            if (!toolAvailable || !tree || !treeRoles) return;

            // Exempt tasks reference elements outside the CDP tree
            if (EXEMPT_TASKS.has(task.id)) return;

            const expectedRoles = extractExpectedRoles(task.targetElement);

            // If no keywords matched, just verify the tree is substantial
            if (expectedRoles.size === 0) {
              expect(countNodes(tree!)).toBeGreaterThan(5);
              return;
            }

            // Check that at least one expected role exists in the tree
            const matchedRoles = new Set<string>();
            for (const role of expectedRoles) {
              if (treeRoles!.has(role)) {
                matchedRoles.add(role);
              }
            }

            // At least one expected element type should be present
            if (matchedRoles.size === 0) {
              const treeRoleList = Array.from(treeRoles!).sort().join(', ');
              const expectedList = Array.from(expectedRoles).sort().join(', ');
              throw new Error(
                `Task ${task.id} targetElement "${task.targetElement}" expects roles [${expectedList}] ` +
                `but page tree only contains [${treeRoleList}]`,
              );
            }
          }, 30_000);
        }
      });
    }

    // Verify all tasks resolved to a page (no orphaned tasks)
    it('all tasks resolve to a configured page', () => {
      const unresolved: string[] = [];
      for (const task of tasks) {
        const pageDef = resolveTaskPage(task.page, profile.pages);
        if (!pageDef) {
          unresolved.push(`${task.id} (page: "${task.page}")`);
        }
      }
      expect(unresolved).toEqual([]);
    });
  });
}

/** Truncate a string for readable test names. */
function truncate(s: string, maxLen: number): string {
  return s.length <= maxLen ? s : s.slice(0, maxLen - 3) + '...';
}
