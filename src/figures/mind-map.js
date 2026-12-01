import { tokens } from '../tokens.js';
import { estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion, rectsIntersect } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const ROW_H = 40;
const GAP_BRANCH = 26;
const GAP_CHILD = 12;
const PAD = 24;

function nodeSize(text, fontSize) {
  const w = estimateTextWidth(text, fontSize) + 28;
  return { w, h: fontSize + 18 };
}

export function renderMindMap(spec) {
  const branchList = Array.isArray(spec.branches) ? spec.branches : [];
  const leafCount = branchList.reduce(
    (n, b) => n + Math.max(1, (Array.isArray(b?.children) ? b.children.length : 0)),
    0,
  );
  if (spec.variant === 'bilateral') return renderBilateral(spec);
  // radial 只在叶节点不多（≤8）时用，超过回退默认的左→右树，避免糊成一团。
  if (spec.variant === 'radial' && leafCount <= 8) return renderRadialMindMap(spec);
  const root = spec.root || '';
  const branches = Array.isArray(spec.branches) ? spec.branches : [];

  // 先算每个分支持有的纵向高度
  const layout = [];
  let cursor = PAD;
  for (const branch of branches) {
    const children = Array.isArray(branch.children) ? branch.children : [];
    const childH = Math.max(ROW_H, children.length * (ROW_H + GAP_CHILD) - GAP_CHILD);
    layout.push({ branch, children, y: cursor, h: childH });
    cursor += childH + GAP_BRANCH;
  }
  const totalH = Math.max(cursor - GAP_BRANCH + PAD, ROW_H + PAD * 2);

  const rootSize = nodeSize(root || ' ', 15);
  const branchSizes = layout.map(({ branch }) => nodeSize(branch.label || '', 13));
  const childSizes = layout.map(({ children }) =>
    children.map((c) => nodeSize(String(c), 12)),
  );

  const rootX = PAD;
  const branchX = rootX + Math.max(...branchSizes.map((s) => s.w), 120) + 70;
  const maxBranchW = Math.max(...branchSizes.map((s) => s.w), 120);
  const childX = branchX + maxBranchW + 70;
  const maxChildW = Math.max(
    ...childSizes.flat().map((s) => s.w),
    80,
  );
  const width = childX + maxChildW + PAD;

  const parts = [];
  const texts = [];
  const nodes = [];
  const rootCy = totalH / 2;
  const rootFocus = isFocused(spec, root);

  // 根节点
  parts.push(
    roundRect(rootX, rootCy - rootSize.h / 2, rootSize.w, rootSize.h, rootSize.h / 2, {
      fill: tokens.highlight,
      stroke: rootFocus ? tokens.accent : tokens.ink,
      width: rootFocus ? 3.2 : 2.6,
    }),
  );
  parts.push(
    plainText(rootX + rootSize.w / 2, rootCy + 5, root, { fontSize: 15 }),
  );
  nodes.push({ x: rootX, y: rootCy - rootSize.h / 2, w: rootSize.w, h: rootSize.h, label: root });

  layout.forEach((item, i) => {
    const size = branchSizes[i];
    const cy = item.y + item.h / 2;
    const bx = branchX;
    const by = cy - size.h / 2;

    // 根 → 分支
    parts.push(
      `<path d="M${r(rootX + rootSize.w)},${r(rootCy)} C${r(rootX + rootSize.w + 34)},${r(rootCy)} ${r(bx - 34)},${r(cy)} ${r(bx)},${r(cy)}" fill="none" stroke="${tokens.ink}" stroke-width="2.6"/>`,
    );

    parts.push(roundRect(bx, by, size.w, size.h, size.h / 2, {
      fill: isFocused(spec, item.branch.label) ? tokens.highlight : tokens.paper,
      stroke: isFocused(spec, item.branch.label) ? tokens.accent : tokens.ink,
      width: isFocused(spec, item.branch.label) ? 3 : 2.2,
    }));
    parts.push(plainText(bx + size.w / 2, cy + 5, item.branch.label, { fontSize: 13 }));
    nodes.push({ x: bx, y: by, w: size.w, h: size.h, label: item.branch.label });

    const children = item.children;
    const childAreaH = children.length * (ROW_H + GAP_CHILD) - GAP_CHILD;
    const startY = cy - childAreaH / 2 + ROW_H / 2;

    children.forEach((child, k) => {
      const cs = childSizes[i][k];
      const ccy = startY + k * (ROW_H + GAP_CHILD);
      const cx = childX;
      parts.push(
        `<path d="M${r(bx + size.w)},${r(cy)} C${r(bx + size.w + 30)},${r(cy)} ${r(cx - 30)},${r(ccy)} ${r(cx)},${r(ccy)}" fill="none" stroke="${tokens.line}" stroke-width="1.8" stroke-dasharray="1 0"/>`,
      );
      parts.push(
        roundRect(cx, ccy - cs.h / 2, cs.w, cs.h, cs.h / 2, {
          fill: tokens.paper,
          stroke: tokens.line,
          width: 1.8,
        }),
      );
      parts.push(plainText(cx + cs.w / 2, ccy + 4, String(child), { fontSize: 12, fill: tokens.inkSoft }));
      nodes.push({ x: cx, y: ccy - cs.h / 2, w: cs.w, h: cs.h, label: String(child) });
    });
  });

  return decorateFigure(spec, {
    width: Math.ceil(width),
    height: Math.ceil(totalH),
    parts,
    boxes: { nodes, texts: [], segments: [] },
  });
}

function renderRadialMindMap(spec) {
  const root = String(spec.root || '').slice(0, 16);
  const branches = (Array.isArray(spec.branches) ? spec.branches : []).slice(0, 7);
  const W = 680;
  const H = 600;
  const cx = W / 2;
  const cy = H / 2;
  const radius = 176;
  const parts = [];
  const nodes = [];

  const rootSize = nodeSize(root || ' ', 15);
  parts.push(
    roundRect(cx - rootSize.w / 2, cy - rootSize.h / 2, rootSize.w + 12, rootSize.h, rootSize.h / 2, {
      fill: tokens.highlight,
      stroke: tokens.accent,
      width: 3,
    }),
  );
  parts.push(plainText(cx + 6, cy + 5, root, { fontSize: 15 }));
  nodes.push({ x: cx - rootSize.w / 2, y: cy - rootSize.h / 2, w: rootSize.w + 12, h: rootSize.h, label: root });

  branches.forEach((branch, i) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, branches.length);
    const bx = cx + Math.cos(ang) * radius;
    const by = cy + Math.sin(ang) * radius;
    const size = nodeSize(branch.label || '', 13);
    const focused = isFocused(spec, branch.label);
    // 引线从根卡边缘出发（矩形交点），不能穿过根节点文字。
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const tx = Math.abs(dx) > 1e-6 ? (rootSize.w + 12) / 2 / Math.abs(dx) : Infinity;
    const ty = Math.abs(dy) > 1e-6 ? rootSize.h / 2 / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty) + 2;
    parts.push(
      `<path d="M${r(cx + dx * t)},${r(cy + dy * t)} L${r(bx)},${r(by)}" stroke="${focused ? tokens.accent : tokens.line}" stroke-width="${focused ? 2.8 : 1.8}" stroke-linecap="round"/>`,
    );
    parts.push(roundRect(bx - size.w / 2, by - size.h / 2, size.w, size.h, size.h / 2, {
      fill: focused ? tokens.highlight : tokens.paper,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3 : 2.2,
    }));
    parts.push(plainText(bx, by + 5, branch.label || '', { fontSize: 13 }));
    nodes.push({ x: bx - size.w / 2, y: by - size.h / 2, w: size.w, h: size.h, label: branch.label || '' });

    const children = (branch.children || []).slice(0, 4);
    const startY = by + size.h / 2 + 18;
    const left = bx - Math.min(110, 40 + Math.max(...children.map((c) => String(c).length), 0) * 10);
    children.forEach((child, k) => {
      parts.push(plainText(left, startY + k * 18, `· ${String(child)}`, {
        fontSize: 10,
        fill: tokens.inkSoft,
        anchor: 'start',
      }));
    });
  });

  return decorateFigure(spec, {
    width: W,
    height: H,
    parts,
    boxes: { nodes, texts: [], segments: [] },
  });
}

/**
 * bilateral：根在中央，分支一半向左、一半向右展开。
 * 适合“一件事的两面 / 正反两个方向”的结构（收益 vs 代价、对内 vs 对外）。
 */
function renderBilateral(spec) {
  const root = spec.root || '';
  const branches = Array.isArray(spec.branches) ? spec.branches : [];
  const rootSize = nodeSize(root || ' ', 15);
  const cut = Math.ceil(branches.length / 2);
  const sides = [
    { dir: 1, list: branches.slice(0, cut) },
    { dir: -1, list: branches.slice(cut) },
  ];

  // 每侧独立排版（同默认布局），再取两侧最大高度。
  for (const side of sides) {
    let cursor = PAD;
    side.layout = side.list.map((branch) => {
      const children = Array.isArray(branch.children) ? branch.children : [];
      const childH = Math.max(ROW_H, children.length * (ROW_H + GAP_CHILD) - GAP_CHILD);
      const item = { branch, children, y: cursor, h: childH };
      cursor += childH + GAP_BRANCH;
      return item;
    });
    side.h = Math.max(cursor - GAP_BRANCH + PAD * 2, ROW_H + PAD * 2);
    side.branchSizes = side.layout.map(({ branch }) => nodeSize(branch.label || '', 13));
    side.childSizes = side.layout.map(({ children }) => children.map((c) => nodeSize(String(c), 12)));
    side.maxBW = Math.max(...side.branchSizes.map((s) => s.w), 110);
    side.maxCW = Math.max(...side.childSizes.flat().map((s) => s.w), 80);
  }
  const [right, left] = [sides[0], sides[1]];
  const GAP_BR = 64;
  const GAP_CH = 52;
  const leftExtent = left.list.length ? GAP_BR + left.maxBW + GAP_CH + left.maxCW : 0;
  const rightExtent = right.list.length ? GAP_BR + right.maxBW + GAP_CH + right.maxCW : 0;
  const totalH = Math.max(left.h, right.h);
  const rootX = PAD + leftExtent;
  const width = rootX + rootSize.w + rightExtent + PAD;
  const rootCy = totalH / 2;

  const parts = [];
  const nodes = [];

  const rootFocus = isFocused(spec, root);
  parts.push(roundRect(rootX, rootCy - rootSize.h / 2, rootSize.w, rootSize.h, rootSize.h / 2, {
    fill: tokens.highlight,
    stroke: rootFocus ? tokens.accent : tokens.ink,
    width: rootFocus ? 3.2 : 2.8,
  }));
  parts.push(plainText(rootX + rootSize.w / 2, rootCy + 5, root, { fontSize: 15, weight: 600 }));
  nodes.push({ x: rootX, y: rootCy - rootSize.h / 2, w: rootSize.w, h: rootSize.h, label: root });

  sides.forEach((side, si) => {
    const offY = (totalH - side.h) / 2;
    const rootEdge = si === 0 ? rootX + rootSize.w : rootX;
    side.layout.forEach((item, i) => {
      const size = side.branchSizes[i];
      const cy = offY + item.y + item.h / 2;
      const bx = si === 0 ? rootEdge + GAP_BR : rootEdge - GAP_BR - size.w;
      const focused = isFocused(spec, item.branch.label);
      parts.push(
        `<path d="M${r(rootEdge)},${r(rootCy)} C${r(rootEdge + si * 30)},${r(rootCy)} ${r(bx - si * 30)},${r(cy)} ${r(bx + (si === 0 ? 0 : size.w))},${r(cy)}" fill="none" stroke="${tokens.ink}" stroke-width="2.4"/>`,
      );
      parts.push(roundRect(bx, cy - size.h / 2, size.w, size.h, size.h / 2, {
        fill: focused ? tokens.highlight : tokens.paper,
        stroke: focused ? tokens.accent : tokens.ink,
        width: focused ? 3 : 2.2,
      }));
      parts.push(plainText(bx + size.w / 2, cy + 5, item.branch.label, { fontSize: 13 }));
      nodes.push({ x: bx, y: cy - size.h / 2, w: size.w, h: size.h, label: item.branch.label });

      const children = item.children;
      const childAreaH = children.length * (ROW_H + GAP_CHILD) - GAP_CHILD;
      const startY = cy - childAreaH / 2 + ROW_H / 2;
      const branchEdge = si === 0 ? bx + size.w : bx;
      const childCol = si === 0 ? branchEdge + GAP_CH : branchEdge - GAP_CH;
      children.forEach((child, k) => {
        const cs = side.childSizes[i][k];
        const ccy = startY + k * (ROW_H + GAP_CHILD);
        const cx = si === 0 ? childCol : childCol - cs.w;
        parts.push(
          `<path d="M${r(branchEdge)},${r(cy)} C${r(branchEdge + si * 26)},${r(cy)} ${r(cx - si * 26)},${r(ccy)} ${r(cx)},${r(ccy)}" fill="none" stroke="${tokens.line}" stroke-width="1.8"/>`,
        );
        parts.push(roundRect(cx, ccy - cs.h / 2, cs.w, cs.h, cs.h / 2, {
          fill: tokens.paper,
          stroke: tokens.line,
          width: 1.8,
        }));
        parts.push(plainText(cx + cs.w / 2, ccy + 4, String(child), { fontSize: 12, fill: tokens.inkSoft }));
        nodes.push({ x: cx, y: ccy - cs.h / 2, w: cs.w, h: cs.h, label: String(child) });
      });
    });
  });

  return decorateFigure(spec, {
    width: Math.ceil(width),
    height: Math.ceil(totalH),
    parts,
    boxes: { nodes, texts: [], segments: [] },
  });
}

export function assertMindMap(spec) {
  const out = renderMindMap(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
