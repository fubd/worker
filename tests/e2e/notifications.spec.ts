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
      nextOffset: null,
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
        target: {
          kind: string;
          document: { id: string; accessRole: string };
        };
      }>;
      unreadCount: number;
    };
    expect(ownerList).toEqual({
      items: [
        expect.objectContaining({
          type: 'mention',
          actor: expect.objectContaining({ username: member.username }),
          target: expect.objectContaining({
            kind: 'document',
            document: expect.objectContaining({
              id: document.id,
              accessRole: 'owner',
            }),
          }),
        }),
      ],
      nextOffset: null,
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

test('creates folder member notifications and navigates to the shared folder', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '通知分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  const folder = (await folderResponse.json()) as { id: string };

  const collaborator = await createIsolatedPage(browser, baseURL);
  try {
    const member = await registerByApi(collaborator.page);
    const invited = await page.context().request.post(`/api/folders/${folder.id}/members`, {
      data: { username: member.username, role: 'viewer' },
    });
    expect(invited.status()).toBe(201);

    const inviteList = (await (
      await collaborator.page.context().request.get('/api/notifications')
    ).json()) as {
      items: Array<{
        type: string;
        payload: { role?: string; removed?: boolean };
        target: {
          kind: string;
          folder: { id: string; name: string | null; accessRole: string | null };
        };
      }>;
    };
    expect(inviteList.items).toEqual([
      expect.objectContaining({
        type: 'invite',
        payload: expect.objectContaining({ role: 'viewer' }),
        target: expect.objectContaining({
          kind: 'folder',
          folder: expect.objectContaining({
            id: folder.id,
            name: '通知分组',
            accessRole: 'viewer',
          }),
        }),
      }),
    ]);

    await collaborator.page.goto('/docs?view=shared');
    await collaborator.page.getByRole('button', { name: /通知，1 条未读/ }).click();
    const inviteNotification = collaborator.page
      .locator('.swan-notification-item')
      .filter({ hasText: '邀请你仅查看分组「通知分组」' });
    await expect(inviteNotification).toBeVisible();
    await inviteNotification.click();
    await expect(collaborator.page).toHaveURL(
      new RegExp(`/docs\\?view=shared&folder=${folder.id}$`),
    );

    const changed = await page
      .context()
      .request.patch(`/api/folders/${folder.id}/members/${encodeURIComponent(member.username)}`, {
        data: { role: 'editor' },
      });
    expect(changed.status()).toBe(200);

    await collaborator.page.goto('/docs?view=shared');
    await collaborator.page.getByRole('button', { name: /通知，1 条未读/ }).click();
    const roleNotification = collaborator.page
      .locator('.swan-notification-item')
      .filter({ hasText: '将你的分组权限改为可编辑' });
    await expect(roleNotification).toBeVisible();
    await roleNotification.click();
    await expect(collaborator.page).toHaveURL(
      new RegExp(`/docs\\?view=shared&folder=${folder.id}$`),
    );

    const removed = await page
      .context()
      .request.delete(`/api/folders/${folder.id}/members/${encodeURIComponent(member.username)}`);
    expect(removed.status()).toBe(200);

    const removedList = (await (
      await collaborator.page.context().request.get('/api/notifications')
    ).json()) as {
      items: Array<{
        type: string;
        payload: { removed?: boolean };
        target: {
          kind: string;
          folder: { id: string; name: string | null; accessRole: string | null };
        };
      }>;
    };
    expect(removedList.items[0]).toEqual(
      expect.objectContaining({
        type: 'role_changed',
        payload: expect.objectContaining({ removed: true }),
        target: expect.objectContaining({
          kind: 'folder',
          folder: {
            id: folder.id,
            name: null,
            accessRole: null,
          },
        }),
      }),
    );
  } finally {
    await collaborator.context.close();
  }
});

test('filters notifications and persists notification preferences', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const firstDocumentResponse = await page.context().request.post('/api/documents', {
    data: { title: '通知偏好文档一', folderId: null },
  });
  expect(firstDocumentResponse.status()).toBe(201);
  const firstDocument = (await firstDocumentResponse.json()) as { id: string };

  const collaborator = await createIsolatedPage(browser, baseURL);
  try {
    const member = await registerByApi(collaborator.page);
    const invited = await page
      .context()
      .request.post(`/api/documents/${firstDocument.id}/members`, {
        data: { username: member.username, role: 'viewer' },
      });
    expect(invited.status()).toBe(201);
    const changed = await page
      .context()
      .request.patch(
        `/api/documents/${firstDocument.id}/members/${encodeURIComponent(member.username)}`,
        { data: { role: 'commenter' } },
      );
    expect(changed.status()).toBe(200);
    const mention = await page
      .context()
      .request.post(`/api/documents/${firstDocument.id}/comments`, {
        data: {
          bodyText: `请 @${member.username} 查看`,
          mentionUsernames: [member.username],
        },
      });
    expect(mention.status()).toBe(201);

    const membership = (await (
      await collaborator.page.context().request.get('/api/notifications?type=membership')
    ).json()) as { items: Array<{ type: string }> };
    expect(membership.items.map((item) => item.type)).toEqual(['role_changed', 'invite']);

    const mentions = (await (
      await collaborator.page.context().request.get('/api/notifications?type=mentions&unread=1')
    ).json()) as { items: Array<{ type: string }> };
    expect(mentions.items.map((item) => item.type)).toEqual(['mention']);

    const savedPreferences = await collaborator.page
      .context()
      .request.patch('/api/notifications/preferences', {
        data: {
          comments: true,
          mentions: false,
          memberChanges: false,
        },
      });
    expect(savedPreferences.status()).toBe(200);

    await page
      .context()
      .request.patch(
        `/api/documents/${firstDocument.id}/members/${encodeURIComponent(member.username)}`,
        { data: { role: 'editor' } },
      );
    await page.context().request.post(`/api/documents/${firstDocument.id}/comments`, {
      data: {
        bodyText: `再次 @${member.username}`,
        mentionUsernames: [member.username],
      },
    });
    const secondDocumentResponse = await page.context().request.post('/api/documents', {
      data: { title: '通知偏好文档二', folderId: null },
    });
    expect(secondDocumentResponse.status()).toBe(201);
    const secondDocument = (await secondDocumentResponse.json()) as { id: string };
    await page.context().request.post(`/api/documents/${secondDocument.id}/members`, {
      data: { username: member.username, role: 'viewer' },
    });

    const afterPreferences = (await (
      await collaborator.page.context().request.get('/api/notifications?type=membership')
    ).json()) as {
      items: Array<{
        type: string;
        target: { document: { id: string } };
      }>;
    };
    expect(
      afterPreferences.items.filter((item) => item.target.document.id === firstDocument.id),
    ).toHaveLength(2);
    expect(
      afterPreferences.items.filter(
        (item) => item.target.document.id === secondDocument.id && item.type === 'invite',
      ),
    ).toHaveLength(1);

    const ownerPreferences = await page.context().request.patch('/api/notifications/preferences', {
      data: {
        comments: false,
        mentions: true,
        memberChanges: true,
      },
    });
    expect(ownerPreferences.status()).toBe(200);
    await collaborator.page.context().request.post(`/api/documents/${firstDocument.id}/comments`, {
      data: { bodyText: '普通评论不应通知所有者' },
    });
    const ownerUnread = (await (
      await page.context().request.get('/api/notifications/unread-count')
    ).json()) as { unreadCount: number };
    expect(ownerUnread.unreadCount).toBe(0);

    await collaborator.page.goto('/docs?view=shared');
    const notificationBell = collaborator.page.getByRole('button', { name: /通知，\d+ 条未读/ });
    await notificationBell.click();
    const notificationPanel = collaborator.page.locator('.swan-notification-popover');
    await expect(notificationPanel.getByRole('button', { name: '通知设置' })).toHaveCount(0);
    await notificationBell.click();

    await collaborator.page.getByRole('button', { name: '打开用户菜单' }).click();
    const accountPanel = collaborator.page.locator('.swan-account-popover');
    await expect(accountPanel.getByRole('button', { name: '通知设置' })).toHaveCount(0);
    await accountPanel.getByRole('link', { name: '账号设置' }).click();
    await expect(collaborator.page).toHaveURL(/\/account$/);
    const settings = collaborator.page.getByRole('region', { name: '通知设置' });
    await expect(settings).toBeVisible();
    await expect(collaborator.page.locator('.ant-modal')).toHaveCount(0);
    await expect(settings.getByLabel('成员与权限变化')).not.toBeChecked();
    await expect(settings.getByLabel('@提醒')).not.toBeChecked();
    const savePreferences = collaborator.page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === '/api/notifications/preferences',
    );
    await settings.getByLabel('成员与权限变化').click();
    await expect(settings.getByLabel('成员与权限变化')).toBeChecked();
    expect((await savePreferences).status()).toBe(200);
    const persisted = (await (
      await collaborator.page.context().request.get('/api/notifications/preferences')
    ).json()) as { comments: boolean; mentions: boolean; memberChanges: boolean };
    expect(persisted).toEqual({
      comments: true,
      mentions: false,
      memberChanges: true,
    });
  } finally {
    await collaborator.context.close();
  }
});
