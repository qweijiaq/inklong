import { buildMarkdownBundle } from './markdown.js';
import { buildFolioLayoutBundle } from './folio-layout.js';
import { rasterizeSvg } from './raster.js';

function stripFrontmatter(markdown) {
  return String(markdown).replace(/^---\n[\s\S]*?\n---\n/, '');
}

async function readError(res) {
  try {
    const data = await res.json();
    return data.error || data.message || JSON.stringify(data);
  } catch {
    return (await res.text().catch(() => '')) || `HTTP ${res.status}`;
  }
}

async function uploadImages(files, base, token) {
  const urls = new Map();
  for (const file of files) {
    if (!file.name.endsWith('.png')) {
      throw new Error('图片没有渲染成 PNG（本机可能没有 Chrome），无法上传到 folio');
    }
    const form = new FormData();
    form.append('file', new Blob([file.data], { type: 'image/png' }), file.name);
    const res = await fetch(`${base}/api/images`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
    if (!res.ok) throw new Error(`上传图片失败：${await readError(res)}`);
    const data = await res.json();
    const url = data.url || data.image?.url;
    if (!url) throw new Error(`图片上传成功但没有返回地址：${file.name}`);
    urls.set(file.name, url);
  }
  return urls;
}

function replaceImages(content, urls) {
  let out = content;
  for (const [name, url] of urls) {
    out = out.split(`../images/${name}`).join(url);
    out = out.split(`images/${name}`).join(url);
  }
  return out;
}

async function createDoc(base, token, payload) {
  const res = await fetch(`${base}/api/docs`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`创建草稿失败：${await readError(res)}`);
  const data = await res.json();
  return data.doc || data;
}

async function findOrCreateSeries(base, token, title, description) {
  const list = await fetch(`${base}/api/series`).then((r) => (r.ok ? r.json() : { items: [] }));
  const existing = (list.items || []).find((s) => s.title === title);
  if (existing) return existing;
  const res = await fetch(`${base}/api/series`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ title, description }),
  });
  if (!res.ok) throw new Error(`创建合集失败：${await readError(res)}`);
  const data = await res.json();
  return data.series || data;
}

/**
 * 把整本书发布到 folio。
 * mode=book：整本一篇草稿；mode=series：按章发布，自动创建/复用同名合集。
 */
export async function publishBookToFolio({
  book,
  chapters,
  baseUrl,
  token,
  fontPath,
  mode = 'series',
}) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (!base || !token) throw new Error('先在设置里填 folio 地址和 token');

  const summary =
    book.summary ||
    chapters[0]?.job?.understanding?.argument?.claim ||
    '';

  const bundle = await buildMarkdownBundle({
    book,
    chapters,
    rasterize: (svg, width, height) => rasterizeSvg(svg, width, height, { fontPath }),
  });
  const urls = await uploadImages(bundle.files, base, token);

  if (mode === 'book' || chapters.length <= 1) {
    const bookMd = bundle.markdowns.find((m) => m.name === 'book.md')?.content || '';
    const content = replaceImages(stripFrontmatter(bookMd), urls);
    const doc = await createDoc(base, token, {
      kind: 'article',
      status: 'draft',
      title: book.title,
      abstract: summary.slice(0, 500),
      content,
      tags: ['图解书', '读书笔记'],
    });
    return {
      mode: 'book',
      id: doc.id,
      url: doc.id ? `${base}/articles/${doc.id}` : base,
      images: urls.size,
      words: content.length,
    };
  }

  const series = await findOrCreateSeries(
    base,
    token,
    book.title,
    summary.slice(0, 500),
  );
  const chapterDocs = bundle.markdowns.filter((m) => m.name.startsWith('chapters/'));
  const items = [];
  for (let i = 0; i < chapters.length; i += 1) {
    const chapter = chapters[i];
    const md = chapterDocs[i];
    if (!md) continue;
    const content = replaceImages(stripFrontmatter(md.content), urls);
    const doc = await createDoc(base, token, {
      kind: 'article',
      status: 'draft',
      title: chapter.title,
      abstract: (chapter.job?.understanding?.argument?.claim || '').slice(0, 500),
      content,
      tags: [book.title, '图解书'],
      seriesID: series.id,
      seriesOrder: i + 1,
    });
    items.push({ id: doc.id, title: chapter.title, url: `${base}/articles/${doc.id}` });
  }

  return {
    mode: 'series',
    seriesId: series.id,
    seriesUrl: `${base}/series/${series.id}`,
    images: urls.size,
    items,
  };
}

/**
 * 发布保留布局的版本：内容是一个 html-book 围栏，插图是内联 SVG，不需要上传图片。
 */
export async function publishLayoutToFolio({
  book,
  chapters,
  baseUrl,
  token,
  outDir,
  mode = 'book',
}) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (!base || !token) throw new Error('先在设置里填 folio 地址和 token');

  const summary =
    book.summary ||
    chapters[0]?.job?.understanding?.argument?.claim ||
    '';
  const bundle = await buildFolioLayoutBundle({ book, chapters, outDir });
  const files = new Map(bundle.files.map((file) => [file.name, file.content]));

  if (mode === 'series' && chapters.length > 1) {
    const series = await findOrCreateSeries(base, token, book.title, summary.slice(0, 500));
    const items = [];
    for (let i = 0; i < chapters.length; i += 1) {
      const n = String(i + 1).padStart(2, '0');
      const content = files.get(`chapters-folio/${n}-body.md`);
      if (!content) continue;
      const chapter = chapters[i];
      const doc = await createDoc(base, token, {
        kind: 'article',
        status: 'draft',
        title: chapter.title,
        abstract: (chapter.job?.understanding?.argument?.claim || '').slice(0, 500),
        content,
        tags: [book.title, '图解书'],
        seriesID: series.id,
        seriesOrder: i + 1,
      });
      items.push({ id: doc.id, title: chapter.title, url: `${base}/articles/${doc.id}` });
    }
    return {
      mode: 'series',
      layout: true,
      seriesId: series.id,
      seriesUrl: `${base}/series/${series.id}`,
      items,
    };
  }

  const content =
    files.get('book-folio-body.md') ||
    files.get('chapters-folio/01-body.md') ||
    '';
  if (!content) throw new Error('没有生成布局版内容');
  const doc = await createDoc(base, token, {
    kind: 'article',
    status: 'draft',
    title: book.title,
    abstract: summary.slice(0, 500),
    content,
    tags: ['图解书', '读书笔记'],
  });
  return {
    mode: 'book',
    layout: true,
    id: doc.id,
    url: doc.id ? `${base}/articles/${doc.id}` : base,
  };
}
