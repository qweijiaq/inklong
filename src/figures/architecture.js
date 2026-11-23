import { tokens } from '../tokens.js';
import { arrow, chipLabel, estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 28;
const COL_GAP = 64;
const ROW_GAP = 22;
const BOX_H = 46;

function nodeSize(label, note) {
  return {
    w: Math.max(150, estimateTextWidth(label || '', 13) + 40),
    h: note ? BOX_H + 16 : BOX_H,
  };
}

/**
 * 架构 / 分层 / 模块关系图。
 * nodes: [{ id, label, group?, note? }]
 * edges: [{ from, to, label? }]
 */
export function renderArchitecture(spec) {
  const nodes = Array.isArray(spec.nodes) ? spec.nodes : [];
  const edges = Array.isArray(spec.edges) ? spec.edges : [];
  const order = [];
  const groups = new Map();
  for (const node of nodes) {
    const group = String(node.group || '').trim() || '模块';
    if (!groups.has(group)) {
      groups.set(group, []);
      order.push(group);
    }
    groups.get(group).push(node);
  }
  if (order.length === 0) throw new Error('架构图没有节点');

  const colWidths = order.map((group) =>
    Math.max(180, ...groups.get(group).map((n) => nodeSize(n.label, n.note).w + 32)),
  );
  const width = PAD * 2 + colWidths.reduce((a, b) => a + b, 0) + COL_GAP * Math.max(0, order.length - 1);
  const parts = [];
  const nodesBox = [];
  const texts = [];
  const segments = [];
  const byId = new Map();

  let x = PAD;
  let maxBottom = PAD + 54;
  order.forEach((group, gi) => {
    const list = groups.get(group);
    const colW = colWidths[gi];
    parts.push(plainText(x + colW / 2, PAD + 6, group, {
      fontSize: 11,
      fill: tokens.accent,
      weight: 600,
    }));
    let y = PAD + 34;
    list.forEach((node) => {
      const size = nodeSize(node.label, node.note);
      const focused = isFocused(spec, node.id, node.label);
      parts.push(roundRect(x, y, size.w, size.h, 10, {
        fill: focused ? tokens.highlight : tokens.paper,
        stroke: focused ? tokens.accent : tokens.ink,
        width: focused ? 3 : 2.2,
      }));
      parts.push(plainText(x + size.w / 2, y + (node.note ? 26 : size.h / 2 + 5), node.label || '', {
        fontSize: 13,
        weight: focused ? 600 : 'normal',
      }));
      if (node.note) {
        parts.push(plainText(x + size.w / 2, y + size.h - 14, String(node.note).slice(0, 24), {
          fontSize: 9,
          fill: tokens.muted,
        }));
      }
      const box = { id: node.id, x, y, w: size.w, h: size.h, label: node.label || '' };
      nodesBox.push(box);
      byId.set(node.id, box);
      y += size.h + ROW_GAP;
    });
    maxBottom = Math.max(maxBottom, y - ROW_GAP);
    x += colW + COL_GAP;
  });

  edges.forEach((edge) => {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) return;
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const x1 = a.x + a.w;
    const y1 = ac.y;
    const x2 = b.x;
    const y2 = bc.y;
    const focused = isFocused(spec, edge.label);
    parts.push(arrow(x1, y1, x2, y2, {
      stroke: focused ? tokens.accent : tokens.inkSoft,
      width: focused ? 2.8 : 1.8,
    }));
    segments.push({ x1, y1, x2, y2 });
    if (edge.label) {
      const chip = chipLabel((x1 + x2) / 2, (y1 + y2) / 2 - 14, edge.label, {
        fontSize: 9,
        fill: focused ? tokens.accent : tokens.inkSoft,
      });
      parts.push(chip.svg);
      texts.push({ ...chip.box, cover: true });
    }
  });

  return decorateFigure(spec, {
    width,
    height: maxBottom + PAD,
    parts,
    boxes: { nodes: nodesBox, texts, segments },
  });
}

export function assertArchitecture(spec) {
  const out = renderArchitecture(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
