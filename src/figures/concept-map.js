import { tokens, metrics, fontStack } from '../tokens.js';
import { safeFill } from '../theme.js';
import { escapeXml, estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion, rectsIntersect } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const MARGIN = 26;
const NODE_H = 40;
const COL_GAP = 64;
const ROW_GAP = 74;
const ROW_BAND_GAP = 52;

const EDGE_STYLES = [
  { color: tokens.ink, dash: null },
  { color: tokens.accent, dash: '9 5' },
  { color: tokens.accent, dash: '2 5' },
  { color: tokens.success, dash: '11 3 2 3' },
  { color: tokens.relation3, dash: '14 5' },
  { color: tokens.inkSoft, dash: '1 4' },
  { color: tokens.danger, dash: '6 4' },
  { color: tokens.success, dash: '2 3 6 3' },
];

function nodeBox(node, cx, cy) {
  const fs = 14;
  const w = estimateTextWidth(node.label, fs) + 30;
  const h = 40;
  return { ...node, fs, x: cx - w / 2, y: cy - h / 2, w, h };
}

function edgePoint(node, tx, ty) {
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  const sx = dx === 0 ? Infinity : node.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : node.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}


// 按边方向做 BFS/最长路径分层：源节点在左，拓扑深度决定列，有环时先 DFS 剥离回边再分层。
// 返回 layer[i]=第 i 个节点的列号，backEdges=回边的下标集合（回边不参与分层）。
function layerNodes(nodes, edges) {
  const index = new Map(nodes.map((nd, i) => [nd.id, i]));
  const outEdges = nodes.map(() => []);
  edges.forEach((e, i) => {
    const u = index.get(e.from);
    const v = index.get(e.to);
    if (u === undefined || v === undefined) return;
    outEdges[u].push(i);
  });

  const visited = nodes.map(() => false);
  const onStack = nodes.map(() => false);
  const backEdges = new Set();
  // 迭代式 DFS，标记回边（无环化）
  for (let start = 0; start < nodes.length; start += 1) {
    if (visited[start]) continue;
    const stack = [{ u: start, ptr: 0 }];
    visited[start] = true;
    onStack[start] = true;
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const list = outEdges[top.u];
      if (top.ptr >= list.length) {
        onStack[top.u] = false;
        stack.pop();
        continue;
      }
      const ei = list[top.ptr];
      top.ptr += 1;
      const v = index.get(edges[ei].to);
      if (onStack[v]) {
        backEdges.add(ei);
      } else if (!visited[v]) {
        visited[v] = true;
        onStack[v] = true;
        stack.push({ u: v, ptr: 0 });
      }
    }
  }

  // 在去掉回边的 DAG 上做最长路径分层（Kahn 拓扑序 + 松弛）
  const layer = nodes.map(() => 0);
  const indeg = nodes.map(() => 0);
  const fwd = nodes.map(() => []);
  edges.forEach((e, i) => {
    if (backEdges.has(i)) return;
    const u = index.get(e.from);
    const v = index.get(e.to);
    if (u === undefined || v === undefined || u === v) return;
    fwd[u].push(v);
    indeg[v] += 1;
  });
  const queue = [];
  indeg.forEach((d, i) => {
    if (d === 0) queue.push(i);
  });
  let head = 0;
  while (head < queue.length) {
    const u = queue[head];
    head += 1;
    for (const v of fwd[u]) {
      layer[v] = Math.max(layer[v], layer[u] + 1);
      indeg[v] -= 1;
      if (indeg[v] === 0) queue.push(v);
    }
  }
  return { layer, backEdges, index };
}

function layerPlacement(nodes, widths, layer) {
  const colCount = Math.max(...layer) + 1;
  const cols = Array.from({ length: colCount }, () => []);
  layer.forEach((l, i) => cols[l].push(i));
  const colW = cols.map((c) => Math.max(...c.map((i) => widths[i])));

  // 单行过宽（长链）会摊成又扁又空的一条；折成每行 ≤3 列的蛇形网格，
  // 奇数行右对齐、从右往左排，让行间连接是竖直的，不斜穿图心。
  const singleRowW = colW.reduce((a, b) => a + b, 0) + COL_GAP * (colCount - 1);
  const perRow = colCount > 4 && singleRowW > 620 ? 3 : colCount;
  const slotW = Math.max(...colW) + COL_GAP;
  const rows = [];
  for (let s = 0; s < colCount; s += perRow) {
    const idxs = [];
    for (let c = s; c < Math.min(s + perRow, colCount); c += 1) idxs.push(c);
    rows.push(idxs);
  }

  const pos = new Map();
  let rowTop = 0;
  rows.forEach((idxs, ri) => {
    const blockH = (Math.max(...idxs.map((c) => cols[c].length)) - 1) * ROW_GAP + NODE_H;
    const centerY = rowTop + blockH / 2;
    idxs.forEach((c, j) => {
      const slot = ri % 2 === 0 ? j : (perRow - 1) - j;
      const cx = slot * slotW + Math.max(...colW) / 2;
      const sub = (cols[c].length - 1) * ROW_GAP;
      cols[c].forEach((nodeIndex, k) => {
        pos.set(nodeIndex, { cx, cy: centerY - sub / 2 + k * ROW_GAP });
      });
    });
    rowTop += blockH + ROW_BAND_GAP;
  });
  return pos;
}

// 同一对节点之间可能有多条关系；给每条边一个稳定、互不重合的鼓包。
// 关键：偏移方向按“无向节点对”的规范方向计算，反向边也不会叠在一起。
// 分层布局下按跨列幅度调整鼓包：相邻列近直线，跨列/回边用大弧度绕行，不穿图心。
function edgeGeometry(placed, edges, layerOf) {
  const byId = new Map(placed.map((p) => [p.id, p]));
  const groups = new Map();
  edges.forEach((edge, index) => {
    const key = [edge.from, edge.to].sort().join('\u0000');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ edge, index });
  });

  const geo = new Map();
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => a.index - b.index);
    const k = sorted.length;
    const [idA, idB] = key.split('\u0000');
    const a0 = byId.get(idA);
    const b0 = byId.get(idB);
    if (!a0 || !b0) continue;
    const ac0 = { x: a0.x + a0.w / 2, y: a0.y + a0.h / 2 };
    const bc0 = { x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 };
    const can1 = edgePoint(a0, bc0.x, bc0.y);
    const can2 = edgePoint(b0, ac0.x, ac0.y);
    const dx = can2.x - can1.x;
    const dy = can2.y - can1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const spread = k === 2 ? 56 : k === 3 ? 40 : 30;

    sorted.forEach(({ edge, index }, i) => {
      const a = byId.get(edge.from);
      const b = byId.get(edge.to);
      if (!a || !b) return;
      const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
      const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      const p1 = edgePoint(a, bc.x, bc.y);
      const p2 = edgePoint(b, ac.x, ac.y);
      const attach = k > 1 ? (i - (k - 1) / 2) * 4 : 0;
      let off;
      if (k > 1) {
        off = (i - (k - 1) / 2) * spread;
      } else {
        const la = layerOf ? layerOf.get(edge.from) : undefined;
        const lb = layerOf ? layerOf.get(edge.to) : undefined;
        const span = la === undefined || lb === undefined ? null : lb - la;
        const sign = index % 2 === 0 ? 1 : -1;
        if (span === null || span === 1) {
          off = sign * Math.min(16, 8 + len * 0.05);
        } else if (span >= 2) {
          off = sign * (56 + 22 * Math.min(3, span - 1));
        } else {
          // 回边或同列边：大弧度绕行，从节点行上下两侧绕开
          off = sign * (78 + Math.min(52, len * 0.14));
        }
      }
      geo.set(edge, {
        p1: { x: p1.x + nx * attach, y: p1.y + ny * attach },
        p2: { x: p2.x + nx * attach, y: p2.y + ny * attach },
        c: {
          x: (p1.x + p2.x) / 2 + nx * off,
          y: (p1.y + p2.y) / 2 + ny * off,
        },
      });
    });
  }
  return geo;
}

export function renderConceptMap(spec) {
  const nodes = spec.nodes || [];
  const edges = spec.edges || [];
  const n = nodes.length;
  const widths = nodes.map((nd) => estimateTextWidth(nd.label, 14) + 30);
  const maxW = Math.max(...widths);

  // 默认布局：源节点在左、按拓扑深度分列；深度不足 3 列的小图退回环形摆放。
  const layered = n >= 3
    && spec.variant !== 'hub'
    && spec.variant !== 'radial'
    && (() => {
      const { layer } = layerNodes(nodes, edges);
      return edges.length > 0 && Math.max(...layer) >= 2;
    })();
  let placed;
  let layerOf = null;
  if (layered) {
    // 默认布局：源在左、按拓扑深度分列、同列垂直居中均分
    const { layer } = layerNodes(nodes, edges);
    layerOf = new Map(nodes.map((nd, i) => [nd.id, layer[i]]));
    const pos = layerPlacement(nodes, widths, layer);
    placed = nodes.map((nd, i) => nodeBox(nd, pos.get(i).cx, pos.get(i).cy));
  } else if (spec.variant === 'hub' && n >= 3) {
    const gap = 20;
    const needed = (maxW + gap) / (2 * Math.sin(Math.PI / Math.max(2, n)));
    const radius = Math.max(n <= 3 ? 108 : 148, needed);
    const cx = radius + maxW / 2 + MARGIN;
    const cy = radius + 40 + MARGIN;
    placed = nodes.map((nd, i) => {
      if (i === 0) return nodeBox(nd, cx, cy);
      const ang = -Math.PI / 2 + ((i - 1) * 2 * Math.PI) / Math.max(1, n - 1);
      return nodeBox(nd, cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
    });
  } else {
    const gap = 20;
    const needed = (maxW + gap) / (2 * Math.sin(Math.PI / Math.max(2, n)));
    const radius = Math.max(n <= 3 ? 108 : n <= 5 ? 148 : 176, needed);
    const cx = radius + maxW / 2 + MARGIN;
    const cy = radius + 40 + MARGIN;
    placed = nodes.map((nd, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, n);
      return nodeBox(nd, cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
    });
  }

  const byId = new Map(placed.map((p) => [p.id, p]));
  const geo = edgeGeometry(placed, edges, layerOf);
  const segments = [];
  const edgeSvg = [];

  const labels = [...new Set(edges.map((e) => e.label).filter(Boolean))];
  const styleOf = (label) => EDGE_STYLES[Math.max(0, labels.indexOf(label)) % EDGE_STYLES.length];

  edges.forEach((e) => {
    const g = geo.get(e);
    if (!g) return;
    const style = e.label ? styleOf(e.label) : EDGE_STYLES[0];
    segments.push({ x1: g.p1.x, y1: g.p1.y, x2: g.p2.x, y2: g.p2.y, style: e.label || '' });
    edgeSvg.push(curveStyled(g.p1, g.p2, g.c, style));
  });

  const labelled = edges.filter((e) => e.label);
  const numbered = labelled.length > 6;
  const edgeNumber = new Map(labelled.map((e, i) => [e, i + 1]));

  const texts = [];
  const labelSvg = [];
  for (const e of edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    const g = geo.get(e);
    if (!a || !b || !g || !e.label) continue;
    const p1 = g.p1;
    const p2 = g.p2;
    const curve = g.c;
    const w = estimateTextWidth(e.label, 11) + 14;
    const h = 19;
    // 候选位：沿曲线取多个 t，并把鼓包逐档加大（长边注在窄列间距里放不下时向外让位）。
    // 优先选零碰撞的候选；全碰撞时取重叠面积最小的，避免 fallback 直接压到别人身上。
    let chosen = null;
    let bestCost = Infinity;
    let clean = false;
    for (const m of [1, 1.7, 2.4, 3.2]) {
      if (clean) break;
      const cc = {
        x: (p1.x + p2.x) / 2 + (curve.x - (p1.x + p2.x) / 2) * m,
        y: (p1.y + p2.y) / 2 + (curve.y - (p1.y + p2.y) / 2) * m,
      };
      for (const t of [0.5, 0.38, 0.62, 0.3, 0.7, 0.22, 0.78]) {
        const px = quadPoint(p1, cc, p2, t).x;
        const py = quadPoint(p1, cc, p2, t).y;
        const box = { x: px - w / 2, y: py - h / 2, w, h };
        const clash =
          placed.some((nd) => rectsIntersect(nd, box, 2)) ||
          texts.some((t2) => rectsIntersect(t2, box, 1));
        if (!clash) {
          chosen = { px, py };
          clean = true;
          break;
        }
        let cost = 0;
        for (const t2 of texts) if (rectsIntersect(t2, box, 0)) cost += overlapArea(t2, box) + 4;
        for (const nd of placed) if (rectsIntersect(nd, box, 0)) cost += overlapArea(nd, box);
        if (cost < bestCost) {
          bestCost = cost;
          chosen = { px, py };
        }
      }
    }
    const style = styleOf(e.label);
    if (numbered) {
      const num = String(edgeNumber.get(e));
      labelSvg.push(
        `<circle cx="${r(chosen.px)}" cy="${r(chosen.py)}" r="10" fill="${tokens.paper}" stroke="${style.color}" stroke-width="1.8"/><text x="${r(chosen.px)}" y="${r(chosen.py + 4)}" font-size="10" text-anchor="middle" fill="${style.color}" font-family='${fontStack}'>${num}</text>`,
      );
      texts.push({ x: chosen.px - 10, y: chosen.py - 10, w: 20, h: 20, cover: true, id: `edge:${e.from}-${e.to}` });
    } else {
      const chip = chipColored(chosen.px, chosen.py, e.label, style.color);
      labelSvg.push(chip.svg);
      texts.push({ ...chip.box, cover: true, id: `edge:${e.from}-${e.to}` });
    }
  }

  const rootId = placed[0]?.id;
  const nodeSvg = placed.map((nd) => {
    const focused = isFocused(spec, nd.id, nd.label);
    const fill = focused ? tokens.highlight : nd.id === rootId ? tokens.highlight : nd.fill ? safeFill(nd.fill) : tokens.paper;
    return (
      roundRect(nd.x, nd.y, nd.w, nd.h, nd.h / 2, {
        fill,
        stroke: focused ? tokens.accent : tokens.ink,
        width: focused ? 3.2 : 2.2,
      }) +
      plainText(nd.x + nd.w / 2, nd.y + nd.h / 2 + 5, nd.label, { fontSize: 14, weight: focused ? 600 : 'normal' })
    );
  });

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const nd of placed) {
    minX = Math.min(minX, nd.x);
    minY = Math.min(minY, nd.y);
    maxX = Math.max(maxX, nd.x + nd.w);
    maxY = Math.max(maxY, nd.y + nd.h);
  }
  for (const t of texts) {
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x + t.w);
    maxY = Math.max(maxY, t.y + t.h);
  }

  // 曲线的鼓包可能超出节点范围，采样后计入画布
  edges.forEach((e) => {
    const g = geo.get(e);
    if (!g) return;
    const p1 = g.p1;
    const p2 = g.p2;
    const c = g.c;
    for (let t = 0; t <= 1.001; t += 0.01) {
      const q = quadPoint(p1, c, p2, t);
      minX = Math.min(minX, q.x);
      minY = Math.min(minY, q.y);
      maxX = Math.max(maxX, q.x);
      maxY = Math.max(maxY, q.y);
    }
  });

  // 图例：每种关系一条线样 + 文字
  const legend = labels.slice(0, EDGE_STYLES.length);
  const legendTop = maxY + 26;
  const legendItems = legend.map((label, i) => ({
    label,
    style: styleOf(label),
    y: legendTop + i * 20,
  }));
  const legendSvg = [];
  for (const item of legendItems) {
    const lineLen = 34;
    legendSvg.push(
      wobble(item.style, minX, item.y, minX + lineLen, item.y),
    );
    const text = numbered
      ? `${labelled.findIndex((e) => e.label === item.label) + 1}. ${item.label}`
      : item.label;
    legendSvg.push(
      plainText(minX + lineLen + 10, item.y + 4, text, {
        fontSize: 10,
        fill: item.style.color,
        anchor: 'start',
      }),
    );
    maxX = Math.max(maxX, minX + lineLen + 10 + estimateTextWidth(item.label, 10));
  }
  const legendH = legendItems.length ? 14 + legendItems.length * 20 : 0;
  maxY += legendH;

  const dx = MARGIN - minX;
  const dy = MARGIN - minY;
  const width = Math.ceil(maxX - minX + MARGIN * 2);
  const height = Math.ceil(maxY - minY + MARGIN * 2);

  const shift = (o) => ({ ...o, x: o.x + dx, y: o.y + dy });

  const svgParts = [
    `<g transform="translate(${r(dx)},${r(dy)})">`,
    edgeSvg.join(''),
    labelSvg.join(''),
    nodeSvg.join(''),
    legendSvg.join(''),
    '</g>',
  ];

  const boxes = {
    nodes: placed.map(shift),
    texts: texts.map(shift),
    segments: segments.map((s) => ({
      x1: s.x1 + dx,
      y1: s.y1 + dy,
      x2: s.x2 + dx,
      y2: s.y2 + dy,
    })),
  };
  return decorateFigure(spec, { width, height, parts: svgParts, boxes });
}

function wobble(style, x1, y1, x2, y2) {
  const dash = style.dash ? ` stroke-dasharray="${style.dash}"` : '';
  return `<path d="M${r(x1)},${r(y1)} L${r(x2)},${r(y2)}" fill="none" stroke="${style.color}" stroke-width="2.8" stroke-linecap="round"${dash}/>`;
}

function curveFor(p1, p2, index) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const sign = index % 2 === 0 ? 1 : -1;
  const bulge = Math.min(42, 16 + len * 0.1) * sign;
  return {
    x: (p1.x + p2.x) / 2 + (-dy / len) * bulge,
    y: (p1.y + p2.y) / 2 + (dx / len) * bulge,
  };
}

function overlapArea(a, b) {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

function quadPoint(p1, c, p2, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * p1.x + 2 * mt * t * c.x + t * t * p2.x,
    y: mt * mt * p1.y + 2 * mt * t * c.y + t * t * p2.y,
  };
}

function curveStyled(p1, p2, c, style) {
  const end = quadPoint(p1, c, p2, 0.94);
  const ang = Math.atan2(p2.y - end.y, p2.x - end.x);
  const head = 9;
  const dash = style.dash ? ` stroke-dasharray="${style.dash}"` : '';
  return [
    `<path d="M${r(p1.x)},${r(p1.y)} Q${r(c.x)},${r(c.y)} ${r(p2.x)},${r(p2.y)}" fill="none" stroke="${style.color}" stroke-width="2.8" stroke-linecap="round"${dash}/>`,
    `<path d="M${r(p2.x)},${r(p2.y)} L${r(p2.x + Math.cos(ang + Math.PI - 0.42) * head)},${r(p2.y + Math.sin(ang + Math.PI - 0.42) * head)} M${r(p2.x)},${r(p2.y)} L${r(p2.x + Math.cos(ang + Math.PI + 0.42) * head)},${r(p2.y + Math.sin(ang + Math.PI + 0.42) * head)}" fill="none" stroke="${style.color}" stroke-width="2.4" stroke-linecap="round"/>`,
  ].join('');
}

function chipColored(x, y, text, color) {
  const fontSize = 11;
  const w = estimateTextWidth(text, fontSize) + 14;
  const h = fontSize + 8;
  const left = x - w / 2;
  const top = y - h / 2;
  return {
    svg: [
      `<rect x="${r(left)}" y="${r(top)}" width="${r(w)}" height="${r(h)}" rx="${r(h / 2)}" fill="${tokens.paper}"/>`,
      `<text x="${r(x)}" y="${r(y + fontSize * 0.35)}" font-size="${fontSize}" fill="${color}" text-anchor="middle" font-family='${fontStack}'>${escapeXml(text)}</text>`,
    ].join(''),
    box: { x: left, y: top, w, h, kind: 'text' },
  };
}

export function assertConceptMap(spec) {
  const out = renderConceptMap(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
