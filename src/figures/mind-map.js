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
  if (spec.variant === 'radial') return renderRadialMindMap(spec);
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
    parts.push(
      `<path d="M${r(cx)},${r(cy)} L${r(bx)},${r(by)}" stroke="${focused ? tokens.accent : tokens.line}" stroke-width="${focused ? 2.8 : 1.8}" stroke-linecap="round"/>`,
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

export function assertMindMap(spec) {
  const out = renderMindMap(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
