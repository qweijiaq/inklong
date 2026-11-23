import { tokens } from '../tokens.js';
import { estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 26;
const ROW = 92;
const GAP = 22;
const H = 44;

function cleanTree(node, depth = 0) {
  if (!node || depth > 5) return null;
  if (typeof node === 'string') return { label: node.slice(0, 24), children: [] };
  const label = String(node.label || node.name || node.title || '').trim().slice(0, 24);
  if (!label) return null;
  const children = (Array.isArray(node.children) ? node.children : [])
    .map((c) => cleanTree(c, depth + 1))
    .filter(Boolean)
    .slice(0, 6);
  return { label, children };
}

function measure(node) {
  const selfW = estimateTextWidth(node.label, 13) + 36;
  if (!node.children.length) {
    node.width = Math.max(120, selfW);
    node.height = ROW;
    return { width: node.width, height: node.height };
  }
  const children = node.children.map(measure);
  const width = Math.max(selfW, children.reduce((sum, c) => sum + c.width, 0) + GAP * (children.length - 1));
  const height = ROW + Math.max(...children.map((c) => c.height));
  node.width = width;
  node.height = height;
  return { width, height };
}

function place(node, left, top, out, edges) {
  const selfW = estimateTextWidth(node.label, 13) + 36;
  const box = {
    id: node.label,
    label: node.label,
    x: left + (node.width - selfW) / 2,
    y: top,
    w: selfW,
    h: H,
  };
  out.push(box);
  if (!node.children.length) return box;
  const childTotal = node.children.reduce((sum, c) => sum + c.width, 0) + GAP * (node.children.length - 1);
  let cursor = left + (node.width - childTotal) / 2;
  node.children.forEach((child) => {
    const childBox = place(child, cursor, top + ROW, out, edges);
    edges.push({
      x1: box.x + box.w / 2,
      y1: box.y + box.h,
      x2: childBox.x + childBox.w / 2,
      y2: childBox.y,
    });
    cursor += child.width + GAP;
  });
  return box;
}

/**
 * 树 / DAG 的简化树状图。
 * root: { label, children: [{ label, children }] }
 */
export function renderTree(spec) {
  const root = cleanTree(spec.root || spec.tree || spec);
  if (!root) throw new Error('树图没有根节点');
  const measured = measure(root);
  const width = Math.max(620, measured.width + PAD * 2);
  const height = measured.height + PAD * 2;
  root.width = measured.width;
  const nodes = [];
  const edges = [];
  place(root, PAD, PAD, nodes, edges);
  const parts = [];
  const texts = [];
  const segments = [];

  edges.forEach((edge) => {
    parts.push(
      `<path d="M${r(edge.x1)},${r(edge.y1)} C${r(edge.x1)},${r(edge.y1 + 24)} ${r(edge.x2)},${r(edge.y2 - 24)} ${r(edge.x2)},${r(edge.y2)}" fill="none" stroke="${tokens.inkSoft}" stroke-width="1.8"/>`,
    );
    segments.push({ x1: edge.x1, y1: edge.y1, x2: edge.x2, y2: edge.y2 });
  });

  nodes.forEach((node) => {
    const focused = isFocused(spec, node.id, node.label);
    parts.push(roundRect(node.x, node.y, node.w, node.h, 9, {
      fill: focused ? tokens.highlight : tokens.paper,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3 : 2.2,
    }));
    parts.push(plainText(node.x + node.w / 2, node.y + node.h / 2 + 5, node.label, {
      fontSize: 13,
      weight: focused ? 600 : 'normal',
    }));
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments },
  });
}

export function assertTree(spec) {
  const out = renderTree(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
