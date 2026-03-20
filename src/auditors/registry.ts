import type { Auditor, AuditResult } from '../types/audit';
import type { PageAuditContext } from '../types/context';
import type { Logger } from '../utils/logger';
import { ConfigError } from '../types/errors';

export interface AuditorEntry {
  name: string;
  auditor: Auditor;
  interactive: boolean;
}

export class AuditorRegistry {
  private auditors: AuditorEntry[] = [];

  register(entry: AuditorEntry): void {
    if (this.auditors.some((a) => a.name === entry.name)) {
      throw new ConfigError(
        `Auditor "${entry.name}" is already registered`,
        'auditorName',
      );
    }
    this.auditors.push(entry);
  }

  async runAll(
    context: PageAuditContext,
    logger: Logger,
    options?: { skipInteractive?: boolean },
  ): Promise<AuditResult[]> {
    const nonInteractive = this.auditors.filter((a) => !a.interactive);
    const interactive = this.auditors.filter((a) => a.interactive);

    // Run non-interactive auditors concurrently
    const nonInteractiveResults = await Promise.allSettled(
      nonInteractive.map(async (entry) => {
        logger.info(`Running auditor: ${entry.name}`);
        try {
          const result = await entry.auditor(context);
          logger.info(`Auditor finished: ${entry.name}`);
          return result;
        } catch (error) {
          logger.error(`Auditor failed: ${entry.name}`, {
            error: error instanceof Error ? error.message : String(error),
          });
          return makeFailedResult(entry.name, error);
        }
      }),
    );

    const results: AuditResult[] = nonInteractiveResults.map((settled, i) => {
      if (settled.status === 'fulfilled') {
        return settled.value;
      }
      // Promise.allSettled rejected — should not happen since we catch above,
      // but handle defensively
      logger.error(`Auditor rejected: ${nonInteractive[i].name}`, {
        error: String(settled.reason),
      });
      return makeFailedResult(nonInteractive[i].name, settled.reason);
    });

    // Run interactive auditors sequentially (they mutate page state)
    if (!options?.skipInteractive) {
      for (const entry of interactive) {
        logger.info(`Running interactive auditor: ${entry.name}`);
        try {
          const result = await entry.auditor(context);
          logger.info(`Interactive auditor finished: ${entry.name}`);
          results.push(result);
        } catch (error) {
          logger.error(`Interactive auditor failed: ${entry.name}`, {
            error: error instanceof Error ? error.message : String(error),
          });
          results.push(makeFailedResult(entry.name, error));
        }
      }
    } else {
      // Add skipped results for interactive auditors so they appear in reports
      for (const entry of interactive) {
        logger.info(`Skipping interactive auditor: ${entry.name}`);
        results.push(makeSkippedResult(entry.name));
      }
    }

    return results;
  }

  getRegistered(): AuditorEntry[] {
    return [...this.auditors];
  }
}

function makeFailedResult(auditorName: string, error: unknown): AuditResult {
  return {
    auditorName,
    metrics: {},
    issues: [
      {
        severity: 'critical',
        element: 'N/A',
        description: `Auditor failed: ${error instanceof Error ? error.message : String(error)}`,
        recommendation:
          'Investigate auditor failure; page may have unexpected structure.',
      },
    ],
  };
}

function makeSkippedResult(auditorName: string): AuditResult {
  return {
    auditorName,
    metrics: {},
    issues: [],
    skipped: true,
  };
}
