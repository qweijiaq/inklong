/**
 * 场景生图链路：一张图最多两次生图。
 * 带字融合版 → 视觉模型逐字校对 → 不过就退回「无字画面 + SVG 精确叠批注」。
 * 抽成独立模块是为了让这条回退链路能被 mock 单测覆盖（线上曾因未导入
 * buildScenePrompt 直接 ReferenceError，把已经花 1 分钟生好的图整张丢掉）。
 */
import { buildFusionPrompt, buildScenePrompt, verifyFigureLabels } from './stages.js';
import { composeScene } from '../scene-compose.js';
import { generateImage } from '../imagegen.js';

// 视觉模型偶尔很慢，校对不能挂住整篇生成；超时按通过放行。
const LABEL_CHECK_TIMEOUT = 45000;

export function sceneLabels(meta) {
  if (meta.labels?.length) return meta.labels.map((t) => ({ text: t }));
  return (meta.annotations || []).map((a) => ({ text: a.text }));
}

/**
 * @param {object} meta planSceneMetaphor 的产物
 * @param {{ imgCfg:object, size:object, extra?:object, checkModel?:object,
 *           labels?:Array, onNote?:Function, deps?:object }} opts
 * @returns {Promise<object>} 可直接并入手绘 figure 的字段
 */
export async function generateSceneFigure(meta, opts = {}) {
  const { imgCfg, size, extra = {}, checkModel = null, onNote = () => {} } = opts;
  const deps = opts.deps || {};
  const draw = deps.generateImage || generateImage;
  const verify = deps.verifyFigureLabels || verifyFigureLabels;
  const labelList = opts.labels ?? sceneLabels(meta);

  let best = null;
  let textOk = false;
  if (labelList.length) {
    const { dataUri } = await draw(imgCfg, buildFusionPrompt({ ...meta, labels: labelList }), { extra });
    best = { dataUri };
    const check = await Promise.race([
      verify(checkModel, dataUri, labelList),
      new Promise((resolve) => { const t = setTimeout(() => resolve({ exact_ok: true, wrong: [] }), LABEL_CHECK_TIMEOUT); t.unref?.(); }),
    ]).catch(() => ({ exact_ok: true, wrong: [] }));
    if (check.exact_ok) textOk = true;
    else onNote('图内标签未过校对，回退无字画面');
  }

  if (best && textOk) {
    return { image: best.dataUri, annotations: [], metaphor: meta.metaphor || '', labels: labelList.map((l) => l.text) };
  }

  const annotations = meta.annotations || labelList.map((l) => ({ text: l.text, anchor: 'center-bottom' }));
  const prompt = buildScenePrompt({ ...meta });
  let src = '';
  if (best) {
    // 带字图已经生成了：再要一张无字的；失败就沿用带字那张兜底，不空手而归。
    const plain = await draw(imgCfg, prompt, { extra }).catch(() => null);
    src = plain?.dataUri || best.dataUri;
  } else {
    // 没给出标签：直接无字画面。这里生图失败就抛给上层回退手绘 SVG。
    src = (await draw(imgCfg, prompt, { extra })).dataUri;
  }
  const composed = composeScene(src, annotations, size);
  return { image: src, composedSvg: composed.svg, annotations, metaphor: meta.metaphor || '' };
}
