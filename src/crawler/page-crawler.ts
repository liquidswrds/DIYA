import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import type { Protocol } from 'playwright-core/types/protocol';
import type { AccessibilityNode, PageAuditContext } from '../types/context';
import { CrawlerError } from '../types/errors';

type AXNode = Protocol.Accessibility.AXNode;
type AXProperty = Protocol.Accessibility.AXProperty;

interface CrawlOptions {
  headless?: boolean;
  waitMs?: number;
  existingPage?: Page;    // reuse browser session
}

/**
 * Map a CDP AX node property value to a primitive.
 */
function extractPropertyValue(prop: AXProperty): unknown {
  const v = prop.value;
  if (v.type === 'boolean' || v.type === 'booleanOrUndefined') return v.value;
  if (v.type === 'integer') return v.value;
  if (v.type === 'string') return v.value;
  if (v.type === 'tristate') return v.value === 'mixed' ? 'mixed' : v.value === 'true';
  if (v.type === 'token') return v.value;
  if (v.type === 'idref' || v.type === 'idrefList') return v.value;
  return v.value;
}

/**
 * Convert CDP Accessibility.getFullAXTree nodes into our AccessibilityNode tree.
 *
 * CDP returns a flat array of AX nodes, each with a `nodeId` and `childIds`.
 * We rebuild the tree from these references.
 */
function buildAccessibilityTree(cdpNodes: AXNode[]): AccessibilityNode {
  if (!cdpNodes || cdpNodes.length === 0) {
    return { role: 'RootWebArea', name: '' };
  }

  // Build a map from nodeId to our node
  const nodeMap = new Map<string, AccessibilityNode>();
  const childIdsMap = new Map<string, string[]>();

  for (const cdpNode of cdpNodes) {
    const node: AccessibilityNode = {
      role: cdpNode.role?.value ?? 'none',
      name: cdpNode.name?.value ?? '',
    };

    // Extract properties
    if (cdpNode.properties) {
      for (const prop of cdpNode.properties) {
        const val = extractPropertyValue(prop);
        switch (prop.name) {
          case 'disabled': node.disabled = val as boolean; break;
          case 'focused': node.focused = val as boolean; break;
          case 'checked': node.checked = val as boolean | 'mixed'; break;
          case 'pressed': node.pressed = val as boolean | 'mixed'; break;
          case 'level': node.level = val as number; break;
          case 'autocomplete': node.autocomplete = val as string; break;
          case 'hasPopup': node.haspopup = val as string; break;
          case 'invalid': node.invalid = val as string; break;
          case 'orientation': node.orientation = val as string; break;
          case 'keyshortcuts': node.keyshortcuts = val as string; break;
          case 'roledescription': node.roledescription = val as string; break;
          case 'valuetext': node.valuetext = val as string; break;
        }
      }
    }

    // Extract value
    if (cdpNode.value?.value != null) {
      node.value = String(cdpNode.value.value);
    }

    // Extract description
    if (cdpNode.description?.value) {
      node.description = cdpNode.description.value;
    }

    nodeMap.set(cdpNode.nodeId, node);
    childIdsMap.set(cdpNode.nodeId, cdpNode.childIds ?? []);
  }

  // Build tree by attaching children
  for (const [nodeId, childIds] of childIdsMap) {
    if (childIds.length === 0) continue;
    const parent = nodeMap.get(nodeId);
    if (!parent) continue;

    const children: AccessibilityNode[] = [];
    for (const childId of childIds) {
      const child = nodeMap.get(childId);
      if (child) children.push(child);
    }
    if (children.length > 0) {
      parent.children = children;
    }
  }

  // The first node is the root
  return nodeMap.get(cdpNodes[0].nodeId) ?? { role: 'RootWebArea', name: '' };
}

/**
 * Wait until the DOM stops mutating for `settleMs` milliseconds.
 * Uses a MutationObserver inside the browser to detect when SPA rendering completes.
 */
async function waitForDomStable(page: Page, timeoutMs = 10_000, settleMs = 1000): Promise<void> {
  await page.waitForFunction(
    (settle: number) => new Promise<boolean>((resolve) => {
      let timer = setTimeout(() => { observer.disconnect(); resolve(true); }, settle);
      const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(() => { observer.disconnect(); resolve(true); }, settle);
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    }),
    settleMs,
    { timeout: timeoutMs },
  );
}

/**
 * Detect whether navigating from `currentUrl` to `targetUrl` is a hash-only change
 * (same origin + pathname, different hash). SPA routers use hash changes for navigation.
 */
function isHashOnlyNavigation(currentUrl: string, targetUrl: string): boolean {
  try {
    const current = new URL(currentUrl);
    const target = new URL(targetUrl);
    return current.origin === target.origin
      && current.pathname === target.pathname
      && target.hash !== '';
  } catch {
    return false;
  }
}

/**
 * Crawl a single page: launch browser, navigate, extract accessibility tree and DOM content.
 *
 * @param url - The URL to crawl
 * @param pageName - A human-readable name for this page
 * @param options - Optional configuration (headless mode, extra wait time)
 * @returns PageAuditContext with tree, DOM, and live page reference
 * @throws CrawlerError on any failure
 */
export async function crawlPage(
  url: string,
  pageName: string,
  options?: CrawlOptions,
): Promise<PageAuditContext> {
  const headless = options?.headless ?? true;
  const waitMs = options?.waitMs ?? 0;
  const existingPage = options?.existingPage;

  // If an existing page is provided, reuse it (no browser launch/cleanup)
  if (existingPage) {
    try {
      const hashNav = isHashOnlyNavigation(existingPage.url(), url);

      // Capture DOM fingerprint before navigation to detect content change
      const beforeFingerprint = hashNav
        ? await existingPage.evaluate(() => document.body.innerHTML.length)
        : 0;

      if (hashNav) {
        // For hash-only changes, goto() returns immediately (no HTTP request).
        // Use goto() rather than evaluate() to properly trigger the SPA router.
        await existingPage.goto(url, { timeout: 30_000 });

        // Wait for the SPA to fetch data and render new content
        await existingPage.waitForLoadState('networkidle').catch(() => {});

        // Wait for DOM to actually change from previous state
        await existingPage.waitForFunction(
          (prev: number) => document.body.innerHTML.length !== prev,
          beforeFingerprint,
          { timeout: 10_000 },
        ).catch(() => {});

        // Wait for DOM mutations to settle
        await waitForDomStable(existingPage);
      } else {
        await existingPage.goto(url, { timeout: 30_000, waitUntil: 'networkidle' });
        await waitForDomStable(existingPage);
      }

      if (waitMs > 0) {
        await existingPage.waitForTimeout(waitMs);
      }

      const cdpSession = await existingPage.context().newCDPSession(existingPage);
      const cdpResult = await cdpSession.send('Accessibility.getFullAXTree');
      const accessibilityTree = buildAccessibilityTree(cdpResult.nodes);
      const domContent = await existingPage.content();
      const timestamp = new Date().toISOString();

      return {
        url,
        pageName,
        accessibilityTree,
        domContent,
        page: existingPage,
        timestamp,
      };
    } catch (err) {
      throw new CrawlerError(
        `Failed to crawl page: ${err instanceof Error ? err.message : String(err)}`,
        url,
      );
    }
  }

  // Launch a new browser
  let browser: Browser | undefined;

  try {
    browser = await chromium.launch({ headless });
  } catch (err) {
    throw new CrawlerError(
      `Failed to launch browser: ${err instanceof Error ? err.message : String(err)}`,
      url,
    );
  }

  let page: Page;

  try {
    const context = await browser.newContext();
    page = await context.newPage();
  } catch (err) {
    await browser.close().catch(() => {});
    throw new CrawlerError(
      `Failed to create page: ${err instanceof Error ? err.message : String(err)}`,
      url,
    );
  }

  try {
    // Navigate with 30s timeout
    await page.goto(url, { timeout: 30_000, waitUntil: 'networkidle' });

    // Optional extra wait
    if (waitMs > 0) {
      await page.waitForTimeout(waitMs);
    }

    // Extract accessibility tree via CDP
    const cdpSession = await page.context().newCDPSession(page);
    const cdpResult = await cdpSession.send('Accessibility.getFullAXTree');
    const accessibilityTree = buildAccessibilityTree(cdpResult.nodes);

    // Extract DOM HTML
    const domContent = await page.content();

    // Timestamp
    const timestamp = new Date().toISOString();

    return {
      url,
      pageName,
      accessibilityTree,
      domContent,
      page,
      timestamp,
    };
  } catch (err) {
    // Close browser on navigation/extraction failure
    await browser.close().catch(() => {});
    throw new CrawlerError(
      `Failed to crawl page: ${err instanceof Error ? err.message : String(err)}`,
      url,
    );
  }
}

// Export for testing
export { buildAccessibilityTree, waitForDomStable, isHashOnlyNavigation };
