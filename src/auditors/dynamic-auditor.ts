import type { Auditor, AuditResult, AuditIssue } from '../types/audit';

/** Shape returned by the browser-side evaluate function. */
interface DynamicEvalResult {
  liveRegionCount: number;
  ariaLiveElements: { selector: string; liveValue: string; role: string }[];
  alertCount: number;
  statusCount: number;
  hasDynamicContent: boolean;
  /** Structural signals that contributed to hasDynamicContent (for diagnostics). */
  tableRowCount: number;
  interactiveElementCount: number;
  hasSearchWithResults: boolean;
  dialogCount: number;
  dialogs: {
    selector: string;
    hasAriaModal: boolean;
    hasRoleDialog: boolean;
    hasAriaLabel: boolean;
    hasAriaLabelledby: boolean;
  }[];
}

/**
 * Browser-side function that inspects the DOM for live regions,
 * alert/status roles, and modal dialog accessibility.
 * Serialized and sent to page.evaluate — runs in browser context.
 */
/* istanbul ignore next -- runs in browser, not testable in Node */
function collectDynamicData(): DynamicEvalResult {
  // Live regions: elements with aria-live attribute
  const liveElements = document.querySelectorAll('[aria-live]');
  const ariaLiveElements: { selector: string; liveValue: string; role: string }[] = [];

  liveElements.forEach((el) => {
    const tag = el.tagName.toLowerCase();
    const id = el.getAttribute('id');
    let selector = tag;
    if (id) selector += `#${id}`;
    else {
      const cls = el.getAttribute('class');
      if (cls) selector += `.${cls.split(/\s+/)[0]}`;
    }

    ariaLiveElements.push({
      selector,
      liveValue: el.getAttribute('aria-live') || '',
      role: el.getAttribute('role') || '',
    });
  });

  // Elements with role="alert" or role="status" (implicit live regions)
  const alertElements = document.querySelectorAll('[role="alert"]');
  const statusElements = document.querySelectorAll('[role="status"]');

  // Detect if page has dynamic content indicators:
  // - elements with role="alert", role="status", role="log", role="marquee", role="timer"
  // - elements with aria-live
  // - elements that might update: loading spinners, counters, notifications
  const dynamicRoles = document.querySelectorAll(
    '[role="alert"], [role="status"], [role="log"], [role="marquee"], [role="timer"], [role="progressbar"]'
  );

  // Structural signals: detect dynamic content even without ARIA attributes
  const tableRowCount = document.querySelectorAll('table tbody tr').length;
  const interactiveElements = document.querySelectorAll(
    'a[href], button, input, select, textarea, [tabindex], [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"], [role="slider"], [role="spinbutton"]'
  );
  const interactiveElementCount = interactiveElements.length;
  const hasSearchInputs = document.querySelectorAll(
    'input[type="search"], input[type="text"], [role="searchbox"]'
  ).length > 0;
  const hasResultsRegion = document.querySelectorAll(
    'table, [role="grid"], [role="list"], [role="treegrid"]'
  ).length > 0;
  const hasSearchWithResults = hasSearchInputs && hasResultsRegion;

  const hasDynamicContent =
    liveElements.length > 0 ||
    dynamicRoles.length > 0 ||
    document.querySelectorAll('[aria-busy]').length > 0 ||
    document.querySelectorAll('output').length > 0 ||
    // Structural signals: tables with data rows indicate dynamically loaded content
    tableRowCount > 0 ||
    // Large interactive element counts indicate a dynamic web application
    interactiveElementCount > 50 ||
    // Search/filter input paired with a results region indicates dynamic updates
    hasSearchWithResults;

  // Dialog elements: role="dialog" or role="alertdialog" or <dialog>
  const dialogElements = document.querySelectorAll(
    '[role="dialog"], [role="alertdialog"], dialog'
  );
  const dialogs: DynamicEvalResult['dialogs'] = [];

  dialogElements.forEach((el) => {
    const tag = el.tagName.toLowerCase();
    const id = el.getAttribute('id');
    let selector = tag;
    if (id) selector += `#${id}`;
    else {
      const cls = el.getAttribute('class');
      if (cls) selector += `.${cls.split(/\s+/)[0]}`;
    }

    const role = el.getAttribute('role') || '';
    dialogs.push({
      selector,
      hasAriaModal: el.getAttribute('aria-modal') === 'true',
      hasRoleDialog: role === 'dialog' || role === 'alertdialog' || tag === 'dialog',
      hasAriaLabel: el.hasAttribute('aria-label') && el.getAttribute('aria-label')!.trim() !== '',
      hasAriaLabelledby: el.hasAttribute('aria-labelledby') && el.getAttribute('aria-labelledby')!.trim() !== '',
    });
  });

  return {
    liveRegionCount: liveElements.length + alertElements.length + statusElements.length,
    ariaLiveElements,
    alertCount: alertElements.length,
    statusCount: statusElements.length,
    hasDynamicContent,
    tableRowCount,
    interactiveElementCount,
    hasSearchWithResults,
    dialogCount: dialogElements.length,
    dialogs,
  };
}

/**
 * Dynamic content auditor — inspects live regions, alert/status roles,
 * and modal dialog accessibility in the current DOM.
 *
 * Metrics (all numbers):
 * - live_region_coverage: 0-1 score for live region adequacy
 * - dialog_score: 0-1 score for dialog accessibility
 *
 * Simplified for MVP: does NOT trigger interactions. Only inspects
 * current DOM for aria-live, role="alert", role="status",
 * role="dialog" with aria-modal.
 *
 * Non-interactive for MVP2: reads DOM structure only.
 */
export const dynamicAuditor: Auditor = async (context) => {
  try {
    const data: DynamicEvalResult = await context.page.evaluate(collectDynamicData);

    const issues: AuditIssue[] = [];

    // Live region coverage scoring:
    // - If page has dynamic content indicators but no live regions → 0
    // - If page has no dynamic content and no live regions → 1 (not needed)
    // - If page has live regions → score based on having both assertive and polite patterns
    let liveRegionCoverage: number;

    if (data.hasDynamicContent) {
      if (data.liveRegionCount === 0) {
        // Dynamic content detected but no live regions to announce changes
        liveRegionCoverage = 0;
        const signals: string[] = [];
        if (data.tableRowCount > 0) signals.push(`${data.tableRowCount} table data rows`);
        if (data.interactiveElementCount > 50) signals.push(`${data.interactiveElementCount} interactive elements`);
        if (data.hasSearchWithResults) signals.push('search input paired with results region');
        const signalDetail = signals.length > 0
          ? ` (detected: ${signals.join(', ')})`
          : '';
        issues.push({
          severity: 'major',
          element: 'page',
          description: `Page has dynamic content${signalDetail} but contains no ARIA live regions (aria-live, role="alert", or role="status") to announce updates to screen readers`,
          wcagCriteria: '4.1.3',
          recommendation: 'Add aria-live="polite" or aria-live="assertive" regions, or use role="alert" or role="status" to announce dynamic content changes.',
        });
      } else {
        // Has live regions — score based on count relative to a baseline
        // At least 1 = 0.5, 2+ = 0.75, 3+ = 1.0
        if (data.liveRegionCount >= 3) {
          liveRegionCoverage = 1;
        } else if (data.liveRegionCount >= 2) {
          liveRegionCoverage = 0.75;
        } else {
          liveRegionCoverage = 0.5;
        }
      }
    } else {
      // No dynamic content detected — live regions not needed, perfect score
      liveRegionCoverage = 1;
    }

    // Dialog scoring:
    // - If no dialogs → 1 (no dialog problems)
    // - For each dialog: check aria-modal, role, and label
    // - Score = proportion of dialogs that are fully accessible
    let dialogScore: number;

    if (data.dialogCount === 0) {
      dialogScore = 1;
    } else {
      let accessibleDialogCount = 0;
      for (const dialog of data.dialogs) {
        const hasLabel = dialog.hasAriaLabel || dialog.hasAriaLabelledby;
        const hasModal = dialog.hasAriaModal;
        const hasRole = dialog.hasRoleDialog;

        if (hasRole && hasModal && hasLabel) {
          accessibleDialogCount++;
        } else {
          // Generate issues for each failing dialog
          if (!hasModal) {
            issues.push({
              severity: 'major',
              element: dialog.selector,
              description: `Dialog element (${dialog.selector}) is missing aria-modal="true" — screen readers may not confine navigation to the dialog`,
              wcagCriteria: '1.3.1',
              recommendation: 'Add aria-modal="true" to dialog elements to indicate modal behavior to assistive technologies.',
            });
          }
          if (!hasLabel) {
            issues.push({
              severity: 'major',
              element: dialog.selector,
              description: `Dialog element (${dialog.selector}) has no accessible label (aria-label or aria-labelledby)`,
              wcagCriteria: '4.1.2',
              recommendation: 'Add aria-label or aria-labelledby to give the dialog an accessible name.',
            });
          }
        }
      }
      dialogScore = accessibleDialogCount / data.dialogCount;
    }

    return {
      auditorName: 'dynamic',
      metrics: {
        live_region_coverage: liveRegionCoverage,
        dialog_score: dialogScore,
      },
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'dynamic',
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
