import test from 'node:test';
import assert from 'node:assert/strict';

import { tokens } from '../src/tokens.js';
import { folio } from '../src/theme.js';
import { estimateTextWidth, chipLabel, arrow } from '../src/svg.js';
import { rectsIntersect, segmentIntersectsRect, checkOcclusion } from '../src/layout.js';
import { renderConceptMap, assertConceptMap } from '../src/figures/concept-map.js';
import { renderCausalChain } from '../src/figures/causal-chain.js';
import { renderScene } from '../src/figures/scene.js';
import { renderIP, IP_POSES } from '../src/ip.js';
import { splitChapters } from '../src/ingest.js';
import { mergeGlossary } from '../src/pipeline/stages.js';
import { buildMarkdownBundle } from '../src/markdown.js';
import { scopeBookCss } from '../src/folio-layout.js';
import { normalizeFigure } from '../src/pipeline/normalize.js';
import { renderTimeline } from '../src/figures/timeline.js';
import { renderFlow } from '../src/figures/flow.js';
import { renderCompare } from '../src/figures/compare.js';
import { renderQuantity } from '../src/figures/quantity.js';
import { renderMindMap } from '../src/figures/mind-map.js';
import { figureQualityIssues, figureVarietyWarnings, lintFigure } from '../src/pipeline/validate.js';
import { renderArchitecture } from '../src/figures/architecture.js';
import { renderSequence } from '../src/figures/sequence.js';
import { renderStateMachine } from '../src/figures/state-machine.js';
import { renderTree } from '../src/figures/tree.js';
import { researchTopic, planTopicOutline } from '../src/pipeline/stages.js';
import { composeDocument, docFromPages } from '../src/pipeline/document.js';
import { renderWebDoc } from '../src/webdoc.js';
import { renderTrajectory } from '../src/trajectory.js';
import { renderReport } from '../src/report.js';
import { sanitizeSvg, sanitizeJobVisuals } from '../src/sanitize.js';
import { relaxFigure } from '../src/layout.js';
import { reviewFigureVisual } from '../src/pipeline/stages.js';
import { createModel } from '../src/llm.js';
import { buildXhsPlan } from '../src/xhs.js';
import { normalizeTrajectory, planTrajectory } from '../src/pipeline/stages.js';
import { checkTrajectory } from '../src/trajectory-check.js';

test('设计令牌与 folio 对齐', () => {
  assert.equal(tokens.ink, folio.ink);
  assert.equal(tokens.paper, folio.surface);
  assert.equal(tokens.accent, folio.accent);
  assert.equal(tokens.highlight, folio.accentSoft);
});

test('中文按一个字宽估算', () => {
  assert.equal(estimateTextWidth('稀缺', 14), 28);
});

test('标签带纸色底片且包围盒可用', () => {
  const { svg, box } = chipLabel(100, 50, '机会成本', { fontSize: 12 });
  assert.match(svg, /<rect/);
  assert.ok(box.w > 24);
  assert.equal(box.h, 20);
});

test('矩形相交检测', () => {
  assert.ok(rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }));
  assert.ok(!rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 20, w: 5, h: 5 }));
});

test('线段穿过文字会被抓到', () => {
  const seg = { x1: 0, y1: 5, x2: 100, y2: 5 };
  const rect = { x: 40, y: 0, w: 20, h: 10 };
  assert.ok(segmentIntersectsRect(seg, rect));
  const issues = checkOcclusion({ texts: [rect], segments: [seg] });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].kind, 'line-text');
});

test('带底片的标签不算遮挡', () => {
  const seg = { x1: 0, y1: 5, x2: 100, y2: 5 };
  const rect = { x: 40, y: 0, w: 20, h: 10, cover: true };
  assert.equal(checkOcclusion({ texts: [rect], segments: [seg] }).length, 0);
});

test('概念地图输出 SVG 与包围盒', () => {
  const out = renderConceptMap({
    nodes: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }],
    edges: [{ from: 'a', to: 'b', label: '导致' }],
  });
  assert.match(out.svg, /<svg/);
  assert.equal(out.boxes.nodes.length, 2);
  assert.ok(out.boxes.texts.length >= 1);
});

test('长标签会撑宽画布', () => {
  const small = renderConceptMap({
    nodes: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }],
    edges: [{ from: 'a', to: 'b' }],
  });
  const big = renderConceptMap({
    nodes: [{ id: 'a', label: '一个非常长的概念名称' }, { id: 'b', label: '乙' }],
    edges: [{ from: 'a', to: 'b' }],
  });
  assert.ok(big.width > small.width);
});

test('因果链节点全部渲染', () => {
  const out = renderCausalChain({
    nodes: [
      { id: 'a', label: '甲' },
      { id: 'b', label: '乙' },
      { id: 'c', label: '丙' },
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c', emphasis: true, note: '关键' },
    ],
  });
  assert.equal(out.boxes.nodes.length, 3);
  assert.match(out.svg, new RegExp(tokens.accent));
});

test('场景插图输出多面板', () => {
  const out = renderScene({
    panels: [
      { parts: [{ part: 'person', at: [50, 150] }] },
      { parts: [{ part: 'cart', at: [50, 150] }] },
    ],
  });
  assert.match(out.svg, /<svg/);
  assert.ok(out.height > 220);
});

test('五种 IP 姿态都能渲染', () => {
  for (const pose of IP_POSES) {
    const svg = renderIP(pose, 100);
    assert.match(svg, /viewBox="0 0 130 150"/);
  }
});

test('箭头包含头部线段', () => {
  const svg = arrow(0, 0, 50, 0);
  assert.match(svg, /<path/);
  assert.match(svg, /stroke-linecap="round"/);
});

test('新增零件都能渲染', async () => {
  const { renderPart, PART_NAMES } = await import('../src/parts.js');
  for (const name of ['sofa', 'door', 'house', 'tree', 'table', 'scale', 'gear', 'bubble', 'clock', 'coins']) {
    assert.ok(PART_NAMES.includes(name), `缺少零件 ${name}`);
    const out = renderPart(name, 100, 150, { text: '你好' });
    assert.match(out.svg, /</);
    assert.ok(out.box.w > 0 && out.box.h > 0);
  }
});

test('全身 IP 有腿和鞋', async () => {
  const { renderIPFull } = await import('../src/ip.js');
  const svg = renderIPFull(180);
  assert.match(svg, /viewBox="0 0 160 210"/);
  assert.match(svg, /stroke="#4A453C"/);
});

test('图型规格校验', async () => {
  const { assertShape } = await import('../src/pipeline/schema.js');
  assert.equal(assertShape('figure', { type: 'concept-map' }).type, 'concept-map');
  assert.throws(() => assertShape('figure', { type: 'pie-chart' }), /未知图型/);
  assert.throws(
    () =>
      assertShape('understanding', {
        concepts: [],
        relations: [],
        argument: {},
        difficulties: [],
      }),
    /非空/,
  );
});

test('前端脚本没有语法错误', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(src));
});

test('图规格能自动补 type', async () => {
  const { normalizeFigure } = await import('../src/pipeline/normalize.js');
  const a = normalizeFigure({
    nodes: [{ id: 'a', label: '稀缺' }, { id: 'b', label: '选择' }],
    edges: [{ source: 'a', target: 'b', label: '导致' }],
  });
  assert.equal(a.type, 'concept-map');
  assert.equal(a.edges[0].from, 'a');

  const b = normalizeFigure({
    figure: { type: 'flow', steps: [{ label: '第一步' }, { label: '第二步' }] },
  });
  assert.equal(b.type, 'flow');
  assert.equal(b.steps.length, 2);

  assert.equal(normalizeFigure({ foo: 1 }), null);
  assert.equal(normalizeFigure({ nodes: [{ id: 'a', label: '甲' }], edges: [] }), null);
  assert.equal(normalizeFigure({ type: 'pie-chart' }), null);
});

test('图和文字对不上会被拦下', async () => {
  const { lintFigure } = await import('../src/pipeline/validate.js');
  const fig = {
    type: 'scene',
    panels: [{ parts: [{ part: 'scale', left: '欲望', right: '能力' }] }],
  };
  const block = { claim: '欲望远大于能力，焦虑高', prose: [] };
  assert.ok(lintFigure(fig, block).length > 0);
  fig.panels[0].parts[0].tilt = -0.5;
  assert.equal(lintFigure(fig, block).length, 0);
});

test('流水线产物能组成一本书', async () => {
  const { composeBook } = await import('../src/pipeline/compose.js');
  const understanding = {
    concepts: [
      { name: '稀缺', definition: '资源有限' },
      { name: '选择', definition: '必须放弃' },
    ],
    relations: [{ from: '稀缺', to: '选择', kind: '导致' }],
    argument: { claim: '经济学研究选择', steps: ['资源有限', '必须选择'] },
    difficulties: [],
  };
  const script = {
    blocks: [
      {
        title: '有限所以选',
        claim: '资源有限，所以必须选择。',
        prose: ['正文'],
        visual: '概念地图',
        recap: '有限，所以必须选。',
        voice: '是这样吗？',
      },
    ],
  };
  const figures = [
    {
      type: 'concept-map',
      nodes: [{ id: 'a', label: '稀缺' }, { id: 'b', label: '选择' }],
      edges: [{ from: 'a', to: 'b', label: '导致' }],
    },
  ];
  const out = composeBook({ title: '测试', understanding, script, figures, depth: '通勤' });
  assert.equal(out.pages[0].type, 'cover');
  assert.ok(out.pages.some((p) => p.type === 'principle' || p.type === 'plate'));
  assert.equal(out.pages.at(-1).type, 'summary');
});


test('章节标题带缩进和全角空格也能切分', () => {
  const body = '这是正文。'.repeat(100);
  const text = `前言\n\n    第一章　大脑——一切问题的起源\n${body}\n\n  第二章　潜意识\n${body}`;
  const chapters = splitChapters(text);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].title, '第一章　大脑——一切问题的起源');
  assert.ok(chapters[1].text.startsWith('这是正文'));
});

test('术语表跨章合并时保留旧说法', () => {
  const merged = mergeGlossary(
    [{ term: '理智脑', meaning: '旧定义' }],
    [
      { term: '理智脑', meaning: '新定义，不应覆盖' },
      { term: '潜意识', meaning: '新词' },
    ],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].meaning, '旧定义');
  assert.equal(merged[1].term, '潜意识');
});

test('导出 Markdown：frontmatter、正文和图片相对路径', async () => {
  const job = {
    title: '第一章 测试',
    created: 1700000000000,
    understanding: { argument: { claim: '一句话主张', steps: ['第一步'] } },
    script: {
      blocks: [
        {
          title: '观点一',
          claim: '主张一',
          prose: ['正文段落'],
          definition: '定义一',
          examples: ['例子一'],
          question: '问题一',
          recap: '记住一',
        },
      ],
    },
    figures: [
      {
        type: 'compare',
        title: '左右对比',
        caption: '看图说话',
        left: { title: '左', items: ['甲'], tone: 'info' },
        right: { title: '右', items: ['乙'], tone: 'info' },
      },
    ],
  };
  const out = await buildMarkdownBundle({
    book: { title: '测试书', created: 1700000000000 },
    chapters: [{ title: '第一章 测试', job }],
    rasterize: async () => Buffer.from('png'),
    now: 1700000001000,
  });
  const book = out.markdowns.find((m) => m.name === 'book.md').content;
  const chapter = out.markdowns.find((m) => m.name === 'chapters/01.md').content;
  assert.match(book, /^---\ntitle: "测试书"/);
  assert.match(book, /abstract: "一句话主张"/);
  assert.match(book, /## 第一章 测试/);
  assert.match(chapter, /series: "测试书"/);
  assert.match(chapter, /seriesOrder: 1/);
  assert.match(book, /\!\[左右对比\]\(images\/ch01-f01\.png\)/);
  assert.match(chapter, /\!\[左右对比\]\(\.\.\/images\/ch01-f01\.png\)/);
  assert.match(chapter, /\*\*定义\*\*：定义一/);
  assert.equal(out.files.length, 1);
  assert.equal(out.usedPng, true);
});

test('场景顶层动作会包成 panels', () => {
  const fig = normalizeFigure({
    type: 'scene',
    caption: '推着任务赶工',
    actor: { part: 'person', pose: 'push', label: '我' },
    action: 'push',
    object: { part: 'cart', label: '一堆任务' },
    extra: [{ part: 'clock', label: '截止日' }],
    setting: 'indoor',
  });
  assert.equal(fig.type, 'scene');
  assert.equal(fig.panels.length, 1);
  assert.equal(fig.panels[0].action, 'push');
  assert.equal(fig.panels[0].actor.pose, 'push');
  assert.equal(fig.panels[0].object.label, '一堆任务');
  assert.equal(fig.panels[0].setting, 'indoor');
});

test('场景 panels 里的动作字段不会被 parts 模式吃掉', () => {
  const fig = normalizeFigure({
    type: 'scene',
    panels: [
      {
        actor: { part: 'person', label: '同事' },
        partner: { part: 'person', label: '我' },
        dialogue: [{ who: 'actor', text: '先发旧版？' }],
        action: 'face',
        caption: '两个人讨论',
      },
    ],
  });
  assert.equal(fig.panels[0].action, 'face');
  assert.equal(fig.panels[0].partner.label, '我');
  assert.equal(fig.panels[0].dialogue[0].text, '先发旧版？');
});

test('时间线两端的长标签不会被画布裁掉', () => {
  const out = renderTimeline({
    events: [
      { at: '0 毫秒', label: '意识启动：心跳呼吸' },
      { at: '几十毫秒', label: '潜意识已处理完' },
      { at: '数百毫秒', label: '意识才慢慢察觉' },
      { at: '之后', label: '意识难进入潜意识' },
      { at: '同时', label: '潜意识轻易左右意识' },
    ],
  });
  for (const box of out.boxes.texts) {
    assert.ok(box.x >= 0, `left overflow: ${JSON.stringify(box)}`);
    assert.ok(box.x + box.w <= out.width + 0.01, `right overflow: ${JSON.stringify(box)}`);
  }
});

test('同一对节点的两条关系线不会重合', () => {
  const spec = {
    nodes: [
      { id: 'db', label: '数据库' },
      { id: 'batch', label: '批处理' },
    ],
    edges: [
      { from: 'db', to: 'batch', label: '导出离线数据' },
      { from: 'batch', to: 'db', label: '回写统计' },
    ],
  };
  const out = renderConceptMap(spec);
  const controls = [...out.svg.matchAll(/Q([\d.-]+),([\d.-]+)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
  ]);
  assert.equal(controls.length, 2);
  const dist = Math.hypot(controls[0][0] - controls[1][0], controls[0][1] - controls[1][1]);
  assert.ok(dist > 20, `两条线太近：${dist}`);
  assert.deepEqual(assertConceptMap(spec).issues, []);
});

test('Folio 布局版 CSS 被限制在 .book-embed 内', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/print.css', import.meta.url), 'utf8');
  const scoped = scopeBookCss(css);
  assert.match(scoped, /\.book-embed\s*\{/);
  assert.match(scoped, /\.book-embed \.page/);
  assert.doesNotMatch(scoped, /(^|\n)html,\s*body\s*\{/);
  assert.doesNotMatch(scoped, /@font-face/);
});

test('图规格保留视觉增强字段', () => {
  const spec = normalizeFigure({
    type: 'concept-map',
    variant: 'hub',
    focus: '选择',
    takeaway: '有限资源下的选择才有代价',
    annotations: [{ at: '选择', text: '这是核心', icon: 'target' }],
    nodes: [{ id: 'a', label: '稀缺' }, { id: 'b', label: '选择' }],
    edges: [{ from: 'a', to: 'b', label: '导致' }],
  });
  assert.equal(spec.variant, 'hub');
  assert.equal(spec.focus, '选择');
  assert.equal(spec.annotations.length, 1);
  assert.equal(spec.annotations[0].icon, 'target');
  assert.match(spec.takeaway, /选择/);
});

test('注释和 takeaway 会追加到图下方', () => {
  const base = renderConceptMap({
    nodes: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }],
    edges: [{ from: 'a', to: 'b', label: '导致' }],
  });
  const rich = renderConceptMap({
    variant: 'hub',
    focus: '乙',
    nodes: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }, { id: 'c', label: '丙' }],
    edges: [{ from: 'a', to: 'b', label: '导致' }, { from: 'b', to: 'c', label: '产生' }],
    annotations: [{ at: '乙', text: '这里是重点' }],
    takeaway: '记住这一条',
  });
  assert.ok(rich.height > base.height);
  assert.match(rich.svg, /记住/);
  assert.match(rich.svg, /这里是重点/);
  assert.deepEqual(checkOcclusion(rich.boxes), []);
});

test('新构图变体都能渲染且无遮挡', () => {
  const cases = [
    renderFlow({ variant: 'pipeline', steps: [{ label: '一' }, { label: '二' }, { label: '三' }] }),
    renderCompare({
      variant: 'scale',
      left: { title: '得到', items: ['轻松'], tone: 'highlight' },
      right: { title: '付出', items: ['代价'], tone: 'info' },
    }),
    renderTimeline({ variant: 'vertical', events: [{ at: '1', label: '一' }, { at: '2', label: '二' }] }),
    renderQuantity({ variant: 'line', bars: [{ at: '1', value: 3 }, { at: '2', value: 2 }] }),
    renderMindMap({ variant: 'radial', root: '权衡', branches: [{ label: '成本', children: ['时间'] }, { label: '收益', children: ['成长'] }] }),
  ];
  for (const out of cases) {
    assert.ok(out.width > 0 && out.height > 0);
    assert.ok(out.svg.startsWith('<svg'));
    assert.deepEqual(checkOcclusion(out.boxes), []);
  }
});

test('rich 图的密度检查和图型重复提示', () => {
  assert.ok(figureQualityIssues({ density: 'rich' }).length >= 2);
  assert.deepEqual(figureQualityIssues({ density: 'standard' }), []);
  const warnings = figureVarietyWarnings([
    { type: 'flow' }, { type: 'flow' }, { type: 'flow' },
  ]);
  assert.ok(warnings.some((w) => w.includes('连续')));
});

test('技术图型：架构、时序、状态机、树都能渲染', () => {
  const cases = [
    renderArchitecture({
      nodes: [
        { id: 'ui', label: '界面', group: '入口' },
        { id: 'scheduler', label: '调度器', group: '调度' },
        { id: 'reconciler', label: '协调器', group: '渲染' },
      ],
      edges: [{ from: 'ui', to: 'scheduler', label: '更新' }, { from: 'scheduler', to: 'reconciler', label: '工作' }],
    }),
    renderSequence({
      actors: [{ id: 'a', label: '界面' }, { id: 'b', label: '调度器' }],
      messages: [{ from: 'a', to: 'b', label: 'setState' }],
    }),
    renderStateMachine({
      variant: 'cycle',
      states: [{ id: 'a', label: 'Idle' }, { id: 'b', label: 'Render' }, { id: 'c', label: 'Commit' }],
      transitions: [{ from: 'a', to: 'b', label: 'update' }, { from: 'b', to: 'c', label: 'complete' }],
    }),
    renderTree({ root: { label: 'Root', children: [{ label: 'App', children: [{ label: 'List' }] }] } }),
  ];
  for (const out of cases) {
    assert.ok(out.width > 0 && out.height > 0);
    assert.ok(out.svg.startsWith('<svg'));
    assert.deepEqual(checkOcclusion(out.boxes), []);
  }
});

test('主题模式：知识简报能生成视觉提纲', async () => {
  const brief = {
    title: 'React Fiber',
    thesis: 'Fiber 让渲染可中断',
    summary: '一个测试简报',
    concepts: [{ name: 'Fiber', definition: '工作单元', why: '可中断' }],
    events: [{ at: 'render', label: '协调' }],
    relations: [{ from: 'Fiber', to: 'render', kind: '参与', note: '' }],
    processes: [],
    comparisons: [],
    numbers: [],
    misconceptions: [],
    sources: [],
    uncertain: [],
  };
  const outline = {
    title: '图解 React Fiber',
    sections: [
      { title: '为什么需要 Fiber', claim: '旧渲染不可中断', prose: ['测试'], visual: '画问题', figureType: 'architecture', annotations: [{ text: '核心' }] },
      { title: '工作循环', claim: 'Fiber 把工作拆小', prose: ['测试'], visual: '画循环', figureType: 'state-machine' },
    ],
  };
  const model = {
    name: 'fake',
    async complete({ stage }) {
      return JSON.stringify(stage === 'topic-research' ? brief : outline);
    },
  };
  const cleanBrief = await researchTopic(model, { topic: 'React Fiber' });
  const cleanOutline = await planTopicOutline(model, { topic: 'React Fiber', brief: cleanBrief, sectionCount: 2 });
  assert.equal(cleanBrief.concepts[0].name, 'Fiber');
  assert.equal(cleanOutline.sections.length, 2);
  assert.equal(cleanOutline.sections[0].figureType, 'architecture');
});

test('网页长文没有 page 概念，输出 section 流', () => {
  const doc = composeDocument({
    title: '测试长文',
    understanding: {
      concepts: [{ name: '甲' }, { name: '乙' }],
      relations: [{ from: '甲', to: '乙', kind: '导致' }],
      argument: { claim: '从甲到乙', steps: ['甲', '乙'] },
    },
    script: {
      blocks: [
        { title: '第一节', claim: '甲导致乙', prose: ['正文。'], visual: '画关系', recap: '记住甲' },
        { title: '第二节', claim: '乙反过来影响甲', prose: ['正文。'], visual: '画回路', recap: '记住乙' },
      ],
    },
    figures: [],
  });
  const html = renderWebDoc(doc);
  assert.equal(doc.sections.length, 2);
  assert.match(html, /class="doc-section/);
  assert.match(html, /webdoc\.css/);
  assert.doesNotMatch(html, /class="page/);
  assert.doesNotMatch(html, /class="folio"/);
});

test('旧内容页可以迁移成长文节', () => {
  const doc = docFromPages(
    { title: '旧书', description: '旧内容' },
    [
      { type: 'cover', title: '旧书', subtitle: '副标题' },
      { type: 'open', kicker: '开篇', title: '开场', lead: '先看', body: ['正文'] },
      { type: 'study', title: '观点', lead: '主张', define: '定义', example: ['例子'], think: '问题' },
      { type: 'summary', title: '收束', lead: '结束', remember: '记住' },
    ],
  );
  assert.equal(doc.sections.length, 2);
  assert.equal(doc.sections[1].think, '问题');
  assert.equal(doc.closing.remember, '记住');
});

test('长图轨迹包含主线、站点和主题色，没有 page', () => {
  const stops = Array.from({ length: 6 }, (_, i) => ({
    date: String(1084 + i * 5),
    place: '某地',
    title: `第 ${i + 1} 站`,
    detail: '一个具体的变化。',
    number: i === 2 ? '约 2.8 公里' : '',
    quote: i === 4 ? '一句原话' : '',
    body: i === 1 ? ['补一段背景。'] : [],
    facts: i === 1 ? [{ label: '地点', value: '某地' }] : [],
    works: i === 1 ? [{ title: '《作品》', year: '1100', note: '相关' }] : [],
    aside: i === 1 ? '一句旁注。' : '',
    excerpt: i === 0 ? { kind: 'poem', title: '《诗》', by: '某人', lines: ['第一行。', '第二行。'] } : null,
    kind: i === 2 ? 'number' : 'station',
    icon: 'clock',
  }));
  const html = renderTrajectory({
    title: '测试长图',
    subtitle: '一条主线',
    intro: '两句话说明为什么值得看。',
    range: '1084—1155',
    theme: 'indigo',
    highlights: [{ value: '71 年', label: '一生' }],
    chapters: [{ before: 2, label: '第二章', range: '1100', note: '本章说明', quote: '一句题记', quoteBy: '出处' }],
    figures: [
      { after: 1, type: 'route', title: '路线', points: [{ name: '甲', x: 20, y: 20 }, { name: '乙', x: 60, y: 50 }, { name: '丙', x: 30, y: 70 }] },
      { after: 1, type: 'split', title: '两棵树', left: { label: 'A', items: ['a'] }, right: { label: 'B', items: ['b'] } },
      { after: 1, type: 'sequence', title: '顺序', steps: [{ label: '一' }, { label: '二' }] },
      { after: 1, type: 'relations', title: '关系', nodes: [{ name: '甲', x: 20, y: 20 }, { name: '乙', x: 60, y: 60 }], edges: [{ from: '甲', to: '乙', label: '认识' }] },
      { after: 1, type: 'works', title: '作品', items: [{ year: '1100', title: '甲', certainty: 'disputed' }, { year: '1101', title: '乙', certainty: 'exact' }] },
    ],
    stops,
    closing: { title: '最后', text: '走完了' },
    epilogue: { title: '后记', paragraphs: ['之后发生了什么。'], points: [{ label: '存词', text: '约 50 首' }], quote: '一句结尾。', quoteBy: '出处' },
    sources: [{ title: '来源' }],
    uncertain: ['待核实'],
  });
  assert.match(html, /data-tone="indigo"/);
  assert.match(html, /route-map/);
  assert.match(html, /traj-stop/);
  assert.match(html, /约 2.8 公里/);
  assert.match(html, /traj-number is-long/);
  assert.match(html, /一句原话/);
  assert.match(html, /traj-body/);
  assert.match(html, /traj-facts/);
  assert.match(html, /traj-works/);
  assert.match(html, /traj-aside/);
  assert.match(html, /traj-era/);
  assert.match(html, /traj-era-quote/);
  assert.match(html, /traj-intro/);
  assert.match(html, /traj-highlights/);
  assert.match(html, /traj-poem/);
  assert.match(html, /traj-figure/);
  assert.match(html, /traj-route/);
  assert.match(html, /traj-split/);
  assert.match(html, /traj-steps/);
  assert.match(html, /traj-relations/);
  assert.match(html, /traj-works-line/);
  assert.match(html, /traj-epilogue/);
  assert.match(html, /traj-epi-points/);
  assert.doesNotMatch(html, /class="page/);
});

test('轨迹正文、速览和章节会被保留', () => {
  const raw = {
    title: '测试',
    intro: '一段导语。',
    highlights: [{ value: '71 年', label: '一生' }],
    chapters: [{ before: 99, label: '第三章', range: '03', note: '说明', quote: '题记', quoteBy: '出处' }],
    figures: [
      { after: 99, type: 'route', title: '路线', points: [{ name: '甲', x: 20, y: 20 }, { name: '乙', x: 50, y: 50 }, { name: '丙', x: 80, y: 80 }] },
      { after: 1, type: 'split', title: '两棵树', left: { label: 'A', items: ['a'] }, right: { label: 'B', items: ['b'] } },
      { after: 1, type: 'relations', title: '关系', nodes: [{ name: '甲', x: 20, y: 20 }, { name: '乙', x: 60, y: 60 }], edges: [{ from: '甲', to: '乙', label: '认识' }] },
      { after: 1, type: 'works', title: '作品', items: [{ year: '1100', title: '甲', certainty: 'disputed' }, { year: '1101', title: '乙', certainty: 'exact' }] },
    ],
    stops: Array.from({ length: 5 }, (_, i) => ({
      title: `第 ${i + 1} 站`,
      detail: '一个细节。',
      body: ['一段正文。', '第二段。'],
      facts: [{ label: '地点', value: '某地' }],
      works: [{ title: '《作品》', year: '1100', note: '相关' }],
      excerpt: { kind: 'poem', title: '《诗》', by: '某人', lines: ['第一行。', '第二行。'] },
      aside: '一句旁注。',
    })),
    epilogue: { title: '后记', paragraphs: ['之后发生了什么。'], points: [{ label: '存词', text: '约 50 首' }], quote: '一句结尾。' },
  };
  const t = normalizeTrajectory(raw, {});
  assert.equal(t.stops.length, 5);
  assert.deepEqual(t.stops[0].body, ['一段正文。', '第二段。']);
  assert.equal(t.stops[0].facts[0].label, '地点');
  assert.equal(t.stops[0].works[0].title, '《作品》');
  assert.equal(t.stops[0].aside, '一句旁注。');
  assert.equal(t.stops[0].excerpt.lines[0], '第一行。');
  assert.equal(t.intro, '一段导语。');
  assert.equal(t.highlights[0].value, '71 年');
  assert.equal(t.chapters[0].before, 5);
  assert.equal(t.chapters[0].quote, '题记');
  assert.equal(t.figures.length, 4);
  assert.equal(t.figures[0].after, 5);
  assert.equal(t.figures[0].type, 'route');
  assert.equal(t.figures[0].points.length, 3);
  assert.deepEqual(t.figures[1].left.items.map((i) => i.label), ['a']);
  assert.equal(t.figures[2].type, 'relations');
  assert.equal(t.figures[2].nodes[0].name, '甲');
  assert.equal(t.figures[3].type, 'works');
  assert.equal(t.figures[3].items[0].certainty, 'disputed');
  assert.equal(t.epilogue.title, '后记');
  assert.equal(t.epilogue.paragraphs[0], '之后发生了什么。');
  assert.equal(t.epilogue.points[0].label, '存词');
});


test('轨迹自检能发现年龄与年份不一致', () => {
  const result = checkTrajectory({
    range: '1084—1155',
    stops: [
      { date: '1084', title: '出生' },
      { date: '1155', title: '去世', number: '60 岁' },
    ],
  });
  assert.equal(result.ok, false);
  assert.match(result.issues[0].message, /60 岁/);
});

test('轨迹生成会先出骨架，再分批补正文', async () => {
  let calls = 0;
  const stops = Array.from({ length: 6 }, (_, i) => ({
    date: String(1080 + i),
    place: '某地',
    title: `第 ${i + 1} 站`,
    detail: '一个细节。',
    kind: 'station',
  }));
  const model = {
    async complete({ system, prompt }) {
      calls += 1;
      if (system.includes('策划编辑')) {
        return JSON.stringify({
          title: '测试轨迹',
          range: '1080—1085',
          theme: 'jade',
          stops,
          closing: { title: '收束', text: '结束' },
        });
      }
      const indexes = [...prompt.matchAll(/"index"\s*:\s*(\d+)/g)].map((m) => Number(m[1]));
      return JSON.stringify({
        stops: indexes.map((index) => ({
          index,
          body: [`第 ${index} 站的正文。`],
          facts: [{ label: '地点', value: '某地' }],
        })),
      });
    },
  };
  const out = await planTrajectory(model, { topic: '测试', brief: {}, stopCount: 6, theme: 'jade' });
  assert.equal(out.stops.length, 6);
  assert.equal(out.stops[0].body[0], '第 1 站的正文。');
  assert.equal(out.stops[5].facts[0].label, '地点');
  assert.equal(calls, 3);
});


test('轨迹不再硬性截断到 16 站', () => {
  const stops = Array.from({ length: 20 }, (_, i) => ({
    date: String(1000 + i),
    title: `第 ${i + 1} 站`,
    detail: '一个具体细节。',
  }));
  const t = normalizeTrajectory({ title: '长轨迹', range: '1000—1019', stops }, {});
  assert.equal(t.stops.length, 20);
});


test('路线点重合时会自动摊开，不叠在一起', () => {
  const stops = Array.from({ length: 5 }, (_, i) => ({
    date: String(700 + i), title: `第 ${i + 1} 站`, detail: '细节。',
  }));
  const html = renderTrajectory({
    title: '测试',
    stops,
    figures: [{
      after: 1,
      type: 'route',
      title: '路线',
      points: Array.from({ length: 7 }, (_, i) => ({ name: `点${i + 1}`, x: 50, y: 50 })),
    }],
  });
  const xs = [...html.matchAll(/<circle cx="([\d.]+)" cy="[\d.]+" r="5.5"/g)].map((m) => m[1]);
  assert.ok(xs.length >= 7);
  assert.ok(new Set(xs).size > 1);
});


function xhsTrajectory(stopCount, chapterCount = 3) {
  return {
    title: '测试：一条线',
    subtitle: '副标题',
    intro: '导语。',
    range: '700—770',
    theme: 'terracotta',
    highlights: [{ value: '700—770', label: '生卒' }],
    stops: Array.from({ length: stopCount }, (_, i) => ({
      date: String(700 + i),
      place: `地点${i + 1}`,
      title: `第 ${i + 1} 站`,
      detail: '一个具体细节。',
      number: i === 2 ? '约十年' : '',
      quote: i === 4 ? '一句原话。' : '',
    })),
    chapters: Array.from({ length: chapterCount }, (_, i) => ({
      before: Math.round((i * stopCount) / chapterCount) + 1,
      label: `第 ${i + 1} 章`,
      range: '700—710',
      note: '章节说明。',
    })),
    closing: { title: '收束', text: '一句总结。' },
    sources: [{ title: '来源' }],
  };
}

test('小红书卡组最多 18 张，封面、路线、收束齐全', () => {
  const plan = buildXhsPlan(xhsTrajectory(20), 18);
  assert.equal(plan.cards.length, 18);
  assert.equal(plan.cards[0].kind, 'cover');
  assert.equal(plan.cards[1].kind, 'route');
  assert.equal(plan.cards.at(-1).kind, 'closing');
  assert.ok(plan.cards.some((c) => c.kind === 'chapter'));
  assert.ok(plan.cards.filter((c) => c.kind === 'stop').length >= 10);
  assert.deepEqual(plan.cards.map((c) => c.no), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.ok(plan.routePoints.length <= 6);
});

test('站数装得下时不删站，章节让位给站点', () => {
  const plan = buildXhsPlan(xhsTrajectory(15), 18);
  assert.equal(plan.cards.length, 18);
  assert.equal(plan.cards.filter((c) => c.kind === 'stop').length, 15);
  assert.equal(plan.cards.filter((c) => c.kind === 'chapter').length, 0);
});

test('站数少时不硬凑 18 张', () => {
  const plan = buildXhsPlan(xhsTrajectory(5), 18);
  assert.ok(plan.cards.length < 18);
  assert.equal(plan.cards.filter((c) => c.kind === 'stop').length, 5);
  assert.ok(plan.cards.some((c) => c.kind === 'closing'));
});

test('卡组张数可以调小，仍然保留首尾站', () => {
  const plan = buildXhsPlan(xhsTrajectory(20), 9);
  assert.ok(plan.cards.length <= 9);
  const stops = plan.cards.filter((c) => c.kind === 'stop');
  assert.equal(stops[0].index, 0);
  assert.equal(stops.at(-1).index, 19);
});


test('人物轨迹会丢掉代码摘录', () => {
  const stops = Array.from({ length: 5 }, (_, i) => ({
    date: String(700 + i),
    place: `地点${i + 1}`,
    title: `第 ${i + 1} 站`,
    detail: '一个细节。',
    excerpt: { kind: 'code', title: '示意', lines: ['function f() {}'] },
  }));
  const t = normalizeTrajectory({ genre: 'person', title: '人物', stops }, {});
  assert.equal(t.genre, 'person');
  assert.equal(t.stops.filter((s) => s.excerpt).length, 0);
});

test('没写 genre 时按人物处理，不显示代码', () => {
  const stops = Array.from({ length: 5 }, (_, i) => ({
    date: String(700 + i), title: `第 ${i + 1} 站`, detail: '一个细节。',
    excerpt: { kind: 'code', title: '示意', lines: ['const a = 1;'] },
  }));
  const t = normalizeTrajectory({ title: '未标注', stops }, {});
  assert.equal(t.genre, 'person');
  assert.equal(t.stops.filter((s) => s.excerpt).length, 0);
});

test('技术机制轨迹保留代码摘录', () => {
  const stops = Array.from({ length: 5 }, (_, i) => ({
    date: `阶段 ${i + 1}`, title: `第 ${i + 1} 站`, detail: '一个细节。',
    excerpt: { kind: 'code', title: '示意', lines: ['GET / HTTP/2'] },
  }));
  const t = normalizeTrajectory({ genre: 'concept', title: '协议', stops }, {});
  assert.equal(t.genre, 'concept');
  assert.equal(t.stops.filter((s) => s.excerpt?.kind === 'code').length, 5);
});

test('页面渲染兜底：人物轨迹不输出代码块', () => {
  const stops = Array.from({ length: 5 }, (_, i) => ({
    date: String(700 + i), title: `第 ${i + 1} 站`, detail: '一个细节。',
  }));
  stops[0].excerpt = { kind: 'code', title: '示意', lines: ['int main() {}'] };
  const html = renderTrajectory({ genre: 'person', title: '人物', stops });
  assert.ok(!html.includes('traj-code'));
  assert.ok(!html.includes('int main'));
});

test('SVG 净化：去掉脚本、事件属性与危险 URI，保留 foreignObject', () => {
  const dirty = '<svg onload="alert(1)"><script>alert(2)</script>'
    + '<a href="javascript:evil()">x</a>'
    + '<foreignObject><div onclick="bad()">ok</div></foreignObject></svg>';
  const clean = sanitizeSvg(dirty);
  assert.ok(!/onload/i.test(clean));
  assert.ok(!/onclick/i.test(clean));
  assert.ok(!/<script/i.test(clean));
  assert.ok(!/javascript:/i.test(clean));
  assert.ok(/foreignObject/.test(clean));
});

test('任务视觉数据净化能就地清洗 figures/trajectory 的 svg', () => {
  const job = {
    figures: [{ type: 'infographic', svg: '<svg onload="x"><g/></svg>' }],
    trajectory: { figures: [{ svg: '<svg><script>y</script></svg>' }] },
  };
  assert.equal(sanitizeJobVisuals(job), true);
  assert.ok(!/onload/.test(job.figures[0].svg));
  assert.ok(!/<script/.test(job.trajectory.figures[0].svg));
  assert.equal(sanitizeJobVisuals(job), false);
});

test('tokens 不缺 lineStrong，渲染不再输出 stroke="undefined"', () => {
  assert.ok(tokens.lineStrong, 'tokens.lineStrong 应存在');
  const out = renderTimeline({ items: [{ label: '甲' }, { label: '乙' }] });
  assert.ok(!out.svg.includes('undefined'));
});

test('relaxFigure：分级自救且不改动原对象', () => {
  const mk = () => ({
    type: 'concept-map',
    nodes: Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, label: `非常非常非常长的标签${i}` })),
    edges: [{ from: 'n0', to: 'n11', emphasis: true, label: '关键传导路径' }],
  });
  const original = mk();
  const frozen = JSON.stringify(original);
  const a1 = relaxFigure(original, 1);
  assert.ok(a1 && a1 !== original);
  assert.ok(a1.nodes.every((n) => n.label.length <= 9), 'attempt1 应截短超长标签');
  assert.equal(a1.edges[0].label.length, 4, '边注截到 4 字');
  assert.equal(JSON.stringify(original), frozen, '不能改原对象');
  const a2 = relaxFigure(a1, 2);
  assert.equal(a2.nodes.length, 10, 'attempt2 裁到 10 个节点');
  assert.ok(a2.nodes.some((n) => n.id === 'n0') && a2.nodes.some((n) => n.id === 'n11'), '首尾与 emphasis 端点必须保留');
  assert.equal(relaxFigure(a2, 3), null, 'attempt>=3 返回 null');
  const small = { type: 'flow', steps: [{ label: '短' }, { label: '也短' }] };
  assert.equal(relaxFigure(small, 1), null, '无可放宽内容返回 null');
});

test('normalizeFigure：venn/swimlane/nested 归一化与拦截', () => {
  assert.equal(normalizeFigure({ type: 'venn', sets: [{ label: '甲' }] }), null, 'venn 少于 2 组要拦');
  const venn = normalizeFigure({
    type: 'venn',
    sets: [{ label: '甲', items: ['a', 'b'] }, { label: '乙', items: ['c'] }],
    overlaps: [{ between: [0, 1, 5], label: '交集' }, { between: [0], label: '无效' }],
  });
  assert.equal(venn.overlaps.length, 1, 'between 少于 2 个有效下标的交集要过滤');
  assert.deepEqual(venn.overlaps[0].between, [0, 1], '越界下标要剔除');
  assert.equal(normalizeFigure({ type: 'swimlane', lanes: [
    { label: 'A', steps: [{ text: '1' }] }, { label: 'B', steps: [{ text: '2' }] },
    { label: 'C', steps: [{ text: '3' }] }, { label: 'D', steps: [{ text: '4' }] },
    { label: 'E', steps: [{ text: '5' }] }] }), null, 'swimlane 超过 4 道要拦');
  assert.equal(normalizeFigure({ type: 'nested', layers: [{ label: '外' }, { label: '中' }] }), null, 'nested 少于 3 层要拦');
  const nested = normalizeFigure({ type: 'nested', layers: [
    { label: '外层' }, { label: '中层' }, { label: '核心', note: '重点' }] });
  assert.equal(nested.layers.length, 3);
});

test('lintFigure：新图型硬规则', () => {
  const block = { claim: '主张', visual: '任务' };
  assert.ok(lintFigure({ type: 'nested', layers: [{ label: '外' }, { label: '中' }, { label: '内' }] }, block).length > 0, 'nested 缺 focus 要报');
  assert.deepEqual(lintFigure({ type: 'nested', layers: [{ label: '外' }, { label: '中' }, { label: '内' }], focus: '内' }, block), []);
  assert.ok(lintFigure({ type: 'swimlane', lanes: [
    { label: 'A', steps: Array.from({ length: 13 }, (_, i) => ({ text: `步${i}` })) },
    { label: 'B', steps: [{ text: 'x' }] }] }, block).length > 0, 'swimlane 超 12 步要报');
});

test('reviewFigureVisual：审稿输出坏掉时不冤枉图', async () => {
  const broken = { complete: async () => '抱歉我看不了这张图' };
  assert.deepEqual(await reviewFigureVisual(broken, { claim: 'x' }, 'data:image/png;base64,AAA'), { ok: true, issues: [] });
  const rejecter = { complete: async () => '{"ok":false,"issues":["右上角文字重叠","重点不突出"]}' };
  const v = await reviewFigureVisual(rejecter, { claim: 'x' }, 'data:image/png;base64,AAA');
  assert.equal(v.ok, false);
  assert.equal(v.issues.length, 2);
});

test('llm：截断自动加大预算重试、取消即时中断', async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url, opts) => {
      calls.push(JSON.parse(opts.body));
      const budget = calls.length;
      const truncated = calls.length === 1;
      return {
        ok: true,
        text: async () => JSON.stringify({
          stop_reason: truncated ? 'max_tokens' : 'end_turn',
          content: [{ type: 'text', text: truncated ? '半截' : '完整结果' }],
          usage: { input_tokens: 10, output_tokens: budget * 100 },
        }),
      };
    };
    const model = createModel({ protocol: 'anthropic', baseUrl: 'http://x', apiKey: 'k', model: 'm' });
    assert.equal(await model.complete({ system: 's', prompt: 'p' }), '完整结果');
    assert.equal(calls.length, 2, '截断后应重试一次');
    assert.equal(calls[1].max_tokens, 16384, '重试预算翻倍');
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(model.complete({ system: 's', prompt: 'p', signal: ac.signal }), /已取消/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('精读报告：standard 与 brief 两种模式都渲染，含结构与来源', () => {
  const doc = composeDocument({
    title: '视频报告',
    understanding: { argument: { claim: '核心结论', steps: ['一', '二'] } },
    script: { blocks: [
      { title: '第一节', claim: '主张一', prose: ['正文一'], recap: '记住一' },
      { title: '第二节', claim: '主张二', prose: ['正文二'] },
    ] },
    figures: [null, null],
  });
  const std = renderReport(doc, { mode: 'standard', platformName: 'B站', sourceUrl: 'https://b23.tv/x' });
  assert.ok(std.includes('精读报告'));
  assert.ok(std.includes('第一节') && std.includes('主张一'));
  assert.ok(std.includes('report.css'));
  assert.ok(std.includes('B站'));
  const brief = renderReport(doc, { mode: 'brief' });
  assert.ok(brief.includes('速览报告'));
  assert.ok(brief.includes('rp-brief-list'));
});
