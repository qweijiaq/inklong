import { renderFigure } from '../book.js';
import { checkOcclusion } from '../layout.js';

function safeFigure(spec, warnings) {
  if (!spec) return null;
  try {
    const out = renderFigure(spec);
    if (checkOcclusion(out.boxes).length > 0) {
      warnings.push(`「${spec.title || spec.type || '图'}」有遮挡，已降级为文字`);
      return null;
    }
    return spec;
  } catch (err) {
    warnings.push(`「${spec.title || spec.type || '图'}」渲染失败：${err.message}`);
    return null;
  }
}

function textLength(block) {
  return [block.title, block.claim, ...(block.prose || []), block.definition, ...(block.examples || []), block.think]
    .filter(Boolean)
    .join('').length;
}

function layoutFor(type) {
  if (!type) return 'text';
  if (['scene'].includes(type)) return 'wide';
  if (['architecture', 'sequence', 'state-machine', 'tree', 'concept-map', 'mind-map'].includes(type)) return 'sticky';
  if (['compare', 'matrix', 'pyramid', 'funnel'].includes(type)) return 'split';
  return 'wide';
}

function buildSummary(understanding, warnings) {
  const concepts = (understanding?.concepts || []).slice(0, 4);
  if (concepts.length < 2) return null;
  const idOf = new Map(concepts.map((c, i) => [c.name, `c${i}`]));
  const nodes = concepts.map((c, i) => ({ id: `c${i}`, label: c.name }));
  const edges = (understanding.relations || [])
    .filter((r) => idOf.has(r.from) && idOf.has(r.to))
    .map((r) => ({ from: idOf.get(r.from), to: idOf.get(r.to), label: r.kind }));
  if (edges.length === 0) return null;
  return safeFigure(
    { type: 'concept-map', no: '总结', title: '这一篇的概念关系', caption: '把这一篇的概念连起来。', nodes, edges },
    warnings,
  );
}

/**
 * 网页长文模型：不再有页。每个观点是一个 section，section 里可以有多个内容块。
 */
export function composeDocument({
  title,
  understanding = {},
  script = {},
  figures = [],
  depth = '学习',
  model = '',
  brief = null,
  claims = [],
}) {
  const warnings = [];
  const blocks = script.blocks || [];
  const sections = [];
  const argument = understanding.argument || {};

  // 事实核查结果：第 N 节论断被判定「原文未支持 / 可能讲错」，如实标到成品里，不藏。
  const claimByIndex = new Map();
  for (const c of claims || []) {
    const i = Number(c?.index);
    if (i >= 1 && i <= blocks.length) claimByIndex.set(i, c);
  }
  const checkNote = (c) =>
    c.verdict === 'wrong' || c.verdict === 'problematic'
      ? `可能讲错：${c.note || '原文可能不支持这一说法'}`
      : `原文未直接支持：${c.note || '这一说法在原文里找不到依据'}`;

  let figSeq = 0; // 图号按「实际出图的节」流水计数，没图的节不占号
  blocks.forEach((block, i) => {
    let fig = safeFigure(figures[i], warnings);
    if (fig) {
      figSeq += 1;
      fig = { ...fig, no: String(figSeq) };
    }
    const examples = (block.examples && block.examples.length > 0
      ? block.examples
      : [block.analogy || block.prose?.[1] || '']
    ).filter(Boolean);
    if (examples.length === 0 && (block.definition || block.claim)) {
      examples.push('试着把它和你熟悉的一件事对上。');
    }
    const type = fig?.type || '';
    sections.push({
      id: `s-${i + 1}`,
      number: String(i + 1).padStart(2, '0'),
      kicker: `观点 ${String(i + 1).padStart(2, '0')}`,
      check: claimByIndex.has(i + 1) ? checkNote(claimByIndex.get(i + 1)) : '',
      title: block.title || block.claim,
      claim: block.claim || '',
      layout: layoutFor(type),
      figure: fig,
      prose: (block.prose || []).filter(Boolean),
      definition: block.definition || '',
      examples,
      think: block.question || block.think || '',
      remember: block.recap || '',
      voice: block.voice || '',
      type: 'section',
    });
  });

  const summary = buildSummary(understanding, warnings);
  const closing = {
    type: 'closing',
    title: '把这一篇连起来',
    lead: argument.claim || blocks[0]?.claim || '',
    figure: summary,
    remember:
      (argument.steps && argument.steps.length > 0
        ? argument.steps.slice(0, 3).join(' → ')
        : blocks.slice(0, 3).map((b) => b.claim).filter(Boolean).join(' → ')) ||
      '回到开头，再看一遍主线。',
  };

  return {
    title,
    dek: argument.claim || blocks[0]?.claim || '',
    summary: brief?.summary || argument.claim || '',
    sections,
    closing,
    sources: brief?.sources || [],
    uncertain: [
      ...(brief?.uncertain || []),
      ...(claims || [])
        .filter((c) => c && c.index)
        .map((c) => `第 ${c.index} 节 —— ${checkNote(c)}`),
    ],
    warnings,
    meta: {
      sections: sections.length,
      readMinutes: Math.max(3, Math.round((blocks.reduce((n, b) => n + textLength(b), 0) || 800) / 350)),
      model,
      date: new Date().toISOString().slice(0, 10),
      depth,
    },
  };
}

/** 把旧的 pages 内容转成网页长文，供内置章节和旧任务迁移使用。 */
export function docFromPages(meta, pages = []) {
  const sections = [];
  let closing = null;
  let dek = '';
  pages.forEach((page) => {
    if (!page) return;
    if (page.type === 'cover') {
      dek = page.subtitle || '';
      return;
    }
    if (page.type === 'toc' || page.type === 'divider') return;
    if (page.type === 'summary') {
      closing = {
        type: 'closing',
        title: page.title || '把这一篇连起来',
        lead: page.lead || '',
        figure: page.figure || null,
        remember: page.remember || '',
      };
      return;
    }
    if (page.type === 'open') {
      sections.push({
        id: `s-${sections.length + 1}`,
        number: '00',
        kicker: page.kicker || '开篇',
        title: page.title || meta.title,
        claim: page.lead || '',
        layout: layoutFor(page.figure?.type),
        figure: page.figure || null,
        prose: page.body || [],
        definition: '',
        examples: [],
        think: '',
        remember: '',
        voice: page.ip?.text || '',
      });
      return;
    }
    const fig = page.figure || null;
    let body = page.body || [];
    if (!body.length && page.type === 'answers' && Array.isArray(page.items)) {
      body = page.items.map((it) => `${it.q || ''} — ${it.a || ''}`);
    }
    if (!body.length && page.type === 'checklist' && Array.isArray(page.items)) {
      body = page.items.map(String);
    }
    sections.push({
      id: `s-${sections.length + 1}`,
      number: String(sections.length + 1).padStart(2, '0'),
      kicker: page.kicker || '正文',
      title: page.title || '',
      claim: page.lead || '',
      layout: layoutFor(fig?.type),
      figure: fig,
      prose: body,
      definition: page.define || '',
      examples: Array.isArray(page.example) ? page.example : page.example ? [page.example] : [],
      think: page.think || '',
      remember: page.remember || '',
      voice: page.ip?.text || '',
    });
  });
  if (!closing) {
    closing = {
      type: 'closing',
      title: '读到这里',
      lead: dek || meta.title,
      figure: null,
      remember: '把这一篇的主线带走。',
    };
  }
  return {
    title: meta.title,
    dek,
    summary: meta.description || '',
    sections,
    closing,
    sources: [],
    uncertain: [],
    warnings: [],
    meta: {
      sections: sections.length,
      readMinutes: Math.max(3, Math.round(sections.reduce((n, s) => n + s.prose.join('').length + s.definition.length, 0) / 350)),
      model: '',
      date: '',
      depth: '读',
    },
  };
}
