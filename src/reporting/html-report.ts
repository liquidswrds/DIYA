import type { PageScore, ScoredAuditResult } from '../scoring/scorer';
import type { FullAuditReport, ReportMetadata } from './json-report';
import type { AuditIssue } from '../types/audit';
import type { CoverageMatrix, RoleCoverage, TksCoverage } from '../types/nice';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';

/**
 * Returns a CSS background color for a score value (0-1).
 * Red for low scores, yellow for medium, green for high.
 */
function scoreColor(score: number): string {
  if (score >= 0.8) return '#2d7a2d';
  if (score >= 0.6) return '#8a7a00';
  if (score >= 0.4) return '#b07000';
  return '#a02020';
}

/**
 * Returns a CSS class name for a severity level.
 */
function severityClass(severity: string): string {
  switch (severity) {
    case 'critical': return 'severity-critical';
    case 'major': return 'severity-major';
    case 'minor': return 'severity-minor';
    default: return '';
  }
}

/**
 * Escape HTML special characters to prevent XSS in report output.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Format a score as a percentage string.
 */
function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`;
}

/**
 * Generate the summary section HTML.
 */
function renderSummary(report: FullAuditReport): string {
  const { metadata, overallScore, issuesSummary } = report;
  return `
    <section class="summary">
      <details open>
        <summary><h2>Audit Summary</h2></summary>
        <div class="summary-grid">
          <div class="summary-card">
            <div class="card-label">Overall Score</div>
            <div class="card-value score-badge" style="background-color: ${scoreColor(overallScore)}">
              ${formatScore(overallScore)}
            </div>
          </div>
          <div class="summary-card">
            <div class="card-label">Pages Audited</div>
            <div class="card-value">${metadata.pageCount}</div>
          </div>
          <div class="summary-card">
            <div class="card-label">Auditors Run</div>
            <div class="card-value">${metadata.auditorCount}</div>
          </div>
          <div class="summary-card">
            <div class="card-label">Total Issues</div>
            <div class="card-value">${issuesSummary.total}</div>
          </div>
        </div>
        <div class="issue-breakdown">
          <span class="severity-critical">Critical: ${issuesSummary.critical}</span>
          <span class="severity-major">Major: ${issuesSummary.major}</span>
          <span class="severity-minor">Minor: ${issuesSummary.minor}</span>
        </div>
        <div class="metadata">
          <p>Tool: <strong>${escapeHtml(metadata.toolName)}</strong> |
             URL: <strong>${escapeHtml(metadata.baseUrl)}</strong> |
             Date: <strong>${escapeHtml(metadata.timestamp)}</strong></p>
        </div>
      </details>
    </section>`;
}

/**
 * Generate the per-page scores table HTML.
 */
function renderPageScores(pages: PageScore[]): string {
  if (pages.length === 0) {
    return '<section class="page-scores"><details open><summary><h2>Page Scores</h2></summary><p>No pages audited.</p></details></section>';
  }

  // Collect all unique auditor names across all pages
  const auditorNames = new Set<string>();
  for (const page of pages) {
    for (const result of page.auditResults) {
      auditorNames.add(result.auditorName);
    }
  }
  const sortedAuditors = Array.from(auditorNames).sort();

  const headerCells = sortedAuditors
    .map(name => `<th>${escapeHtml(name)}</th>`)
    .join('');

  const rows = pages.map(page => {
    const resultMap = new Map<string, { score: number; skipped?: boolean }>();
    for (const result of page.auditResults) {
      resultMap.set(result.auditorName, { score: result.score, skipped: result.skipped });
    }

    const auditorCells = sortedAuditors.map(name => {
      const entry = resultMap.get(name);
      if (entry === undefined) {
        return '<td class="score-cell skipped">—</td>';
      }
      if (entry.skipped) {
        return '<td class="score-cell skipped">Skipped</td>';
      }
      return `<td class="score-cell" style="background-color: ${scoreColor(entry.score)}">${formatScore(entry.score)}</td>`;
    }).join('');

    return `
      <tr>
        <td>${escapeHtml(page.pageName)}</td>
        ${auditorCells}
        <td class="score-cell" style="background-color: ${scoreColor(page.compositeScore)}">${formatScore(page.compositeScore)}</td>
      </tr>`;
  }).join('');

  return `
    <section class="page-scores">
      <details open>
        <summary><h2>Page Scores</h2></summary>
        <table>
          <thead>
            <tr>
              <th>Page</th>
              ${headerCells}
              <th>Composite</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </details>
    </section>`;
}

/**
 * Generate the issues table HTML, grouped by page and sorted by severity.
 */
function renderIssues(pages: PageScore[]): string {
  const severityOrder: Record<string, number> = { critical: 0, major: 1, minor: 2 };

  // Collect all issues with page and auditor context
  const allIssues: Array<{
    pageName: string;
    auditorName: string;
    issue: AuditIssue;
  }> = [];

  for (const page of pages) {
    for (const result of page.auditResults) {
      for (const issue of result.issues) {
        allIssues.push({
          pageName: page.pageName,
          auditorName: result.auditorName,
          issue,
        });
      }
    }
  }

  if (allIssues.length === 0) {
    return '<section class="issues"><details open><summary><h2>Issues</h2></summary><p>No issues found.</p></details></section>';
  }

  // Sort: by page name, then severity (critical first), then auditor
  allIssues.sort((a, b) => {
    const pageCompare = a.pageName.localeCompare(b.pageName);
    if (pageCompare !== 0) return pageCompare;
    const sevCompare = (severityOrder[a.issue.severity] ?? 3) - (severityOrder[b.issue.severity] ?? 3);
    if (sevCompare !== 0) return sevCompare;
    return a.auditorName.localeCompare(b.auditorName);
  });

  const rows = allIssues.map(({ pageName, auditorName, issue }) => `
    <tr>
      <td>${escapeHtml(pageName)}</td>
      <td><span class="${severityClass(issue.severity)}">${escapeHtml(issue.severity)}</span></td>
      <td>${escapeHtml(auditorName)}</td>
      <td>${escapeHtml(issue.element)}</td>
      <td>${escapeHtml(issue.description)}</td>
      <td>${issue.wcagCriteria ? escapeHtml(issue.wcagCriteria) : '—'}</td>
      <td>${escapeHtml(issue.recommendation)}</td>
    </tr>`).join('');

  return `
    <section class="issues">
      <details open>
        <summary><h2>Issues (${allIssues.length})</h2></summary>
        <table>
          <thead>
            <tr>
              <th>Page</th>
              <th>Severity</th>
              <th>Auditor</th>
              <th>Element</th>
              <th>Description</th>
              <th>WCAG</th>
              <th>Recommendation</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </details>
    </section>`;
}

/**
 * Returns a CSS background color for a TKS coverage status.
 */
function statusColor(status: string): string {
  switch (status) {
    case 'accessible': return '#2d7a2d';
    case 'partial': return '#8a7a00';
    case 'inaccessible': return '#a02020';
    case 'blocked': return '#c62828';
    case 'insufficient-data': return '#5a7d9a';
    case 'unmapped': return '#888';
    case 'not-mappable': return '#b0b0b0';
    default: return '#ccc';
  }
}

/** Maps auditor names to NICE scoring dimensions. */
const AUDITOR_DIMENSION_MAP: Record<string, string> = {
  keyboard: 'operability',
  dynamic: 'completion feedback',
  semantic: 'navigational complexity',
};

/**
 * Barrier severity badge color mapping.
 */
function barrierSeverityColor(severity: string): string {
  switch (severity) {
    case 'critical': return '#c62828';
    case 'serious': return '#e65100';
    case 'moderate': return '#f9a825';
    case 'minor': return '#757575';
    default: return '#999';
  }
}

/**
 * Barrier severity badge text color (white on dark backgrounds, dark on light).
 */
function barrierSeverityTextColor(severity: string): string {
  switch (severity) {
    case 'moderate': return '#333';
    default: return '#fff';
  }
}

/**
 * Render a blocking issue string, parsing optional [severity] prefix into a colored badge.
 * Format: "[critical] Focus trap detected" → badge + text.
 * Plain strings without a prefix are rendered as-is.
 */
function renderBlockingIssue(issue: string): string {
  const match = issue.match(/^\[(critical|serious|moderate|minor)\]\s*(.*)$/);
  if (match) {
    const severity = match[1];
    const description = match[2];
    return `<span class="barrier-badge" style="background-color: ${barrierSeverityColor(severity)}; color: ${barrierSeverityTextColor(severity)};">${escapeHtml(severity)}</span> ${escapeHtml(description)}`;
  }
  return escapeHtml(issue);
}

/**
 * Extract skipped auditor names from page audit results.
 * Returns deduplicated sorted list of auditor names that were skipped on any page.
 */
function getSkippedAuditors(pages: PageScore[]): string[] {
  const skipped = new Set<string>();
  for (const page of pages) {
    for (const result of page.auditResults) {
      if (result.skipped) {
        skipped.add(result.auditorName);
      }
    }
  }
  return Array.from(skipped).sort();
}

/**
 * Render a bridging explanation between the Audit Summary and NICE Coverage sections.
 * Explains how the two scores differ and why they may not align.
 */
function renderScoreBridge(report: FullAuditReport, matrix: CoverageMatrix): string {
  const auditPct = formatScore(report.overallScore);
  const nicePct = formatScore(matrix.summary.averageTksScore);
  return `
    <section class="score-bridge">
      <details open>
        <summary><h2>Understanding the Scores</h2></summary>
        <div class="bridge-comparison">
          <div class="bridge-card">
            <div class="bridge-label">Audit Summary Score</div>
            <div class="bridge-value" style="background-color: ${scoreColor(report.overallScore)}">${auditPct}</div>
            <p class="bridge-desc">Measures technical accessibility of the UI — whether elements have proper labels, roles, contrast, and structure.</p>
          </div>
          <div class="bridge-arrow">&#8594;</div>
          <div class="bridge-card">
            <div class="bridge-label">NICE Coverage Score</div>
            <div class="bridge-value" style="background-color: ${scoreColor(matrix.summary.averageTksScore)}">${nicePct}</div>
            <p class="bridge-desc">Measures whether specific cybersecurity TKS items (Tasks, Knowledge, Skills) can be performed accessibly using the audited tool.</p>
          </div>
        </div>
        <p class="bridge-note">These scores use different methodologies and may differ significantly. A technically accessible page can still produce inaccessible task workflows if keyboard navigation, dynamic content, or multi-step interactions are not fully supported. Conversely, partial audit data (e.g., skipped auditors) can lower the NICE score even when the audited aspects score well.</p>
      </details>
    </section>`;
}

/**
 * Render the assessment context banner for the NICE coverage section.
 * Shows a warning when auditors were skipped or confidence is low.
 */
function renderAssessmentBanner(summary: CoverageMatrix['summary'], skippedAuditors: string[]): string {
  if (summary.overallConfidence >= 0.7 && skippedAuditors.length === 0) {
    return '';
  }

  const skippedAuditorSet = new Set(skippedAuditors);
  const allDimensions = ['discoverability', 'operability', 'completion feedback', 'navigational complexity'];
  const skippedDimensions = allDimensions.filter(d =>
    Object.entries(AUDITOR_DIMENSION_MAP).some(([a, dim]) => dim === d && skippedAuditorSet.has(a))
  );
  const assessedDimensions = allDimensions.filter(d => !skippedDimensions.includes(d));

  let message = '<strong>Partial Assessment:</strong> ';
  if (skippedAuditors.length > 0) {
    const auditorList = skippedAuditors.map(a => escapeHtml(a)).join(' and ');
    message += `${auditorList} auditor${skippedAuditors.length > 1 ? 's were' : ' was'} skipped. `;
    if (assessedDimensions.length > 0) {
      message += `TKS scores reflect ${assessedDimensions.join(' and ')} only. `;
    }
    if (skippedDimensions.length > 0) {
      const dimList = skippedDimensions.join(' and ');
      message += `Not assessed: ${dimList}. `;
    }
  } else {
    message += `Overall assessment confidence is ${formatScore(summary.overallConfidence)}. `;
  }

  if (skippedAuditors.length > 0) {
    message += `Run without --skip-interactive for complete assessment.`;
  } else {
    message += `Check blocking issues for details on incomplete assessment data.`;
  }

  return `
      <div class="assessment-banner">
        <span class="banner-icon">&#9888;</span>
        <div class="banner-content">
          <p>${message}</p>
          <p class="banner-confidence">Assessment confidence: <strong>${formatScore(summary.overallConfidence)}</strong></p>
        </div>
      </div>`;
}

/**
 * Render filter/sort controls for the TKS detail table.
 */
function renderTksTableControls(roleCoverages: RoleCoverage[]): string {
  const statusOptions = ['all', 'accessible', 'partial', 'inaccessible', 'blocked', 'insufficient-data', 'unmapped', 'not-mappable'];
  const statusButtons = statusOptions.map(s => {
    const label = s === 'all' ? 'All' : s;
    const activeClass = s === 'all' ? ' active' : '';
    return `<button class="filter-btn${activeClass}" data-filter-status="${s}">${escapeHtml(label)}</button>`;
  }).join('');

  const roleOptions = roleCoverages.map(r =>
    `<option value="${escapeHtml(r.roleId)}">${escapeHtml(r.roleTitle)} (${escapeHtml(r.roleId)})</option>`
  ).join('');

  return `
      <div class="tks-controls">
        <div class="tks-controls-row">
          <div class="filter-group">
            <label>Status:</label>
            <div class="status-filters">${statusButtons}</div>
          </div>
          <div class="filter-group">
            <label for="role-filter">Role:</label>
            <select id="role-filter">
              <option value="all">All roles</option>
              ${roleOptions}
            </select>
          </div>
        </div>
        <div class="tks-controls-row">
          <div class="filter-group">
            <label for="tks-search">Search:</label>
            <input type="text" id="tks-search" placeholder="TKS ID or description..." />
          </div>
          <div class="filter-group">
            <label for="tks-sort">Sort by:</label>
            <select id="tks-sort">
              <option value="default">Default (by role)</option>
              <option value="score-asc">Score (low to high)</option>
              <option value="score-desc">Score (high to low)</option>
              <option value="tks-asc">TKS ID (A-Z)</option>
              <option value="tks-desc">TKS ID (Z-A)</option>
              <option value="status">Status</option>
            </select>
          </div>
        </div>
        <div class="tks-count" id="tks-count"></div>
      </div>`;
}

/**
 * Generate inline JavaScript for TKS table filtering, sorting, and search.
 * Returns empty string if no table is present (no NICE matrix).
 */
function renderTksTableScript(): string {
  return `<script>
(function() {
  var table = document.getElementById('tks-table');
  if (!table) return;

  var rows = Array.prototype.slice.call(table.querySelectorAll('tr.tks-row'));
  var roleHeaders = Array.prototype.slice.call(table.querySelectorAll('tr.role-header-row'));
  var countEl = document.getElementById('tks-count');
  var searchInput = document.getElementById('tks-search');
  var roleFilter = document.getElementById('role-filter');
  var sortSelect = document.getElementById('tks-sort');
  var statusBtns = document.querySelectorAll('.filter-btn[data-filter-status]');

  var activeStatus = 'all';
  var activeRole = 'all';
  var searchTerm = '';
  var sortMode = 'default';

  // Store original order indices for default sort
  rows.forEach(function(row, i) { row._origIndex = i; });

  var statusOrder = { 'accessible': 0, 'partial': 1, 'inaccessible': 2, 'blocked': 3, 'insufficient-data': 4, 'unmapped': 5, 'not-mappable': 6 };

  function applyFilters() {
    var visible = 0;
    var total = rows.length;
    var lowerSearch = searchTerm.toLowerCase();

    rows.forEach(function(row) {
      var status = row.getAttribute('data-status');
      var role = row.getAttribute('data-role');
      var tks = row.getAttribute('data-tks').toLowerCase();
      var desc = row.getAttribute('data-description');

      var show = true;
      if (activeStatus !== 'all' && status !== activeStatus) show = false;
      if (activeRole !== 'all' && role !== activeRole) show = false;
      if (lowerSearch && tks.indexOf(lowerSearch) === -1 && desc.indexOf(lowerSearch) === -1) show = false;

      row.style.display = show ? '' : 'none';
      if (show) visible++;
    });

    // Show/hide role header rows based on whether any child rows are visible
    roleHeaders.forEach(function(header) {
      var headerRole = header.getAttribute('data-role');
      var hasVisible = rows.some(function(row) {
        return row.getAttribute('data-role') === headerRole && row.style.display !== 'none';
      });
      header.style.display = hasVisible ? '' : 'none';
    });

    if (countEl) {
      countEl.textContent = 'Showing ' + visible + ' of ' + total + ' TKS items';
    }
  }

  function applySort() {
    var tbody = table.querySelector('tbody');
    if (!tbody) return;

    if (sortMode === 'default') {
      // Restore original order: role headers + their rows
      roleHeaders.forEach(function(header) {
        tbody.appendChild(header);
        var headerRole = header.getAttribute('data-role');
        rows.filter(function(r) { return r.getAttribute('data-role') === headerRole; })
            .sort(function(a, b) { return a._origIndex - b._origIndex; })
            .forEach(function(r) { tbody.appendChild(r); });
      });
    } else {
      // Hide role headers when sorting across roles
      roleHeaders.forEach(function(h) { h.style.display = 'none'; });

      var sorted = rows.slice();
      if (sortMode === 'score-asc') {
        sorted.sort(function(a, b) { return parseFloat(a.getAttribute('data-score')) - parseFloat(b.getAttribute('data-score')); });
      } else if (sortMode === 'score-desc') {
        sorted.sort(function(a, b) { return parseFloat(b.getAttribute('data-score')) - parseFloat(a.getAttribute('data-score')); });
      } else if (sortMode === 'tks-asc') {
        sorted.sort(function(a, b) { return a.getAttribute('data-tks').localeCompare(b.getAttribute('data-tks')); });
      } else if (sortMode === 'tks-desc') {
        sorted.sort(function(a, b) { return b.getAttribute('data-tks').localeCompare(a.getAttribute('data-tks')); });
      } else if (sortMode === 'status') {
        sorted.sort(function(a, b) {
          var sa = statusOrder[a.getAttribute('data-status')] || 99;
          var sb = statusOrder[b.getAttribute('data-status')] || 99;
          return sa - sb;
        });
      }
      sorted.forEach(function(r) { tbody.appendChild(r); });
    }

    applyFilters();
  }

  // Status filter buttons
  Array.prototype.forEach.call(statusBtns, function(btn) {
    btn.addEventListener('click', function() {
      activeStatus = btn.getAttribute('data-filter-status');
      Array.prototype.forEach.call(statusBtns, function(b) { b.classList.remove('active'); });
      btn.classList.add('active');
      applyFilters();
    });
  });

  // Role filter
  if (roleFilter) {
    roleFilter.addEventListener('change', function() {
      activeRole = roleFilter.value;
      applyFilters();
    });
  }

  // Search input
  if (searchInput) {
    searchInput.addEventListener('input', function() {
      searchTerm = searchInput.value;
      applyFilters();
    });
  }

  // Sort select
  if (sortSelect) {
    sortSelect.addEventListener('change', function() {
      sortMode = sortSelect.value;
      applySort();
    });
  }

  // Initial count
  applyFilters();
})();
</script>`;
}

/**
 * Generate the NICE coverage section with real data or placeholder.
 */
function renderNiceCoverage(matrix?: CoverageMatrix, skippedAuditors: string[] = []): string {
  if (!matrix) {
    return `
    <section class="nice-coverage">
      <details open>
        <summary><h2>NICE Framework Coverage</h2></summary>
        <p class="placeholder">NICE Protect &amp; Defend role coverage analysis will appear here when --nice-matrix is enabled.</p>
      </details>
    </section>`;
  }

  const { roleCoverages, tksCoverages, summary } = matrix;
  const bannerHtml = renderAssessmentBanner(summary, skippedAuditors);

  // Role summary cards
  const roleCards = roleCoverages.map(role => `
    <div class="role-card">
      <div class="role-title">${escapeHtml(role.roleTitle)}</div>
      <div class="role-id">${escapeHtml(role.roleId)}</div>
      <div class="role-score" style="background-color: ${scoreColor(role.overallScore)}">${formatScore(role.overallScore)}</div>
      <div class="role-stats">
        <span class="nice-accessible">${role.accessibleTks} accessible</span>
        <span class="nice-partial">${role.partialTks} partial</span>
        <span class="nice-inaccessible">${role.inaccessibleTks} inaccessible</span>${role.blockedTks > 0 ? `
        <span class="nice-blocked">${role.blockedTks} blocked</span>` : ''}${role.insufficientDataTks > 0 ? `
        <span class="nice-insufficient-data">${role.insufficientDataTks} insufficient data</span>` : ''}
        <span class="nice-unmapped">${role.unmappedTks} unmapped</span>${role.notMappableTks > 0 ? `
        <span class="nice-not-mappable">${role.notMappableTks} not mappable</span>` : ''}
      </div>
      <div class="role-assessed">${role.assessedTks} of ${role.totalTks} TKS items assessed</div>
    </div>`).join('');

  // TKS heatmap table — grouped by role
  const roleGroups = roleCoverages.map(role => {
    const roleTks = tksCoverages.filter(kc => kc.roleId === role.roleId);
    const rows = roleTks.map(kc => {
      const tooltip = kc.status === 'insufficient-data'
        ? ' title="Score based on incomplete audit data — some auditors were not run for this TKS item&#39;s tasks"'
        : '';
      return `
      <tr class="tks-row" data-status="${escapeHtml(kc.status)}" data-role="${escapeHtml(kc.roleId)}" data-tks="${escapeHtml(kc.tksId)}" data-score="${kc.score}" data-description="${escapeHtml(kc.tksDescription.toLowerCase())}">
        <td><span class="tks-status" style="background-color: ${statusColor(kc.status)}; color: #fff; padding: 0.15rem 0.4rem; border-radius: 3px;"${tooltip}>${escapeHtml(kc.status)}</span></td>
        <td>${escapeHtml(kc.tksId)}</td>
        <td>${escapeHtml(kc.tksType)}</td>
        <td>${escapeHtml(kc.tksDescription)}</td>
        <td class="score-cell" style="background-color: ${kc.status === 'unmapped' ? '#f0f0f0' : scoreColor(kc.score)}; ${kc.status === 'unmapped' ? 'color: #999;' : ''}">${kc.status === 'unmapped' ? '—' : formatScore(kc.score)}</td>
        <td>${kc.taskCount}</td>
        <td>${kc.blockingIssues.length > 0 ? kc.blockingIssues.map(renderBlockingIssue).join('; ') : '—'}</td>
      </tr>`;
    }).join('');

    return `
      <tr class="role-header-row" data-role="${escapeHtml(role.roleId)}">
        <td colspan="7"><strong>${escapeHtml(role.roleTitle)}</strong> (${escapeHtml(role.roleId)}) — ${formatScore(role.overallScore)} avg score</td>
      </tr>
      ${rows}`;
  }).join('');

  // Narrative
  const narrativeHtml = escapeHtml(summary.narrative).replace(/\. /g, '.<br>');

  return `
    <section class="nice-coverage">
      <details open>
        <summary><h2>NICE Framework Coverage</h2></summary>${bannerHtml}
        <div class="nice-summary">
          <p><strong>Overall Coverage:</strong> ${formatScore(summary.averageTksScore)} average TKS accessibility score</p>
          <p>${summary.totalAccessible} of ${summary.totalAssessed} TKS items fully accessible (${formatScore(summary.overallCoverageRatio)})</p>
          <p>${summary.totalRoles} roles evaluated | ${summary.totalUniqueTks} unique TKS items | ${summary.totalAssessed} assessed | ${summary.totalUnmapped} unmapped${summary.totalBlocked > 0 ? ` | ${summary.totalBlocked} blocked` : ''}</p>
        </div>
        <div class="role-grid">${roleCards}</div>
        <div class="nice-narrative">
          <h3>Coverage Narrative</h3>
          <p>${narrativeHtml}</p>
        </div>
        <h3>TKS Coverage Detail</h3>
        ${renderTksTableControls(roleCoverages)}
        <table class="nice-table" id="tks-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>TKS ID</th>
              <th>Type</th>
              <th>Description</th>
              <th>Score</th>
              <th>Tasks</th>
              <th>Blocking Issues</th>
            </tr>
          </thead>
          <tbody>
            ${roleGroups}
          </tbody>
        </table>
      </details>
    </section>`;
}

/**
 * Generate the full HTML report as a self-contained string.
 */
export function generateHtmlReport(report: FullAuditReport, niceMatrix?: CoverageMatrix): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DIYA Accessibility Audit Report</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
      color: #222;
      background: #f5f5f5;
      padding: 2rem;
    }
    h1 { font-size: 1.8rem; margin-bottom: 0.5rem; }
    h2 { font-size: 1.3rem; margin-bottom: 1rem; border-bottom: 2px solid #ddd; padding-bottom: 0.3rem; }
    h3 { font-size: 1.1rem; margin: 1rem 0 0.5rem; }
    section { background: #fff; border-radius: 8px; padding: 1.5rem; margin-bottom: 1.5rem; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
    details { width: 100%; }
    details summary { cursor: pointer; list-style: none; display: flex; align-items: center; justify-content: space-between; }
    details summary::-webkit-details-marker { display: none; }
    details summary::marker { display: none; content: ''; }
    details summary::after { content: '\\25B2'; font-size: 0.7rem; color: #999; transition: transform 0.2s ease; flex-shrink: 0; margin-left: 0.5rem; }
    details:not([open]) summary::after { transform: rotate(180deg); }
    details summary h2 { margin-bottom: 0; border-bottom: none; padding-bottom: 0; flex-grow: 1; }
    details[open] summary { margin-bottom: 1rem; border-bottom: 2px solid #ddd; padding-bottom: 0.3rem; }
    .header { text-align: center; margin-bottom: 1.5rem; }
    .header p { color: #666; }
    .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; margin-bottom: 1rem; }
    .summary-card { text-align: center; padding: 1rem; background: #f9f9f9; border-radius: 6px; }
    .card-label { font-size: 0.85rem; color: #666; margin-bottom: 0.3rem; }
    .card-value { font-size: 1.5rem; font-weight: bold; }
    .score-badge { color: #fff; padding: 0.2rem 0.6rem; border-radius: 4px; display: inline-block; }
    .issue-breakdown { text-align: center; margin: 1rem 0; }
    .issue-breakdown span { margin: 0 0.8rem; padding: 0.2rem 0.6rem; border-radius: 3px; font-weight: 500; }
    .metadata { text-align: center; color: #666; font-size: 0.85rem; margin-top: 1rem; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    th, td { padding: 0.6rem 0.8rem; text-align: left; border-bottom: 1px solid #eee; }
    th { background: #f0f0f0; font-weight: 600; position: sticky; top: 0; }
    .score-cell { text-align: center; color: #fff; font-weight: 600; }
    .score-cell.skipped { color: #999; background: #f0f0f0 !important; }
    .severity-critical { background: #fdd; color: #a02020; padding: 0.15rem 0.4rem; border-radius: 3px; font-weight: 600; }
    .severity-major { background: #ffd; color: #8a6000; padding: 0.15rem 0.4rem; border-radius: 3px; font-weight: 600; }
    .severity-minor { background: #ddf; color: #3060a0; padding: 0.15rem 0.4rem; border-radius: 3px; font-weight: 600; }
    .placeholder { color: #999; font-style: italic; text-align: center; padding: 2rem; }
    .footer { text-align: center; color: #999; font-size: 0.8rem; margin-top: 1rem; }
    .role-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; margin: 1rem 0; }
    .role-card { text-align: center; padding: 1rem; background: #f9f9f9; border-radius: 6px; border: 1px solid #e0e0e0; }
    .role-title { font-weight: 600; font-size: 0.95rem; margin-bottom: 0.2rem; }
    .role-id { font-size: 0.8rem; color: #666; margin-bottom: 0.5rem; }
    .role-score { color: #fff; padding: 0.2rem 0.6rem; border-radius: 4px; display: inline-block; font-size: 1.2rem; font-weight: bold; margin-bottom: 0.5rem; }
    .role-stats { font-size: 0.8rem; margin-bottom: 0.3rem; }
    .role-stats span { display: inline-block; margin: 0.1rem 0.3rem; padding: 0.1rem 0.3rem; border-radius: 3px; }
    .nice-accessible { background: #dfd; color: #2d7a2d; }
    .nice-partial { background: #ffd; color: #8a7a00; }
    .nice-inaccessible { background: #fdd; color: #a02020; }
    .nice-insufficient-data { background: #dde4ea; color: #5a7d9a; }
    .nice-unmapped { background: #eee; color: #888; }
    .nice-not-mappable { background: #e8e8e8; color: #b0b0b0; }
    .nice-blocked { background: #ffcdd2; color: #c62828; }
    .role-assessed { font-size: 0.8rem; color: #666; }
    .nice-summary { text-align: center; margin-bottom: 1rem; }
    .nice-summary p { margin: 0.3rem 0; }
    .nice-narrative { background: #f9f9f9; border-radius: 6px; padding: 1rem; margin: 1rem 0; }
    .nice-narrative p { line-height: 1.8; }
    .nice-table td { font-size: 0.85rem; }
    .role-header-row td { background: #e8e8e8; font-size: 0.9rem; padding: 0.4rem 0.8rem; }
    .assessment-banner { display: flex; align-items: flex-start; gap: 0.75rem; background: #fff3cd; border: 1px solid #ffc107; border-radius: 6px; padding: 1rem; margin-bottom: 1rem; }
    .banner-icon { font-size: 1.5rem; line-height: 1; flex-shrink: 0; }
    .banner-content p { margin: 0.2rem 0; }
    .banner-confidence { font-size: 0.85rem; color: #666; }
    .tks-controls { background: #f9f9f9; border: 1px solid #e0e0e0; border-radius: 6px; padding: 0.75rem 1rem; margin-bottom: 0.75rem; }
    .tks-controls-row { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; margin-bottom: 0.5rem; }
    .tks-controls-row:last-of-type { margin-bottom: 0.25rem; }
    .filter-group { display: flex; align-items: center; gap: 0.4rem; }
    .filter-group label { font-size: 0.85rem; font-weight: 600; white-space: nowrap; }
    .status-filters { display: flex; flex-wrap: wrap; gap: 0.25rem; }
    .filter-btn { border: 1px solid #ccc; background: #fff; padding: 0.2rem 0.5rem; border-radius: 3px; cursor: pointer; font-size: 0.8rem; }
    .filter-btn:hover { background: #e8e8e8; }
    .filter-btn.active { background: #4a6fa5; color: #fff; border-color: #4a6fa5; }
    #tks-search { padding: 0.25rem 0.5rem; border: 1px solid #ccc; border-radius: 3px; font-size: 0.85rem; width: 220px; }
    #role-filter, #tks-sort { padding: 0.25rem 0.4rem; border: 1px solid #ccc; border-radius: 3px; font-size: 0.85rem; }
    .tks-count { font-size: 0.85rem; color: #666; padding-top: 0.25rem; }
    .bridge-comparison { display: flex; align-items: center; justify-content: center; gap: 1.5rem; margin: 1rem 0; flex-wrap: wrap; }
    .bridge-card { text-align: center; padding: 1rem; background: #f9f9f9; border-radius: 6px; border: 1px solid #e0e0e0; flex: 0 1 220px; }
    .bridge-label { font-size: 0.85rem; color: #666; margin-bottom: 0.3rem; font-weight: 600; }
    .bridge-value { color: #fff; padding: 0.3rem 0.8rem; border-radius: 4px; display: inline-block; font-size: 1.3rem; font-weight: bold; margin-bottom: 0.5rem; }
    .bridge-desc { font-size: 0.85rem; color: #444; line-height: 1.4; }
    .bridge-arrow { font-size: 1.5rem; color: #999; }
    .bridge-note { font-size: 0.9rem; color: #555; line-height: 1.6; margin-top: 0.5rem; }
    .barrier-badge { display: inline-block; padding: 0.1rem 0.4rem; border-radius: 3px; font-size: 0.75rem; font-weight: 600; vertical-align: middle; }
  </style>
</head>
<body>
  <div class="header">
    <h1>DIYA Accessibility Audit Report</h1>
    <p>Automated screen reader usability analysis</p>
  </div>
  ${renderSummary(report)}
  ${renderPageScores(report.pages)}
  ${renderIssues(report.pages)}
  ${niceMatrix ? renderScoreBridge(report, niceMatrix) : ''}
  ${renderNiceCoverage(niceMatrix, getSkippedAuditors(report.pages))}
  <div class="footer">
    <p>Generated by DIYA — Accessibility Audit Tool for Cybersecurity UIs</p>
  </div>
  ${renderTksTableScript()}
</body>
</html>`;
}

/**
 * Write the HTML report to a file, creating parent directories as needed.
 */
export function writeHtmlReport(report: FullAuditReport, outputPath: string, niceMatrix?: CoverageMatrix): void {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, generateHtmlReport(report, niceMatrix), 'utf-8');
}
