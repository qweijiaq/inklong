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

export const fontStack = fonts.hand;

export const metrics = {
  stroke: 2.4,
  thin: 1.4,
  radius: 10,
  padX: 16,
  padY: 12,
  gap: 34,
};
