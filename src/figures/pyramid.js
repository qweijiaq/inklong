import { tokens } from '../tokens.js';
import { estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

function drawLevels(spec, { narrowBottom }) {
  const levels = Array.isArray(spec.levels) ? spec.levels : [];
  const W = 620;
  const rowH = 72;
  const gap = 8;
  const maxW = 460;
  const topY = 30;
  const height = topY * 2 + levels.length * (rowH + gap);
  const cx = W / 2;

  const parts = [];
  const nodes = [];
  for (let i = 0; i < levels.length; i += 1) {
    const t = levels.length === 1 ? 0.5 : i / (levels.length - 1);
    const width = narrowBottom ? maxW * (1 - t * 0.62) : maxW * (0.38 + t * 0.62);
    const y = topY + i * (rowH + gap);
    const x = cx - width / 2;
    const level = levels[i];
    const label = String(level.label || level || '');
    const note = level.note ? String(level.note) : '';
    const focused = isFocused(spec, label);
    parts.push(
      roundRect(x, y, width, rowH, 8, {
        fill: focused ? tokens.highlight : i === 0 ? tokens.highlight : tokens.paper,
        stroke: focused ? tokens.accent : tokens.ink,
        width: focused ? 3 : 2.2,
      }),
    );
    nodes.push({ x, y, w: width, h: rowH, label });
    parts.push(plainText(cx, y + (note ? 30 : rowH / 2 + 5), label, { fontSize: 14, weight: focused ? 600 : 'normal' }));
    if (note) {
      parts.push(plainText(cx, y + 50, note, { fontSize: 11, fill: tokens.muted }));
    }
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="100%" role="img">`,
    parts.join(''),
    '</svg>',
  ].join('');
  return decorateFigure(spec, {
    width: W,
    height,
    parts,
    boxes: { nodes, texts: [], segments: [] },
  });
}

export function renderPyramid(spec) {
  return drawLevels(spec, { narrowBottom: false });
}

export function renderFunnel(spec) {
  return drawLevels(spec, { narrowBottom: true });
}

export function assertPyramid(spec) {
  const out = renderPyramid(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
