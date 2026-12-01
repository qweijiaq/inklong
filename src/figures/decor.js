import { tokens, sansStack } from '../tokens.js';
import { estimateTextWidth, escapeXml, plainText, roundRect, r, scribbleUnderline, tape } from '../svg.js';
import { renderIcon } from '../icons.js';

export function isFocused(spec, ...names) {
  const focus = String(spec?.focus || '').trim();
  if (!focus) return false;
  return names.some((name) => {
    const n = String(name || '').trim();
    if (!n) return false;
    return n === focus || n.includes(focus) || focus.includes(n);
  });
}

export function focusFill(spec, ...names) {
  return isFocused(spec, ...names) ? tokens.highlight : tokens.paper;
}

export function focusWidth(spec, base = 2.2, ...names) {
  return isFocused(spec, ...names) ? Math.max(3.2, base + 1) : base;
}

function cleanAnnotations(spec) {
  const raw = spec?.annotations;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list
    .map((item) => {
      if (typeof item === 'string') return { text: item };
      if (!item || typeof item !== 'object') return null;
      return {
        text: String(item.text || item.label || '').trim().slice(0, 54),
        at: String(item.at || item.target || '').trim().slice(0, 20),
        icon: String(item.icon || '').trim().slice(0, 20),
      };
    })
    .filter((item) => item && item.text)
    .slice(0, 3);
}

function findAnchor(boxes, at) {
  if (!at || !boxes?.nodes) return null;
  return boxes.nodes.find((n) => {
    const label = String(n.label || n.id || n.text || '').trim();
    return label && (label === at || label.includes(at) || at.includes(label));
  }) || null;
}

function badge(x, y, number) {
  return [
    `<circle cx="${r(x)}" cy="${r(y)}" r="8" fill="${tokens.accent}" stroke="${tokens.paper}" stroke-width="1.6"/>`,
    `<text x="${r(x)}" y="${r(y + 3.5)}" font-size="9" text-anchor="middle" fill="${tokens.paper}" font-family='${sansStack}'>${number}</text>`,
  ].join('');
}

/**
 * SVG 本体的可访问名：优先用调用方传入的主张/标题（a11yName），
 * 其次 spec.ariaName / title / caption / takeaway，最后兜底"插图"。
 * 根 svg 带 role="img" 时必须自带 aria-label，不能只依赖外层 figure。
 */
export function figureA11yName(spec, a11yName) {
  const raw = String(
    a11yName || spec?.ariaName || spec?.title || spec?.caption || spec?.takeaway || '',
  ).trim();
  return (raw || '插图').slice(0, 80);
}

/**
 * 统一给一张图补上“注释 + 记住”层。
 * 注释不画引线，改成编号贴纸 + 图下注释栏，避免和节点/连线抢位置，
 * 也不会破坏现有的遮挡校验。
 */
export function decorateFigure(spec, { width, height, parts, boxes }, a11yName = '') {
  const annotations = cleanAnnotations(spec);
  const takeaway = String(spec?.takeaway || '').trim().slice(0, 48);
  const label = escapeXml(figureA11yName(spec, a11yName));
  if (annotations.length === 0 && !takeaway) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${label}">${parts.join('')}</svg>`;
    return { svg, width, height, boxes };
  }
  const extra = [];
  const footerLeft = 18;
  let footerY = height + 18;
  let maxW = width;

  annotations.forEach((item, i) => {
    const anchor = findAnchor(boxes, item.at);
    if (anchor) {
      extra.push(badge(anchor.x + anchor.w - 8, anchor.y + 8, i + 1));
    }
    const iconW = item.icon ? 24 : 0;
    const textX = footerLeft + 22 + iconW;
    if (item.icon) {
      const icon = renderIcon(item.icon, footerLeft + 22, footerY + 8, 18, { color: tokens.accent });
      extra.push(icon.svg);
    }
    extra.push(plainText(textX, footerY + 13, `${i + 1}. ${item.text}`, {
      fontSize: 11,
      fill: tokens.inkSoft,
      anchor: 'start',
    }));
    maxW = Math.max(maxW, textX + estimateTextWidth(`${i + 1}. ${item.text}`, 11) + 18);
    footerY += 22;
  });

  if (takeaway) {
    const boxY = footerY + 2;
    maxW = Math.max(maxW, footerLeft + 220);
    extra.push(tape(footerLeft + 104, boxY + 1, 46, { angle: -3 }));
    extra.push(roundRect(footerLeft - 4, boxY, Math.max(220, Math.min(maxW - 24, 620)), 42, 9, {
      fill: tokens.highlight,
      stroke: tokens.lineStrong,
      width: 1.4,
    }));
    extra.push(plainText(footerLeft + 10, boxY + 26, '记住', {
      fontSize: 10,
      fill: tokens.accent,
      anchor: 'start',
      weight: 600,
    }));
    extra.push(scribbleUnderline(footerLeft + 8, boxY + 32, footerLeft + 48, { color: tokens.accent, width: 1.6 }));
    extra.push(plainText(footerLeft + 52, boxY + 26, takeaway, {
      fontSize: 12,
      fill: tokens.ink,
      anchor: 'start',
    }));
    maxW = Math.max(maxW, footerLeft + 52 + estimateTextWidth(takeaway, 12) + 20);
    footerY = boxY + 56;
  } else {
    footerY += 6;
  }

  const nextHeight = Math.ceil(footerY + 12);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(maxW)} ${nextHeight}" width="100%" role="img" aria-label="${label}">${parts.join('')}${extra.join('')}</svg>`;
  return { svg, width: Math.ceil(maxW), height: nextHeight, boxes };
}

export function decorateSvg(spec, svg, width, height, a11yName = '') {
  const inner = String(svg)
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '');
  return decorateFigure(spec, {
    width,
    height,
    parts: [inner],
    boxes: { nodes: [], texts: [], segments: [] },
  }, a11yName);
}
