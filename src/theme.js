// 设计令牌：以本地 folio（知微）项目为唯一视觉基准。
// 对应文件：~/Desktop/blog/folio/web/src/styles/base.css
// 修改这里之前，先确认 folio 是否同步变更；运行 `npm run theme:check` 可校验漂移。
export const folio = {
  paper: '#f4f3ee',
  paperDeep: '#ecebe4',
  surface: '#fbfaf5',
  surface2: '#eeede6',
  surface3: '#e4e2d9',
  ink: '#1e1e1a',
  inkSoft: '#56554d',
  inkFaint: '#6f6d62',
  line: '#d7d4c9',
  lineStrong: '#b6b2a4',
  accent: '#2f4f9e',
  accentStrong: '#223d80',
  accentSoft: '#e1e6f3',
  success: '#3f6b57',
  danger: '#a64232',
  tint1: '#e9ecf3',
  tint2: '#e8ece2',
  tint3: '#ecebe4',
  tint4: '#ece8ef',
  relation3: '#7b6a94',
  shadowSm: '2px 2px 0 rgba(30, 30, 26, 0.09)',
  shadowMd: '4px 4px 0 rgba(30, 30, 26, 0.11)',
};

export const folioDark = {
  paper: '#1a1a18',
  paperDeep: '#161614',
  surface: '#21211e',
  surface2: '#292824',
  surface3: '#34322c',
  ink: '#ebe8de',
  inkSoft: '#b5b1a5',
  inkFaint: '#979287',
  line: '#3a3832',
  lineStrong: '#514d44',
  accent: '#8fa8e0',
  accentStrong: '#a9bdec',
  accentSoft: '#252d40',
  success: '#8fb3a1',
  danger: '#e08173',
  tint1: '#23262c',
  tint2: '#222720',
  tint3: '#26251f',
  tint4: '#28232b',
  relation3: '#a998c4',
};

// 与 folio 完全一致；Hannotate / Kaiti 缺失时回退到随书分发的霞鹜文楷。
export const fonts = {
  hand:
    '"Hannotate SC", "HanziPen SC", "Kaiti SC", "STKaiti", "KaiTi", "LXGW WenKai", "Songti SC", Georgia, serif',
  serif:
    '"Songti SC", "STSong", "Noto Serif CJK SC", "SimSun", "LXGW WenKai", Georgia, serif',
  sans:
    '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};

// 图形里额外的材质色，全部落在 folio 的冷灰 + 墨蓝体系里。
export const figureColors = {
  ...folio,
  wood: '#ddd5c2',
  woodDark: '#b7a98c',
  leaf: '#cbd9cc',
  skin: '#e7c8ac',
  skinShade: '#d7b08d',
  coat: folio.surface,
  shadow: '#d9d5c9',
};

// 模型偶尔会自带一个十六进制 fill。把任意颜色收敛到 folio 的浅色体系里，
// 保留“同色同组”的分组关系，但不允许暖黄/砖红之类脱离主题的颜色进入版面。
export function safeFill(color) {
  const raw = String(color || '').trim();
  const match = raw.match(/^#([0-9a-f]{6})$/i);
  if (!match) return folio.surface2;
  const n = parseInt(match[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return folio.surface2;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h >= 60 && h < 175) return folio.tint2;
  if (h >= 175 && h < 265) return folio.tint1;
  if (h >= 265 && h < 335) return folio.tint4;
  return folio.surface3;
}
