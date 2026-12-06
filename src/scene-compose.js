/**
 * 场景图合成：生图模型只出「无文字」的画面，中文批注由我们用 SVG 精确叠加。
 * 解决生图模型写中文错字/错位的老毛病——文字位置由程序控制，风格与全书手绘一致。
 */
import { tokens } from './tokens.js';
import { chipLabel, escapeXml, r } from './svg.js';

// 九宫格锚点 → 画面百分比中心点（避开正中，主体通常居中，批注落在它周围）。
const ANCHOR_POS = {
  'left-top': [0.16, 0.13],
  'center-top': [0.5, 0.1],
  'right-top': [0.84, 0.13],
  'left-mid': [0.11, 0.42],
  'center-mid': [0.5, 0.3],
  'right-mid': [0.89, 0.42],
  'left-bottom': [0.15, 0.88],
  'center-bottom': [0.5, 0.92],
  'right-bottom': [0.85, 0.88],
};
const ANCHOR_ALIGN = {
  'left-top': 'start', 'center-top': 'middle', 'right-top': 'end',
  'left-mid': 'start', 'center-mid': 'middle', 'right-mid': 'end',
  'left-bottom': 'start', 'center-bottom': 'middle', 'right-bottom': 'end',
};

/**
 * @param {string} imageDataUri 生图 base64 data URI
 * @param {Array<{text:string, anchor:string}>} annotations
 * @param {{width:number,height:number}} size 画面像素尺寸
 * @returns {{ svg:string, width:number, height:number, boxes:object }}
 */
export function composeScene(imageDataUri, annotations = [], size = {}) {
  const W = size.width || 1536;
  const H = size.height || 1024;
  if (!/^data:image\//.test(String(imageDataUri))) throw new Error('没有可合成的生图');

  const parts = [
    `<image href="${escapeXml(imageDataUri)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet"/>`,
  ];
  const boxes = [];
  const used = new Map(); // anchor -> 已用次数，用于同区错开

  for (const a of annotations.slice(0, 3)) {
    const [fx, fy] = ANCHOR_POS[a.anchor] || ANCHOR_POS['center-bottom'];
    const align = ANCHOR_ALIGN[a.anchor] || 'middle';
    const n = used.get(a.anchor) || 0;
    used.set(a.anchor, n + 1);
    const x = fx * W;
    const y = fy * H + n * 34; // 同锚点多条时往下错行
    // 批注用深色系（深墨/红/靛蓝），在浅纸面上对比强、不飘。
    const color = [tokens.ink, tokens.danger, tokens.accent][boxes.length % 3];
    const chip = chipLabel(x, y, a.text, { fontSize: 26, anchor: align, fill: color, bg: tokens.paper });
    parts.push(chip.svg);
    boxes.push(chip.box);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${parts.join('')}</svg>`;
  return { svg, width: W, height: H, boxes: { nodes: [], texts: boxes, segments: [] } };
}
