import { tokens, metrics, fontStack } from '../tokens.js';
import { safeFill } from '../theme.js';
import { estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion, rectsIntersect } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const MARGIN = 26;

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


// 同一对节点之间可能有多条关系；给每条边一个稳定、互不重合的鼓包。
// 关键：偏移方向按“无向节点对”的规范方向计算，反向边也不会叠在一起。
function edgeGeometry(placed, edges) {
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
      const off = k === 1
        ? (index % 2 === 0 ? 1 : -1) * Math.min(42, 16 + len * 0.1)
        : (i - (k - 1) / 2) * spread;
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
  const gap = 20;
  const needed = (maxW + gap) / (2 * Math.sin(Math.PI / Math.max(2, n)));
  const radius = Math.max(n <= 3 ? 108 : n <= 5 ? 148 : 176, needed);
  const cx = radius + maxW / 2 + MARGIN;
  const cy = radius + 40 + MARGIN;

  const placed = nodes.map((nd, i) => {
    const isHub = spec.variant === 'hub' && n >= 3;
    if (isHub && i === 0) return nodeBox(nd, cx, cy);
    const index = isHub ? i - 1 : i;
    const count = isHub ? n - 1 : n;
    const ang = -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(1, count);
    return nodeBox(nd, cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
  });

  const byId = new Map(placed.map((p) => [p.id, p]));
  const geo = edgeGeometry(placed, edges);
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
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const p1 = g.p1;
    const p2 = g.p2;
    const curve = g.c;
    const w = estimateTextWidth(e.label, 11) + 14;
    const h = 19;
    let chosen = null;
    for (const t of [0.5, 0.38, 0.62, 0.3, 0.7, 0.22, 0.78]) {
      const px = quadPoint(p1, curve, p2, t).x;
      const py = quadPoint(p1, curve, p2, t).y;
      const box = { x: px - w / 2, y: py - h / 2, w, h };
      const clash =
        placed.some((nd) => rectsIntersect(nd, box, 2)) ||
        texts.some((t2) => rectsIntersect(t2, box, 1));
      if (!clash) {
        chosen = { px, py };
        break;
      }
    }
    if (!chosen) {
      chosen = { px: (ac.x + bc.x) / 2, py: (ac.y + bc.y) / 2 };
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
      `<text x="${r(x)}" y="${r(y + fontSize * 0.35)}" font-size="${fontSize}" fill="${color}" text-anchor="middle" font-family='"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", serif'>${escapeText(text)}</text>`,
    ].join(''),
    box: { x: left, y: top, w, h, kind: 'text' },
  };
}

function escapeText(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function assertConceptMap(spec) {
  const out = renderConceptMap(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
