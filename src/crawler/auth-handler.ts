import * as fs from 'fs';
import type { Page } from 'playwright';
import type { Logger } from '../utils/logger';
import { CrawlerError } from '../types/errors';

export type AuthStrategy =
  | { method: 'form'; loginUrl: string; usernameField: string; passwordField: string }
  | { method: 'cookie'; cookieFile: string }
  | { method: 'header'; headerName: string; tokenEnvVar: string }
  | { method: 'digest' }
  | { method: 'none' };

/**
 * Resolve username/password credentials from environment variables.
 *
 * Resolution order:
 *   1. Tool-specific: <TOOLNAME>_USERNAME / <TOOLNAME>_PASSWORD  (e.g. ARKIME_USERNAME)
 *   2. Global fallback: DIYA_USERNAME / DIYA_PASSWORD
 *
 * Throws CrawlerError if no valid credentials are found.
 */
export function resolveCredentials(toolName?: string): { username: string; password: string } {
  if (toolName) {
    const prefix = toolName.toUpperCase();
    const username = process.env[`${prefix}_USERNAME`];
    const password = process.env[`${prefix}_PASSWORD`];
    if (username && password) {
      return { username, password };
    }
  }

  const username = process.env.DIYA_USERNAME;
  const password = process.env.DIYA_PASSWORD;
  if (!username || !password) {
    const toolHint = toolName
      ? `${toolName.toUpperCase()}_USERNAME/${toolName.toUpperCase()}_PASSWORD or DIYA_USERNAME/DIYA_PASSWORD`
      : 'DIYA_USERNAME/DIYA_PASSWORD';
    throw new CrawlerError(
      `Authentication requires environment variables: ${toolHint}`,
      '',
    );
  }

  return { username, password };
}

/**
 * Authenticate a Playwright page using the given strategy.
 *
 * Credentials are always read from environment variables — never from config files.
 * Throws CrawlerError on failure.
 */
export async function authenticate(
  page: Page,
  strategy: AuthStrategy,
  logger: Logger,
  toolName?: string,
): Promise<void> {
  if (strategy.method === 'none') {
    logger.debug('Auth method is none, skipping authentication');
    return;
  }

  if (strategy.method === 'form') {
    await authenticateForm(page, strategy, logger, toolName);
    return;
  }

  if (strategy.method === 'cookie') {
    await authenticateCookie(page, strategy, logger);
    return;
  }

  if (strategy.method === 'header') {
    await authenticateHeader(page, strategy, logger);
    return;
  }

  if (strategy.method === 'digest') {
    // Digest auth is handled via httpCredentials on the browser context.
    // getContextCredentials() must be called before context creation.
    logger.info('Digest auth credentials applied via browser context httpCredentials');
    return;
  }

  // Exhaustiveness check — should never reach here with valid AuthStrategy
  const _exhaustive: never = strategy;
  throw new CrawlerError(`Unknown auth method: ${JSON.stringify(_exhaustive)}`, '');
}

/**
 * Form-based authentication: navigate to login page, fill credentials, submit.
 */
async function authenticateForm(
  page: Page,
  strategy: { method: 'form'; loginUrl: string; usernameField: string; passwordField: string },
  logger: Logger,
  toolName?: string,
): Promise<void> {
  let creds: { username: string; password: string };
  try {
    creds = resolveCredentials(toolName);
  } catch (err) {
    // Re-throw with the loginUrl for better error context
    throw new CrawlerError(
      err instanceof CrawlerError ? err.message : String(err),
      strategy.loginUrl,
    );
  }
  const { username, password } = creds;

  logger.info('Authenticating via form', { loginUrl: strategy.loginUrl });

  try {
    await page.goto(strategy.loginUrl, { timeout: 30_000, waitUntil: 'networkidle' });
  } catch (err) {
    throw new CrawlerError(
      `Failed to navigate to login page: ${err instanceof Error ? err.message : String(err)}`,
      strategy.loginUrl,
    );
  }

  try {
    await page.fill(strategy.usernameField, username);
    await page.fill(strategy.passwordField, password);

    // Submit via button click (more reliable than Enter for SPAs)
    const submitBtn = await page.$('button[type="submit"], [data-test-subj="log-in-button"]');
    if (submitBtn) {
      await submitBtn.click();
    } else {
      await page.press(strategy.passwordField, 'Enter');
    }

    // Wait for redirect away from login page (SPAs may redirect slowly via JS)
    const loginPath = new URL(strategy.loginUrl).pathname;
    await page.waitForURL(
      (url) => !url.pathname.endsWith(loginPath),
      { timeout: 30_000 },
    );
    await page.waitForLoadState('networkidle', { timeout: 30_000 });
  } catch (err) {
    throw new CrawlerError(
      `Form authentication failed: ${err instanceof Error ? err.message : String(err)}`,
      strategy.loginUrl,
    );
  }

  logger.info('Form authentication complete');
}

/**
 * Cookie-based authentication: read cookies from a JSON file and set them on the browser context.
 */
async function authenticateCookie(
  page: Page,
  strategy: { method: 'cookie'; cookieFile: string },
  logger: Logger,
): Promise<void> {
  logger.info('Authenticating via cookie file', { cookieFile: strategy.cookieFile });

  let cookieData: string;
  try {
    cookieData = fs.readFileSync(strategy.cookieFile, 'utf-8');
  } catch (err) {
    throw new CrawlerError(
      `Failed to read cookie file: ${err instanceof Error ? err.message : String(err)}`,
      strategy.cookieFile,
    );
  }

  let cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: 'Strict' | 'Lax' | 'None';
  }>;
  try {
    cookies = JSON.parse(cookieData);
    if (!Array.isArray(cookies)) {
      throw new Error('Cookie file must contain a JSON array');
    }
  } catch (err) {
    throw new CrawlerError(
      `Invalid cookie file format: ${err instanceof Error ? err.message : String(err)}`,
      strategy.cookieFile,
    );
  }

  try {
    await page.context().addCookies(cookies);
  } catch (err) {
    throw new CrawlerError(
      `Failed to set cookies: ${err instanceof Error ? err.message : String(err)}`,
      strategy.cookieFile,
    );
  }

  logger.info('Cookie authentication complete', { cookieCount: cookies.length });
}

/**
 * Header-based authentication: set an extra HTTP header on all requests via the browser context.
 * The token value is read from the environment variable specified by tokenEnvVar.
 */
async function authenticateHeader(
  page: Page,
  strategy: { method: 'header'; headerName: string; tokenEnvVar: string },
  logger: Logger,
): Promise<void> {
  const token = process.env[strategy.tokenEnvVar];

  if (!token) {
    throw new CrawlerError(
      `Header auth requires ${strategy.tokenEnvVar} environment variable`,
      '',
    );
  }

  logger.info('Authenticating via header', { headerName: strategy.headerName });

  try {
    await page.context().setExtraHTTPHeaders({
      [strategy.headerName]: token,
    });
  } catch (err) {
    throw new CrawlerError(
      `Failed to set auth header: ${err instanceof Error ? err.message : String(err)}`,
      '',
    );
  }

  logger.info('Header authentication complete');
}

/**
 * Return Playwright httpCredentials for digest auth, or undefined for other methods.
 *
 * Must be called BEFORE browser context creation so credentials can be passed to
 * browser.newContext({ httpCredentials }). Playwright handles the digest
 * challenge/response automatically.
 *
 * Reads credentials from DIYA_USERNAME and DIYA_PASSWORD env vars.
 * Throws CrawlerError if env vars are missing.
 */
export function getContextCredentials(
  strategy: AuthStrategy,
  toolName?: string,
): { username: string; password: string } | undefined {
  if (strategy.method !== 'digest') return undefined;

  return resolveCredentials(toolName);
}
