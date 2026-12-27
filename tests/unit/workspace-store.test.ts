import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import type { Editor } from '@tiptap/react';

import type { PublicId } from '../../src/shared/ids';
import type { DocumentImportInput, DocumentRecord, DocumentSummary } from '../../src/shared/types';
import { api, ApiError } from '../../src/client/api/client';

const unexpected = async (): Promise<never> => {
  throw new Error('unexpected api call');
};

const apiState = {
  getDocument: spyOn(api, 'getDocument').mockImplementation(unexpected),
  updateDocument: spyOn(api, 'updateDocument').mockImplementation(unexpected),
  createDocument: spyOn(api, 'createDocument').mockImplementation(unexpected),
  importDocument: spyOn(api, 'importDocument').mockImplementation(unexpected),
  duplicateDocument: spyOn(api, 'duplicateDocument').mockImplementation(unexpected),
};

const { createWorkspace } = await import('../../src/client/workspace/store');
const { initialData } = await import('../../src/client/workspace/store/context');
const StoreApiError = ApiError;

type Workspace = ReturnType<typeof createWorkspace>;
type Feedback = NonNullable<Workspace['runtime']['feedback']>;

const id = (char: string) => char.repeat(24) as PublicId;
const NOW = '2026-11-30T08:00:00.000Z';

function summary(char: string, title: string, overrides: Partial<DocumentSummary> = {}) {
  return {
    id: id(char),
    title,
    excerpt: '',
    parentId: null,
    childCount: 0,
    favorite: false,
    pinned: false,
    lastViewedAt: null,
    shareId: null,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...overrides,
  };
}

function record(char: string, title: string, version = 1): DocumentRecord {
  return {
    ...summary(char, title, { version }),
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    contentHtml: '<p></p>',
    contentText: '',
  };
}

function fakeEditor(text: string): Editor {
  return {
    getJSON: () => ({ type: 'doc', content: [{ type: 'paragraph', text }] }),
    getHTML: () => `<p>${text}</p>`,
    getText: () => text,
    commands: { setContent: () => true },
  } as unknown as Editor;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const workspace = createWorkspace();
  const feedback: Feedback = {
    message: {
      success: mock(() => 'success'),
      error: mock(() => 'error'),
      info: mock(() => 'info'),
      warning: mock(() => 'warning'),
      loading: mock(() => () => {}),
    },
    modal: { confirm: mock(() => {}) },
    notification: { info: mock(() => {}), destroy: mock(() => {}) },
  } as unknown as Feedback;
  const navigate = mock(() => {});
  const markUnauthenticated = mock(() => {});
  workspace.runtime.feedback = feedback;
  workspace.runtime.markUnauthenticated = markUnauthenticated;
  workspace.runtime.route.navigate = navigate as never;
  return { workspace, feedback, navigate, markUnauthenticated };
}

function openDocument(workspace: Workspace, document: DocumentRecord, editorText = '') {
  const { useStore } = workspace;
  useStore.setState({
    activeId: document.id,
    activeDocument: document,
    hydratedDocument: { id: document.id, data: document },
    editorTitle: document.title,
    editor: fakeEditor(editorText),
    documents: [document],
  });
}

beforeEach(() => {
  for (const fn of Object.values(apiState)) fn.mockReset();
  for (const fn of Object.values(apiState)) fn.mockImplementation(unexpected);
});

afterAll(() => {
  for (const fn of Object.values(apiState)) fn.mockRestore();
});

describe('初始化', () => {
  test('工作区返回首篇文档时直接初始化内容，不等待第二次加载', () => {
    const document = record('a', '首篇文档');
    const data = initialData(
      {
        activeId: null,
        document,
        documentChildren: {},
        documents: [summary('a', '首篇文档')],
        error: null,
        nextCursor: null,
        unauthorized: false,
        user: null,
        view: 'documents',
      },
      null,
    );

    expect(data.activeId).toBe(document.id);
    expect(data.activeDocument).toBe(document);
    expect(data.editorTitle).toBe('首篇文档');
    expect(data.hydratedDocument).toEqual({ id: document.id, data: document });
    expect(data.pendingContent).toEqual({
      docId: document.id,
      content: document.content,
    });
  });
});

describe('保存', () => {
  test('改动后进入待保存状态，保存时带上当前标题与版本', async () => {
    const { workspace } = setup();
    openDocument(workspace, record('a', '原标题'));
    const { useStore } = workspace;
    const state = () => useStore.getState();

    state().changeTitle('新标题');
    expect(state().revision).toBe(1);
    expect(state().savedRevision).toBe(0);
    expect(state().saveQueued).toBe(true);
    expect(state().saveState).toBe('dirty');
    expect(state().documents[0].title).toBe('新标题');

    const saved = record('a', '新标题', 2);
    apiState.updateDocument.mockImplementation(async (documentId, payload) => {
      expect(documentId).toBe(id('a'));
      expect(payload.version).toBe(1);
      expect(payload.title).toBe('新标题');
      return { ...saved, title: payload.title };
    });

    expect(await state().saveDocument()).toBe(true);
    expect(state().saveState).toBe('saved');
    expect(state().savedRevision).toBe(1);
    expect(state().saveQueued).toBe(false);
    expect(state().activeDocument?.version).toBe(2);
    expect(apiState.updateDocument).toHaveBeenCalledTimes(1);
  });

  test('保存期间继续输入时保留待保存状态，并在保存结束后重新排队', async () => {
    const { workspace } = setup();
    openDocument(workspace, record('a', '标题'), '初稿');
    const pending = deferred<DocumentRecord>();
    apiState.updateDocument.mockImplementation(() => pending.promise);
    const state = workspace.useStore.getState;

    state().markDirty();
    const saving = state().saveDocument();
    expect(state().saveState).toBe('saving');

    state().changeTitle('保存中改的标题');
    pending.resolve(record('a', '标题', 2));
    expect(await saving).toBe(true);

    expect(state().saveState).toBe('dirty');
    expect(state().saveQueued).toBe(true);
    expect(state().activeDocument?.title).toBe('保存中改的标题');
    expect(state().activeDocument?.version).toBe(2);
    expect(state().hydratedDocument?.data.title).toBe('标题');
    void state().saveDocument();
  });

  test('空标题落为「无标题文档」', async () => {
    const { workspace } = setup();
    openDocument(workspace, record('a', '原标题'));
    const state = workspace.useStore.getState;
    apiState.updateDocument.mockImplementation(async (_id, payload) => ({
      ...record('a', payload.title, 2),
    }));

    state().changeTitle('   ');
    await state().saveDocument();
    expect(apiState.updateDocument.mock.calls[0][1].title).toBe('无标题文档');
    expect(state().editorTitle).toBe('无标题文档');
    expect(state().saveState).toBe('saved');
  });

  test('409 进入冲突态，401 标记未登录', async () => {
    const { workspace, markUnauthenticated } = setup();
    openDocument(workspace, record('a', '标题'));
    const state = workspace.useStore.getState;

    apiState.updateDocument.mockImplementation(async () => {
      throw new StoreApiError('conflict', 409);
    });
    state().markDirty();
    expect(await state().saveDocument()).toBe(false);
    expect(state().saveState).toBe('conflict');

    apiState.updateDocument.mockImplementation(async () => {
      throw new StoreApiError('unauthorized', 401);
    });
    expect(await state().saveDocument()).toBe(false);
    expect(markUnauthenticated).toHaveBeenCalledTimes(1);
  });
});

describe('切换文档', () => {
  test('切换前先保存当前文档', async () => {
    const { workspace, navigate } = setup();
    openDocument(workspace, record('a', '甲'));
    const state = workspace.useStore.getState;
    apiState.updateDocument.mockImplementation(async () => record('a', '甲', 2));
    apiState.getDocument.mockImplementation(async () => record('b', '乙'));

    state().changeTitle('甲改');
    await state().selectDocument(id('b'));

    expect(apiState.updateDocument).toHaveBeenCalledTimes(1);
    expect(apiState.getDocument).toHaveBeenCalledTimes(1);
    expect(state().activeId).toBe(id('b'));
    expect(state().activeDocument?.title).toBe('乙');
    expect(state().editorTitle).toBe('乙');
    expect(state().pendingContent?.docId).toBe(id('b'));
    expect(state().selectingDocument).toBe(false);
    expect(navigate).toHaveBeenCalledWith(
      { pathname: `/docs/${id('b')}`, search: '' },
      { replace: true },
    );
  });

  test('上一篇文档的迟到响应被忽略', async () => {
    const { workspace } = setup();
    openDocument(workspace, record('a', '甲'));
    const state = workspace.useStore.getState;
    const slow = deferred<DocumentRecord>();
    let calls = 0;
    apiState.getDocument.mockImplementation(() => {
      calls += 1;
      return calls === 1 ? slow.promise : Promise.resolve(record('b', '乙'));
    });

    const first = state().selectDocument(id('c'));
    await state().selectDocument(id('b'));
    slow.resolve(record('c', '迟到的丙'));
    await first;

    expect(state().activeDocument?.id).toBe(id('b'));
    expect(state().activeDocument?.title).toBe('乙');
  });

  test('悬停预取完成后点击复用同一个文档请求', async () => {
    const { workspace } = setup();
    openDocument(workspace, record('a', '甲'));
    const state = workspace.useStore.getState;
    const pending = deferred<DocumentRecord>();
    apiState.getDocument.mockImplementation(() => pending.promise);

    state().prefetchDocument(id('b'));
    expect(apiState.getDocument).toHaveBeenCalledTimes(1);

    const selecting = state().selectDocument(id('b'));
    pending.resolve(record('b', '乙'));
    await selecting;

    expect(apiState.getDocument).toHaveBeenCalledTimes(1);
    expect(state().activeDocument?.title).toBe('乙');
  });

  test('离开文档行时取消预取，随后点击会重新请求', async () => {
    const { workspace } = setup();
    openDocument(workspace, record('a', '甲'));
    const state = workspace.useStore.getState;
    const cancelled = deferred<DocumentRecord>();
    apiState.getDocument
      .mockImplementationOnce(() => cancelled.promise)
      .mockImplementationOnce(async () => record('b', '乙'));

    state().prefetchDocument(id('b'));
    state().cancelDocumentPrefetch(id('b'));
    await state().selectDocument(id('b'));

    expect(apiState.getDocument).toHaveBeenCalledTimes(2);
    expect(state().activeDocument?.title).toBe('乙');
  });

  test('加载失败时清空当前文档并提示', async () => {
    const { workspace, feedback } = setup();
    openDocument(workspace, record('a', '甲'));
    const state = workspace.useStore.getState;
    apiState.getDocument.mockImplementation(async () => {
      throw new Error('网络异常');
    });

    await state().selectDocument(id('b'));
    expect(state().activeId).toBeNull();
    expect(state().activeDocument).toBeNull();
    expect(feedback.message.error).toHaveBeenCalledWith('网络异常');
  });
});

describe('导入与副本', () => {
  test('导入后直接使用接口返回的记录，不再请求文档', async () => {
    const { workspace, navigate, feedback } = setup();
    openDocument(workspace, record('a', '甲'));
    const imported = record('b', '导入的文档');
    const input: DocumentImportInput = {
      title: '导入的文档',
      content: {},
      contentHtml: '',
      contentText: '',
    };
    apiState.importDocument.mockImplementation(async () => imported);

    await workspace.useStore.getState().importDocument(input);

    expect(apiState.getDocument).not.toHaveBeenCalled();
    expect(apiState.importDocument).toHaveBeenCalledWith({ ...input, parentId: null });
    const state = workspace.useStore.getState();
    expect(state.activeId).toBe(id('b'));
    expect(state.activeDocument).toBe(imported);
    expect(state.pendingContent).toEqual({ docId: id('b'), content: imported.content });
    expect(state.documents[0].id).toBe(id('b'));
    expect(state.documentModes[id('b')]).toBe('edit');
    expect(navigate).toHaveBeenCalledWith(
      { pathname: `/docs/${id('b')}`, search: '' },
      { replace: true },
    );
    expect(feedback.message.success).toHaveBeenCalledWith('文档已导入');
  });

  test('副本打开后处于编辑模式', async () => {
    const { workspace, navigate } = setup();
    openDocument(workspace, record('a', '甲'));
    const duplicate = record('b', '甲（副本）');
    apiState.duplicateDocument.mockImplementation(async () => duplicate);

    await workspace.useStore.getState().duplicateDocument();

    expect(apiState.duplicateDocument).toHaveBeenCalledWith(id('a'));
    const state = workspace.useStore.getState();
    expect(state.activeDocument).toBe(duplicate);
    expect(state.createdDocumentId).toBe(id('b'));
    expect(navigate).toHaveBeenCalledWith(
      {
        pathname: `/docs/${id('b')}`,
        search: '',
      },
      { replace: true },
    );
  });
});

describe('重命名', () => {
  test('重命名当前有未保存内容的文档时先保存并使用最新版本', async () => {
    const { workspace, feedback } = setup();
    openDocument(workspace, record('a', '原标题'));
    const { useStore } = workspace;
    const state = () => useStore.getState();
    state().changeTitle('已保存标题');
    const calls: Array<{ version: number; title?: string }> = [];
    apiState.updateDocument.mockImplementation(async (_id, payload) => {
      calls.push({ version: payload.version, title: payload.title });
      if (calls.length === 1) return record('a', '已保存标题', 2);
      return record('a', '重命名标题', 3);
    });

    await state().renameDocument(state().activeDocument!, '重命名标题');

    expect(calls).toEqual([
      { version: 1, title: '已保存标题' },
      { version: 2, title: '重命名标题' },
    ]);
    expect(state().activeDocument?.title).toBe('重命名标题');
    expect(state().activeDocument?.version).toBe(3);
    expect(state().editorTitle).toBe('重命名标题');
    expect(feedback.message.success).toHaveBeenCalledWith('已重命名');
  });
});

describe('编辑模式', () => {
  test('完成编辑后清掉新建标记，不再自动回到编辑模式', async () => {
    const { workspace } = setup();
    const document = record('a', '甲');
    openDocument(workspace, document);
    workspace.useStore.setState({
      createdDocumentId: document.id,
      documentModes: { [document.id]: 'edit' },
    });
    const state = workspace.useStore.getState;

    await state().finishEditing();

    expect(state().createdDocumentId).toBeNull();
    expect(state().documentModes[document.id]).toBeUndefined();
  });
});

describe('搜索', () => {
  test('输入后延迟 240ms 才更新地址，清空时移除关键字', async () => {
    const { workspace, navigate } = setup();
    const state = workspace.useStore.getState;

    state().changeSearch('关键词');
    expect(state().searchDraft).toBe('关键词');
    expect(navigate).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(navigate).toHaveBeenCalledWith(
      { pathname: '/docs', search: `?q=${encodeURIComponent('关键词')}` },
      { replace: true },
    );
    expect(state().listLoading).toBe(true);

    workspace.runtime.route.searchQuery = '关键词';
    state().changeSearch('');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(navigate).toHaveBeenLastCalledWith({ pathname: '/docs', search: '' }, { replace: true });
  });

  test('搜索结果中新建文档后不会被清空搜索的延迟导航带回空文档', async () => {
    const { workspace, navigate } = setup();
    workspace.runtime.route.searchQuery = '关键词';
    workspace.runtime.route.searchParams = new URLSearchParams('q=关键词');
    apiState.createDocument.mockResolvedValue(record('a', '无标题文档'));

    await workspace.useStore.getState().createDocument();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(
      { pathname: `/docs/${id('a')}`, search: '' },
      { replace: true },
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
describe('删除文档', () => {
  test('删除子文档后立即从文档树移除并同步父节点计数', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const parent = summary('a', '父文档', { childCount: 1 });
    const child = summary('b', '子文档', { parentId: id('a'), childCount: 0 });
    useStore.setState({
      documents: [parent],
      documentChildren: { [id('a')]: [child] },
      expandedDocumentIds: new Set([id('a')]),
    });
    const spy = spyOn(api, 'deleteDocument').mockResolvedValue({ ok: true, id: id('b') } as never);
    try {
      await useStore.getState().deleteDocument({ id: id('b') });
      const state = useStore.getState();
      expect(state.documentChildren[id('a')]).toEqual([]);
      expect(state.documents[0]?.childCount).toBe(0);
      expect(state.expandedDocumentIds.has(id('a'))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  test('applyLoaderData 用服务端空子节点覆盖旧缓存', () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    useStore.setState({
      documents: [summary('a', '父文档')],
      documentChildren: { [id('a')]: [summary('b', '已删除子文档', { parentId: id('a') })] },
    });
    useStore.getState().applyLoaderData({
      activeId: id('a'),
      document: null,
      documentChildren: { [id('a')]: [] },
      documents: [summary('a', '父文档')],
      error: null,
      nextCursor: null,
      unauthorized: false,
      user: null,
      view: 'documents',
    });
    expect(useStore.getState().documentChildren[id('a')]).toEqual([]);
  });
});

describe('文档列表排序（产品语义）', () => {
  test('新建文档按服务端 manual 顺序插入：不越过置顶/收藏文档', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    useStore.setState({
      documents: [
        summary('a', '置顶文档', { pinned: true, sortOrder: 1024 }),
        summary('b', '收藏文档', { favorite: true, sortOrder: 1024 }),
        summary('c', '普通旧文档', { sortOrder: 1024 }),
      ],
    });
    const spy = spyOn(api, 'createDocument').mockResolvedValue(record('d', '无标题文档', 1));
    // 服务端新建返回 sortOrder 最小值
    (
      api.createDocument as unknown as { mockResolvedValue: (v: unknown) => void }
    ).mockResolvedValue({
      ...record('d', '无标题文档', 1),
      sortOrder: 0,
    });
    try {
      await useStore.getState().createDocument();
      const titles = useStore.getState().documents.map((doc) => doc.title);
      expect(titles).toEqual(['置顶文档', '收藏文档', '无标题文档', '普通旧文档']);
    } finally {
      spy.mockRestore();
    }
  });

  test('收藏/置顶后列表立即按 manual 分组重排，不需要刷新', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    useStore.setState({
      documents: [
        summary('a', '置顶', { pinned: true, sortOrder: 1024 }),
        summary('b', '普通一', { sortOrder: 1024 }),
        summary('c', '普通二', { sortOrder: 2048 }),
      ],
    });
    const spy = spyOn(api, 'setDocumentPinned').mockResolvedValue({
      ...record('c', '普通二'),
      pinned: true,
      sortOrder: 2048,
    });
    try {
      await useStore.getState().togglePinned({ id: id('c'), pinned: false });
      const titles = useStore.getState().documents.map((doc) => doc.title);
      // 置顶分组内按 sortOrder ASC：a(1024) 在 c(2048) 前
      expect(titles).toEqual(['置顶', '普通二', '普通一']);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('删除父文档级联清理', () => {
  test('删除父文档后后代文档与子节点缓存一起移除', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const parent = summary('a', '父文档', { childCount: 1 });
    const child = summary('b', '子文档', { parentId: id('a') });
    useStore.setState({
      documents: [parent, summary('c', '其他文档')],
      documentChildren: { [id('a')]: [child] },
      expandedDocumentIds: new Set([id('a')]),
    });
    const spy = spyOn(api, 'deleteDocument').mockResolvedValue({
      ok: true,
      id: id('a'),
      deletedIds: [id('a'), id('b')],
    } as never);
    try {
      await useStore.getState().deleteDocument({ id: id('a') });
      const state = useStore.getState();
      expect(state.documents.map((doc) => doc.id)).toEqual([id('c')]);
      expect(state.documentChildren[id('a')]).toBeUndefined();
      expect(state.expandedDocumentIds.has(id('a'))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('移动文档顺序', () => {
  test('移动子文档到根列表后按 manual 比较器立即插入到准确位置（不 append 末尾）', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const parent = summary('a', '父文档', { sortOrder: 1024 });
    const child = summary('b', '子文档', { parentId: id('a'), sortOrder: 512 });
    useStore.setState({
      documents: [
        parent,
        summary('c', '普通一', { sortOrder: 1024 }),
        summary('d', '普通二', { sortOrder: 2048 }),
      ],
      documentChildren: { [id('a')]: [child] },
    });
    const spy = spyOn(api, 'moveDocument').mockResolvedValue({
      ...record('b', '子文档'),
      parentId: null,
      sortOrder: 512,
    });
    const workspaceSpy = spyOn(api, 'getWorkspace').mockImplementation(unexpected);
    try {
      await useStore.getState().moveDocument({ id: id('b') }, null);
      const titles = useStore.getState().documents.map((doc) => doc.title);
      // sortOrder 512 应在 1024 之前，而不是 append 到最后
      // 同 sortOrder=1024 的并列项按 updatedAt DESC、id DESC，父文档 a 排在普通一 c 之后
      expect(titles).toEqual(['子文档', '普通一', '父文档', '普通二']);
      expect(useStore.getState().documentChildren[id('a')]).toEqual([]);
      expect(workspaceSpy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      workspaceSpy.mockRestore();
    }
  });

  test('服务端重排同级位置时同步权威 sortOrder，后续本地排序不漂移', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    useStore.setState({
      documents: [
        summary('a', '文档 A', { sortOrder: 1 }),
        summary('b', '文档 B', { sortOrder: 1 + Number.EPSILON }),
        summary('c', '文档 C', { sortOrder: 3 }),
      ],
    });
    const updated = { ...record('c', '文档 C'), sortOrder: 1536 };
    const spy = spyOn(api, 'reorderDocument').mockResolvedValue({
      ...updated,
      sortOrderUpdates: [
        { id: id('a'), sortOrder: 1024 },
        { id: id('c'), sortOrder: 1536 },
        { id: id('b'), sortOrder: 2048 },
      ],
    });
    try {
      await useStore.getState().reorderDocument({ id: id('c') }, summary('b', '文档 B'), 'before');
      expect(
        useStore.getState().documents.map((document) => [document.id, document.sortOrder]),
      ).toEqual([
        [id('a'), 1024],
        [id('c'), 1536],
        [id('b'), 2048],
      ]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('子文档新建与副本', () => {
  test('在父文档下新建子文档时只进入 children 缓存，不污染顶层 documents 列表', async () => {
    const { workspace, navigate } = setup();
    const { useStore } = workspace;
    const parent = summary('a', '父文档', { childCount: 1 });
    const existingChild = summary('b', '已有子文档', { parentId: id('a') });
    useStore.setState({
      documents: [parent],
      documentChildren: { [id('a')]: [existingChild] },
      expandedDocumentIds: new Set([id('a')]),
    });
    const created = { ...record('c', '无标题文档'), parentId: id('a'), sortOrder: 0 };
    const spy = spyOn(api, 'createDocument').mockResolvedValue(created);

    try {
      await useStore.getState().createDocument(parent);

      const state = useStore.getState();
      expect(state.documents.map((document) => document.id)).toEqual([id('a')]);
      expect(state.documents[0]?.childCount).toBe(2);
      expect(state.documentChildren[id('a')]?.map((document) => document.id)).toEqual([
        id('c'),
        id('b'),
      ]);
      expect(state.activeDocument?.id).toBe(id('c'));
      expect(state.expandedDocumentIds.has(id('a'))).toBe(true);
      expect(navigate).toHaveBeenCalledWith(
        { pathname: `/docs/${id('c')}`, search: '' },
        { replace: true },
      );
    } finally {
      spy.mockRestore();
    }
  });

  test('为子文档创建副本后副本仍在同一父节点下，父节点计数与 children 缓存同步', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const parent = summary('a', '父文档', { childCount: 1 });
    const child = summary('b', '子文档', { parentId: id('a') });
    const duplicate = {
      ...record('c', '子文档 副本'),
      parentId: id('a'),
      sortOrder: 0,
    };
    const spy = spyOn(api, 'duplicateDocument').mockResolvedValue(duplicate);
    useStore.setState({
      activeId: id('b'),
      activeDocument: { ...record('b', '子文档'), parentId: id('a') },
      hydratedDocument: { id: id('b'), data: { ...record('b', '子文档'), parentId: id('a') } },
      documents: [parent],
      documentChildren: { [id('a')]: [child] },
      expandedDocumentIds: new Set([id('a')]),
    });

    try {
      await useStore.getState().duplicateDocument();

      const state = useStore.getState();
      expect(spy).toHaveBeenCalledWith(id('b'));
      expect(state.documents.map((document) => document.id)).toEqual([id('a')]);
      expect(state.documents[0]?.childCount).toBe(2);
      expect(state.documentChildren[id('a')]?.map((document) => document.id)).toEqual([
        id('c'),
        id('b'),
      ]);
      expect(state.activeDocument?.id).toBe(id('c'));
      expect(state.documentModes[id('c')]).toBe('edit');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('展开子文档缓存', () => {
  test('打开文档不会把未加载子节点写成已加载的空数组', () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const active = { ...record('a', '父文档'), childCount: 1 };
    useStore.setState({
      activeId: id('a'),
      activeDocument: null,
      hydratedDocument: null,
      documents: [summary('a', '父文档', { childCount: 1 })],
      documentChildren: {},
    });

    useStore.getState().applyDocument(active);

    expect(useStore.getState().documentChildren[id('a')]).toBeUndefined();
  });

  test('直接打开多层子文档时自动展开文档父链并补齐兄弟缓存', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const root = summary('a', '根文档', { childCount: 1 });
    const middle = { ...record('b', '父文档'), parentId: id('a') };
    const active = { ...record('c', '当前子文档'), parentId: id('b') };
    const middleSummary = summary('b', '父文档', { parentId: id('a') });
    const activeSummary = summary('c', '当前子文档', { parentId: id('b') });
    useStore.setState({
      activeId: id('c'),
      activeDocument: null,
      hydratedDocument: null,
      documents: [root],
      documentChildren: {},
    });
    apiState.getDocument.mockResolvedValue(middle);
    const treeSpy = spyOn(api, 'listDocumentTree').mockResolvedValue({
      items: [middleSummary, activeSummary],
    });
    try {
      useStore.getState().applyDocument(active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(apiState.getDocument).toHaveBeenCalledWith(id('b'));
      expect(treeSpy).toHaveBeenCalledTimes(1);
      expect(treeSpy).toHaveBeenCalledWith(id('a'));
      expect([...useStore.getState().expandedDocumentIds].sort()).toEqual(
        [id('a'), id('b')].sort(),
      );
      expect(useStore.getState().documentChildren[id('a')]?.map((item) => item.id)).toEqual([
        id('b'),
      ]);
      expect(useStore.getState().documentChildren[id('b')]?.map((item) => item.id)).toEqual([
        id('c'),
      ]);
    } finally {
      treeSpy.mockRestore();
    }
  });

  test('documentChildren 已有缓存时立即展开，不请求 /tree', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const child = summary('b', '子文档', { parentId: id('a') });
    useStore.setState({ documentChildren: { [id('a')]: [child] } });
    const treeSpy = spyOn(api, 'listDocumentTree').mockImplementation(unexpected);
    try {
      await useStore.getState().toggleDocumentExpanded(id('a'));
      expect(useStore.getState().expandedDocumentIds.has(id('a'))).toBe(true);
      expect(treeSpy).not.toHaveBeenCalled();
    } finally {
      treeSpy.mockRestore();
    }
  });

  test('未缓存的父文档正常请求 /tree 并缓存', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    useStore.setState({ documents: [summary('a', '父文档', { childCount: 1 })] });
    const child = summary('b', '子文档', { parentId: id('a') });
    const treeSpy = spyOn(api, 'listDocumentTree').mockResolvedValue({ items: [child] });
    try {
      await useStore.getState().toggleDocumentExpanded(id('a'));
      expect(treeSpy).toHaveBeenCalledWith(id('a'));
      expect(useStore.getState().documentChildren[id('a')]).toEqual([child]);
      expect(useStore.getState().expandedDocumentIds.has(id('a'))).toBe(true);
    } finally {
      treeSpy.mockRestore();
    }
  });

  test('未缓存的父文档先立即展开，加载失败时回滚展开状态', async () => {
    const { workspace, feedback } = setup();
    const { useStore } = workspace;
    useStore.setState({ documents: [summary('a', '父文档', { childCount: 1 })] });
    const pending = deferred<{ items: DocumentSummary[] }>();
    const treeSpy = spyOn(api, 'listDocumentTree').mockImplementation(() => pending.promise);
    try {
      const toggling = useStore.getState().toggleDocumentExpanded(id('a'));
      expect(useStore.getState().expandedDocumentIds.has(id('a'))).toBe(true);
      pending.reject(new Error('加载失败'));
      await toggling;
      expect(useStore.getState().expandedDocumentIds.has(id('a'))).toBe(false);
      expect(feedback.message.error).toHaveBeenCalledWith('加载失败');
    } finally {
      treeSpy.mockRestore();
    }
  });

  test('同一父节点并发加载子树时复用进行中的请求', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const child = summary('b', '子文档', { parentId: id('a') });
    const pending = deferred<{ items: DocumentSummary[] }>();
    const treeSpy = spyOn(api, 'listDocumentTree').mockImplementation(() => pending.promise);
    try {
      const first = useStore.getState().loadDocumentChildren(id('a'));
      const second = useStore.getState().loadDocumentChildren(id('a'));
      expect(treeSpy).toHaveBeenCalledTimes(1);
      pending.resolve({ items: [child] });
      await Promise.all([first, second]);
      expect(useStore.getState().documentChildren[id('a')]).toEqual([child]);
    } finally {
      treeSpy.mockRestore();
    }
  });

  test('子树加载期间移出节点时，旧响应不会把节点写回原父级', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const parent = summary('a', '父文档', { childCount: 1 });
    const child = summary('b', '子文档', { parentId: id('a') });
    useStore.setState({
      documents: [parent],
      documentChildren: { [id('a')]: [child] },
    });
    const pending = deferred<{ items: DocumentSummary[] }>();
    const treeSpy = spyOn(api, 'listDocumentTree').mockImplementation(() => pending.promise);
    const moveSpy = spyOn(api, 'moveDocument').mockResolvedValue({
      ...record('b', '子文档'),
      parentId: null,
    });
    try {
      const loading = useStore.getState().loadDocumentChildren(id('a'));
      await useStore.getState().moveDocument({ id: id('b') }, null);
      pending.resolve({ items: [child] });
      await loading;
      expect(useStore.getState().documentChildren[id('a')]).toEqual([]);
      expect(useStore.getState().documents.map((document) => document.id)).toContain(id('b'));
    } finally {
      treeSpy.mockRestore();
      moveSpy.mockRestore();
    }
  });

  test('移入尚未加载的父级时丢弃旧请求并重新拉取完整子树', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    useStore.setState({
      documents: [
        summary('a', '父文档'),
        summary('b', '待移动文档'),
        summary('c', '已有子文档', { parentId: id('a') }),
      ],
    });
    const stale = deferred<{ items: DocumentSummary[] }>();
    const fresh = deferred<{ items: DocumentSummary[] }>();
    let calls = 0;
    const treeSpy = spyOn(api, 'listDocumentTree').mockImplementation(() => {
      calls += 1;
      return calls === 1 ? stale.promise : fresh.promise;
    });
    const moveSpy = spyOn(api, 'moveDocument').mockResolvedValue({
      ...record('b', '待移动文档'),
      parentId: id('a'),
    });
    try {
      const first = useStore.getState().loadDocumentChildren(id('a'));
      await useStore.getState().moveDocument({ id: id('b') }, id('a'));
      expect(treeSpy).toHaveBeenCalledTimes(2);
      stale.resolve({ items: [summary('c', '已有子文档', { parentId: id('a') })] });
      fresh.resolve({
        items: [
          summary('b', '待移动文档', { parentId: id('a') }),
          summary('c', '已有子文档', { parentId: id('a') }),
        ],
      });
      await first;
      await Promise.resolve();
      expect(useStore.getState().documentChildren[id('a')]?.map((document) => document.id)).toEqual(
        [id('b'), id('c')],
      );
    } finally {
      treeSpy.mockRestore();
      moveSpy.mockRestore();
    }
  });

  test('子树加载期间更新摘要时仍补齐兄弟节点，且不回滚较新的标题', async () => {
    const { workspace } = setup();
    const { useStore } = workspace;
    const parent = summary('a', '父文档', { childCount: 2 });
    const child = summary('b', '旧标题', { parentId: id('a') });
    const sibling = summary('c', '兄弟文档', { parentId: id('a') });
    useStore.setState({
      documents: [parent],
      documentChildren: { [id('a')]: [child] },
    });
    const pending = deferred<{ items: DocumentSummary[] }>();
    const treeSpy = spyOn(api, 'listDocumentTree').mockImplementation(() => pending.promise);
    apiState.updateDocument.mockResolvedValue({
      ...record('b', '新标题', 2),
      parentId: id('a'),
    });
    try {
      const loading = useStore.getState().loadDocumentChildren(id('a'));
      await useStore.getState().renameDocument(child, '新标题');
      expect(useStore.getState().documentChildren[id('a')]?.[0]).toMatchObject({
        title: '新标题',
        version: 2,
      });
      pending.resolve({ items: [child, sibling] });
      await loading;
      const children = useStore.getState().documentChildren[id('a')];
      expect(children?.map((document) => document.id)).toEqual([id('b'), id('c')]);
      expect(children?.[0]).toMatchObject({ title: '新标题', version: 2 });
    } finally {
      treeSpy.mockRestore();
      apiState.updateDocument.mockImplementation(unexpected);
    }
  });
});

describe('当前文档缓存', () => {
  test('修改标题后 hydratedDocument 同步更新，避免切换视图回滚标题', () => {
    const { workspace } = setup();
    const document = record('a', '原标题');
    openDocument(workspace, document);

    workspace.useStore.getState().changeTitle('新标题');

    expect(workspace.useStore.getState().hydratedDocument?.data.title).toBe('新标题');
  });
});
