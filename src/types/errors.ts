export class CrawlerError extends Error {
  constructor(message: string, public readonly url: string) {
    super(message);
    this.name = 'CrawlerError';
  }
}

export class ConfigError extends Error {
  constructor(message: string, public readonly field: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export class AuditError extends Error {
  constructor(message: string, public readonly auditorName: string) {
    super(message);
    this.name = 'AuditError';
  }
}
