import { renderFigure } from './book.js';

const pad2 = (n) => String(n).padStart(2, '0');

function yamlQuote(value) {
  return `"${String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, ' ')}"`;
}

function safeFile(name) {
  const cleaned = String(name || 'chapter')
    .replace(/[\\/:*?"<>|\n]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);
  return cleaned || 'chapter';
}

function escapeAlt(text) {
  return String(text || '').replace(/[[\]]/g, (ch) => `\\${ch}`);
}

export function frontmatter({ title, tags, created, updated, summary, series, seriesOrder, cover }) {
  const lines = [
    '---',
    `title: ${yamlQuote(title)}`,
    'kind: article',
    'status: draft',
  ];
  if (summary) lines.push(`abstract: ${yamlQuote(summary)}`);
  if (series) lines.push(`series: ${yamlQuote(series)}`);
  if (seriesOrder) lines.push(`seriesOrder: ${seriesOrder}`);
  if (cover) lines.push(`cover: ${yamlQuote(cover)}`);
  lines.push(
    `tags: ${JSON.stringify(tags.filter(Boolean))}`,
    `created: ${yamlQuote(new Date(created).toISOString())}`,
    `updated: ${yamlQuote(new Date(updated).toISOString())}`,
    '---',
    '',
  );
  return lines.join('\n');
}

function renderChapter({ title, job, figMap, level, imagePrefix }) {
  const h = (n) => '#'.repeat(n);
  const blocks = job.script?.blocks || [];
  const argument = job.understanding?.argument || {};
  const lines = [`${h(level)} ${title}`, ''];

  if (argument.claim) lines.push(`> ${argument.claim}`, '');
  if (Array.isArray(argument.steps) && argument.steps.length) {
    lines.push('**这一章怎么走**', '');
    argument.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
    lines.push('');
  }

  blocks.forEach((block, i) => {
    const heading = block.title || block.claim || `观点 ${i + 1}`;
    lines.push(`${h(level + 1)} ${pad2(i + 1)} · ${heading}`, '');
    if (block.claim) lines.push(`> ${block.claim}`, '');

    for (const paragraph of block.prose || []) {
      if (paragraph) lines.push(paragraph, '');
    }

    const asset = figMap.get(i);
    if (asset) {
      lines.push(`![${escapeAlt(asset.alt)}](${imagePrefix}${asset.path})`, '');
      if (asset.caption) lines.push(`*图 ${asset.no}：${asset.caption}*`, '');
    }

    if (block.definition) lines.push(`**定义**：${block.definition}`, '');
    if (Array.isArray(block.examples) && block.examples.length) {
      lines.push('**例子**', '');
      for (const example of block.examples) lines.push(`- ${example}`);
      lines.push('');
    }
    if (block.analogy) lines.push(`**类比**：${block.analogy}`, '');
    if (block.question) lines.push(`**想一想**：${block.question}`, '');
    if (block.recap) lines.push(`**记住**：${block.recap}`, '');
    if (block.voice) lines.push(`> ${block.voice}`, '');
  });

  lines.push(`${h(level + 1)} 本章小结`, '');
  for (const block of blocks) {
    const heading = block.title || block.claim;
    if (heading) lines.push(`- **${heading}**：${block.claim || ''}`);
  }
  lines.push('');

  return lines.join('\n');
}

/**
 * 把整本/单章转成 Markdown 与图片资源。
 * rasterize(svg, width, height) 返回 PNG Buffer 时优先用 PNG，否则保留 SVG。
 */
export async function buildMarkdownBundle({
  book,
  chapters,
  rasterize = async () => null,
  now = Date.now(),
  cover = '',
}) {
  const assets = [];
  const prepared = [];

  for (let ci = 0; ci < chapters.length; ci += 1) {
    const chapter = chapters[ci];
    const blocks = chapter.job?.script?.blocks || [];
    const figures = chapter.job?.figures || [];
    const figMap = new Map();

    for (let bi = 0; bi < Math.min(blocks.length, figures.length); bi += 1) {
      const figure = figures[bi];
      if (!figure) continue;
      let out;
      try {
        out = renderFigure(figure);
      } catch {
        continue;
      }
      if (!out?.svg) continue;

      const base = `ch${pad2(ci + 1)}-f${pad2(bi + 1)}`;
      let filename = `${base}.svg`;
      let data = out.svg;
      const png = await rasterize(out.svg, out.width || 600, out.height || 400);
      if (png) {
        filename = `${base}.png`;
        data = png;
      }
      assets.push({ name: filename, data });
      figMap.set(bi, {
        path: filename,
        alt: figure.title || blocks[bi].title || `图 ${bi + 1}`,
        caption: figure.caption || '',
        no: figure.no || String(bi + 1),
      });
    }

    prepared.push({ ...chapter, blocks, figMap });
  }

  const usedPng = assets.length > 0 && assets.every((a) => a.name.endsWith('.png'));
  const markdowns = [];

  for (let ci = 0; ci < prepared.length; ci += 1) {
    const chapter = prepared[ci];
    const created = chapter.job.created || book.created || now;
    const body = frontmatter({
      title: chapter.title,
      tags: [book.title, '图解书'],
      created,
      updated: now,
      summary: chapter.job?.understanding?.argument?.claim || '',
      series: book.title,
      seriesOrder: ci + 1,
    });
    markdowns.push({
      name: `chapters/${pad2(ci + 1)}.md`,
      content: `${body}${renderChapter({
        title: chapter.title,
        job: chapter.job,
        figMap: chapter.figMap,
        level: 1,
        imagePrefix: '../images/',
      })}`,
    });
  }

  const toc = prepared
    .map((chapter, i) => `${i + 1}. ${chapter.title}`)
    .join('\n');
  const bookBody = prepared
    .map((chapter) =>
      renderChapter({
        title: chapter.title,
        job: chapter.job,
        figMap: chapter.figMap,
        level: 2,
        imagePrefix: 'images/',
      }),
    )
    .join('\n---\n\n');
  const summary =
    book.summary ||
    prepared[0]?.job?.understanding?.argument?.claim ||
    '';

  const bookMd = `${frontmatter({
    title: book.title,
    tags: ['图解书', '读书笔记'],
    created: book.created || now,
    updated: now,
    summary,
    cover,
  })}# ${book.title}

${summary ? `> ${summary}\n\n` : ''}## 目录

${toc}

---

${bookBody}`;

  markdowns.unshift({ name: 'book.md', content: bookMd });
  return { files: assets, markdowns, usedPng };
}
