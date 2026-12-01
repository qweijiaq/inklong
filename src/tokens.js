import { figureColors, fonts } from './theme.js';

// 图形渲染器统一从这里取色。语义色名字保持不变，值对齐 folio。
export const tokens = {
  ink: figureColors.ink,
  paper: figureColors.surface,
  hair: '#2b2925',
  skin: figureColors.skin,
  skinShade: figureColors.skinShade,
  coat: figureColors.coat,
  accent: figureColors.accent,
  highlight: figureColors.accentSoft,
  info: figureColors.tint1,
  success: figureColors.success,
  successSoft: figureColors.tint2,
  danger: figureColors.danger,
  relation3: figureColors.relation3,
  line: figureColors.lineStrong,
  lineStrong: figureColors.lineStrong,
  lineSoft: figureColors.line,
  // 旧 hair 色 #2b2925 不在 theme.js 令牌表内，就近映射到 ink。
  hair: figureColors.ink,
  muted: figureColors.inkFaint,
  inkSoft: figureColors.inkSoft,
  dot: figureColors.line,
  wood: figureColors.wood,
  woodDark: figureColors.woodDark,
  shadow: figureColors.shadow,
  surface2: figureColors.surface2,
  surface3: figureColors.surface3,
  page: figureColors.paper,
};

// 字体栈按 THEME.md 分工：图内手写文字用 fontStack（--hand），
// 衬线正文用 serifStack（--serif），界面小字用 sansStack（--sans）。
// 三个栈都以霞鹜文楷 LXGW WenKai 兜底。渲染器不要再写死 font-family。
export const fontStack = fonts.hand;
export const serifStack = fonts.serif;
export const sansStack = fonts.sans;

export const metrics = {
  stroke: 2.4,
  thin: 1.4,
  radius: 10,
  padX: 16,
  padY: 12,
  gap: 34,
};
