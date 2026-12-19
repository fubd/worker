/**
 * Read-only canary for the deployed site. It validates Cloudflare Worker
 * routing, public shells, Worker health and the unauthenticated API boundary
 * without creating users or writing production data.
 */
const baseUrl = (process.env.PRODUCTION_BASE_URL ?? 'https://deephos.com').replace(/\/$/, '');
const maxAttempts = 6;
const retryDelaysMs = [1_000, 2_000, 4_000, 8_000, 10_000];

interface Check {
  path: string;
  status: number;
  contains?: string;
  jsonOk?: boolean;
  /** 主站启用优选入口后，deephos.com 的页面会 302 到 www-cn，跟随到最终页面再校验内容。 */
  followRedirects?: boolean;
}

const checks: Check[] = [
  { path: '/', status: 200, contains: 'data-swan-public-home="primary"', followRedirects: true },
  { path: '/login', status: 200, contains: 'swan-login-card', followRedirects: true },
  { path: '/api/health', status: 200, jsonOk: true },
  { path: '/api/documents', status: 401 },
];

interface CheckResult {
  check: Check;
  ok: boolean;
  detail: string;
}

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function runCheck(check: Check): Promise<CheckResult> {
  const response = await fetch(`${baseUrl}${check.path}`, {
    headers: { accept: check.jsonOk ? 'application/json' : 'text/html' },
    cache: 'no-store',
    redirect: check.followRedirects ? 'follow' : 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.text();

  if (response.status !== check.status) {
    return {
      check,
      ok: false,
      detail: `expected ${check.status}, received ${response.status}`,
    };
  }
  if (check.contains && !body.includes(check.contains)) {
    return {
      check,
      ok: false,
      detail: `response is missing marker ${JSON.stringify(check.contains)}`,
    };
  }
  if (check.jsonOk) {
    try {
      const payload = JSON.parse(body) as { ok?: unknown };
      if (payload.ok !== true) {
        return { check, ok: false, detail: 'JSON response does not contain ok=true' };
      }
    } catch {
      return { check, ok: false, detail: 'response is not valid JSON' };
    }
  }

  return { check, ok: true, detail: `${response.status}` };
}

console.log(`[production-smoke] ${baseUrl}`);

for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  const results = await Promise.all(checks.map((check) => runCheck(check)));
  for (const result of results) {
    const prefix = result.ok ? 'PASS' : 'FAIL';
    console.log(`${prefix} ${result.check.path} ${result.detail}`);
  }

  if (results.every((result) => result.ok)) {
    console.log(`[production-smoke] passed on attempt ${attempt}`);
    process.exit(0);
  }

  if (attempt < maxAttempts) {
    const waitMs = retryDelaysMs[attempt - 1] ?? 10_000;
    console.log(`[production-smoke] retrying in ${waitMs}ms`);
    await delay(waitMs);
  }
}

console.error(`[production-smoke] failed after ${maxAttempts} attempts`);
process.exit(1);
