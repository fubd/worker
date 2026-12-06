/**
 * 真实账号 Workspace 探针。
 *
 * 从浏览器开发者工具复制 yuyan_session Cookie 后运行：
 * YUYAN_SESSION_COOKIE='yuyan_session=...' bun run perf:workspace
 *
 * 只输出聚合指标和对象数量，不输出账号、标题或正文。
 */

const runs = Math.min(Math.max(Number(process.env.WORKSPACE_PROBE_RUNS ?? 5), 1), 20);
const endpoint = process.env.WORKSPACE_PROBE_URL ?? 'https://deephos.com/api/workspace';
const sessionCookie = process.env.YUYAN_SESSION_COOKIE?.trim();

if (!sessionCookie) {
  throw new Error('缺少 YUYAN_SESSION_COOKIE，请从已登录浏览器复制 yuyan_session Cookie');
}

type Sample = {
  durationMs: number;
  status: number;
  bodyBytes: number;
  contentEncoding: string | null;
  serverTiming: string | null;
  folders: number;
  documents: number;
  childGroups: number;
  activeDocumentBytes: number;
};

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(Math.ceil(sorted.length * ratio) - 1, sorted.length - 1)];
}

const samples: Sample[] = [];
for (let index = 0; index < runs; index += 1) {
  const url = new URL(endpoint);
  url.searchParams.set('probe', `${Date.now()}-${index}`);
  const startedAt = performance.now();
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      cookie: sessionCookie,
      'cache-control': 'no-cache',
    },
  });
  const body = await response.text();
  const durationMs = performance.now() - startedAt;
  const parsed = JSON.parse(body) as {
    folders?: unknown[];
    documents?: { items?: unknown[] };
    documentChildren?: Record<string, unknown[]>;
    activeDocument?: unknown;
  };

  samples.push({
    durationMs,
    status: response.status,
    bodyBytes: new TextEncoder().encode(body).byteLength,
    contentEncoding: response.headers.get('content-encoding'),
    serverTiming: response.headers.get('server-timing'),
    folders: parsed.folders?.length ?? 0,
    documents: parsed.documents?.items?.length ?? 0,
    childGroups: Object.keys(parsed.documentChildren ?? {}).length,
    activeDocumentBytes: parsed.activeDocument
      ? new TextEncoder().encode(JSON.stringify(parsed.activeDocument)).byteLength
      : 0,
  });
}

const durations = samples.map((sample) => sample.durationMs);
console.log(
  JSON.stringify(
    {
      endpoint,
      runs,
      statuses: [...new Set(samples.map((sample) => sample.status))],
      durationMs: {
        min: Math.round(Math.min(...durations)),
        p50: Math.round(percentile(durations, 0.5)),
        p90: Math.round(percentile(durations, 0.9)),
        max: Math.round(Math.max(...durations)),
      },
      bodyBytes: {
        p50: Math.round(
          percentile(
            samples.map((sample) => sample.bodyBytes),
            0.5,
          ),
        ),
      },
      contentEncoding: samples[0]?.contentEncoding ?? null,
      serverTiming: samples[0]?.serverTiming ?? null,
      responseShape: {
        folders: samples[0]?.folders ?? 0,
        documents: samples[0]?.documents ?? 0,
        childGroups: samples[0]?.childGroups ?? 0,
        activeDocumentBytes: samples[0]?.activeDocumentBytes ?? 0,
      },
    },
    null,
    2,
  ),
);
