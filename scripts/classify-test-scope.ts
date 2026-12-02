const LOW_RISK_PATTERNS = [
  /^docs\//,
  /^tests\//,
  /^\.github\//,
  /\.md$/,
  /^src\/client\/styles\/[^/]+\.css$/,
];

export interface TestScope {
  fullE2e: boolean;
  riskyFiles: string[];
}

export function classifyTestScope(files: string[]): TestScope {
  const changedFiles = files.map((file) => file.trim()).filter(Boolean);
  if (changedFiles.length === 0) {
    return { fullE2e: true, riskyFiles: [] };
  }

  const riskyFiles = changedFiles.filter(
    (file) => !LOW_RISK_PATTERNS.some((pattern) => pattern.test(file)),
  );
  return {
    fullE2e: riskyFiles.length > 0,
    riskyFiles,
  };
}

if (import.meta.main) {
  const scope = classifyTestScope(process.argv.slice(2));
  if (scope.fullE2e) {
    console.error(
      scope.riskyFiles.length > 0
        ? `[scope] 高风险变更：${scope.riskyFiles.join(', ')}`
        : '[scope] 无法确定变更范围，使用完整 E2E',
    );
  } else {
    console.error('[scope] 仅文档、测试、CI 或样式变更，使用 Smoke E2E');
  }
  console.log(`full_e2e=${scope.fullE2e}`);
}
