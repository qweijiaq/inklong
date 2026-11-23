#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createModel, dryModel, comprehend, writeScript, planFigure } from './stages.js';

function parseArgs(argv) {
  const out = { depth: '通勤', book: null, out: 'pipeline-out', title: '未命名章节' };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry') out.dry = true;
    else if (a === '--book') out.book = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--title') out.title = argv[++i];
    else if (a === '--depth') out.depth = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv);

if (!args.book) {
  console.error('用法：node src/pipeline/run.js --book chapter.txt [--depth 学习] [--dry] [--out pipeline-out]');
  process.exit(1);
}

const model = args.dry ? dryModel : createModel();
if (!model) {
  console.error('没有可用的模型。设置 OPENAI_API_KEY（可选 OPENAI_BASE_URL、OPENAI_MODEL），或加 --dry 只验证流程。');
  process.exit(1);
}

const text = await readFile(args.book, 'utf8');
await mkdir(args.out, { recursive: true });

console.log(`[1/3] 理解章节：${args.title}`);
const understanding = await comprehend(model, { title: args.title, text });
await writeFile(path.join(args.out, 'understanding.json'), JSON.stringify(understanding, null, 2));

console.log(`[2/3] 写讲稿（${args.depth}）`);
const script = await writeScript(model, understanding, { depth: args.depth });
await writeFile(path.join(args.out, 'script.json'), JSON.stringify(script, null, 2));

console.log('[3/3] 规划图');
const figures = [];
for (let i = 0; i < script.blocks.length; i += 1) {
  const result = await planFigure(model, script.blocks[i]);
  figures.push(result.figure);
  if (!result.figure) {
    console.warn(`  图 ${i + 1} 没画成：${result.error}，这一页会变成纯文字`);
  }
}
await writeFile(path.join(args.out, 'figures.json'), JSON.stringify(figures, null, 2));

console.log(`完成。产物在 ${args.out}/：understanding.json、script.json、figures.json`);
console.log('下一步：人工过一遍这三份文件，再交给渲染器排版。');
