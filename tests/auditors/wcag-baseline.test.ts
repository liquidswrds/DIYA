import { wcagBaseline } from '../../src/auditors/wcag-baseline';
import type { PageAuditContext } from '../../src/types/context';
import type { AuditResult } from '../../src/types/audit';

// Mock AxeBuilder
const mockAnalyze = jest.fn();
jest.mock('@axe-core/playwright', () => {
  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
      withTags: jest.fn().mockReturnThis(),
      analyze: mockAnalyze,
    })),
  };
});

const mockContext: PageAuditContext = {
  url: 'https://example.com',
  pageName: 'test',
  accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
  domContent: '<html></html>',
  page: {} as PageAuditContext['page'],
  timestamp: new Date().toISOString(),
};

describe('wcagBaseline auditor', () => {
  beforeEach(() => {
    mockAnalyze.mockReset();
  });

  it('returns auditorName "wcag-baseline"', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.auditorName).toBe('wcag-baseline');
  });

  it('computes correct metrics for a clean page', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [],
      passes: [
        { id: 'color-contrast', impact: null, tags: ['wcag2aa'], nodes: [] },
        { id: 'image-alt', impact: null, tags: ['wcag2a'], nodes: [] },
      ],
      incomplete: [
        { id: 'aria-allowed-attr', impact: null, tags: ['wcag2a'], nodes: [] },
      ],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.metrics.violations_count).toBe(0);
    expect(result.metrics.passes_count).toBe(2);
    expect(result.metrics.incomplete_count).toBe(1);
    expect(result.metrics.violation_rate).toBe(0);
    expect(result.issues).toHaveLength(0);
  });

  it('computes correct violation_rate', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'color-contrast',
          impact: 'serious',
          tags: ['wcag2aa', 'wcag143'],
          help: 'Elements must have sufficient color contrast',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
          nodes: [{ target: ['#header'], html: '<div id="header">' }],
        },
      ],
      passes: [
        { id: 'image-alt', impact: null, tags: ['wcag2a'], nodes: [] },
        { id: 'label', impact: null, tags: ['wcag2a'], nodes: [] },
        { id: 'link-name', impact: null, tags: ['wcag2a'], nodes: [] },
      ],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.metrics.violations_count).toBe(1);
    expect(result.metrics.passes_count).toBe(3);
    expect(result.metrics.violation_rate).toBe(1 / 4); // 1 violation / (1 + 3)
  });

  it('maps axe impact to severity correctly', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'aria-hidden-focus',
          impact: 'critical',
          tags: ['wcag412'],
          help: 'Critical issue',
          helpUrl: 'https://example.com/critical',
          nodes: [{ target: ['.btn'], html: '<button>' }],
        },
        {
          id: 'color-contrast',
          impact: 'serious',
          tags: ['wcag143'],
          help: 'Serious issue',
          helpUrl: 'https://example.com/serious',
          nodes: [{ target: ['#text'], html: '<p>' }],
        },
        {
          id: 'aria-allowed-attr',
          impact: 'moderate',
          tags: ['wcag412'],
          help: 'Moderate issue',
          helpUrl: 'https://example.com/moderate',
          nodes: [{ target: ['#form'], html: '<form>' }],
        },
        {
          id: 'tabindex',
          impact: 'minor',
          tags: ['wcag241'],
          help: 'Minor issue',
          helpUrl: 'https://example.com/minor',
          nodes: [{ target: ['#nav'], html: '<nav>' }],
        },
      ],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.issues).toHaveLength(4);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[1].severity).toBe('major');
    expect(result.issues[2].severity).toBe('minor');
    expect(result.issues[3].severity).toBe('minor');
  });

  it('extracts WCAG criteria from tags', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'color-contrast',
          impact: 'serious',
          tags: ['cat.color', 'wcag2aa', 'wcag143'],
          help: 'Color contrast issue',
          helpUrl: 'https://example.com',
          nodes: [{ target: ['#el'], html: '<div>' }],
        },
        {
          id: 'image-alt',
          impact: 'critical',
          tags: ['cat.text-alternatives', 'wcag2a', 'wcag111'],
          help: 'Images must have alt text',
          helpUrl: 'https://example.com',
          nodes: [{ target: ['img'], html: '<img>' }],
        },
      ],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.issues[0].wcagCriteria).toBe('1.4.3');
    expect(result.issues[1].wcagCriteria).toBe('1.1.1');
  });

  it('handles tags with no WCAG SC pattern', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'best-practice-rule',
          impact: 'moderate',
          tags: ['best-practice', 'cat.semantics'],
          help: 'Best practice issue',
          helpUrl: 'https://example.com',
          nodes: [{ target: ['#el'], html: '<div>' }],
        },
      ],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.issues[0].wcagCriteria).toBeUndefined();
  });

  it('creates one issue per violation node', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'color-contrast',
          impact: 'serious',
          tags: ['wcag143'],
          help: 'Color contrast',
          helpUrl: 'https://example.com',
          nodes: [
            { target: ['#a'], html: '<div id="a">' },
            { target: ['#b'], html: '<div id="b">' },
            { target: ['#c'], html: '<div id="c">' },
          ],
        },
      ],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.issues).toHaveLength(3);
    expect(result.issues[0].element).toBe('#a');
    expect(result.issues[1].element).toBe('#b');
    expect(result.issues[2].element).toBe('#c');
  });

  it('handles nested CSS selectors in target', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'frame-title',
          impact: 'serious',
          tags: ['wcag241'],
          help: 'Frame must have title',
          helpUrl: 'https://example.com',
          nodes: [
            { target: ['iframe', '#content > .main'], html: '<iframe>' },
          ],
        },
      ],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.issues[0].element).toBe('iframe > #content > .main');
  });

  it('returns all metric values as numbers', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'test',
          impact: 'minor',
          tags: [],
          help: 'Test',
          helpUrl: '',
          nodes: [{ target: ['#x'], html: '' }],
        },
      ],
      passes: [
        { id: 'pass1', impact: null, tags: [], nodes: [] },
      ],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    for (const [key, value] of Object.entries(result.metrics)) {
      expect(typeof value).toBe('number');
    }
  });

  it('violation_rate is between 0 and 1', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'v1',
          impact: 'critical',
          tags: [],
          help: '',
          helpUrl: '',
          nodes: [{ target: ['#a'], html: '' }],
        },
      ],
      passes: [
        { id: 'p1', tags: [], nodes: [] },
      ],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.metrics.violation_rate).toBeGreaterThanOrEqual(0);
    expect(result.metrics.violation_rate).toBeLessThanOrEqual(1);
  });

  it('handles zero violations and zero passes (empty page)', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.metrics.violation_rate).toBe(0);
    expect(result.metrics.violations_count).toBe(0);
    expect(result.metrics.passes_count).toBe(0);
  });

  it('never throws — returns failed AuditResult on error', async () => {
    mockAnalyze.mockRejectedValue(new Error('axe-core failed'));

    const result = await wcagBaseline(mockContext);
    expect(result.auditorName).toBe('wcag-baseline');
    expect(result.metrics).toEqual({});
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('axe-core failed');
  });

  it('never throws — handles non-Error thrown values', async () => {
    mockAnalyze.mockRejectedValue('string error');

    const result = await wcagBaseline(mockContext);
    expect(result.auditorName).toBe('wcag-baseline');
    expect(result.issues[0].description).toContain('string error');
  });

  it('issue description includes rule id and help text', async () => {
    mockAnalyze.mockResolvedValue({
      violations: [
        {
          id: 'image-alt',
          impact: 'critical',
          tags: ['wcag111'],
          help: 'Images must have alternate text',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
          nodes: [{ target: ['img.hero'], html: '<img class="hero">' }],
        },
      ],
      passes: [],
      incomplete: [],
      inapplicable: [],
    });

    const result = await wcagBaseline(mockContext);
    expect(result.issues[0].description).toContain('image-alt');
    expect(result.issues[0].description).toContain('Images must have alternate text');
    expect(result.issues[0].recommendation).toContain('dequeuniversity.com');
  });
});
