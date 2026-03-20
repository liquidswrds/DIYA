import type { Auditor, AuditResult, AuditIssue } from '../types/audit';

/** Shape returned by the browser-side evaluate function. */
interface AriaEvalResult {
  interactiveCount: number;
  labeledCount: number;
  describedbyCount: number;
  misusedRoleCount: number;
  misusedRoleDetails: { selector: string }[];
  liveRegionCount: number;
  hiddenFocusableCount: number;
  hiddenFocusableDetails: { container: string; focusable: string }[];
  hasDynamicContent: boolean;
}

/**
 * Browser-side function that inspects the DOM for ARIA attribute usage.
 * Serialized and sent to page.evaluate — runs in browser context.
 */
/* istanbul ignore next -- runs in browser, not testable in Node */
function collectAriaData(): AriaEvalResult {
  const INTERACTIVE_SELECTORS = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    '[tabindex]:not([tabindex="-1"])',
    '[role="button"]',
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

  const FOCUSABLE_SELECTORS = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  const interactiveElements = document.querySelectorAll(INTERACTIVE_SELECTORS);
  const interactiveCount = interactiveElements.length;

  let labeledCount = 0;
  interactiveElements.forEach((el) => {
    const hasAriaLabel = el.hasAttribute('aria-label') && el.getAttribute('aria-label')!.trim() !== '';
    const hasAriaLabelledby = el.hasAttribute('aria-labelledby') && el.getAttribute('aria-labelledby')!.trim() !== '';
    const hasTextContent = el.textContent !== null && el.textContent.trim() !== '';
    const id = el.getAttribute('id');
    const hasAssociatedLabel = id ? document.querySelector(`label[for="${id}"]`) !== null : false;
    const hasWrappingLabel = el.closest('label') !== null;
    const hasTitle = el.hasAttribute('title') && el.getAttribute('title')!.trim() !== '';
    if (hasAriaLabel || hasAriaLabelledby || hasTextContent || hasAssociatedLabel || hasWrappingLabel || hasTitle) {
      labeledCount++;
    }
  });

  let describedbyCount = 0;
  const inputs = document.querySelectorAll('input, select, textarea');
  inputs.forEach((input) => {
    const describedby = input.getAttribute('aria-describedby');
    if (describedby) {
      const ids = describedby.split(/\s+/);
      const allExist = ids.every((refId) => refId && document.getElementById(refId) !== null);
      if (allExist) {
        describedbyCount++;
      }
    }
  });

  let misusedRoleCount = 0;
  const misusedRoleDetails: { selector: string }[] = [];
  const roleButtons = document.querySelectorAll('[role="button"]');
  roleButtons.forEach((el) => {
    const tag = el.tagName.toLowerCase();
    const isNativeInteractive = ['button', 'a', 'input', 'select', 'textarea'].includes(tag);
    const hasTabindex = el.hasAttribute('tabindex');
    if (!isNativeInteractive && !hasTabindex) {
      misusedRoleCount++;
      const elId = el.getAttribute('id');
      const cls = el.getAttribute('class');
      let selector = tag;
      if (elId) selector += `#${elId}`;
      else if (cls) selector += `.${cls.split(/\s+/)[0]}`;
      misusedRoleDetails.push({ selector });
    }
  });

  const liveRegions = document.querySelectorAll('[aria-live]');
  const liveRegionCount = liveRegions.length;

  let hiddenFocusableCount = 0;
  const hiddenFocusableDetails: { container: string; focusable: string }[] = [];
  const hiddenContainers = document.querySelectorAll('[aria-hidden="true"]');
  hiddenContainers.forEach((container) => {
    const focusableInside = container.querySelectorAll(FOCUSABLE_SELECTORS);
    if (focusableInside.length > 0) {
      hiddenFocusableCount++;
      const tag = container.tagName.toLowerCase();
      const cId = container.getAttribute('id');
      let containerSelector = tag;
      if (cId) containerSelector += `#${cId}`;
      const firstFocusable = focusableInside[0];
      const fTag = firstFocusable.tagName.toLowerCase();
      const fId = firstFocusable.getAttribute('id');
      let focusableSelector = fTag;
      if (fId) focusableSelector += `#${fId}`;
      hiddenFocusableDetails.push({ container: containerSelector, focusable: focusableSelector });
    }
  });

  const hasDynamicContent = document.querySelector(
    '[data-live], [data-dynamic], .loading, .spinner, [role="progressbar"], [role="timer"], [role="log"], [role="marquee"]',
  ) !== null;

  return {
    interactiveCount,
    labeledCount,
    describedbyCount,
    misusedRoleCount,
    misusedRoleDetails,
    liveRegionCount,
    hiddenFocusableCount,
    hiddenFocusableDetails,
    hasDynamicContent,
  };
}

/**
 * ARIA auditor — analyzes ARIA attribute usage in the live DOM.
 *
 * Metrics (all numbers):
 * - interactive_element_count: total interactive elements in DOM
 * - labeled_element_count: those with aria-label, aria-labelledby, or non-empty text
 * - label_coverage_ratio: labeled / interactive
 * - describedby_input_count: inputs with aria-describedby pointing to existing element
 * - misused_role_count: role="button" on non-interactive element without tabindex
 * - live_region_count: elements with aria-live
 * - hidden_focusable_count: elements with aria-hidden="true" containing focusable descendants
 */
export const ariaAuditor: Auditor = async (context) => {
  try {
    const data: AriaEvalResult = await context.page.evaluate(collectAriaData);

    const labelCoverageRatio = data.interactiveCount > 0
      ? data.labeledCount / data.interactiveCount
      : 1;

    const issues: AuditIssue[] = [];

    for (const detail of data.hiddenFocusableDetails) {
      issues.push({
        severity: 'critical',
        element: detail.container,
        description: `Element with aria-hidden="true" contains focusable descendant: ${detail.focusable}`,
        wcagCriteria: '4.1.2',
        recommendation: 'Remove aria-hidden from containers with focusable elements, or remove focusable elements from the hidden container.',
      });
    }

    for (const detail of data.misusedRoleDetails) {
      issues.push({
        severity: 'major',
        element: detail.selector,
        description: `Element has role="button" but is not keyboard-focusable (missing tabindex)`,
        wcagCriteria: '2.1.1',
        recommendation: 'Add tabindex="0" to make the element keyboard-focusable, or use a native <button> element.',
      });
    }

    const unlabeledCount = data.interactiveCount - data.labeledCount;
    if (unlabeledCount > 0) {
      issues.push({
        severity: 'major',
        element: 'multiple',
        description: `${unlabeledCount} interactive element(s) lack accessible names (aria-label, aria-labelledby, or visible text)`,
        wcagCriteria: '4.1.2',
        recommendation: 'Add aria-label, aria-labelledby, or visible text content to all interactive elements.',
      });
    }

    if (data.liveRegionCount === 0 && data.hasDynamicContent) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: 'Page has dynamic content indicators but no aria-live regions',
        wcagCriteria: '4.1.3',
        recommendation: 'Add aria-live="polite" or aria-live="assertive" to containers that update dynamically.',
      });
    }

    return {
      auditorName: 'aria',
      metrics: {
        interactive_element_count: data.interactiveCount,
        labeled_element_count: data.labeledCount,
        label_coverage_ratio: labelCoverageRatio,
        describedby_input_count: data.describedbyCount,
        misused_role_count: data.misusedRoleCount,
        live_region_count: data.liveRegionCount,
        hidden_focusable_count: data.hiddenFocusableCount,
      },
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'aria',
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
