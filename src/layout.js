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
