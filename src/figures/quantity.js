import { tokens } from '../tokens.js';
import { plainText, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

export function renderQuantity(spec) {
  if (spec.variant === 'line') return renderLineQuantity(spec);
  const bars = spec.bars || [];
  const width = 520;
  const height = 250;
  const left = 60;
  const bottom = height - 46;
  const top = 34;
  const plotW = width - left - 30;
  const max = Math.max(...bars.map((b) => b.value), 1);
  const slot = plotW / Math.max(1, bars.length);
  const barW = Math.min(56, slot * 0.5);

  const parts = [];
  const texts = [];
  const nodes = [];

  parts.push(
    `<path d="M${left},${top - 10} L${left},${bottom} L${width - 20},${bottom}" fill="none" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
  );

  for (let i = 1; i <= 3; i += 1) {
    const gy = bottom - ((bottom - top) * i) / 3;
    parts.push(
      `<path d="M${left + 2},${r(gy)} L${width - 22},${r(gy)}" stroke="${tokens.line}" stroke-width="1" stroke-dasharray="4 5" opacity=".55"/>`,
    );
  }

  parts.push(plainText(left - 8, top - 14, '收益', { fontSize: 9, fill: tokens.muted, anchor: 'end' }));
  parts.push(plainText(width - 22, bottom + 36, '时间', { fontSize: 9, fill: tokens.muted, anchor: 'end' }));

  bars.forEach((b, i) => {
    const x = left + slot * i + (slot - barW) / 2;
    const h = ((bottom - top) * b.value) / max;
    const y = bottom - h;
    const focused = isFocused(spec, b.at, b.label);
    const fill = focused || b.emphasis ? tokens.accent : tokens.highlight;
    parts.push(
      `<rect x="${r(x)}" y="${r(y)}" width="${r(barW)}" height="${r(h)}" rx="4" fill="${fill}" stroke="${tokens.ink}" stroke-width="${focused ? 3 : 2.2}"/>`,
    );
    parts.push(plainText(x + barW / 2, y - 8, b.label ?? String(b.value), { fontSize: 10, weight: focused ? 600 : 'normal' }));
    parts.push(
      plainText(x + barW / 2, bottom + 20, b.at || '', { fontSize: 10, fill: tokens.muted }),
    );
    nodes.push({ x, y, w: barW, h, label: b.at || b.label || String(b.value) });
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments: [] },
  });
}

function renderLineQuantity(spec) {
  const bars = spec.bars || [];
  const width = 520;
  const height = 270;
  const left = 60;
  const bottom = height - 46;
  const top = 42;
  const plotW = width - left - 30;
  const max = Math.max(...bars.map((b) => Number(b.value) || 0), 1);
  const slot = plotW / Math.max(1, bars.length - 1 || 1);
  const parts = [];
  const texts = [];
  const nodes = [];

  parts.push(
    `<path d="M${left},${top - 10} L${left},${bottom} L${width - 20},${bottom}" fill="none" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
  );
  for (let i = 1; i <= 3; i += 1) {
    const gy = bottom - ((bottom - top) * i) / 3;
    parts.push(
      `<path d="M${left + 2},${r(gy)} L${width - 22},${r(gy)}" stroke="${tokens.line}" stroke-width="1" stroke-dasharray="4 5" opacity=".55"/>`,
    );
  }
  parts.push(plainText(left - 8, top - 14, '收益', { fontSize: 9, fill: tokens.muted, anchor: 'end' }));
  parts.push(plainText(width - 22, bottom + 36, '时间', { fontSize: 9, fill: tokens.muted, anchor: 'end' }));

  const points = bars.map((b, i) => ({
    x: left + 18 + slot * i,
    y: bottom - ((bottom - top) * (Number(b.value) || 0)) / max,
    b,
  }));
  parts.push(
    `<path d="M${points.map((p) => `${r(p.x)},${r(p.y)}`).join(' L')}" fill="none" stroke="${tokens.accent}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
  points.forEach((p) => {
    const focused = isFocused(spec, p.b.at, p.b.label);
    parts.push(
      `<circle cx="${r(p.x)}" cy="${r(p.y)}" r="${focused ? 6 : 4}" fill="${focused ? tokens.accent : tokens.paper}" stroke="${tokens.accent}" stroke-width="2"/>`,
    );
    parts.push(plainText(p.x, p.y - 12, p.b.label ?? String(p.b.value), { fontSize: 10, weight: focused ? 600 : 'normal' }));
    parts.push(plainText(p.x, bottom + 20, p.b.at || '', { fontSize: 10, fill: tokens.muted }));
    nodes.push({ x: p.x - 8, y: p.y - 8, w: 16, h: 16, label: p.b.at || p.b.label || String(p.b.value) });
  });

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments: [] },
  });
}

export function assertQuantity(spec) {
  const out = renderQuantity(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
