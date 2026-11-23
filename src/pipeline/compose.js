import { renderFigure } from '../book.js';
import { checkOcclusion } from '../layout.js';
import { folio } from '../theme.js';

const POSES = ['neutral', 'confused', 'aha', 'point', 'shrug'];

function safeFigure(spec, warnings) {
  if (!spec) return null;
  try {
    const out = renderFigure(spec);
    const issues = checkOcclusion(out.boxes);
    if (issues.length > 0) {
      warnings.push(`图 ${spec.no || ''} 有 ${issues.length} 处遮挡，已降级为文字`);
      return null;
    }
    return spec;
  } catch (err) {
    warnings.push(`图 ${spec.no || ''} 渲染失败：${err.message}`);
    return null;
  }
}

export function composeBook({ title, understanding, script, figures, depth = '通勤', model = '' }) {
  const warnings = [];
  const blocks = script.blocks || [];
  const isStudy = depth === '学习';
  const argument = understanding.argument || {};

  const cover = {
    type: 'cover',
    kicker: isStudy ? '图解书 · 学习版' : '图解书 · 通勤版',
    title,
    subtitle: argument.claim || '',
    meta: '',
    foot: '',
  };

  const open = {
    type: 'open',
    kicker: '开篇',
    title: title,
    lead: argument.claim || blocks[0]?.claim || '',
    body: (argument.steps || []).map((s, i) => `${i + 1}. ${s}`),
    figure: null,
    ip: { pose: 'neutral', text: '先看关系，再记结论。' },
  };

  const content = [];
  const tocEntries = [];

  blocks.forEach((block, i) => {
    let fig = safeFigure(figures[i], warnings);
    if (fig && !fig.no) fig = { ...fig, no: String(i + 1) };
    if (fig) {
      const layout = fig.type === 'scene'
        ? 'hero'
        : fig.type === 'sequence'
          ? 'strip'
          : ['compare', 'matrix', 'pyramid', 'funnel', 'state-machine'].includes(fig.type)
            ? 'split'
            : ['timeline', 'quantity', 'flow'].includes(fig.type)
              ? 'strip'
              : 'block';
      fig = { ...fig, layout };
    }

    // 面板太多的场景图，拆成两张，每张不超过 3 格，避免缩得太小
    let figs = [fig];
    if (fig && fig.type === 'scene' && Array.isArray(fig.panels) && fig.panels.length > 4) {
      figs = [
        { ...fig, panels: fig.panels.slice(0, 3) },
        {
          ...fig,
          panels: fig.panels.slice(3),
          title: fig.title ? `${fig.title}（续）` : undefined,
          caption: fig.caption ? `${fig.caption}（续）` : undefined,
        },
      ];
    }

    const base = {
      kicker: `观点 ${String(i + 1).padStart(2, '0')}`,
      title: block.title || block.claim,
      lead: block.claim,
      figure: figs[0],
      ip: block.voice ? { pose: POSES[i % POSES.length], text: block.voice } : null,
    };

    tocEntries.push({ name: base.title, page: 4 + content.length });

    const examples = (block.examples && block.examples.length > 0
      ? block.examples
      : [block.analogy || block.prose?.[1] || '']
    ).filter(Boolean);
    if (examples.length === 0) examples.push('结合你自己的经历想一想。');

    if (isStudy) {
      if (figs.length > 1) {
        figs.forEach((f, k) => {
          content.push({ type: 'plate', ...base, figure: f, ip: k === 0 ? base.ip : null });
        });
        content.push({
          type: 'study',
          ...base,
          figure: null,
          define: block.definition || block.prose?.[0] || block.claim,
          example: examples,
          think: block.question || '你能举一个自己的例子吗？',
        });
      } else {
        const textLen =
          (block.definition || '').length +
          (block.examples || []).join('').length +
          (block.think || block.question || '').length;
        const sideTypes = ['concept-map','mind-map','matrix','compare','flow','timeline','quantity','pyramid','funnel','causal-chain'];
        const type = figs[0]?.type;
        content.push({
          type: sideTypes.includes(type) && textLen < 220 ? 'study-side' : 'study',
          ...base,
          figure: figs[0],
          define: block.definition || block.prose?.[0] || block.claim,
          example: examples,
          think: block.question || block.think || '你能举一个自己的例子吗？',
        });
      }
    } else {
      figs.forEach((f) => {
        content.push({ type: 'plate', ...base, figure: f, body: [], remember: '' });
      });
    }
  });

  const summaryFigure = buildSummary(understanding, warnings);
  const summary = {
    type: 'summary',
    kicker: '收束',
    title: '把这一章连起来',
    lead: argument.claim || '',
    figure: summaryFigure || undefined,
    remember:
      (argument.steps && argument.steps.length > 0
        ? argument.steps.slice(0, 3).join(' → ')
        : blocks
            .slice(0, 3)
            .map((b) => b.claim)
            .join(' → ')) || '回到第一页，再看一遍图。',
  };

  const toc = {
    type: 'toc',
    lead: '每页只讲一个观点：一句话主张、一张图、一个例子。',
    quote: (understanding.quotables || [])[0] || '',
    items: tocEntries,
  };

  return { pages: [cover, toc, open, ...content, summary], warnings };
}

function buildSummary(understanding, warnings) {
  const concepts = (understanding.concepts || []).slice(0, 4);
  if (concepts.length < 2) return null;
  const idOf = new Map(concepts.map((c, i) => [c.name, `c${i}`]));
  const nodes = concepts.map((c, i) => ({
    id: `c${i}`,
    label: c.name,
    fill: i === 0 ? folio.accentSoft : undefined,
  }));
  const edges = (understanding.relations || [])
    .filter((r) => idOf.has(r.from) && idOf.has(r.to))
    .map((r) => ({ from: idOf.get(r.from), to: idOf.get(r.to), label: r.kind }));
  if (edges.length === 0) return null;
  return safeFigure(
    {
      type: 'concept-map',
      no: '总结',
      title: '这一章的概念关系',
      caption: '这一章的概念关系。',
      nodes,
      edges,
    },
    warnings,
  );
}
