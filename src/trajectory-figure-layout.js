// 轨迹图解的确定性布局：先算文字宽度，再按槽位摆放，保证不互相压盖。
// 渲染（trajectory.js）和生成校验（server 补图端点）共用这一份几何，避免两边漂移。
import { estimateTextWidth } from './svg.js';

const CJK_FONT = 'PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, sans-serif';

export function clipToWidth(value, fontSize, maxWidth) {
  const chars = Array.from(String(value || ''));
  if (estimateTextWidth(chars.join(''), fontSize) <= maxWidth) return chars.join('');
  let out = '';
  for (const ch of chars) {
    if (estimateTextWidth(`${out}${ch}…`, fontSize) > maxWidth) break;
    out += ch;
  }
  return out ? `${out}…` : '';
}

/** 路线图：等距槽位 + 上下交错；年份在上、地名在下；长注释不进画布（由页面出图例）。 */
export function layoutRoute(fig) {
  const W = 1000;
  const H = 250;
  const marginX = 76;
  const points = fig.points || [];
  const n = Math.max(1, points.length);
  const step = n > 1 ? (W - marginX * 2) / (n - 1) : 0;
  const slot = n > 1 ? step - 18 : W - marginX * 2;
  const texts = [];
  const nodes = points.map((p, i) => {
    const cx = marginX + step * i;
    const cy = i % 2 === 0 ? 96 : 150;
    const nameFs = 13;
    const name = clipToWidth(p.name, nameFs, Math.max(60, slot));
    const year = clipToWidth(p.year, 10, Math.max(50, slot));
    const nameW = estimateTextWidth(name, nameFs);
    if (year) {
      texts.push({
        content: year, x: cx - estimateTextWidth(year, 10) / 2, y: cy - 30,
        w: estimateTextWidth(year, 10), h: 12, size: 10, anchor: 'start', role: 'year', cx,
      });
    }
    texts.push({
      content: name, x: cx - nameW / 2, y: cy + 31,
      w: nameW, h: 16, size: nameFs, anchor: 'start', role: 'name', cx,
    });
    return { ...p, cx, cy, name };
  });
  return { kind: 'route', width: W, height: H, nodes, texts };
}

/** 关系图：圆周布局，标签朝外放；名字/注释按角度选择锚点，避免互相压盖。 */
export function layoutRelations(fig) {
  const W = 1000;
  const H = 360;
  const nodes = fig.nodes || [];
  const cx0 = W / 2;
  const cy0 = H / 2;
  const radius = Math.min(W, H) / 2 - 86;
  const n = Math.max(1, nodes.length);
  const placed = nodes.map((node, i) => {
    const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const cx = cx0 + Math.cos(angle) * radius;
    const cy = cy0 + Math.sin(angle) * radius;
    return { ...node, cx, cy, angle };
  });
  const byName = new Map(placed.map((p) => [p.name, p]));
  const texts = [];
  const nodeRects = placed.map((n) => ({ x: n.cx - 10, y: n.cy - 10, w: 20, h: 20 }));
  // 先放节点名与注释
  for (const node of placed) {
    const fs = 13;
    const name = clipToWidth(node.name, fs, 150);
    const nameW = estimateTextWidth(name, fs);
    const sin = Math.sin(node.angle);
    const cos = Math.cos(node.angle);
    let ty = node.cy + 34;
    let tx = node.cx - nameW / 2;
    if (sin < -0.5) ty = node.cy - 26;
    if (sin > 0.5) ty = node.cy + 32;
    if (Math.abs(sin) > 0.5) tx = node.cx - nameW / 2;
    else tx = cos > 0 ? node.cx + 24 : node.cx - nameW - 24;
    texts.push({ content: name, x: tx, y: ty, w: nameW, h: 16, size: fs, anchor: 'start', role: 'name', node: node.name });
    if (node.note) {
      const noteFs = 10;
      const note = clipToWidth(node.note, noteFs, 110);
      const noteW = estimateTextWidth(note, noteFs);
      const nx = Math.abs(sin) > 0.5 ? node.cx - noteW / 2 : (cos > 0 ? node.cx + 24 : node.cx - noteW - 24);
      texts.push({ content: note, x: nx, y: ty + (sin < -0.5 ? -15 : 17), w: noteW, h: 12, size: noteFs, anchor: 'start', role: 'note', node: node.name });
    }
  }
  // 再放边标签：密集图（≥6 节点）中心区域会互相挤，不放标签，改由节点注释承载信息
  const dense = placed.length >= 6;
  const edges = (fig.edges || []).filter((e) => byName.has(e.from) && byName.has(e.to)).map((e) => {
    const a = byName.get(e.from);
    const b = byName.get(e.to);
    let label = '';
    for (const maxLen of dense ? [] : [5, 3]) {
      const chars = Array.from(String(e.label || ''));
      const candidate = chars.length > maxLen ? `${chars.slice(0, maxLen - 1).join('')}…` : chars.join('');
      if (!candidate) break;
      const dx = b.cx - a.cx;
      const dy = b.cy - a.cy;
      const len = Math.hypot(dx, dy) || 1;
      const lx = a.cx + dx * 0.5 - (dy / len) * 10;
      const ly = a.cy + dy * 0.5 + (dx / len) * 10;
      const lw = estimateTextWidth(candidate, 10);
      const rect = { x: lx - lw / 2, y: ly, w: lw, h: 12 };
      const rectBox = textRect(rect);
      const hits = [...nodeRects, ...texts.map(textRect)].some((c) => intersects(rectBox, c, 4));
      if (!hits) {
        label = candidate;
        texts.push({ content: candidate, x: rect.x, y: ly, w: lw, h: 12, size: 10, anchor: 'start', role: 'edge' });
        break;
      }
      label = '';
    }
    return { from: a.name, to: b.name, label };
  });
  return {
    kind: 'relations',
    width: W,
    height: H,
    nodes: placed,
    edges,
    texts,
  };
}

function intersects(a, b, tol = 1) {
  return a.x + a.w - tol > b.x && b.x + b.w - tol > a.x && a.y + a.h - tol > b.y && b.y + b.h - tol > a.y;
}

/** texts 里 y 是文字基线；转成判定用矩形（顶部 ≈ 基线 - 0.8 字高）。 */
function textRect(t) {
  return { x: t.x, y: t.y - t.h * 0.8, w: t.w, h: t.h, content: t.content, role: t.role };
}

/** 文字两两求交 + 文字压节点圆；返回压盖对，供生成端拒收/重排。 */
export function checkTextOverlap(layout) {
  const issues = [];
  const boxes = (layout.texts || []).map(textRect);
  const nodes = layout.nodes || [];
  const circles = nodes
    .filter((n) => typeof n.cx === 'number')
    .map((n) => ({ x: n.cx - 8, y: n.cy - 8, w: 16, h: 16, name: n.name }));
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (intersects(boxes[i], boxes[j], 1)) issues.push({ a: boxes[i].content, b: boxes[j].content });
    }
    if (boxes[i].role === 'edge') {
      for (const c of circles) {
        if (intersects(boxes[i], c, 1)) issues.push({ a: boxes[i].content, b: `节点:${c.name}` });
      }
    }
  }
  return issues;
}

/** 文字到最近节点圆的最小净距（<0 表示压到圆）；用于自检，防止字贴节点。 */
export function minTextNodeGap(layout) {
  const circles = (layout.nodes || [])
    .filter((n) => typeof n.cx === 'number')
    .map((n) => ({ cx: n.cx, cy: n.cy, r: layout.kind === 'route' ? 5.5 : 6.5 }));
  let min = Infinity;
  for (const box of (layout.texts || []).map(textRect)) {
    for (const c of circles) {
      const nx = Math.max(box.x, Math.min(c.cx, box.x + box.w));
      const ny = Math.max(box.y, Math.min(c.cy, box.y + box.h));
      const d = Math.hypot(c.cx - nx, c.cy - ny) - c.r;
      if (d < min) min = d;
    }
  }
  return min === Infinity ? null : min;
}

export function figureLayout(fig) {
  if (!fig) return null;
  if (fig.type === 'route') return layoutRoute(fig);
  if (fig.type === 'relations') return layoutRelations(fig);
  return null; // split / works / sequence 是 DOM 排布，不存在 SVG 压盖
}

export { CJK_FONT };
