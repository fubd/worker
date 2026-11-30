import { Hono } from 'hono';

import { getCookie } from 'hono/cookie';
import * as oauth from 'oauth4webapi';

import { type ExternalIdentity } from '../../db/auth';
import { readSessionUser } from '../../auth/session';
import type { AppEnv } from '../../types';

import {
  beginOAuth,
  clearOAuthCookies,
  completeIdentityBinding,
  completeLogin,
  exchangeOAuthCode,
  githubAuthorizationServer,
  googleAuthorizationServer,
  loadGithubIdentity,
  oauthCookies,
  readOAuthError,
  redirectToLogin,
} from './helpers';

export const oauthRoutes = new Hono<AppEnv>()
  .get('/google', async (c) => {
    if (!c.env.GOOGLE_ID || !c.env.GOOGLE_SECRET) {
      clearOAuthCookies(c, 'google');
      return redirectToLogin(c, 'unavailable');
    }

    const oauthError = readOAuthError(c, 'google');
    if (oauthError) return oauthError;

    const callbackUrl = new URL(c.req.url);
    if (!callbackUrl.searchParams.has('code')) {
      let bindUserId: number | null = null;
      if (callbackUrl.searchParams.get('bind') === '1') {
        const currentUser = await readSessionUser(c);
        if (!currentUser) return redirectToLogin(c, 'bind_required');
        bindUserId = currentUser.id;
      }
      return beginOAuth(
        c,
        'google',
        c.env.GOOGLE_ID,
        googleAuthorizationServer,
        'openid email profile',
        { prompt: 'select_account' },
        bindUserId,
      );
    }

    try {
      const bindUserId = Number(getCookie(c, oauthCookies('google').bind));
      const tokens = await exchangeOAuthCode(
        c,
        'google',
        c.env.GOOGLE_ID,
        c.env.GOOGLE_SECRET,
        googleAuthorizationServer,
        true,
      );
      if (!tokens) return redirectToLogin(c, 'denied');

      const idTokenClaims = oauth.getValidatedIdTokenClaims(tokens);
      if (!idTokenClaims?.sub) throw new Error('Google response is missing the ID token subject');

      const client: oauth.Client = { client_id: c.env.GOOGLE_ID };
      const userInfoResponse = await oauth.userInfoRequest(
        googleAuthorizationServer,
        client,
        tokens.access_token,
      );
      const googleUser = await oauth.processUserInfoResponse(
        googleAuthorizationServer,
        client,
        idTokenClaims.sub,
        userInfoResponse,
      );
      const email = googleUser.email?.trim().toLowerCase();

      if (!googleUser.sub || !email || !googleUser.email_verified) {
        return redirectToLogin(c, 'denied');
      }

      const identity: ExternalIdentity = {
        provider: 'google',
        providerSub: googleUser.sub,
        email,
        name: googleUser.name?.trim() || email,
        avatarUrl: googleUser.picture ?? '',
      };
      return Number.isInteger(bindUserId) && bindUserId > 0
        ? completeIdentityBinding(c, identity, bindUserId)
        : completeLogin(c, identity);
    } catch (error) {
      console.error('[auth] Google OAuth callback failed:', error);
      return redirectToLogin(c, 'unavailable');
    }
  })
  .get('/github', async (c) => {
    if (!c.env.GITHUB_ID || !c.env.GITHUB_SECRET) {
      clearOAuthCookies(c, 'github');
      return redirectToLogin(c, 'unavailable');
    }

    const oauthError = readOAuthError(c, 'github');
    if (oauthError) return oauthError;

    const callbackUrl = new URL(c.req.url);
    if (!callbackUrl.searchParams.has('code')) {
      let bindUserId: number | null = null;
      if (callbackUrl.searchParams.get('bind') === '1') {
        const currentUser = await readSessionUser(c);
        if (!currentUser) return redirectToLogin(c, 'bind_required');
        bindUserId = currentUser.id;
      }
      return beginOAuth(
        c,
        'github',
        c.env.GITHUB_ID,
        githubAuthorizationServer,
        'read:user user:email',
        { allow_signup: 'false' },
        bindUserId,
      );
    }

    try {
      const bindUserId = Number(getCookie(c, oauthCookies('github').bind));
      const tokens = await exchangeOAuthCode(
        c,
        'github',
        c.env.GITHUB_ID,
        c.env.GITHUB_SECRET,
        githubAuthorizationServer,
      );
      if (!tokens) return redirectToLogin(c, 'denied');

      const identity = await loadGithubIdentity(tokens.access_token);
      if (!identity) return redirectToLogin(c, 'denied');
      return Number.isInteger(bindUserId) && bindUserId > 0
        ? completeIdentityBinding(c, identity, bindUserId)
        : completeLogin(c, identity);
    } catch (error) {
      console.error('[auth] GitHub OAuth callback failed:', error);
      return redirectToLogin(c, 'unavailable');
    }
  });
