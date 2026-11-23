import { tokens } from '../tokens.js';
import { renderToString } from '@antv/infographic/ssr';
import { decorateSvg } from './decor.js';

function cleanSvg(raw) {
  let svg = String(raw)
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<\?xml-stylesheet[^>]*\?>/g, '')
    .trim();
  svg = svg.replace(/<svg([^>]*)>/, (m, attrs) => {
    const a = attrs.replace(/\s(width|height)="[^"]*"/g, '');
    return `<svg${a} width="100%" role="img">`;
  });
  return svg;
}

export function infographicSize(svg) {
  const m = String(svg).match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 600, height: 400 };
}

/**
 * 把模型给出的 AntV Infographic 语法渲染成 SVG，存回图规格。
 * 在流水线里异步调用一次；之后渲染器直接复用 svg。
 */
export async function hydrateInfographic(spec) {
  if (!spec || spec.type !== 'infographic') return spec;
  if (spec.svg) return spec;
  const syntax = String(spec.syntax || spec.source || '');
  if (!syntax) throw new Error('infographic 缺少 syntax');
  const normalizedSyntax = spec.variant === 'column'
    ? syntax.replace(/infographic\s+list-row-simple-horizontal-arrow/, 'infographic list-column-simple-vertical-arrow')
    : syntax;
  const labels = [...String(normalizedSyntax).matchAll(/^\s*-\s+label\s+/gm)].length;
  if (labels > 4) throw new Error('信息图一行最多 4 个条目，5 个以上会错位，请换图型');
  const raw = await renderToString(normalizedSyntax, {
    theme: spec.theme || 'hand-drawn',
    themeConfig: {
      colorPrimary: tokens.accent,
      colorBg: tokens.paper,
      palette: [tokens.highlight, tokens.info, tokens.successSoft, tokens.skin],
      base: { text: { fill: tokens.ink } },
    },
  });
  const svg = cleanSvg(raw);
  const visible = svg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const hasCjk = /[\u4e00-\u9fa5]/.test(visible);
  if (!hasCjk || visible.length < 8) {
    throw new Error('信息图没有渲染出文字（模板不支持或语法不对）');
  }
  const size = infographicSize(svg);
  return { ...spec, svg: decorateSvg(spec, svg, size.width, size.height).svg };
}
