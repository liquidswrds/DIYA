import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { authenticate, AuthStrategy, getContextCredentials, resolveCredentials } from '../../src/crawler/auth-handler';
import { createNoopLogger } from '../../src/utils/logger';
import { CrawlerError } from '../../src/types/errors';

interface MockContext {
  addCookies: jest.Mock;
  setExtraHTTPHeaders: jest.Mock;
}

interface MockPage {
  goto: jest.Mock;
  fill: jest.Mock;
  press: jest.Mock;
  waitForLoadState: jest.Mock;
  waitForURL: jest.Mock;
  $: jest.Mock;
  context: jest.Mock;
  _mockContext: MockContext;
}

function createMockPage(overrides: Record<string, unknown> = {}): MockPage {
  const mockContext: MockContext = {
    addCookies: jest.fn().mockResolvedValue(undefined),
    setExtraHTTPHeaders: jest.fn().mockResolvedValue(undefined),
  };

  return {
    goto: jest.fn().mockResolvedValue(undefined),
    fill: jest.fn().mockResolvedValue(undefined),
    press: jest.fn().mockResolvedValue(undefined),
    waitForLoadState: jest.fn().mockResolvedValue(undefined),
    waitForURL: jest.fn().mockResolvedValue(undefined),
    $: jest.fn().mockResolvedValue(null),  // no submit button found by default
    context: jest.fn().mockReturnValue(mockContext),
    _mockContext: mockContext,
    ...overrides,
  } as MockPage;
}

const logger = createNoopLogger();

// Temp dir for cookie file tests
let tmpDir: string;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diya-auth-test-'));
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// Save original env
const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('authenticate', () => {
  describe('method: none', () => {
    it('should return immediately without interacting with page', async () => {
      const page = createMockPage();
      const strategy: AuthStrategy = { method: 'none' };
      await authenticate(page as any, strategy, logger);
      expect(page.goto).not.toHaveBeenCalled();
      expect(page.fill).not.toHaveBeenCalled();
    });
  });

  describe('method: form', () => {
    const formStrategy: AuthStrategy = {
      method: 'form',
      loginUrl: 'http://localhost:8005/login',
      usernameField: '#username',
      passwordField: '#password',
    };

    it('should navigate to login page and fill credentials from env vars', async () => {
      process.env.DIYA_USERNAME = 'admin';
      process.env.DIYA_PASSWORD = 'secret';
      const page = createMockPage();

      await authenticate(page as any, formStrategy, logger);

      expect(page.goto).toHaveBeenCalledWith(
        'http://localhost:8005/login',
        expect.objectContaining({ timeout: 30_000 }),
      );
      expect(page.fill).toHaveBeenCalledWith('#username', 'admin');
      expect(page.fill).toHaveBeenCalledWith('#password', 'secret');
      expect(page.press).toHaveBeenCalledWith('#password', 'Enter');
      expect(page.waitForURL).toHaveBeenCalledWith(
        expect.any(Function),
        expect.objectContaining({ timeout: 30_000 }),
      );
      expect(page.waitForLoadState).toHaveBeenCalledWith(
        'networkidle',
        expect.objectContaining({ timeout: 30_000 }),
      );
    });

    it('should throw CrawlerError if DIYA_USERNAME is missing', async () => {
      delete process.env.DIYA_USERNAME;
      delete process.env.DIYA_PASSWORD;
      const page = createMockPage();

      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(
        /DIYA_USERNAME\/DIYA_PASSWORD/,
      );
    });

    it('should throw CrawlerError if DIYA_PASSWORD is missing', async () => {
      process.env.DIYA_USERNAME = 'admin';
      delete process.env.DIYA_PASSWORD;
      const page = createMockPage();

      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(CrawlerError);
    });

    it('should throw CrawlerError if navigation to login page fails', async () => {
      process.env.DIYA_USERNAME = 'admin';
      process.env.DIYA_PASSWORD = 'secret';
      const page = createMockPage({
        goto: jest.fn().mockRejectedValue(new Error('Navigation timeout')),
      });

      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(
        /Failed to navigate to login page/,
      );
    });

    it('should throw CrawlerError if form fill fails', async () => {
      process.env.DIYA_USERNAME = 'admin';
      process.env.DIYA_PASSWORD = 'secret';
      const page = createMockPage({
        fill: jest.fn().mockRejectedValue(new Error('Element not found')),
      });

      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(
        /Form authentication failed/,
      );
    });

    it('should throw CrawlerError if submit/waitForLoadState fails', async () => {
      process.env.DIYA_USERNAME = 'admin';
      process.env.DIYA_PASSWORD = 'secret';
      const page = createMockPage({
        waitForLoadState: jest.fn().mockRejectedValue(new Error('Timeout')),
      });

      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, formStrategy, logger)).rejects.toThrow(
        /Form authentication failed/,
      );
    });

    it('should include loginUrl in CrawlerError', async () => {
      delete process.env.DIYA_USERNAME;
      delete process.env.DIYA_PASSWORD;
      const page = createMockPage();

      try {
        await authenticate(page as any, formStrategy, logger);
        fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(CrawlerError);
        expect((err as CrawlerError).url).toBe('http://localhost:8005/login');
      }
    });
  });

  describe('method: cookie', () => {
    it('should throw CrawlerError if cookie file does not exist', async () => {
      const page = createMockPage();
      const strategy: AuthStrategy = {
        method: 'cookie',
        cookieFile: path.join(tmpDir, 'nonexistent-cookies.json'),
      };

      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(
        /Failed to read cookie file/,
      );
    });

    it('should throw CrawlerError if cookie file contains invalid JSON', async () => {
      const tmpFile = path.join(tmpDir, 'invalid-cookies.json');
      fs.writeFileSync(tmpFile, 'not valid json{{{');
      const page = createMockPage();
      const strategy: AuthStrategy = { method: 'cookie', cookieFile: tmpFile };

      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(
        /Invalid cookie file format/,
      );
    });

    it('should throw CrawlerError if cookie file is not an array', async () => {
      const tmpFile = path.join(tmpDir, 'object-cookies.json');
      fs.writeFileSync(tmpFile, JSON.stringify({ name: 'session', value: 'abc' }));
      const page = createMockPage();
      const strategy: AuthStrategy = { method: 'cookie', cookieFile: tmpFile };

      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(
        /must contain a JSON array/,
      );
    });

    it('should add cookies to page context from valid file', async () => {
      const tmpFile = path.join(tmpDir, 'valid-cookies.json');
      const cookies = [
        { name: 'session', value: 'abc123', domain: 'localhost', path: '/' },
      ];
      fs.writeFileSync(tmpFile, JSON.stringify(cookies));

      const page = createMockPage();
      const strategy: AuthStrategy = { method: 'cookie', cookieFile: tmpFile };

      await authenticate(page as any, strategy, logger);

      expect(page._mockContext.addCookies).toHaveBeenCalledWith(cookies);
    });

    it('should throw CrawlerError if addCookies fails', async () => {
      const tmpFile = path.join(tmpDir, 'addcookie-fail.json');
      const cookies = [{ name: 'session', value: 'abc123', domain: 'localhost' }];
      fs.writeFileSync(tmpFile, JSON.stringify(cookies));

      const failMockContext: MockContext = {
        addCookies: jest.fn().mockRejectedValue(new Error('Cookie rejected')),
        setExtraHTTPHeaders: jest.fn(),
      };
      const page = createMockPage();
      page.context = jest.fn().mockReturnValue(failMockContext);

      const strategy: AuthStrategy = { method: 'cookie', cookieFile: tmpFile };

      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(CrawlerError);
      await expect(authenticate(page as any, strategy, logger)).rejects.toThrow(
        /Failed to set cookies/,
      );
    });

    it('should handle multiple cookies in file', async () => {
      const tmpFile = path.join(tmpDir, 'multi-cookies.json');
      const cookies = [
        { name: 'session', value: 'abc', domain: 'localhost' },
        { name: 'token', value: 'xyz', domain: 'localhost' },
        { name: 'pref', value: 'dark', domain: 'localhost' },
      ];
      fs.writeFileSync(tmpFile, JSON.stringify(cookies));

      const page = createMockPage();
      const strategy: AuthStrategy = { method: 'cookie', cookieFile: tmpFile };

      await authenticate(page as any, strategy, logger);

      expect(page._mockContext.addCookies).toHaveBeenCalledWith(cookies);
    });
  });

  describe('method: header', () => {
    const headerStrategy: AuthStrategy = {
      method: 'header',
      headerName: 'Authorization',
      tokenEnvVar: 'DIYA_API_TOKEN',
    };

    it('should set extra HTTP header from env var', async () => {
      process.env.DIYA_API_TOKEN = 'Bearer my-secret-token';
      const page = createMockPage();

      await authenticate(page as any, headerStrategy, logger);

      expect(page._mockContext.setExtraHTTPHeaders).toHaveBeenCalledWith({
        Authorization: 'Bearer my-secret-token',
      });
    });

    it('should throw CrawlerError if env var is missing', async () => {
      delete process.env.DIYA_API_TOKEN;
      const page = createMockPage();

      await expect(authenticate(page as any, headerStrategy, logger)).rejects.toThrow(
        CrawlerError,
      );
      await expect(authenticate(page as any, headerStrategy, logger)).rejects.toThrow(
        /DIYA_API_TOKEN environment variable/,
      );
    });

    it('should throw CrawlerError if setExtraHTTPHeaders fails', async () => {
      process.env.DIYA_API_TOKEN = 'Bearer token';
      const failMockContext: MockContext = {
        addCookies: jest.fn(),
        setExtraHTTPHeaders: jest.fn().mockRejectedValue(new Error('Header error')),
      };
      const page = createMockPage();
      page.context = jest.fn().mockReturnValue(failMockContext);

      await expect(authenticate(page as any, headerStrategy, logger)).rejects.toThrow(
        CrawlerError,
      );
      await expect(authenticate(page as any, headerStrategy, logger)).rejects.toThrow(
        /Failed to set auth header/,
      );
    });

    it('should use the correct header name from strategy', async () => {
      process.env.DIYA_CUSTOM_KEY = 'my-api-key';
      const page = createMockPage();
      const strategy: AuthStrategy = {
        method: 'header',
        headerName: 'X-API-Key',
        tokenEnvVar: 'DIYA_CUSTOM_KEY',
      };

      await authenticate(page as any, strategy, logger);

      expect(page._mockContext.setExtraHTTPHeaders).toHaveBeenCalledWith({
        'X-API-Key': 'my-api-key',
      });
    });

    it('should throw CrawlerError if env var is empty string', async () => {
      process.env.DIYA_API_TOKEN = '';
      const page = createMockPage();

      await expect(authenticate(page as any, headerStrategy, logger)).rejects.toThrow(
        CrawlerError,
      );
      await expect(authenticate(page as any, headerStrategy, logger)).rejects.toThrow(
        /DIYA_API_TOKEN environment variable/,
      );
    });
  });

  describe('method: digest', () => {
    it('should return immediately without interacting with page', async () => {
      const page = createMockPage();
      const strategy: AuthStrategy = { method: 'digest' };
      await authenticate(page as any, strategy, logger);
      expect(page.goto).not.toHaveBeenCalled();
      expect(page.fill).not.toHaveBeenCalled();
      expect(page._mockContext.addCookies).not.toHaveBeenCalled();
      expect(page._mockContext.setExtraHTTPHeaders).not.toHaveBeenCalled();
    });
  });

  describe('getContextCredentials', () => {
    it('should return undefined for non-digest strategies', () => {
      expect(getContextCredentials({ method: 'none' })).toBeUndefined();
      expect(getContextCredentials({ method: 'form', loginUrl: '/login', usernameField: '#u', passwordField: '#p' })).toBeUndefined();
      expect(getContextCredentials({ method: 'cookie', cookieFile: './cookies.json' })).toBeUndefined();
      expect(getContextCredentials({ method: 'header', headerName: 'Auth', tokenEnvVar: 'TOKEN' })).toBeUndefined();
    });

    it('should return credentials from env vars for digest strategy', () => {
      process.env.DIYA_USERNAME = 'admin';
      process.env.DIYA_PASSWORD = 'secret';
      const result = getContextCredentials({ method: 'digest' });
      expect(result).toEqual({ username: 'admin', password: 'secret' });
    });

    it('should throw CrawlerError if DIYA_USERNAME is missing', () => {
      delete process.env.DIYA_USERNAME;
      delete process.env.DIYA_PASSWORD;
      expect(() => getContextCredentials({ method: 'digest' })).toThrow(CrawlerError);
      expect(() => getContextCredentials({ method: 'digest' })).toThrow(
        /DIYA_USERNAME\/DIYA_PASSWORD/,
      );
    });

    it('should throw CrawlerError if DIYA_PASSWORD is missing', () => {
      process.env.DIYA_USERNAME = 'admin';
      delete process.env.DIYA_PASSWORD;
      expect(() => getContextCredentials({ method: 'digest' })).toThrow(CrawlerError);
    });

    it('should throw CrawlerError if both env vars are empty strings', () => {
      process.env.DIYA_USERNAME = '';
      process.env.DIYA_PASSWORD = '';
      expect(() => getContextCredentials({ method: 'digest' })).toThrow(CrawlerError);
    });
  });

  describe('resolveCredentials', () => {
    it('should return DIYA_ credentials when no toolName is provided', () => {
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      expect(resolveCredentials()).toEqual({ username: 'global-user', password: 'global-pass' });
    });

    it('should return tool-specific credentials when available', () => {
      process.env.ARKIME_USERNAME = 'arkime-user';
      process.env.ARKIME_PASSWORD = 'arkime-pass';
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      expect(resolveCredentials('arkime')).toEqual({ username: 'arkime-user', password: 'arkime-pass' });
    });

    it('should fall back to DIYA_ credentials when tool-specific vars are missing', () => {
      delete process.env.WAZUH_USERNAME;
      delete process.env.WAZUH_PASSWORD;
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      expect(resolveCredentials('wazuh')).toEqual({ username: 'global-user', password: 'global-pass' });
    });

    it('should fall back when only tool-specific username is set (not password)', () => {
      process.env.ARKIME_USERNAME = 'arkime-user';
      delete process.env.ARKIME_PASSWORD;
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      expect(resolveCredentials('arkime')).toEqual({ username: 'global-user', password: 'global-pass' });
    });

    it('should throw CrawlerError when no credentials are available', () => {
      delete process.env.DIYA_USERNAME;
      delete process.env.DIYA_PASSWORD;
      delete process.env.ARKIME_USERNAME;
      delete process.env.ARKIME_PASSWORD;
      expect(() => resolveCredentials('arkime')).toThrow(CrawlerError);
      expect(() => resolveCredentials('arkime')).toThrow(/ARKIME_USERNAME\/ARKIME_PASSWORD or DIYA_USERNAME\/DIYA_PASSWORD/);
    });

    it('should throw with generic message when no toolName is provided', () => {
      delete process.env.DIYA_USERNAME;
      delete process.env.DIYA_PASSWORD;
      expect(() => resolveCredentials()).toThrow(CrawlerError);
      expect(() => resolveCredentials()).toThrow(/DIYA_USERNAME\/DIYA_PASSWORD/);
    });

    it('should uppercase the tool name for env var lookup', () => {
      process.env.WAZUH_USERNAME = 'waz-user';
      process.env.WAZUH_PASSWORD = 'waz-pass';
      expect(resolveCredentials('wazuh')).toEqual({ username: 'waz-user', password: 'waz-pass' });
    });
  });

  describe('form auth with tool-specific credentials', () => {
    const formStrategy: AuthStrategy = {
      method: 'form',
      loginUrl: 'https://localhost:443/app/login',
      usernameField: '[data-test-subj="user-name"]',
      passwordField: '[data-test-subj="password"]',
    };

    it('should use tool-specific credentials over DIYA_ globals', async () => {
      process.env.WAZUH_USERNAME = 'waz-admin';
      process.env.WAZUH_PASSWORD = 'waz-secret';
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      const page = createMockPage();

      await authenticate(page as any, formStrategy, logger, 'wazuh');

      expect(page.fill).toHaveBeenCalledWith('[data-test-subj="user-name"]', 'waz-admin');
      expect(page.fill).toHaveBeenCalledWith('[data-test-subj="password"]', 'waz-secret');
    });

    it('should fall back to DIYA_ credentials when tool-specific are missing', async () => {
      delete process.env.WAZUH_USERNAME;
      delete process.env.WAZUH_PASSWORD;
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      const page = createMockPage();

      await authenticate(page as any, formStrategy, logger, 'wazuh');

      expect(page.fill).toHaveBeenCalledWith('[data-test-subj="user-name"]', 'global-user');
      expect(page.fill).toHaveBeenCalledWith('[data-test-subj="password"]', 'global-pass');
    });
  });

  describe('digest auth with tool-specific credentials', () => {
    it('should return tool-specific credentials for digest strategy', () => {
      process.env.ARKIME_USERNAME = 'ark-admin';
      process.env.ARKIME_PASSWORD = 'ark-secret';
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      const result = getContextCredentials({ method: 'digest' }, 'arkime');
      expect(result).toEqual({ username: 'ark-admin', password: 'ark-secret' });
    });

    it('should fall back to DIYA_ credentials for digest strategy', () => {
      delete process.env.ARKIME_USERNAME;
      delete process.env.ARKIME_PASSWORD;
      process.env.DIYA_USERNAME = 'global-user';
      process.env.DIYA_PASSWORD = 'global-pass';
      const result = getContextCredentials({ method: 'digest' }, 'arkime');
      expect(result).toEqual({ username: 'global-user', password: 'global-pass' });
    });
  });

  describe('error type validation', () => {
    it('all errors thrown are CrawlerError instances', async () => {
      const page = createMockPage();

      // Form with missing env
      delete process.env.DIYA_USERNAME;
      delete process.env.DIYA_PASSWORD;
      try {
        await authenticate(page as any, { method: 'form', loginUrl: 'http://x', usernameField: '#u', passwordField: '#p' }, logger);
      } catch (err) {
        expect(err).toBeInstanceOf(CrawlerError);
      }

      // Cookie with missing file
      try {
        await authenticate(page as any, { method: 'cookie', cookieFile: path.join(tmpDir, 'no-such-file.json') }, logger);
      } catch (err) {
        expect(err).toBeInstanceOf(CrawlerError);
      }

      // Header with missing env
      delete process.env.DIYA_API_TOKEN;
      try {
        await authenticate(page as any, { method: 'header', headerName: 'Auth', tokenEnvVar: 'DIYA_API_TOKEN' }, logger);
      } catch (err) {
        expect(err).toBeInstanceOf(CrawlerError);
      }
    });
  });
});
