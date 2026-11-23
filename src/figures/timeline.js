import { tokens } from '../tokens.js';
import { chipLabel, estimateTextWidth, plainText, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 34;

export function renderTimeline(spec) {
  if (spec.variant === 'vertical') return renderVerticalTimeline(spec);
  const events = spec.events || [];
  const step = 132;
  const maxLabelW = Math.max(
    0,
    ...events.map((ev) =>
      Math.max(estimateTextWidth(ev.label || '', 11) + 28, estimateTextWidth(ev.at || '', 10) + 28),
    ),
  );
  // 两端标签是居中的，必须给半个标签宽度留出空间，否则会被画布裁掉。
  const edge = Math.max(PAD, maxLabelW / 2 + 10);
  const width = Math.max(520, step * Math.max(0, events.length - 1) + edge * 2);
  const height = 210;
  const lineY = 104;

  const parts = [];
  const texts = [];
  const nodes = [];
  const segments = [{ x1: edge, y1: lineY, x2: width - edge, y2: lineY }];

  parts.push(
    `<path d="M${edge},${lineY} C${width * 0.35},${lineY - 3} ${width * 0.65},${lineY + 3} ${width - edge},${lineY}" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
  );

  events.forEach((ev, i) => {
    const x = edge + i * step;
    const above = i % 2 === 0;
    const focused = isFocused(spec, ev.label, ev.at);
    parts.push(`<circle cx="${r(x)}" cy="${lineY}" r="${focused ? 9 : 6}" fill="${focused ? tokens.accent : tokens.accent}"/>`);
    if (focused) {
      parts.push(`<circle cx="${r(x)}" cy="${lineY}" r="14" fill="none" stroke="${tokens.accent}" stroke-width="1.4" stroke-dasharray="3 4"/>`);
    }
    parts.push(
      `<path d="M${r(x)},${lineY - 8} L${r(x)},${above ? lineY - 34 : lineY + 34}" stroke="${tokens.line}" stroke-width="1.2" stroke-dasharray="3 3"/>`,
    );
    const label = chipLabel(x, above ? lineY - 46 : lineY + 46, ev.label, {
      fontSize: 11,
      fill: tokens.ink,
    });
    parts.push(label.svg);
    texts.push({ ...label.box, cover: true });
    const year = chipLabel(x, above ? lineY - 26 : lineY + 26, ev.at, {
      fontSize: 10,
      fill: tokens.accent,
    });
    parts.push(year.svg);
    texts.push({ ...year.box, cover: true });
    nodes.push({ x: x - 34, y: above ? lineY - 56 : lineY + 36, w: 68, h: 24, label: ev.label });
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments },
  });
}

function renderVerticalTimeline(spec) {
  const events = spec.events || [];
  const PAD = 28;
  const width = 560;
  const rowH = 74;
  const height = PAD * 2 + Math.max(1, events.length) * rowH;
  const lineX = 86;
  const parts = [];
  const texts = [];
  const nodes = [];
  const segments = [];

  parts.push(
    `<path d="M${lineX},${PAD} L${lineX},${height - PAD}" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
  );
  segments.push({ x1: lineX, y1: PAD, x2: lineX, y2: height - PAD });

  events.forEach((ev, i) => {
    const cy = PAD + rowH * i + rowH / 2;
    const focused = isFocused(spec, ev.label, ev.at);
    parts.push(
      `<circle cx="${lineX}" cy="${r(cy)}" r="${focused ? 9 : 6}" fill="${tokens.accent}"/>`,
      `<path d="M${lineX},${r(cy)} L${lineX + 22},${r(cy)}" stroke="${tokens.line}" stroke-width="1.2"/>`,
    );
    if (focused) {
      parts.push(`<circle cx="${lineX}" cy="${r(cy)}" r="14" fill="none" stroke="${tokens.accent}" stroke-width="1.4" stroke-dasharray="3 4"/>`);
    }
    parts.push(
      `<rect x="${lineX + 24}" y="${r(cy - 26)}" width="${width - lineX - PAD - 24}" height="52" rx="9" fill="${focused ? tokens.highlight : tokens.paper}" stroke="${focused ? tokens.accent : tokens.lineStrong}" stroke-width="${focused ? 2.6 : 1.4}"/>`,
    );
    const at = chipLabel(lineX + 46, cy - 8, ev.at, { fontSize: 10, fill: tokens.accent });
    parts.push(at.svg);
    texts.push({ ...at.box, cover: true });
    parts.push(plainText(lineX + 46, cy + 14, ev.label, { fontSize: 13, anchor: 'start' }));
    nodes.push({ x: lineX + 24, y: cy - 26, w: width - lineX - PAD - 24, h: 52, label: ev.label });
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments },
  });
}

export function assertTimeline(spec) {
  const out = renderTimeline(spec);
  const issues = checkOcclusion(out.boxes);
  for (const box of out.boxes.texts) {
    if (box.x < 0 || box.y < 0 || box.x + box.w > out.width || box.y + box.h > out.height) {
      issues.push('时间线标签超出画布');
      break;
    }
  }
  return { out, issues };
}
