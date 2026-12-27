import { type Context } from 'hono';
import { clientIpFromHeaders } from '../../client-ip';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import * as oauth from 'oauth4webapi';

import {
  bindExternalIdentity,
  claimOwnerlessDocuments,
  createSession,
  upsertExternalUser,
  type ExternalIdentity,
} from '../../db/auth';
import {
  createSessionToken,
  hashSessionToken,
  readSessionUser,
  sessionExpiresAt,
  setSessionCookie,
} from '../../auth/session';
import { normalizeEmail, PASSWORD_ITERATIONS } from '../../auth/password';
import type { AppEnv } from '../../types';

const OAUTH_COOKIE_MAX_AGE = 10 * 60;
export const PASSWORD_RATE_LIMIT = {
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
};
export const PASSWORD_ACCOUNT_RATE_LIMIT = {
  maxAttempts: 50,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
};
export const REGISTER_RATE_LIMIT = {
  maxAttempts: 20,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};
export const PASSWORD_CHANGE_RATE_LIMIT = {
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
};
export const DUMMY_PASSWORD_CREDENTIAL = {
  algorithm: 'PBKDF2-HMAC-SHA256',
  iterations: PASSWORD_ITERATIONS,
  salt: 'AAAAAAAAAAAAAAAAAAAAAA',
  passwordHash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
};

export const googleAuthorizationServer: oauth.AuthorizationServer = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  userinfo_endpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
  code_challenge_methods_supported: ['S256'],
};

export const githubAuthorizationServer: oauth.AuthorizationServer = {
  issuer: 'https://github.com/login/oauth',
  authorization_endpoint: 'https://github.com/login/oauth/authorize',
  token_endpoint: 'https://github.com/login/oauth/access_token',
  code_challenge_methods_supported: ['S256'],
};

export type LoginProvider = 'google' | 'github';

function publicOrigin(c: Context<AppEnv>): string {
  return (c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin).replace(/\/$/, '');
}

function authDomain(c: Context<AppEnv>): string | null {
  const origin = new URL(publicOrigin(c));
  if (origin.protocol !== 'https:') return null;
  if (origin.hostname === 'deephos.com') {
    return 'deephos.com';
  }
  return null;
}

export function clientIp(c: Context<AppEnv>): string {
  return clientIpFromHeaders(c.req.raw.headers);
}

function oauthCookieOptions(c: Context<AppEnv>) {
  const domain = authDomain(c);
  return {
    httpOnly: true,
    secure: publicOrigin(c).startsWith('https://'),
    sameSite: 'Lax' as const,
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
    ...(domain ? { domain } : {}),
  };
}

export function oauthCookies(provider: LoginProvider) {
  return {
    state: `yuyan_oauth_${provider}_state`,
    verifier: `yuyan_oauth_${provider}_verifier`,
    bind: `yuyan_oauth_${provider}_bind`,
  };
}

export function clearOAuthCookies(c: Context<AppEnv>, provider: LoginProvider): void {
  const { secure, path, domain } = oauthCookieOptions(c);
  const cookies = oauthCookies(provider);
  const options = { path, secure, ...(domain ? { domain } : {}) };
  deleteCookie(c, cookies.state, options);
  deleteCookie(c, cookies.verifier, options);
  deleteCookie(c, cookies.bind, options);
}

function redirectToDocs(c: Context<AppEnv>): Response {
  return c.redirect(new URL('/docs', publicOrigin(c)).toString());
}

export function redirectToLogin(c: Context<AppEnv>, authError: string): Response {
  const url = new URL('/login', publicOrigin(c));
  url.searchParams.set('auth', authError);
  return c.redirect(url.toString());
}

export function readOAuthError(c: Context<AppEnv>, provider: LoginProvider): Response | null {
  const callbackUrl = new URL(c.req.url);
  const oauthError = callbackUrl.searchParams.get('error');
  if (!oauthError) return null;

  clearOAuthCookies(c, provider);
  return redirectToLogin(c, oauthError === 'access_denied' ? 'cancelled' : 'unavailable');
}

export async function beginOAuth(
  c: Context<AppEnv>,
  provider: LoginProvider,
  clientId: string,
  authorizationServer: oauth.AuthorizationServer,
  scope: string,
  extraParameters: Record<string, string> = {},
  bindUserId: number | null = null,
): Promise<Response> {
  const client: oauth.Client = { client_id: clientId };
  const state = oauth.generateRandomState();
  const codeVerifier = oauth.generateRandomCodeVerifier();
  const codeChallenge = await oauth.calculatePKCECodeChallenge(codeVerifier);
  const authorizationUrl = new URL(authorizationServer.authorization_endpoint!);
  authorizationUrl.searchParams.set('client_id', client.client_id);
  authorizationUrl.searchParams.set('redirect_uri', `${publicOrigin(c)}/api/auth/${provider}`);
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('scope', scope);
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('code_challenge', codeChallenge);
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  for (const [key, value] of Object.entries(extraParameters)) {
    authorizationUrl.searchParams.set(key, value);
  }

  const cookies = oauthCookies(provider);
  const cookieOptions = oauthCookieOptions(c);
  setCookie(c, cookies.state, state, cookieOptions);
  setCookie(c, cookies.verifier, codeVerifier, cookieOptions);
  if (bindUserId !== null) {
    setCookie(c, cookies.bind, String(bindUserId), cookieOptions);
  } else {
    deleteCookie(c, cookies.bind, {
      path: cookieOptions.path,
      secure: cookieOptions.secure,
      ...(cookieOptions.domain ? { domain: cookieOptions.domain } : {}),
    });
  }
  return c.redirect(authorizationUrl.toString());
}

export async function exchangeOAuthCode(
  c: Context<AppEnv>,
  provider: LoginProvider,
  clientId: string,
  clientSecret: string,
  authorizationServer: oauth.AuthorizationServer,
  requireIdToken = false,
): Promise<oauth.TokenEndpointResponse | null> {
  const callbackUrl = new URL(c.req.url);
  const client: oauth.Client = { client_id: clientId };
  const redirectUri = `${publicOrigin(c)}/api/auth/${provider}`;
  const clientAuth = oauth.ClientSecretPost(clientSecret);
  const cookies = oauthCookies(provider);
  const storedState = getCookie(c, cookies.state);
  const codeVerifier = getCookie(c, cookies.verifier);
  clearOAuthCookies(c, provider);

  if (!storedState || !codeVerifier) return null;

  try {
    const callbackParameters = oauth.validateAuthResponse(
      authorizationServer,
      client,
      callbackUrl,
      storedState,
    );
    const tokenResponse = await oauth.authorizationCodeGrantRequest(
      authorizationServer,
      client,
      clientAuth,
      callbackParameters,
      redirectUri,
      codeVerifier,
    );
    return await oauth.processAuthorizationCodeResponse(
      authorizationServer,
      client,
      tokenResponse,
      requireIdToken ? { requireIdToken: true } : undefined,
    );
  } catch (error) {
    console.error(`[auth] ${provider} token exchange failed:`, error);
    return null;
  }
}

export async function completeLogin(
  c: Context<AppEnv>,
  identity: ExternalIdentity,
): Promise<Response> {
  const user = await upsertExternalUser(c.get('db'), identity);
  const legacyOwnerEmail = normalizeEmail(c.env.OWNER_EMAIL ?? '');
  if (legacyOwnerEmail && normalizeEmail(identity.email) === legacyOwnerEmail) {
    await claimOwnerlessDocuments(c.get('db'), user.id);
  }

  await issueSession(c, user.id);
  return redirectToDocs(c);
}

export async function completeIdentityBinding(
  c: Context<AppEnv>,
  identity: ExternalIdentity,
  expectedUserId: number,
): Promise<Response> {
  const currentUser = await readSessionUser(c);
  if (!currentUser || currentUser.id !== expectedUserId) {
    return redirectToLogin(c, 'bind_required');
  }

  const result = await bindExternalIdentity(c.get('db'), currentUser.id, identity);
  if (result.status !== 'bound') return redirectToLogin(c, 'identity_in_use');
  return redirectToDocs(c);
}

export async function issueSession(c: Context<AppEnv>, userId: number): Promise<void> {
  const token = createSessionToken();
  await createSession(c.get('db'), await hashSessionToken(token), userId, sessionExpiresAt());
  setSessionCookie(c, token);
}

export async function readJsonObject(c: Context<AppEnv>): Promise<Record<string, unknown> | null> {
  const body = (await c.req.json().catch(() => null)) as unknown;
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

export async function loadGithubIdentity(accessToken: string): Promise<ExternalIdentity | null> {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${accessToken}`,
    'User-Agent': 'yuyan',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const [userResponse, emailsResponse] = await Promise.all([
    fetch('https://api.github.com/user', { headers }),
    fetch('https://api.github.com/user/emails', { headers }),
  ]);
  if (!userResponse.ok || !emailsResponse.ok) {
    throw new Error(
      `GitHub API failed (user=${userResponse.status}, emails=${emailsResponse.status})`,
    );
  }

  const githubUser = (await userResponse.json()) as {
    id?: number;
    login?: string;
    name?: string | null;
    avatar_url?: string | null;
  };
  const emails = (await emailsResponse.json()) as Array<{
    email?: string;
    primary?: boolean;
    verified?: boolean;
  }>;
  const verifiedEmails = emails.filter(
    (candidate) => candidate.verified === true && candidate.email?.trim(),
  );
  const email =
    verifiedEmails
      .find((candidate) => candidate.primary)
      ?.email?.trim()
      .toLowerCase() ?? verifiedEmails[0]?.email?.trim().toLowerCase();

  if (!githubUser.id || !githubUser.login || !email) return null;

  return {
    provider: 'github',
    providerSub: String(githubUser.id),
    email,
    name: githubUser.name?.trim() || githubUser.login,
    avatarUrl: githubUser.avatar_url ?? '',
  };
}
