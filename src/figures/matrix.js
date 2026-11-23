import { tokens, fontStack } from '../tokens.js';
import { plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const W = 660;
const H = 540;
const GRID_LEFT = 120;
const GRID_TOP = 110;
const CELL_W = 250;
const CELL_H = 168;
const GAP = 10;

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
    parts.push(
      plainText(rect.x + rect.w / 2, rect.y + rect.h / 2 - (cell.note ? 6 : 0), cell.label || '', {
        fontSize: 15,
      }),
    );
    if (cell.note) {
      parts.push(
        plainText(rect.x + rect.w / 2, rect.y + rect.h / 2 + 20, cell.note, {
          fontSize: 12,
          fill: tokens.muted,
        }),
      );
    }
    if (isMarked && marker.label) {
      const c = chipLabelAt(rect.x + rect.w / 2, rect.y + rect.h - 24, marker.label);
      parts.push(c.svg);
      texts.push(c.box);
    }
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img">`,
    parts.join(''),
    '</svg>',
  ].join('');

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
    svg: `<rect x="${r(x - w / 2)}" y="${r(y - h / 2)}" width="${r(w)}" height="${h}" rx="12" fill="${tokens.accent}"/><text x="${r(x)}" y="${r(y + 5)}" font-size="12" text-anchor="middle" fill="#fbfaf5" font-family='${fontStack}'>${String(text).replace(/</g, '&lt;')}</text>`,
    box: { x: x - w / 2, y: y - h / 2, w, h, kind: 'text' },
  };
}

export function assertMatrix(spec) {
  const out = renderMatrix(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
