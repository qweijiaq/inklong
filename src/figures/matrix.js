import { tokens, fontStack } from '../tokens.js';
import { escapeXml, estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const W = 660;
const H = 540;
const GRID_LEFT = 120;
const GRID_TOP = 110;
const CELL_W = 250;
const CELL_H = 168;
const GAP = 10;

// 按格内可用宽度把长文本折成多行，返回 { lines, width }，供逐行绘制并参与遮挡校验。
function wrapToWidth(text, maxW, fontSize) {
  const chars = [...String(text || '')];
  const lines = [];
  let line = '';
  for (const ch of chars) {
    const next = line + ch;
    if (line && estimateTextWidth(next, fontSize) > maxW) {
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return { lines, width: Math.min(maxW, ...lines.map((l) => estimateTextWidth(l, fontSize))) };
}

function cellRect(x, y) {
  const col = x === 'right' ? 1 : 0;
  const row = y === 'bottom' ? 1 : 0;
  return {
    x: GRID_LEFT + col * (CELL_W + GAP),
    y: GRID_TOP + row * (CELL_H + GAP),
    w: CELL_W,
    h: CELL_H,
  };
}

export function renderMatrix(spec) {
  const xAxis = spec.xAxis || {};
  const yAxis = spec.yAxis || {};
  const cells = Array.isArray(spec.cells) ? spec.cells : [];
  const marker = spec.marker || null;

  const parts = [];
  const texts = [];
  const nodes = [];

  // 轴标签
  if (xAxis.left) {
    parts.push(plainText(GRID_LEFT + CELL_W / 2, GRID_TOP - 18, xAxis.left, { fontSize: 15 }));
  }
  if (xAxis.right) {
    parts.push(
      plainText(GRID_LEFT + CELL_W + GAP + CELL_W / 2, GRID_TOP - 18, xAxis.right, { fontSize: 15 }),
    );
  }
  if (yAxis.top) {
    parts.push(plainText(GRID_LEFT - 14, GRID_TOP + CELL_H / 2 + 5, yAxis.top, { fontSize: 15, anchor: 'end' }));
  }
  if (yAxis.bottom) {
    parts.push(
      plainText(GRID_LEFT - 14, GRID_TOP + CELL_H + GAP + CELL_H / 2 + 5, yAxis.bottom, {
        fontSize: 15,
        anchor: 'end',
      }),
    );
  }

  parts.push(
    `<path d="M${GRID_LEFT - 4},${GRID_TOP - 4} L${GRID_LEFT - 4},${GRID_TOP + CELL_H * 2 + GAP + 4} M${GRID_LEFT - 4},${GRID_TOP + CELL_H * 2 + GAP + 4} L${GRID_LEFT + CELL_W * 2 + GAP + 4},${GRID_TOP + CELL_H * 2 + GAP + 4}" fill="none" stroke="${tokens.ink}" stroke-width="1.6" opacity=".35"/>`,
  );

  for (const cell of cells) {
    const rect = cellRect(cell.x, cell.y);
    const isMarked =
      marker && (marker.x || 'left') === (cell.x || 'left') && (marker.y || 'top') === (cell.y || 'top');
    const focused = isFocused(spec, cell.label, marker?.label);
    const fill = isMarked || focused ? tokens.highlight : tokens.paper;
    parts.push(roundRect(rect.x, rect.y, rect.w, rect.h, 14, {
      fill,
      stroke: focused ? tokens.accent : tokens.ink,
      width: isMarked ? 3 : focused ? 3 : 2,
    }));
    nodes.push({ ...rect, label: cell.label || '' });
    // 格内文字天然居中于本框内，不参与 node 遮挡校验（否则每行都会被判"压住自己的框"）；
    // 长标签靠折行保证不越出格宽。
    const innerW = CELL_W - 28;
    const labelWrapped = wrapToWidth(cell.label || '', innerW, 15);
    const noteWrapped = cell.note ? wrapToWidth(cell.note, innerW, 12) : null;
    const labelH = labelWrapped.lines.length * 20;
    const noteH = noteWrapped ? noteWrapped.lines.length * 16 : 0;
    const blockH = labelH + (noteH ? noteH + 4 : 0);
    let ty = rect.y + rect.h / 2 - blockH / 2 + 14;
    for (const line of labelWrapped.lines) {
      parts.push(plainText(rect.x + rect.w / 2, ty, line, { fontSize: 15 }));
      ty += 20;
    }
    if (noteWrapped) {
      ty += 4;
      for (const line of noteWrapped.lines) {
        parts.push(plainText(rect.x + rect.w / 2, ty, line, { fontSize: 12, fill: tokens.muted }));
        ty += 16;
      }
    }
    if (isMarked && marker.label) {
      // marker 标签放到格框下沿外侧，避免与折行后的格内文字拥挤；配一条短引线指回格子。
      const chipY = rect.y + rect.h + 16;
      const c = chipLabelAt(rect.x + rect.w / 2, chipY, marker.label);
      parts.push(`<path d="M${r(rect.x + rect.w / 2)},${r(rect.y + rect.h)} L${r(rect.x + rect.w / 2)},${r(chipY - 11)}" stroke="${tokens.accent}" stroke-width="1.4" stroke-dasharray="3 3" opacity=".7"/>`);
      parts.push(c.svg);
      texts.push(c.box);
    }
  }

  return decorateFigure(spec, {
    width: W,
    height: H,
    parts,
    boxes: { nodes, texts, segments: [] },
  });
}

function chipLabelAt(x, y, text) {
  const w = text.length * 12 + 16;
  const h = 24;
  return {
    svg: `<rect x="${r(x - w / 2)}" y="${r(y - h / 2)}" width="${r(w)}" height="${h}" rx="12" fill="${tokens.accent}"/><text x="${r(x)}" y="${r(y + 5)}" font-size="12" text-anchor="middle" fill="${tokens.paper}" font-family='${fontStack}'>${escapeXml(text)}</text>`,
    box: { x: x - w / 2, y: y - h / 2, w, h, kind: 'text' },
  };
}

export function assertMatrix(spec) {
  const out = renderMatrix(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
