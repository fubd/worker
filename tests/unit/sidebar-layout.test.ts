import { describe, expect, test } from 'bun:test';

import {
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  clampSidebarWidth,
} from '../../src/client/sidebar-layout';

describe('sidebar layout', () => {
  test('keeps the width inside the absolute bounds', () => {
    expect(clampSidebarWidth(200, 1440)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(500, 1440)).toBe(MAX_SIDEBAR_WIDTH);
  });

  test('leaves at least 560px for the workspace', () => {
    expect(clampSidebarWidth(400, 900)).toBe(340);
  });

  test('rounds fractional widths for stable CSS and storage values', () => {
    expect(clampSidebarWidth(300.6, 1440)).toBe(301);
  });
});
