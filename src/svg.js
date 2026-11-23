import { tokens, fontStack } from './tokens.js';

export function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CJK = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

export function estimateTextWidth(text, fontSize) {
  let units = 0;
  for (const ch of String(text)) {
    if (CJK.test(ch)) units += 1;
    else if (ch === ' ') units += 0.32;
    else if (/[A-Z0-9]/.test(ch)) units += 0.62;
    else units += 0.52;
  }
  return units * fontSize;
}

function hash(...nums) {
  let h = 0;
  for (const n of nums) h = (h * 31 + Math.round(n * 7)) % 97;
  return h;
}

export function wobbleLine(x1, y1, x2, y2, opts = {}) {
  const { stroke = tokens.ink, width = 2.4, dash = null, opacity = 1 } = opts;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const amp = Math.min(2.4, len * 0.035);
  const seed = (hash(x1, y1, x2, y2) % 7) - 3;
  const cx = mx + nx * amp * seed * 0.45;
  const cy = my + ny * amp * seed * 0.45;
  const d = `stroke-dasharray="${dash}"`;
  return `<path d="M${r(x1)},${r(y1)} Q${r(cx)},${r(cy)} ${r(x2)},${r(y2)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"${dash ? ` ${d}` : ''}${opacity !== 1 ? ` opacity="${opacity}"` : ''}/>`;
}

export function arrow(x1, y1, x2, y2, opts = {}) {
  const {
    stroke = tokens.ink,
    width = 2.4,
    dash = null,
    head = 9,
    double = false,
  } = opts;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const hx = x2 - Math.cos(ang) * head;
  const hy = y2 - Math.sin(ang) * head;
  const sx = x1 + (double ? Math.cos(ang) * head : 0);
  const sy = y1 + (double ? Math.sin(ang) * head : 0);
  const a1 = ang + Math.PI - 0.42;
  const a2 = ang + Math.PI + 0.42;
  const parts = [
    wobbleLine(sx, sy, hx, hy, { stroke, width, dash }),
    `<path d="M${r(x2)},${r(y2)} L${r(x2 + Math.cos(a1) * head)},${r(y2 + Math.sin(a1) * head)} M${r(x2)},${r(y2)} L${r(x2 + Math.cos(a2) * head)},${r(y2 + Math.sin(a2) * head)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`,
  ];
  if (double) {
    const b1 = ang - 0.42;
    const b2 = ang + 0.42;
    parts.push(
      `<path d="M${r(x1)},${r(y1)} L${r(x1 + Math.cos(b1) * head)},${r(y1 + Math.sin(b1) * head)} M${r(x1)},${r(y1)} L${r(x1 + Math.cos(b2) * head)},${r(y1 + Math.sin(b2) * head)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`,
    );
  }
  return parts.join('');
}

export function roundRect(x, y, w, h, rad = 10, opts = {}) {
  const {
    fill = tokens.paper,
    stroke = tokens.ink,
    width = 2.4,
    dash = null,
    opacity = 1,
  } = opts;
  const d = dash ? ` stroke-dasharray="${dash}"` : '';
  return `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${rad}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"${d}${opacity !== 1 ? ` opacity="${opacity}"` : ''}/>`;
}

export function chipLabel(x, y, text, opts = {}) {  const {
    fontSize = 12,
    fill = tokens.ink,
    bg = tokens.paper,
    padX = 7,
    padY = 4,
    anchor = 'middle',
    weight = 'normal',
    italic = false,
    rotate = 0,
  } = opts;
  const w = estimateTextWidth(text, fontSize) + padX * 2;
  const h = fontSize + padY * 2;
  const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  const top = y - h / 2;
  const cx = left + w / 2;
  const svg = [
    `<g${rotate ? ` transform="rotate(${rotate} ${r(cx)} ${r(y)})"` : ''}>`,
    `<rect x="${r(left)}" y="${r(top)}" width="${r(w)}" height="${r(h)}" rx="${r(h / 2)}" fill="${bg}"/>`,
    `<text x="${r(cx)}" y="${r(y + fontSize * 0.35)}" font-size="${fontSize}" fill="${fill}" text-anchor="middle" font-family='${fontStack}' font-weight="${weight}"${italic ? ' font-style="italic"' : ''}>${escapeXml(text)}</text>`,
    '</g>',
  ].join('');
  return { svg, box: { x: left, y: top, w, h, kind: 'text' } };
}

export function plainText(x, y, text, opts = {}) {
  const {
    fontSize = 12,
    fill = tokens.ink,
    anchor = 'middle',
    weight = 'normal',
    italic = false,
    opacity = 1,
  } = opts;
  return `<text x="${r(x)}" y="${r(y)}" font-size="${fontSize}" fill="${fill}" text-anchor="${anchor}" font-family='${fontStack}' font-weight="${weight}"${italic ? ' font-style="italic"' : ''}${opacity !== 1 ? ` opacity="${opacity}"` : ''}>${escapeXml(text)}</text>`;
}

export function marker(x1, y1, x2, y2, opts = {}) {
  const { color = tokens.highlight, width = 12, opacity = 0.6 } = opts;
  return `<path d="M${r(x1)},${r(y1)} L${r(x2)},${r(y2)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}"/>`;
}

export function scribbleUnderline(x1, y, x2, opts = {}) {
  const { color = tokens.accent, width = 2 } = opts;
  return `<path d="M${r(x1)},${r(y)} C${r(x1 + (x2 - x1) * 0.3)},${r(y - 2)} ${r(x1 + (x2 - x1) * 0.7)},${r(y + 2)} ${r(x2)},${r(y - 1)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
}

export function tape(x, y, width = 52, opts = {}) {
  const { angle = -4, height = 13 } = opts;
  return `<g transform="rotate(${angle} ${r(x)} ${r(y)})"><rect x="${r(x - width / 2)}" y="${r(y - height / 2)}" width="${width}" height="${height}" rx="2" fill="${tokens.successSoft}" stroke="${tokens.line}" stroke-width="0.8" opacity=".9"/></g>`;
}

export function r(n) {
  return Math.round(n * 100) / 100;
}
