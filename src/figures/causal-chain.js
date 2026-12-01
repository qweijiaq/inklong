import { tokens } from '../tokens.js';
import { safeFill } from '../theme.js';
import { chipLabel, estimateTextWidth, plainText, roundRect, wobbleLine, r } from '../svg.js';
import { checkOcclusion } from '../layout.js';
import { decorateFigure, isFocused } from './decor.js';

const PAD = 18;
const GAP = 34;
const ROW_GAP = 92;
const H = 46;
const MAX_PER_ROW = 4;
const MIN_HEIGHT = 220;
const MAX_ASPECT = 2.4;

function boxFor(node, x, y) {
  const fs = 13;
  const w = estimateTextWidth(node.label, fs) + 28;
  return { ...node, fs, x, y, w, h: H };
}

// 试排一遍：按 perRow 换行，返回节点坐标与画布尺寸。
function measureLayout(nodes, perRow) {
  const placed = [];
  let cursorY = PAD;
  for (let i = 0; i < nodes.length; i += perRow) {
    const row = nodes.slice(i, i + perRow);
    let cursorX = PAD;
    for (const node of row) {
      const b = boxFor(node, cursorX, cursorY);
      placed.push(b);
      cursorX += b.w + GAP;
    }
    cursorY += H + ROW_GAP;
  }
  const width = Math.ceil(Math.max(...placed.map((p) => p.x + p.w)) + PAD);
  const height = Math.ceil(cursorY - ROW_GAP + PAD);
  return { placed, width, height };
}

// 比例钳制：高度不足或宽高比超过 2.4:1 时，先减少每行节点数换行；
// 换无可换再加大行距（单行则加上下留白），把画布拉回可读比例。
function layoutWithAspect(nodes, maxPerRow) {
  let perRow = Math.min(Math.max(1, maxPerRow), nodes.length);
  let layout = measureLayout(nodes, perRow);
  while (perRow > 1 && (layout.height < MIN_HEIGHT || layout.width / layout.height > MAX_ASPECT)) {
    perRow -= 1;
    layout = measureLayout(nodes, perRow);
  }
  if (layout.height < MIN_HEIGHT) {
    const rows = Math.ceil(nodes.length / perRow);
    const extra = MIN_HEIGHT - layout.height;
    if (rows > 1) {
      const gapAdd = Math.ceil(extra / (rows - 1));
      layout.placed.forEach((p, i) => {
        p.y += Math.floor(i / perRow) * gapAdd;
      });
    } else {
      layout.placed.forEach((p) => {
        p.y += Math.floor(extra / 2);
      });
    }
    layout.width = Math.ceil(Math.max(...layout.placed.map((p) => p.x + p.w)) + PAD);
    layout.height = Math.ceil(Math.max(...layout.placed.map((p) => p.y + p.h)) + PAD);
  }
  return layout;
}

export function renderCausalChain(spec) {
  const nodes = spec.nodes || [];
  const edges = spec.edges || [];

  const maxPerRow = spec.variant === 'linear'
    ? Math.min(Math.max(1, nodes.length), 5)
    : MAX_PER_ROW;
  const { placed, width, height } = layoutWithAspect(nodes, maxPerRow);

  const byId = new Map(placed.map((p) => [p.id, p]));
  const svgParts = [];
  const texts = [];
  const segments = [];
  const noteChips = [];

  for (const e of edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) continue;
    const sameRow = Math.abs(a.y - b.y) < 1;
    const color = e.emphasis ? tokens.accent : tokens.ink;
    const strokeW = e.emphasis ? 3 : 2.2;
    const forward = b.x > a.x || (sameRow && b.y >= a.y);
    // 跨行边的水平段取本行中点，避开下一行节点
    const midY = a.y + a.h + Math.min(ROW_GAP / 2, 46);

    if (sameRow) {
      const x1 = forward ? a.x + a.w : a.x;
      const y1 = a.y + a.h / 2;
      const x2 = forward ? b.x : b.x + b.w;
      const y2 = b.y + b.h / 2;
      segments.push({ x1, y1, x2, y2 });
      svgParts.push(wobbleLine(x1, y1, x2, y2, { stroke: color, width: strokeW }));
      const dir = forward ? 1 : -1;
      const hx = x2 - dir * 9;
      svgParts.push(
        `<path d="M${r(x2)},${r(y2)} L${r(hx)},${r(y2 - 5)} M${r(x2)},${r(y2)} L${r(hx)},${r(y2 + 5)}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"/>`,
      );
      if (e.note) {
        // 边注 chip：优先悬在连线上方且与画布上缘留 PAD；顶边了就把空带下移（压线、再下线）；
        // 仍放不下（超宽）就截短文字到画布放得下。
        const cx = (x1 + x2) / 2;
        const makeChip = (text, cy) => {
          const w = estimateTextWidth(text, 10) + 14;
          const x = Math.min(Math.max(cx, PAD + w / 2), Math.max(PAD + w / 2, width - PAD - w / 2));
          return chipLabel(x, cy, text, { fontSize: 10, fill: color });
        };
        const fits = (box) => box.y >= PAD && box.y + box.h <= height - PAD && box.x >= PAD && box.x + box.w <= width - PAD;
        // 首选悬在连线上方且与画布上缘至少留 PAD；被顶住就整排下移找空带（压线、再下线）。
        const yOptions = [Math.max(y1 - 20, PAD + 9), y1, y1 + 20];
        let chip = null;
        for (const cy of yOptions) {
          const c = makeChip(String(e.note), cy);
          if (fits(c.box)) { chip = c; break; }
        }
        if (!chip) {
          let chars = [...String(e.note)];
          while (chars.length > 1) {
            chars = chars.slice(0, -1);
            const c = makeChip(`${chars.join('')}…`, yOptions[1]);
            if (fits(c.box)) { chip = c; break; }
          }
          chip = chip || makeChip(`${chars.join('')}…`, yOptions[1]);
        }
        // 边注要压在节点之上：先收集，节点画完再补
        noteChips.push(chip.svg);
        texts.push({ ...chip.box, cover: true });
      }
    } else {
      // 跨行：从 a 底出发，走行间隙的竖-横-竖折线到 b 顶
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      segments.push({ x1, y1, x2, y2 });
      svgParts.push(wobbleLine(x1, y1, x1, midY, { stroke: color, width: strokeW }));
      svgParts.push(wobbleLine(x1, midY, x2, midY, { stroke: color, width: strokeW }));
      svgParts.push(wobbleLine(x2, midY, x2, y2 - 9, { stroke: color, width: strokeW }));
      svgParts.push(
        `<path d="M${r(x2)},${r(y2)} L${r(x2 - 5)},${r(y2 - 9)} M${r(x2)},${r(y2)} L${r(x2 + 5)},${r(y2 - 9)}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"/>`,
      );
    }
  }

  for (const nd of placed) {
    const focused = isFocused(spec, nd.id, nd.label);
    const fill = focused ? tokens.highlight : nd.fill ? safeFill(nd.fill) : tokens.paper;
    svgParts.push(roundRect(nd.x, nd.y, nd.w, nd.h, 9, {
      fill,
      stroke: focused ? tokens.accent : tokens.ink,
      width: focused ? 3.2 : 2.2,
    }));
    svgParts.push(
      plainText(nd.x + nd.w / 2, nd.y + nd.h / 2 + 5, nd.label, { fontSize: nd.fs, weight: focused ? 600 : 'normal' }),
    );
  }

  // 边注压在节点之上，避免被节点填充遮住
  svgParts.push(...noteChips);

  return decorateFigure(spec, {
    width,
    height,
    parts: svgParts,
    boxes: { nodes: placed, texts, segments },
  });
}

export function assertCausalChain(spec) {
  const out = renderCausalChain(spec);
  return { out, issues: checkOcclusion(out.boxes) };
}
