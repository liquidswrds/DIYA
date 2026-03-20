import { readFileSync } from 'fs';
import type { AuditConfig, ToolProfile } from '../types/config';
import { ConfigError } from '../types/errors';

const VALID_AUTH_METHODS = ['form', 'cookie', 'header', 'digest', 'none'] as const;

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function validateToolProfile(profile: unknown, toolName: string): ToolProfile {
  if (typeof profile !== 'object' || profile === null) {
    throw new ConfigError(`Tool "${toolName}" is not a valid object`, `tools.${toolName}`);
  }

  const p = profile as Record<string, unknown>;

  // baseUrl
  if (typeof p.baseUrl !== 'string' || p.baseUrl.length === 0) {
    throw new ConfigError(`Tool "${toolName}" is missing required field "baseUrl"`, `tools.${toolName}.baseUrl`);
  }
  if (!isValidUrl(p.baseUrl)) {
    throw new ConfigError(`Tool "${toolName}" has invalid baseUrl: "${p.baseUrl}"`, `tools.${toolName}.baseUrl`);
  }

  // authMethod
  if (typeof p.authMethod !== 'string') {
    throw new ConfigError(`Tool "${toolName}" is missing required field "authMethod"`, `tools.${toolName}.authMethod`);
  }
  if (!(VALID_AUTH_METHODS as readonly string[]).includes(p.authMethod)) {
    throw new ConfigError(
      `Tool "${toolName}" has invalid authMethod: "${p.authMethod}". Must be one of: ${VALID_AUTH_METHODS.join(', ')}`,
      `tools.${toolName}.authMethod`,
    );
  }

  // pages
  if (!Array.isArray(p.pages)) {
    throw new ConfigError(`Tool "${toolName}" is missing required field "pages"`, `tools.${toolName}.pages`);
  }
  if (p.pages.length === 0) {
    throw new ConfigError(`Tool "${toolName}" has empty "pages" array`, `tools.${toolName}.pages`);
  }
  for (let i = 0; i < p.pages.length; i++) {
    const page = p.pages[i] as Record<string, unknown>;
    if (typeof page !== 'object' || page === null) {
      throw new ConfigError(`Tool "${toolName}" pages[${i}] is not a valid object`, `tools.${toolName}.pages[${i}]`);
    }
    if (typeof page.name !== 'string' || page.name.length === 0) {
      throw new ConfigError(`Tool "${toolName}" pages[${i}] is missing "name"`, `tools.${toolName}.pages[${i}].name`);
    }
    if (typeof page.path !== 'string' || page.path.length === 0) {
      throw new ConfigError(`Tool "${toolName}" pages[${i}] is missing "path"`, `tools.${toolName}.pages[${i}].path`);
    }
  }

  // Form auth requires additional fields
  if (p.authMethod === 'form') {
    if (typeof p.loginUrl !== 'string' || p.loginUrl.length === 0) {
      throw new ConfigError(
        `Tool "${toolName}" with authMethod "form" requires "loginUrl"`,
        `tools.${toolName}.loginUrl`,
      );
    }
    if (typeof p.usernameField !== 'string' || p.usernameField.length === 0) {
      throw new ConfigError(
        `Tool "${toolName}" with authMethod "form" requires "usernameField"`,
        `tools.${toolName}.usernameField`,
      );
    }
    if (typeof p.passwordField !== 'string' || p.passwordField.length === 0) {
      throw new ConfigError(
        `Tool "${toolName}" with authMethod "form" requires "passwordField"`,
        `tools.${toolName}.passwordField`,
      );
    }
  }

  return {
    baseUrl: p.baseUrl as string,
    authMethod: p.authMethod as ToolProfile['authMethod'],
    loginUrl: typeof p.loginUrl === 'string' ? p.loginUrl : undefined,
    usernameField: typeof p.usernameField === 'string' ? p.usernameField : undefined,
    passwordField: typeof p.passwordField === 'string' ? p.passwordField : undefined,
    tlsInsecure: p.tlsInsecure === true ? true : undefined,
    pages: (p.pages as Array<Record<string, unknown>>).map((pg) => ({
      name: pg.name as string,
      path: pg.path as string,
    })),
  };
}

export function loadToolNames(configPath: string): string[] {
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf-8');
  } catch (err) {
    throw new ConfigError(
      `Cannot read config file: ${configPath} — ${err instanceof Error ? err.message : String(err)}`,
      'configPath',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new ConfigError(
      `Invalid JSON in config file: ${configPath} — ${err instanceof Error ? err.message : String(err)}`,
      'configPath',
    );
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ConfigError('Config file does not contain a valid JSON object', 'configPath');
  }

  const config = parsed as Record<string, unknown>;
  if (typeof config.tools !== 'object' || config.tools === null) {
    throw new ConfigError('Config file is missing "tools" object', 'tools');
  }

  return Object.keys(config.tools as Record<string, unknown>);
}

export function loadToolProfile(configPath: string, toolName: string): ToolProfile {
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf-8');
  } catch (err) {
    throw new ConfigError(
      `Cannot read config file: ${configPath} — ${err instanceof Error ? err.message : String(err)}`,
      'configPath',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new ConfigError(
      `Invalid JSON in config file: ${configPath} — ${err instanceof Error ? err.message : String(err)}`,
      'configPath',
    );
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ConfigError('Config file does not contain a valid JSON object', 'configPath');
  }

  const config = parsed as Record<string, unknown>;
  if (typeof config.tools !== 'object' || config.tools === null) {
    throw new ConfigError('Config file is missing "tools" object', 'tools');
  }

  const tools = config.tools as Record<string, unknown>;
  if (!(toolName in tools)) {
    throw new ConfigError(
      `Tool "${toolName}" not found in config. Available tools: ${Object.keys(tools).join(', ') || '(none)'}`,
      `tools.${toolName}`,
    );
  }

  return validateToolProfile(tools[toolName], toolName);
}

export function loadAuditConfig(configPath: string): AuditConfig {
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf-8');
  } catch (err) {
    throw new ConfigError(
      `Cannot read config file: ${configPath} — ${err instanceof Error ? err.message : String(err)}`,
      'configPath',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new ConfigError(
      `Invalid JSON in config file: ${configPath} — ${err instanceof Error ? err.message : String(err)}`,
      'configPath',
    );
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ConfigError('Config file does not contain a valid JSON object', 'configPath');
  }

  const config = parsed as Record<string, unknown>;
  if (typeof config.tools !== 'object' || config.tools === null) {
    throw new ConfigError('Config file is missing "tools" object', 'tools');
  }

  const tools = config.tools as Record<string, unknown>;
  const validated: Record<string, ToolProfile> = {};
  for (const name of Object.keys(tools)) {
    validated[name] = validateToolProfile(tools[name], name);
  }

  return { tools: validated };
}
