import { tokens } from '../tokens.js';
import { arrow, chipLabel, estimateTextWidth, plainText, roundRect, r } from '../svg.js';
import { checkOcclusion, rectsIntersect } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

// 泳道图：横向泳道，步骤按时间列对齐，跨泳道箭头连接。
// lanes:[{label, steps:[{text, note?}]}], links:[{from:'0-1', to:'1-2', label?}]
const PAD = 26;
const LABEL_W = 96;
const COL_GAP = 20;
const LANE_GAP = 10;
const CARD_H = 44;
const CARD_H_NOTE = 60;
const BYPASS_W = 46;
const BYPASS_W_LABELED = 78;
const CHIP_FS = 10;

function parseEnd(key) {
  const m = String(key ?? '').match(/^(\d+)\s*[-.:]\s*(\d+)$/);
  if (!m) return null;
  return { lane: Number(m[1]), step: Number(m[2]) };
}

/** 链接标签兜底截断：超 4 字收进 4 字 + 省略号。 */
function shortLabel(text) {
  const chars = [...String(text)];
  return chars.length > 4 ? `${chars.slice(0, 4).join('')}…` : String(text);
}

function chipWidth(text) {
  return estimateTextWidth(text, CHIP_FS) + 14;
}

/**
 * 标签避让放置：按候选位置依次试放，要求完全在画布内且不与任何卡片/已放标签相交；
 * 全字放不下就截到 4 字再试，仍放不下回退首选位置（chip 有纸底，压边可读）。
 */
function placeChip(text, candidates, obstacles, placed, canvasW, canvasH, attrs) {
  const tryText = (t) => {
    for (const [cx, cy] of candidates) {
      const chip = chipLabel(cx, cy, t, attrs);
      const b = chip.box;
      if (b.x < 2 || b.y < 2 || b.x + b.w > canvasW - 2 || b.y + b.h > canvasH - 2) continue;
      if (obstacles.some((o) => rectsIntersect(b, o, 1))) continue;
      if (placed.some((p) => rectsIntersect(b, p, 1))) continue;
      return chip;
    }
    return null;
  };
  return (
    tryText(String(text)) ||
    tryText(shortLabel(text)) ||
    chipLabel(candidates[0][0], candidates[0][1], shortLabel(text), attrs)
  );
}

/** 绕行箭头：从源卡侧边探出、贴着列间隙走到目标卡侧边，手工补箭头头部。 */
function bypassArrow(x1, y1, x2, y2, bulge, stroke, width) {
  const d = `M${r(x1)},${r(y1)} C${r(bulge)},${r(y1)} ${r(bulge)},${r(y2)} ${r(x2)},${r(y2)}`;
  const dir = Math.sign(x2 - bulge) || 1;
  const head = 8;
  const headSvg = `<path d="M${r(x2)},${r(y2)} L${r(x2 - dir * head - 2)},${r(y2 - head * 0.55)} M${r(x2)},${r(y2)} L${r(x2 - dir * head + 2)},${r(y2 + head * 0.55)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>${headSvg}`;
}

export function renderSwimlane(spec) {
  const lanes = (Array.isArray(spec.lanes) ? spec.lanes : []).slice(0, 4);
  const links = Array.isArray(spec.links) ? spec.links : [];
  if (lanes.length < 2) throw new Error('泳道图至少需要两条泳道');

  const cols = Math.max(1, ...lanes.map((l) => (Array.isArray(l.steps) ? l.steps.length : 0)));
  // 预扫描链接：带标签的跨列链接要撑开列间隙，带标签的外侧绕行要撑开绕行走廊。
  let hLabelW = 0;
  let bypassLabeled = false;
  for (const link of links.slice(0, 10)) {
    const a = parseEnd(link.from);
    const b = parseEnd(link.to);
    if (!a || !b || !link.label) continue;
    if (a.lane === b.lane && a.step === b.step) continue;
    if (a.step === b.step) {
      if (Math.abs(a.lane - b.lane) >= 2) bypassLabeled = true;
    } else {
      hLabelW = Math.max(hLabelW, chipWidth(shortLabel(link.label)));
    }
  }
  const colGap = Math.min(64, Math.max(COL_GAP, hLabelW + 8));
  // 每列宽度取该列最宽步骤文字，钳在 [128, 214] 防止失衡。
  const colW = [];
  for (let c = 0; c < cols; c += 1) {
    let w = 128;
    for (const lane of lanes) {
      const st = (lane.steps || [])[c];
      if (!st) continue;
      const text = String(st.text ?? st);
      const note = String(st.note ?? '');
      w = Math.max(w, Math.max(estimateTextWidth(text, 12), estimateTextWidth(note, 10)) + 34);
    }
    colW.push(Math.min(214, w));
  }
  const gridX = PAD + LABEL_W + 18;
  const colX = [];
  let cursor = gridX;
  for (const w of colW) {
    colX.push(cursor);
    cursor += w + colGap;
  }
  const laneRowH = Math.max(...lanes.map((l) => (l.steps || []).some((s) => s && s.note) ? CARD_H_NOTE : CARD_H)) + 22;

  // 先算好每个步骤卡片的位置，链接才能预先分类（同列跨两条以上泳道的要走外侧绕行）。
  const cardOf = new Map();
  lanes.forEach((lane, i) => {
    const rowY = PAD + i * (laneRowH + LANE_GAP);
    (lane.steps || []).forEach((raw, j) => {
      const st = typeof raw === 'string' ? { text: raw } : raw || {};
      const cw = colW[j] ?? colW[colW.length - 1];
      const x = (colX[j] ?? gridX) + 2;
      const ch = st.note ? CARD_H_NOTE : CARD_H;
      const cy = rowY + laneRowH / 2;
      cardOf.set(`${i}-${j}`, { x, y: cy - ch / 2, w: cw - 4, h: ch, cx: x + (cw - 4) / 2, cy });
    });
  });

  const resolved = [];
  for (const link of links.slice(0, 10)) {
    const a = parseEnd(link.from);
    const b = parseEnd(link.to);
    if (!a || !b) continue;
    const ca = cardOf.get(`${a.lane}-${a.step}`);
    const cb = cardOf.get(`${b.lane}-${b.step}`);
    if (!ca || !cb || (a.lane === b.lane && a.step === b.step)) continue;
    let mode = 'h';
    if (a.step === b.step) mode = Math.abs(a.lane - b.lane) >= 2 ? 'bypass' : 'v';
    resolved.push({ link, ca, cb, mode, laneA: a.lane, laneB: b.lane });
  }
  const hasBypass = resolved.some((l) => l.mode === 'bypass');
  const bypassW = bypassLabeled ? BYPASS_W_LABELED : BYPASS_W;

  const width = Math.ceil(cursor - colGap + PAD + (hasBypass ? bypassW : 0));
  const height = Math.ceil(PAD * 2 + lanes.length * laneRowH + (lanes.length - 1) * LANE_GAP);

  const parts = [];
  const nodes = [];
  const texts = [];
  const segments = [];

  lanes.forEach((lane, i) => {
    const y = PAD + i * (laneRowH + LANE_GAP);
    const laneFocused = isFocused(spec, lane.label);
    // 泳道底色带：先画，不参与碰撞盒（否则步骤盒与之相交）。
    parts.push(roundRect(PAD, y, width - PAD * 2, laneRowH, 10, {
      fill: i % 2 === 0 ? tokens.surface3 : tokens.surface2,
      opacity: laneFocused ? 0.95 : 0.5,
      stroke: tokens.lineSoft,
      width: 1.2,
    }));
    // 泳道名卡片
    const lw = LABEL_W - 12;
    const ly = y + laneRowH / 2 - 17;
    parts.push(roundRect(PAD + 6, ly, lw, 34, 8, {
      fill: laneFocused ? tokens.highlight : tokens.paper,
      stroke: laneFocused ? tokens.accent : tokens.ink,
      width: laneFocused ? 2.8 : 2,
    }));
    parts.push(plainText(PAD + 6 + lw / 2, ly + 22, String(lane.label || ''), {
      fontSize: 13,
      weight: laneFocused ? 600 : 'normal',
    }));
    nodes.push({ x: PAD + 6, y: ly, w: lw, h: 34, label: String(lane.label || '') });

    (lane.steps || []).forEach((raw, j) => {
      const st = typeof raw === 'string' ? { text: raw } : raw || {};
      const card = cardOf.get(`${i}-${j}`);
      const text = String(st.text ?? '');
      const note = String(st.note ?? '');
      const focused = isFocused(spec, text);
      parts.push(roundRect(card.x, card.y, card.w, card.h, 9, {
        fill: focused ? tokens.highlight : tokens.paper,
        stroke: focused ? tokens.accent : tokens.lineStrong,
        width: focused ? 2.8 : 1.8,
      }));
      parts.push(plainText(card.cx, card.cy + (note ? -4 : 4), text, {
        fontSize: 12,
        weight: focused ? 600 : 'normal',
      }));
      if (note) {
        parts.push(plainText(card.cx, card.cy + 16, note, { fontSize: 10, fill: tokens.muted }));
      }
      nodes.push({ x: card.x, y: card.y, w: card.w, h: card.h, label: text });
    });
  });

  // 跨泳道连线：正向走右端口，逆向走左端口，同列相邻泳道走上下端口，同列跨两道以上贴外侧绕行。
  for (const { link, ca, cb, mode, laneA, laneB } of resolved) {
    const focused = isFocused(spec, link.label);
    const stroke = focused ? tokens.accent : tokens.ink;
    const width2 = focused ? 2.4 : 1.8;
    let x1;
    let y1;
    let x2;
    let y2;
    if (mode === 'bypass') {
      // 默认从右侧绕行；右侧贴画布边缘时从左侧绕。
      const rightRoom = width - PAD - (ca.x + ca.w);
      const side = rightRoom >= bypassW - 8 ? 1 : -1;
      x1 = ca.x + (side === 1 ? ca.w : 0);
      y1 = ca.cy;
      x2 = cb.x + (side === 1 ? cb.w : 0);
      y2 = cb.cy;
      const bx = side === 1 ? Math.max(x1, x2) + 20 : Math.min(x1, x2) - 20;
      parts.push(bypassArrow(x1, y1, x2, y2, bx, stroke, width2));
      segments.push({ x1: bx, y1, x2: bx, y2 });
      if (link.label) {
        // 标签优先放绕行走廊（列间隙的外侧等价物）中央；被卡片挤住就上移到泳道间的水平空带。
        const corridorCx = side === 1
          ? (Math.max(x1, x2) + (width - PAD)) / 2
          : (PAD + Math.min(x1, x2)) / 2;
        const lo = Math.min(laneA, laneB);
        const bandY = PAD + (lo + 1) * laneRowH + lo * LANE_GAP + LANE_GAP / 2;
        const candidates = [
          [corridorCx, (y1 + y2) / 2],
          [bx, bandY],
          [corridorCx, bandY],
          [bx, Math.min(ca.y, cb.y) - 14],
          [bx, Math.max(ca.y + ca.h, cb.y + cb.h) + 14],
        ];
        const chip = placeChip(String(link.label), candidates, nodes, texts, width, height, {
          fontSize: CHIP_FS,
          fill: focused ? tokens.accent : tokens.inkSoft,
        });
        parts.push(chip.svg);
        texts.push({ ...chip.box, cover: true });
      }
      continue;
    }
    if (mode === 'v') {
      if (cb.cy > ca.cy) {
        x1 = ca.cx; y1 = ca.y + ca.h; x2 = cb.cx; y2 = cb.y - 4;
      } else {
        x1 = ca.cx; y1 = ca.y; x2 = cb.cx; y2 = cb.y + cb.h + 4;
      }
    } else if (cb.cx > ca.cx) {
      x1 = ca.x + ca.w; y1 = ca.cy; x2 = cb.x - 4; y2 = cb.cy;
    } else {
      x1 = ca.x - 2; y1 = ca.cy; x2 = cb.x + cb.w + 2; y2 = cb.cy;
    }
    parts.push(arrow(x1, y1, x2, y2, { stroke, width: width2, head: 8 }));
    segments.push({ x1, y1, x2, y2 });
    if (link.label) {
      // 标签优先放列间隙中央；间隙仍不够就挪到卡片上下的水平空带，最后截到 4 字。
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 2;
      const candidates = [
        [mx, my],
        [mx, Math.min(ca.y, cb.y) - 14],
        [mx, Math.max(ca.y + ca.h, cb.y + cb.h) + 14],
      ];
      const chip = placeChip(String(link.label), candidates, nodes, texts, width, height, {
        fontSize: CHIP_FS,
        fill: focused ? tokens.accent : tokens.inkSoft,
      });
      parts.push(chip.svg);
      texts.push({ ...chip.box, cover: true });
    }
  }

  return decorateFigure(spec, {
    width,
    height,
    parts,
    boxes: { nodes, texts, segments },
  });
}

export function assertSwimlane(spec) {
  const out = renderSwimlane(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
