function overlap(a, b) {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

export function rectsIntersect(a, b, tolerance = 2) {
  return (
    a.x + a.w - tolerance > b.x &&
    b.x + b.w - tolerance > a.x &&
    a.y + a.h - tolerance > b.y &&
    b.y + b.h - tolerance > a.y
  );
}

export function segmentIntersectsRect(seg, rect) {
  const { x1, y1, x2, y2 } = seg;
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rect.x, rect.x + rect.w - x1, y1 - rect.y, rect.y + rect.h - y1];

  for (let i = 0; i < 4; i += 1) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

export function checkOcclusion({ texts = [], nodes = [], segments = [] } = {}) {
  const issues = [];

  for (let i = 0; i < texts.length; i += 1) {
    for (let j = i + 1; j < texts.length; j += 1) {
      if (rectsIntersect(texts[i], texts[j], 1)) {
        issues.push({
          kind: 'text-text',
          a: texts[i],
          b: texts[j],
          area: overlap(texts[i], texts[j]),
        });
      }
    }
  }

  for (const t of texts) {
    if (t.cover) continue;
    for (const n of nodes) {
      if (rectsIntersect(t, n, 1)) {
        issues.push({ kind: 'text-node', a: t, b: n, area: overlap(t, n) });
      }
    }
  }

  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      if (rectsIntersect(nodes[i], nodes[j], 2)) {
        issues.push({
          kind: 'node-node',
          a: nodes[i],
          b: nodes[j],
          area: overlap(nodes[i], nodes[j]),
        });
      }
    }
  }

  for (const seg of segments) {
    for (const t of texts) {
      if (t.cover) continue;
      if (segmentIntersectsRect(seg, t)) {
        issues.push({ kind: 'line-text', seg, text: t });
      }
    }
  }

  return issues;
}

const NODE_LABEL_MAX = 8;
const EDGE_LABEL_MAX = 4;
const NODE_COUNT_MAX = 10;

function cloneFigure(figure) {
  if (figure === null || figure === undefined) return figure;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(figure);
    } catch {
      /* 含函数等不可克隆字段时退回 JSON */
    }
  }
  return JSON.parse(JSON.stringify(figure));
}

function truncate(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return `${s.slice(0, max)}…`;
}

/**
 * 遮挡自救：渲染发现重叠后按尝试次数逐步放宽规格，返回深拷贝、不改原对象；纯函数，不依赖渲染器。
 * attempt 1 截短超长标签（节点>8字→8字+省略号、边注>4字截到 4 字、flow 步骤同节点规则）；
 * attempt 2 节点>10 时裁到 10（保留首尾和 emphasis 边连接的节点，并清掉悬空边）；
 * attempt>=3 返回 null；某次尝试没有可放宽的内容也返回 null（调用方应继续试下一个 attempt，attempt 2 之后仍失败即放弃）。
 */
export function relaxFigure(figure, attempt) {
  if (!figure || typeof figure !== 'object') return null;
  const out = cloneFigure(figure);
  let changed = false;

  if (attempt === 1) {
    for (const node of out.nodes || []) {
      if (node && typeof node.label === 'string' && node.label.length > NODE_LABEL_MAX) {
        node.label = truncate(node.label, NODE_LABEL_MAX);
        changed = true;
      }
    }
    for (const step of out.steps || []) {
      if (step && typeof step.label === 'string' && step.label.length > NODE_LABEL_MAX) {
        step.label = truncate(step.label, NODE_LABEL_MAX);
        changed = true;
      }
    }
    for (const edge of out.edges || []) {
      if (edge && typeof edge.label === 'string' && edge.label.length > EDGE_LABEL_MAX) {
        edge.label = edge.label.slice(0, EDGE_LABEL_MAX);
        changed = true;
      }
    }
    return changed ? out : null;
  }

  if (attempt === 2 && Array.isArray(out.nodes) && out.nodes.length > NODE_COUNT_MAX) {
    const keep = new Set();
    if (out.nodes[0]) keep.add(out.nodes[0].id);
    const last = out.nodes[out.nodes.length - 1];
    if (last) keep.add(last.id);
    for (const edge of out.edges || []) {
      if (edge && edge.emphasis) {
        keep.add(edge.from);
        keep.add(edge.to);
      }
    }
    let pruned = out.nodes.filter((node) => keep.has(node.id));
    // 必保节点不足 10 时，按原顺序补回中间节点填满，避免把链裁成两头。
    if (pruned.length < NODE_COUNT_MAX) {
      const kept = new Set(pruned.map((n) => n.id));
      for (const node of out.nodes) {
        if (pruned.length >= NODE_COUNT_MAX) break;
        if (!kept.has(node.id)) {
          pruned.push(node);
          kept.add(node.id);
        }
      }
      pruned.sort((a, b) => out.nodes.indexOf(a) - out.nodes.indexOf(b));
    }
    // emphasis 端点过多时按原顺序截到 10，强制保住最后一个节点。
    if (pruned.length > NODE_COUNT_MAX) {
      const lastId = last && last.id;
      pruned = pruned.slice(0, NODE_COUNT_MAX);
      if (lastId && !pruned.some((n) => n.id === lastId)) pruned[NODE_COUNT_MAX - 1] = last;
    }
    const ids = new Set(pruned.map((n) => n.id));
    out.nodes = pruned;
    out.edges = (out.edges || []).filter((e) => e && ids.has(e.from) && ids.has(e.to));
    return out;
  }

  return null;
}

export function assertNoOcclusion(result, label = 'figure') {
  const issues = checkOcclusion(result);
  if (issues.length > 0) {
    const detail = issues
      .slice(0, 5)
      .map((i) => `${i.kind}${i.a?.id || i.text?.id ? `:${i.a?.id || i.text?.id}` : ''}`)
      .join(', ');
    throw new Error(`遮挡校验失败 (${label})：${detail}`);
  }
  return true;
}
