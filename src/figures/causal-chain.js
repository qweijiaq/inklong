import { tokens } from '../tokens.js';
import { safeFill } from '../theme.js';
import { chipLabel, estimateTextWidth, plainText, roundRect, wobbleLine, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 18;
const GAP = 34;
const ROW_GAP = 92;
const H = 46;
const MAX_PER_ROW = 4;

function boxFor(node, x, y) {
  const fs = 13;
  const w = estimateTextWidth(node.label, fs) + 28;
  return { ...node, fs, x, y, w, h: H };
}

export function renderCausalChain(spec) {
  const nodes = spec.nodes || [];
  const edges = spec.edges || [];

  const rows = [];
  const perRow = spec.variant === 'linear' ? Math.min(Math.max(1, nodes.length), 5) : MAX_PER_ROW;
  for (let i = 0; i < nodes.length; i += perRow) {
    rows.push(nodes.slice(i, i + perRow));
  }

  const placed = [];
  let cursorY = PAD;

  for (const row of rows) {
    let cursorX = PAD;
    let rowHeight = H;
    for (const node of row) {
      const b = boxFor(node, cursorX, cursorY);
      placed.push(b);
      cursorX += b.w + GAP;
      rowHeight = Math.max(rowHeight, b.h);
    }
    cursorY += rowHeight + ROW_GAP;
  }

  const byId = new Map(placed.map((p) => [p.id, p]));
  const width = Math.ceil(Math.max(...placed.map((p) => p.x + p.w)) + PAD);
  const height = Math.ceil(cursorY - ROW_GAP + PAD);

  const svgParts = [];
  const texts = [];
  const segments = [];

  for (const e of edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) continue;
    const sameRow = Math.abs(a.y - b.y) < 1;
    const color = e.emphasis ? tokens.accent : tokens.ink;
    const strokeW = e.emphasis ? 3 : 2.2;

    if (sameRow) {
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x;
      const y2 = b.y + b.h / 2;
      segments.push({ x1, y1, x2, y2 });
      svgParts.push(wobbleLine(x1, y1, x2, y2, { stroke: color, width: strokeW }));
      const hx = x2 - 9;
      svgParts.push(
        `<path d="M${r(x2)},${r(y2)} L${r(hx)},${r(y2 - 5)} M${r(x2)},${r(y2)} L${r(hx)},${r(y2 + 5)}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"/>`,
      );
      if (e.note) {
        const c = chipLabel((x1 + x2) / 2, y1 - 20, e.note, {
          fontSize: 10,
          fill: color,
        });
        svgParts.push(c.svg);
        texts.push({ ...c.box, cover: true });
      }
    } else {
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const midY = a.y + a.h + 16;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      segments.push({ x1, y1, x2, y2 });
      svgParts.push(wobbleLine(x1, y1, x1, midY, { stroke: color, width: strokeW }));
      svgParts.push(wobbleLine(x1, midY, x2, midY, { stroke: color, width: strokeW }));
      svgParts.push(wobbleLine(x2, midY, x2, y2 - 9, { stroke: color, width: strokeW }));
      svgParts.push(
        `<path d="M${r(x2)},${r(y2)} L${r(x2 - 5)},${r(y2 - 9)} M${r(x2)},${r(y2)} L${r(x2 + 5)},${r(y2 - 9)}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"/>`,
      );
    }
  }

  for (const nd of placed) {
    const focused = isFocused(spec, nd.id, nd.label);
    const fill = focused ? tokens.highlight : nd.fill ? safeFill(nd.fill) : tokens.paper;
    svgParts.push(roundRect(nd.x, nd.y, nd.w, nd.h, 9, {
      fill,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3.2 : 2.2,
    }));
    svgParts.push(
      plainText(nd.x + nd.w / 2, nd.y + nd.h / 2 + 5, nd.label, { fontSize: nd.fs, weight: focused ? 600 : 'normal' }),
    );
  }

  return decorateFigure(spec, {
    width,
    height,
    parts: svgParts,
    boxes: { nodes: placed, texts, segments },
  });
}

export function assertCausalChain(spec) {
  const out = renderCausalChain(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
