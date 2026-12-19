import { Hono } from 'hono';

import {
  clearPasswordRateLimit,
  createLocalUser,
  deleteUserSessions,
  findUserByEmail,
  findUserByUsername,
  getPasswordCredential,
  getPasswordRateLimit,
  recordPasswordFailure,
  recordRegistrationAttempt,
  setPasswordCredential,
} from '../../db/auth';
import { consumeRecoveryCode } from '../../db/recovery-codes';
import { clearSessionUserCache, invalidateOtherSessions, requireAuth } from '../../auth/session';
import {
  createPasswordCredential,
  hashRecoveryCode,
  hashRateLimitKey,
  isValidEmail,
  normalizeRecoveryCode,
  normalizeUsername,
  validateNewPassword,
  validateUsername,
  verifyPassword,
} from '../../auth/password';
import type { AppEnv } from '../../types';

import {
  DUMMY_PASSWORD_CREDENTIAL,
  PASSWORD_ACCOUNT_RATE_LIMIT,
  PASSWORD_CHANGE_RATE_LIMIT,
  PASSWORD_RATE_LIMIT,
  REGISTER_RATE_LIMIT,
  clientIp,
  issueSession,
  readJsonObject,
} from './helpers';

export const passwordRoutes = new Hono<AppEnv>()
  .post('/register', async (c) => {
    const body = await readJsonObject(c);
    const username = normalizeUsername(typeof body?.username === 'string' ? body.username : '');
    const password = typeof body?.password === 'string' ? body.password : '';

    const usernameError = validateUsername(username);
    if (usernameError) return c.json({ error: usernameError }, 400);
    const passwordError = validateNewPassword(password);
    if (passwordError) return c.json({ error: passwordError }, 400);

    const now = Date.now();
    const registerRateLimitKey = await hashRateLimitKey(`register:ip:${clientIp(c)}`);
    const registerLimit = await recordRegistrationAttempt(
      c.get('db'),
      registerRateLimitKey,
      now,
      REGISTER_RATE_LIMIT,
    );
    if (registerLimit.blockedUntil > now) {
      const retryAfter = Math.max(1, Math.ceil((registerLimit.blockedUntil - now) / 1000));
      c.header('Retry-After', String(retryAfter));
      return c.json({ error: '注册尝试次数过多，请稍后再试' }, 429);
    }

    if (await findUserByUsername(c.get('db'), username)) {
      return c.json({ error: '这个账号名已经被使用' }, 409);
    }

    const credential = await createPasswordCredential(password);
    const user = await createLocalUser(c.get('db'), {
      username,
      credential,
    });
    if (!user) return c.json({ error: '这个账号名已经被使用' }, 409);

    await issueSession(c, user.id);
    return c.json({ user });
  })
  .post('/password/login', async (c) => {
    const body = await readJsonObject(c);
    const identifier = normalizeUsername(
      typeof body?.identifier === 'string' ? body.identifier : '',
    );
    const password = typeof body?.password === 'string' ? body.password : '';

    const isEmail = identifier.includes('@');
    const identifierError = isEmail
      ? isValidEmail(identifier)
        ? null
        : '邮箱格式不正确'
      : validateUsername(identifier);
    if (identifierError) return c.json({ error: identifierError }, 400);
    if (!password || password.length > 128) return c.json({ error: '账号名、邮箱或密码错误' }, 401);

    const [ipRateLimitKey, accountRateLimitKey] = await Promise.all([
      hashRateLimitKey(`ip:${clientIp(c)}`),
      hashRateLimitKey(`account:${identifier}`),
    ]);
    const now = Date.now();
    const [ipLimit, accountLimit] = await Promise.all([
      getPasswordRateLimit(c.get('db'), ipRateLimitKey),
      getPasswordRateLimit(c.get('db'), accountRateLimitKey),
    ]);
    const activeBlock = Math.max(ipLimit?.blockedUntil ?? 0, accountLimit?.blockedUntil ?? 0);
    if (activeBlock > now) {
      const retryAfter = Math.max(1, Math.ceil((activeBlock - now) / 1000));
      c.header('Retry-After', String(retryAfter));
      return c.json({ error: '尝试次数过多，请稍后再试' }, 429);
    }

    const user = isEmail
      ? await findUserByEmail(c.get('db'), identifier)
      : await findUserByUsername(c.get('db'), identifier);
    const credential = user ? await getPasswordCredential(c.get('db'), user.id) : null;
    const passwordMatches = await verifyPassword(password, credential ?? DUMMY_PASSWORD_CREDENTIAL);

    if (!user || !credential || !passwordMatches) {
      const failures = [
        recordPasswordFailure(c.get('db'), ipRateLimitKey, now, PASSWORD_RATE_LIMIT),
      ];
      if (user) {
        failures.push(
          recordPasswordFailure(c.get('db'), accountRateLimitKey, now, PASSWORD_ACCOUNT_RATE_LIMIT),
        );
      }
      const nextLimits = await Promise.all(failures);
      const nextBlock = Math.max(...nextLimits.map((limit) => limit.blockedUntil));
      if (nextBlock > now) {
        const retryAfter = Math.max(1, Math.ceil((nextBlock - now) / 1000));
        c.header('Retry-After', String(retryAfter));
        return c.json({ error: '尝试次数过多，请稍后再试' }, 429);
      }
      return c.json({ error: '账号名、邮箱或密码错误' }, 401);
    }

    await Promise.all([
      clearPasswordRateLimit(c.get('db'), ipRateLimitKey),
      clearPasswordRateLimit(c.get('db'), accountRateLimitKey),
    ]);
    await issueSession(c, user.id);
    return c.json({ user: { ...user, hasPassword: true } });
  })
  .post('/recover', async (c) => {
    const body = await readJsonObject(c);
    const username = normalizeUsername(typeof body?.username === 'string' ? body.username : '');
    const recoveryCode = typeof body?.recoveryCode === 'string' ? body.recoveryCode : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    const usernameError = validateUsername(username);
    if (usernameError) return c.json({ error: usernameError }, 400);
    const passwordError = validateNewPassword(password);
    if (passwordError) return c.json({ error: passwordError }, 400);
    if (!normalizeRecoveryCode(recoveryCode)) return c.json({ error: '请输入恢复码' }, 400);

    const [ipRateLimitKey, accountRateLimitKey] = await Promise.all([
      hashRateLimitKey(`recover:ip:${clientIp(c)}`),
      hashRateLimitKey(`recover:account:${username}`),
    ]);
    const now = Date.now();
    const [ipLimit, accountLimit] = await Promise.all([
      getPasswordRateLimit(c.get('db'), ipRateLimitKey),
      getPasswordRateLimit(c.get('db'), accountRateLimitKey),
    ]);
    const activeBlock = Math.max(ipLimit?.blockedUntil ?? 0, accountLimit?.blockedUntil ?? 0);
    if (activeBlock > now) {
      const retryAfter = Math.max(1, Math.ceil((activeBlock - now) / 1000));
      c.header('Retry-After', String(retryAfter));
      return c.json({ error: '尝试次数过多，请稍后再试' }, 429);
    }

    const user = await findUserByUsername(c.get('db'), username);
    const codeHash = await hashRecoveryCode(recoveryCode);
    const consumed = user ? await consumeRecoveryCode(c.get('db'), user.id, codeHash) : false;
    if (!user || !consumed) {
      const failures = [
        recordPasswordFailure(c.get('db'), ipRateLimitKey, now, PASSWORD_RATE_LIMIT),
      ];
      if (user) {
        failures.push(
          recordPasswordFailure(c.get('db'), accountRateLimitKey, now, PASSWORD_ACCOUNT_RATE_LIMIT),
        );
      }
      const nextLimits = await Promise.all(failures);
      const nextBlock = Math.max(...nextLimits.map((limit) => limit.blockedUntil));
      if (nextBlock > now) {
        const retryAfter = Math.max(1, Math.ceil((nextBlock - now) / 1000));
        c.header('Retry-After', String(retryAfter));
        return c.json({ error: '尝试次数过多，请稍后再试' }, 429);
      }
      return c.json({ error: '账号名或恢复码不正确' }, 401);
    }

    await Promise.all([
      clearPasswordRateLimit(c.get('db'), ipRateLimitKey),
      clearPasswordRateLimit(c.get('db'), accountRateLimitKey),
    ]);
    const credential = await createPasswordCredential(password);
    await setPasswordCredential(c.get('db'), user.id, credential);
    await deleteUserSessions(c.get('db'), user.id);
    clearSessionUserCache();
    await issueSession(c, user.id);
    return c.json({ user: { ...user, hasPassword: true } });
  })
  .put('/password', requireAuth, async (c) => {
    const user = c.get('user');
    const body = await readJsonObject(c);
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const validationError = validateNewPassword(password);
    if (validationError) return c.json({ error: validationError }, 400);

    const existingCredential = await getPasswordCredential(c.get('db'), user.id);
    if (existingCredential) {
      const rateLimitKey = await hashRateLimitKey(`password-change:user:${user.id}`);
      const now = Date.now();
      const currentLimit = await getPasswordRateLimit(c.get('db'), rateLimitKey);
      if (currentLimit && currentLimit.blockedUntil > now) {
        const retryAfter = Math.max(1, Math.ceil((currentLimit.blockedUntil - now) / 1000));
        c.header('Retry-After', String(retryAfter));
        return c.json({ error: '尝试次数过多，请稍后再试' }, 429);
      }

      if (!currentPassword || !(await verifyPassword(currentPassword, existingCredential))) {
        const nextLimit = await recordPasswordFailure(
          c.get('db'),
          rateLimitKey,
          now,
          PASSWORD_CHANGE_RATE_LIMIT,
        );
        if (nextLimit.blockedUntil > now) {
          const retryAfter = Math.max(1, Math.ceil((nextLimit.blockedUntil - now) / 1000));
          c.header('Retry-After', String(retryAfter));
          return c.json({ error: '尝试次数过多，请稍后再试' }, 429);
        }
        return c.json({ error: '当前密码不正确' }, 400);
      }

      await clearPasswordRateLimit(c.get('db'), rateLimitKey);
    }

    const credential = await createPasswordCredential(password);
    await setPasswordCredential(c.get('db'), user.id, credential);
    await invalidateOtherSessions(c, user.id);
    return c.json({
      user: {
        ...user,
        hasPassword: true,
      },
    });
  });
