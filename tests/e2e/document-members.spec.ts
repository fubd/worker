import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

function documentContent(text: string) {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

test('document members follow viewer, commenter, and editor permissions', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  const owner = await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '成员权限测试', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string; version: number };

  const collaborator = await createIsolatedPage(browser, baseURL);
  try {
    const member = await registerByApi(collaborator.page);

    const lookup = await page
      .context()
      .request.get(`/api/users/lookup?username=${encodeURIComponent(member.username)}`);
    expect(lookup.status()).toBe(200);
    expect((await lookup.json()) as { user: Record<string, unknown> }).toEqual({
      user: {
        username: member.username,
        name: member.username,
        avatarUrl: '',
      },
    });

    const invited = await page.context().request.post(`/api/documents/${document.id}/members`, {
      data: { username: member.username, role: 'viewer' },
    });
    expect(invited.status()).toBe(201);

    const members = await page.context().request.get(`/api/documents/${document.id}/members`);
    expect(members.status()).toBe(200);
    const memberItems = (
      (await members.json()) as {
        items: Array<{ user: { username: string }; role: string }>;
      }
    ).items;
    expect(memberItems).toEqual([
      expect.objectContaining({ user: expect.objectContaining({ username: owner.username }) }),
      expect.objectContaining({ user: expect.objectContaining({ username: member.username }) }),
    ]);
    expect(memberItems.map((item) => item.role)).toEqual(['owner', 'viewer']);

    const viewerRead = await collaborator.page
      .context()
      .request.get(`/api/documents/${document.id}`);
    expect(viewerRead.status()).toBe(200);
    const sharedWithMe = await collaborator.page
      .context()
      .request.get('/api/documents/shared-with-me');
    expect(sharedWithMe.status()).toBe(200);
    expect(
      (await sharedWithMe.json()) as {
        items: Array<{
          id: string;
          accessRole: string;
          owner: { username: string };
        }>;
        nextCursor: string | null;
      },
    ).toEqual({
      items: [
        expect.objectContaining({
          id: document.id,
          accessRole: 'viewer',
          owner: expect.objectContaining({ username: owner.username }),
        }),
      ],
      nextCursor: null,
    });

    await collaborator.page.goto('/docs?view=shared');
    await expect(collaborator.page.getByRole('link', { name: '共享给我' })).toHaveClass(
      /is-selected/,
    );
    await expect(collaborator.page.getByRole('heading', { name: '成员权限测试' })).toBeVisible();
    await expect(collaborator.page.getByText('仅查看', { exact: true })).toBeVisible();
    await expect(collaborator.page.getByRole('button', { name: '编辑', exact: true })).toHaveCount(
      0,
    );
    await expect(collaborator.page.getByRole('button', { name: '管理文档成员' })).toHaveCount(0);
    await expect(collaborator.page.getByRole('button', { name: '分享与权限' })).toHaveCount(0);
    await expect(collaborator.page.getByRole('button', { name: '页面评论' })).toHaveCount(0);
    await collaborator.page.getByRole('button', { name: '文档操作' }).click();
    await expect(collaborator.page.getByRole('menuitem', { name: '复制文档链接' })).toBeVisible();
    await collaborator.page.keyboard.press('Escape');

    const viewerEdit = await collaborator.page
      .context()
      .request.patch(`/api/documents/${document.id}`, {
        data: {
          version: document.version,
          title: 'viewer 不应修改',
        },
      });
    expect(viewerEdit.status()).toBe(403);
    const viewerComment = await collaborator.page
      .context()
      .request.post(`/api/documents/${document.id}/comments`, {
        data: { bodyText: 'viewer 不应评论' },
      });
    expect(viewerComment.status()).toBe(403);

    const commenterUpdate = await page
      .context()
      .request.patch(
        `/api/documents/${document.id}/members/${encodeURIComponent(member.username)}`,
        { data: { role: 'commenter' } },
      );
    expect(commenterUpdate.status()).toBe(200);
    await collaborator.page.reload();
    await expect(collaborator.page.getByRole('button', { name: '页面评论' })).toBeVisible();
    await expect(collaborator.page.getByRole('button', { name: '编辑', exact: true })).toHaveCount(
      0,
    );
    const commenterComment = await collaborator.page
      .context()
      .request.post(`/api/documents/${document.id}/comments`, {
        data: { bodyText: 'commenter 可以评论' },
      });
    expect(commenterComment.status()).toBe(201);
    const commenterEdit = await collaborator.page
      .context()
      .request.patch(`/api/documents/${document.id}`, {
        data: { version: document.version, title: 'commenter 不应修改' },
      });
    expect(commenterEdit.status()).toBe(403);

    const editorUpdate = await page
      .context()
      .request.patch(
        `/api/documents/${document.id}/members/${encodeURIComponent(member.username)}`,
        { data: { role: 'editor' } },
      );
    expect(editorUpdate.status()).toBe(200);
    await collaborator.page.reload();
    await expect(
      collaborator.page.getByRole('button', { name: '编辑', exact: true }),
    ).toBeVisible();
    const editorEdit = await collaborator.page
      .context()
      .request.patch(`/api/documents/${document.id}`, {
        data: {
          version: document.version,
          title: 'editor 修改后的标题',
          content: documentContent('editor 修改后的正文'),
          contentHtml: '<p>editor 修改后的正文</p>',
          contentText: 'editor 修改后的正文',
        },
      });
    expect(editorEdit.status()).toBe(200);

    await page.goto(`/docs/${document.id}`);
    await expect(page.getByRole('heading', { name: 'editor 修改后的标题' })).toBeVisible();
    await page.getByRole('button', { name: '分享与权限' }).click();
    await page.getByRole('menuitem', { name: '成员与权限' }).click();
    const memberDialog = page.getByRole('dialog');
    await expect(memberDialog.getByText(member.username, { exact: true })).toBeVisible();
    await expect(memberDialog.getByText('所有者', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    const removed = await page
      .context()
      .request.delete(
        `/api/documents/${document.id}/members/${encodeURIComponent(member.username)}`,
      );
    expect(removed.status()).toBe(200);
    const afterRemoval = await collaborator.page
      .context()
      .request.get(`/api/documents/${document.id}`);
    expect(afterRemoval.status()).toBe(404);
    const sharedAfterRemoval = await collaborator.page
      .context()
      .request.get('/api/documents/shared-with-me');
    expect(sharedAfterRemoval.status()).toBe(200);
    expect(
      (await sharedAfterRemoval.json()) as { items: unknown[]; nextCursor: string | null },
    ).toEqual({ items: [], nextCursor: null });
  } finally {
    await collaborator.context.close();
  }
});
