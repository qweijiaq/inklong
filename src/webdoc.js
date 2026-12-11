import { renderFigure } from './figures/index.js';
import { readAssistHtml, readAssistScript } from './read-assist.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function figureBlock(fig, fallbackName = '', sectionId = '') {
  if (!fig) return '';
  const title = fig.title ? `<div class="doc-figure-title">${esc(fig.title)}</div>` : '';
  const caption = fig.caption
    ? `<figcaption><span>图 ${esc(fig.no || '')}</span>${esc(fig.caption)}</figcaption>`
    : '';
  const label = fig.title || fig.caption || fallbackName || '插图';
  // 场景图走生图：优先用「生图 + SVG 批注叠加」的合成图，文字由程序控制不出错。
  if (typeof fig.composedSvg === 'string' && /^<svg/.test(fig.composedSvg.trim())) {
    return `<figure class="doc-figure" aria-label="${esc(label)}">${title}<div class="doc-figure-frame">${fig.composedSvg}</div>${caption}</figure>`;
  }
  if (typeof fig.image === 'string' && /^data:image\//.test(fig.image)) {
    return `<figure class="doc-figure doc-figure-photo" aria-label="${esc(label)}">${title}<div class="doc-figure-frame"><img src="${fig.image}" alt="${esc(label)}" loading="lazy" /></div>${caption}</figure>`;
  }
  try {
    const out = renderFigure({ ...fig, ariaName: fig.ariaName || fallbackName });
    return `<figure class="doc-figure" aria-label="${esc(label)}">${title}<div class="doc-figure-frame">${out.svg}</div>${caption}</figure>`;
  } catch (err) {
    console.warn(
      `[webdoc] 插图渲染失败，已跳过：section=${sectionId || '?'} figure=${fig.no || '?'} type=${fig.type || '?'}`,
      err && err.message ? err.message : err,
    );
    return '';
  }
}

function proseBlock(lines) {
  const list = Array.isArray(lines) ? lines : [lines];
  return list.filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
}

function renderSection(section) {
  if (section.type === 'chapter') {
    return `<section class="doc-chapter" id="${esc(section.id)}" data-section>
      <div class="doc-chapter-kicker">${esc(section.kicker || '篇章')}</div>
      <h2>${esc(section.title)}</h2>
      ${section.claim ? `<p class="doc-chapter-lead">${esc(section.claim)}</p>` : ''}
    </section>`;
  }
  const layout = ['sticky', 'split', 'wide', 'text'].includes(section.layout) ? section.layout : 'wide';
  const fig = figureBlock(section.figure, section.claim || section.title, section.id);
  return `<section class="doc-section layout-${layout}" id="${esc(section.id)}" data-section>
    <header class="doc-section-head">
      <div class="doc-kicker">${esc(section.kicker || '')}${section.check ? '<span class="doc-check-flag" title="' + esc(section.check) + '">待核实</span>' : ''}</div>
      <h2>${esc(section.title || '')}</h2>
      ${section.claim ? `<p class="doc-claim">${esc(section.claim)}</p>` : ''}
      ${section.check ? `<p class="doc-section-check">${esc(section.check)}</p>` : ''}
    </header>
    <div class="doc-grid">
      ${fig ? `<div class="doc-figure-col">${fig}</div>` : ''}
      <div class="doc-text-col">
        ${proseBlock(section.prose)}
        ${section.voice ? `<blockquote class="doc-quote">${esc(section.voice)}</blockquote>` : ''}
        ${section.definition ? `<aside class="doc-definition"><span>定义</span><p>${esc(section.definition)}</p></aside>` : ''}
        ${
          section.examples?.length
            ? `<div class="doc-examples"><span>例子</span><ul>${section.examples.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`
            : ''
        }
        ${section.think ? `<aside class="doc-question"><span>想一想</span><p>${esc(section.think)}</p></aside>` : ''}
        ${section.remember ? `<div class="doc-remember"><span>记住</span><p>${esc(section.remember)}</p></div>` : ''}
      </div>
    </div>
  </section>`;
}

function renderClosing(closing) {
  if (!closing) return '';
  return `<section class="doc-closing" id="closing" data-section>
    <div class="doc-kicker">收束</div>
    <h2>${esc(closing.title || '把这一篇连起来')}</h2>
    ${closing.lead ? `<p class="doc-claim">${esc(closing.lead)}</p>` : ''}
    ${closing.figure ? `<div class="doc-closing-figure">${figureBlock(closing.figure, closing.lead || closing.title, 'closing')}</div>` : ''}
    ${closing.remember ? `<div class="doc-takeaway"><span>带走这一句</span><p>${esc(closing.remember)}</p></div>` : ''}
  </section>`;
}

function renderSources(sources, uncertain) {
  if ((!sources || sources.length === 0) && (!uncertain || uncertain.length === 0)) return '';
  return `<footer class="doc-sources">
    <div class="doc-kicker">来源与说明</div>
    ${
      sources?.length
        ? `<ul>${sources.map((s) => `<li>${esc(s.title)}${s.note ? `<span>${esc(s.note)}</span>` : ''}</li>`).join('')}</ul>`
        : ''
    }
    ${
      uncertain?.length
        ? `<div class="doc-uncertain"><b>待核实 / 有争议</b>${uncertain.map((u) => `<p>${esc(u)}</p>`).join('')}</div>`
        : ''
    }
  </footer>`;
}

export function renderWebDoc(doc, meta = {}) {
  const title = meta.title || doc.title || '墨卷';
  const description = meta.description || doc.dek || doc.summary || title;
  const sections = doc.sections || [];
  const sectionCount = sections.length;
  const readMinutes = doc.meta?.readMinutes || 5;
  const model = doc.meta?.model || '';
  const ogImage = meta.ogImage || '';
  const toc = sections
    .map((s) => `<li><a href="#${esc(s.id)}"><span>${esc(s.number || '')}</span>${esc(s.title)}</a></li>`)
    .join('');
  const body = sections.map(renderSection).join('');
  const sources = renderSources(doc.sources, doc.uncertain);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#f4f3ee">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${ogImage ? `<meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="stylesheet" href="webdoc.css">
<script>document.documentElement.classList.add('js');
try {
  var t = localStorage.getItem('doc-theme');
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
} catch (e) {}</script>
</head>
<body>
<div class="read-progress" aria-hidden="true"><i></i></div>
<main class="doc" id="top">
  <header class="doc-hero">
    <div class="hero-kicker">墨卷</div>
    <h1>${esc(title)}</h1>
    ${doc.dek ? `<p class="hero-dek">${esc(doc.dek)}</p>` : ''}
    <div class="hero-meta">
      <span>${sectionCount} 节</span>
      <span>约 ${readMinutes} 分钟</span>
      ${model ? `<span>${esc(model)}</span>` : ''}
    </div>
    <a class="hero-scroll" href="#doc-start">开始读 <span>↓</span></a>
  </header>

  <nav class="doc-toc" id="doc-start" aria-label="文章目录">
    <div class="doc-toc-inner">
      <a class="doc-toc-brand" href="#top">${esc(title)}</a>
      <ol>${toc}</ol>
    </div>
  </nav>

  <article class="doc-body">
    ${body}
    ${renderClosing(doc.closing)}
    ${sources}
  </article>
</main>
<button class="theme-toggle" id="theme-toggle" type="button" aria-label="切换明暗模式">◐</button>
${readAssistHtml()}
<script>
(() => {
  const bar = document.querySelector('.read-progress i');
  let ticking = false;
  const update = () => {
    ticking = false;
    const el = document.documentElement;
    const max = el.scrollHeight - el.clientHeight;
    bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, el.scrollTop / max) : 0) + ')';
  };
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  };
  document.addEventListener('scroll', onScroll, { passive: true });
  update();

  const links = [...document.querySelectorAll('.doc-toc a[href^="#"]')];
  const sections = links.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        links.forEach((a) => a.classList.toggle('is-current', a.getAttribute('href') === '#' + entry.target.id));
      }
    }, { rootMargin: '-35% 0px -55% 0px' });
    sections.forEach((s) => io.observe(s));
  }

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && 'IntersectionObserver' in window) {
    const reveal = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          reveal.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -10% 0px' });
    document.querySelectorAll('[data-section]').forEach((s) => reveal.observe(s));
  } else {
    document.querySelectorAll('[data-section]').forEach((s) => s.classList.add('is-visible'));
  }

  {
    ${readAssistScript}
  }
  const toggle = document.getElementById('theme-toggle');
  const meta = document.querySelector('meta[name="theme-color"]');
  const isDark = () =>
    document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
  const paint = () => {
    if (meta) meta.setAttribute('content', isDark() ? '#1a1a18' : '#f4f3ee');
    if (toggle) toggle.textContent = isDark() ? '◑' : '◐';
  };
  let saved = null;
  try {
    saved = localStorage.getItem('doc-theme');
  } catch {
    /* file:// 或隐私模式下读不到本地存储，跟着系统走就行 */
  }
  if (saved === 'dark' || saved === 'light') document.documentElement.dataset.theme = saved;
  paint();
  const forPrint = document.createElement('style');
  forPrint.textContent = 'html[data-theme="dark"].is-printing, html[data-theme="dark"].is-printing body { background: #f4f3ee; color: #1e1e1a; }';
  document.head.appendChild(forPrint);
  addEventListener('beforeprint', () => { document.documentElement.classList.add('is-printing'); });
  addEventListener('afterprint', () => { document.documentElement.classList.remove('is-printing'); });
  toggle?.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('doc-theme', next);
    } catch {
      /* 存不下就算了，不影响本次阅读 */
    }
    paint();
  });
})();
</script>
</body>
</html>`;
}
