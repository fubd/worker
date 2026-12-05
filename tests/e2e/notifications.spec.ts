import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

test('creates deduplicated invite, role, comment, and mention notifications', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  const owner = await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '通知测试文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string; version: number };

  const collaborator = await createIsolatedPage(browser, baseURL);
  try {
    const member = await registerByApi(collaborator.page);
    const invited = await page.context().request.post(`/api/documents/${document.id}/members`, {
      data: { username: member.username, role: 'viewer' },
    });
    expect(invited.status()).toBe(201);

    let notifications = await collaborator.page.context().request.get('/api/notifications');
    expect(notifications.status()).toBe(200);
    expect(
      (await notifications.json()) as {
        items: Array<{ type: string; payload: { role?: string } }>;
        unreadCount: number;
      },
    ).toEqual({
      items: [
        expect.objectContaining({
          type: 'invite',
          payload: expect.objectContaining({ role: 'viewer' }),
        }),
      ],
      nextCursor: null,
      unreadCount: 1,
    });

    const changed = await page
      .context()
      .request.patch(
        `/api/documents/${document.id}/members/${encodeURIComponent(member.username)}`,
        { data: { role: 'commenter' } },
      );
    expect(changed.status()).toBe(200);

    const mentionedOwner = await collaborator.page
      .context()
      .request.post(`/api/documents/${document.id}/comments`, {
        data: {
          bodyText: `请 @${owner.username} 看一下，也 @${member.username} 提醒自己`,
          mentionUsernames: [owner.username, member.username],
        },
      });
    expect(mentionedOwner.status()).toBe(201);

    const ownerUnread = await page.context().request.get('/api/notifications/unread-count');
    expect(ownerUnread.status()).toBe(200);
    expect((await ownerUnread.json()) as { unreadCount: number }).toEqual({ unreadCount: 1 });

    const ownerNotifications = await page.context().request.get('/api/notifications');
    expect(ownerNotifications.status()).toBe(200);
    const ownerList = (await ownerNotifications.json()) as {
      items: Array<{
        id: string;
        type: string;
        actor: { username: string };
        document: { id: string; accessRole: string };
      }>;
      unreadCount: number;
    };
    expect(ownerList).toEqual({
      items: [
        expect.objectContaining({
          type: 'mention',
          actor: expect.objectContaining({ username: member.username }),
          document: expect.objectContaining({
            id: document.id,
            accessRole: 'owner',
          }),
        }),
      ],
      nextCursor: null,
      unreadCount: 1,
    });

    const markRead = await page
      .context()
      .request.patch(`/api/notifications/${ownerList.items[0].id}/read`);
    expect(markRead.status()).toBe(200);
    expect(
      (await (await page.context().request.get('/api/notifications/unread-count')).json()) as {
        unreadCount: number;
      },
    ).toEqual({ unreadCount: 0 });

    notifications = await collaborator.page.context().request.get('/api/notifications');
    expect(notifications.status()).toBe(200);
    const collaboratorList = (await notifications.json()) as {
      items: Array<{ type: string }>;
      unreadCount: number;
    };
    expect(collaboratorList.items.map((item) => item.type)).toEqual(['role_changed', 'invite']);
    expect(collaboratorList.unreadCount).toBe(2);

    const ownerComment = await page
      .context()
      .request.post(`/api/documents/${document.id}/comments`, {
        data: {
          bodyText: `请 @${member.username} 确认`,
          mentionUsernames: [member.username],
        },
      });
    expect(ownerComment.status()).toBe(201);
    const ownerCommentRecord = (await ownerComment.json()) as { id: string };

    await collaborator.page.goto('/docs?view=shared');
    const notificationButton = collaborator.page.getByRole('button', { name: /通知，3 条未读/ });
    await expect(notificationButton).toBeVisible();
    await notificationButton.click();
    const mentionNotification = collaborator.page
      .locator('.swan-notification-item')
      .filter({ hasText: `请 @${member.username} 确认` });
    await expect(mentionNotification).toBeVisible();
    await mentionNotification.click();
    await expect(collaborator.page).toHaveURL(
      new RegExp(`/docs/${document.id}\\?view=shared&comment=${ownerCommentRecord.id}$`),
    );
    await expect(collaborator.page.locator('.swan-comments-drawer')).toBeVisible();
    await expect(
      collaborator.page
        .locator('.swan-comments-drawer .swan-comment-body')
        .getByText(`请 @${member.username} 确认`),
    ).toBeVisible();
  } finally {
    await collaborator.context.close();
  }
});
