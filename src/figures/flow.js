import { tokens } from '../tokens.js';
import { arrow, estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 24;
const STEP_GAP = 28;
const BOX_H = 52;

export function renderFlow(spec) {
  if (spec.variant === 'pipeline') return renderPipeline(spec);
  const steps = spec.steps || [];
  const fs = 13;
  const width = Math.max(
    420,
    ...steps.map((s) => estimateTextWidth(s.label, fs) + 190),
  );
  const boxX = 58;
  const boxW = width - boxX - PAD;

  const placed = [];
  let y = PAD + 8;

  const parts = [];
  const segments = [];

  steps.forEach((step, i) => {
    const cy = y + BOX_H / 2;
    parts.push(
      `<circle cx="30" cy="${r(cy)}" r="15" fill="${tokens.highlight}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
    );
    parts.push(plainText(30, cy + 4, String(i + 1), { fontSize: 12 }));

    const focused = isFocused(spec, step.label, step.detail);
    parts.push(roundRect(boxX, y, boxW, BOX_H, 10, {
      fill: focused ? tokens.highlight : tokens.paper,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3 : 2.2,
    }));
    const midX = boxX + boxW / 2;
    if (step.detail) {
      parts.push(plainText(midX, cy - 2, step.label, { fontSize: fs, anchor: 'middle' }));
      parts.push(
        plainText(midX, cy + 16, step.detail, {
          fontSize: 10,
          anchor: 'middle',
          fill: tokens.muted,
        }),
      );
    } else {
      parts.push(plainText(midX, cy + 5, step.label, { fontSize: fs, anchor: 'middle' }));
    }

    placed.push({ x: boxX, y, w: boxW, h: BOX_H, kind: 'node', label: step.label });

    if (i < steps.length - 1) {
      const ay1 = y + BOX_H;
      const ay2 = y + BOX_H + STEP_GAP - 6;
      segments.push({ x1: 30, y1: ay1, x2: 30, y2: ay2 });
      parts.push(arrow(30, ay1, 30, ay2, { width: 2 }));
    }
    y += BOX_H + STEP_GAP;
  });

  const height = Math.ceil(y - STEP_GAP + PAD);

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes: placed, texts: [], segments },
  });
}

function renderPipeline(spec) {
  const steps = spec.steps || [];
  const cardW = 160;
  const cardH = 84;
  const gap = 34;
  const width = Math.max(420, 48 + steps.length * cardW + Math.max(0, steps.length - 1) * gap);
  const height = 190;
  const parts = [];
  const nodes = [];

  steps.forEach((step, i) => {
    const x = 24 + i * (cardW + gap);
    const y = 50;
    const focused = isFocused(spec, step.label, step.detail);
    parts.push(
      `<circle cx="${r(x + 20)}" cy="${r(y + 20)}" r="13" fill="${tokens.highlight}" stroke="${tokens.ink}" stroke-width="2"/>`,
    );
    parts.push(plainText(x + 20, y + 24, String(i + 1), { fontSize: 11 }));
    parts.push(roundRect(x, y, cardW, cardH, 12, {
      fill: focused ? tokens.highlight : tokens.paper,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3 : 2.2,
    }));
    parts.push(plainText(x + cardW / 2, y + 44, step.label, { fontSize: 13, weight: focused ? 600 : 'normal' }));
    if (step.detail) {
      parts.push(plainText(x + cardW / 2, y + 64, step.detail, { fontSize: 10, fill: tokens.muted }));
    }
    nodes.push({ x, y, w: cardW, h: cardH, label: step.label });
    if (i < steps.length - 1) {
      parts.push(arrow(x + cardW + 4, y + cardH / 2, x + cardW + gap - 8, y + cardH / 2, {
        stroke: focused ? tokens.accent : tokens.ink,
        width: 2,
      }));
    }
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts: [], segments: [] },
  });
}

export function assertFlow(spec) {
  const out = renderFlow(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
