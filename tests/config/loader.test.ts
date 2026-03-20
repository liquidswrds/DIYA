import { loadToolProfile, loadAuditConfig } from '../../src/config/loader';
import { ConfigError } from '../../src/types/errors';
import { writeFileSync, mkdirSync, rmSync } from 'fs';
import { join } from 'path';

const TMP_DIR = join(__dirname, '..', 'fixtures', 'temp');
const TMP_CONFIG = join(TMP_DIR, 'test-config.json');

function writeConfig(data: unknown): void {
  mkdirSync(TMP_DIR, { recursive: true });
  writeFileSync(TMP_CONFIG, JSON.stringify(data, null, 2));
}

afterEach(() => {
  try {
    rmSync(TMP_DIR, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

const validProfile = {
  baseUrl: 'http://localhost:8005',
  authMethod: 'none',
  pages: [{ name: 'Sessions', path: '/sessions' }],
};

const validFormProfile = {
  baseUrl: 'http://localhost:8005',
  authMethod: 'form',
  loginUrl: '/login',
  usernameField: '#username',
  passwordField: '#password',
  pages: [
    { name: 'Sessions', path: '/sessions' },
    { name: 'Connections', path: '/connections' },
  ],
};

describe('loadToolProfile', () => {
  it('loads a valid tool profile with authMethod none', () => {
    writeConfig({ tools: { arkime: validProfile } });
    const result = loadToolProfile(TMP_CONFIG, 'arkime');
    expect(result.baseUrl).toBe('http://localhost:8005');
    expect(result.authMethod).toBe('none');
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]).toEqual({ name: 'Sessions', path: '/sessions' });
  });

  it('loads a valid tool profile with form auth', () => {
    writeConfig({ tools: { arkime: validFormProfile } });
    const result = loadToolProfile(TMP_CONFIG, 'arkime');
    expect(result.authMethod).toBe('form');
    expect(result.loginUrl).toBe('/login');
    expect(result.usernameField).toBe('#username');
    expect(result.passwordField).toBe('#password');
    expect(result.pages).toHaveLength(2);
  });

  it('loads profile with cookie authMethod', () => {
    writeConfig({
      tools: {
        myapp: {
          baseUrl: 'https://example.com',
          authMethod: 'cookie',
          pages: [{ name: 'Home', path: '/' }],
        },
      },
    });
    const result = loadToolProfile(TMP_CONFIG, 'myapp');
    expect(result.authMethod).toBe('cookie');
  });

  it('loads profile with digest authMethod', () => {
    writeConfig({
      tools: {
        myapp: {
          baseUrl: 'http://localhost:8005',
          authMethod: 'digest',
          pages: [{ name: 'Sessions', path: '/sessions' }],
        },
      },
    });
    const result = loadToolProfile(TMP_CONFIG, 'myapp');
    expect(result.authMethod).toBe('digest');
  });

  it('loads profile with header authMethod', () => {
    writeConfig({
      tools: {
        myapp: {
          baseUrl: 'https://example.com',
          authMethod: 'header',
          pages: [{ name: 'Home', path: '/' }],
        },
      },
    });
    const result = loadToolProfile(TMP_CONFIG, 'myapp');
    expect(result.authMethod).toBe('header');
  });

  it('throws ConfigError when config file does not exist', () => {
    expect(() => loadToolProfile('/nonexistent/path.json', 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile('/nonexistent/path.json', 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('configPath');
    }
  });

  it('throws ConfigError for invalid JSON', () => {
    mkdirSync(TMP_DIR, { recursive: true });
    writeFileSync(TMP_CONFIG, '{ not valid json }');
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('configPath');
    }
  });

  it('throws ConfigError when config is not an object', () => {
    mkdirSync(TMP_DIR, { recursive: true });
    writeFileSync(TMP_CONFIG, '"just a string"');
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
  });

  it('throws ConfigError when tools key is missing', () => {
    writeConfig({});
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools');
    }
  });

  it('throws ConfigError when tool name not found', () => {
    writeConfig({ tools: { other: validProfile } });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime');
      expect((e as ConfigError).message).toContain('other');
    }
  });

  it('throws ConfigError when tool name not found with empty tools', () => {
    writeConfig({ tools: {} });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).message).toContain('(none)');
    }
  });

  it('throws ConfigError when baseUrl is missing', () => {
    writeConfig({ tools: { arkime: { authMethod: 'none', pages: [{ name: 'A', path: '/a' }] } } });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.baseUrl');
    }
  });

  it('throws ConfigError when baseUrl is invalid URL', () => {
    writeConfig({
      tools: { arkime: { baseUrl: 'not-a-url', authMethod: 'none', pages: [{ name: 'A', path: '/a' }] } },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.baseUrl');
    }
  });

  it('throws ConfigError when authMethod is missing', () => {
    writeConfig({
      tools: { arkime: { baseUrl: 'http://localhost:8005', pages: [{ name: 'A', path: '/a' }] } },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.authMethod');
    }
  });

  it('throws ConfigError when authMethod is invalid', () => {
    writeConfig({
      tools: {
        arkime: { baseUrl: 'http://localhost:8005', authMethod: 'oauth', pages: [{ name: 'A', path: '/a' }] },
      },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.authMethod');
      expect((e as ConfigError).message).toContain('form, cookie, header, digest, none');
    }
  });

  it('throws ConfigError when pages is missing', () => {
    writeConfig({
      tools: { arkime: { baseUrl: 'http://localhost:8005', authMethod: 'none' } },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.pages');
    }
  });

  it('throws ConfigError when pages is empty array', () => {
    writeConfig({
      tools: { arkime: { baseUrl: 'http://localhost:8005', authMethod: 'none', pages: [] } },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.pages');
      expect((e as ConfigError).message).toContain('empty');
    }
  });

  it('throws ConfigError when page entry is missing name', () => {
    writeConfig({
      tools: { arkime: { baseUrl: 'http://localhost:8005', authMethod: 'none', pages: [{ path: '/a' }] } },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.pages[0].name');
    }
  });

  it('throws ConfigError when page entry is missing path', () => {
    writeConfig({
      tools: { arkime: { baseUrl: 'http://localhost:8005', authMethod: 'none', pages: [{ name: 'A' }] } },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.pages[0].path');
    }
  });

  it('throws ConfigError when form auth missing loginUrl', () => {
    writeConfig({
      tools: {
        arkime: {
          baseUrl: 'http://localhost:8005',
          authMethod: 'form',
          usernameField: '#u',
          passwordField: '#p',
          pages: [{ name: 'A', path: '/a' }],
        },
      },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.loginUrl');
    }
  });

  it('throws ConfigError when form auth missing usernameField', () => {
    writeConfig({
      tools: {
        arkime: {
          baseUrl: 'http://localhost:8005',
          authMethod: 'form',
          loginUrl: '/login',
          passwordField: '#p',
          pages: [{ name: 'A', path: '/a' }],
        },
      },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.usernameField');
    }
  });

  it('throws ConfigError when form auth missing passwordField', () => {
    writeConfig({
      tools: {
        arkime: {
          baseUrl: 'http://localhost:8005',
          authMethod: 'form',
          loginUrl: '/login',
          usernameField: '#u',
          pages: [{ name: 'A', path: '/a' }],
        },
      },
    });
    expect(() => loadToolProfile(TMP_CONFIG, 'arkime')).toThrow(ConfigError);
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
    } catch (e) {
      expect((e as ConfigError).field).toBe('tools.arkime.passwordField');
    }
  });

  it('does not require loginUrl/usernameField/passwordField for non-form auth', () => {
    writeConfig({
      tools: { arkime: { baseUrl: 'http://localhost:8005', authMethod: 'none', pages: [{ name: 'A', path: '/a' }] } },
    });
    const result = loadToolProfile(TMP_CONFIG, 'arkime');
    expect(result.loginUrl).toBeUndefined();
    expect(result.usernameField).toBeUndefined();
    expect(result.passwordField).toBeUndefined();
  });

  it('preserves optional fields when present on non-form auth', () => {
    writeConfig({
      tools: {
        arkime: {
          baseUrl: 'http://localhost:8005',
          authMethod: 'none',
          loginUrl: '/login',
          pages: [{ name: 'A', path: '/a' }],
        },
      },
    });
    const result = loadToolProfile(TMP_CONFIG, 'arkime');
    expect(result.loginUrl).toBe('/login');
  });

  it('handles multiple pages correctly', () => {
    writeConfig({ tools: { arkime: validFormProfile } });
    const result = loadToolProfile(TMP_CONFIG, 'arkime');
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0].name).toBe('Sessions');
    expect(result.pages[1].name).toBe('Connections');
  });

  it('selects the correct tool from multiple tools', () => {
    writeConfig({
      tools: {
        arkime: validProfile,
        other: { ...validProfile, baseUrl: 'http://localhost:9090' },
      },
    });
    const result = loadToolProfile(TMP_CONFIG, 'other');
    expect(result.baseUrl).toBe('http://localhost:9090');
  });

  it('throws ConfigError (not generic Error) for all validation failures', () => {
    writeConfig({ tools: { arkime: {} } });
    try {
      loadToolProfile(TMP_CONFIG, 'arkime');
      fail('Expected ConfigError');
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect((e as ConfigError).name).toBe('ConfigError');
    }
  });
});

describe('loadAuditConfig', () => {
  it('loads and validates all tools in config', () => {
    writeConfig({
      tools: {
        arkime: validProfile,
        other: { ...validProfile, baseUrl: 'https://example.com' },
      },
    });
    const config = loadAuditConfig(TMP_CONFIG);
    expect(Object.keys(config.tools)).toHaveLength(2);
    expect(config.tools.arkime.baseUrl).toBe('http://localhost:8005');
    expect(config.tools.other.baseUrl).toBe('https://example.com');
  });

  it('throws ConfigError when any tool is invalid', () => {
    writeConfig({
      tools: {
        arkime: validProfile,
        broken: { baseUrl: 'not-a-url', authMethod: 'none', pages: [{ name: 'A', path: '/a' }] },
      },
    });
    expect(() => loadAuditConfig(TMP_CONFIG)).toThrow(ConfigError);
  });

  it('throws ConfigError for missing file', () => {
    expect(() => loadAuditConfig('/nonexistent/path.json')).toThrow(ConfigError);
  });

  it('throws ConfigError for invalid JSON', () => {
    mkdirSync(TMP_DIR, { recursive: true });
    writeFileSync(TMP_CONFIG, 'bad json');
    expect(() => loadAuditConfig(TMP_CONFIG)).toThrow(ConfigError);
  });

  it('handles empty tools object', () => {
    writeConfig({ tools: {} });
    const config = loadAuditConfig(TMP_CONFIG);
    expect(Object.keys(config.tools)).toHaveLength(0);
  });
});
