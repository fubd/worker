import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

function documentContent(text: string) {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

test('folder members inherit permissions and direct document roles take priority', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  const owner = await registerByApi(page);
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '分组权限测试', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  const folder = (await folderResponse.json()) as { id: string };

  const documentResponse = await page.context().request.post('/api/documents', {
    data: { title: '继承权限文档', folderId: folder.id },
  });
  expect(documentResponse.status()).toBe(201);
  const document = (await documentResponse.json()) as { id: string; version: number };

  const collaborator = await createIsolatedPage(browser, baseURL);
  try {
    const member = await registerByApi(collaborator.page);
    const invited = await page.context().request.post(`/api/folders/${folder.id}/members`, {
      data: { username: member.username, role: 'viewer' },
    });
    expect(invited.status()).toBe(201);

    const sharedFolders = await collaborator.page
      .context()
      .request.get('/api/folders/shared-with-me');
    expect(sharedFolders.status()).toBe(200);
    expect(await sharedFolders.json()).toEqual({
      items: [
        expect.objectContaining({
          id: folder.id,
          parentId: null,
          accessRole: 'viewer',
        }),
      ],
    });

    const inheritedDocument = await collaborator.page
      .context()
      .request.get(`/api/documents/${document.id}`);
    expect(inheritedDocument.status()).toBe(200);
    expect(await inheritedDocument.json()).toEqual(
      expect.objectContaining({
        id: document.id,
        folderId: folder.id,
        accessRole: 'viewer',
      }),
    );

    const viewerEdit = await collaborator.page
      .context()
      .request.patch(`/api/documents/${document.id}`, {
        data: { version: document.version, title: 'viewer 不应修改' },
      });
    expect(viewerEdit.status()).toBe(403);
    const viewerComment = await collaborator.page
      .context()
      .request.post(`/api/documents/${document.id}/comments`, {
        data: { bodyText: 'viewer 不应评论' },
      });
    expect(viewerComment.status()).toBe(403);

    const editorUpdate = await page
      .context()
      .request.patch(`/api/folders/${folder.id}/members/${encodeURIComponent(member.username)}`, {
        data: { role: 'editor' },
      });
    expect(editorUpdate.status()).toBe(200);

    const editorEdit = await collaborator.page
      .context()
      .request.patch(`/api/documents/${document.id}`, {
        data: {
          version: document.version,
          title: '分组成员编辑后的标题',
          content: documentContent('分组成员编辑后的正文'),
          contentHtml: '<p>分组成员编辑后的正文</p>',
          contentText: '分组成员编辑后的正文',
        },
      });
    expect(editorEdit.status()).toBe(200);

    const createdByEditor = await collaborator.page.context().request.post('/api/documents', {
      data: { title: '协作者在共享分组中新建', folderId: folder.id },
    });
    expect(createdByEditor.status()).toBe(201);
    expect(await createdByEditor.json()).toEqual(
      expect.objectContaining({
        title: '协作者在共享分组中新建',
        folderId: folder.id,
        accessRole: 'editor',
      }),
    );

    const childFolder = await collaborator.page.context().request.post('/api/folders', {
      data: { name: '协作者子分组', parentId: folder.id },
    });
    expect(childFolder.status()).toBe(201);
    expect(await childFolder.json()).toEqual(
      expect.objectContaining({
        name: '协作者子分组',
        parentId: folder.id,
        accessRole: 'editor',
      }),
    );

    const directViewer = await page
      .context()
      .request.post(`/api/documents/${document.id}/members`, {
        data: { username: member.username, role: 'viewer' },
      });
    expect(directViewer.status()).toBe(201);
    const directRole = await collaborator.page
      .context()
      .request.get(`/api/documents/${document.id}`);
    expect(await directRole.json()).toEqual(
      expect.objectContaining({
        id: document.id,
        accessRole: 'viewer',
      }),
    );
    const blockedByDirectRole = await collaborator.page
      .context()
      .request.patch(`/api/documents/${document.id}`, {
        data: { version: document.version + 1, title: '直接文档成员应覆盖分组角色' },
      });
    expect(blockedByDirectRole.status()).toBe(403);

    const removeDirectMember = await page
      .context()
      .request.delete(
        `/api/documents/${document.id}/members/${encodeURIComponent(member.username)}`,
      );
    expect(removeDirectMember.status()).toBe(200);

    const movedToRoot = await page.context().request.patch(`/api/documents/${document.id}/folder`, {
      data: { folderId: null, parentId: null },
    });
    expect(movedToRoot.status()).toBe(200);
    const lostByMove = await collaborator.page
      .context()
      .request.get(`/api/documents/${document.id}`);
    expect(lostByMove.status()).toBe(404);

    const movedBack = await page.context().request.patch(`/api/documents/${document.id}/folder`, {
      data: { folderId: folder.id, parentId: null },
    });
    expect(movedBack.status()).toBe(200);
    expect(
      (await collaborator.page.context().request.get(`/api/documents/${document.id}`)).status(),
    ).toBe(200);

    await collaborator.page.goto('/docs?view=shared');
    const sharedFolder = collaborator.page.getByRole('button', {
      name: /^分组权限测试 可编辑/,
    });
    await expect(sharedFolder).toBeVisible();
    await sharedFolder.click();
    const inheritedRow = collaborator.page.getByRole('button', { name: /分组成员编辑后的标题/ });
    await expect(inheritedRow).toBeVisible();
    await inheritedRow.click();
    await expect(
      collaborator.page.getByRole('heading', { name: '分组成员编辑后的标题' }),
    ).toBeVisible();
    await expect(collaborator.page.getByText('可编辑', { exact: true }).first()).toBeVisible();

    await page.goto('/docs');
    await page.getByRole('button', { name: '分组操作 分组权限测试' }).click();
    await page.getByText('共享分组', { exact: true }).click();
    const folderMembersDialog = page.getByRole('dialog');
    await expect(folderMembersDialog.getByText('分组共享', { exact: true })).toBeVisible();
    await expect(folderMembersDialog.getByText(member.username, { exact: true })).toBeVisible();
    await expect(folderMembersDialog.getByText('所有者', { exact: true })).toBeVisible();
    await expect(folderMembersDialog.getByText(owner.username, { exact: true })).toBeVisible();

    const removed = await page
      .context()
      .request.delete(`/api/folders/${folder.id}/members/${encodeURIComponent(member.username)}`);
    expect(removed.status()).toBe(200);
    expect(
      (await collaborator.page.context().request.get(`/api/documents/${document.id}`)).status(),
    ).toBe(404);
  } finally {
    await collaborator.context.close();
  }
});
