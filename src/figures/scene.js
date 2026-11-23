import { tokens } from '../tokens.js';
import { chipLabel, plainText, estimateTextWidth, r } from '../svg.js';
import { renderPart } from '../parts.js';
import { decorateFigure, isFocused } from './decor.js';
import { checkOcclusion, rectsIntersect } from '../layout.js';

const PANEL_W = 360;
const PANEL_H = 286;
const CAP_H = 34;
const PAD = 16;
const GAP = 16;

const PART_WIDTH = {
  person: 44,
  cart: 64,
  box: 50,
  scale: 90,
  clock: 38,
  coins: 38,
  house: 80,
  tree: 52,
  table: 68,
  door: 44,
  gear: 42,
  bulb: 48,
  arrowDown: 16,
  road: 320,
};

function columnsFor(count) {
  if (count <= 1) return 1;
  if (count <= 6) return 2;
  return 3;
}

function naturalWidth(part) {
  return PART_WIDTH[part.part] || 48;
}

function truncate(text, maxW, fontSize) {
  let label = text;
  while (label.length > 1 && estimateTextWidth(label, fontSize) + 14 > maxW) {
    label = `${label.slice(0, -2)}…`;
  }
  return label;
}


function renderActionPanel(panel, ox, oy, parts, texts) {
  const poseMap = { push: 'push', block: 'idle', reach: 'point', face: 'idle', carry: 'carry' };
  const action = panel.action || 'face';
  const left = panel.direction === 'left';
  const actor = panel.actor || { part: 'person' };
  const object = panel.object || null;
  const extras = panel.extra || [];

  const baseline = oy + 186;
  const centerX = ox + PANEL_W / 2;
  const moodFor = { block: 'worried', reach: 'worried', push: 'determined', carry: 'determined', face: 'neutral' };
  const mood = panel.mood || moodFor[action] || 'neutral';

  const label = (x, y, text) => {
    if (!text) return;
    const c = chipLabel(x, y, truncate(text, 130, 12), { fontSize: 12, fill: tokens.ink });
    parts.push(c.svg);
    texts.push({ ...c.box, cover: true });
  };

  const drawExtras = (yBase = 96, filter = () => true) => {
    const list = extras.filter(filter);
    list.forEach((p, i) => {
      const step = (PANEL_W - 60) / Math.max(1, list.length + 1);
      const x = ox + 30 + step * (i + 1);
      const y = oy + yBase;
      // 没有指定说话人的气泡会指错人，改成不指向任何人的说明标签。
      if (p.part === 'bubble') {
        const text = p.label || p.text || '';
        if (!text) return;
        const c = chipLabel(x, y + 6, truncate(text, 140, 11), { fontSize: 11, fill: tokens.ink });
        parts.push(c.svg);
        texts.push({ ...c.box, cover: true });
        return;
      }
      const out = renderPart(p.part, 0, 0, { ...p });
      parts.push(`<g transform="translate(${r(x)},${r(y)}) scale(0.85)">${out.svg}</g>`);
      if (p.label) {
        const c = chipLabel(x, y + 22, truncate(p.label, 110, 11), { fontSize: 11, fill: tokens.muted });
        parts.push(c.svg);
        texts.push({ ...c.box, cover: true });
      }
    });
  };

  if (Array.isArray(panel.crowd) && panel.crowd.length > 0) {
    const people = panel.crowd.slice(0, 4);
    const n = people.length;
    const spread = PANEL_W - 90;
    const xs = people.map((_, i) => ox + 45 + (spread / Math.max(1, n - 1)) * i);

    if (panel.table !== false) {
      const tableOut = renderPart('table', centerX, baseline + 40, { w: Math.min(PANEL_W - 70, 60 + n * 46) });
      parts.push(tableOut.svg);
    }

    xs.forEach((x, i) => {
      parts.push(`<ellipse cx="${r(x)}" cy="${r(baseline + 4)}" rx="22" ry="5" fill="#d9d5c9" opacity=".55"/>`);
      const out = renderPart('person', 0, 0, { ...people[i], mood: people[i].mood || (i === 0 ? 'determined' : 'neutral') });
      parts.push(`<g transform="translate(${r(x)},${r(baseline)}) scale(0.92)">${out.svg}</g>`);
      label(x, baseline + 26, people[i].label);
    });
    return;
  }

  if (panel.partner) {
    const ax = ox + PANEL_W * 0.33;
    const px = ox + PANEL_W * 0.67;
    for (const x of [ax, px]) {
      parts.push(`<ellipse cx="${r(x)}" cy="${r(baseline + 4)}" rx="24" ry="5" fill="#d9d5c9" opacity=".55"/>`);
    }
    const a = renderPart('person', 0, 0, {
      ...actor,
      pose: actor.pose || poseMap[action] || 'idle',
      mood,
    });
    parts.push(`<g transform="translate(${r(ax)},${r(baseline)})">${a.svg}</g>`);
    const b = renderPart('person', 0, 0, { ...panel.partner, flip: true, mood: panel.partner.mood || 'neutral' });
    parts.push(`<g transform="translate(${r(px)},${r(baseline)})">${b.svg}</g>`);

    label(ax, baseline + 22, actor.label);
    label(px, baseline + 22, panel.partner.label);

    if (object) {
      if (action === 'carry') {
        label(ax - 20, baseline + 50, object.label);
      } else {
        const ox2 = left ? px + 54 : ax - 54;
        const out = renderPart(object.part, 0, 0, {});
        parts.push(`<g transform="translate(${r(ox2)},${r(baseline)}) scale(0.82)">${out.svg}</g>`);
        label(ox2, baseline + 48, object.label);
      }
    }
    drawExtras(46, (p) => p.part !== 'target');
    drawExtras(250, (p) => p.part === 'target');

    const dialogue = Array.isArray(panel.dialogue) ? panel.dialogue.slice(0, 2) : [];
    dialogue.forEach((d, i) => {
      const who = d.who === 'partner' ? px : ax;
      const out = renderPart('bubble', who, baseline - 66 - i * 4, { text: d.text || '' });
      parts.push(out.svg);
    });
    return;
  }

  // 动作 + 对象能拼成固定组合的，直接用组合件
  const composite =
    action === 'push' && object?.part === 'cart'
      ? 'pushCart'
      : action === 'block' && ['door', 'wall'].includes(object?.part)
        ? 'blockedDoor'
        : action === 'reach' && ['box', 'shelf'].includes(object?.part)
          ? 'reachShelf'
          : null;

  if (composite) {
    const out = renderPart(composite, centerX, baseline, {});
    parts.push(out.svg);
    label(centerX - 18, baseline + 22, actor.label);
    if (object?.label) label(centerX + 34, baseline + 50, object.label);
    drawExtras();
    return;
  }

  const aw = naturalWidth(actor.part);
  const ow = object ? naturalWidth(object.part) : 0;
  const gap = action === 'push' ? 0 : action === 'block' ? 0 : action === 'reach' ? 28 : 12;
  const total = aw + (object ? ow + gap : 0);
  const s = Math.min(1, (PANEL_W - 60) / Math.max(total, 1));

  const unitLeft = centerX - (total * s) / 2;
  const actorX = left ? unitLeft + total * s - (aw * s) / 2 : unitLeft + (aw * s) / 2;
  const objectX = left ? unitLeft + (ow * s) / 2 : unitLeft + aw * s + gap * s + (ow * s) / 2;

  const draw = (part, x, opts) => {
    const out = renderPart(part.part, 0, 0, { ...part, ...opts });
    parts.push(`<g transform="translate(${r(x)},${r(baseline)}) scale(${r(s)})">${out.svg}</g>`);
    return out;
  };

  parts.push(
    `<ellipse cx="${r(actorX)}" cy="${r(baseline + 4)}" rx="${r(26 * s)}" ry="5" fill="#d9d5c9" opacity=".55"/>`,
  );
  const carriedBox = action === 'carry' && object?.part === 'box';
  if (object && !carriedBox) {
    parts.push(
      `<ellipse cx="${r(objectX)}" cy="${r(baseline + 4)}" rx="${r(24 * s)}" ry="5" fill="#d9d5c9" opacity=".55"/>`,
    );
  }

  draw({ ...actor, pose: actor.pose || poseMap[action] || 'idle', mood }, actorX, { flip: left ? false : true });
  if (object && !carriedBox) draw(object, objectX, {});

  drawExtras();
  label(actorX, baseline + 22, actor.label);
  if (object?.label) {
    label(carriedBox ? actorX + 30 : objectX, baseline + 48, object.label);
  }
}


function drawSetting(setting, ox, oy, parts) {
  if (setting === 'indoor') {
    parts.push(
      `<g opacity=".45"><rect x="${ox + 26}" y="${oy + 34}" width="46" height="38" rx="3" fill="none" stroke="${tokens.line}" stroke-width="1.4"/><path d="M${ox + 49},${oy + 34} V${oy + 72} M${ox + 26},${oy + 53} H${ox + 72}" stroke="${tokens.line}" stroke-width="1.2"/></g>`,
    );
  } else if (setting === 'night') {
    parts.push(
      `<g opacity=".55"><path d="M${ox + PANEL_W - 62},${oy + 44} a16,16 0 1,0 12,26 a13,13 0 1,1 -12,-26 Z" fill="#eeede6" stroke="${tokens.line}" stroke-width="1.4"/><circle cx="${ox + 46}" cy="${oy + 38}" r="1.4" fill="${tokens.line}"/><circle cx="${ox + 72}" cy="${oy + 56}" r="1.2" fill="${tokens.line}"/><circle cx="${ox + 96}" cy="${oy + 40}" r="1.4" fill="${tokens.line}"/></g>`,
    );
  } else if (setting === 'rain') {
    const lines = [];
    for (let i = 0; i < 9; i += 1) {
      const x = ox + 34 + i * 34;
      lines.push(`<path d="M${x},${oy + 40} l-6,16" stroke="${tokens.line}" stroke-width="1.2" opacity=".5"/>`);
    }
    parts.push(`<g>${lines.join('')}</g>`);
    parts.push(
      `<ellipse cx="${ox + PANEL_W / 2}" cy="${oy + 190}" rx="90" ry="6" fill="${tokens.line}" opacity=".18"/>`,
    );
  } else if (setting === 'outdoor') {
    parts.push(
      `<g opacity=".6"><rect x="${ox + PANEL_W - 58}" y="${oy + 150}" width="6" height="36" fill="#b7a98c" stroke="${tokens.line}" stroke-width="1.2"/><circle cx="${ox + PANEL_W - 55}" cy="${oy + 140}" r="18" fill="#e8ece2" stroke="${tokens.line}" stroke-width="1.4"/><path d="M${ox + 40},${oy + 46} q8,-10 16,0 q8,-10 16,0" fill="none" stroke="${tokens.line}" stroke-width="1.4" opacity=".7"/></g>`,
    );
  }
}

export function renderScene(spec) {
  const panels = spec.panels || [];
  const n = Math.max(1, panels.length);
  const cols = columnsFor(n);
  const rows = Math.ceil(n / cols);

  const width = PAD * 2 + cols * PANEL_W + (cols - 1) * GAP;
  const height = PAD * 2 + rows * (PANEL_H + CAP_H) + Math.max(0, rows - 1) * GAP;

  const parts = [];
  const texts = [];
  const nodes = [];

  panels.forEach((panel, pi) => {
    const col = pi % cols;
    const row = Math.floor(pi / cols);
    const ox = PAD + col * (PANEL_W + GAP);
    const oy = PAD + row * (PANEL_H + CAP_H + GAP);

    parts.push(
      `<rect x="${ox}" y="${oy}" width="${PANEL_W}" height="${PANEL_H}" rx="10" fill="none" stroke="${tokens.line}" stroke-width="1" stroke-dasharray="4 5"/>`,
    );
    if (panel.caption) {
      parts.push(
        plainText(ox + PANEL_W / 2, oy + PANEL_H + 24, panel.caption, {
          fontSize: 15,
          fill: tokens.ink,
        }),
      );
    }

    drawSetting(panel.setting, ox, oy, parts);

    // 地面线：让零件有"站得住"的场地感
    const hasRoad = (panel.parts || []).some((p) => p.part === 'road');
    if (!hasRoad && panel.background !== 'none') {
      parts.push(
        `<path d="M${ox + 26},${oy + 186} C${ox + 120},${oy + 184} ${ox + 240},${oy + 188} ${ox + PANEL_W - 26},${oy + 186}" fill="none" stroke="${tokens.line}" stroke-width="1.6" opacity=".55"/>`,
      );
    }

    if (panel.actor || panel.partner || (Array.isArray(panel.crowd) && panel.crowd.length > 0)) {
      renderActionPanel(panel, ox, oy, parts, texts);
      return;
    }

    const list = panel.parts || [];
    const roads = list.filter((p) => p.part === 'road');
    const bubbles = list.filter((p) => p.part === 'bubble');
    const fg = list.filter((p) => p.part !== 'road' && p.part !== 'bubble');

    for (const road of roads) {
      const out = renderPart('road', ox + PANEL_W / 2, oy + 190, { len: 316 });
      parts.push(out.svg);
    }

    const OBJECTS = new Set(['cart', 'box', 'door', 'wall', 'table', 'house', 'tree', 'scale', 'gear', 'phone', 'calendar', 'battery']);
    const makeUnits = (list) => {
      const units = [];
      for (let i = 0; i < list.length; i += 1) {
        const a = list[i];
        const b = list[i + 1];
        if (a.part === 'person' && b && OBJECTS.has(b.part)) {
          units.push([a, b]);
          i += 1;
        } else if (b && b.part === 'person' && OBJECTS.has(a.part)) {
          units.push([a, b]);
          i += 1;
        } else {
          units.push([a]);
        }
      }
      return units;
    };

    const units = makeUnits(fg);
    const perRow = units.length <= 3 ? Math.max(1, units.length) : Math.ceil(units.length / 2);
    const rowCount = Math.max(1, Math.ceil(units.length / perRow));
    const baselines = rowCount === 1 ? [oy + 178] : [oy + 104, oy + 226];
    const unitSlot = (PANEL_W - 28) / perRow;
    const placed = [];

    for (let ri = 0; ri < rowCount; ri += 1) {
      const slice = units.slice(ri * perRow, (ri + 1) * perRow);
      const baseline = baselines[Math.min(ri, baselines.length - 1)];

      slice.forEach((unit, k) => {
        const gap = 8;
        const total = unit.reduce((sum, p) => sum + naturalWidth(p), 0) + gap * (unit.length - 1);
        const s = Math.min(1, (unitSlot - 8) / total);
        const cx = ox + 14 + unitSlot * (k + 0.5);
        let cursor = cx - (total * s) / 2;

        unit.forEach((p, j) => {
          const w = naturalWidth(p);
          const px = cursor + (w * s) / 2;
          const faceLeft = j === 1 && unit[0].part !== 'person' && p.part === 'person';
          const out = renderPart(p.part, 0, 0, { ...p, flip: faceLeft });
          parts.push(`<g transform="translate(${r(px)},${r(baseline)}) scale(${r(s)})">${out.svg}</g>`);
          placed.push({
            x: px,
            top: baseline - (out.box.h || 50) * s,
            baseline,
            label: p.label,
            maxW: Math.max(40, (unitSlot - 8) / unit.length - 4),
          });
          cursor += (w + gap) * s;
        });
      });
    }

    // 标签：奇偶错层，宽度按列宽截断，避免互相压住
    placed.forEach((item, index) => {
      if (!item.label) return;
      nodes.push({
        x: item.x - 16,
        y: item.top,
        w: 32,
        h: Math.max(24, item.baseline - item.top),
        label: item.label,
      });
      const lane = index % 2;
      const y = item.baseline + 20 + lane * 24;
      const label = truncate(item.label, item.maxW, 12);
      const c = chipLabel(item.x, y, label, { fontSize: 12, fill: tokens.ink });
      parts.push(c.svg);
      texts.push({ ...c.box, cover: true });
    });

    // 气泡：挂在最近的零件上方
    bubbles.forEach((b, bi) => {
      let target = placed[bi % Math.max(1, placed.length)];
      if (b.at && placed.length > 0) {
        target = placed.reduce((best, item) =>
          Math.abs(item.x - (b.at[0] + ox)) < Math.abs(best.x - (b.at[0] + ox)) ? item : best,
        );
      }
      const bx = target ? target.x : ox + PANEL_W / 2;
      const by = target ? Math.max(oy + 36, target.top - 8) : oy + 40;
      const out = renderPart('bubble', bx, by, { ...b, text: b.label || b.text || '' });
      parts.push(out.svg);
    });
  });

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img">`,
    parts.join(''),
    '</svg>',
  ].join('');

  const focusNode = nodes.find((n) => isFocused(spec, n.label));
  if (focusNode) {
    parts.push(
      `<rect x="${focusNode.x - 4}" y="${focusNode.y - 4}" width="${focusNode.w + 8}" height="${focusNode.h + 8}" rx="10" fill="none" stroke="${tokens.accent}" stroke-width="1.6" stroke-dasharray="4 4" opacity=".8"/>`,
    );
  }

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments: [] },
  });
}

export function assertScene(spec) {
  const out = renderScene(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
