import { tokens } from '../tokens.js';
import { estimateTextWidth, plainText, r } from '../svg.js';
import { checkOcclusion, rectsIntersect } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

// 韦恩图：2～3 个手绘圆，交集区放共享项。
// sets:[{label, items:[..]}], overlaps:[{between:[i,j], label, items?}]
const PAD = 26;
const FILLS = [tokens.info, tokens.successSoft, tokens.relation3];
const FILL_OPACITY = [0.66, 0.6, 0.24];

function hashNum(...nums) {
  let h = 0;
  for (const n of nums) h = (h * 31 + Math.round(n * 7)) % 97;
  return h;
}

/** 手绘感圆：十段二次曲线闭合环，半径带 ±1.4% 的确定性抖动。 */
function sketchCircle(cx, cy, rad, { fill, fillOpacity = 1, stroke = tokens.ink, width = 2.4 }) {
  const n = 10;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const wob = ((hashNum(cx + i, cy - rad, i) % 5) - 2) * 0.007;
    pts.push([cx + Math.cos(a) * rad * (1 + wob), cy + Math.sin(a) * rad * (1 + wob)]);
  }
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const start = mid(pts[n - 1], pts[0]);
  let d = `M${r(start[0])},${r(start[1])}`;
  for (let i = 0; i < n; i += 1) {
    const q = pts[(i + 1) % n];
    const m = mid(pts[i], q);
    d += ` Q${r(pts[i][0])},${r(pts[i][1])} ${r(m[0])},${r(m[1])}`;
  }
  d += ' Z';
  return `<path d="${d}" fill="${fill}" fill-opacity="${fillOpacity}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`;
}

/** 居中堆叠一个文字块（标题 + 若干条目），返回可碰撞检测的节点盒。title 可为字符串或预折行数组。 */
function textBlock(parts, nodes, cx, cy, { title, items, maxW, titleSize = 14, itemSize = 12, focused }) {
  const lines = [];
  const titles = Array.isArray(title) ? title : title ? [title] : [];
  for (const t of titles) {
    lines.push({ text: t, size: titleSize, weight: focused ? 600 : 'normal', fill: focused ? tokens.accent : tokens.ink });
  }
  for (const it of items.slice(0, 4)) {
    lines.push({ text: `· ${it}`, size: itemSize, weight: 'normal', fill: tokens.inkSoft });
  }
  if (lines.length === 0) return null;
  const lineGap = 18;
  const w = Math.min(maxW, Math.max(...lines.map((l) => estimateTextWidth(l.text, l.size))) + 10);
  const h = lines.length * lineGap + 4;
  lines.forEach((l, i) => {
    const y = cy - h / 2 + lineGap * (i + 0.72);
    parts.push(plainText(cx, y, l.text, { fontSize: l.size, fill: l.fill, weight: l.weight }));
  });
  const box = { x: cx - w / 2, y: cy - h / 2, w, h, label: titles[0] || (items[0] || '') };
  nodes.push(box);
  return box;
}

/** 交集标签兜底排版：超宽先缩字号 12→10→9，再放不下折两行（lint 会要求 ≤6 字，这里兜住超长）。 */
function fitOverlapTitle(text, budget) {
  const chars = [...String(text)];
  for (const size of [12, 10, 9]) {
    if (estimateTextWidth(text, size) + 10 <= budget) return { lines: [String(text)], size };
  }
  const half = Math.ceil(chars.length / 2);
  return { lines: [chars.slice(0, half).join(''), chars.slice(half).join('')], size: 10 };
}

export function renderVenn(spec) {
  const sets = (Array.isArray(spec.sets) ? spec.sets : []).slice(0, 3);
  const overlaps = Array.isArray(spec.overlaps) ? spec.overlaps : [];
  if (sets.length < 2) throw new Error('韦恩图至少需要两组集合');

  // 内容越宽圆越大，但保证交集盒与专属盒互不侵入。
  const ownW = Math.max(96, ...sets.map((s) => Math.min(150, estimateTextWidth(s.label || ' ', 14) + 16)));
  const ovW = Math.max(72, ...overlaps.map((o) => Math.min(112, estimateTextWidth(o.label || ' ', 12) + 12)), 72);
  const base = sets.length === 2 ? 142 : 158;
  const rad = Math.min(190, Math.max(base, (ownW + ovW) / 1.4));
  const sets2 = sets.length === 2;
  const off = rad * (sets2 ? 0.42 : 0.56);

  // 圆心：两组时左右并排；三组时三角对称。
  const centers = sets.map((_, i) => {
    if (sets2) return { x: (i === 0 ? -off : off), y: 0 };
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
    return { x: Math.cos(a) * off, y: Math.sin(a) * off };
  });
  const xs = centers.map((c) => c.x);
  const ys = centers.map((c) => c.y);
  const minX = Math.min(...xs.map((x) => x - rad));
  const maxX = Math.max(...xs.map((x) => x + rad));
  const minY = Math.min(...ys.map((y) => y - rad));
  const maxY = Math.max(...ys.map((y) => y + rad));
  const width = Math.ceil(maxX - minX) + PAD * 2;
  const height = Math.ceil(maxY - minY) + PAD * 2;
  const ox = PAD - minX;
  const oy = PAD - minY;
  const C = centers.map((c) => ({ x: c.x + ox, y: c.y + oy }));
  const centroid = { x: C.reduce((s, c) => s + c.x, 0) / C.length, y: C.reduce((s, c) => s + c.y, 0) / C.length };

  const parts = [];
  const nodes = [];

  C.forEach((c, i) => {
    const label = String(sets[i].label || '');
    const focused = isFocused(spec, label);
    parts.push(sketchCircle(c.x, c.y, rad, {
      fill: focused ? tokens.highlight : FILLS[i % FILLS.length],
      fillOpacity: focused ? 0.85 : FILL_OPACITY[i % FILL_OPACITY.length],
      stroke: focused ? tokens.accent : tokens.lineStrong,
      width: focused ? 2.8 : 2.2,
    }));
    // 专属区：沿“圆心 − 质心”方向外移，远离交集。
    const dx = c.x - centroid.x;
    const dy = c.y - centroid.y;
    const len = Math.hypot(dx, dy) || 1;
    const push = rad * (sets2 ? 0.46 : 0.34);
    textBlock(parts, nodes, c.x + (dx / len) * push, c.y + (dy / len) * push, {
      title: label,
      items: (Array.isArray(sets[i].items) ? sets[i].items : []).map(String),
      maxW: Math.min(150, ownW + 26),
      focused,
    });
  });

  // 交集区：两圆放透镜中心；三圆按“背对第三圆”方向外移，三交集放质心。
  for (const ov of overlaps.slice(0, 4)) {
    const between = (Array.isArray(ov.between) ? ov.between : [])
      .map(Number)
      .filter((i) => Number.isInteger(i) && i >= 0 && i < C.length);
    if (between.length < 2) continue;
    let px;
    let py;
    let dirx = 0;
    let diry = 0;
    let maxPush = 0;
    if (between.length >= 3) {
      px = centroid.x;
      py = centroid.y;
    } else {
      const a = C[between[0]];
      const b = C[between[1]];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (sets2) {
        px = mx;
        py = my;
      } else {
        // 三圆时沿“背对质心”方向推到 r−d 之外，才真正落在两圆交集而不含第三圆；
        // 系数 0.66 让 pair 标签与质心处的三交集标签分得更开。
        dirx = mx - centroid.x;
        diry = my - centroid.y;
        const dl = Math.hypot(dirx, diry) || 1;
        dirx /= dl;
        diry /= dl;
        px = centroid.x + dirx * rad * 0.66;
        py = centroid.y + diry * rad * 0.66;
        maxPush = rad * 0.14;
      }
    }
    const focused = isFocused(spec, ov.label);
    const budget = sets2 ? 112 : Math.min(112, Math.max(72, rad * (between.length >= 3 ? 0.55 : 0.6)));
    const fit = fitOverlapTitle(String(ov.label || ''), budget);
    const items = (Array.isArray(ov.items) ? ov.items.map(String) : []).slice(0, 2);
    // 预估盒尺寸，若与已放标签相交则沿外推方向逐步挪开（挪出交集透镜前为止）。
    const estW = Math.min(budget, Math.max(
      ...fit.lines.map((t) => estimateTextWidth(t, fit.size)),
      ...items.map((t) => estimateTextWidth(`· ${t}`, 11)),
    ) + 10);
    const estH = (fit.lines.length + items.length) * 18 + 4;
    let pushed = 0;
    while (
      pushed < maxPush
      && nodes.some((n) => rectsIntersect(n, { x: px - estW / 2, y: py - estH / 2, w: estW, h: estH }, 2))
    ) {
      px += dirx * 3;
      py += diry * 3;
      pushed += 3;
    }
    textBlock(parts, nodes, px, py, {
      title: fit.lines,
      items,
      maxW: budget,
      titleSize: fit.size,
      itemSize: 11,
      focused,
    });
  }

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts: [], segments: [] },
  });
}

export function assertVenn(spec) {
  const out = renderVenn(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
