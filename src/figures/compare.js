import { tokens } from '../tokens.js';
import { arrow, estimateTextWidth, plainText, roundRect, r, wobbleLine } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { renderPart } from '../parts.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 24;
const COL_GAP = 24;
const ROW_H = 30;

const TONE_FILLS = () => ({
  info: tokens.info,
  highlight: tokens.highlight,
  paper: tokens.paper,
  success: tokens.successSoft,
  danger: tokens.danger,
});

/**
 * 双卡配色：info 和 highlight 是两种极接近的淡蓝，同框时必须拉开；
 * 同色也自动错开。给 stacked / table 用。
 */
function pairFills(lTone, rTone) {
  const fills = TONE_FILLS();
  let lf = fills[lTone] || fills.paper;
  let rf = fills[rTone] || fills.paper;
  const near = (a, b) => a === b || (a === tokens.info && b === tokens.highlight) || (a === tokens.highlight && b === tokens.info);
  if (near(lf, rf)) lf = tokens.surface2;
  if (lf === rf) rf = rf === tokens.successSoft ? tokens.highlight : tokens.successSoft;
  return { lf, rf };
}

export function renderCompare(spec) {
  if (spec.variant === 'scale') return renderScale(spec);
  if (spec.variant === 'stacked') return renderStacked(spec);
  if (spec.variant === 'table') return renderTable(spec);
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

/**
 * stacked：上下两张卡，中间一条向下箭头。
 * 适合“先这样、后那样”的时间先后 / 阶段转变类主张。
 */
function renderStacked(spec) {
  const top = spec.top || spec.left || { title: '', items: [], tone: 'info' };
  const bottom = spec.bottom || spec.right || { title: '', items: [], tone: 'highlight' };
  const fs = 12;
  const { lf, rf } = pairFills(top.tone, bottom.tone);
  const textW = Math.max(
    ...[top, bottom].flatMap((c) => [
      estimateTextWidth(c.title || '', 14),
      ...(c.items || []).map((i) => estimateTextWidth(i, fs) + 16),
    ]),
    180,
  );
  const colW = Math.min(480, textW + 64);
  const width = PAD * 2 + colW;
  const headH = 38;
  const cardH = (c) => headH + Math.max(1, (c.items || []).length) * 26 + 14;
  const arrowGap = 44;
  const topH = cardH(top);
  const botH = cardH(bottom);
  const height = PAD * 2 + topH + arrowGap + botH;

  const parts = [];
  const nodes = [];

  const drawCard = (col, y, h, fill) => {
    const focused = isFocused(spec, col.title);
    parts.push(roundRect(PAD, y, colW, h, 12, {
      fill: focused ? tokens.highlight : fill,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3 : 2.2,
    }));
    parts.push(plainText(PAD + colW / 2, y + 26, col.title || '', {
      fontSize: 14,
      weight: focused ? 600 : 'normal',
      fill: focused ? tokens.accent : tokens.ink,
    }));
    parts.push(wobbleLine(PAD + 18, y + headH - 2, PAD + colW - 18, y + headH - 2, {
      stroke: tokens.lineStrong,
      width: 1.2,
      opacity: 0.7,
    }));
    (col.items || []).forEach((item, i) => {
      const ty = y + headH + 18 + i * 26;
      parts.push(`<circle cx="${r(PAD + 26)}" cy="${r(ty - 4)}" r="3" fill="${tokens.accent}"/>`);
      parts.push(plainText(PAD + 38, ty, item, { fontSize: fs, anchor: 'start' }));
    });
    nodes.push({ x: PAD, y, w: colW, h, kind: 'node', label: col.title || '' });
  };

  drawCard(top, PAD, topH, lf);
  drawCard(bottom, PAD + topH + arrowGap, botH, rf);

  const midY = PAD + topH + 8;
  parts.push(arrow(PAD + colW / 2, midY, PAD + colW / 2, midY + arrowGap - 16, {
    stroke: tokens.accent,
    width: 2.4,
  }));
  const stepLabel = spec.stepLabel || '之后';
  parts.push(
    plainText(PAD + colW / 2 + estimateTextWidth(stepLabel, 11) / 2 + 14, midY + arrowGap / 2 - 8, stepLabel, {
      fontSize: 11,
      fill: tokens.muted,
    }),
  );

  return decorateFigure(spec, { width, height, parts, boxes: { nodes, texts: [], segments: [] } });
}

/**
 * table：表格式双卡。左右各一列，条目按行对齐逐项对照。
 * 适合对比项 ≥3、且两边条目能一一对应的主张（如 三种方案的 A vs B）。
 */
function renderTable(spec) {
  const left = spec.left || { title: '', items: [], tone: 'info' };
  const right = spec.right || { title: '', items: [], tone: 'highlight' };
  const fs = 12;
  const { lf, rf } = pairFills(left.tone, right.tone);
  const rowH = 34;
  const headH = 42;
  const rows = Math.max((left.items || []).length, (right.items || []).length, 1);
  const estCell = (c) => Math.max(
    estimateTextWidth(c.title || '', 14),
    ...(c.items || []).map((i) => estimateTextWidth(i, fs)),
  );
  const colW = Math.min(240, Math.max(150, Math.max(estCell(left), estCell(right)) + 36));
  const width = PAD * 2 + colW * 2;
  const height = PAD * 2 + headH + rows * rowH;

  const parts = [];
  const nodes = [];
  const segments = [];
  const xL = PAD;
  const xR = PAD + colW;
  const tableY = PAD;

  // 表头（双卡标题），沿用 tone 底色区分两侧
  parts.push(roundRect(xL, tableY, colW, headH, 0, { fill: lf, stroke: 'none', width: 0 }));
  parts.push(roundRect(xR, tableY, colW, headH, 0, { fill: rf, stroke: 'none', width: 0 }));
  parts.push(plainText(xL + colW / 2, tableY + 27, left.title || '', {
    fontSize: 14,
    weight: isFocused(spec, left.title) ? 600 : 'normal',
  }));
  parts.push(plainText(xR + colW / 2, tableY + 27, right.title || '', {
    fontSize: 14,
    weight: isFocused(spec, right.title) ? 600 : 'normal',
  }));
  nodes.push({ x: xL, y: tableY, w: colW, h: headH, label: left.title || '' });
  nodes.push({ x: xR, y: tableY, w: colW, h: headH, label: right.title || '' });

  // 手绘网格线
  const yHead = tableY + headH;
  const yBottom = yHead + rows * rowH;
  parts.push(wobbleLine(xL, yHead, xL + colW * 2, yHead, { stroke: tokens.ink, width: 2 }));
  parts.push(wobbleLine(xL, yBottom, xL + colW * 2, yBottom, { stroke: tokens.ink, width: 2 }));
  parts.push(wobbleLine(xL + colW, yHead, xL + colW, yBottom, { stroke: tokens.ink, width: 2 }));
  parts.push(wobbleLine(xL, tableY, xL, yBottom, { stroke: tokens.ink, width: 2 }));
  parts.push(wobbleLine(xL + colW * 2, tableY, xL + colW * 2, yBottom, { stroke: tokens.ink, width: 2 }));
  parts.push(wobbleLine(xR + colW, tableY, xR + colW, yBottom, { stroke: tokens.ink, width: 2 }));
  for (let i = 1; i < rows; i += 1) {
    const y = yHead + i * rowH;
    parts.push(wobbleLine(xL + 6, y, xL + colW * 2 - 6, y, { stroke: tokens.lineStrong, width: 1.2, opacity: 0.8 }));
    segments.push({ x1: xL, y1: y, x2: xL + colW * 2, y2: y });
  }

  for (let i = 0; i < rows; i += 1) {
    const ty = yHead + i * rowH + rowH / 2 + 4;
    if (left.items?.[i] != null) {
      parts.push(plainText(xL + colW / 2, ty, left.items[i], { fontSize: fs }));
    }
    if (right.items?.[i] != null) {
      parts.push(plainText(xR + colW / 2, ty, right.items[i], { fontSize: fs }));
    }
  }

  return decorateFigure(spec, { width, height, parts, boxes: { nodes, texts: [], segments } });
}

export function assertCompare(spec) {
  const out = renderCompare(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
