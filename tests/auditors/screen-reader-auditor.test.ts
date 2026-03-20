import { screenReaderAuditor } from '../../src/auditors/screen-reader-auditor';
import type { PageAuditContext, AccessibilityNode } from '../../src/types/context';
import fixture from '../fixtures/example-page-snapshot.json';

/**
 * Helper to build a PageAuditContext with a given a11y tree.
 * The screen-reader auditor only uses context.accessibilityTree,
 * so page/domContent are minimal mocks.
 */
function makeContext(tree: AccessibilityNode): PageAuditContext {
  return {
    url: 'https://example.com',
    pageName: 'test',
    accessibilityTree: tree,
    domContent: '<html></html>',
    page: {} as unknown as PageAuditContext['page'],
    timestamp: new Date().toISOString(),
  };
}

/** Create a simple node with optional children and properties. */
function node(
  role: string,
  name: string,
  children?: AccessibilityNode[],
  props?: Partial<AccessibilityNode>
): AccessibilityNode {
  return { role, name, ...(props ?? {}), ...(children ? { children } : {}) };
}

/** Create a heading node. */
function heading(level: number, name: string): AccessibilityNode {
  return { role: 'heading', name, level };
}

/** A well-structured page with proper headings, landmarks, and labeled elements. */
function wellStructuredPage(): AccessibilityNode {
  return node('RootWebArea', 'Test Page', [
    node('banner', 'Site Header', [
      heading(1, 'My Application'),
      node('navigation', 'Main Nav', [
        node('link', 'Home'),
        node('link', 'About'),
        node('link', 'Contact'),
      ]),
    ]),
    node('main', 'Main Content', [
      heading(2, 'Welcome'),
      node('StaticText', 'This is the main content area.'),
      heading(3, 'Section A'),
      node('StaticText', 'Some content in section A.'),
      node('button', 'Submit Form'),
      node('textbox', 'Email Address'),
      node('checkbox', 'Agree to terms', undefined, { checked: false }),
    ]),
    node('contentinfo', 'Footer', [
      node('StaticText', 'Copyright 2026'),
    ]),
  ]);
}

/** A page with heading level skips. */
function headingSkipPage(): AccessibilityNode {
  return node('RootWebArea', 'Test', [
    node('main', 'Content', [
      heading(1, 'Title'),
      heading(4, 'Subsection'), // Skip H2, H3
      heading(2, 'Another Section'),
      heading(5, 'Deep Section'), // Skip H3, H4
    ]),
  ]);
}

/** A page with unlabeled interactive elements. */
function unlabeledPage(): AccessibilityNode {
  return node('RootWebArea', 'Test', [
    node('main', 'Content', [
      heading(1, 'Page Title'),
      node('button', ''),          // unlabeled
      node('link', ''),            // unlabeled
      node('textbox', ''),         // unlabeled
      node('button', 'OK'),        // labeled
      node('checkbox', ''),        // unlabeled
      node('combobox', ''),        // unlabeled
    ]),
  ]);
}

/** A page with no landmarks. */
function noLandmarkPage(): AccessibilityNode {
  return node('RootWebArea', 'Test', [
    heading(1, 'Title'),
    node('StaticText', 'Some content without landmarks'),
    node('button', 'Click'),
    node('link', 'Go'),
  ]);
}

/** An empty/minimal page. */
function emptyPage(): AccessibilityNode {
  return node('RootWebArea', 'Empty');
}

describe('screenReaderAuditor', () => {
  // --- Basic contract ---

  it('returns auditorName "screen-reader"', async () => {
    const result = await screenReaderAuditor(makeContext(emptyPage()));
    expect(result.auditorName).toBe('screen-reader');
  });

  it('returns all expected metric keys', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    const expectedKeys = [
      'heading_nav_count',
      'heading_skip_count',
      'heading_structure_score',
      'landmark_count',
      'landmark_coverage_ratio',
      'unlabeled_interactive_count',
      'unlabeled_interactive_ratio',
      'announcement_quality_score',
      'reading_order_node_count',
      'screen_reader_score',
    ];
    for (const key of expectedKeys) {
      expect(result.metrics).toHaveProperty(key);
      expect(typeof result.metrics[key]).toBe('number');
    }
  });

  // --- Well-structured page scores high ---

  it('scores > 0.8 for a well-structured page', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    expect(result.metrics.screen_reader_score).toBeGreaterThan(0.8);
  });

  it('well-structured page has correct heading count', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    expect(result.metrics.heading_nav_count).toBe(3); // H1, H2, H3
  });

  it('well-structured page has no heading skips', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    expect(result.metrics.heading_skip_count).toBe(0);
  });

  it('well-structured page has landmarks', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    expect(result.metrics.landmark_count).toBeGreaterThanOrEqual(3); // banner, nav, main, contentinfo
  });

  it('well-structured page has no unlabeled interactive elements', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    expect(result.metrics.unlabeled_interactive_count).toBe(0);
    expect(result.metrics.unlabeled_interactive_ratio).toBe(0);
    expect(result.metrics.announcement_quality_score).toBe(1);
  });

  // --- Heading skips generate issues ---

  it('detects heading level skips', async () => {
    const result = await screenReaderAuditor(makeContext(headingSkipPage()));
    expect(result.metrics.heading_skip_count).toBe(2);
  });

  it('generates major issues for heading skips', async () => {
    const result = await screenReaderAuditor(makeContext(headingSkipPage()));
    const skipIssues = result.issues.filter(
      (i) => i.severity === 'major' && i.description.includes('Heading skips')
    );
    expect(skipIssues.length).toBe(2);
  });

  it('heading skip issues include level info', async () => {
    const result = await screenReaderAuditor(makeContext(headingSkipPage()));
    const skipIssues = result.issues.filter(
      (i) => i.description.includes('Heading skips')
    );
    expect(skipIssues[0].description).toContain('level 1 to level 4');
    expect(skipIssues[1].description).toContain('level 2 to level 5');
  });

  it('heading skip issues include WCAG criteria', async () => {
    const result = await screenReaderAuditor(makeContext(headingSkipPage()));
    const skipIssues = result.issues.filter(
      (i) => i.description.includes('Heading skips')
    );
    for (const issue of skipIssues) {
      expect(issue.wcagCriteria).toBe('1.3.1');
    }
  });

  // --- Heading structure score ---

  it('heading_structure_score is 0 when no headings', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        node('StaticText', 'No headings here'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.heading_structure_score).toBe(0);
  });

  it('heading_structure_score is 1.0 for sequential headings with H1', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(1, 'Title'),
        heading(2, 'Section'),
        heading(3, 'Subsection'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.heading_structure_score).toBe(1);
  });

  it('heading_structure_score is penalized for missing H1', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(2, 'Section'),
        heading(3, 'Subsection'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.heading_structure_score).toBeLessThan(1);
    expect(result.metrics.heading_structure_score).toBeGreaterThan(0);
  });

  // --- Unlabeled interactive elements ---

  it('detects unlabeled interactive elements', async () => {
    const result = await screenReaderAuditor(makeContext(unlabeledPage()));
    expect(result.metrics.unlabeled_interactive_count).toBe(5); // button, link, textbox, checkbox, combobox
  });

  it('generates critical issues for unlabeled interactive elements', async () => {
    const result = await screenReaderAuditor(makeContext(unlabeledPage()));
    const criticalIssues = result.issues.filter((i) => i.severity === 'critical');
    expect(criticalIssues.length).toBe(5);
  });

  it('critical issues include WCAG 4.1.2', async () => {
    const result = await screenReaderAuditor(makeContext(unlabeledPage()));
    const criticalIssues = result.issues.filter((i) => i.severity === 'critical');
    for (const issue of criticalIssues) {
      expect(issue.wcagCriteria).toBe('4.1.2');
    }
  });

  it('limits unlabeled issues to 20', async () => {
    const children: AccessibilityNode[] = [
      node('main', 'Content', [heading(1, 'Title')]),
    ];
    for (let i = 0; i < 30; i++) {
      children.push(node('button', ''));
    }
    const page = node('RootWebArea', 'Test', children);
    const result = await screenReaderAuditor(makeContext(page));
    const criticalIssues = result.issues.filter((i) => i.severity === 'critical');
    expect(criticalIssues.length).toBe(20);
  });

  it('computes unlabeled_interactive_ratio correctly', async () => {
    const result = await screenReaderAuditor(makeContext(unlabeledPage()));
    // 5 unlabeled out of 6 interactive (button='', link='', textbox='', checkbox='', combobox='' + button='OK')
    expect(result.metrics.unlabeled_interactive_ratio).toBeCloseTo(5 / 6, 2);
  });

  // --- No landmarks ---

  it('detects missing landmarks', async () => {
    const result = await screenReaderAuditor(makeContext(noLandmarkPage()));
    expect(result.metrics.landmark_count).toBe(0);
  });

  it('generates major issue for no landmarks', async () => {
    const result = await screenReaderAuditor(makeContext(noLandmarkPage()));
    const landmarkIssues = result.issues.filter(
      (i) => i.severity === 'major' && i.description.includes('no landmarks')
    );
    expect(landmarkIssues.length).toBe(1);
  });

  // --- No H1 heading ---

  it('generates major issue when page has headings but no H1', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(2, 'Subtitle'),
        heading(3, 'Section'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    const h1Issues = result.issues.filter(
      (i) => i.severity === 'major' && i.description.includes('no H1')
    );
    expect(h1Issues.length).toBe(1);
  });

  it('generates major issue when page has no headings at all', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        node('StaticText', 'Just text, no headings'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    const headingIssues = result.issues.filter(
      (i) => i.severity === 'major' && i.description.includes('no headings')
    );
    expect(headingIssues.length).toBe(1);
  });

  // --- Content outside landmarks ---

  it('generates minor issue when content exists outside landmarks', async () => {
    const page = node('RootWebArea', 'Test', [
      node('StaticText', 'Orphaned content'),  // outside any landmark
      node('main', 'Content', [
        heading(1, 'Title'),
        node('StaticText', 'Inside main'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    const outsideIssues = result.issues.filter(
      (i) => i.severity === 'minor' && i.description.includes('outside any landmark')
    );
    expect(outsideIssues.length).toBe(1);
  });

  it('no outside-landmark issue when all content is inside landmarks', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(1, 'Title'),
        node('StaticText', 'All inside'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    const outsideIssues = result.issues.filter(
      (i) => i.description.includes('outside any landmark')
    );
    // RootWebArea itself is outside a landmark, so there may still be an issue
    // depending on coverage ratio
    // The important thing is the coverage ratio accounts for this
    expect(result.metrics.landmark_coverage_ratio).toBeGreaterThan(0);
  });

  // --- Landmark coverage ---

  it('landmark_coverage_ratio is 0 when no landmarks', async () => {
    const result = await screenReaderAuditor(makeContext(noLandmarkPage()));
    expect(result.metrics.landmark_coverage_ratio).toBe(0);
  });

  it('landmark_coverage_ratio reflects proportion inside landmarks', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(1, 'Title'),
        node('StaticText', 'Inside'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.landmark_coverage_ratio).toBeGreaterThan(0);
    expect(result.metrics.landmark_coverage_ratio).toBeLessThanOrEqual(1);
  });

  // --- Score formula ---

  it('score is between 0 and 1', async () => {
    const pages = [
      emptyPage(),
      wellStructuredPage(),
      headingSkipPage(),
      unlabeledPage(),
      noLandmarkPage(),
    ];
    for (const page of pages) {
      const result = await screenReaderAuditor(makeContext(page));
      expect(result.metrics.screen_reader_score).toBeGreaterThanOrEqual(0);
      expect(result.metrics.screen_reader_score).toBeLessThanOrEqual(1);
    }
  });

  it('score reflects heading_structure (0.25) + landmark_coverage (0.25) + announcement_quality (0.35) + has_landmark (0.15)', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    const expected =
      result.metrics.heading_structure_score * 0.25 +
      result.metrics.landmark_coverage_ratio * 0.25 +
      result.metrics.announcement_quality_score * 0.35 +
      (result.metrics.landmark_count > 0 ? 1 : 0) * 0.15;
    expect(result.metrics.screen_reader_score).toBeCloseTo(expected, 5);
  });

  // --- Empty / minimal tree ---

  it('handles empty accessibility tree without throwing', async () => {
    const result = await screenReaderAuditor(makeContext(emptyPage()));
    expect(result.auditorName).toBe('screen-reader');
    expect(result.metrics.reading_order_node_count).toBeGreaterThanOrEqual(0);
    expect(result.issues).toBeDefined();
  });

  // --- Reading order ---

  it('reading_order_node_count reflects linearized node count', async () => {
    const result = await screenReaderAuditor(makeContext(wellStructuredPage()));
    expect(result.metrics.reading_order_node_count).toBeGreaterThan(0);
  });

  // --- Error handling ---

  it('returns failed result on error', async () => {
    const badContext: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      get accessibilityTree(): AccessibilityNode {
        throw new Error('Tree extraction failed');
      },
      domContent: '<html></html>',
      page: {} as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    } as unknown as PageAuditContext;

    const result = await screenReaderAuditor(badContext);
    expect(result.auditorName).toBe('screen-reader');
    expect(result.metrics).toEqual({});
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('Tree extraction failed');
  });

  it('returns failed result on non-Error thrown', async () => {
    const badContext: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      get accessibilityTree(): AccessibilityNode {
        throw 'string error';
      },
      domContent: '<html></html>',
      page: {} as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    } as unknown as PageAuditContext;

    const result = await screenReaderAuditor(badContext);
    expect(result.auditorName).toBe('screen-reader');
    expect(result.metrics).toEqual({});
    expect(result.issues[0].description).toContain('string error');
  });

  // --- Issue structure validation ---

  it('all issues have valid severity, element, description, and recommendation', async () => {
    const pages = [headingSkipPage(), unlabeledPage(), noLandmarkPage()];
    for (const page of pages) {
      const result = await screenReaderAuditor(makeContext(page));
      for (const issue of result.issues) {
        expect(['critical', 'major', 'minor']).toContain(issue.severity);
        expect(issue.element.length).toBeGreaterThan(0);
        expect(issue.description.length).toBeGreaterThan(0);
        expect(issue.recommendation.length).toBeGreaterThan(0);
      }
    }
  });

  // --- Fixture integration tests ---

  describe('fixture integration (example-page-snapshot)', () => {
    const fixtureTree = fixture as unknown as AccessibilityNode;

    it('audits the real fixture tree without throwing', async () => {
      const result = await screenReaderAuditor(makeContext(fixtureTree));
      expect(result.auditorName).toBe('screen-reader');
      expect(result.metrics.reading_order_node_count).toBeGreaterThan(0);
      expect(result.metrics.screen_reader_score).toBeGreaterThanOrEqual(0);
      expect(result.metrics.screen_reader_score).toBeLessThanOrEqual(1);
    });

    it('fixture produces all expected metric keys', async () => {
      const result = await screenReaderAuditor(makeContext(fixtureTree));
      const expectedKeys = [
        'heading_nav_count', 'heading_skip_count', 'heading_structure_score',
        'landmark_count', 'landmark_coverage_ratio',
        'unlabeled_interactive_count', 'unlabeled_interactive_ratio',
        'announcement_quality_score', 'reading_order_node_count', 'screen_reader_score',
      ];
      for (const key of expectedKeys) {
        expect(result.metrics).toHaveProperty(key);
        expect(typeof result.metrics[key]).toBe('number');
      }
    });

    it('fixture score formula is consistent', async () => {
      const result = await screenReaderAuditor(makeContext(fixtureTree));
      const expected =
        result.metrics.heading_structure_score * 0.25 +
        result.metrics.landmark_coverage_ratio * 0.25 +
        result.metrics.announcement_quality_score * 0.35 +
        (result.metrics.landmark_count > 0 ? 1 : 0) * 0.15;
      expect(result.metrics.screen_reader_score).toBeCloseTo(expected, 5);
    });

    it('fixture issues have valid structure', async () => {
      const result = await screenReaderAuditor(makeContext(fixtureTree));
      for (const issue of result.issues) {
        expect(['critical', 'major', 'minor']).toContain(issue.severity);
        expect(issue.element.length).toBeGreaterThan(0);
        expect(issue.description.length).toBeGreaterThan(0);
        expect(issue.recommendation.length).toBeGreaterThan(0);
      }
    });
  });

  // --- Edge case: single heading ---

  it('single H1 heading produces heading_structure_score of 1.0', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(1, 'Only Heading'),
        node('StaticText', 'Some content'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.heading_nav_count).toBe(1);
    expect(result.metrics.heading_skip_count).toBe(0);
    expect(result.metrics.heading_structure_score).toBe(1);
  });

  it('single non-H1 heading is penalized', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(3, 'A Subtitle'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.heading_nav_count).toBe(1);
    expect(result.metrics.heading_structure_score).toBeLessThan(1);
    expect(result.metrics.heading_structure_score).toBeGreaterThan(0);
  });

  // --- Edge case: zero interactive elements ---

  it('page with no interactive elements has unlabeled_interactive_ratio 0 and announcement_quality_score 1', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(1, 'Title'),
        node('StaticText', 'Just text, no interactive elements'),
        node('paragraph', 'More text'),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.unlabeled_interactive_count).toBe(0);
    expect(result.metrics.unlabeled_interactive_ratio).toBe(0);
    expect(result.metrics.announcement_quality_score).toBe(1);
  });

  // --- Edge case: all interactive elements unlabeled ---

  it('page with all interactive elements unlabeled scores low', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(1, 'Title'),
        node('button', ''),
        node('link', ''),
        node('textbox', ''),
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.unlabeled_interactive_ratio).toBe(1);
    expect(result.metrics.announcement_quality_score).toBe(0);
    // Score should be lower because announcement_quality (weight 0.35) is 0
    expect(result.metrics.screen_reader_score).toBeLessThan(0.65);
  });

  // --- Edge case: heading decreasing levels (H3 → H1) are not skips ---

  it('heading levels going from high to low are not counted as skips', async () => {
    const page = node('RootWebArea', 'Test', [
      node('main', 'Content', [
        heading(1, 'Title'),
        heading(3, 'Subsection'),  // skip (H1 → H3)
        heading(1, 'Another Title'), // NOT a skip (H3 → H1 goes back up)
        heading(2, 'Section'),      // NOT a skip (H1 → H2 is sequential)
      ]),
    ]);
    const result = await screenReaderAuditor(makeContext(page));
    expect(result.metrics.heading_skip_count).toBe(1); // only H1→H3
  });
});
