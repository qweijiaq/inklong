import { tokens } from '../tokens.js';
import { arrow, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 28;
const ACTOR_W = 140;
const ACTOR_H = 46;
const GAP = 28;
const STEP = 58;

/**
 * 时序图。
 * actors: [{ id, label }]
 * messages: [{ from, to, label, dashed? }]
 */
export function renderSequence(spec) {
  const actors = Array.isArray(spec.actors) ? spec.actors : [];
  const messages = Array.isArray(spec.messages) ? spec.messages : [];
  if (actors.length === 0) throw new Error('时序图没有角色');
  const width = PAD * 2 + actors.length * ACTOR_W + GAP * Math.max(0, actors.length - 1);
  const height = PAD * 2 + ACTOR_H + 46 + messages.length * STEP + 24;
  const parts = [];
  const nodes = [];
  const texts = [];
  const segments = [];
  const xOf = new Map();

  actors.forEach((actor, i) => {
    const x = PAD + i * (ACTOR_W + GAP);
    xOf.set(actor.id, x + ACTOR_W / 2);
    const focused = isFocused(spec, actor.id, actor.label);
    parts.push(roundRect(x, PAD, ACTOR_W, ACTOR_H, 10, {
      fill: focused ? tokens.highlight : tokens.paper,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3 : 2.2,
    }));
    parts.push(plainText(x + ACTOR_W / 2, PAD + 29, actor.label || '', {
      fontSize: 13,
      weight: focused ? 600 : 'normal',
    }));
    nodes.push({ x, y: PAD, w: ACTOR_W, h: ACTOR_H, label: actor.label || '' });
    const lineTop = PAD + ACTOR_H + 10;
    const lineBottom = height - PAD;
    parts.push(`<path d="M${r(x + ACTOR_W / 2)},${r(lineTop)} L${r(x + ACTOR_W / 2)},${r(lineBottom)}" stroke="${tokens.line}" stroke-width="1.2" stroke-dasharray="4 5" opacity=".7"/>`);
    segments.push({ x1: x + ACTOR_W / 2, y1: lineTop, x2: x + ACTOR_W / 2, y2: lineBottom });
  });

  messages.forEach((msg, i) => {
    const x1 = xOf.get(msg.from);
    const x2 = xOf.get(msg.to);
    if (x1 === undefined || x2 === undefined) return;
    const y = PAD + ACTOR_H + 52 + i * STEP;
    const focused = isFocused(spec, msg.label);
    parts.push(arrow(x1, y, x2, y, {
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 2.8 : 2,
      dash: msg.dashed ? '6 5' : null,
    }));
    segments.push({ x1, y1: y, x2, y2: y });
    parts.push(plainText((x1 + x2) / 2, y - 10, msg.label || '', {
      fontSize: 10,
      fill: focused ? tokens.accent : tokens.inkSoft,
      weight: focused ? 600 : 'normal',
    }));
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments },
  });
}

export function assertSequence(spec) {
  const out = renderSequence(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
