// 插图渲染器注册表。新代码请从这里导入 renderFigure；
// src/book.js 仍 re-export 它，以兼容 server.js / pipeline / scripts 的旧导入路径。
import { renderConceptMap } from './concept-map.js';
import { renderCausalChain } from './causal-chain.js';
import { renderFlow } from './flow.js';
import { renderCompare } from './compare.js';
import { renderTimeline } from './timeline.js';
import { renderQuantity } from './quantity.js';
import { renderScene } from './scene.js';
import { infographicSize } from './infographic.js';
import { renderMatrix } from './matrix.js';
import { renderMindMap } from './mind-map.js';
import { renderPyramid, renderFunnel } from './pyramid.js';
import { renderArchitecture } from './architecture.js';
import { renderSequence } from './sequence.js';
import { renderStateMachine } from './state-machine.js';
import { renderTree } from './tree.js';
import { renderVenn } from './venn.js';
import { renderSwimlane } from './swimlane.js';
import { renderNested } from './nested.js';
import { escapeXml } from '../svg.js';
import { figureA11yName } from './decor.js';

// 旧作品的 infographic svg 是提前水合存下来的，根标签可能还没有可访问名，
// 渲染出口这里补一次；新数据在 hydrateInfographic → decorateSvg 时已带上。
function ensureA11yName(svg, spec) {
  const head = String(svg).slice(0, String(svg).indexOf('>') + 1);
  if (/<svg\b[^>]*aria-label=/.test(head)) return svg;
  return String(svg).replace(/<svg\b([^>]*)>/, (m, attrs) => `<svg${attrs} aria-label="${escapeXml(figureA11yName(spec))}">`);
}

export const RENDERERS = {
  'concept-map': renderConceptMap,
  'causal-chain': renderCausalChain,
  flow: renderFlow,
  compare: renderCompare,
  timeline: renderTimeline,
  quantity: renderQuantity,
  scene: renderScene,
  matrix: renderMatrix,
  'mind-map': renderMindMap,
  pyramid: renderPyramid,
  funnel: renderFunnel,
  architecture: renderArchitecture,
  sequence: renderSequence,
  'state-machine': renderStateMachine,
  tree: renderTree,
  venn: renderVenn,
  swimlane: renderSwimlane,
  nested: renderNested,
  infographic: (spec) => {
    if (!spec.svg) throw new Error('infographic 还没有渲染');
    const { width, height } = infographicSize(spec.svg);
    return { svg: ensureA11yName(spec.svg, spec), width, height, boxes: { nodes: [], texts: [], segments: [] } };
  },
};

export function renderFigure(spec) {
  const fn = RENDERERS[spec.type];
  if (!fn) throw new Error(`未知图型：${spec.type}`);
  return fn(spec);
}
