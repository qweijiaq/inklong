import { tokens } from '../tokens.js';
import { arrow, chipLabel, estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const BOX_H = 54;
const GAP_X = 92;
const GAP_Y = 88;

function boxSize(label) {
  return { w: Math.max(150, estimateTextWidth(label || '', 13) + 44), h: BOX_H };
}

/**
 * 状态机 / 状态转移图。
 * states: [{ id, label }]
 * transitions: [{ from, to, label }]
 */
export function renderStateMachine(spec) {
  const states = Array.isArray(spec.states) ? spec.states : [];
  const transitions = Array.isArray(spec.transitions) ? spec.transitions : [];
  if (states.length === 0) throw new Error('状态机没有状态');
  const parts = [];
  const nodes = [];
  const texts = [];
  const segments = [];
  const byId = new Map();
  const cycle = spec.variant === 'cycle';

  let width;
  let height;
  if (cycle) {
    const radius = Math.max(150, 60 + Math.max(...states.map((s) => boxSize(s.label).w / 2)));
    width = radius * 2 + 220;
    height = radius * 2 + 180;
    const cx = width / 2;
    const cy = height / 2;
    states.forEach((state, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / states.length;
      const size = boxSize(state.label);
      const x = cx + Math.cos(ang) * radius - size.w / 2;
      const y = cy + Math.sin(ang) * radius - size.h / 2;
      const box = { id: state.id, x, y, ...size, label: state.label || '' };
      byId.set(state.id, box);
      nodes.push(box);
    });
  } else {
    const cols = states.length <= 3 ? states.length : 2;
    const rows = Math.ceil(states.length / cols);
    const cellW = Math.max(...states.map((s) => boxSize(s.label).w + 44));
    const cellH = BOX_H + GAP_Y;
    width = 56 + cols * cellW + (cols - 1) * GAP_X;
    height = 56 + rows * cellH;
    states.forEach((state, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const size = boxSize(state.label);
      const x = 28 + col * (cellW + GAP_X) + (cellW - size.w) / 2;
      const y = 28 + row * cellH;
      const box = { id: state.id, x, y, ...size, label: state.label || '' };
      byId.set(state.id, box);
      nodes.push(box);
    });
  }

  states.forEach((state) => {
    const box = byId.get(state.id);
    const focused = isFocused(spec, state.id, state.label);
    parts.push(roundRect(box.x, box.y, box.w, box.h, box.h / 2, {
      fill: focused ? tokens.highlight : tokens.paper,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3.2 : 2.2,
    }));
    parts.push(plainText(box.x + box.w / 2, box.y + box.h / 2 + 5, state.label || '', {
      fontSize: 13,
      weight: focused ? 600 : 'normal',
    }));
  });

  transitions.forEach((tr) => {
    const a = byId.get(tr.from);
    const b = byId.get(tr.to);
    if (!a || !b) return;
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const dx = bc.x - ac.x;
    const dy = bc.y - ac.y;
    const len = Math.hypot(dx, dy) || 1;
    const start = { x: ac.x + (dx / len) * (a.w / 2), y: ac.y + (dy / len) * (a.h / 2) };
    const end = { x: bc.x - (dx / len) * (b.w / 2), y: bc.y - (dy / len) * (b.h / 2) };
    const focused = isFocused(spec, tr.label);
    parts.push(arrow(start.x, start.y, end.x, end.y, {
      stroke: focused ? tokens.accent : tokens.inkSoft,
      width: focused ? 2.8 : 2,
    }));
    segments.push({ x1: start.x, y1: start.y, x2: end.x, y2: end.y });
    if (tr.label) {
      const chip = chipLabel((start.x + end.x) / 2, (start.y + end.y) / 2 - 14, tr.label, {
        fontSize: 9,
        fill: focused ? tokens.accent : tokens.inkSoft,
      });
      parts.push(chip.svg);
      texts.push({ ...chip.box, cover: true });
    }
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments },
  });
}

export function assertStateMachine(spec) {
  const out = renderStateMachine(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
