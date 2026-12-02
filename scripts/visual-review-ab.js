#!/usr/bin/env node
// 视觉审稿实测：对已生成任务的现成图跑「看图审稿」（只读、不重画、不改数据），
// 用来低成本校准审稿提示词的松紧。每张图一次 vision 调用。
// 用法：
//   node scripts/visual-review-ab.js [jobId] [--section 3]
//   加 --yes 才真正调用模型；不加时只列出将要审稿的图。
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, resolveModelConfig, dataDir } from '../src/config.js';
import { createModel } from '../src/llm.js';
import { reviewFigureVisual } from '../src/pipeline/stages.js';
import { renderFigure } from '../src/figures/index.js';
import { rasterizeSvg } from '../src/raster.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const yes = args.includes('--yes');
const secPos = args.indexOf('--section');
const onlySection = secPos >= 0 ? Number(args[secPos + 1]) : 0;
const jobId = args.find((a, i) => !a.startsWith('--') && i !== secPos + 1);

async function loadJob() {
  if (jobId) {
    return JSON.parse(await readFile(path.join(dataDir, 'jobs', `${jobId}.json`), 'utf8'));
  }
  const { readdir } = await import('node:fs/promises');
  const files = (await readdir(path.join(dataDir, 'jobs'))).filter((f) => f.endsWith('.json'));
  for (const f of files) {
    const job = JSON.parse(await readFile(path.join(dataDir, 'jobs', f), 'utf8'));
    if ((job.figures || []).some(Boolean)) return job;
  }
  throw new Error('没有带图的任务，可指定 jobId');
}

const job = await loadJob();
const saved = await loadConfig();
const vcfg = await resolveModelConfig(saved.visionModel ? { model: saved.visionModel } : {});
const model = createModel(vcfg);
const fontPath = path.join(root, 'src', 'fonts', 'LXGWWenKai-Regular.ttf');
try {
  await stat(fontPath);
} catch {
  console.log('（没找到 TTF 字体，截图将用系统字体回退）');
}

const targets = (job.figures || [])
  .map((fig, i) => ({ fig, i }))
  .filter(({ fig, i }) => fig && (!onlySection || i + 1 === onlySection));

console.log(`任务《${job.title || job.id}》：${targets.length} 张图待审稿，模型 ${vcfg.provider}/${vcfg.model}${saved.visionModel ? '（视觉模型）' : '（当前模型，若不支持图片会失败）'}`);
for (const { fig, i } of targets) {
  console.log(`  第 ${i + 1} 节 · ${fig.type}${fig.variant ? '/' + fig.variant : ''}`);
}
if (!yes) {
  console.log('\n未执行。加 --yes 真正调用视觉模型审稿（每张一次调用）。');
  process.exit(0);
}

let passed = 0;
for (const { fig, i } of targets) {
  const block = job.script?.blocks?.[i] || {};
  try {
    const out = renderFigure(fig);
    const png = await rasterizeSvg(out.svg, out.width, out.height, { fontPath, scale: 1 });
    if (!png) {
      console.log(`第 ${i + 1} 节：无法截图（没找到本机 Chrome），跳过`);
      continue;
    }
    const verdict = await reviewFigureVisual(model, block, `data:image/png;base64,${png.toString('base64')}`, fig.type, fig.variant);
    if (verdict.ok) {
      passed += 1;
      console.log(`第 ${i + 1} 节（${fig.type}）：✓ 通过`);
    } else {
      console.log(`第 ${i + 1} 节（${fig.type}）：✗ ${verdict.issues.join('；')}`);
    }
  } catch (err) {
    console.log(`第 ${i + 1} 节：调用失败 ${err.message}`);
  }
}
console.log(`\n通过 ${passed}/${targets.length}。通过率过高（≥95%）说明审稿偏松，过低（≤40%）说明偏严或提示词指错了方向，可改 src/pipeline/stages.js 的 FIGURE_VISUAL_SYSTEM 后重跑本脚本对比。`);
