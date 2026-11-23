import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontmatter } from './markdown.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE = '.book-embed';

function scopeSelector(raw) {
  const full = raw.trim();
  if (!full) return '';
  if (full === 'html, body') return SCOPE;
  return full
    .split(',')
    .map((part) => {
      const s = part.trim();
      if (!s) return '';
      if (s.startsWith('html[data-theme="dark"]')) {
        const rest = s.slice('html[data-theme="dark"]'.length).trim();
        return `html[data-theme="dark"] ${SCOPE}${rest ? ` ${rest}` : ''}`;
      }
      if (s === ':root' || s === 'html' || s === 'body') return SCOPE;
      if (s.startsWith(SCOPE)) return s;
      return `${SCOPE} ${s}`;
    })
    .filter(Boolean)
    .join(', ');
}

/**
 * 把 print.css 收敛到 .book-embed 作用域内，避免污染 folio 的其他页面。
 * print.css 使用扁平选择器和 @media，不需要完整 CSS 解析器。
 */
export function scopeBookCss(css) {
  const src = String(css).replace(/\/\*[\s\S]*?\*\//g, '');
  let out = '';
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open < 0) {
      out += src.slice(i);
      break;
    }
    const rawSelector = src.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === '{') depth += 1;
      else if (src[j] === '}') depth -= 1;
      j += 1;
    }
    const body = src.slice(open + 1, j - 1);
    i = j;

    if (!rawSelector) continue;
    if (
      rawSelector.startsWith('@font-face') ||
      rawSelector.startsWith('@page') ||
      rawSelector.startsWith('@keyframes')
    ) {
      continue;
    }
    if (rawSelector.startsWith('@media')) {
      if (/print/i.test(rawSelector)) continue;
      out += `${rawSelector}{${scopeBookCss(body)}}\n`;
      continue;
    }
    if (rawSelector.startsWith('@supports')) {
      out += `${rawSelector}{${scopeBookCss(body)}}\n`;
      continue;
    }
    if (rawSelector.startsWith('@')) continue;
    out += `${scopeSelector(rawSelector)}{${body}}\n`;
  }
  return out.replace(/\n{3,}/g, '\n\n');
}

function extractBookMain(html) {
  const match = String(html).match(/<main class="book">([\s\S]*?)<\/main>/);
  if (!match) throw new Error('找不到书的正文结构');
  return `<main class="book">${match[1]}</main>`;
}

function htmlFence(html) {
  return '````html-book\n' + html + '\n````\n';
}

function layoutHtml(main, css) {
  return `<style>\n${css}\n</style>\n<div class="${SCOPE.slice(1)}">\n${main}\n</div>`;
}

/**
 * 生成 folio 布局版：原始 HTML 结构 + 作用域 CSS，放在 html-book 围栏里。
 * folio 需要给这个围栏放行原始 HTML（见 folio web/src/utils/markdown.js）。
 */
export async function buildFolioLayoutBundle({ book, chapters, outDir, now = Date.now() }) {
  const rawCss = await readFile(path.join(root, 'src', 'print.css'), 'utf8');
  const css =
    scopeBookCss(rawCss) +
    `\n${SCOPE}{margin:1.6em 0;}\n${SCOPE} .book{max-width:none;padding:0 0 32px;}\n${SCOPE} .cover{min-height:420px;}\n${SCOPE} .page{scroll-margin-top:90px;}\n${SCOPE} .page.divider{min-height:0;padding:64px 0;}\n`;

  const summary =
    book.summary ||
    chapters[0]?.job?.understanding?.argument?.claim ||
    '';
  const files = [];
  const bodyOnly = [];

  if (book.id) {
    const bookHtml = await readFile(path.join(outDir, `book-${book.id}.html`), 'utf8');
    const main = extractBookMain(bookHtml);
    const body = layoutHtml(main, css);
    files.push({
      name: 'book-folio.md',
      content: `${frontmatter({
        title: book.title,
        tags: ['图解书', '读书笔记'],
        created: book.created || now,
        updated: now,
        summary,
      })}${htmlFence(body)}`,
    });
    bodyOnly.push({ name: 'book-folio-body.md', content: htmlFence(body) });
  }

  for (let i = 0; i < chapters.length; i += 1) {
    const chapter = chapters[i];
    const file = path.join(outDir, `generated-${chapter.job.id}-study.html`);
    let html;
    try {
      html = await readFile(file, 'utf8');
    } catch {
      continue;
    }
    const main = extractBookMain(html);
    const body = layoutHtml(main, css);
    const content = `${frontmatter({
      title: chapter.title,
      tags: [book.title, '图解书'],
      created: chapter.job.created || book.created || now,
      updated: now,
      summary: chapter.job?.understanding?.argument?.claim || '',
      series: book.title,
      seriesOrder: i + 1,
    })}${htmlFence(body)}`;
    files.push({ name: `chapters-folio/${String(i + 1).padStart(2, '0')}.md`, content });
    bodyOnly.push({
      name: `chapters-folio/${String(i + 1).padStart(2, '0')}-body.md`,
      content: htmlFence(body),
    });
  }

  return { files: [...files, ...bodyOnly], cssLength: css.length };
}
