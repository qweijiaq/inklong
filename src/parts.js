import { tokens, fontStack } from './tokens.js';
import { r, escapeXml } from './svg.js';
import { ICON_NAMES, renderIcon } from './icons.js';

function personPose(pose) {
  switch (pose) {
    case 'push':
      return `<path d="M9,-31 L24,-36" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/><path d="M24,-36 l-6,-1 M24,-36 l-3,5" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`;
    case 'point':
      return `<path d="M9,-30 L26,-44" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/><path d="M26,-44 l-7,1 M26,-44 l0,6" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`;
    case 'shrug':
      return `<path d="M-9,-29 L-20,-24 M9,-29 L20,-24" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/><path d="M-20,-24 l-2,6 M20,-24 l2,6" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`;
    case 'scratch':
      return `<path d="M9,-32 L16,-48" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/><path d="M16,-48 q4,-4 0,-8" fill="none" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/><path d="M-9,-30 L-13,-16" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round" opacity=".55"/>`;
    case 'carry':
      return `<path d="M-10,-30 L-16,-20 M10,-30 L16,-20" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/><rect x="-17" y="-24" width="34" height="18" rx="2" fill="${tokens.surface2}" stroke="${tokens.ink}" stroke-width="2"/>`;
    case 'walk':
      return `<path d="M-9,-30 L-14,-14 M9,-30 L14,-14" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/><path d="M-4,-12 L-10,0 M4,-12 L10,0" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`;
    case 'idle':
    default:
      return `<path d="M-9,-30 L-13,-16 M9,-30 L13,-16" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round" opacity=".55"/>`;
  }
}

const PARTS = {
  person(x, y, opts = {}) {
    const pose = opts.pose || 'idle';
    const mood = opts.mood || 'neutral';
    const scale = opts.scale || 1;
    const flip = opts.flip ? -1 : 1;
    const face = {
      neutral: `<circle cx="-3" cy="-45" r="1.3" fill="${tokens.ink}"/><circle cx="3" cy="-45" r="1.3" fill="${tokens.ink}"/><path d="M-2,-39 q2,1.6 4,0" fill="none" stroke="${tokens.ink}" stroke-width="1.2" stroke-linecap="round"/>`,
      determined: `<path d="M-6,-48 l3,-1 M6,-48 l-3,-1" stroke="${tokens.ink}" stroke-width="1.2" stroke-linecap="round"/><circle cx="-3" cy="-45" r="1.3" fill="${tokens.ink}"/><circle cx="3" cy="-45" r="1.3" fill="${tokens.ink}"/><path d="M-2,-39 h4" stroke="${tokens.ink}" stroke-width="1.2" stroke-linecap="round"/>`,
      worried: `<path d="M-6,-48 l3,1 M6,-48 l-3,1" stroke="${tokens.ink}" stroke-width="1.2" stroke-linecap="round"/><circle cx="-3" cy="-45" r="1.3" fill="${tokens.ink}"/><circle cx="3" cy="-45" r="1.3" fill="${tokens.ink}"/><ellipse cx="0" cy="-38.5" rx="1.8" ry="2.2" fill="none" stroke="${tokens.ink}" stroke-width="1.2"/>`,
      happy: `<circle cx="-3" cy="-45" r="1.3" fill="${tokens.ink}"/><circle cx="3" cy="-45" r="1.3" fill="${tokens.ink}"/><path d="M-3,-39 q3,3 6,0" fill="none" stroke="${tokens.ink}" stroke-width="1.3" stroke-linecap="round"/>`,
    }[mood] || '';
    const body = [
      `<g transform="translate(${r(x)},${r(y)}) scale(${r(scale * flip)},${r(scale)})">`,
      `<circle cx="0" cy="-44" r="9" fill="${tokens.skin}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      face,
      `<path d="M-10,-34 C-11,-22 -8,-12 0,-12 C8,-12 11,-22 10,-34 Z" fill="${tokens.coat}" stroke="${tokens.ink}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<path d="M-4,-12 L-6,0 M4,-12 L6,0" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      personPose(pose),
      '</g>',
    ];
    return { svg: body.join(''), box: { x: x - 20 * scale, y: y - 54 * scale, w: 40 * scale, h: 54 * scale } };
  },

  cart(x, y, opts = {}) {
    const scale = opts.scale || 1;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)}) scale(${scale})">`,
      `<rect x="-30" y="-34" width="60" height="26" rx="4" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M-30,-30 L-10,-44 L10,-44 L30,-30" fill="none" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="-16" cy="-4" r="7" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="16" cy="-4" r="7" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 30 * scale, y: y - 44 * scale, w: 60 * scale, h: 48 * scale } };
  },

  box(x, y, opts = {}) {
    const w = opts.w || 46;
    const h = opts.h || 34;
    const svg = `<g transform="translate(${r(x)},${r(y)})"><rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="3" fill="${tokens.surface2}" stroke="${tokens.ink}" stroke-width="2.2"/><path d="M${-w / 2},${-h + 10} L${w / 2},${-h + 10}" stroke="${tokens.ink}" stroke-width="1.4" opacity=".5"/></g>`;
    return { svg, box: { x: x - w / 2, y: y - h, w, h } };
  },

  road(x, y, opts = {}) {
    const len = opts.len || 300;
    const svg = `<path d="M${r(x - len / 2)},${r(y)} C${r(x - len / 4)},${r(y - 2)} ${r(x + len / 4)},${r(y + 2)} ${r(x + len / 2)},${r(y)}" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`;
    return { svg, box: { x: x - len / 2, y: y - 4, w: len, h: 8 } };
  },

  bulb(x, y, opts = {}) {
    const scale = opts.scale || 1;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)}) scale(${scale})">`,
      `<circle cx="0" cy="0" r="12" fill="${tokens.highlight}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M-6,12 h12 v5 h-12 z" fill="${tokens.lineSoft}" stroke="${tokens.ink}" stroke-width="1.8"/>`,
      `<path d="M0,-5 L0,4 M-3,0 q3,-4 6,0" fill="none" stroke="${tokens.ink}" stroke-width="1.6"/>`,
      `<path d="M-20,-14 L-14,-10 M20,-14 L14,-10 M-22,0 L-15,0 M22,0 L15,0" stroke="${tokens.highlight}" stroke-width="2.4" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 22 * scale, y: y - 14 * scale, w: 44 * scale, h: 36 * scale } };
  },

  pushCart(x, y, opts = {}) {
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      // 车
      `<rect x="6" y="-32" width="54" height="24" rx="4" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M6,-28 L22,-42 L46,-42 L60,-28" fill="none" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="20" cy="-5" r="6.5" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="48" cy="-5" r="6.5" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M6,-32 L-2,-40" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
      // 人
      `<circle cx="-26" cy="-46" r="9" fill="${tokens.skin}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M-36,-36 C-37,-24 -34,-14 -26,-14 C-18,-14 -15,-24 -16,-36 Z" fill="${tokens.coat}" stroke="${tokens.ink}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<path d="M-30,-14 L-32,0 M-22,-14 L-20,0" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      `<path d="M-16,-34 C-10,-36 -6,-38 -2,-40" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 40, y: y - 56, w: 112, h: 56 } };
  },

  blockedDoor(x, y, opts = {}) {
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="8" y="-70" width="42" height="70" rx="3" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<rect x="14" y="-62" width="30" height="28" rx="2" fill="none" stroke="${tokens.ink}" stroke-width="1.2" opacity=".5"/>`,
      `<circle cx="44" cy="-36" r="2.4" fill="${tokens.ink}"/>`,
      `<circle cx="-24" cy="-46" r="9" fill="${tokens.skin}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M-34,-36 C-35,-24 -32,-14 -24,-14 C-16,-14 -13,-24 -14,-36 Z" fill="${tokens.coat}" stroke="${tokens.ink}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<path d="M-28,-14 L-30,0 M-20,-14 L-18,0" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      `<path d="M-14,-32 L-2,-40" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      `<path d="M-14,-38 q4,-4 0,-8" fill="none" stroke="${tokens.ink}" stroke-width="2" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 38, y: y - 74, w: 96, h: 74 } };
  },

  reachShelf(x, y, opts = {}) {
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<path d="M8,-70 L62,-70" stroke="${tokens.ink}" stroke-width="2.6" stroke-linecap="round"/>`,
      `<path d="M8,-70 L8,-62 M62,-70 L62,-62" stroke="${tokens.ink}" stroke-width="1.6" opacity=".5"/>`,
      `<rect x="16" y="-94" width="38" height="24" rx="3" fill="${tokens.surface2}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="-20" cy="-46" r="9" fill="${tokens.skin}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M-30,-36 C-31,-24 -28,-12 -20,-12 C-12,-12 -9,-24 -10,-36 Z" fill="${tokens.coat}" stroke="${tokens.ink}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<path d="M-24,-12 L-26,0 M-16,-12 L-14,0" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      `<path d="M-10,-34 L4,-58" fill="none" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      `<path d="M4,-58 l-6,1 M4,-58 l0,6" fill="none" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
      `<path d="M-34,-12 l-6,-2 M-36,-14 l-2,6" stroke="${tokens.ink}" stroke-width="1.6" opacity=".5"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 34, y: y - 96, w: 100, h: 96 } };
  },

  arrowRight(x, y, opts = {}) {
    const len = opts.len || 34;
    const dir = opts.dir === 'left' ? -1 : 1;
    const svg = `<g transform="translate(${r(x)},${r(y)}) scale(${dir},1)"><path d="M0,0 L${len},0 M${len},0 L${len - 8},-5 M${len},0 L${len - 8},5" fill="none" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/></g>`;
    return { svg, box: { x: dir > 0 ? x : x - len, y: y - 6, w: len, h: 12 } };
  },

  arrowDown(x, y, opts = {}) {
    const len = opts.len || 40;
    const svg = `<path d="M${r(x)},${r(y - len)} L${r(x)},${r(y - 8)} M${r(x)},${r(y)} L${r(x - 5)},${r(y - 9)} M${r(x)},${r(y)} L${r(x + 5)},${r(y - 9)}" fill="none" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`;
    return { svg, box: { x: x - 6, y: y - len, w: 12, h: len } };
  },

  clock(x, y, opts = {}) {
    const R = opts.r || 17;
    const cy = y - R;
    const svg = [
      `<g transform="translate(${r(x)},${r(cy)})">`,
      `<circle cx="0" cy="0" r="${R}" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M0,${r(-R * 0.6)} L0,0 L${r(R * 0.42)},${r(R * 0.22)}" fill="none" stroke="${tokens.ink}" stroke-width="2" stroke-linecap="round"/>`,
      `<circle cx="0" cy="0" r="1.6" fill="${tokens.ink}"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - R, y: cy - R, w: R * 2, h: R * 2 } };
  },

  coins(x, y, opts = {}) {
    const n = opts.n || 3;
    const w = 34;
    const svg = [`<g transform="translate(${r(x)},${r(y)})">`];
    for (let i = 0; i < n; i += 1) {
      svg.push(
        `<ellipse cx="0" cy="${-6 - i * 7}" rx="${w / 2}" ry="5" fill="${tokens.highlight}" stroke="${tokens.ink}" stroke-width="2"/>`,
      );
    }
    svg.push('</g>');
    return {
      svg: svg.join(''),
      box: { x: x - w / 2, y: y - 11 - (n - 1) * 7, w, h: 13 + (n - 1) * 7 },
    };
  },

  sofa(x, y, opts = {}) {
    const w = opts.w || 76;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="-26" width="${w}" height="20" rx="6" fill="${tokens.info}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<rect x="${-w / 2}" y="-44" width="${w}" height="22" rx="7" fill="${tokens.info}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<rect x="${-w / 2 - 6}" y="-34" width="10" height="24" rx="4" fill="${tokens.info}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<rect x="${w / 2 - 4}" y="-34" width="10" height="24" rx="4" fill="${tokens.info}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M${-w / 2 + 6},-6 L${-w / 2 + 4},0 M${w / 2 - 6},-6 L${w / 2 - 4},0" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2 - 6, y: y - 44, w: w + 12, h: 44 } };
  },

  door(x, y, opts = {}) {
    const w = opts.w || 40;
    const h = opts.h || 66;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="3" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<rect x="${-w / 2 + 6}" y="${-h + 8}" width="${w - 12}" height="${h * 0.42}" rx="2" fill="none" stroke="${tokens.ink}" stroke-width="1.4" opacity=".5"/>`,
      `<circle cx="${w / 2 - 8}" cy="${-h / 2 + 6}" r="2.4" fill="${tokens.ink}"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2, y: y - h, w, h } };
  },

  house(x, y, opts = {}) {
    const w = opts.w || 64;
    const bodyH = 40;
    const roofH = 24;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="${-bodyH}" width="${w}" height="${bodyH}" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M${-w / 2 - 6},${-bodyH} L0,${-bodyH - roofH} L${w / 2 + 6},${-bodyH} Z" fill="${tokens.accent}" stroke="${tokens.ink}" stroke-width="2.2" stroke-linejoin="round" opacity=".85"/>`,
      `<rect x="-9" y="${-18}" width="18" height="18" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="1.8"/>`,
      `<rect x="${-w / 2 + 8}" y="${-bodyH + 8}" width="12" height="10" fill="none" stroke="${tokens.ink}" stroke-width="1.4" opacity=".6"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2 - 6, y: y - bodyH - roofH, w: w + 12, h: bodyH + roofH } };
  },

  tree(x, y, opts = {}) {
    const s = opts.scale || 1;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)}) scale(${s})">`,
      `<rect x="-4" y="-30" width="8" height="30" fill="${tokens.woodDark}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<circle cx="0" cy="-44" r="18" fill="${tokens.successSoft}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="-12" cy="-34" r="12" fill="${tokens.successSoft}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="12" cy="-34" r="12" fill="${tokens.successSoft}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 24 * s, y: y - 62 * s, w: 48 * s, h: 62 * s } };
  },

  table(x, y, opts = {}) {
    const w = opts.w || 64;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="-30" width="${w}" height="7" rx="2" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M${-w / 2 + 8},-23 L${-w / 2 + 6},0 M${w / 2 - 8},-23 L${w / 2 - 6},0" stroke="${tokens.ink}" stroke-width="2.4" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2, y: y - 30, w, h: 30 } };
  },

  scale(x, y, opts = {}) {
    const tilt = Math.max(-1, Math.min(1, Number(opts.tilt) || 0));
    const ang = tilt * 0.42;
    const L = 40;
    const by = -52;
    const lx = -L * Math.cos(ang);
    const ly = by - L * Math.sin(ang);
    const rx = L * Math.cos(ang);
    const ry = by + L * Math.sin(ang);
    const panY = 12;
    const parts = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<path d="M0,0 L0,${by}" stroke="${tokens.ink}" stroke-width="2.6" stroke-linecap="round"/>`,
      `<path d="M${r(lx)},${r(ly)} L${r(rx)},${r(ry)}" stroke="${tokens.ink}" stroke-width="2.6" stroke-linecap="round"/>`,
      `<circle cx="0" cy="${by}" r="3" fill="${tokens.ink}"/>`,
      `<path d="M${r(lx)},${r(ly)} L${r(lx)},${r(ly + panY)}" stroke="${tokens.ink}" stroke-width="1.6"/>`,
      `<path d="M${r(lx - 12)},${r(ly + panY)} q12,10 24,0" fill="${tokens.highlight}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M${r(rx)},${r(ry)} L${r(rx)},${r(ry + panY)}" stroke="${tokens.ink}" stroke-width="1.6"/>`,
      `<path d="M${r(rx - 12)},${r(ry + panY)} q12,10 24,0" fill="${tokens.highlight}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M-14,0 L14,0" stroke="${tokens.ink}" stroke-width="2.6" stroke-linecap="round"/>`,
      '</g>',
    ];
    if (opts.left) {
      parts.push(
        `<text x="${r(x + lx)}" y="${r(y + ly - 8)}" font-size="11" text-anchor="middle" fill="${tokens.ink}" font-family='${fontStack}'>${escapeXml(opts.left)}</text>`,
      );
    }
    if (opts.right) {
      parts.push(
        `<text x="${r(x + rx)}" y="${r(y + ry - 8)}" font-size="11" text-anchor="middle" fill="${tokens.ink}" font-family='${fontStack}'>${escapeXml(opts.right)}</text>`,
      );
    }
    return { svg: parts.join(''), box: { x: x - 52, y: y - 66, w: 104, h: 66 } };
  },

  gear(x, y, opts = {}) {
    const R = opts.r || 14;
    const svg = [`<g transform="translate(${r(x)},${r(y)})">`];
    for (let i = 0; i < 8; i += 1) {
      svg.push(
        `<rect x="-2.6" y="${-R - 5}" width="5.2" height="7" rx="1" fill="${tokens.ink}" transform="rotate(${i * 45})"/>`,
      );
    }
    svg.push(
      `<circle cx="0" cy="0" r="${R}" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="0" cy="0" r="${R * 0.35}" fill="none" stroke="${tokens.ink}" stroke-width="1.8"/>`,
      '</g>',
    );
    return { svg: svg.join(''), box: { x: x - R - 5, y: y - R - 5, w: (R + 5) * 2, h: (R + 5) * 2 } };
  },

  chair(x, y, opts = {}) {
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="-16" y="-26" width="32" height="8" rx="3" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<rect x="-16" y="-52" width="32" height="28" rx="5" fill="${tokens.wood}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M-14,-26 L-15,0 M14,-26 L15,0" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 16, y: y - 52, w: 32, h: 52 } };
  },

  laptop(x, y, opts = {}) {
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<path d="M-20,-26 L-16,-44 L16,-44 L20,-26 Z" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<rect x="-22" y="-26" width="44" height="6" rx="2" fill="${tokens.lineSoft}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M-13,-32 h26" stroke="${tokens.line}" stroke-width="1.4"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 22, y: y - 44, w: 44, h: 44 } };
  },

  coffee(x, y, opts = {}) {
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<path d="M-11,-24 L-9,-4 L9,-4 L11,-24 Z" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M11,-20 q8,0 8,7 q0,7 -8,7" fill="none" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M-4,-30 q2,-4 0,-7 M4,-30 q2,-4 0,-7" fill="none" stroke="${tokens.line}" stroke-width="1.4" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - 14, y: y - 38, w: 36, h: 38 } };
  },

  sun(x, y, opts = {}) {
    const R = opts.r || 16;
    const cy = y - 40;
    const rays = [];
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI) / 4;
      rays.push(
        `<path d="M${r(Math.cos(a) * (R + 5))},${r(Math.sin(a) * (R + 5))} L${r(Math.cos(a) * (R + 12))},${r(Math.sin(a) * (R + 12))}" stroke="${tokens.highlight}" stroke-width="2.4" stroke-linecap="round"/>`,
      );
    }
    const svg = `<g transform="translate(${r(x)},${r(cy)})"><circle cx="0" cy="0" r="${R}" fill="${tokens.highlight}" stroke="${tokens.ink}" stroke-width="2.2"/>${rays.join('')}</g>`;
    return { svg, box: { x: x - R - 12, y: cy - R - 12, w: (R + 12) * 2, h: (R + 12) * 2 } };
  },

  target(x, y, opts = {}) {
    const R = opts.r || 24;
    const cy = y - R;
    const svg = [
      `<g transform="translate(${r(x)},${r(cy)})">`,
      `<circle cx="0" cy="0" r="${R}" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<circle cx="0" cy="0" r="${R * 0.62}" fill="none" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<circle cx="0" cy="0" r="${R * 0.28}" fill="${tokens.accent}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M${R + 8},${-R - 8} L${R * 0.4},${-R * 0.4}" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
      `<path d="M${R + 8},${-R - 8} l-8,1 M${R + 8},${-R - 8} l1,8" stroke="${tokens.ink}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - R, y: cy - R, w: R * 2, h: R * 2 } };
  },

  staircase(x, y, opts = {}) {
    const steps = opts.steps || 3;
    const sw = 26;
    const sh = 18;
    const svg = [`<g transform="translate(${r(x)},${r(y)})">`];
    for (let i = 0; i < steps; i += 1) {
      const x0 = -((steps * sw) / 2) + i * sw;
      const y0 = -(i + 1) * sh;
      svg.push(
        `<rect x="${x0}" y="${y0}" width="${sw}" height="${sh}" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2"/>`,
      );
    }
    svg.push('</g>');
    return { svg: svg.join(''), box: { x: x - (steps * sw) / 2, y: y - steps * sh, w: steps * sw, h: steps * sh } };
  },

  wall(x, y, opts = {}) {
    const w = opts.w || 84;
    const h = opts.h || 46;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" fill="${tokens.surface2}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M${-w / 2},${-h * 0.66} H${w / 2} M${-w / 2},${-h * 0.33} H${w / 2}" stroke="${tokens.ink}" stroke-width="1.2" opacity=".45"/>`,
      `<path d="M${-w / 6},${-h} V${-h * 0.66} M${w / 6},${-h * 0.66} V${-h * 0.33} M${-w / 6},${-h * 0.33} V0" stroke="${tokens.ink}" stroke-width="1.2" opacity=".45"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2, y: y - h, w, h } };
  },

  battery(x, y, opts = {}) {
    const level = Math.max(0, Math.min(1, Number(opts.level ?? 0.35)));
    const w = 54;
    const h = 26;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="4" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<rect x="${-w / 2 + 4}" y="${-h + 4}" width="${(w - 8) * level}" height="${h - 8}" rx="2" fill="${level < 0.3 ? tokens.accent : tokens.highlight}" stroke="none"/>`,
      `<rect x="${w / 2}" y="${-h * 0.7}" width="5" height="${h * 0.4}" rx="1" fill="${tokens.ink}"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2 - 2, y: y - h, w: w + 8, h } };
  },

  phone(x, y, opts = {}) {
    const w = 34;
    const h = 58;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="6" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<rect x="${-w / 2 + 4}" y="${-h + 7}" width="${w - 8}" height="${h - 16}" rx="3" fill="${tokens.info}" stroke="${tokens.ink}" stroke-width="1.2"/>`,
      `<circle cx="0" cy="-4" r="2" fill="${tokens.ink}"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2, y: y - h, w, h } };
  },

  calendar(x, y, opts = {}) {
    const w = 54;
    const h = 48;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="4" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2.2"/>`,
      `<path d="M${-w / 2},${-h + 14} H${w / 2}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M${-w / 4},${-h} V${-h + 8} M${w / 4},${-h} V${-h + 8}" stroke="${tokens.ink}" stroke-width="2.2" stroke-linecap="round"/>`,
      `<circle cx="${-w / 4}" cy="${-h + 24}" r="1.6" fill="${tokens.ink}"/><circle cx="0" cy="${-h + 24}" r="1.6" fill="${tokens.ink}"/><circle cx="${w / 4}" cy="${-h + 24}" r="1.6" fill="${tokens.ink}"/>`,
      `<circle cx="${-w / 4}" cy="${-h + 34}" r="1.6" fill="${tokens.ink}"/><circle cx="0" cy="${-h + 34}" r="1.6" fill="${tokens.ink}"/><circle cx="${w / 4}" cy="${-h + 34}" r="1.6" fill="${tokens.ink}"/>`,
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2, y: y - h, w, h } };
  },

  bubble(x, y, opts = {}) {
    const text = opts.text || '';
    const w = opts.w || Math.max(70, text.length * 10 + 22);
    const h = opts.h || 30;
    const svg = [
      `<g transform="translate(${r(x)},${r(y)})">`,
      `<rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="${h / 2}" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2"/>`,
      `<path d="M-6,0 L-2,8 L6,0" fill="${tokens.paper}" stroke="${tokens.ink}" stroke-width="2" stroke-linejoin="round"/>`,
      `<path d="M-2,0 L-2,7" stroke="" stroke-width="2.4"/>`,
      text
        ? `<text x="0" y="${-h / 2 + 4}" font-size="11" text-anchor="middle" fill="${tokens.ink}" font-family='${fontStack}'>${escapeXml(text)}</text>`
        : '',
      '</g>',
    ].join('');
    return { svg, box: { x: x - w / 2, y: y - h, w, h: h + 8 } };
  },
};

export const PART_NAMES = [...Object.keys(PARTS), ...ICON_NAMES];

export function renderPart(name, x, y, opts = {}) {
  const fn = PARTS[name];
  if (fn) return fn(x, y, opts);
  if (ICON_NAMES.includes(name)) {
    return renderIcon(name, x, y, opts.size || 30, {
      color: opts.color || tokens.ink,
      fill: opts.fill || 'none',
    });
  }
  throw new Error(`未知零件：${name}`);
}
