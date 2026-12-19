import { describe, expect, test } from 'bun:test';

import {
  cacheCollaborationTicket,
  clearCollaborationTicketCache,
  forgetCollaborationTicket,
  getCachedCollaborationTicket,
} from '../../src/client/collaboration/ticket-cache';
import type { PublicId } from '../../src/shared/ids';

const DOC = 'VkErq0SWezxelboOgIQq80kt' as PublicId;
const DOC_2 = 'XkErq0SWezxelboOgIQq80kt' as PublicId;

describe('collaboration ticket cache', () => {
  test('reuses a ticket only within its short window and max 10 seconds', () => {
    clearCollaborationTicketCache();
    const now = Date.parse('2026-12-19T10:00:00.000Z');
    cacheCollaborationTicket(DOC, 7, 'ticket-a', '2026-12-19T10:01:30.000Z', now);
    expect(getCachedCollaborationTicket(DOC, 7, now + 1_000)).toBe('ticket-a');
    expect(getCachedCollaborationTicket(DOC, 7, now + 10_000)).toBeNull();
    // 不同用户/文档互不命中
    expect(getCachedCollaborationTicket(DOC, 8, now + 1_000)).toBeNull();
    expect(getCachedCollaborationTicket(DOC_2, 7, now + 1_000)).toBeNull();
  });

  test('forgets a cached ticket on explicit invalidation and ignores expired tickets', () => {
    clearCollaborationTicketCache();
    const now = Date.parse('2026-12-19T10:00:00.000Z');
    cacheCollaborationTicket(DOC, 7, 'ticket-b', '2026-12-19T10:00:01.000Z', now);
    expect(getCachedCollaborationTicket(DOC, 7, now + 2_000)).toBeNull();
    cacheCollaborationTicket(DOC, 7, 'ticket-c', '2026-12-19T10:01:30.000Z', now);
    forgetCollaborationTicket(DOC, 7);
    expect(getCachedCollaborationTicket(DOC, 7, now + 2_000)).toBeNull();
  });
});
