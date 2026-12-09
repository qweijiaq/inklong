#!/usr/bin/env node
/**
 * 校验本项目的设计令牌是否仍与本地 folio（知微）一致。
 *
 *   npm run theme:check
 *   FOLIO_ROOT=/path/to/folio npm run theme:check
 *
 * folio 不存在时跳过（CI / 其他机器不应因此失败）。
 */
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { folio, folioDark } from '../src/theme.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folioRoot = process.env.FOLIO_ROOT || path.join(os.homedir(), 'Desktop/blog/folio');
const cssPath = path.join(folioRoot, 'web/src/styles/base.css');

let css;
try {
  css = await readFile(cssPath, 'utf8');
} catch {
  console.log(`跳过：没有找到 folio（${cssPath}）`);
  process.exit(0);
}

function readBlock(text, selector) {
  const start = text.indexOf(selector);
  if (start === -1) return null;
  const open = text.indexOf('{', start);
  const close = text.indexOf('}', open);
  if (open === -1 || close === -1) return null;
  const body = text.slice(open + 1, close);
  const vars = {};
  for (const match of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

const toKebab = (name) => name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
const light = readBlock(css, ':root');
const dark = readBlock(css, 'html[data-theme="dark"]');

if (!light) {
  console.error(`读取失败：${cssPath} 里没有找到 :root`);
  process.exit(1);
}

const problems = [];
const compare = (label, actual, vars) => {
  if (!vars) return;
  for (const [key, value] of Object.entries(actual)) {
    const raw = vars[toKebab(key)];
    if (raw === undefined || raw.startsWith('var(')) continue;
    if (raw.toLowerCase() !== String(value).toLowerCase()) {
      problems.push(`${label} --${toKebab(key)}: folio=${raw} 本项目=${value}`);
    }
  }
};

compare('theme.js light', folio, light);
compare('theme.js dark', folioDark, dark || light);

// 输出页的两份 CSS 不能和 theme.js 漂移。工作台（web/app.css）已独立成一套令牌
// （纯白 + 陶土橙，对齐报告页与插图），不再跟随 folio，不在这里校验。
for (const file of ['src/print.css', 'src/webdoc.css']) {
  const text = await readFile(path.join(root, file), 'utf8');
  compare(`${file} :root`, folio, readBlock(text, ':root'));
  const ownDark = readBlock(text, 'html[data-theme="dark"]');
  if (ownDark) compare(`${file} dark`, folioDark, ownDark);
}

if (problems.length) {
  console.error('设计令牌与 folio 不一致：');
  for (const line of problems) console.error(`  · ${line}`);
  console.error('\n请更新 src/theme.js 和对应 CSS，或确认 folio 是否改了视觉基准。');
  process.exit(1);
}

console.log(`设计令牌与 folio 一致（${Object.keys(light).length} 个基准变量）。`);
