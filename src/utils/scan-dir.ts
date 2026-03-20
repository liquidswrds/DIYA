/**
 * Generates a timestamped scan subdirectory name.
 *
 * Format: `{toolName}_{DDMMMYYhhmmss}`
 * Example: `arkime_20Feb26143025` (20 Feb 2026, 14:30:25)
 */

const MONTH_ABBREVS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

export function generateScanDirName(toolName: string, date: Date = new Date()): string {
  const dd = pad2(date.getDate());
  const mmm = MONTH_ABBREVS[date.getMonth()];
  const yy = pad2(date.getFullYear() % 100);
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());

  return `${toolName}_${dd}${mmm}${yy}${hh}${min}${ss}`;
}
