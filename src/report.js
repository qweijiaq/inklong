/**
 * 精读报告排版：把视频/文章转写经「理解→讲稿→图」的产物，排成可扫读、可精读的 HTML 报告。
 * 两种模式：standard（逐节精读）/ brief（速览要点）。图复用我们的手绘 SVG + 场景生图。
 * 独立于 webdoc（教学式长文），卷面更紧凑、偏"摘要报告"。
 */
import { figureBlock } from './webdoc.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function standardBody(sections) {
  return sections.map((s) => {
    const fig = s.figure ? figureBlock(s.figure, s.title || s.claim || '', s.id) : '';
    return `<section class="rp-section">
      <div class="rp-sec-head">
        <span class="rp-no">${esc(s.number || '')}</span>
        <h2>${esc(s.title || '')}</h2>
      </div>
      ${s.claim ? `<p class="rp-claim">${esc(s.claim)}</p>` : ''}
      ${fig}
      <div class="rp-prose">${(s.prose || []).map((p) => `<p>${esc(p)}</p>`).join('')}</div>
      ${s.definition ? `<div class="rp-def"><b>要点</b>${esc(s.definition)}</div>` : ''}
      ${s.remember ? `<div class="rp-remember">${esc(s.remember)}</div>` : ''}
      ${s.check ? `<p class="rp-check">${esc(s.check)}</p>` : ''}
    </section>`;
  }).join('');
}

function briefBody(sections) {
  // 速览：每节压成一行主张 + 可选图，整体更短。
  const items = sections.map((s, i) => `<li>
    <div class="rp-brief-claim"><span class="rp-no">${esc(s.number || String(i + 1))}</span>${esc(s.claim || s.title || '')}</div>
    ${s.remember ? `<div class="rp-brief-note">${esc(s.remember)}</div>` : ''}
  </li>`).join('');
  const figs = sections.filter((s) => s.figure).slice(0, 3)
    .map((s, i) => figureBlock({ ...s.figure, no: String(i + 1) }, s.title || '', `b-${i}`)).join('');
  return `<ol class="rp-brief-list">${items}</ol>
    ${figs ? `<div class="rp-brief-figs"><div class="rp-kicker">几张关键的图</div>${figs}</div>` : ''}`;
}

export function renderReport(doc, meta = {}) {
  const mode = ['brief', 'text'].includes(meta.mode) ? meta.mode : 'standard';
  const kicker = mode === 'brief' ? '速览报告' : mode === 'text' ? '纯文字报告' : '精读报告';
  const title = meta.title || doc.title || '阅读报告';
  const sections = doc.sections || [];
  const sourceLine = [meta.platformName, meta.sourceUrl].filter(Boolean).join(' · ');
  const dek = meta.dek || doc.dek || '';
  const readMin = doc.meta?.readMinutes || 5;

  const sources = (doc.sources || []).map((s) => `<li>${esc(s.title)}${s.note ? `<span>${esc(s.note)}</span>` : ''}</li>`).join('');
  const uncertain = (doc.uncertain || []).map((u) => `<p>${esc(u)}</p>`).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="auto">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(dek)}">
<meta name="theme-color" content="#f4f3ee">
<link rel="stylesheet" href="report.css">
</head>
<body>
<div class="read-progress" aria-hidden="true"><i></i></div>
<main class="rp">
  <header class="rp-hero">
    <div class="rp-kicker">${kicker}</div>
    <h1>${esc(title)}</h1>
    ${dek ? `<p class="rp-dek">${esc(dek)}</p>` : ''}
    <div class="rp-meta">
      <span>${sections.length} 节</span>
      <span>约 ${readMin} 分钟</span>
      ${sourceLine ? `<span>${esc(sourceLine)}</span>` : ''}
    </div>
    <button class="rp-theme" type="button" aria-label="切换深浅色">☾</button>
  </header>
  <article class="rp-body">
    ${mode === 'brief' ? briefBody(sections) : standardBody(sections)}
  </article>
  ${(sources || uncertain) ? `<footer class="rp-sources">
    <div class="rp-kicker">来源与说明</div>
    ${sources ? `<ul>${sources}</ul>` : ''}
    ${uncertain ? `<div class="rp-uncertain"><b>待核实</b>${uncertain}</div>` : ''}
  </footer>` : ''}
</main>
<script>
(() => {
  const bar = document.querySelector('.read-progress i');
  let tick = false;
  addEventListener('scroll', () => {
    if (tick) return;
    tick = true;
    requestAnimationFrame(() => {
      const h = document.documentElement;
      const p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight);
      bar.style.transform = 'scaleX(' + Math.min(1, Math.max(0, p)) + ')';
      tick = false;
    });
  }, { passive: true });
  const saved = localStorage.getItem('rp-theme');
  const root = document.documentElement;
  const apply = (t) => {
    root.dataset.theme = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    document.querySelector('.rp-theme').textContent = root.dataset.theme === 'dark' ? '☀' : '☾';
  };
  apply(saved || 'auto');
  document.querySelector('.rp-theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('rp-theme', next);
    apply(next);
  });
})();
</script>
</body>
</html>`;
}
