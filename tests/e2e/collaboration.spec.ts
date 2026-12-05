import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

test('two editors receive live document updates and presence', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '实时协作测试', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };

  const collaborator = await createIsolatedPage(browser, baseURL);
  try {
    const member = await registerByApi(collaborator.page);
    const invited = await page.context().request.post(`/api/documents/${document.id}/members`, {
      data: { username: member.username, role: 'editor' },
    });
    expect(invited.status()).toBe(201);

    await Promise.all([
      page.goto(`/docs/${document.id}`),
      collaborator.page.goto(`/docs/${document.id}`),
    ]);
    await Promise.all([
      page.getByRole('button', { name: '编辑', exact: true }).click(),
      collaborator.page.getByRole('button', { name: '编辑', exact: true }).click(),
    ]);

    await expect(page.getByText('实时协作 · 2 人在线')).toBeVisible();
    await expect(collaborator.page.getByText('实时协作 · 2 人在线')).toBeVisible();

    const ownerEditor = page.getByRole('textbox', { name: '文档正文' });
    const collaboratorEditor = collaborator.page.getByRole('textbox', { name: '文档正文' });
    await ownerEditor.click();
    await page.keyboard.type('来自所有者的实时内容');
    await expect(collaboratorEditor).toContainText('来自所有者的实时内容');

    await collaboratorEditor.click();
    await collaborator.page.keyboard.press('End');
    await collaborator.page.keyboard.type('，协作者继续输入');
    await expect(ownerEditor).toContainText('协作者继续输入');
  } finally {
    await collaborator.context.close();
  }
});
