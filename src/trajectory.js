import { renderIcon } from './icons.js';
import { folioDark, trajectoryTheme, trajectoryThemeNames } from './theme.js';
import { layoutRoute, layoutRelations } from './trajectory-figure-layout.js';
import { readAssistHtml, readAssistScript } from './read-assist.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function themeName(theme) {
  return trajectoryThemeNames.includes(theme) ? theme : 'terracotta';
}

// 折行前先按字符裁短，超出长度用省略号收尾，别把标题生生截断成半截词。
function clip(value, max) {
  const chars = Array.from(String(value || ''));
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
}

function routeMap(stops, range) {
  const cols = 4;
  const width = 1000;
  const left = 40;
  const cellW = (width - left * 2) / cols;
  const cellH = 150;
  const rows = Math.ceil(stops.length / cols);
  const top = 48;
  const height = Math.max(260, top + (rows - 1) * cellH + 76);
  const points = stops.map((stop, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const x = left + (row % 2 === 0 ? col : cols - 1 - col) * cellW + cellW / 2;
    const y = top + row * cellH + (col % 2 === 0 ? 0 : 16);
    return { ...stop, x, y, i, row, col };
  });

  let d = '';
  points.forEach((p, i) => {
    if (i === 0) {
      d += `M${p.x},${p.y}`;
      return;
    }
    const prev = points[i - 1];
    if (prev.row !== p.row) {
      const dir = prev.col >= cols / 2 ? 1 : -1;
      const bulge = prev.x + dir * 130;
      d += ` C${bulge},${prev.y} ${bulge},${p.y} ${p.x},${p.y}`;
      return;
    }
    const midX = (prev.x + p.x) / 2;
    d += ` C${midX},${prev.y} ${midX},${p.y} ${p.x},${p.y}`;
  });

  const nodes = points.map((p, i) => {
    const label = clip(p.title, 12);
    const date = String(p.date || '').slice(0, 10);
    const last = i === points.length - 1;
    // --i 交给 trajectory.css 算入场节拍，站数再多也依次错开。
    return `<a class="route-link" href="#stop-${String(i + 1).padStart(2, '0')}" aria-label="跳到第 ${i + 1} 站"><g class="route-node${last ? ' is-last' : ''}" style="--i:${i}">
      <circle cx="${p.x}" cy="${p.y}" r="7" fill="var(--paper)" stroke="var(--accent)" stroke-width="2.4"/>
      <circle cx="${p.x}" cy="${p.y}" r="2.4" fill="var(--accent)"/>
      <text x="${p.x}" y="${p.y - 20}" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="11" letter-spacing=".06em" fill="var(--accent)">${esc(date)}</text>
      <text x="${p.x}" y="${p.y + 31}" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="13" fill="var(--ink)">${esc(label)}</text>
    </g></a>`;
  }).join('');

  return `<svg class="route-map" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(`${stops.length} 站轨迹 · ${range}`)}">
    <path class="route-path" d="${d}" pathLength="1" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" opacity=".7"/>
    ${nodes}
  </svg>`;
}

function icon(name, size = 24) {
  if (!name) return '';
  try {
    const out = renderIcon(name, 12, 12, 24, { color: 'var(--accent)' });
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${out.svg}</svg>`;
  } catch {
    return '';
  }
}

function titleMarkup(title) {
  const s = String(title || '');
  const i = s.indexOf('：');
  if (i > 0 && i < s.length - 1 && s.length - i - 1 >= 2) {
    return `${esc(s.slice(0, i))}：<span class="traj-title-sub">${esc(s.slice(i + 1))}</span>`;
  }
  return esc(s);
}

function readingMinutes(stops) {
  const chars = stops.reduce((n, s) => n
    + (s.title || '').length
    + (s.detail || '').length
    + (s.body || []).join('').length
    + (s.facts || []).reduce((m, f) => m + (f.label || '').length + f.value.length, 0)
    + (s.works || []).reduce((m, w) => m + w.title.length + (w.note || '').length, 0)
    + (s.quote || '').length
    + (s.excerpt?.lines || []).join('').length
    + (s.aside || '').length, 0);
  return Math.max(5, Math.round(chars / 360));
}

function chapterBlock(ch) {
  return `<section class="traj-era" data-reveal>
    <div class="traj-era-inner">
      <span class="traj-era-label">${esc(ch.label)}</span>
      ${ch.range ? `<span class="traj-era-range">${esc(ch.range)}</span>` : ''}
      ${ch.note ? `<p>${esc(ch.note)}</p>` : ''}
      ${ch.quote ? `<blockquote class="traj-era-quote">“${esc(ch.quote)}”${ch.quoteBy ? `<cite>— ${esc(ch.quoteBy)}</cite>` : ''}</blockquote>` : ''}
    </div>
  </section>`;
}

function excerptBlock(ex) {
  if (ex.kind === 'code') {
    return `<pre class="traj-code"><code>${ex.lines.map(esc).join('\n')}</code></pre>`;
  }
  const cite = [ex.title, ex.by].filter(Boolean).join(' · ');
  return `<blockquote class="traj-poem">${ex.lines.map((l) => `<span>${esc(l)}</span>`).join('')}${cite ? `<cite>${esc(cite)}</cite>` : ''}</blockquote>`;
}

function routeFigure(fig) {
  const layout = layoutRoute(fig);
  const { width: W, height: H, nodes: pts } = layout;
  let d = `M${pts[0].cx},${pts[0].cy}`;
  const segs = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1x = p1.cx + (p2.cx - p0.cx) / 6;
    const c1y = p1.cy + (p2.cy - p0.cy) / 6;
    const c2x = p2.cx - (p3.cx - p1.cx) / 6;
    const c2y = p2.cy - (p3.cy - p1.cy) / 6;
    d += ` C${c1x},${c1y} ${c2x},${c2y} ${p2.cx},${p2.cy}`;
    // 记下这一段的三次贝塞尔，给箭头在曲线上取点用
    segs.push({ x0: p1.cx, y0: p1.cy, x1: c1x, y1: c1y, x2: c2x, y2: c2y, x3: p2.cx, y3: p2.cy });
  }
  const dots = pts.map((p) => `<g>
    <circle cx="${p.cx}" cy="${p.cy}" r="5.5" fill="var(--paper)" stroke="var(--accent)" stroke-width="2"/>
    <circle cx="${p.cx}" cy="${p.cy}" r="2" fill="var(--accent)"/>
  </g>`).join('');
  // 箭头沿曲线本身摆放：取 t=0.5 的点与切线，确保落在虚线上、朝向正确
  const arrows = segs.map((s) => {
    const t = 0.42;
    const u = 1 - t;
    const bx = u * u * u * s.x0 + 3 * u * u * t * s.x1 + 3 * u * t * t * s.x2 + t * t * t * s.x3;
    const by = u * u * u * s.y0 + 3 * u * u * t * s.y1 + 3 * u * t * t * s.y2 + t * t * t * s.y3;
    const tx = 3 * u * u * (s.x1 - s.x0) + 6 * u * t * (s.x2 - s.x1) + 3 * t * t * (s.x3 - s.x2);
    const ty = 3 * u * u * (s.y1 - s.y0) + 6 * u * t * (s.y2 - s.y1) + 3 * t * t * (s.y3 - s.y2);
    const ang = Math.atan2(ty, tx) * 180 / Math.PI;
    return `<path d="M-5,-4 L2,0 L-5,4" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".85" transform="translate(${bx},${by}) rotate(${ang})"/>`;
  }).join('');
  const labels = layout.texts.map((t) => {
    const fill = t.role === 'year' ? 'var(--accent)' : 'var(--ink)';
    const weight = t.role === 'year' ? '' : ' font-weight="500"';
    return `<text x="${t.x}" y="${t.y}" font-family="PingFang SC, sans-serif" font-size="${t.size}"${weight} fill="${fill}" letter-spacing="${t.role === 'year' ? '.06em' : '0'}">${esc(t.content)}</text>`;
  }).join('');
  return `<svg class="traj-route" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(fig.title)}">
    <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="4 8" opacity=".7"/>
    ${arrows}
    ${dots}
    ${labels}
  </svg>`;
}

function splitFigure(fig) {
  const col = (side) => `<div class="traj-split-col">
    <span class="traj-split-label">${esc(side.label)}</span>
    ${side.items.map((it) => {
      const label = typeof it === 'string' ? it : it?.label || '';
      const note = typeof it === 'string' ? '' : it?.note || '';
      return `<b>${esc(label)}${note ? `<i>${esc(note)}</i>` : ''}</b>`;
    }).join('')}
  </div>`;
  return `<div class="traj-split">
    ${col(fig.left)}
    <div class="traj-split-mid"><i>⇄</i>${fig.centerLabel ? `<small>${esc(fig.centerLabel)}</small>` : ''}</div>
    ${col(fig.right)}
  </div>`;
}

function sequenceFigure(fig) {
  return `<ol class="traj-steps">${fig.steps.map((s, i) => `<li>
    <b>${String(i + 1).padStart(2, '0')}</b>
    <span>${esc(s.label)}</span>
    ${s.detail ? `<small>${esc(s.detail)}</small>` : ''}
  </li>`).join('')}</ol>`;
}

function relationsFigure(fig) {
  const layout = layoutRelations(fig);
  const { width: W, height: H } = layout;
  const byName = new Map(layout.nodes.map((n) => [n.name, n]));
  const edges = layout.edges.map((e) => ({ ...e, a: byName.get(e.from), b: byName.get(e.to) }));

  const lines = edges.map((e) => {
    const dx = e.b.cx - e.a.cx;
    const dy = e.b.cy - e.a.cy;
    const len = Math.hypot(dx, dy) || 1;
    const t = 0.5;
    const lx = e.a.cx + dx * t - (dy / len) * 12;
    const ly = e.a.cy + dy * t + (dx / len) * 12;
    // 边标签限长，避免长句被连线压住
    const label = e.label ? clip(e.label, 8) : '';
    return `<g>
      <line x1="${e.a.cx}" y1="${e.a.cy}" x2="${e.b.cx}" y2="${e.b.cy}" stroke="var(--line-strong)" stroke-width="1.2" opacity=".85"/>
      ${label ? `<text x="${lx}" y="${ly}" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="10" fill="var(--ink-faint)" stroke="var(--surface)" stroke-width="6" paint-order="stroke">${esc(label)}</text>` : ''}
    </g>`;
  }).join('');

  const dots = layout.nodes.map((n) => `<g>
    <circle cx="${n.cx}" cy="${n.cy}" r="6.5" fill="var(--paper)" stroke="var(--accent)" stroke-width="2"/>
    <circle cx="${n.cx}" cy="${n.cy}" r="2.2" fill="var(--accent)"/>
  </g>`).join('');

  const labels = layout.texts.map((t) => {
    const fill = t.role === 'note' ? 'var(--ink-faint)' : 'var(--ink)';
    const weight = t.role === 'note' ? '' : ' font-weight="500"';
    return `<text x="${t.x}" y="${t.y}" font-family="PingFang SC, sans-serif" font-size="${t.size}"${weight} fill="${fill}">${esc(t.content)}</text>`;
  }).join('');

  return `<svg class="traj-relations" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(fig.title)}">
    ${lines}
    ${dots}
    ${labels}
  </svg>`;
}

function worksFigure(fig) {
  return `<ol class="traj-works-line">${fig.items.map((w) => `<li data-certainty="${esc(w.certainty)}">
    <span class="traj-wl-year">${esc(w.year)}</span>
    <i class="traj-wl-dot" aria-hidden="true"></i>
    <b>${esc(w.title)}</b>
    ${w.note ? `<small>${esc(w.note)}</small>` : ''}
  </li>`).join('')}</ol>`;
}

function figureBlock(fig) {
  const body = fig.type === 'split' ? splitFigure(fig)
    : fig.type === 'sequence' ? sequenceFigure(fig)
    : fig.type === 'relations' ? relationsFigure(fig)
    : fig.type === 'works' ? worksFigure(fig)
    : routeFigure(fig);
  const hint = fig.type === 'route' ? '左右滑动看完整路线'
    : fig.type === 'relations' ? '左右滑动看完整关系'
    : '';
  return `<section class="traj-figure" data-reveal>
    <div class="traj-figure-head">
      <span class="traj-kicker">图解</span>
      <h3>${esc(fig.title)}</h3>
      ${fig.note ? `<p>${esc(fig.note)}</p>` : ''}
    </div>
    <div class="traj-figure-body">${body}</div>
    ${hint ? `<p class="traj-figure-hint">${hint}</p>` : ''}
  </section>`;
}

function stopBlock(stop, index, total, { allowCode = false } = {}) {
  const side = index % 2 === 0 ? 'left' : 'right';
  const no = String(index + 1).padStart(2, '0');
  const iconMarkup = stop.icon ? `<span class="traj-icon">${icon(stop.icon, 26)}</span>` : '';
  const numberLength = Array.from(String(stop.number || '')).length;
  const number = stop.number
    ? `<div class="traj-number${numberLength > 5 ? ' is-long' : ''}">${esc(stop.number)}</div>`
    : '';
  const quote = stop.quote
    ? `<blockquote class="traj-quote">“${esc(stop.quote)}”${stop.quoteBy ? `<cite>— ${esc(stop.quoteBy)}</cite>` : ''}</blockquote>`
    : '';
  const body = stop.body?.length
    ? `<div class="traj-body">${stop.body.map((p) => `<p>${esc(p)}</p>`).join('')}</div>`
    : '';
  const excerpt = stop.excerpt && (stop.excerpt.kind !== 'code' || allowCode) ? excerptBlock(stop.excerpt) : '';
  const facts = stop.facts?.length
    ? `<dl class="traj-facts">${stop.facts.map((f) => `<div><dt>${esc(f.label || '速览')}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>`
    : '';
  const works = stop.works?.length
    ? `<div class="traj-works"><span class="traj-works-label">相关</span>${stop.works.map((w) => `<span class="traj-work">${w.year ? `<i>${esc(w.year)}</i>` : ''}${esc(w.title)}${w.note ? `<b>${esc(w.note)}</b>` : ''}</span>`).join('')}</div>`
    : '';
  const aside = stop.aside
    ? `<aside class="traj-aside"><span>旁注</span><p>${esc(stop.aside)}</p></aside>`
    : '';
  const compare = stop.kind === 'compare' && (stop.left || stop.right)
    ? `<div class="traj-compare"><span>${esc(stop.left || '')}</span><i>→</i><span>${esc(stop.right || '')}</span></div>`
    : '';
  const icons = stop.kind === 'icons' && stop.icons?.length
    ? `<div class="traj-icons">${stop.icons.map((n) => `<span>${icon(n, 22)}<b>${esc(n)}</b></span>`).join('')}</div>`
    : '';
  return `<section class="traj-stop ${side} kind-${esc(stop.kind || 'station')}" id="stop-${no}" data-reveal>
    <div class="traj-marker"><span>${no}</span></div>
    <article class="traj-card">
      ${iconMarkup}
      <div class="traj-meta">
        <span>${esc(stop.date || '')}</span>
        ${stop.place ? `<span>${esc(stop.place)}</span>` : ''}
      </div>
      <h2>${esc(stop.title || '')}</h2>
      ${stop.detail ? `<p class="traj-detail">${esc(stop.detail)}</p>` : ''}
      ${body}
      ${number}
      ${compare}
      ${quote}
      ${excerpt}
      ${facts}
      ${works}
      ${aside}
      ${icons}
      ${stop.source ? `<div class="traj-source">${esc(stop.source)}</div>` : ''}
      ${stop.check ? `<div class="traj-issue"><b>待核实</b>${esc(stop.check)}</div>` : ''}
    </article>
  </section>`;
}

export function renderTrajectoryFigureSvg(fig) {
  if (!fig) return '';
  if (fig.type === 'route') return routeFigure(fig);
  if (fig.type === 'relations') return relationsFigure(fig);
  return '';
}

export function renderTrajectory(data, meta = {}) {
  const theme = themeName(data.theme);
  const allowCode = data.genre === 'concept';
  const stops = data.stops || [];
  const chapters = data.chapters || [];
  const figures = data.figures || [];
  const intro = data.intro || '';
  const highlights = data.highlights || [];
  const epilogue = data.epilogue || null;
  const ogImage = meta.ogImage || data.ogImage || '';
  const figureAt = new Map();
  for (const f of figures) {
    const at = Math.max(1, Number(f.after) || 1);
    if (!figureAt.has(at)) figureAt.set(at, []);
    figureAt.get(at).push(f);
  }
  const chapterAt = new Map();
  for (const ch of chapters) {
    const at = Math.max(1, Number(ch.before) || 1);
    if (!chapterAt.has(at)) chapterAt.set(at, []);
    chapterAt.get(at).push(ch);
  }
  const title = meta.title || data.title || '人生轨迹';
  const subtitle = data.subtitle || data.dek || '';
  const description = subtitle || data.closing?.text || title;
  const range = data.range || `${stops.length} 站`;
  const sources = data.sources || [];
  const uncertain = data.uncertain || [];

  const palette = trajectoryTheme(theme);
  const themeColorLight = palette.paper;
  const themeColorDark = folioDark.paper;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>document.documentElement.classList.add('js');
(() => {
  // 深色偏好要在首屏样式生效前落到 html[data-theme] 上，否则刷新时会闪一下浅色。
  // 系统偏好和用户手动选择都归一成显式取值，trajectory.css 里就只需要一张深色表。
  var saved = null;
  try { saved = localStorage.getItem('traj-theme'); } catch (e) { /* file:// 或隐私模式读不到就算了 */ }
  var dark = saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();</script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="${themeColorLight}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${ogImage ? `<meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="stylesheet" href="trajectory.css">
</head>
<body>
<main class="traj" data-tone="${theme}">
  <div class="traj-progress" aria-hidden="true"><i></i></div>
  <header class="traj-hero${highlights.length ? ' has-highlights' : ''}">
    <div class="traj-hero-copy">
      <div class="traj-kicker">一条线 · 长卷</div>
      <h1>${titleMarkup(title)}</h1>
      ${subtitle ? `<p class="traj-dek">${esc(subtitle)}</p>` : ''}
      ${intro ? `<p class="traj-intro">${esc(intro)}</p>` : ''}
      <div class="traj-hero-meta">
        <span class="traj-range">${esc(range)}</span>
        <span>${stops.length} 站</span>
        <span>约 ${readingMinutes(stops)} 分钟</span>
      </div>
      <a class="traj-scroll" href="#traj-start">往下走 <span>↓</span></a>
    </div>
    ${
      highlights.length
        ? `<div class="traj-highlights">${highlights.map((h) => `<div><b>${esc(h.value)}</b><span>${esc(h.label)}</span></div>`).join('')}</div>`
        : ''
    }
  </header>

  <section class="traj-map-band" aria-label="路线总览">
    <div class="traj-map-head">
      <span class="traj-kicker">路线总览</span>
      <span class="traj-map-count">${esc(range)} · ${stops.length} 站</span>
    </div>
    <div class="traj-map-scroll">${routeMap(stops, range)}</div>
    <p class="traj-map-hint">左右滑动看完整路线</p>
  </section>

  <div class="traj-timeline" id="traj-start">
    <div class="traj-axis" aria-hidden="true"><i></i></div>
    ${stops.map((stop, i) => `${(chapterAt.get(i + 1) || []).map(chapterBlock).join('')}${stopBlock(stop, i, stops.length, { allowCode })}${(figureAt.get(i + 1) || []).map(figureBlock).join('')}`).join('')}
  </div>

  <section class="traj-closing${epilogue ? ' has-epilogue' : ''}" data-reveal>
    <div class="traj-kicker">收束</div>
    <h2>${esc(data.closing?.title || '走到这里')}</h2>
    <p>${esc(data.closing?.text || '')}</p>
  </section>

  ${
    epilogue
      ? `<section class="traj-epilogue" data-reveal>
          <div class="traj-kicker">后记</div>
          <h2>${esc(epilogue.title)}</h2>
          ${epilogue.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
          ${
            epilogue.points?.length
              ? `<dl class="traj-epi-points">${epilogue.points.map((pt) => `<div><dt>${esc(pt.label)}</dt><dd>${esc(pt.text)}</dd></div>`).join('')}</dl>`
              : ''
          }
          ${epilogue.quote ? `<blockquote>“${esc(epilogue.quote)}”${epilogue.quoteBy ? `<cite>— ${esc(epilogue.quoteBy)}</cite>` : ''}</blockquote>` : ''}
        </section>`
      : ''
  }

  ${
    sources.length || uncertain.length
      ? `<footer class="traj-sources">
          <div class="traj-kicker">来源与说明</div>
          ${sources.map((s) => `<p>${esc(s.title)}${s.note ? `：${esc(s.note)}` : ''}</p>`).join('')}
          ${uncertain.length ? `<div class="traj-uncertain"><b>待核实</b>${uncertain.map((u) => `<p>${esc(u)}</p>`).join('')}</div>` : ''}
        </footer>`
      : ''
  }
</main>
<button class="theme-toggle" id="theme-toggle" type="button" aria-label="切换明暗模式">◐</button>
${readAssistHtml()}
<script>
(() => {
  const bar = document.querySelector('.traj-progress i');
  const axis = document.querySelector('.traj-axis i');
  const timeline = document.querySelector('.traj-timeline');
  const update = () => {
    const root = document.documentElement;
    const max = root.scrollHeight - root.clientHeight;
    if (bar) bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, root.scrollTop / max) : 0) + ')';
    if (timeline && axis) {
      const rect = timeline.getBoundingClientRect();
      const total = rect.height || 1;
      const passed = Math.min(1, Math.max(0, (root.clientHeight * 0.55 - rect.top) / total));
      axis.style.transform = 'scaleY(' + passed + ')';
    }
  };
  // 滚动事件比一帧快得多，直接写样式会在长卷上掉帧：一个 rAF 周期内只算一次。
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; update(); });
  };
  document.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  update();

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const items = [...document.querySelectorAll('[data-reveal]')];
  if (!reduce && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    items.forEach((el) => io.observe(el));
  } else {
    items.forEach((el) => el.classList.add('is-visible'));
  }

  const root = document.documentElement;
  const toggle = document.getElementById('theme-toggle');
  {${readAssistScript}
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  const LIGHT_COLOR = ${JSON.stringify(themeColorLight)};
  const DARK_COLOR = ${JSON.stringify(themeColorDark)};
  const KEY = 'traj-theme';
  const isDark = () => root.dataset.theme === 'dark';
  const paint = () => {
    if (meta) meta.setAttribute('content', isDark() ? DARK_COLOR : LIGHT_COLOR);
    if (toggle) {
      toggle.textContent = isDark() ? '◑' : '◐';
      toggle.setAttribute('aria-pressed', isDark() ? 'true' : 'false');
    }
  };
  const read = () => {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  };
  paint();
  toggle?.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem(KEY, next); } catch (e) { /* 存不下就算了，不影响本次阅读 */ }
    paint();
  });
  // 用户没手动选过时，跟着系统深色走
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystem = (e) => {
    const saved = read();
    if (saved === 'dark' || saved === 'light') return;
    root.dataset.theme = e.matches ? 'dark' : 'light';
    paint();
  };
  if (mq.addEventListener) mq.addEventListener('change', onSystem);
  else if (mq.addListener) mq.addListener(onSystem);

  // 打印 / 导出 PDF 回到浅色纸面，省墨也免得深色底被浏览器整个抹白后字看不清。
  let printedDark = null;
  window.addEventListener('beforeprint', () => {
    if (!isDark()) return;
    printedDark = true;
    root.dataset.theme = 'light';
  });
  window.addEventListener('afterprint', () => {
    if (printedDark) { root.dataset.theme = 'dark'; printedDark = null; }
  });
})();
</script>
</body>
</html>`;
}
