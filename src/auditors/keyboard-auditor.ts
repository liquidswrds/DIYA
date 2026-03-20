import type { Auditor, AuditResult, AuditIssue } from '../types/audit';

/** Info recorded for each tab stop during keyboard traversal. */
interface TabStop {
  tag: string;
  id: string;
  classes: string;
  role: string;
  name: string;
  domIndex: number;  // position in DOM order among interactive elements
}

/** Shape returned by the browser-side evaluate for interactive element count. */
interface InteractiveDomResult {
  count: number;
}

/** Shape returned by the browser-side evaluate for current focused element info. */
interface FocusedElementInfo {
  tag: string;
  id: string;
  classes: string;
  role: string;
  name: string;
  domIndex: number;
  isBody: boolean;
}

/**
 * Browser-side function that counts interactive elements in the DOM.
 * Serialized and sent to page.evaluate — runs in browser context.
 */
/* istanbul ignore next -- runs in browser, not testable in Node */
function countInteractiveDomElements(): InteractiveDomResult {
  const INTERACTIVE_SELECTORS = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
    '[role="button"]:not([disabled])',
    '[role="link"]',
    '[role="textbox"]',
    '[role="combobox"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="slider"]',
    '[role="spinbutton"]',
    '[role="switch"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
  ].join(',');

  const elements = document.querySelectorAll(INTERACTIVE_SELECTORS);
  return { count: elements.length };
}

/**
 * Browser-side function that returns info about the currently focused element.
 * Also determines its DOM position among interactive elements for order checking.
 * Serialized and sent to page.evaluate — runs in browser context.
 */
/* istanbul ignore next -- runs in browser, not testable in Node */
function getFocusedElementInfo(): FocusedElementInfo {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) {
    return { tag: 'body', id: '', classes: '', role: '', name: '', domIndex: -1, isBody: true };
  }

  const INTERACTIVE_SELECTORS = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
    '[role="button"]:not([disabled])',
    '[role="link"]',
    '[role="textbox"]',
    '[role="combobox"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="slider"]',
    '[role="spinbutton"]',
    '[role="switch"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
  ].join(',');

  const allInteractive = document.querySelectorAll(INTERACTIVE_SELECTORS);
  let domIndex = -1;
  for (let i = 0; i < allInteractive.length; i++) {
    if (allInteractive[i] === el) {
      domIndex = i;
      break;
    }
  }

  const tag = el.tagName.toLowerCase();
  const id = el.getAttribute('id') || '';
  const classes = el.getAttribute('class') || '';
  const role = el.getAttribute('role') || '';
  const ariaLabel = el.getAttribute('aria-label') || '';
  const textContent = (el.textContent || '').trim().substring(0, 80);
  const name = ariaLabel || textContent;

  return { tag, id, classes, role, name, domIndex, isBody: false };
}

/**
 * Keyboard auditor — tests keyboard operability by Tab traversal.
 *
 * This is an interactive auditor (modifies page state via keyboard).
 *
 * Approach:
 * 1. Count interactive elements in DOM
 * 2. Press Tab in a loop (max 300 or until focus cycles)
 * 3. Record each focused element
 * 4. Detect focus traps (same element 5+ consecutive times)
 *
 * Metrics (all numbers):
 * - interactive_dom_count: total interactive elements in DOM
 * - keyboard_reachable_count: unique elements that received focus via Tab
 * - reachability_ratio: reachable / max(dom_count, 1)
 * - tab_stop_count: total Tab presses in traversal
 * - focus_trap_count: number of detected focus traps
 * - has_skip_link: 1 if first focused element name matches /skip/i, else 0
 * - out_of_order_count: tab stops where DOM position goes backward
 */
/** Build a unique key for a focused element based on tag, id, classes, role, and domIndex. */
function buildElementKey(info: FocusedElementInfo): string {
  return info.id
    ? `${info.tag}#${info.id}`
    : `${info.tag}.${info.classes.split(/\s+/)[0] || ''}.${info.role}.${info.domIndex}`;
}

export const keyboardAuditor: Auditor = async (context) => {
  try {
    // 1. Count interactive elements in DOM
    const domResult: InteractiveDomResult = await context.page.evaluate(countInteractiveDomElements);
    const interactiveDomCount = domResult.count;

    // 2. Tab traversal
    const MAX_TAB_PRESSES = 300;
    const TRAP_THRESHOLD = 5;

    const tabStops: TabStop[] = [];
    const seenElementKeys = new Set<string>();
    const uniqueElements = new Set<string>();
    let focusTrapCount = 0;
    const focusTraps: { element: string; consecutiveCount: number }[] = [];
    let consecutiveSameCount = 1;
    let lastElementKey = '';
    let hasSkipLink = 0;

    for (let i = 0; i < MAX_TAB_PRESSES; i++) {
      await context.page.keyboard.press('Tab');

      const info: FocusedElementInfo = await context.page.evaluate(getFocusedElementInfo);

      // If focus returned to body, traversal is complete
      if (info.isBody) {
        break;
      }

      const elementKey = buildElementKey(info);

      // Check for skip link on first tab stop
      if (i === 0 && /skip/i.test(info.name)) {
        hasSkipLink = 1;
      }

      // Track consecutive same-element presses for trap detection
      if (elementKey === lastElementKey) {
        consecutiveSameCount++;

        if (consecutiveSameCount === TRAP_THRESHOLD) {
          // Record the focus trap
          focusTrapCount++;
          focusTraps.push({ element: elementKey, consecutiveCount: consecutiveSameCount });

          // Try escape strategies to discover elements beyond the trap
          let escaped = false;

          // Strategy 1: Escape + Tab
          await context.page.keyboard.press('Escape');
          await context.page.keyboard.press('Tab');
          const afterEscape: FocusedElementInfo = await context.page.evaluate(getFocusedElementInfo);

          if (!afterEscape.isBody) {
            const afterEscapeKey = buildElementKey(afterEscape);
            if (afterEscapeKey !== elementKey) {
              escaped = true;
              consecutiveSameCount = 1;
              lastElementKey = afterEscapeKey;
              if (!seenElementKeys.has(afterEscapeKey)) {
                seenElementKeys.add(afterEscapeKey);
                uniqueElements.add(afterEscapeKey);
                tabStops.push({
                  tag: afterEscape.tag, id: afterEscape.id, classes: afterEscape.classes,
                  role: afterEscape.role, name: afterEscape.name, domIndex: afterEscape.domIndex,
                });
              }
            }
          }

          // Strategy 2: Shift+Tab (reverse direction)
          if (!escaped) {
            await context.page.keyboard.press('Shift+Tab');
            await context.page.keyboard.press('Tab');
            const afterReverse: FocusedElementInfo = await context.page.evaluate(getFocusedElementInfo);

            if (!afterReverse.isBody) {
              const afterReverseKey = buildElementKey(afterReverse);
              if (afterReverseKey !== elementKey) {
                escaped = true;
                consecutiveSameCount = 1;
                lastElementKey = afterReverseKey;
                if (!seenElementKeys.has(afterReverseKey)) {
                  seenElementKeys.add(afterReverseKey);
                  uniqueElements.add(afterReverseKey);
                  tabStops.push({
                    tag: afterReverse.tag, id: afterReverse.id, classes: afterReverse.classes,
                    role: afterReverse.role, name: afterReverse.name, domIndex: afterReverse.domIndex,
                  });
                }
              }
            }
          }

          if (!escaped) {
            // All escape strategies failed — trap is inescapable
            break;
          }
          // Successfully escaped — continue discovering elements
          continue;
        }
        // Below trap threshold — keep tabbing to confirm
      } else {
        consecutiveSameCount = 1;

        // Cycle detection: focus returned to a DIFFERENT previously-visited element
        if (seenElementKeys.has(elementKey)) {
          break;
        }

        seenElementKeys.add(elementKey);
        uniqueElements.add(elementKey);
        tabStops.push({
          tag: info.tag,
          id: info.id,
          classes: info.classes,
          role: info.role,
          name: info.name,
          domIndex: info.domIndex,
        });
      }

      lastElementKey = elementKey;
    }

    // 3. Compute out-of-order count
    let outOfOrderCount = 0;
    for (let i = 1; i < tabStops.length; i++) {
      const prevDomIndex = tabStops[i - 1].domIndex;
      const currDomIndex = tabStops[i].domIndex;
      // Only count as out-of-order if both have valid DOM indices
      if (prevDomIndex >= 0 && currDomIndex >= 0 && currDomIndex < prevDomIndex) {
        outOfOrderCount++;
      }
    }

    // 4. Compute metrics
    const keyboardReachableCount = uniqueElements.size;
    const reachabilityRatio = interactiveDomCount > 0
      ? keyboardReachableCount / interactiveDomCount
      : 1;

    // 5. Generate issues
    const issues: AuditIssue[] = [];

    // Unreachable elements
    const unreachableCount = interactiveDomCount - keyboardReachableCount;
    if (unreachableCount > 0) {
      issues.push({
        severity: 'critical',
        element: 'multiple',
        description: `${unreachableCount} interactive element(s) are not reachable via keyboard Tab navigation`,
        wcagCriteria: '2.1.1',
        recommendation: 'Ensure all interactive elements are reachable via keyboard. Check for missing tabindex or elements hidden from tab order.',
      });
    }

    // Focus traps
    for (const trap of focusTraps) {
      issues.push({
        severity: 'critical',
        element: trap.element,
        description: `Focus trap detected on ${trap.element}: element received focus ${trap.consecutiveCount}+ consecutive times`,
        wcagCriteria: '2.1.2',
        recommendation: 'Remove the focus trap. Users must be able to navigate away from all components using the keyboard.',
      });
    }

    // Missing skip link
    if (hasSkipLink === 0) {
      issues.push({
        severity: 'minor',
        element: 'page',
        description: 'No skip navigation link detected as first keyboard-focusable element',
        wcagCriteria: '2.4.1',
        recommendation: 'Add a "Skip to main content" link as the first focusable element on the page.',
      });
    }

    // Out-of-order tab stops
    if (outOfOrderCount > 0) {
      issues.push({
        severity: 'minor',
        element: 'multiple',
        description: `${outOfOrderCount} tab stop(s) are out of DOM order (focus moves backward in document)`,
        wcagCriteria: '2.4.3',
        recommendation: 'Ensure tab order follows the visual and DOM reading order. Avoid positive tabindex values.',
      });
    }

    return {
      auditorName: 'keyboard',
      metrics: {
        interactive_dom_count: interactiveDomCount,
        keyboard_reachable_count: keyboardReachableCount,
        reachability_ratio: Math.min(reachabilityRatio, 1),
        tab_stop_count: tabStops.length,
        focus_trap_count: focusTrapCount,
        has_skip_link: hasSkipLink,
        out_of_order_count: outOfOrderCount,
      },
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'keyboard',
      metrics: {},
      issues: [
        {
          severity: 'critical',
          element: 'N/A',
          description: `Auditor failed: ${error instanceof Error ? error.message : String(error)}`,
          recommendation: 'Investigate auditor failure; page may have unexpected structure.',
        },
      ],
    };
    return result;
  }
};
