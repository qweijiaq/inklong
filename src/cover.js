import { renderIPFull } from './ip.js';
import { escapeXml } from './svg.js';
import { folio, fonts } from './theme.js';

function wrap(text, perLine) {
  const lines = [];
  let line = '';
  let width = 0;
  for (const ch of String(text)) {
    const w = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 1 : 0.58;
    if (width + w > perLine && line) {
      lines.push(line);
      line = '';
      width = 0;
    }
    line += ch;
    width += w;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

/**
 * 给博客用的 1200×630 封面。不依赖浏览器排版，先生成 SVG，
 * 导出时再按需转成 PNG。
 */
export function coverSvg({ title, subtitle = '', kicker = '图解书 · 学习版' }) {
  const W = 1200;
  const H = 630;
  const titleLines = wrap(title, 15);
  const subLines = wrap(subtitle, 30).slice(0, 2);
  const titleY = 210;
  const titleSize = titleLines.length >= 3 ? 58 : 68;

  const titleText = titleLines
    .map(
      (line, i) =>
        `<text x="76" y="${titleY + i * (titleSize + 16)}" font-family='${fonts.hand}' font-size="${titleSize}" font-weight="500" fill="${folio.ink}">${escapeXml(line)}</text>`,
    )
    .join('');
  const subtitleText = subLines
    .map(
      (line, i) =>
        `<text x="80" y="${titleY + titleLines.length * (titleSize + 16) + 36 + i * 40}" font-family='${fonts.serif}' font-size="24" fill="${folio.inkSoft}">${escapeXml(line)}</text>`,
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">
  <defs>
    <pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="0.8" fill="${folio.ink}" opacity="0.06"/>
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="${folio.paper}"/>
  <rect width="${W}" height="${H}" fill="url(#dots)"/>
  <text x="80" y="110" font-family="${fonts.sans}" font-size="18" letter-spacing="4" fill="${folio.accent}">${escapeXml(kicker)}</text>
  <rect x="80" y="132" width="64" height="3" fill="${folio.accent}"/>
  ${titleText}
  ${subtitleText}
  <g transform="translate(920,300)">${renderIPFull(210)}</g>
  <text x="80" y="570" font-family="${fonts.hand}" font-size="22" fill="${folio.inkFaint}">把一章想清楚，再画出来</text>
</svg>`;
}
