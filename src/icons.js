import { tokens } from './tokens.js';
import { r } from './svg.js';

// 统一 24×24 坐标系的手绘小图标。只做线条和浅色填充，跟书里的墨线体系一致。
const ICONS = {
  money: `<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9h.01M18 15h.01"/>`,
  coin: `<circle cx="12" cy="12" r="8"/><path d="M9 9h4a2 2 0 0 1 0 4H9m0 0h4a2 2 0 0 1 0 4H9"/>`,
  clock: `<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>`,
  hourglass: `<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 0M8 21c0-5 8-5 8 0M9 7h6M9 17h6"/>`,
  calendar: `<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>`,
  person: `<circle cx="12" cy="8" r="3.2"/><path d="M5.5 21c.6-4 3-6 6.5-6s5.9 2 6.5 6"/>`,
  phone: `<rect x="8" y="2.5" width="8" height="19" rx="2"/><path d="M11 5h2M12 18.5h.01"/>`,
  door: `<path d="M5 21V4h13v17M5 21h14"/><circle cx="15" cy="12" r=".8" fill="${tokens.ink}"/>`,
  wall: `<path d="M3 7h18v10H3zM3 12h18M9 7v5M15 12v5M12 7v-3M12 21v-4"/>`,
  scale: `<path d="M12 3v18M5 21h14M4 8h16"/><path d="M7 8 4 14h6L7 8ZM17 8l-3 6h6l-3-6Z"/>`,
  target: `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="${tokens.ink}"/>`,
  stairs: `<path d="M4 20h4v-4h4v-4h4V8h4V4"/>`,
  battery: `<rect x="2.5" y="7" width="18" height="10" rx="2"/><path d="M20.5 10h1.5v4h-1.5M6 10v4M9 10v4M12 10v4"/>`,
  gift: `<rect x="4" y="9" width="16" height="12" rx="2"/><path d="M12 9v12M4 13h16M12 9c-4 0-6-5-2-5 2 0 2 5 2 5Zm0 0c4 0 6-5 2-5-2 0-2 5-2 5Z"/>`,
  book: `<path d="M4 5.5c3-1 5-1 8 .5 3-1.5 5-1.5 8-.5v14c-3-1-5-1-8 .5-3-1.5-5-1.5-8-.5v-14Z"/><path d="M12 6v14"/>`,
  bulb: `<path d="M9 17h6M10 21h4M8.5 14a6 6 0 1 1 7 0c-1 .8-1.5 1.5-1.5 3h-4c0-1.5-.5-2.2-1.5-3Z"/>`,
  search: `<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>`,
  lock: `<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15" r="1" fill="${tokens.ink}"/>`,
  key: `<circle cx="8" cy="9" r="4"/><path d="m11 12 9 9M16 17l2 2M18 15l2 2"/>`,
  chart: `<path d="M4 20V4M4 20h17"/><rect x="7" y="12" width="3" height="5"/><rect x="12" y="8" width="3" height="9"/><rect x="17" y="10" width="3" height="7"/>`,
  check: `<path d="m4 12 5 5L20 6"/>`,
  warning: `<path d="M12 3 22 20H2L12 3Z"/><path d="M12 9v5M12 17h.01"/>`,
  arrow: `<path d="M4 12h15M14 7l5 5-5 5"/>`,
  box: `<path d="M3 8l9-5 9 5v9l-9 5-9-5V8Z"/><path d="M3 8l9 5 9-5M12 13v9"/>`,
  cart: `<path d="M3 4h3l2.5 10h9L20 7H6"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>`,
  house: `<path d="M3 12 12 4l9 8v9H3v-9Z"/><path d="M9 21v-6h6v6"/>`,
  road: `<path d="M4 21 9 3M20 21 15 3M11 7h2M10 12h4M9 17h6"/>`,
  bolt: `<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>`,
  eye: `<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>`,
  heart: `<path d="M20.5 8.5c0 5-8.5 11-8.5 11s-8.5-6-8.5-11A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 8.5 2.5Z"/>`,
  chat: `<path d="M4 4h16v12H9l-5 4V4Z"/><path d="M8 9h8M8 12h5"/>`,
  flag: `<path d="M6 21V3M6 4h11l-2 4 2 4H6"/>`,
  map: `<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/>`,
  compass: `<circle cx="12" cy="12" r="9"/><path d="m15 9-2 5-5 2 2-5 5-2Z"/>`,
  filter: `<path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z"/>`,
  layers: `<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5M3 17l9 5 9-5"/>`,
  link: `<path d="M10 13a4 4 0 0 0 6 .5l2-2a4 4 0 0 0-6-6l-1 1"/><path d="M14 11a4 4 0 0 0-6-.5l-2 2a4 4 0 0 0 6 6l1-1"/>`,
  play: `<path d="M8 4v16l12-8L8 4Z"/>`,
  pause: `<path d="M8 4v16M16 4v16"/>`,
  refresh: `<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 11 1l3 2M18 17a7 7 0 0 1-11-1l-3-2"/>`,
  question: `<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .8-1.5 1.3-1.5 2.5M12 17h.01"/>`,
  star: `<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>`,
};

export const ICON_NAMES = Object.keys(ICONS);

export function renderIcon(name, x, y, size = 22, opts = {}) {
  const body = ICONS[name] || ICONS.box;
  const color = opts.color || tokens.ink;
  const fill = opts.fill || 'none';
  const opacity = opts.opacity ?? 1;
  return {
    svg: `<g transform="translate(${r(x - size / 2)},${r(y - size / 2)}) scale(${r(size / 24)})" fill="${fill}" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"${opacity !== 1 ? ` opacity="${opacity}"` : ''}>${body}</g>`,
    box: { x: x - size / 2, y: y - size / 2, w: size, h: size },
  };
}
