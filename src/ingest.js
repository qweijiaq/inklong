import JSZip from 'jszip';

function clean(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\u00a0/g, ' ')
    .trim();
}

const MAX_PDF_PAGES = 600;
const MAX_EPUB_ENTRIES = 800;
const MAX_EPUB_BYTES = 40 * 1024 * 1024;

export async function pdfToText(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
  const pages = [];
  const total = Math.min(doc.numPages, MAX_PDF_PAGES);
  if (doc.numPages > MAX_PDF_PAGES) {
    pages.push(`（原书 ${doc.numPages} 页，只解析了前 ${MAX_PDF_PAGES} 页）`);
  }
  for (let i = 1; i <= total; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map((it) => it.str || '').join(''));
  }
  return clean(pages.join('\n\n'));
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(p|div|h[1-6]|li|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)));
}

export async function epubToText(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const container = await zip.file('META-INF/container.xml')?.async('string');
  let order = [];

  if (container) {
    const opfPath = (container.match(/full-path="([^"]+)"/) || [])[1];
    const opf = opfPath ? await zip.file(opfPath)?.async('string') : null;
    if (opf) {
      const base = opfPath.includes('/') ? `${opfPath.slice(0, opfPath.lastIndexOf('/'))}/` : '';
      const items = {};
      for (const m of opf.matchAll(/<item\b[^>]*id="([^"]+)"[^>]*href="([^"]+)"[^>]*\/?>/g)) {
        items[m[1]] = m[2];
      }
      for (const m of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
        if (items[m[1]]) order.push(base + items[m[1]]);
      }
    }
  }

  if (order.length === 0) {
    order = Object.keys(zip.files).filter((f) => /\.(x?html?|htm)$/i.test(f)).sort();
  }

  const parts = [];
  let unzipped = 0;
  let chars = 0;
  let scanned = 0;
  for (const path of order) {
    const file = zip.file(path);
    if (!file) continue;
    if (scanned >= MAX_EPUB_ENTRIES) {
      parts.push(`（章节文件过多，只解析了前 ${MAX_EPUB_ENTRIES} 个）`);
      break;
    }
    scanned += 1;
    // zip 炸弹防护：先查声明的解压体积，再防虚报逐块累计
    const declared = Number(file._data?.uncompressedSize) || 0;
    unzipped += declared;
    if (unzipped > MAX_EPUB_BYTES) throw new Error('EPUB 解压后内容过大，拒绝解析');
    const html = await file.async('string');
    if (html.length > declared + 1024) {
      unzipped += html.length - declared;
      if (unzipped > MAX_EPUB_BYTES) throw new Error('EPUB 解压后内容过大，拒绝解析');
    }
    const text = stripHtml(html);
    parts.push(text);
    chars += text.length;
    if (chars > 4_000_000) break;
  }
  return clean(parts.join('\n\n'));
}

const CHAPTER = /^[ \t\u3000]*(第[一二三四五六七八九十百千0-9]+章[^\n]{0,50}|Chapter\s+\d+[^\n]{0,50}|CHAPTER\s+\d+[^\n]{0,50})[ \t]*$/gm;
const SECTION = /^[ \t\u3000]*(第[一二三四五六七八九十百千0-9]+[章节篇][^\n]{0,50}|Chapter\s+\d+[^\n]{0,50}|CHAPTER\s+\d+[^\n]{0,50})[ \t]*$/gm;

// 目录里也会出现章节名。同名标题保留最后一次出现，正文标题就赢了。
function dedupeMarks(matches) {
  const byTitle = new Map();
  for (const match of matches) {
    const key = match[0].replace(/\s+/g, '');
    byTitle.set(key, match);
  }
  return [...byTitle.values()].sort((a, b) => a.index - b.index);
}

export function splitChapters(text) {
  const source = clean(text);
  const chapterMarks = dedupeMarks([...source.matchAll(CHAPTER)]);
  let marks = chapterMarks.length >= 2 ? chapterMarks : dedupeMarks([...source.matchAll(SECTION)]);
  if (marks.length >= 2) {
    const chapters = [];
    for (let i = 0; i < marks.length; i += 1) {
      const start = marks[i].index;
      const end = i + 1 < marks.length ? marks[i + 1].index : source.length;
      const title = marks[i][0].trim().slice(0, 60);
      const body = source.slice(start + marks[i][0].length, end).trim();
      if (body.length > 300) chapters.push({ title, text: body });
    }
    if (chapters.length > 0) return chapters;
  }

  // 没有明显章节标题：按长度切块
  const chunks = [];
  const size = 8000;
  for (let i = 0; i < source.length; i += size) {
    chunks.push({
      title: `第 ${chunks.length + 1} 段`,
      text: source.slice(i, i + size),
    });
  }
  return chunks.length ? chunks : [{ title: '全文', text: source }];
}
