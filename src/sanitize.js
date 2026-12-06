/**
 * 无依赖的 SVG 净化：模型/客户端产出的 SVG 在进入任务数据和渲染前统一过一遍。
 * 保留 <style> 与 <foreignObject>（AntV 信息图依赖），只去除可执行内容：
 * script 标签、内联事件属性、危险 URI、外链嵌入标签。
 */
export function sanitizeSvg(raw) {
  let svg = String(raw ?? '');
  if (!svg) return svg;
  svg = svg
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<\s*script\b[^>]*\/?>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, '')
    .replace(/<iframe\b[^>]*\/?>/gi, '')
    .replace(/<embed\b[^>]*\/?>/gi, '')
    .replace(/<object\b[\s\S]*?<\/object\s*>/gi, '')
    .replace(/<animate\b[^>]*attributeName\s*=\s*(?:"|')?(?:xlink:)?href/i, '<animate')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // 只挡可执行 URI；保留 data:image/* 这类内联位图（场景图生图后是 base64 PNG）。
    .replace(/(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript)\s*:[^"]*"|'\s*(?:javascript|vbscript)\s*:[^']*')/gi, 'href="#"')
    .replace(/(?:xlink:)?href\s*=\s*(?:"\s*data\s*:\s*text\/html[^"]*"|'\s*data\s*:\s*text\/html[^']*')/gi, 'href="#"');
  return svg;
}

export function sanitizeFigure(figure) {
  if (!figure || typeof figure !== 'object') return figure;
  if (typeof figure.svg === 'string' && figure.svg) {
    figure.svg = sanitizeSvg(figure.svg);
  }
  return figure;
}

/** 就地净化一个任务里所有会带原始 SVG 的位置。返回是否有改动。 */
export function sanitizeJobVisuals(job) {
  let changed = false;
  for (const figure of job?.figures || []) {
    if (figure && typeof figure.svg === 'string' && figure.svg) {
      const clean = sanitizeSvg(figure.svg);
      if (clean !== figure.svg) {
        figure.svg = clean;
        changed = true;
      }
    }
  }
  for (const figure of job?.trajectory?.figures || []) {
    if (figure && typeof figure.svg === 'string' && figure.svg) {
      const clean = sanitizeSvg(figure.svg);
      if (clean !== figure.svg) {
        figure.svg = clean;
        changed = true;
      }
    }
  }
  return changed;
}
