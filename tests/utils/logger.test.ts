import { createLogger, createNoopLogger, type LogLevel } from '../../src/utils/logger';

describe('createLogger', () => {
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  it('outputs to stderr, not stdout', () => {
    const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const logger = createLogger('debug');
    logger.info('test message');
    expect(stderrSpy).toHaveBeenCalled();
    expect(stdoutSpy).not.toHaveBeenCalled();
    stdoutSpy.mockRestore();
  });

  it('includes ISO timestamp in output', () => {
    const logger = createLogger('debug');
    logger.info('test');
    const output = stderrSpy.mock.calls[0][0] as string;
    // ISO 8601 pattern: YYYY-MM-DDTHH:MM:SS.sssZ
    expect(output).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
  });

  it('includes level tag in output', () => {
    const logger = createLogger('debug');
    logger.warn('warning message');
    const output = stderrSpy.mock.calls[0][0] as string;
    expect(output).toContain('[WARN ]');
  });

  it('includes message text in output', () => {
    const logger = createLogger('debug');
    logger.info('hello world');
    const output = stderrSpy.mock.calls[0][0] as string;
    expect(output).toContain('hello world');
  });

  it('includes data as JSON when provided', () => {
    const logger = createLogger('debug');
    logger.info('test', { key: 'value', count: 42 });
    const output = stderrSpy.mock.calls[0][0] as string;
    expect(output).toContain('"key":"value"');
    expect(output).toContain('"count":42');
  });

  it('does not include data section when no data provided', () => {
    const logger = createLogger('debug');
    logger.info('plain message');
    const output = stderrSpy.mock.calls[0][0] as string;
    // Should end with the message (plus newline), no trailing JSON
    expect(output).toMatch(/plain message\n$/);
  });

  describe('level filtering', () => {
    it('createLogger("warn") suppresses debug and info', () => {
      const logger = createLogger('warn');
      logger.debug('debug msg');
      logger.info('info msg');
      expect(stderrSpy).not.toHaveBeenCalled();
    });

    it('createLogger("warn") allows warn and error', () => {
      const logger = createLogger('warn');
      logger.warn('warn msg');
      logger.error('error msg');
      expect(stderrSpy).toHaveBeenCalledTimes(2);
    });

    it('createLogger("debug") shows all messages', () => {
      const logger = createLogger('debug');
      logger.debug('d');
      logger.info('i');
      logger.warn('w');
      logger.error('e');
      expect(stderrSpy).toHaveBeenCalledTimes(4);
    });

    it('createLogger("error") only shows error', () => {
      const logger = createLogger('error');
      logger.debug('d');
      logger.info('i');
      logger.warn('w');
      logger.error('e');
      expect(stderrSpy).toHaveBeenCalledTimes(1);
      expect((stderrSpy.mock.calls[0][0] as string)).toContain('[ERROR]');
    });

    it('default level is info', () => {
      const logger = createLogger();
      logger.debug('d');
      logger.info('i');
      expect(stderrSpy).toHaveBeenCalledTimes(1);
      expect((stderrSpy.mock.calls[0][0] as string)).toContain('[INFO ]');
    });
  });
});

describe('createNoopLogger', () => {
  it('does not write anything', () => {
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const logger = createNoopLogger();
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');
    expect(stderrSpy).not.toHaveBeenCalled();
    stderrSpy.mockRestore();
  });
});
