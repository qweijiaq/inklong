import { writeFile } from 'node:fs/promises';
import { rasterizeSvg } from './raster.js';

const THEMES = {
  terracotta: { paper: '#f8f1e8', surface: '#fffaf4', accent: '#a94f31', ink: '#1e1e1a', soft: '#f1d9cd' },
  indigo: { paper: '#f1f3f8', surface: '#fbfcff', accent: '#314f9e', ink: '#1e1e1a', soft: '#dde5f5' },
  jade: { paper: '#f1f5ef', surface: '#fbfdf9', accent: '#3f6b57', ink: '#1e1e1a', soft: '#dfece4' },
  crimson: { paper: '#f9f0f1', surface: '#fffafb', accent: '#9e3f4b', ink: '#1e1e1a', soft: '#f1dce0' },
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function wrap(text, perLine, max = 2) {
  const lines = [];
  let line = '';
  let width = 0;
  for (const ch of String(text || '')) {
    const w = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 1 : 0.56;
    if (width + w > perLine && line) {
      lines.push(line);
      line = '';
      width = 0;
    }
    line += ch;
    width += w;
  }
  if (line) lines.push(line);
  return lines.slice(0, max);
}

export function trajectoryOgSvg(data) {
  const theme = THEMES[data?.theme] || THEMES.terracotta;
  const W = 1200;
  const H = 630;
  const title = wrap(data?.title || '一条线', 12, 2);
  const subtitle = wrap(data?.subtitle || data?.intro || '', 26, 2);
  const stops = data?.stops?.length || 0;
  const meta = [data?.range || '', `${stops} 站`].filter(Boolean).join('   ·   ');

  const route = [0, 1, 2, 3, 4].map((i) => {
    const x = 930 + (i % 2 === 0 ? 0 : 56);
    const y = 150 + i * 82;
    return `<circle cx="${x}" cy="${y}" r="7" fill="${theme.paper}" stroke="${theme.accent}" stroke-width="3"/><circle cx="${x}" cy="${y}" r="2.4" fill="${theme.accent}"/>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="${theme.paper}"/>
    <rect x="0" y="0" width="${W}" height="10" fill="${theme.accent}"/>
    <circle cx="1090" cy="80" r="180" fill="${theme.soft}" opacity=".5"/>
    <path d="M930 150 C1000 210 930 260 986 320 C1040 378 950 430 986 482" fill="none" stroke="${theme.accent}" stroke-width="2" stroke-dasharray="5 8" opacity=".55"/>
    ${route}
    <text x="80" y="98" font-family="PingFang SC, sans-serif" font-size="15" letter-spacing="6" fill="${theme.accent}">一条线 · 长卷</text>
    ${title.map((line, i) => `<text x="80" y="${200 + i * 92}" font-family="LXGW WenKai, Songti SC, serif" font-size="78" font-weight="400" fill="${theme.ink}">${esc(line)}</text>`).join('')}
    ${subtitle.map((line, i) => `<text x="82" y="${380 + i * 40}" font-family="Songti SC, serif" font-size="25" fill="${theme.ink}" opacity=".7">${esc(line)}</text>`).join('')}
    <line x1="82" y1="492" x2="760" y2="492" stroke="${theme.accent}" stroke-width="1" opacity=".35"/>
    <text x="82" y="532" font-family="PingFang SC, sans-serif" font-size="18" letter-spacing="1" fill="${theme.accent}">${esc(meta)}</text>
    <text x="82" y="572" font-family="PingFang SC, sans-serif" font-size="15" fill="${theme.ink}" opacity=".45">图解长卷 · 可滚动网页</text>
  </svg>`;
}

export async function renderTrajectoryOg(data, outFile, { fontPath } = {}) {
  const png = await rasterizeSvg(trajectoryOgSvg(data), 1200, 630, { fontPath, scale: 1 });
  if (!png) return false;
  await writeFile(outFile, png);
  return true;
}
