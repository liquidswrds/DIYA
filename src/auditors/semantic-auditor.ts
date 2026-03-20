import type { Auditor, AuditResult, AuditIssue } from '../types/audit';
import { getHeadingStructure, getLandmarks } from '../utils/a11y-tree';

/** Shape returned by the browser-side evaluate function for table data. */
interface TableEvalResult {
  tableCount: number;
  tableWithThCount: number;
  tableWithScopeCount: number;
  tableWithCaptionCount: number;
  tableDetails: { selector: string; hasTh: boolean; hasScope: boolean; hasCaption: boolean }[];
}

/**
 * Browser-side function that inspects the DOM for data table semantics.
 * Serialized and sent to page.evaluate — runs in browser context.
 */
/* istanbul ignore next -- runs in browser, not testable in Node */
function collectTableData(): TableEvalResult {
  // Select only data tables — exclude layout tables (role="presentation" or role="none")
  const allTables = document.querySelectorAll('table');
  const dataTables: Element[] = [];
  allTables.forEach((table) => {
    const role = table.getAttribute('role');
    if (role !== 'presentation' && role !== 'none') {
      dataTables.push(table);
    }
  });

  const tableCount = dataTables.length;
  let tableWithThCount = 0;
  let tableWithScopeCount = 0;
  let tableWithCaptionCount = 0;
  const tableDetails: TableEvalResult['tableDetails'] = [];

  dataTables.forEach((table, index) => {
    const ths = table.querySelectorAll('th');
    const hasTh = ths.length > 0;
    let hasScope = false;
    if (hasTh) {
      hasScope = Array.from(ths).every(
        (th) => th.hasAttribute('scope') && th.getAttribute('scope')!.trim() !== '',
      );
    }
    const hasCaption = table.querySelector('caption') !== null;

    if (hasTh) tableWithThCount++;
    if (hasScope) tableWithScopeCount++;
    if (hasCaption) tableWithCaptionCount++;

    const id = table.getAttribute('id');
    let selector = 'table';
    if (id) selector += `#${id}`;
    else selector += `:nth-of-type(${index + 1})`;

    tableDetails.push({ selector, hasTh, hasScope, hasCaption });
  });

  return {
    tableCount,
    tableWithThCount,
    tableWithScopeCount,
    tableWithCaptionCount,
    tableDetails,
  };
}

/**
 * Semantic structure auditor — analyzes heading hierarchy, landmarks, and table semantics.
 *
 * Metrics (all numbers):
 * - heading_count: total headings found
 * - heading_skip_count: number of heading levels skipped (h1→h3 = 1 skip)
 * - heading_hierarchy_ratio: 1 - (skip_count / max(heading_count, 1))
 * - has_main_landmark: 1 or 0
 * - has_nav_landmark: 1 or 0
 * - has_banner_landmark: 1 or 0
 * - landmark_count: total landmark count
 * - table_count: total data tables
 * - table_with_th_count: tables that have at least one <th>
 * - table_with_scope_count: tables where <th> elements have scope
 * - table_with_caption_count: tables with <caption>
 */
export const semanticAuditor: Auditor = async (context) => {
  try {
    // Extract headings and landmarks from the a11y tree
    const headings = getHeadingStructure(context.accessibilityTree);
    const landmarks = getLandmarks(context.accessibilityTree);

    // Compute heading skip count
    let headingSkipCount = 0;
    const headingSkipDetails: { from: number; to: number }[] = [];
    for (let i = 1; i < headings.length; i++) {
      const prev = headings[i - 1].level;
      const curr = headings[i].level;
      // A skip occurs when the current heading is deeper than the previous + 1
      // e.g. h1 → h3 skips h2 (1 skip), h2 → h5 skips h3,h4 (2 skips — but PRD says 1 skip per gap)
      if (curr > prev + 1) {
        headingSkipCount++;
        headingSkipDetails.push({ from: prev, to: curr });
      }
    }

    const headingCount = headings.length;
    const headingHierarchyRatio = 1 - (headingSkipCount / Math.max(headingCount, 1));

    // Landmark flags
    const landmarkRoles = landmarks.map((l) => l.role.toLowerCase());
    const hasMainLandmark = landmarkRoles.includes('main') ? 1 : 0;
    const hasNavLandmark = landmarkRoles.includes('navigation') ? 1 : 0;
    const hasBannerLandmark = landmarkRoles.includes('banner') ? 1 : 0;
    const landmarkCount = landmarks.length;

    // Extract table data from DOM
    const tableData: TableEvalResult = await context.page.evaluate(collectTableData);

    const issues: AuditIssue[] = [];

    // Heading skip issues
    for (const skip of headingSkipDetails) {
      issues.push({
        severity: 'major',
        element: `heading level h${skip.from} → h${skip.to}`,
        description: `Heading level skipped: h${skip.from} is followed by h${skip.to} (h${skip.from + 1} is missing)`,
        wcagCriteria: '1.3.1',
        recommendation: 'Ensure heading levels are sequential without skipping levels.',
      });
    }

    // Missing landmark issues
    if (hasMainLandmark === 0) {
      issues.push({
        severity: 'major',
        element: 'page',
        description: 'Page is missing a main landmark (<main> or role="main")',
        wcagCriteria: '1.3.1',
        recommendation: 'Add a <main> element to wrap the primary content of the page.',
      });
    }

    if (hasNavLandmark === 0) {
      issues.push({
        severity: 'minor',
        element: 'page',
        description: 'Page is missing a navigation landmark (<nav> or role="navigation")',
        wcagCriteria: '1.3.1',
        recommendation: 'Add a <nav> element to wrap navigation links.',
      });
    }

    // Table issues
    for (const table of tableData.tableDetails) {
      if (!table.hasTh) {
        issues.push({
          severity: 'major',
          element: table.selector,
          description: `Data table has no <th> header cells`,
          wcagCriteria: '1.3.1',
          recommendation: 'Add <th> elements to identify column and/or row headers.',
        });
      } else if (!table.hasScope) {
        issues.push({
          severity: 'minor',
          element: table.selector,
          description: `Data table <th> elements lack scope attribute`,
          wcagCriteria: '1.3.1',
          recommendation: 'Add scope="col" or scope="row" to <th> elements to clarify header relationships.',
        });
      }
    }

    return {
      auditorName: 'semantic',
      metrics: {
        heading_count: headingCount,
        heading_skip_count: headingSkipCount,
        heading_hierarchy_ratio: headingHierarchyRatio,
        has_main_landmark: hasMainLandmark,
        has_nav_landmark: hasNavLandmark,
        has_banner_landmark: hasBannerLandmark,
        landmark_count: landmarkCount,
        table_count: tableData.tableCount,
        table_with_th_count: tableData.tableWithThCount,
        table_with_scope_count: tableData.tableWithScopeCount,
        table_with_caption_count: tableData.tableWithCaptionCount,
      },
      issues,
    };
  } catch (error) {
    const result: AuditResult = {
      auditorName: 'semantic',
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
