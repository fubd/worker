import { describe, expect, test } from 'bun:test';

import { classifyTestScope } from '../../scripts/classify-test-scope';

describe('classify test scope', () => {
  test('uses full E2E for worker and client runtime changes', () => {
    expect(classifyTestScope(['src/worker/index.ts']).fullE2e).toBe(true);
    expect(classifyTestScope(['src/client/pages/DocsPage.tsx']).fullE2e).toBe(true);
    expect(classifyTestScope(['migrations/0020_example.sql']).fullE2e).toBe(true);
  });

  test('uses smoke E2E for documentation, tests, CI and styles', () => {
    const scope = classifyTestScope([
      'README.md',
      'docs/API.md',
      'tests/e2e/account.spec.ts',
      '.github/workflows/deploy.yml',
      'src/client/styles/global.css',
    ]);

    expect(scope).toEqual({ fullE2e: false, riskyFiles: [] });
  });

  test('uses full E2E when low-risk and high-risk files are mixed', () => {
    const scope = classifyTestScope(['README.md', 'src/client/api/client.ts']);

    expect(scope.fullE2e).toBe(true);
    expect(scope.riskyFiles).toEqual(['src/client/api/client.ts']);
  });

  test('fails safe for unknown paths and an empty diff', () => {
    expect(classifyTestScope(['scripts/release.sh']).fullE2e).toBe(true);
    expect(classifyTestScope([])).toEqual({ fullE2e: true, riskyFiles: [] });
  });
});
