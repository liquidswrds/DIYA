import { keyboardAuditor } from '../../src/auditors/keyboard-auditor';
import type { PageAuditContext } from '../../src/types/context';

const mockEvaluate = jest.fn();
const mockKeyboardPress = jest.fn();

/**
 * Helper to build a mock PageAuditContext with configurable evaluate behavior.
 * `evaluateSequence` is called for each page.evaluate invocation in order.
 * The first call is always countInteractiveDomElements; subsequent calls are getFocusedElementInfo.
 */
function makeContext(opts: {
  domCount: number;
  focusSequence: FocusInfo[];
}): PageAuditContext {
  const { domCount, focusSequence } = opts;

  // First evaluate call returns interactive DOM count
  // Subsequent evaluate calls return focused element info
  let evalCallIndex = 0;
  mockEvaluate.mockImplementation(() => {
    const idx = evalCallIndex++;
    if (idx === 0) {
      return Promise.resolve({ count: domCount });
    }
    const focusIdx = idx - 1; // offset by 1 for the initial count call
    if (focusIdx < focusSequence.length) {
      return Promise.resolve(focusSequence[focusIdx]);
    }
    // Default: return body (end traversal)
    return Promise.resolve({
      tag: 'body', id: '', classes: '', role: '', name: '', domIndex: -1, isBody: true,
    });
  });

  mockKeyboardPress.mockResolvedValue(undefined);

  return {
    url: 'https://example.com',
    pageName: 'test',
    accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
    domContent: '<html></html>',
    page: {
      evaluate: mockEvaluate,
      keyboard: {
        press: mockKeyboardPress,
      },
    } as unknown as PageAuditContext['page'],
    timestamp: new Date().toISOString(),
  };
}

/** Shorthand for creating a focus info object */
interface FocusInfo {
  tag: string;
  id: string;
  classes: string;
  role: string;
  name: string;
  domIndex: number;
  isBody: boolean;
}

function focusEl(overrides: Partial<FocusInfo> = {}): FocusInfo {
  return {
    tag: 'button',
    id: '',
    classes: '',
    role: '',
    name: '',
    domIndex: 0,
    isBody: false,
    ...overrides,
  };
}

describe('keyboardAuditor', () => {
  beforeEach(() => {
    mockEvaluate.mockReset();
    mockKeyboardPress.mockReset();
  });

  it('returns auditorName "keyboard"', async () => {
    const ctx = makeContext({ domCount: 0, focusSequence: [] });
    const result = await keyboardAuditor(ctx);
    expect(result.auditorName).toBe('keyboard');
  });

  it('returns correct metrics for page with no interactive elements', async () => {
    const ctx = makeContext({ domCount: 0, focusSequence: [] });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.interactive_dom_count).toBe(0);
    expect(result.metrics.keyboard_reachable_count).toBe(0);
    expect(result.metrics.reachability_ratio).toBe(1); // 0 dom elements = 1.0 (no problem)
    expect(result.metrics.tab_stop_count).toBe(0);
    expect(result.metrics.focus_trap_count).toBe(0);
    expect(result.metrics.has_skip_link).toBe(0);
    expect(result.metrics.out_of_order_count).toBe(0);
  });

  it('counts unique reachable elements correctly', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
        focusEl({ tag: 'input', id: 'input1', domIndex: 2 }),
        // Next tab returns to body → end traversal
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.keyboard_reachable_count).toBe(3);
    expect(result.metrics.tab_stop_count).toBe(3);
    expect(result.metrics.reachability_ratio).toBe(1);
  });

  it('computes reachability_ratio correctly when some elements unreachable', async () => {
    const ctx = makeContext({
      domCount: 5,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
        // Only 2 of 5 reachable
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.keyboard_reachable_count).toBe(2);
    expect(result.metrics.reachability_ratio).toBe(0.4);
  });

  it('reachability_ratio is between 0 and 1', async () => {
    const ctx = makeContext({
      domCount: 10,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.reachability_ratio).toBeGreaterThanOrEqual(0);
    expect(result.metrics.reachability_ratio).toBeLessThanOrEqual(1);
  });

  it('detects skip link when first focused element name contains "skip"', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'a', id: 'skip-link', name: 'Skip to main content', domIndex: 0 }),
        focusEl({ tag: 'button', id: 'btn1', domIndex: 1 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.has_skip_link).toBe(1);
  });

  it('has_skip_link is 0 when first element does not match /skip/i', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', name: 'Submit', domIndex: 0 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.has_skip_link).toBe(0);
  });

  it('detects focus trap when same element receives focus 5+ consecutive times', async () => {
    const trappedEl = focusEl({ tag: 'input', id: 'expression', domIndex: 0 });
    const escapedEl = focusEl({ tag: 'button', id: 'btn1', domIndex: 1 });
    const ctx = makeContext({
      domCount: 5,
      focusSequence: [
        trappedEl, trappedEl, trappedEl, trappedEl, trappedEl, // 5x = trap
        escapedEl, // Escape+Tab → escaped
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.focus_trap_count).toBe(1);
    expect(result.metrics.keyboard_reachable_count).toBe(2);
    // Issue includes element identifier
    const trapIssue = result.issues.find(i => i.description.includes('Focus trap detected'));
    expect(trapIssue).toBeDefined();
    expect(trapIssue!.description).toContain('input#expression');
    expect(trapIssue!.wcagCriteria).toBe('2.1.2');
    // Escape was attempted
    expect(mockKeyboardPress).toHaveBeenCalledWith('Escape');
  });

  it('does not count as trap when repetitions are below threshold', async () => {
    const sameEl = focusEl({ tag: 'div', classes: 'trap', role: 'button', domIndex: 2 });
    const ctx = makeContext({
      domCount: 5,
      focusSequence: [
        sameEl, // 1st: new element, added to seen
        sameEl, // 2nd: same, consecutive=2 (below threshold of 5)
        // next evaluate returns body → end traversal
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.focus_trap_count).toBe(0);
    expect(result.metrics.keyboard_reachable_count).toBe(1);
  });

  it('falls back to Shift+Tab escape when Escape+Tab fails', async () => {
    const trappedEl = focusEl({ tag: 'input', id: 'trapped', domIndex: 0 });
    const escapedEl = focusEl({ tag: 'a', id: 'link1', domIndex: 3 });
    const ctx = makeContext({
      domCount: 5,
      focusSequence: [
        trappedEl, trappedEl, trappedEl, trappedEl, trappedEl, // 5x = trap
        trappedEl, // Escape+Tab → still trapped
        escapedEl, // Shift+Tab+Tab → escaped!
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.focus_trap_count).toBe(1);
    expect(result.metrics.keyboard_reachable_count).toBe(2);
    expect(mockKeyboardPress).toHaveBeenCalledWith('Shift+Tab');
  });

  it('breaks out of loop when trap is inescapable', async () => {
    const trappedEl = focusEl({ tag: 'input', id: 'trapped', domIndex: 0 });
    const ctx = makeContext({
      domCount: 5,
      focusSequence: [
        trappedEl, trappedEl, trappedEl, trappedEl, trappedEl, // 5x = trap
        trappedEl, // Escape+Tab → still trapped
        trappedEl, // Shift+Tab+Tab → still trapped
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.focus_trap_count).toBe(1);
    expect(result.metrics.keyboard_reachable_count).toBe(1);
  });

  it('discovers additional elements after escaping a focus trap', async () => {
    const trappedEl = focusEl({ tag: 'input', id: 'expression', domIndex: 0 });
    const el2 = focusEl({ tag: 'button', id: 'btn1', domIndex: 1 });
    const el3 = focusEl({ tag: 'a', id: 'link1', domIndex: 2 });
    const ctx = makeContext({
      domCount: 5,
      focusSequence: [
        trappedEl, trappedEl, trappedEl, trappedEl, trappedEl, // trap
        el2, // Escape+Tab → escaped to btn1
        el3, // continue tabbing → found link1
        // next evaluate returns body → end
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.focus_trap_count).toBe(1);
    expect(result.metrics.keyboard_reachable_count).toBe(3);
    expect(result.metrics.tab_stop_count).toBe(3);
  });

  it('generates critical issue for unreachable interactive elements', async () => {
    const ctx = makeContext({
      domCount: 10,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    const unreachableIssue = result.issues.find(
      (i) => i.description.includes('not reachable via keyboard'),
    );
    expect(unreachableIssue).toBeDefined();
    expect(unreachableIssue!.severity).toBe('critical');
    expect(unreachableIssue!.description).toContain('8 interactive element(s)');
    expect(unreachableIssue!.wcagCriteria).toBe('2.1.1');
  });

  it('does not generate unreachable issue when all elements are reachable', async () => {
    const ctx = makeContext({
      domCount: 2,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    const unreachableIssue = result.issues.find(
      (i) => i.description.includes('not reachable via keyboard'),
    );
    expect(unreachableIssue).toBeUndefined();
  });

  it('generates minor issue for missing skip link', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', name: 'Submit', domIndex: 0 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    const skipIssue = result.issues.find(
      (i) => i.description.includes('skip navigation'),
    );
    expect(skipIssue).toBeDefined();
    expect(skipIssue!.severity).toBe('minor');
    expect(skipIssue!.wcagCriteria).toBe('2.4.1');
  });

  it('does not generate skip link issue when skip link is present', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'a', id: 'skip', name: 'Skip to content', domIndex: 0 }),
        focusEl({ tag: 'button', id: 'btn1', domIndex: 1 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    const skipIssue = result.issues.find(
      (i) => i.description.includes('skip navigation'),
    );
    expect(skipIssue).toBeUndefined();
  });

  it('detects out-of-order tab stops', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 2 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 0 }),    // backward: 0 < 2
        focusEl({ tag: 'input', id: 'input1', domIndex: 1 }), // backward: 1 < 0? no, 1 > 0
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.out_of_order_count).toBe(1);
  });

  it('generates minor issue for out-of-order tab stops', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 2 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 0 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    const orderIssue = result.issues.find(
      (i) => i.description.includes('out of DOM order'),
    );
    expect(orderIssue).toBeDefined();
    expect(orderIssue!.severity).toBe('minor');
    expect(orderIssue!.wcagCriteria).toBe('2.4.3');
  });

  it('does not report out-of-order when tab order matches DOM order', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
        focusEl({ tag: 'input', id: 'input1', domIndex: 2 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.out_of_order_count).toBe(0);
  });

  it('ignores out-of-order when domIndex is -1 (unknown position)', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 5 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: -1 }),  // unknown
        focusEl({ tag: 'input', id: 'input1', domIndex: 2 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    // -1 positions should be skipped for order comparison
    expect(result.metrics.out_of_order_count).toBe(0);
  });

  it('all metric values are numbers', async () => {
    const ctx = makeContext({
      domCount: 5,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    for (const [, value] of Object.entries(result.metrics)) {
      expect(typeof value).toBe('number');
    }
  });

  it('returns all 7 expected metric keys', async () => {
    const ctx = makeContext({ domCount: 0, focusSequence: [] });
    const result = await keyboardAuditor(ctx);
    const expectedKeys = [
      'interactive_dom_count',
      'keyboard_reachable_count',
      'reachability_ratio',
      'tab_stop_count',
      'focus_trap_count',
      'has_skip_link',
      'out_of_order_count',
    ];
    for (const key of expectedKeys) {
      expect(result.metrics).toHaveProperty(key);
    }
  });

  it('stops traversal when focus cycles back to a previously visited element', async () => {
    const ctx = makeContext({
      domCount: 3,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }), // cycle → break
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.keyboard_reachable_count).toBe(2);
    expect(result.metrics.tab_stop_count).toBe(2); // only unique stops counted
  });

  it('presses Tab for each stop', async () => {
    const ctx = makeContext({
      domCount: 2,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
      ],
    });
    await keyboardAuditor(ctx);
    // 2 successful focuses + 1 that returns body = 3 Tab presses
    expect(mockKeyboardPress).toHaveBeenCalledWith('Tab');
    expect(mockKeyboardPress.mock.calls.length).toBe(3);
  });

  it('reachability_ratio is capped at 1', async () => {
    // Edge case: more unique elements reached than DOM count (shouldn't happen in practice)
    const ctx = makeContext({
      domCount: 1,
      focusSequence: [
        focusEl({ tag: 'button', id: 'btn1', domIndex: 0 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 1 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.reachability_ratio).toBeLessThanOrEqual(1);
  });

  it('never throws — returns failed AuditResult on error', async () => {
    const ctx: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
      domContent: '<html></html>',
      page: {
        evaluate: jest.fn().mockRejectedValue(new Error('page crashed')),
        keyboard: { press: jest.fn() },
      } as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    };

    const result = await keyboardAuditor(ctx);
    expect(result.auditorName).toBe('keyboard');
    expect(result.metrics).toEqual({});
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('page crashed');
  });

  it('never throws — handles non-Error thrown values', async () => {
    const ctx: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
      domContent: '<html></html>',
      page: {
        evaluate: jest.fn().mockRejectedValue('string error'),
        keyboard: { press: jest.fn() },
      } as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    };

    const result = await keyboardAuditor(ctx);
    expect(result.auditorName).toBe('keyboard');
    expect(result.issues[0].description).toContain('string error');
  });

  it('handles keyboard.press failure gracefully', async () => {
    let evalCallIndex = 0;
    const ctx: PageAuditContext = {
      url: 'https://example.com',
      pageName: 'test',
      accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
      domContent: '<html></html>',
      page: {
        evaluate: jest.fn().mockImplementation(() => {
          if (evalCallIndex++ === 0) return Promise.resolve({ count: 3 });
          return Promise.resolve({
            tag: 'body', id: '', classes: '', role: '', name: '', domIndex: -1, isBody: true,
          });
        }),
        keyboard: {
          press: jest.fn().mockRejectedValue(new Error('keyboard disconnected')),
        },
      } as unknown as PageAuditContext['page'],
      timestamp: new Date().toISOString(),
    };

    const result = await keyboardAuditor(ctx);
    expect(result.auditorName).toBe('keyboard');
    expect(result.metrics).toEqual({});
    expect(result.issues[0].severity).toBe('critical');
    expect(result.issues[0].description).toContain('keyboard disconnected');
  });

  it('combines multiple issue types in a complex scenario', async () => {
    const ctx = makeContext({
      domCount: 10,
      focusSequence: [
        // No skip link, out-of-order, only 2 of 10 reachable
        focusEl({ tag: 'button', id: 'btn1', name: 'Submit', domIndex: 5 }),
        focusEl({ tag: 'a', id: 'link1', domIndex: 2 }), // out of order: 2 < 5
      ],
    });
    const result = await keyboardAuditor(ctx);

    // Critical: unreachable elements (8 of 10)
    expect(result.issues.find((i) => i.description.includes('not reachable'))).toBeDefined();
    // Minor: no skip link
    expect(result.issues.find((i) => i.description.includes('skip navigation'))).toBeDefined();
    // Minor: out of order
    expect(result.issues.find((i) => i.description.includes('out of DOM order'))).toBeDefined();

    expect(result.issues.filter((i) => i.severity === 'critical')).toHaveLength(1);
    expect(result.issues.filter((i) => i.severity === 'minor')).toHaveLength(2);
  });

  it('detects skip link with case-insensitive match', async () => {
    const ctx = makeContext({
      domCount: 2,
      focusSequence: [
        focusEl({ tag: 'a', id: 'skip', name: 'SKIP TO MAIN', domIndex: 0 }),
        focusEl({ tag: 'button', id: 'btn1', domIndex: 1 }),
      ],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.has_skip_link).toBe(1);
  });

  it('handles empty page (body focus immediately)', async () => {
    const ctx = makeContext({
      domCount: 0,
      focusSequence: [],
    });
    const result = await keyboardAuditor(ctx);
    expect(result.metrics.interactive_dom_count).toBe(0);
    expect(result.metrics.keyboard_reachable_count).toBe(0);
    expect(result.metrics.tab_stop_count).toBe(0);
    // No unreachable issue since domCount is 0
    const unreachableIssue = result.issues.find(
      (i) => i.description.includes('not reachable'),
    );
    expect(unreachableIssue).toBeUndefined();
  });
});
