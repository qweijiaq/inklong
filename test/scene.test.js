import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSceneFigure, sceneLabels } from '../src/pipeline/scene.js';
import { buildScenePrompt } from '../src/pipeline/stages.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAASk1EVMAAAAAgSURBVHgB7wEBAAH/f2Y1mwAAAAJ0SURBVHjaY2BgYGQgAfIABgYABwAAAAFAAQDZ1wQAAAAASUVORK5CYII=';
const SIZE = { width: 1536, height: 1024 };

const meta = {
  subject: '缓存击穿',
  metaphor: '一扇门被挤变形',
  structure: 'metaphor',
  objects: ['门', '人群'],
  annotations: [{ text: '热 key', anchor: 'center-top' }],
};

// 记录每次生图的 prompt，并按脚本返回/抛错
function fakeDraw(...script) {
  const prompts = [];
  const generateImage = async (cfg, prompt) => {
    prompts.push(prompt);
    const item = script.shift();
    if (item instanceof Error) throw item;
    return item ?? { dataUri: PNG };
  };
  return { prompts, generateImage };
}

test('图内标签逐字校对通过时只生一次图，不叠 SVG', async () => {
  const draw = fakeDraw({ dataUri: PNG });
  const out = await generateSceneFigure({ ...meta, labels: ['热 key'] }, {
    imgCfg: {}, size: SIZE,
    deps: { generateImage: draw.generateImage, verifyFigureLabels: async () => ({ exact_ok: true, wrong: [] }) },
  });
  assert.equal(draw.prompts.length, 1);
  assert.equal(out.image, PNG);
  assert.deepEqual(out.labels, ['热 key']);
  assert.equal(out.composedSvg, undefined);
});

test('标签校对不过：回退无字画面，第二次 prompt 来自 buildScenePrompt 且不含中文标签', async () => {
  const draw = fakeDraw({ dataUri: PNG }, { dataUri: PNG });
  const notes = [];
  const out = await generateSceneFigure({ ...meta, labels: ['热 key'] }, {
    imgCfg: {}, size: SIZE, onNote: (m) => notes.push(m),
    deps: { generateImage: draw.generateImage, verifyFigureLabels: async () => ({ exact_ok: false, wrong: ['热 key'] }) },
  });
  assert.equal(draw.prompts.length, 2);
  assert.equal(draw.prompts[1], buildScenePrompt({ ...meta, labels: ['热 key'] }));
  assert.ok(!draw.prompts[1].includes('热 key'), '无字底图的 prompt 不该再要求画中文标签');
  assert.match(notes.join(''), /回退无字画面/);
  assert.ok(out.composedSvg.includes('<image'), '应把无字画面叠进 SVG');
  assert.ok(out.composedSvg.includes('热 key'), '批注由 SVG 精确叠加');
});

test('既没标签也没批注：走无字画面，不再拿空图源去合成（回归 buildScenePrompt 未导入的崩溃）', async () => {
  const bare = { subject: '缓存击穿', metaphor: '一扇门被挤变形', structure: 'metaphor', objects: ['门'] };
  const draw = fakeDraw({ dataUri: PNG });
  const out = await generateSceneFigure(bare, {
    imgCfg: {}, size: SIZE,
    deps: { generateImage: draw.generateImage, verifyFigureLabels: async () => ({ exact_ok: true, wrong: [] }) },
  });
  assert.equal(draw.prompts.length, 1);
  assert.equal(draw.prompts[0], buildScenePrompt(bare));
  assert.match(draw.prompts[0], /DO NOT draw any text/, '无字底图该用不画字的模板');
  assert.equal(out.image, PNG);
  assert.ok(out.composedSvg.includes('<image'));
});

test('只有批注没有 labels 时，批注文字当作图内标签试一次', async () => {
  const draw = fakeDraw({ dataUri: PNG });
  const out = await generateSceneFigure(meta, {
    imgCfg: {}, size: SIZE,
    deps: { generateImage: draw.generateImage, verifyFigureLabels: async () => ({ exact_ok: true, wrong: [] }) },
  });
  assert.equal(draw.prompts.length, 1);
  assert.match(draw.prompts[0], /Render ONLY these exact Chinese labels/, '批注文字该进融合版 prompt');
  assert.deepEqual(out.labels, ['热 key']);
});

test('第二次生图失败时沿用已生成的带字图，不整张丢弃', async () => {
  const draw = fakeDraw({ dataUri: PNG }, new Error('生图超时'));
  const out = await generateSceneFigure({ ...meta, labels: ['热 key'] }, {
    imgCfg: {}, size: SIZE,
    deps: { generateImage: draw.generateImage, verifyFigureLabels: async () => ({ exact_ok: false, wrong: ['热 key'] }) },
  });
  assert.equal(out.image, PNG);
  assert.ok(out.composedSvg.includes('<image'));
});

test('视觉校对抛错按通过放行，不阻塞整篇生成', async () => {
  const draw = fakeDraw({ dataUri: PNG });
  const out = await generateSceneFigure({ ...meta, labels: ['热 key'] }, {
    imgCfg: {}, size: SIZE,
    deps: { generateImage: draw.generateImage, verifyFigureLabels: async () => { throw new Error('视觉模型 500'); } },
  });
  assert.equal(out.image, PNG);
  assert.deepEqual(out.labels, ['热 key']);
});

test('标签落点优先用 labels，退回 annotations 的文字', () => {
  assert.deepEqual(sceneLabels({ labels: ['A', 'B'] }), [{ text: 'A' }, { text: 'B' }]);
  assert.deepEqual(sceneLabels({ annotations: [{ text: 'C' }] }), [{ text: 'C' }]);
  assert.deepEqual(sceneLabels({}), []);
});
