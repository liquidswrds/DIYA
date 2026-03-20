import { generateScanDirName } from '../../src/utils/scan-dir';

describe('generateScanDirName', () => {
  test('formats tool name and date correctly', () => {
    // 20 Feb 2026, 14:30:25
    const date = new Date(2026, 1, 20, 14, 30, 25);
    expect(generateScanDirName('arkime', date)).toBe('arkime_20Feb26143025');
  });

  test('pads single-digit day with leading zero', () => {
    const date = new Date(2026, 0, 5, 9, 3, 7);
    expect(generateScanDirName('wazuh', date)).toBe('wazuh_05Jan26090307');
  });

  test('handles midnight correctly', () => {
    const date = new Date(2026, 11, 31, 0, 0, 0);
    expect(generateScanDirName('arkime', date)).toBe('arkime_31Dec26000000');
  });

  test('handles all twelve months', () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let m = 0; m < 12; m++) {
      const date = new Date(2026, m, 15, 12, 0, 0);
      const result = generateScanDirName('test', date);
      expect(result).toBe(`test_15${months[m]}26120000`);
    }
  });

  test('uses current time when no date provided', () => {
    const before = new Date();
    const result = generateScanDirName('arkime');
    const after = new Date();

    // Should start with tool name
    expect(result).toMatch(/^arkime_/);

    // Should match expected format: toolName_DDMMMYYhhmmss
    expect(result).toMatch(/^arkime_\d{2}[A-Z][a-z]{2}\d{8}$/);

    // Length: 'arkime_' (7) + 'DDMMMYYhhmmss' (13) = 20
    expect(result).toHaveLength(20);
  });

  test('works with tool name containing hyphens', () => {
    const date = new Date(2026, 5, 1, 8, 15, 45);
    expect(generateScanDirName('my-tool', date)).toBe('my-tool_01Jun26081545');
  });

  test('works with single-word tool name "manual"', () => {
    const date = new Date(2026, 1, 20, 14, 30, 25);
    expect(generateScanDirName('manual', date)).toBe('manual_20Feb26143025');
  });

  test('handles year 2030 (two-digit year)', () => {
    const date = new Date(2030, 6, 4, 23, 59, 59);
    expect(generateScanDirName('arkime', date)).toBe('arkime_04Jul30235959');
  });
});
