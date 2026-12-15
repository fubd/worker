import type { DocumentImportInput } from '@/shared/types';

export interface DocumentTemplate {
  id: string;
  name: string;
  description: string;
  input: DocumentImportInput;
}

const text = (value: string) => ({ type: 'text', text: value });
const heading = (value: string) => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [text(value)],
});
const paragraph = (value: string) => ({ type: 'paragraph', content: [text(value)] });
const list = (items: string[]) => ({
  type: 'bulletList',
  content: items.map((item) => ({
    type: 'listItem',
    content: [paragraph(item)],
  })),
});

function template(
  id: string,
  name: string,
  description: string,
  title: string,
  content: Record<string, unknown>,
  html: string,
  textValue: string,
): DocumentTemplate {
  return {
    id,
    name,
    description,
    input: {
      title,
      content,
      contentHtml: html,
      contentText: textValue,
      folderId: null,
    },
  };
}

export const DOCUMENT_TEMPLATES: DocumentTemplate[] = [
  template(
    'meeting-notes',
    '会议纪要',
    '记录议题、结论和待办事项',
    '会议纪要',
    {
      type: 'doc',
      content: [
        heading('会议议题'),
        paragraph('写下这次会议要讨论的问题。'),
        heading('结论'),
        paragraph('记录已经达成的共识。'),
        heading('待办事项'),
        list(['负责人 · 截止时间 · 事项']),
      ],
    },
    '<h2>会议议题</h2><p>写下这次会议要讨论的问题。</p><h2>结论</h2><p>记录已经达成的共识。</p><h2>待办事项</h2><ul><li><p>负责人 · 截止时间 · 事项</p></li></ul>',
    '会议议题\n写下这次会议要讨论的问题。\n结论\n记录已经达成的共识。\n待办事项\n负责人 · 截止时间 · 事项',
  ),
  template(
    'project-plan',
    '项目计划',
    '梳理目标、里程碑和风险',
    '项目计划',
    {
      type: 'doc',
      content: [
        heading('目标'),
        paragraph('用一句话说明项目要解决的问题。'),
        heading('里程碑'),
        list(['阶段一 · 目标与验收标准']),
        heading('风险与依赖'),
        paragraph('列出需要提前确认的事项。'),
      ],
    },
    '<h2>目标</h2><p>用一句话说明项目要解决的问题。</p><h2>里程碑</h2><ul><li><p>阶段一 · 目标与验收标准</p></li></ul><h2>风险与依赖</h2><p>列出需要提前确认的事项。</p>',
    '目标\n用一句话说明项目要解决的问题。\n里程碑\n阶段一 · 目标与验收标准\n风险与依赖\n列出需要提前确认的事项。',
  ),
  template(
    'reading-notes',
    '读书笔记',
    '摘录、理解和行动',
    '读书笔记',
    {
      type: 'doc',
      content: [
        heading('书籍信息'),
        paragraph('书名 / 作者 / 阅读时间'),
        heading('核心摘录'),
        paragraph('记下触动你的句子。'),
        heading('我的理解'),
        paragraph('用自己的话复述关键观点。'),
        heading('下一步行动'),
        paragraph('读完这本书后准备做什么？'),
      ],
    },
    '<h2>书籍信息</h2><p>书名 / 作者 / 阅读时间</p><h2>核心摘录</h2><p>记下触动你的句子。</p><h2>我的理解</h2><p>用自己的话复述关键观点。</p><h2>下一步行动</h2><p>读完这本书后准备做什么？</p>',
    '书籍信息\n书名 / 作者 / 阅读时间\n核心摘录\n记下触动你的句子。\n我的理解\n用自己的话复述关键观点。\n下一步行动\n读完这本书后准备做什么？',
  ),
];
