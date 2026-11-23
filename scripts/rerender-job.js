#!/usr/bin/env node
/**
 * 用任务快照里的理解 / 讲稿 / 图，重新排版一本书。
 * 不需要调用模型，适合恢复数据或套用新版式。
 *
 * 用法：node scripts/rerender-job.js .data/jobs/<id>.json
 */
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBook } from '../src/pipeline/compose.js';
import { renderBook } from '../src/book.js';
import { hydrateInfographic } from '../src/figures/infographic.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'out');

const file = process.argv[2];
if (!file) {
  console.error('用法：node scripts/rerender-job.js .data/jobs/<id>.json');
  process.exit(1);
}

const job = JSON.parse(await readFile(file, 'utf8'));
if (!job.understanding || !job.script) {
  console.error('这个任务里没有讲稿，无法重排');
  process.exit(1);
}

const title = job.title || '未命名章节';
const model = job.config?.model || '';
const figures = [];
for (const f of job.figures || []) {
  figures.push(f && f.type === 'infographic' && !f.svg ? await hydrateInfographic(f) : f);
}

const study = composeBook({
  title,
  understanding: job.understanding,
  script: job.script,
  figures,
  depth: '学习',
  model,
});

const blocks = (job.condensed?.blocks || job.script.blocks).slice(0, job.script.blocks.length);
await copyFile(path.join(root, 'src', 'print.css'), path.join(outDir, 'print.css')).catch(() => {});

const meta = { title, shortTitle: title, chapterNo: '01', description: job.understanding?.argument?.claim || '' };
await writeFile(
  path.join(outDir, `generated-${job.id}-study.html`),
  renderBook(meta, study.pages),
  'utf8',
);
job.status = 'done';
job.urls = { study: `/out/generated-${job.id}-study.html` };
job.pages = { study: study.pages.length };
job.warnings = [...new Set(study.warnings)];
await writeFile(file, JSON.stringify(job), 'utf8');

console.log(`已重排：${title}`);
console.log(`  学习版 ${study.pages.length} 页`);
for (const w of job.warnings) console.log(`  提示：${w}`);
