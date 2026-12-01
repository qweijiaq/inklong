import { tokens } from '../tokens.js';
import { estimateTextWidth, plainText, roundRect } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

// 嵌套层级（洋葱图）：layers 由外向内，中心强调最内层。
// layers:[{label, note?}]，focus 必须落在最内层（validate.js 有硬规则）。
const PAD = 26;
const RING = 50;
const INNER_MIN_W = 190;

export function renderNested(spec) {
  const layers = (Array.isArray(spec.layers) ? spec.layers : []).slice(0, 5);
  if (layers.length < 3) throw new Error('嵌套层级至少需要三层');
  const k = layers.length;

  const labelOf = (l) => String(typeof l === 'string' ? l : l?.label || '');
  const noteOf = (l) => String(typeof l === 'string' ? '' : l?.note || '');

  const innerLabel = labelOf(layers[k - 1]);
  const innerNote = noteOf(layers[k - 1]);
  const innerW = Math.max(INNER_MIN_W, estimateTextWidth(innerLabel, 15) + 64);
  const innerH = innerNote ? 86 : 64;
  const width = Math.ceil(innerW + RING * 2 * (k - 1)) + PAD * 2;
  const height = Math.ceil(innerH + RING * 2 * (k - 1)) + PAD * 2;
  const cx = width / 2;
  const cy = height / 2;

  const parts = [];
  const nodes = [];
  const texts = [];

  // 由外向内画环带：越深一档底色越暖一档，形成“往里走”的层次。
  layers.forEach((layer, i) => {
    const depth = k - 1 - i;
    const w = innerW + RING * 2 * depth;
    const h = innerH + RING * 2 * depth;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const label = labelOf(layer);
    const note = noteOf(layer);
    const focused = i === k - 1 || isFocused(spec, label);
    const ringFill = i === k - 1
      ? tokens.highlight
      : (i % 2 === 0 ? tokens.paper : tokens.surface2);
    parts.push(roundRect(x, y, w, h, 16 - Math.min(8, depth * 2), {
      fill: ringFill,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 2.8 : i === 0 ? 2.4 : 2,
      opacity: focused || i === 0 ? 1 : 0.96,
    }));
    if (i < k - 1) {
      // 层名放在环带上沿，note 放下一行；盒只盖文字区，避免相交。
      const ty = y + (note ? 21 : 27);
      parts.push(plainText(cx, ty, label, {
        fontSize: 13,
        weight: focused ? 600 : 'normal',
        fill: focused ? tokens.accent : tokens.ink,
      }));
      const tw = Math.min(w - 24, estimateTextWidth(label, 13) + 12);
      let boxH = 20;
      if (note) {
        parts.push(plainText(cx, ty + 18, note, { fontSize: 10, fill: tokens.muted }));
        boxH += 18;
      }
      nodes.push({ x: cx - tw / 2, y: ty - 14, w: tw, h: boxH, label });
    } else {
      // 最内层：中心强调。
      const chipW = Math.min(w - 20, estimateTextWidth(label, 15) + 40);
      parts.push(roundRect(cx - chipW / 2, cy - 20, chipW, note ? 40 : 40, 12, {
        fill: tokens.paper,
        stroke: tokens.accent,
        width: 2.4,
      }));
      parts.push(plainText(cx, cy + 6, label, { fontSize: 15, weight: 600, fill: tokens.accent }));
      nodes.push({ x: cx - chipW / 2, y: cy - 20, w: chipW, h: 40, label });
      if (note) {
        parts.push(plainText(cx, cy + 34, note, { fontSize: 11, fill: tokens.inkSoft }));
      }
    }
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments: [] },
  });
}

export function assertNested(spec) {
  const out = renderNested(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
