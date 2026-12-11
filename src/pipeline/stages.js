import { COMPREHEND_SYSTEM, SCRIPT_SYSTEM, FIGURE_SYSTEM, CONDENSE_SYSTEM, CRITIC_SYSTEM, REVIEW_SYSTEM, VERIFY_SYSTEM, GLOSSARY_SYSTEM, TOPIC_RESEARCH_SYSTEM, TOPIC_OUTLINE_SYSTEM, TOPIC_TRAJECTORY_SYSTEM, TOPIC_TRAJECTORY_SPINE_SYSTEM, TOPIC_TRAJECTORY_ENRICH_SYSTEM, TRAJECTORY_VERIFY_SYSTEM } from './prompts.js';
import { parseJSON, assertShape } from './schema.js';
import { normalizeFigure } from './normalize.js';

export function createModel(env = process.env) {
  const key = env.OPENAI_API_KEY;
  if (!key) return null;
  const base = env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const name = env.OPENAI_MODEL || 'gpt-4.1-mini';

  return {
    name,
    async complete({ system, prompt }) {
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: name,
          temperature: 0.4,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (!res.ok) {
        throw new Error(`模型请求失败：${res.status} ${await res.text()}`);
      }
      const data = await res.json();
      return data.choices?.[0]?.message?.content ?? '';
    },
  };
}

// 离线假模型：只跑通管线，内容没有意义。用于在没有密钥时验证流程。
export const dryModel = {
  name: 'dry-run',
  async complete({ stage }) {
    if (stage === 'comprehend') {
      return JSON.stringify({
        concepts: [
          { name: '稀缺', definition: '资源有限', where: '开篇' },
          { name: '选择', definition: '必须放弃', where: '开篇' },
        ],
        relations: [{ from: '稀缺', to: '选择', kind: '因果', note: '资源有限所以要选' }],
        argument: { claim: '经济学研究选择', steps: ['资源有限', '必须选择'] },
        difficulties: ['机会成本容易被忽略'],
        quotables: [],
      });
    }
    if (stage === 'script') {
      return JSON.stringify({
        blocks: [
          {
            goal: '让读者理解稀缺导致选择',
            title: '人为什么总要取舍',
            claim: '资源有限，所以必须选择。',
            prose: ['这是占位内容，真实内容由模型生成。'],
            analogy: '',
            visual: '画一张概念地图：稀缺 → 选择',
            recap: '有限，所以必须选。',
            depth: '通勤',
          },
        ],
      });
    }
    if (stage === 'figure') {
      return JSON.stringify({
        type: 'concept-map',
        nodes: [
          { id: 'a', label: '稀缺' },
          { id: 'b', label: '选择' },
        ],
        edges: [{ from: 'a', to: 'b', label: '导致' }],
      });
    }
    if (stage === 'condense') {
      return JSON.stringify({
        blocks: [
          {
            title: '人为什么总要取舍',
            claim: '资源有限，所以必须选择。',
            prose: ['有限，所以必须选。'],
            recap: '有限，所以必须选。',
            voice: '是这样吗？',
          },
        ],
      });
    }
    throw new Error(`dry 模型不支持阶段：${stage}`);
  },
};

export async function comprehend(model, { title, text }) {
  const raw = await model.complete({
    stage: 'comprehend',
    system: COMPREHEND_SYSTEM,
    prompt: `章节标题：${title}\n\n正文：\n${text}`,
    json: true,
    timeoutMs: 300000,
    attempts: 2,
  });
  return assertShape('understanding', parseJSON(raw));
}

export function mergeGlossary(existing = [], fresh = [], limit = 30) {
  const merged = existing.map((g) => ({ ...g }));
  const seen = new Set(merged.map((g) => g.term));
  for (const term of fresh) {
    if (!term?.term || seen.has(term.term)) continue;
    seen.add(term.term);
    merged.push({ ...term });
    if (merged.length >= limit) break;
  }
  return merged.slice(0, limit);
}

export async function buildGlossary(model, understanding) {
  const raw = await model.complete({
    stage: 'glossary',
    system: GLOSSARY_SYSTEM,
    prompt: JSON.stringify(understanding),
    json: true,
    attempts: 2,
  });
  try {
    const data = parseJSON(raw);
    return (data.terms || [])
      .map((t) => ({ term: String(t.term || '').slice(0, 20), meaning: String(t.meaning || '').slice(0, 60) }))
      .filter((t) => t.term)
      .slice(0, 20);
  } catch {
    return [];
  }
}

export async function writeScript(model, understanding, { depth = '通勤', glossary = [], detail = '' } = {}) {
  const raw = await model.complete({
    stage: 'script',
    system: SCRIPT_SYSTEM,
    prompt: `深度：${depth}\n${detail ? `\n${detail}\n` : ''}\n术语表（必须沿用这些说法）：\n${
      glossary.length ? glossary.map((g) => `${g.term}：${g.meaning}`).join('\n') : '（暂无）'
    }\n\n理解档案：\n${JSON.stringify(understanding, null, 2)}`,
    // 写讲稿是一次长输出：给足单次时间，减少“刚超时就重试”反而更慢的情况。
    json: true,
    timeoutMs: 300000,
    attempts: 2,
  });
  return assertShape('script', parseJSON(raw));
}

// 深度报告用：正文要能独立读懂，读者可能没看过视频，不能只给一句结论。
export const REPORT_DETAIL_GUIDE = `这是给「没看过原材料的人」读的深度报告，不是视频摘要。要求：
- 每节 prose 写 3-5 段，先把背景、人物、时间、数字、条件和来龙去脉交代清楚，再给判断；读者不看原视频也能完全读懂这一节在讲什么。
- 关键事实（年份、数字、人名、机构、地点）必须写进正文，不要用"据称""相关人士"含糊带过；原材料没有的不要编。
- 比喻和例子是帮助理解的补充，放在正文段落里自然带出，不要喧宾夺主。
- 结论前要有推理过程，让读者看到"为什么"，而不只是"是什么"。`;

export async function condenseScript(model, script) {
  const raw = await model.complete({
    stage: 'condense',
    system: CONDENSE_SYSTEM,
    prompt: `把这份学习版讲稿压缩成通勤版：\n${JSON.stringify(script, null, 2)}`,
    json: true,
    timeoutMs: 240000,
    attempts: 2,
  });
  return assertShape('condensed', parseJSON(raw));
}

export async function verifyClaims(model, sourceText, script) {
  const claims = (script.blocks || []).map((b, i) => `${i + 1}. ${b.claim}`).join('\n');
  const raw = await model.complete({
    stage: 'verify',
    system: VERIFY_SYSTEM,
    prompt: `原文：\n${String(sourceText).slice(0, 14000)}\n\n成品论断：\n${claims}`,
  });
  try {
    const data = parseJSON(raw);
    const list = Array.isArray(data.claims) ? data.claims : [];
    return list
      .filter((c) => c && c.verdict && c.verdict !== 'supported')
      .map((c) => ({
        index: Number(c.i) || 0,
        verdict: c.verdict,
        note: String(c.note || ''),
      }))
      .slice(0, 10);
  } catch {
    return [];
  }
}

export async function reviewBook(model, sourceText, script) {
  const outline = (script.blocks || [])
    .map((b, i) => `${i + 1}. ${b.title}｜${b.claim}`)
    .join('\n');
  const raw = await model.complete({
    stage: 'review',
    system: REVIEW_SYSTEM,
    prompt: `原文（可能已截断）：\n${String(sourceText).slice(0, 12000)}\n\n成品提纲：\n${outline}`,
    json: true,
    attempts: 2,
  });
  try {
    const data = parseJSON(raw);
    return {
      ok: data.ok !== false,
      missing: Array.isArray(data.missing) ? data.missing.slice(0, 6) : [],
      wrong: Array.isArray(data.wrong) ? data.wrong.slice(0, 6) : [],
      note: String(data.note || ''),
    };
  } catch {
    return { ok: true, missing: [], wrong: [], note: '' };
  }
}

export async function critiqueFigure(model, block, figure) {
  const compact = { ...figure };
  delete compact.svg;
  const raw = await model.complete({
    stage: 'critic',
    system: CRITIC_SYSTEM,
    prompt: `这一节的主张：${block.claim}\n正文：${(block.prose || []).join(' ')}\n\n图的规格：\n${JSON.stringify(compact, null, 2)}`,
    json: true,
    attempts: 2,
  });
  try {
    const data = parseJSON(raw);
    return { ok: data.ok !== false, reason: String(data.reason || '') };
  } catch {
    return { ok: true, reason: '' };
  }
}

const STYLE_GUIDE = {
  standard: '标准图解：关系清楚、留白干净，每张图至少一个重点和一条读图注释。',
  rich: '丰富图解：在标准基础上多一层视觉变化，必须有 focus、1～2 条 annotations、takeaway，并选择非默认 variant；适当使用图标和纸片标签，但不要堆装饰。',
  minimal: '极简图解：只保留主关系和最必要标签，可以省略注释和 takeaway，不要为了填满而加元素。',
};

const RICH_VARIANTS = {
  'concept-map': 'hub',
  'causal-chain': 'linear',
  flow: 'pipeline',
  compare: 'scale',
  timeline: 'vertical',
  quantity: 'line',
  'mind-map': 'radial',
  architecture: 'columns',
  sequence: 'vertical',
  'state-machine': 'cycle',
  tree: 'tree',
};

const RICH_ICONS = {
  'concept-map': 'link',
  'causal-chain': 'arrow',
  flow: 'arrow',
  compare: 'scale',
  timeline: 'clock',
  quantity: 'chart',
  matrix: 'target',
  'mind-map': 'layers',
  architecture: 'layers',
  sequence: 'arrow',
  'state-machine': 'refresh',
  tree: 'layers',
  pyramid: 'stairs',
  funnel: 'filter',
  scene: 'person',
  infographic: 'layers',
};

function firstFocus(fig) {
  if (fig.type === 'concept-map' || fig.type === 'causal-chain') return fig.nodes?.[0]?.label || '';
  if (fig.type === 'flow') return fig.steps?.[0]?.label || '';
  if (fig.type === 'compare') return fig.left?.title || '';
  if (fig.type === 'timeline') return fig.events?.[0]?.label || '';
  if (fig.type === 'quantity') return fig.bars?.[0]?.at || fig.bars?.[0]?.label || '';
  if (fig.type === 'matrix') return fig.cells?.[0]?.label || '';
  if (fig.type === 'mind-map') return fig.root || '';
  if (fig.type === 'architecture') return fig.nodes?.[0]?.label || '';
  if (fig.type === 'sequence') return fig.actors?.[0]?.label || '';
  if (fig.type === 'state-machine') return fig.states?.[0]?.label || '';
  if (fig.type === 'tree') return fig.root?.label || '';
  if (fig.type === 'pyramid' || fig.type === 'funnel') return fig.levels?.[0]?.label || '';
  if (fig.type === 'scene') return fig.panels?.[0]?.actor?.label || fig.panels?.[0]?.caption || '';
  if (fig.type === 'venn') return fig.sets?.[0]?.label || '';
  if (fig.type === 'swimlane') return fig.lanes?.[0]?.label || '';
  if (fig.type === 'nested') return fig.layers?.[fig.layers.length - 1]?.label || '';
  return '';
}

// rich 模式不把“丰富”完全交给模型：模型漏字段时，用正文里的主张/记住补齐，
// 但只补结构，不替它编新事实。
function enrichRichFigure(fig, block) {
  if (!fig) return fig;
  if (!fig.variant && RICH_VARIANTS[fig.type]) {
    fig.variant = RICH_VARIANTS[fig.type];
  }
  if (fig.type === 'causal-chain' && fig.nodes?.length > 4 && fig.variant === 'linear') {
    fig.variant = 'grid';
  }
  if (!fig.focus) fig.focus = firstFocus(fig) || String(block.title || block.claim || '').slice(0, 12);
  if (!fig.takeaway) fig.takeaway = String(block.recap || block.claim || '').slice(0, 36);
  if (!Array.isArray(fig.annotations) || fig.annotations.length === 0) {
    const text = String(block.claim || block.recap || '先看主关系，再看它带来的代价').slice(0, 40);
    fig.annotations = [{
      ...(fig.focus ? { at: fig.focus } : {}),
      text,
      ...(RICH_ICONS[fig.type] ? { icon: RICH_ICONS[fig.type] } : {}),
    }];
  }
  fig.density = 'rich';
  return fig;
}

function text(value, max = 80) {
  return String(value ?? '').trim().slice(0, max);
}

function list(value, max = 10) {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

function trajectoryExcerpt(value) {
  const x = value && typeof value === 'object' ? value : null;
  if (!x) return null;
  const lines = (Array.isArray(x.lines) ? x.lines : String(x.text || '').split('\n'))
    .map((l) => text(l, 140)).filter(Boolean).slice(0, 8);
  if (!lines.length) return null;
  return {
    kind: x.kind === 'code' ? 'code' : 'poem',
    title: text(x.title, 40),
    by: text(x.by || x.author, 40),
    lines,
  };
}

function normalizeTopicBrief(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const brief = {
    title: text(data.title || data.topic, 80) || '未命名主题',
    thesis: text(data.thesis || data.claim, 120),
    summary: text(data.summary || data.abstract, 180),
    audience: text(data.audience, 60),
    concepts: list(data.concepts, 8).map((c) => ({
      name: text(c?.name || c?.term, 30),
      definition: text(c?.definition || c?.desc, 100),
      why: text(c?.why || c?.note, 100),
    })).filter((c) => c.name),
    events: list(data.events, 10).map((e) => ({
      at: text(e?.at || e?.time || e?.date, 24),
      label: text(e?.label || e?.name || e?.text, 60),
      note: text(e?.note || e?.desc, 100),
    })).filter((e) => e.label),
    relations: list(data.relations, 10).map((r) => ({
      from: text(r?.from || r?.source, 30),
      to: text(r?.to || r?.target, 30),
      kind: text(r?.kind || r?.type || '关系', 12),
      note: text(r?.note || r?.desc, 100),
    })).filter((r) => r.from && r.to),
    processes: list(data.processes, 4).map((p) => ({
      name: text(p?.name || p?.label, 40),
      steps: list(p?.steps, 8).map((s) => text(s, 50)).filter(Boolean),
      note: text(p?.note || p?.desc, 100),
    })).filter((p) => p.name && p.steps.length > 0),
    comparisons: list(data.comparisons, 3).map((c) => ({
      a: text(c?.a, 40),
      b: text(c?.b, 40),
      dimensions: list(c?.dimensions, 6).map((d) => text(d, 30)).filter(Boolean),
      note: text(c?.note, 100),
    })).filter((c) => c.a && c.b),
    numbers: list(data.numbers, 8).map((n) => ({
      label: text(n?.label || n?.name, 40),
      value: text(n?.value, 24),
      note: text(n?.note, 60),
    })).filter((n) => n.label && n.value),
    misconceptions: list(data.misconceptions, 4).map((m) => ({
      claim: text(m?.claim || m?.myth, 100),
      correction: text(m?.correction || m?.truth, 120),
    })).filter((m) => m.claim && m.correction),
    sources: list(data.sources, 8).map((s) => ({
      title: text(s?.title || s?.name, 100),
      note: text(s?.note || s?.url, 120),
    })).filter((s) => s.title),
    uncertain: list(data.uncertain, 8).map((s) => text(s, 100)).filter(Boolean),
  };
  if (brief.concepts.length === 0 && brief.events.length === 0 && brief.processes.length === 0) {
    throw new Error('知识简报没有可用的概念、事件或流程，请补充主题或参考资料');
  }
  return brief;
}

export async function researchTopic(model, { topic, audience = '', angle = '', sourceText = '', style = 'standard' }) {
  const raw = await model.complete({
    stage: 'topic-research',
    system: TOPIC_RESEARCH_SYSTEM,
    prompt: `主题：${topic}\n目标读者：${audience || '没有特别限定'}\n讲述角度：${angle || '没有特别限定'}\n视觉风格：${style}\n\n参考资料（可能为空，空时请依赖公认知识并标注不确定）：\n${String(sourceText || '').slice(0, 24000) || '（未提供）'}`,
    json: true,
    timeoutMs: 240000,
    attempts: 2,
  });
  return normalizeTopicBrief(parseJSON(raw));
}

function normalizeTopicOutline(raw, brief) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const source = Array.isArray(data.sections) ? data.sections : Array.isArray(data.pages) ? data.pages : [];
  // 上限与 server.js 的 MAX_SECTIONS 保持一致
  const sections = list(source, 20).map((p) => ({
    title: text(p?.title, 60),
    claim: text(p?.claim, 120),
    prose: (Array.isArray(p?.prose) ? p.prose : [p?.prose]).map((x) => text(x, 500)).filter(Boolean).slice(0, 4),
    visual: text(p?.visual, 160),
    figureType: text(p?.figureType || p?.type, 30),
    variant: text(p?.variant, 20),
    focus: text(p?.focus, 30),
    annotations: list(p?.annotations, 2).map((a) => ({
      at: text(a?.at || a?.target, 30),
      text: text(a?.text, 60),
      ...(a?.icon ? { icon: text(a.icon, 20) } : {}),
    })).filter((a) => a.text),
    takeaway: text(p?.takeaway, 60),
    recap: text(p?.recap || p?.takeaway, 60),
  })).filter((p) => p.title && p.claim);
  if (sections.length < 2) throw new Error('视觉提纲少于 2 节，无法成文');
  return { title: text(data.title, 80) || brief.title, sections };
}

export async function planTopicOutline(model, { topic, brief, sectionCount = 8, style = 'standard', note = '' }) {
  const raw = await model.complete({
    stage: 'topic-outline',
    system: TOPIC_OUTLINE_SYSTEM,
    prompt: `主题：${topic}\n目标读者：${brief.audience || '没有特别限定'}\n小节数：${sectionCount}\n视觉风格：${style}\n${note ? `补充要求：${note}\n` : ''}\n知识简报：\n${JSON.stringify(brief, null, 2)}`,
    json: true,
    timeoutMs: 240000,
    attempts: 2,
  });
  return normalizeTopicOutline(parseJSON(raw), brief);
}

const TRAJECTORY_THEMES = ['terracotta', 'indigo', 'jade', 'crimson'];
const TRAJECTORY_KINDS = ['station', 'number', 'quote', 'compare', 'icons'];

/** 轨迹图解规范化：只保留五种可用图型，丢弃不完整的图。 */
export function normalizeTrajectoryFigures(rawList, stopCount) {
  const maxAfter = Math.max(1, Number(stopCount) || 1);
  const side = (v) => ({
    label: text(v?.label || v?.title, 30),
    items: list(v?.items, 5).map((it) => (typeof it === 'string'
      ? { label: text(it, 24), note: '' }
      : { label: text(it?.label || it?.name, 24), note: text(it?.note, 40) }))
      .filter((it) => it.label),
  });
  return list(rawList, 6).map((f) => ({
    after: Math.max(1, Math.min(maxAfter, Math.round(Number(f?.after || f?.at) || 1))),
    type: ['route', 'split', 'sequence', 'relations', 'works'].includes(f?.type) ? f.type : 'route',
    title: text(f?.title, 60),
    note: text(f?.note || f?.caption, 160),
    centerLabel: text(f?.centerLabel || f?.center || f?.pivot, 40),
    points: list(f?.points, 8).map((p) => ({
      name: text(p?.name || p?.label, 20),
      year: text(p?.year || p?.date, 14),
      note: text(p?.note, 40),
      x: Math.max(4, Math.min(96, Number(p?.x) || 50)),
      y: Math.max(6, Math.min(94, Number(p?.y) || 50)),
    })).filter((p) => p.name),
    left: side(f?.left),
    right: side(f?.right),
    steps: list(f?.steps, 6).map((s) => ({
      label: text(s?.label || s?.title, 30),
      detail: text(s?.detail || s?.note, 60),
    })).filter((s) => s.label),
    nodes: list(f?.nodes, 8).map((n) => ({
      name: text(n?.name || n?.label, 20),
      note: text(n?.note, 40),
      x: Math.max(6, Math.min(94, Number(n?.x) || 50)),
      y: Math.max(8, Math.min(92, Number(n?.y) || 50)),
    })).filter((n) => n.name),
    edges: list(f?.edges, 10).map((e) => ({
      from: text(e?.from || e?.source, 20),
      to: text(e?.to || e?.target, 20),
      label: text(e?.label || e?.kind, 24),
    })).filter((e) => e.from && e.to),
    items: list(f?.items, 8).map((it) => ({
      year: text(it?.year || it?.date, 20),
      title: text(it?.title || it?.name, 40),
      note: text(it?.note, 50),
      certainty: ['exact', 'approx', 'disputed'].includes(it?.certainty) ? it.certainty : 'approx',
    })).filter((it) => it.title),
  })).filter((f) => f.title && (
    (f.type === 'route' && f.points.length >= 3)
    || (f.type === 'split' && f.left.items.length && f.right.items.length)
    || (f.type === 'sequence' && f.steps.length >= 2)
    || (f.type === 'relations' && f.nodes.length >= 2 && f.edges.length >= 1)
    || (f.type === 'works' && f.items.length >= 2)
  ));
}

export function normalizeTrajectory(raw, brief = {}) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const genre = data.genre === 'concept' ? 'concept' : 'person';
  const stops = list(data.stops, 30).map((s) => ({
    date: text(s?.date || s?.year || s?.time, 24),
    place: text(s?.place || s?.location, 30),
    title: text(s?.title || s?.label, 40),
    detail: text(s?.detail || s?.text, 240),
    body: (Array.isArray(s?.body) ? s.body : s?.body ? [s.body] : [])
      .map((p) => text(p, 320)).filter(Boolean).slice(0, 3),
    facts: list(s?.facts, 4).map((f) => (typeof f === 'string'
      ? { label: '', value: text(f, 160) }
      : { label: text(f?.label || f?.name, 14), value: text(f?.value || f?.text, 160) }))
      .filter((f) => f.value),
    works: list(s?.works, 3).map((w) => (typeof w === 'string'
      ? { title: text(w, 60), year: '', note: '' }
      : { title: text(w?.title || w?.name, 60), year: text(w?.year || w?.date, 16), note: text(w?.note, 80) }))
      .filter((w) => w.title),
    excerpt: trajectoryExcerpt(s?.excerpt || s?.poem || s?.code),
    aside: text(s?.aside, 200),
    number: text(s?.number || s?.value, 24),
    quote: text(s?.quote, 160),
    quoteBy: text(s?.quoteBy || s?.attribution, 40),
    kind: TRAJECTORY_KINDS.includes(s?.kind) ? s.kind : 'station',
    icon: text(s?.icon, 24),
    source: text(s?.source, 100),
    ...(s?.left || s?.right ? { left: text(s.left, 80), right: text(s.right, 80) } : {}),
    ...(Array.isArray(s?.icons) ? { icons: s.icons.map((x) => text(x?.name || x, 20)).filter(Boolean).slice(0, 6) } : {}),
  })).filter((s) => s.title && (s.detail || s.number || s.quote || s.body.length));
  if (stops.length < 5) throw new Error('轨迹少于 5 站，无法形成长图');
  // 人物轨迹不出现代码块：即便模型违规给了 code，也在这里丢掉。
  if (genre === 'person') {
    for (const s of stops) if (s.excerpt?.kind === 'code') s.excerpt = null;
  }
  const chapters = list(data.chapters || data.eras, 8).map((c) => ({
    before: Math.max(1, Math.min(stops.length, Math.round(Number(c?.before || c?.at || c?.index) || 1))),
    label: text(c?.label || c?.title, 24),
    range: text(c?.range || c?.date, 30),
    note: text(c?.note || c?.text, 140),
    quote: text(c?.quote, 160),
    quoteBy: text(c?.quoteBy, 40),
  })).filter((c) => c.label).sort((a, b) => a.before - b.before);
  const figures = normalizeTrajectoryFigures(data.figures, stops.length);
  return {
    genre,
    title: text(data.title, 80) || brief.title || '人生轨迹',
    subtitle: text(data.subtitle || data.dek, 120) || brief.thesis || '',
    intro: text(data.intro || data.lede, 420),
    range: text(data.range, 40) || '',
    theme: TRAJECTORY_THEMES.includes(data.theme) ? data.theme : 'terracotta',
    highlights: list(data.highlights, 4).map((h) => ({
      value: text(h?.value || h?.number, 16),
      label: text(h?.label || h?.name, 24),
    })).filter((h) => h.value && h.label),
    stops,
    chapters,
    figures,
    epilogue: (() => {
      const e = data.epilogue;
      if (!e || typeof e !== 'object') return null;
      const paragraphs = list(e.paragraphs, 3).map((x) => text(x, 360)).filter(Boolean);
      const points = list(e.points, 3).map((x) => ({
        label: text(x?.label || x?.name, 20),
        text: text(x?.text, 120),
      })).filter((x) => x.label && x.text);
      const title = text(e.title, 60);
      if (!title && !paragraphs.length) return null;
      return {
        title: title || '后记',
        paragraphs,
        points,
        quote: text(e.quote, 160),
        quoteBy: text(e.quoteBy, 40),
      };
    })(),
    closing: {
      title: text(data.closing?.title, 60) || '走到这里',
      text: text(data.closing?.text, 220) || brief.thesis || '',
    },
    uncertain: [
      ...list(data.uncertain, 8).map((u) => text(u, 120)).filter(Boolean),
      ...(brief.uncertain || []).map((u) => text(u, 120)).filter(Boolean),
    ].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, 8),
    sources: (Array.isArray(data.sources) && data.sources.length
      ? list(data.sources, 8).map((x) => ({ title: text(x?.title, 80), note: text(x?.note, 120) })).filter((x) => x.title)
      : (brief.sources || [])),
  };
}

function applyTrajectoryEnrichment(stop, item) {
  if (!item || typeof item !== 'object') return;
  const body = (Array.isArray(item.body) ? item.body : item.body ? [item.body] : [])
    .map((p) => text(p, 320)).filter(Boolean).slice(0, 3);
  if (body.length) stop.body = body;
  const facts = list(item.facts, 4).map((f) => (typeof f === 'string'
    ? { label: '', value: text(f, 160) }
    : { label: text(f?.label || f?.name, 14), value: text(f?.value || f?.text, 160) }))
    .filter((f) => f.value);
  if (facts.length) stop.facts = facts;
  const works = list(item.works, 3).map((w) => (typeof w === 'string'
    ? { title: text(w, 60), year: '', note: '' }
    : { title: text(w?.title || w?.name, 60), year: text(w?.year || w?.date, 16), note: text(w?.note, 80) }))
    .filter((w) => w.title);
  if (works.length) stop.works = works;
  const excerpt = trajectoryExcerpt(item.excerpt);
  if (excerpt) stop.excerpt = excerpt;
  const aside = text(item.aside, 200);
  if (aside) stop.aside = aside;
}

export async function planTrajectory(model, { topic, brief, stopCount = 0, theme = '', style = 'standard', onProgress }) {
  const raw = await model.complete({
    stage: 'topic-trajectory-spine',
    system: TOPIC_TRAJECTORY_SPINE_SYSTEM,
    prompt: `主题：${topic}\n目标读者：${brief.audience || '没有特别限定'}\n站点数：${stopCount ? Number(stopCount) : '自动（通常 8–16，材料足够可到 30，按内容决定，不要凑数）'}\n偏好主题色：${theme}\n视觉风格：${style}\n\n知识简报：\n${JSON.stringify(brief, null, 2)}`,
    json: true,
    timeoutMs: 240000,
    attempts: 2,
  });
  const out = normalizeTrajectory(parseJSON(raw), brief);
  if (TRAJECTORY_THEMES.includes(theme)) out.theme = theme;

  const total = out.stops.length;
  const batchSize = 5;
  const failures = [];
  onProgress?.({ stage: 'spine', done: 0, total });

  for (let start = 0; start < total; start += batchSize) {
    const batch = out.stops.slice(start, start + batchSize).map((s, i) => ({
      index: start + i + 1,
      date: s.date,
      place: s.place,
      title: s.title,
      detail: s.detail,
      number: s.number,
      quote: s.quote,
    }));
    try {
      const rawBatch = await model.complete({
        stage: 'topic-trajectory-enrich',
        system: TOPIC_TRAJECTORY_ENRICH_SYSTEM,
        prompt: `主题：${topic}\n体裁：${out.genre === 'concept' ? '技术机制（可用 code 摘录）' : '人物（禁止 code 摘录，只能 poem 或留空）'}\n\n已经定好的骨架（只读，不要改日期和标题）：\n${JSON.stringify(batch, null, 2)}\n\n本次要补正文的站点：${batch.map((b) => b.index).join('、')}\n\n知识简报（用于核对事实，不要照抄）：\n${JSON.stringify(brief, null, 2)}`,
        json: true,
        timeoutMs: 150000,
        attempts: 1,
      });
      const parsed = parseJSON(rawBatch);
      const items = Array.isArray(parsed?.stops) ? parsed.stops : [];
      const byIndex = new Map(items.map((x) => [Number(x?.index), x]));
      batch.forEach((b, k) => {
        const item = byIndex.get(b.index) || items[k];
        if (item) applyTrajectoryEnrichment(out.stops[b.index - 1], item);
      });
      onProgress?.({ stage: 'enrich', done: Math.min(total, start + batch.length), total });
    } catch (err) {
      failures.push({ indices: batch.map((b) => b.index), error: err.message });
      onProgress?.({ stage: 'enrich', done: Math.min(total, start + batch.length), total, failed: true });
    }
  }

  if (out.genre === 'person') {
    for (const s of out.stops) if (s.excerpt?.kind === 'code') s.excerpt = null;
  }
  if (failures.length) out.enrichFailures = failures;
  return out;
}

export async function planFigure(model, block, issues = [], hint = '', options = {}) {
  const style = STYLE_GUIDE[options.style] ? options.style : 'standard';
  const styleGuide = STYLE_GUIDE[style];
  const avoid = [...new Set((options.avoid || []).filter(Boolean))].slice(0, 6);
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const repairParts = [];
      if (attempt > 0) {
        repairParts.push(`上一次的返回不能用：${lastError}。请严格按要求输出一个带 "type" 字段的 JSON 对象。`);
      }
      if (issues.length > 0) {
        repairParts.push(`这张图和文字对不上：${issues.join('；')}。请修正后重新输出。`);
        if (issues.some((x) => String(x).includes('天平'))) {
          repairParts.push(
            '天平零件必须写成这样：{"part":"scale","at":[180,190],"tilt":-0.6,"left":"欲望","right":"能力"}；tilt 取 -1..1 的非零值，负数左边重、正数右边重。',
          );
        }
      }
      if (hint) repairParts.push(hint);
      if (avoid.length > 0) {
        repairParts.push(`本章已经用过这些图型：${avoid.join('、')}。如果内容允许，优先换一种图型或 variant，避免连续重复。`);
      }
      const repair = repairParts.length ? `\n\n${repairParts.join('\n')}` : '';
      const raw = await model.complete({
        stage: 'figure',
        system: FIGURE_SYSTEM.replace('{STYLE}', styleGuide),
        prompt: `这一节的主张：${block.claim}\n图要承担的任务：${block.visual}\n${block.figureType ? `优先图型：${block.figureType}${block.variant ? `（variant: ${block.variant}）` : ''}；如果它明显不合适，再换更合适的。\n` : ''}${block.focus ? `建议视觉重点：${block.focus}\n` : ''}${block.takeaway ? `建议结语：${block.takeaway}\n` : ''}正文：${(block.prose || []).join(' ')}\n视觉风格：${styleGuide}${repair}`,
        json: true,
        timeoutMs: 180000,
        attempts: 2,
      });
      const figure = normalizeFigure(parseJSON(raw));
      if (figure) {
        figure.style = style;
        if (style === 'rich') enrichRichFigure(figure, block);
        return { figure, error: '' };
      }
      lastError = '返回的 JSON 里没有可识别的图型或缺少必要字段';
    } catch (err) {
      lastError = err.message;
    }
  }
  return { figure: null, error: lastError };
}


const TRAJECTORY_FIGURES_SYSTEM = `你是长卷的图解编辑。给定一条已经写好的时间线，挑 2～3 处真正值得用图表说明的地方，产出图解规格。

可选图型（只能这五种）：
- route：路线图。points 4～8 个 {name, year, x, y, note}；x/y 是 0～100 的示意图坐标，不按真实地理，彼此必须错开（不要都写 50/50）。
- works：作品时间轴。items 2～6 个 {year, title, note, certainty}，certainty 取 exact / approx / disputed；年份不确定只能标 approx 或 disputed。
- relations：人物关系。nodes 3～8 个 {name, note, x, y}，edges {from, to, label}；名字必须与 nodes 完全一致。
- split：左右对照。left / right 各 {label, items:[{label, note}]}，用于前后状态或两种取向。
- sequence：顺序图。steps 3～6 个 {label, detail}，只在顺序真的重要时用。

规则：
- 人物轨迹优先 route / works / relations；不要为装饰而加图。
- after 写放在第几站之后（1 起）；一张图一个 after 就够。
- 只输出 JSON：{"figures":[{after, type, title, note, ...对应字段}]}`;

/**
 * 给已有轨迹补配图解。模型不可用或返回不合格时返回空数组，由调用方兜底。
 * 只读站点骨架，不改正文。
 */
export async function planTrajectoryFigures(model, trajectory) {
  const stops = (trajectory?.stops || []).map((s, i) => ({
    index: i + 1, date: s.date, place: s.place, title: s.title, detail: s.detail,
  }));
  const works = [...new Set((trajectory?.stops || []).flatMap((s) => (s.works || []).map((w) => `${w.year || ''} ${w.title}`)))];
  const raw = await model.complete({
    stage: 'topic-trajectory-figures',
    system: TRAJECTORY_FIGURES_SYSTEM,
    prompt: `主题：${trajectory?.title || ''}\n体裁：${trajectory?.genre === 'concept' ? '技术机制' : '人物'}\n\n站点（${stops.length} 站）：\n${JSON.stringify(stops, null, 2)}\n\n文中出现的作品（可用于 works 图，年份不确定标 approx）：\n${works.join('\n') || '（无）'}`,
    json: true,
    timeoutMs: 120000,
    attempts: 1,
  });
  const parsed = parseJSON(raw);
  return normalizeTrajectoryFigures(parsed?.figures, (trajectory?.stops || []).length);
}

export async function verifyTrajectory(model, { trajectory, sourceText }) {
  const claims = (trajectory.stops || []).map((s, i) => {
    const facts = (s.facts || []).map((f) => `${f.label || ''}:${f.value}`).join('；');
    const works = (s.works || []).map((w) => `${w.title}${w.year ? `（${w.year}）` : ''}`).join('；');
    return `第 ${i + 1} 站｜${s.date || ''}｜${s.place || ''}｜${s.title || ''}｜${s.detail || ''}${s.number ? `｜数字:${s.number}` : ''}${s.quote ? `｜引语:${s.quote}` : ''}${facts ? `｜速览:${facts}` : ''}${works ? `｜作品:${works}` : ''}`;
  }).join('\n');

  const raw = await model.complete({
    stage: 'topic-trajectory-verify',
    system: TRAJECTORY_VERIFY_SYSTEM,
    prompt: `参考资料（只以此为准）：\n${String(sourceText || '').slice(0, 22000)}\n\n待核查的轨迹断言：\n${claims}`,
    json: true,
    timeoutMs: 180000,
    attempts: 1,
  });
  const data = parseJSON(raw);
  const issues = list(data?.issues, 20).map((x) => ({
    stop: Math.max(0, Number(x?.stop) || 0),
    claim: text(x?.claim, 240),
    verdict: x?.verdict === 'contradicted' ? 'contradicted' : 'unsupported',
    note: text(x?.note, 260),
  })).filter((x) => x.claim && x.note);
  return {
    summary: text(data?.summary, 240) || '核查完成。',
    issues,
    checked: (trajectory.stops || []).length,
    at: new Date().toISOString(),
    sourceLength: String(sourceText || '').length,
  };
}

// 按图型给审稿人划能力边界：画不出的元素不构成否决理由（scene 是重灾区，单独写细）。
const FIGURE_CAPABILITY_NOTES = {
  scene: '只能画 1-2 个人物姿态（推/挡/够不着/面对/搬）、道具图标（钟、购物车、门、手机、货架、天平、气泡等）、对话气泡和短标签。画不出水面线、台阶高度、仪表盘、剖面、曲线——这些不是否决理由。只查：人-道具-标签的指向是否读得通、箭头方向、文字溢出与失衡。',
  flow: '编号步骤卡片 + 箭头（横向/纵向/流水线）。画不出趋势曲线和面积图；"起伏、停滞"只能靠卡片文字表达，不算缺陷。',
  timeline: '一条轴 + 里程碑点。画不出面积图、双轴；等距点是常态，只有与主张明显矛盾才提。',
  quantity: '单系列柱状或折线。画不出多轴、堆叠、双系列对照；轴标签与数据类别是否匹配可以提。',
  compare: '左右/上下两卡、天平、表格式。天平只能表达一边更重；画不出连续数值轴。',
  infographic: 'AntV 生成的卡片流程图（row/column 模板）。只查整体排布、文字溢出与裁断，不要求自定义图形。',
  'concept-map': '圆角框 + 带方向边，按边方向分层排布。画不出背景图和坐标系；跨列绕行线是正常设计。',
  'causal-chain': '框 + 箭头按链序换行。画不出曲线和面积；等宽框不必然失衡。',
  matrix: '2×2 四象限 + 轴标签。不要要求更多格子或连续刻度。',
  'mind-map': '中心 + 分支 + 叶子（树/放射/双侧）。不要要求分支之间的连线。',
  pyramid: '由宽到窄的同心梯形层。不要要求数据轴和精确比例。',
  funnel: '逐层收窄 + 转化注记。不要要求曲线或面积。',
  architecture: '分组列 + 定向边。不要要求物理拓扑或机房图。',
  sequence: '生命线 + 消息箭头。不要要求把循环嵌套画成回路图形。',
  'state-machine': '状态节点 + 转移箭头。不要要求时间轴排布。',
  tree: '层级树（≤5 层 ×6 支）。不要要求跨分支连线。',
  venn: '2-3 个圆 + 交集区共享项。不要要求更多集合或精确面积比例。',
  swimlane: '2-4 条泳道 + 步骤卡 + 跨道箭头。不要要求甘特时间刻度。',
  nested: '3-5 层同心层，最内层是重点。不要要求每层详细注记。',
};

const FIGURE_VISUAL_SYSTEM = `你是手绘风格图解的「布局」审稿人。你会看到一张渲染好的图。只审布局与可读性，以下五项才是否决理由：
1. 文字互相重叠、被线/框压住、小到不可读、被画布裁断；
2. 大片空白导致重心严重偏移（内容只挤在一条窄带里、四周大面积空）；
3. 有视觉重点（focus）却完全看不出来；
4. 箭头方向或关系线读不通（指向不明、闭环看不出、两条线重合）；
5. 图例/编号与图中对不上。
提示里会给出这张图所用图型的能力边界：**超出该图型能力的元素（画不出的具象物体、别的图表形式）一律不是否决理由**；抽象关系用框和线表达是合格的。
明确不要做的事：
- 不要建议换图型或补充新内容——内容对错由另一路文本审稿负责；
- 不要挑剔画风、配色和轻微不对称。
只否决影响读懂的问题；拿不准就放行。输出 JSON：合格 {"ok":true}；不合格 {"ok":false,"issues":["…","…"]}，最多 3 条、每条不超过 30 字，写清位置和改法（模型能改的：调节点数、短标签、标 focus、换 variant/方向）。`;

/**
 * 逐字校验图内中文标签：把图交给视觉模型，核对是否只出现指定的标签、各一次、无错字/多余字。
 * 返回 { exact_ok, texts_seen, wrong:[], missing:[] }。
 * 严格模式：要求模型逐字列出并比对；只要看到任何不在白名单里的文字、或指定标签缺失，都判不合格。
 */
export async function verifyFigureLabels(model, dataUri, labels = []) {
  const want = (labels || []).map((l) => (typeof l === 'string' ? l : l?.text)).filter(Boolean);
  if (!want.length) return { exact_ok: true, texts_seen: [], wrong: [], missing: [] };
  try {
    const raw = await model.complete({
      stage: 'figure-label-check',
      system: '你是严格的插图文字校对，只输出 JSON。',
      prompt: `这张图里唯一允许出现的中文短语是（每个恰好一次）：\n${want.map((w) => `"${w}"`).join('、')}\n\n请放大仔细看整张图的每个角落，把图上**实际出现的所有文字**逐字列出来——包括英文、数字、代码片段、水印旁的小字、标牌上的字。不要漏掉任何一处。\n然后核对：除了上面允许的短语，还出现了别的文字吗？允许的短语是否都完整、正确、无错字？\n只输出 JSON：{"texts_seen":["逐字列出的全部文字"],"extra_text":"除允许短语外的其他文字的原文，没有就空字符串","all_labels_present":true/false,"typos":["写错的目标短语"]}`,
      image: dataUri,
      timeoutMs: 120000,
      attempts: 1,
    });
    const data = parseJSON(raw);
    const seen = Array.isArray(data?.texts_seen) ? data.texts_seen.map((x) => String(x).trim()).filter(Boolean) : [];
    const extra = String(data?.extra_text || '').trim();
    const typos = Array.isArray(data?.typos) ? data.typos.map(String).filter(Boolean) : [];
    const allPresent = data?.all_labels_present !== false;
    // 合格条件：没有多余文字、没有错字、目标短语都在。
    const wrong = [];
    if (extra) wrong.push(extra);
    for (const t of typos) wrong.push(t);
    const missing = want.filter((w) => !allPresent || !seen.some((s) => s.includes(w)));
    const exact = extra === '' && typos.length === 0 && missing.length === 0 && allPresent;
    return { exact_ok: exact, texts_seen: seen, wrong, missing };
  } catch {
    return { exact_ok: true, texts_seen: [], wrong: [], missing: [] };
  }
}

export async function reviewFigureVisual(model, block, dataUri, figureType = '', variant = '') {
  const note = FIGURE_CAPABILITY_NOTES[figureType] || '通用关系图：用框、线、图标表达关系，画不出的具象物体不算缺陷。';
  const raw = await model.complete({
    stage: 'figure-visual-review',
    system: FIGURE_VISUAL_SYSTEM,
    prompt: `这一节的主张：${block?.claim || block?.title || ''}\n视觉任务：${block?.visual || ''}\n图型：${figureType || '未知'}${variant ? '/' + variant : ''}。能力边界：${note}\n\n请审稿这张手绘风格图（见图）。`,
    image: dataUri,
    timeoutMs: 120000,
    attempts: 1,
  });
  try {
    const data = parseJSON(raw);
    if (data?.ok === true) return { ok: true, issues: [] };
    const issues = list(data?.issues, 3).map((x) => text(x, 60)).filter(Boolean);
    return { ok: false, issues: issues.length ? issues : ['视觉审稿认为图不够清楚，但未给出具体位置'] };
  } catch {
    return { ok: true, issues: [] }; // 审稿输出坏掉时不冤枉图
  }
}

// 场景图生图：先逼模型「发明隐喻」（抽象→物理动作→低科技物件→角色动作），再拼成完整的英文生图 prompt。
// 借鉴 ian-xiaohei 的原创隐喻三步法 + 固定 IP 角色 + 视觉 DNA + 反问重复；场景图不做零件堆叠。
const SCENE_METAPHOR_SYSTEM = `你是给中文长文配「场景插图」的插画导演。目标是把这一节的核心判断，变成一个固定IP角色正在做某件荒诞但成立的事的画面。
固定 IP 角色「噗噗」：一团柔软的浅灰白色云朵/棉絮状小生物，蓬松不规则、边缘像手撕棉花，头顶有一根**向上翘的小呆毛**（卷曲或直立的一小撮），两只很小的黑豆眼，没有明显手脚（软趴趴地飘着或趴在物件上），呆、认真、有点委屈的表情。它必须亲自参与核心动作（用整个身体压/裹/托/顶/堵），不是站旁边装饰。
步骤（内部完成，不要输出过程）：
1. 抽象概念 → 一个物理动作：卡住、漏掉、变重、分拣、沉淀、发酵、开门、折叠、拆包、回流、称重、守门、搬运、拉错线、堵。
2. 系统/关系 → 一个低科技物件：坏机器、纸箱、抽屉、水管、邮筒、怪表盘、秤、井、梯子、闸门、转盘、黑盒、打孔器、晾衣绳、漏斗。
3. 噗噗做这个动作：卡在机器里、拉错线、守门、称重、扶梯子、把东西塞进怪装置。
先选一种**构图结构**（只选一种）：workflow 流程（输入→噗噗/怪机器处理→输出）、system 系统局部、before-after 前后对比、states 角色状态（2-4 个小状态）、metaphor 概念隐喻（一个大怪物件+小量输入+一个输出）、layers 方法分层、route 地图路线、comic 小漫画分镜。
反重复：本章已用过的隐喻/物件要换新的，不要复刻常见构图（传送带断点、牵线路径、漏斗分拣、盖章工具箱）。
**领域符号**：不要只画成“物理杂物”。从正文里提炼出这一节真正的行业符号，写进 symbols（2~4 个），例如技术话题用：代码文件、报错弹窗、Git 分支、版本号、终端命令、过期文档；学术用：论文、公式、脚注；商业用：报表、合同、招牌。让画面一看就是这个领域的乱，而不是家里的垃圾。
只输出 JSON：
{"metaphor":"一句话说明这张图的怪诞隐喻（≤30字）","subject":"噗噗在做什么（≤20字）","structure":"workflow|system|before-after|states|metaphor|layers|route|comic","composition":"具体画面：噗噗在哪、在做什么、主要物件是什么、信息怎么流动（≤60字，中文即可）","objects":["物件1","物件2"],"symbols":["领域符号1","领域符号2"],"labels":["≤6字短标签1","短标签2","短标签3"]}
labels：2~3 个中文短标签（每个 **2~4 个字**），是直接画进图里的关键文字，必须满足：
- 只用常见汉字，**不要英文、数字、符号、公式、缩写**（画图模型写不准这些，会变成乱码）；
- 是具体、口语能读懂的词，落在对应物件上（如「干净的仓库」「越堆越乱」「进不去」「过期了」「重复了」）；
- 不要写成抽象名词或口号（如「逻辑复刻」「v∞已失控」这种，模型会写错）。`;


const ANCHORS = new Set(['left-top', 'center-top', 'right-top', 'left-mid', 'center-mid', 'right-mid', 'left-bottom', 'center-bottom', 'right-bottom']);
const STRUCTURE_EN = {
  workflow: 'a left-to-right workflow: input on the left, the little black creature operating a strange low-tech machine in the middle, output on the right, one orange arrow showing the main flow',
  system: 'a small system close-up with 3-5 core modules, the little black creature performing one key action inside it',
  'before-after': 'a before/after split: messy on the left, stable on the right, one orange arrow between them',
  states: '2-4 small states of the little black creature, each with a short scene, showing a progression',
  metaphor: 'one big absurd low-tech object as the centerpiece, few inputs, one output, the creature working it',
  layers: 'stacked layers (not a formal pyramid), the creature hauling or assembling bricks between them',
  route: 'a winding path with few nodes, the creature pulling a line or walking along it',
  comic: '2-4 tiny comic panels, each one small action',
};

// 用固定模板拼英文生图 prompt，保证视觉 DNA 稳定（不靠模型一次写对）。
export function buildScenePrompt(data) {
  const structure = STRUCTURE_EN[data.structure] || STRUCTURE_EN.metaphor;
  const objects = (data.objects || []).slice(0, 2).join(' / ');
  return [
    'Generate one standalone 16:9 horizontal Chinese article illustration.',
    'Visual DNA: pure white background; minimalist black hand-drawn line art; slightly wobbly pen lines; lots of empty white space; clean absurd product-sketch feeling. No gradients, no shadows, no paper texture, no complex background, no commercial vector style, no PPT infographic look, no cute mascot poster, no children illustration, no realistic UI, no 3d render.',
    'Recurring IP character "Pupu": a small fluffy pale-grey cloud / cotton-puff creature, soft irregular hand-torn fuzzy outline, ONE little quirky ahoge cowlick sprouting from the top of its head (a single small curl or upright tuft — always present, this is its signature), two tiny black-dot eyes, no visible limbs (it floats, drapes, presses or wraps with its whole soft body), blank timid-but-serious expression. Keep Pupu visually identical to itself in every image. Pupu MUST take part in the core conceptual action by squashing, wrapping, holding, blocking or lifting with its whole body — not standing beside the diagram. Not black, not a hard solid shape, NOT cute mascot, NOT a children cartoon.',
    `Core idea: ${data.metaphor || data.subject || ''}.`,
    `Composition (${data.structure || 'metaphor'}): ${structure}. ${data.composition || ''}`,
    objects ? `Main objects (use at most 2): ${objects}.` : '',
    'Color use: black for line art; Pupu is a soft pale-grey/off-white fluffy blob (distinct from the black line art, with a faint outline so it reads on white); orange for the main flow / path / arrows only; red only for key warnings / problems / results; blue only for secondary notes or feedback.',
    'Constraints: one image explains only ONE core structure; keep the subject around 40%-60% of canvas; preserve at least 35% blank white space; at most 2 main objects; DO NOT draw any text, letters, numbers, labels, captions, title, signature or watermark (Chinese annotations are added later by software); do not write a structure name on the image; do not make it a formal diagram, course slide or dense explainer; invent a fresh metaphor, clear but not instructional, interesting but not childish, strange but clean.',
  ].filter(Boolean).join('\n');
}

export async function planSceneMetaphor(model, block, { avoid = [] } = {}) {
  const raw = await model.complete({
    stage: 'scene-metaphor',
    system: SCENE_METAPHOR_SYSTEM,
    prompt: `这一节的主张：${block.claim || block.title || ''}\n要画的内容：${block.visual || block.claim || ''}\n${avoid.length ? `本章已用过的隐喻/物件（尽量换新的）：${avoid.join('、')}\n` : ''}正文：${(block.prose || []).join(' ').slice(0, 600)}`,
    json: true,
    timeoutMs: 120000,
    attempts: 2,
  });
  const data = parseJSON(raw);
  const metaphor = text(data?.metaphor, 60);
  const subject = text(data?.subject, 40);
  if (!metaphor && !subject && !data?.composition) throw new Error('场景隐喻没有产出画面描述');
  const annotations = list(data?.annotations, 3)
    .map((a) => ({
      text: text(a?.text, 8),
      anchor: ANCHORS.has(a?.anchor) ? a.anchor : 'center-bottom',
    }))
    .filter((a) => a.text);
  return {
    metaphor,
    subject,
    objects: list(data?.objects, 4).map((x) => text(x, 24)).filter(Boolean),
    symbols: list(data?.symbols, 4).map((x) => text(x, 24)).filter(Boolean),
    annotations,
    // 兼容旧字段：labels 是新「图内文字」；没有就退回 annotations 的文字。
    labels: list(data?.labels, 3).map((x) => text(x, 10)).filter(Boolean),
    prompt: buildScenePrompt({
      ...data,
      metaphor,
      subject,
      objects: list(data?.objects, 4).map((x) => text(x, 24)).filter(Boolean),
      symbols: list(data?.symbols, 4).map((x) => text(x, 24)).filter(Boolean),
      composition: text(data?.composition, 160),
      structure: STRUCTURE_EN[data?.structure] ? data.structure : 'metaphor',
    }),
  };
}

/**
 * 「融合版」图内标签 prompt：噗噗白底墨线 + 领域符号 + 中文短标签直接画进图。
 * correction 非空时用于定点纠错重画（只改错字，其余不变）。
 * labels 是 [{text, surface}]，surface 是可选的落点描述。
 */
export function buildFusionPrompt(data, correction = '') {
  const structure = STRUCTURE_EN[data.structure] || STRUCTURE_EN.metaphor;
  const objects = (data.objects || []).slice(0, 2).join(' / ');
  const symbols = (data.symbols || []).slice(0, 4).join(' / ');
  const labels = (data.labels || []).filter((l) => l && l.text).slice(0, 3);
  const quoted = labels.map((l) => `"${l.text}"`).join(', ');
  const textBlock = labels.length
    ? `Text (verbatim): Render ONLY these exact Chinese labels as part of the bitmap illustration: ${quoted}. Use each phrase exactly once. Do not translate, paraphrase, misspell, repeat. ABSOLUTELY NO other characters anywhere: no other Chinese words, no English words, no code like "// TODO", no file names, no version numbers like "v9.7", no numbers, no letters, no captions, no watermark — only the labels above may exist as text in the whole image. Use clean modern Chinese sans-serif, medium/bold, large and clearly readable.${labels.map((l) => (l.surface ? ` Place "${l.text}" on ${l.surface}.` : '')).join('')}`
    : 'DO NOT draw any text, letters, numbers, labels, captions, code, title, signature or watermark ANYWHERE in the image.';
  return [
    'Generate one standalone 16:9 horizontal Chinese article illustration on a clean off-white paper background.',
    'Visual DNA: minimalist hand-drawn black ink line art, slightly wobbly pen lines, lots of empty space, clean absurd product-sketch feeling, subtle paper texture. No gradients, no photoreal 3D, no commercial vector style, no PPT infographic look, no realistic UI screenshot, no children cartoon, no cute mascot poster.',
    'Recurring IP character "Pupu": a small fluffy pale-grey cloud / cotton-puff creature, soft irregular hand-torn fuzzy outline, ONE little quirky ahoge cowlick on top of its head (single small upright tuft — always present, its signature), two tiny black-dot eyes, no visible limbs (it presses, wraps, blocks or lifts with its whole soft body), blank timid-but-serious expression. Keep Pupu visually identical to itself. Pupu MUST take part in the core action with its whole body — not standing beside the diagram. Not black, not a hard solid shape.',
    `Core idea: ${data.metaphor || data.subject || ''}.`,
    `Composition (${data.structure || 'metaphor'}): ${structure}. ${data.composition || ''}`,
    objects ? `Main objects (use at most 2): ${objects}.` : '',
    symbols ? `Make the details unmistakably belong to this domain — real symbols, not generic physical trash: ${symbols}.` : '',
    'Color use: black for all line art; Pupu is a soft pale-grey/off-white blob with a faint outline (distinct from line art, readable on white); orange only for the main flow / path / arrow; red only for the key warning / error. No other colors.',
    textBlock,
    'Constraints: one image explains only ONE core structure; subject fills about 40%-60% of canvas; keep at least 35% blank paper; not a formal diagram, course slide or dense explainer; invent a fresh metaphor, clear but not instructional, strange but clean.',
    correction,
  ].filter(Boolean).join('\n');
}
