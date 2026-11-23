import { tokens } from '../tokens.js';
import { estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { renderPart } from '../parts.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 24;
const COL_GAP = 24;
const ROW_H = 30;

export function renderCompare(spec) {
  if (spec.variant === 'scale') return renderScale(spec);
  const left = spec.left || { title: '', items: [], tone: 'info' };
  const right = spec.right || { title: '', items: [], tone: 'highlight' };
  const fs = 12;
  const maxItems = Math.max(left.items.length, right.items.length);
  const textW = Math.max(
    ...left.items.map((i) => estimateTextWidth(i, fs)),
    ...right.items.map((i) => estimateTextWidth(i, fs)),
    estimateTextWidth(left.title, 14),
    estimateTextWidth(right.title, 14),
  );
  const colW = Math.max(190, textW + 48);
  const width = PAD * 2 + colW * 2 + COL_GAP;
  const headH = 44;
  const height = PAD * 2 + headH + maxItems * ROW_H + 16;

  const fills = {
    info: tokens.info,
    highlight: tokens.highlight,
    paper: tokens.paper,
    success: tokens.successSoft,
    danger: tokens.danger,
  };

  const parts = [];
  const nodes = [];
  const texts = [];

  const drawCol = (col, x, fill) => {
    const focused = isFocused(spec, col.title);
    const colFill = focused ? tokens.highlight : fill;
    parts.push(roundRect(x, PAD, colW, height - PAD * 2, 12, {
      fill: colFill,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3 : 2.2,
    }));
    parts.push(
      roundRect(x, PAD, colW, headH, 12, { fill: tokens.paper, width: 2 }),
    );
    parts.push(plainText(x + colW / 2, PAD + 28, col.title, { fontSize: 14, weight: focused ? 600 : 'normal' }));
    nodes.push({ x, y: PAD, w: colW, h: height - PAD * 2, kind: 'node', label: col.title });

    col.items.forEach((item, i) => {
      const ty = PAD + headH + 18 + i * ROW_H;
      parts.push(
        `<circle cx="${r(x + 18)}" cy="${r(ty - 4)}" r="3" fill="${tokens.accent}"/>`,
      );
      parts.push(
        plainText(x + 30, ty, item, { fontSize: fs, anchor: 'start' }),
      );
    });
  };

  const leftFill = fills[left.tone] || fills.paper;
  let rightFill = fills[right.tone] || fills.paper;
  if (rightFill === leftFill) {
    rightFill = leftFill === tokens.successSoft ? tokens.highlight : tokens.successSoft;
  }
  drawCol(left, PAD, leftFill);
  drawCol(right, PAD + colW + COL_GAP, rightFill);

  const vsX = PAD + colW + COL_GAP / 2;
  parts.push(
    `<circle cx="${r(vsX)}" cy="${PAD + headH + 12}" r="11" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="1.6"/>`,
  );
  parts.push(
    plainText(vsX, PAD + headH + 16, 'vs', { fontSize: 9, fill: tokens.muted }),
  );

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img">`,
    parts.join(''),
    '</svg>',
  ].join('');

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments: [] },
  });
}

function renderScale(spec) {
  const left = spec.left || { title: '', items: [], tone: 'info' };
  const right = spec.right || { title: '', items: [], tone: 'highlight' };
  const W = 680;
  const H = 330;
  const leftFocus = isFocused(spec, left.title) || (left.tone === 'highlight' && !isFocused(spec, right.title));
  const rightFocus = isFocused(spec, right.title) || (right.tone === 'highlight' && !leftFocus);
  const tilt = leftFocus && !rightFocus ? -0.55 : rightFocus && !leftFocus ? 0.55 : 0;
  const parts = [];
  const nodes = [];

  const scale = renderPart('scale', W / 2, 142, {
    tilt,
    left: left.title,
    right: right.title,
  });
  parts.push(scale.svg);
  nodes.push(scale.box);

  parts.push(plainText(W / 2, 38, '两边到底差在哪', {
    fontSize: 13,
    fill: tokens.muted,
  }));

  const colW = 270;
  const drawItems = (col, x, anchor, focused) => {
    const startX = anchor === 'end' ? x + colW : x;
    if (col.title) {
      parts.push(plainText(startX, 246, col.title, {
        fontSize: 15,
        anchor,
        weight: focused ? 600 : 'normal',
        fill: focused ? tokens.accent : tokens.ink,
      }));
    }
    col.items.slice(0, 5).forEach((item, i) => {
      parts.push(plainText(startX, 274 + i * 24, `· ${item}`, {
        fontSize: 11,
        anchor,
        fill: focused ? tokens.ink : tokens.inkSoft,
      }));
    });
  };
  drawItems(left, 36, 'start', leftFocus);
  drawItems(right, W - 36 - colW, 'end', rightFocus);

  return decorateFigure(spec, {
    width: W,
    height: H,
    parts,
    boxes: { nodes, texts: [], segments: [] },
  });
}

export function assertCompare(spec) {
  const out = renderCompare(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
