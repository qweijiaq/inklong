import JSZip from 'jszip';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { screenshotHtml, findChromePath } from './raster.js';
import { trajectoryTheme } from './theme.js';

const W = 1080;
const H = 1440;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function excerpt(value, max) {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  const parts = s.split(/(?<=[。！？])/).filter(Boolean);
  let out = '';
  for (const p of parts) {
    if (out.length + p.length > max && out) break;
    out += p;
  }
  return out || clip(s, max);
}

function clip(value, max) {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function safeName(value, fallback = 'card') {
  const s = String(value || '').replace(/[\\/:*?"<>|\n]/g, '').trim().slice(0, 16);
  return s || fallback;
}

function titleLines(title) {
  const s = String(title || '一条线');
  const i = s.indexOf('：');
  if (i > 0 && i < s.length - 1) return [s.slice(0, i + 1), s.slice(i + 1)];
  if (s.length <= 9) return [s];
  const cut = Math.ceil(s.length / 2);
  return [s.slice(0, cut), s.slice(cut)];
}

function labelLines(value, max = 10) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if ([...text].length <= max) return [text];
  const words = text.split(' ');
  if (words.length > 1) {
    const lines = [];
    let line = '';
    for (const w of words) {
      if (!line) line = w;
      else if ([...`${line} ${w}`].length <= max) line += ` ${w}`;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines.slice(0, 2);
  }
  const chars = [...text];
  const cut = Math.ceil(chars.length / 2);
  return [chars.slice(0, cut).join(''), chars.slice(cut).join('')];
}

function pickEven(total, count) {
  if (count >= total) return Array.from({ length: total }, (_, i) => i);
  if (count <= 1) return [0];
  return Array.from({ length: count }, (_, k) => Math.round((k * (total - 1)) / (count - 1)));
}

function pickChapters(chapters, max = 3) {
  const list = (chapters || []).slice().sort((a, b) => (a.before || 1) - (b.before || 1));
  if (list.length <= max) return list;
  const picks = [0, Math.floor(list.length / 2), list.length - 1];
  return [...new Set(picks)].sort((a, b) => a - b).map((i) => list[i]);
}

function pickStops(stops, budget) {
  if (!stops.length) return [];
  if (stops.length <= budget) return stops.map((_, i) => i);
  const scores = new Map();
  const add = (i, score) => { if (i >= 0 && i < stops.length) scores.set(i, Math.max(scores.get(i) || 0, score)); };
  add(0, 1000);
  add(stops.length - 1, 1000);
  stops.forEach((s, i) => {
    if (s.number || s.quote) add(i, 70);
    if (s.kind === 'number' || s.kind === 'quote' || s.kind === 'compare') add(i, 60);
  });
  pickEven(stops.length, Math.min(budget, stops.length)).forEach((i) => add(i, 20));
  const chosen = [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, budget).map(([i]) => i);
  if (!chosen.includes(0)) chosen.push(0);
  if (!chosen.includes(stops.length - 1)) chosen.push(stops.length - 1);
  return [...new Set(chosen)].sort((a, b) => a - b).slice(0, budget);
}

function pickRoutePoints(trajectory, selectedStops, count = 6) {
  const fig = (trajectory.figures || []).find((f) => f.type === 'route' && (f.points || []).length >= 2);
  if (fig) {
    const pts = fig.points;
    return pickEven(pts.length, Math.min(count, pts.length)).map((i) => ({ name: pts[i].name, year: pts[i].year || '' }));
  }
  const idx = pickEven(selectedStops.length, Math.min(count, selectedStops.length));
  return idx.map((i) => ({ name: selectedStops[i].place || selectedStops[i].title || '', year: selectedStops[i].date || '' }));
}

export function buildXhsPlan(trajectory, max = 18) {
  const limit = Math.min(18, Math.max(1, Number(max) || 18));
  // 色板从 src/theme.js 的 trajectoryThemes 取，卡片模板里的 soft 就是色板的 accentSoft。
  const palette = trajectoryTheme(trajectory.theme);
  const stops = trajectory.stops || [];
  let chapterCards = pickChapters(trajectory.chapters || [], 3);
  // 站点优先：站数装得下就一站不删，章节只占剩下的位置。
  if (stops.length + 3 <= limit) {
    chapterCards = chapterCards.slice(0, Math.max(0, limit - 3 - stops.length));
  }
  const budget = Math.max(1, limit - 3 - chapterCards.length);
  const allPicked = stops.length <= budget;
  const pickedIdx = allPicked ? stops.map((_, i) => i) : pickStops(stops, budget);
  const chapterByStop = new Map();
  for (const ch of chapterCards) {
    const at = pickedIdx.find((i) => i + 1 >= (ch.before || 1));
    if (at !== undefined && !chapterByStop.has(at)) chapterByStop.set(at, ch);
  }

  const cards = [
    { kind: 'cover', kicker: '人生轨迹 · 长卷' },
    { kind: 'route' },
  ];
  let chapterSeq = 0;
  for (const i of pickedIdx) {
    if (chapterByStop.has(i)) cards.push({ kind: 'chapter', chapter: chapterByStop.get(i), chapterNo: ++chapterSeq });
    cards.push({ kind: 'stop', stop: stops[i], index: i });
  }
  cards.push({ kind: 'closing' });
  if (cards.length < limit && (trajectory.sources || []).length) cards.push({ kind: 'credits' });
  if (cards.length > limit) cards.length = limit;
  const total = cards.length;
  cards.forEach((c, i) => { c.no = i + 1; c.total = total; });
  return {
    cards,
    theme: { ...palette, soft: palette.accentSoft },
    routePoints: pickRoutePoints(trajectory, pickedIdx.map((i) => stops[i]), 6),
    routeTitle: (trajectory.figures || []).find((f) => f.type === 'route')?.title || '这条路',
    routeNote: (trajectory.figures || []).find((f) => f.type === 'route')?.note || '只标关键节点，按先后排列。',
    routeNoun: stops.some((x) => x.place) ? '落脚点' : '节点',
  };
}

function shell(card, theme, body, { foot = '一条线 · 长卷', kicker = '', mainClass = '' } = {}) {
  return `<div class="card ${card.kind}">
    <div class="top"><span class="kicker">${esc(kicker)}</span><span class="page">${pad(card.no)} / ${pad(card.total)}</span></div>
    <div class="main${mainClass}">${body}</div>
    <div class="foot"><span>${esc(foot)}</span><span>${esc(card.kind === 'cover' ? '图解长文' : '')}</span></div>
  </div>`;
}

function coverCard(card, trajectory, plan) {
  const t = plan.theme;
  const stats = (trajectory.highlights || []).slice(0, 3);
  const routePoints = [0, 1, 2, 3, 4].map((i) => ({ x: 46 + i * 202, y: 32 + (i % 2 === 0 ? 9 : -9) }));
  const routePath = routePoints.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
  const route = routePoints.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="7" fill="${t.paper}" stroke="${t.accent}" stroke-width="3"/><circle cx="${p.x}" cy="${p.y}" r="2.4" fill="${t.accent}"/>`).join('');
  const body = `<div class="cover-kicker">${esc(trajectory.kicker || '一条线 · 长卷')}</div>
    <h1 class="cover-title">${titleLines(trajectory.title).map((line) => `<span>${esc(line)}</span>`).join('')}</h1>
    <p class="cover-sub">${esc(clip(trajectory.subtitle || trajectory.intro || '', 64))}</p>
    <div class="cover-stats">${stats.map((s) => `<div><b class="${String(s.value).length > 4 ? 'small' : ''}">${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join('')}</div>
    <p class="cover-intro">${esc(excerpt(trajectory.intro || '', 110))}</p>
    <div class="cover-route">
      <div class="cr-row"><span class="cr-label">路线</span><span class="cr-range">${esc(clip(trajectory.range || '', 22))}</span></div>
      <svg viewBox="0 0 900 64" preserveAspectRatio="xMidYMid meet"><path d="${routePath}" fill="none" stroke="${t.accent}" stroke-width="2.5" stroke-dasharray="6 10" opacity=".55" stroke-linecap="round"/>${route}</svg>
    </div>`;
  return shell(card, t, body, { kicker: '图解长文', foot: '一条线 · 长卷' });
}

function routeCard(card, plan) {
  const t = plan.theme;
  const points = plan.routePoints;
  const rows = Math.ceil(points.length / 3);
  const pts = points.map((p, i) => {
    const row = Math.floor(i / 3);
    const col = row % 2 === 0 ? i % 3 : 2 - (i % 3);
    const inRow = row === rows - 1 ? points.length - row * 3 : 3;
    const offset = inRow === 1 ? 450 : inRow === 2 ? 295 : 0;
    return { ...p, x: 160 + offset + col * 290, y: (rows === 1 ? 300 : 200) + row * 440 };
  });
  const d = pts.map((p, i) => (i ? `L${p.x},${p.y}` : `M${p.x},${p.y}`)).join(' ');
  const nodes = pts.map((p) => {
    const lines = labelLines(p.name, 10);
    const nameSvg = lines.map((line, i) => `<tspan x="${p.x}" dy="${i ? 38 : 0}">${esc(line)}</tspan>`).join('');
    return `<g>
    <circle cx="${p.x}" cy="${p.y}" r="14" fill="${t.paper}" stroke="${t.accent}" stroke-width="4"/>
    <circle cx="${p.x}" cy="${p.y}" r="5" fill="${t.accent}"/>
    ${p.year ? `<text x="${p.x}" y="${p.y - 38}" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="24" letter-spacing="1" fill="${t.accent}" opacity=".8">${esc(clip(p.year, 13))}</text>` : ''}
    <text x="${p.x}" y="${p.y + 64}" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="32" fill="${t.ink}">${nameSvg}</text>
  </g>`;
  }).join('');
  const vh = rows === 1 ? 640 : 200 + (rows - 1) * 440 + 200;
  const body = `<h2 class="section-title">${esc(plan.routeTitle)}</h2>
    <p class="section-note">${esc(excerpt(plan.routeNote, 60))}</p>
    <div class="route-panel">
      <div class="route-head">
        <span class="route-count">${points.length} 个${plan.routeNoun}</span>
        <div class="route-legend"><span><i class="dot"></i>${plan.routeNoun}</span><span><i class="dash"></i>行程方向</span></div>
      </div>
      <svg viewBox="0 0 900 ${vh}" preserveAspectRatio="xMidYMid meet">
        <path d="${d}" fill="none" stroke="${t.accent}" stroke-width="3" stroke-dasharray="8 12" opacity=".55" stroke-linecap="round"/>
        ${nodes}
      </svg>
    </div>`;
  return shell(card, t, body, { kicker: '路线', foot: '路线总览' });
}

function chapterCard(card, plan) {
  const t = plan.theme;
  const ch = card.chapter;
  const lines = titleLines(ch.label || '');
  const longest = Math.max(...lines.map((l) => l.length), 1);
  const cls = longest >= 12 ? 'xlong' : longest >= 9 ? 'long' : '';
  const body = `<div class="ghost-no">${pad(card.chapterNo || 1)}</div>
    <div class="chapter-mark">${esc(ch.range || '')}</div>
    <h2 class="chapter-title ${cls}">${lines.map((line) => `<span>${esc(line)}</span>`).join('')}</h2>
    <p class="chapter-note">${esc(clip(ch.note || '', 80))}</p>
    ${ch.quote ? `<blockquote>“${esc(clip(ch.quote, 50))}”${ch.quoteBy ? `<cite>— ${esc(ch.quoteBy)}</cite>` : ''}</blockquote>` : ''}`;
  return shell(card, t, body, { kicker: '章节', foot: ch.label || '一条线' });
}

function stopCard(card, plan) {
  const t = plan.theme;
  const s = card.stop;
  const quote = s.quote && !s.number ? `<blockquote>“${esc(clip(s.quote, 44))}”${s.quoteBy ? `<cite>— ${esc(s.quoteBy)}</cite>` : ''}</blockquote>` : '';
  const numText = String(s.number || '').replace(/\s+/g, ' ').trim();
  const numLen = [...numText].length;
  const numSize = numLen <= 4 ? 128 : numLen <= 6 ? 108 : numLen <= 8 ? 92 : numLen <= 11 ? 78 : 66;
  const number = numText ? `<div class="stop-number" style="font-size:${numSize}px">${esc(clip(numText, 16))}</div>` : '';
  const aside = s.aside && !s.quote ? `<p class="stop-aside">${esc(clip(s.aside, 52))}</p>` : '';
  const body = `
    <div class="stop-meta"><span>${esc(s.date || '')}</span>${s.place ? `<span>${esc(s.place)}</span>` : ''}</div>
    <h2 class="stop-title">${esc(clip(s.title || '', 24))}</h2>
    <p class="stop-detail">${esc(clip(s.detail || '', 110))}</p>
    ${aside}
    ${number}
    ${quote}`;
  const mainClass = s.number ? ' has-number' : '';
  return shell(card, t, body, { kicker: `站 ${pad(card.index + 1)}`, foot: s.place || '一条线', mainClass });
}

function closingCard(card, trajectory, plan) {
  const t = plan.theme;
  const c = trajectory.closing || {};
  const body = `<h2 class="closing-title">${esc(c.title || '一条主线')}</h2>
    <p class="closing-text">${esc(excerpt(c.text || '', 170))}</p>
    ${trajectory.epilogue?.quote ? `<blockquote>“${esc(clip(trajectory.epilogue.quote, 42))}”${trajectory.epilogue.quoteBy ? `<cite>— ${esc(trajectory.epilogue.quoteBy)}</cite>` : ''}</blockquote>` : ''}`;
  return shell(card, t, body, { kicker: '收束', foot: '一条线 · 长卷' });
}

function creditsCard(card, trajectory, plan) {
  const t = plan.theme;
  const sources = (trajectory.sources || []).slice(0, 4);
  const uncertain = (trajectory.uncertain || []).slice(0, 3);
  const body = `<h2 class="section-title small">这份卡组从哪里来</h2>
    <div class="credits">${sources.map((s) => `<p><b>${esc(s.title || '')}</b>${s.note ? ` ${esc(clip(s.note, 52))}` : ''}</p>`).join('')}</div>
    ${uncertain.length ? `<div class="credits uncertain"><b>待核实</b>${uncertain.map((u) => `<p>${esc(clip(u, 76))}</p>`).join('')}</div>` : ''}`;
  return shell(card, t, body, { kicker: '尾页', foot: '图解长文' });
}

function cardHtml(card, trajectory, plan, fontUrl) {
  const theme = plan.theme;
  let body = '';
  if (card.kind === 'cover') body = coverCard(card, trajectory, plan);
  else if (card.kind === 'route') body = routeCard(card, plan);
  else if (card.kind === 'chapter') body = chapterCard(card, plan);
  else if (card.kind === 'stop') body = stopCard(card, plan);
  else if (card.kind === 'closing') body = closingCard(card, trajectory, plan);
  else body = creditsCard(card, trajectory, plan);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
/* font-display:block：字体没就绪前宁可留空白也不回退成苹方，
   截图侧（raster.js）用 --virtual-time-budget 等字体加载完再落画，两者配套。 */
@font-face{font-family:XHSWenKai;src:url("${fontUrl}") format("woff2");font-display:block;}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:${theme.paper};}
body{font-family:"PingFang SC",-apple-system,sans-serif;color:${theme.ink};}
.card{position:relative;width:${W}px;height:${H}px;padding:86px 90px 70px;display:flex;flex-direction:column;background:${theme.paper};overflow:hidden;}
.card::after{content:"";position:absolute;right:-140px;top:-140px;width:420px;height:420px;border-radius:50%;background:${theme.soft};opacity:.45;}
.top{display:flex;justify-content:space-between;align-items:center;position:relative;z-index:2;font-size:19px;letter-spacing:.18em;color:${theme.accent};}
.page{color:${theme.ink};opacity:.35;letter-spacing:.1em;}
.main{position:relative;z-index:2;flex:1;display:flex;flex-direction:column;}
.foot{position:relative;z-index:2;display:flex;justify-content:space-between;font-size:19px;letter-spacing:.08em;color:${theme.ink};opacity:.45;border-top:1px solid ${theme.line};padding-top:18px;}
.kicker,.section-kicker,.cover-kicker,.closing-mark{font-size:19px;letter-spacing:.22em;color:${theme.accent};}
.cover-kicker{margin-top:80px;}
.cover-title{margin:30px 0 0;font-family:XHSWenKai,serif;font-weight:400;font-size:104px;line-height:1.15;letter-spacing:-.02em;}
.cover-title span{display:block;}
.cover-sub{margin:38px 0 0;font-size:34px;line-height:1.7;color:${theme.ink};opacity:.68;max-width:820px;}
.cover-stats{display:flex;gap:42px;margin-top:64px;}
.cover-stats div{display:flex;flex-direction:column;gap:8px;}
.cover-stats b{font-family:XHSWenKai,serif;font-size:54px;font-weight:400;color:${theme.accent};line-height:1;white-space:nowrap;}
.cover-stats b.small{font-size:40px;}
.cover-intro{margin:44px 0 0;font-size:29px;line-height:1.75;color:${theme.ink};opacity:.58;max-width:840px;}
.card.chapter .main{justify-content:center;}
.card.stop .main{justify-content:flex-start;}
.stop-year{position:absolute;right:70px;bottom:150px;font-family:XHSWenKai,serif;font-size:300px;line-height:1;color:${theme.accent};opacity:.055;z-index:0;letter-spacing:-.04em;}
.chapter-title span{display:block;}
.chapter-title{font-size:86px;}
.stop-meta{margin-top:46px;}
.stop-number{margin-top:36px;}
.cover-stats span{font-size:20px;color:${theme.ink};opacity:.48;}
.cover-route{margin-top:auto;display:flex;flex-direction:column;gap:10px;}
.cr-row{display:flex;justify-content:space-between;align-items:baseline;gap:20px;}
.cover-route svg{width:100%;height:64px;}
.cover-route .cr-label{font-size:19px;letter-spacing:.18em;color:${theme.accent};white-space:nowrap;}
.cover-route .cr-range{font-size:22px;letter-spacing:.06em;color:${theme.accent};white-space:nowrap;}
.section-kicker{margin-top:34px;}
.section-title{margin:18px 0 0;font-family:XHSWenKai,serif;font-size:66px;font-weight:400;line-height:1.25;}
.section-title.small{font-size:52px;}
.section-note{margin:20px 0 0;font-size:28px;line-height:1.7;color:${theme.ink};opacity:.62;}
.route-card{margin-top:34px;flex:1;display:flex;align-items:center;}
.route-card svg{width:100%;height:auto;max-height:720px;}
.chapter-mark{margin-top:170px;font-size:24px;letter-spacing:.14em;color:${theme.accent};}
.chapter-title{margin:24px 0 0;font-family:XHSWenKai,serif;font-size:104px;font-weight:400;line-height:1.15;}
.chapter-note{margin:38px 0 0;font-size:34px;line-height:1.75;color:${theme.ink};opacity:.7;max-width:780px;}
blockquote{margin:50px 0 0;padding-top:30px;border-top:1px solid ${theme.line};font-family:XHSWenKai,serif;font-size:40px;line-height:1.6;}
blockquote cite{display:block;margin-top:12px;font-family:"PingFang SC",sans-serif;font-size:20px;font-style:normal;color:${theme.ink};opacity:.45;}
.stop-meta{display:flex;gap:24px;margin-top:46px;font-size:23px;letter-spacing:.08em;color:${theme.accent};}
.stop-meta span+span::before{content:"·";margin-right:24px;color:${theme.line};}
.stop-title{margin:24px 0 0;font-family:XHSWenKai,serif;font-size:78px;font-weight:400;line-height:1.25;}
.stop-detail{margin:34px 0 0;font-size:35px;line-height:1.8;color:${theme.ink};opacity:.76;max-width:890px;display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden;}
.stop-number{margin-top:auto;font-family:XHSWenKai,serif;font-size:128px;line-height:1;color:${theme.accent};letter-spacing:-.04em;white-space:nowrap;max-width:900px;overflow:hidden;}
.stop-number+.stop-quote{margin-top:24px;}
.closing-mark{margin-top:190px;text-align:center;}
.closing-title{margin:30px 0 0;text-align:center;font-family:XHSWenKai,serif;font-size:88px;font-weight:400;line-height:1.2;}
.closing-text{margin:38px auto 0;text-align:center;font-size:34px;line-height:1.8;color:${theme.ink};opacity:.72;max-width:760px;}
.closing-text+blockquote{text-align:center;border-top:none;padding-top:20px;}
.section-title.small{margin-top:0;}
.credits{margin-top:36px;font-size:23px;line-height:1.75;color:${theme.ink};opacity:.7;}
.credits p{margin:0 0 14px;}
.credits b{color:${theme.accent};font-weight:500;}
.credits.uncertain{margin-top:28px;padding-top:20px;border-top:1px solid ${theme.line};font-size:20px;}
.credits.uncertain>b{display:block;margin-bottom:8px;}
.card.route .main,.card.chapter .main,.card.stop .main,.card.closing .main,.card.credits .main{justify-content:center;}
.card.route .main{align-items:stretch;}
.route-panel{margin-top:44px;flex:1;display:flex;flex-direction:column;gap:10px;padding:34px 40px 34px;background:${theme.surface};border:1px solid ${theme.line};border-radius:8px;min-height:0;}
.route-head{display:flex;justify-content:space-between;align-items:center;}
.route-count{font-size:19px;letter-spacing:.14em;color:${theme.accent};}
.route-panel svg{flex:1;min-height:0;width:100%;}
.route-legend{display:flex;gap:30px;font-size:19px;letter-spacing:.06em;color:${theme.ink};opacity:.45;}
.route-legend i{display:inline-block;vertical-align:middle;margin-right:10px;}
.route-legend .dot{width:11px;height:11px;border-radius:50%;border:3px solid ${theme.accent};}
.route-legend .dash{width:34px;height:0;border-top:2px dashed ${theme.accent};opacity:.6;}
.chapter-title.long{font-size:76px;}
.chapter-title.xlong{font-size:64px;}
.chapter-mark{margin-top:0;}
.stop-meta{margin-top:0;}
.stop-number{margin-top:40px;}
.card.stop .main.has-number{justify-content:flex-start;padding-top:110px;}
.has-number .stop-number{margin-top:auto;margin-bottom:6px;}
.stop-detail{-webkit-line-clamp:6;}
.stop-aside{margin:30px 0 0;padding-left:22px;border-left:3px solid ${theme.soft};font-size:26px;line-height:1.85;color:${theme.ink};opacity:.6;max-width:800px;}
.ghost-year{position:absolute;left:-6px;bottom:118px;font-family:XHSWenKai,serif;font-size:290px;line-height:.82;color:${theme.accent};opacity:.07;z-index:0;letter-spacing:-.03em;pointer-events:none;}
.ghost-no{position:absolute;right:2px;bottom:96px;font-family:XHSWenKai,serif;font-size:320px;line-height:.8;color:${theme.accent};opacity:.06;z-index:0;letter-spacing:-.04em;pointer-events:none;}
.closing-title{margin-top:0;font-size:82px;}
.closing-text{max-width:840px;font-size:33px;line-height:1.85;}

</style></head><body>${body}</body></html>`;
}

function captionText(trajectory, total) {
  const tags = ['#人物', '#历史', '#图解', '#长图', '#小红书'];
  return `${trajectory.title || '一条线'}\n\n${trajectory.subtitle || trajectory.closing?.text || ''}\n\n共 ${total} 张，向左滑。\n\n${tags.join(' ')}\n`;
}

function previewHtml(files, title) {
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)} · 卡组预览</title>
<style>body{margin:0;background:#eee;font-family:sans-serif}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;padding:20px}figure{margin:0;background:#fff;padding:8px}img{width:100%;display:block}figcaption{font-size:12px;padding:6px 2px;color:#555}</style>
<main>${files.map((f) => `<figure><img src="${encodeURI(f)}"><figcaption>${esc(basename(f))}</figcaption></figure>`).join('')}</main>`;
}

// HTML 降级包的预览：没有 PNG 可平铺，改用 iframe 按 1080×1440 原样渲染，
// 用容器查询（cqi）把每张卡等比缩进网格里；浏览器不支持 cqi 时退化为只显示卡片左上角。
function htmlPreviewHtml(files, title) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} · 卡组预览</title>
<style>
body{margin:0;background:#eee;font-family:"PingFang SC",-apple-system,sans-serif}
h1{font-size:18px;margin:0;padding:20px 20px 4px}
p.tip{margin:0;padding:0 20px 12px;font-size:13px;line-height:1.7;color:#666}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;padding:20px}
figure{margin:0;background:#fff;padding:8px}
.frame{width:100%;aspect-ratio:1080/1440;overflow:hidden;position:relative;background:#fff}
iframe{position:absolute;top:0;left:0;width:1080px;height:1440px;border:0;transform:scale(calc(100cqi / 1080));transform-origin:0 0}
.frame{container-type:inline-size}
figcaption{font-size:12px;padding:6px 2px;color:#555}
</style></head><body>
<h1>${esc(title)} · 共 ${files.length} 张卡</h1>
<p class="tip">降级 HTML 包：每张卡在上方框内按 1080×1440 原样渲染，点开单独文件即可逐张截图出图。卡内字体引用同目录的 LXGWWenKai-subset.woff2，缺字体时自动回退系统字体。</p>
<main>${files.map((f) => `<figure><div class="frame"><iframe src="${encodeURI(f)}" loading="lazy" title="${esc(basename(f))}"></iframe></div><figcaption>${esc(basename(f))}</figcaption></figure>`).join('')}</main>
</body></html>`;
}

function cardBaseName(card) {
  const label = card.kind === 'cover' ? 'cover'
    : card.kind === 'route' ? 'route'
    : card.kind === 'chapter' ? `chapter-${pad(card.no)}`
    : card.kind === 'stop' ? `station-${pad(card.no)}`
    : card.kind === 'closing' ? 'closing'
    : 'credits';
  return `${pad(card.no)}-${safeName(label, card.kind)}`;
}

// Chrome 缺失时的降级产物：不截图、纯字符串。每张卡输出独立 NN-slug.html
// （cardHtml 本身内联全部样式并锁死 1080×1440 视口，直接复用，不重写版式），
// 外加 preview.html 网格平铺和 caption.txt。
// 字体：卡内 @font-face 用相对路径引用 LXGWWenKai-subset.woff2，
// 「需与字体文件同目录」——传入 fontPath 时顺带把 woff2 打进包里，
// 否则目录里没有字体文件，浏览器按 cardHtml 里的回退链落到苹方/系统字体。
export async function renderXhsHtmlZip(trajectory, { max = 18, fontPath = '' } = {}) {
  const plan = buildXhsPlan(trajectory, max);
  const zip = new JSZip();
  const files = [];
  const fontUrl = 'LXGWWenKai-subset.woff2';
  for (const card of plan.cards) {
    const name = `${cardBaseName(card)}.html`;
    zip.file(name, cardHtml(card, trajectory, plan, fontUrl));
    files.push(name);
  }
  if (fontPath) {
    await readFile(fontPath).then((buf) => zip.file(fontUrl, buf)).catch(() => {});
  }
  zip.file('caption.txt', captionText(trajectory, plan.cards.length));
  zip.file('preview.html', htmlPreviewHtml(files, trajectory.title || '卡组'));
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return { buffer, cards: plan.cards.length, files };
}

export async function renderXhsZip({ trajectory, max = 18, fontPath = '' }) {
  // 先把「本机没有 Chrome」和「截图环节本身失败」分开报，前者用户能自己绕过去。
  if (!(await findChromePath())) {
    throw new Error('未找到本机 Chrome，无法自动出图。可改用「下载 HTML 包」，在浏览器里打开后逐张截图。');
  }
  const plan = buildXhsPlan(trajectory, max);
  const fontUrl = fontPath ? pathToFileURL(fontPath).href : '';
  const zip = new JSZip();
  const files = [];
  for (const card of plan.cards) {
    const html = cardHtml(card, trajectory, plan, fontUrl);
    const png = await screenshotHtml(html, W, H, { scale: 1 });
    if (!png) throw new Error(`第 ${pad(card.no)} 张卡片截图失败，请确认本机 Chrome 可用（可改用下载 HTML 包自行截图）`);
    const name = `${cardBaseName(card)}.png`;
    zip.file(name, png);
    files.push(name);
  }
  zip.file('caption.txt', captionText(trajectory, plan.cards.length));
  zip.file('preview.html', previewHtml(files, trajectory.title || '卡组'));
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return { buffer, cards: plan.cards.length, files };
}
