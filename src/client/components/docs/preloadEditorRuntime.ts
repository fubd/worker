let editorRuntimePromise: Promise<unknown> | null = null;

/** 预加载编辑器 runtime chunk（含 tiptap/prosemirror vendor），不挂载编辑器、不改变当前模式。 */
export function preloadDocsEditorRuntime(): void {
  if (typeof window === 'undefined') return;
  editorRuntimePromise ??= import(
    /* webpackChunkName: "document-editor" */ './DocsEditorRuntime'
  ).catch(() => {
    editorRuntimePromise = null;
    return null;
  });
}
