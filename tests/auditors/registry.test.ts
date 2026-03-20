import { AuditorRegistry } from '../../src/auditors/registry';
import { ConfigError } from '../../src/types/errors';
import { createNoopLogger } from '../../src/utils/logger';
import type { AuditResult } from '../../src/types/audit';
import type { PageAuditContext } from '../../src/types/context';

// Minimal mock context — auditors in these tests don't use it
const mockContext = {
  url: 'https://example.com',
  pageName: 'test',
  accessibilityTree: { role: 'RootWebArea', name: 'Test', children: [] },
  domContent: '<html></html>',
  page: {} as PageAuditContext['page'],
  timestamp: new Date().toISOString(),
} satisfies PageAuditContext;

const logger = createNoopLogger();

function makeAuditor(
  name: string,
  delayMs = 0,
  shouldThrow = false,
): () => Promise<AuditResult> {
  return async (): Promise<AuditResult> => {
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    if (shouldThrow) {
      throw new Error(`${name} exploded`);
    }
    return {
      auditorName: name,
      metrics: { test_metric: 1 },
      issues: [],
    };
  };
}

describe('AuditorRegistry', () => {
  let registry: AuditorRegistry;

  beforeEach(() => {
    registry = new AuditorRegistry();
  });

  describe('register', () => {
    it('registers an auditor successfully', () => {
      registry.register({
        name: 'test',
        auditor: makeAuditor('test'),
        interactive: false,
      });
      expect(registry.getRegistered()).toHaveLength(1);
      expect(registry.getRegistered()[0].name).toBe('test');
    });

    it('throws ConfigError on duplicate name', () => {
      registry.register({
        name: 'dup',
        auditor: makeAuditor('dup'),
        interactive: false,
      });
      expect(() =>
        registry.register({
          name: 'dup',
          auditor: makeAuditor('dup'),
          interactive: false,
        }),
      ).toThrow(ConfigError);
    });

    it('allows different names', () => {
      registry.register({
        name: 'a',
        auditor: makeAuditor('a'),
        interactive: false,
      });
      registry.register({
        name: 'b',
        auditor: makeAuditor('b'),
        interactive: false,
      });
      expect(registry.getRegistered()).toHaveLength(2);
    });
  });

  describe('getRegistered', () => {
    it('returns a defensive copy', () => {
      registry.register({
        name: 'x',
        auditor: makeAuditor('x'),
        interactive: false,
      });
      const copy = registry.getRegistered();
      copy.push({
        name: 'y',
        auditor: makeAuditor('y'),
        interactive: false,
      });
      expect(registry.getRegistered()).toHaveLength(1);
    });

    it('returns empty array when nothing registered', () => {
      expect(registry.getRegistered()).toEqual([]);
    });
  });

  describe('runAll', () => {
    it('runs all auditors and returns results', async () => {
      registry.register({
        name: 'alpha',
        auditor: makeAuditor('alpha'),
        interactive: false,
      });
      registry.register({
        name: 'beta',
        auditor: makeAuditor('beta'),
        interactive: false,
      });

      const results = await registry.runAll(mockContext, logger);
      expect(results).toHaveLength(2);
      expect(results.map((r) => r.auditorName).sort()).toEqual([
        'alpha',
        'beta',
      ]);
    });

    it('returns failed AuditResult for a throwing auditor without affecting others', async () => {
      registry.register({
        name: 'good',
        auditor: makeAuditor('good'),
        interactive: false,
      });
      registry.register({
        name: 'bad',
        auditor: makeAuditor('bad', 0, true),
        interactive: false,
      });
      registry.register({
        name: 'also-good',
        auditor: makeAuditor('also-good'),
        interactive: false,
      });

      const results = await registry.runAll(mockContext, logger);
      expect(results).toHaveLength(3);

      const good = results.find((r) => r.auditorName === 'good');
      expect(good?.metrics.test_metric).toBe(1);
      expect(good?.issues).toHaveLength(0);

      const bad = results.find((r) => r.auditorName === 'bad');
      expect(bad?.metrics).toEqual({});
      expect(bad?.issues).toHaveLength(1);
      expect(bad?.issues[0].severity).toBe('critical');
      expect(bad?.issues[0].description).toContain('bad exploded');

      const alsoGood = results.find((r) => r.auditorName === 'also-good');
      expect(alsoGood?.metrics.test_metric).toBe(1);
    });

    it('runs non-interactive auditors concurrently', async () => {
      // Two auditors each take 100ms. If run concurrently, total ~100ms. If sequential, ~200ms.
      registry.register({
        name: 'slow-a',
        auditor: makeAuditor('slow-a', 100),
        interactive: false,
      });
      registry.register({
        name: 'slow-b',
        auditor: makeAuditor('slow-b', 100),
        interactive: false,
      });

      const start = Date.now();
      const results = await registry.runAll(mockContext, logger);
      const elapsed = Date.now() - start;

      expect(results).toHaveLength(2);
      // Should complete in roughly 100ms, not 200ms. Allow generous margin.
      expect(elapsed).toBeLessThan(180);
    });

    it('runs interactive auditors sequentially', async () => {
      // Two interactive auditors each take 50ms. If sequential, total ~100ms.
      registry.register({
        name: 'interactive-a',
        auditor: makeAuditor('interactive-a', 50),
        interactive: true,
      });
      registry.register({
        name: 'interactive-b',
        auditor: makeAuditor('interactive-b', 50),
        interactive: true,
      });

      const start = Date.now();
      const results = await registry.runAll(mockContext, logger);
      const elapsed = Date.now() - start;

      expect(results).toHaveLength(2);
      // Sequential: should take >= 100ms
      expect(elapsed).toBeGreaterThanOrEqual(90);
    });

    it('skips interactive auditors when skipInteractive is true', async () => {
      registry.register({
        name: 'non-interactive',
        auditor: makeAuditor('non-interactive'),
        interactive: false,
      });
      registry.register({
        name: 'interactive',
        auditor: makeAuditor('interactive'),
        interactive: true,
      });

      const results = await registry.runAll(mockContext, logger, {
        skipInteractive: true,
      });
      expect(results).toHaveLength(2);
      expect(results[0].auditorName).toBe('non-interactive');
      expect(results[0].skipped).toBeUndefined();
      // Interactive auditor is included but marked as skipped
      expect(results[1].auditorName).toBe('interactive');
      expect(results[1].skipped).toBe(true);
      expect(results[1].metrics).toEqual({});
      expect(results[1].issues).toEqual([]);
    });

    it('handles a failing interactive auditor gracefully', async () => {
      registry.register({
        name: 'ok-interactive',
        auditor: makeAuditor('ok-interactive'),
        interactive: true,
      });
      registry.register({
        name: 'bad-interactive',
        auditor: makeAuditor('bad-interactive', 0, true),
        interactive: true,
      });

      const results = await registry.runAll(mockContext, logger);
      expect(results).toHaveLength(2);

      const ok = results.find((r) => r.auditorName === 'ok-interactive');
      expect(ok?.issues).toHaveLength(0);

      const bad = results.find((r) => r.auditorName === 'bad-interactive');
      expect(bad?.issues).toHaveLength(1);
      expect(bad?.issues[0].severity).toBe('critical');
    });

    it('returns empty array when no auditors registered', async () => {
      const results = await registry.runAll(mockContext, logger);
      expect(results).toEqual([]);
    });

    it('runs mixed non-interactive and interactive auditors in correct order', async () => {
      const executionOrder: string[] = [];

      const trackingAuditor = (name: string) => async (): Promise<AuditResult> => {
        executionOrder.push(name);
        return { auditorName: name, metrics: {}, issues: [] };
      };

      registry.register({
        name: 'non-int',
        auditor: trackingAuditor('non-int'),
        interactive: false,
      });
      registry.register({
        name: 'int-1',
        auditor: trackingAuditor('int-1'),
        interactive: true,
      });
      registry.register({
        name: 'int-2',
        auditor: trackingAuditor('int-2'),
        interactive: true,
      });

      await registry.runAll(mockContext, logger);

      // Non-interactive runs first (concurrently), then interactive sequentially
      expect(executionOrder.indexOf('non-int')).toBeLessThan(
        executionOrder.indexOf('int-1'),
      );
      expect(executionOrder.indexOf('int-1')).toBeLessThan(
        executionOrder.indexOf('int-2'),
      );
    });
  });
});
