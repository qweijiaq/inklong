#!/usr/bin/env node
// 渲染质量基准（离线、确定性，CI 可跑）：
// 对 bench/figure-samples.json 里每种图型/构图的真实规格逐张渲染，校验渲染层不退化：
//   - 遮挡数必须为 0
//   - 输出不得含 undefined / 内联事件属性
//   - 渲染不得抛错
// 与 bench/quality-baseline.json 对比，任一指标变差则 exit 1。
// 用法：
//   node scripts/quality-bench.js            # 对比基线
//   node scripts/quality-bench.js --update   # 重新生成基线
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderFigure } from '../src/figures/index.js';
import { checkOcclusion } from '../src/layout.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const samples = JSON.parse(await readFile(path.join(root, 'bench', 'figure-samples.json'), 'utf8'));
const baselineFile = path.join(root, 'bench', 'quality-baseline.json');
const update = process.argv.includes('--update');

const problems = [];
const perType = {};
for (const spec of samples) {
  const label = `${spec.type}${spec.variant ? '/' + spec.variant : ''}`;
  let out;
  try {
    out = renderFigure(JSON.parse(JSON.stringify(spec)));
  } catch (err) {
    problems.push(`${label} 渲染抛错：${err.message}`);
    perType[label] = { ok: false };
    continue;
  }
  const overlap = checkOcclusion(out.boxes).length;
  if (overlap > 0) problems.push(`${label} 有 ${overlap} 处遮挡`);
  if (/="undefined"/.test(out.svg)) problems.push(`${label} 输出含 undefined`);
  if (/\son[a-z]+\s*=/i.test(out.svg)) problems.push(`${label} 输出含内联事件属性`);
  if (!(out.width > 0) || !(out.height > 0)) problems.push(`${label} 画布尺寸非法 ${out.width}×${out.height}`);
  perType[label] = { ok: overlap === 0 && !/="undefined"/.test(out.svg), w: Math.round(out.width), h: Math.round(out.height), overlap };
}

const result = {
  samples: samples.length,
  types: [...new Set(samples.map((s) => s.type))].length,
  occluded: Object.values(perType).reduce((n, x) => n + (x.overlap || 0), 0),
  broken: problems.length,
  perType,
};

console.log(`渲染 ${result.samples} 张样本、${result.types} 种图型；问题 ${problems.length} 个。`);
if (problems.length) {
  console.log('\n问题：');
  for (const p of problems) console.log('  -', p);
}

if (update) {
  await mkdir(path.join(root, 'bench'), { recursive: true });
  await writeFile(baselineFile, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log(`\n已写入基线 ${path.relative(root, baselineFile)}`);
  process.exit(problems.length ? 1 : 0);
}

let baseline;
try {
  baseline = JSON.parse(await readFile(baselineFile, 'utf8'));
} catch {
  console.error(`\n没有基线文件 ${path.relative(root, baselineFile)}，先运行：node scripts/quality-bench.js --update`);
  process.exit(1);
}

const regressions = [];
if (result.samples !== baseline.samples) regressions.push(`样本数 ${result.samples} ≠ 基线 ${baseline.samples}`);
if (result.occluded > baseline.occluded) regressions.push(`遮挡总数 ${result.occluded} > 基线 ${baseline.occluded}`);
if (result.broken > baseline.broken) regressions.push(`问题数 ${result.broken} > 基线 ${baseline.broken}`);
if (problems.length) regressions.push(...problems);

if (regressions.length) {
  console.error('\n✗ 渲染质量回退：');
  for (const r of regressions) console.error('  -', r);
  process.exit(1);
}
console.log('\n✓ 与基线一致，无退化。');
