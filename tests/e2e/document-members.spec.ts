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
  } finally {
    await collaborator.context.close();
  }
});
