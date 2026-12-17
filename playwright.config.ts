import { defineConfig } from '@playwright/test';

const useSystemChrome = process.env.PLAYWRIGHT_USE_SYSTEM_CHROME !== '0';
// CI 在 E2E 前用缓存恢复迁移好的本地 D1 schema，命中时跳过 wrangler migrate 的启动开销。
const skipDbMigrate = process.env.SKIP_DB_MIGRATE === '1';
// CI 每次都是全新的 D1 状态，迁移后的限流表本来就是空的，无需再花几秒执行 reset。
const apiServerCommand = [
  ...(skipDbMigrate ? [] : ['bun run db:migrate:local']),
  ...(process.env.CI ? [] : ['bun run db:reset:e2e']),
  'bun run dev:api',
].join(' && ');

export default defineConfig({
  testDir: './tests/e2e',
  testIgnore: ['**/*.verify.spec.ts'],
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  outputDir: 'test-results',
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'line',
  use: {
    baseURL: process.env.PLAYWRIGHT_PRODUCTION_PROXY
      ? 'http://localhost:3003'
      : 'http://localhost:3002',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      // Project-level ignore replaces the top-level pattern, so keep both exclusions here.
      testIgnore: /(?:\.webkit|\.verify)\.spec\.ts$/,
      use: {
        // Use the browser already installed on the host. Set
        // PLAYWRIGHT_USE_SYSTEM_CHROME=0 to fall back to Playwright's bundled Chromium.
        ...(useSystemChrome ? { channel: 'chrome' as const } : {}),
      },
    },
    {
      name: 'webkit',
      testMatch: /.*\.webkit\.spec\.ts/,
      use: { browserName: 'webkit' },
    },
  ],
  webServer: process.env.PLAYWRIGHT_REUSE_SERVER
    ? undefined
    : [
        {
          command: apiServerCommand,
          url: 'http://localhost:8787/api/health',
          timeout: 120_000,
          stdout: 'ignore',
          stderr: 'ignore',
        },
        {
          command: 'bun run dev:home',
          url: 'http://localhost:3002/home',
          timeout: 120_000,
          stdout: 'ignore',
          stderr: 'ignore',
        },
        ...(process.env.PLAYWRIGHT_PRODUCTION_PROXY
          ? [
              {
                command: 'bun run dev:preview',
                url: 'http://localhost:3003/',
                timeout: 30_000,
                stdout: 'ignore' as const,
                stderr: 'pipe' as const,
              },
            ]
          : []),
      ],
});
