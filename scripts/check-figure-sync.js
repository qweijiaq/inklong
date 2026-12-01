#!/usr/bin/env node
// 图型双源一致性校验：prompts.js（给模型的菜单）、FIGURE_RULES.md（给人的规则）、
// normalize.js / schema.js / server.js pool 必须与 figures/index.js 注册表保持一致。
// 任何一处漏加或多加都 exit 1，防止「加了渲染器忘了进菜单」这类漂移。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RENDERERS } from '../src/figures/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFile(path.join(root, rel), 'utf8');
const canonical = new Set(Object.keys(RENDERERS));

function diff(name, set) {
  const missing = [...canonical].filter((t) => !set.has(t));
  const extra = [...set].filter((t) => !canonical.has(t));
  return { name, missing, extra, ok: missing.length === 0 && extra.length === 0 };
}

// 菜单里除图型外还有 variant/focus 等字段说明行，只检查「注册图型是否都有菜单说明」，不做反向多报。
function diffMenu(name, set) {
  const missing = [...canonical].filter((t) => !set.has(t));
  return { name, missing, extra: [], ok: missing.length === 0 };
}

// 1) normalize.js TYPES
const normalizeSrc = await read('src/pipeline/normalize.js');
const normalizeTypes = new Set(
  (normalizeSrc.match(/const TYPES = \[([^\]]+)\]/)?.[1] || '').match(/[a-z-]+/g) || [],
);

// 2) schema.js assertShape('figure') allowed
const schemaSrc = await read('src/pipeline/schema.js');
const schemaAllowed = new Set(
  (schemaSrc.match(/const allowed = \[([\s\S]*?)\];/)?.[1] || '').match(/'([a-z-]+)'/g)?.map((s) => s.replace(/'/g, '')) || [],
);

// 3) prompts.js FIGURE_MENU 的 "- type：" 行——只扫 FIGURE_MENU 模板字面量本身，
//    且做单向检查（每个注册图型都要有菜单说明行），避免把 variant/focus 等字段说明误判成图型。
const promptsSrc = await read('src/pipeline/prompts.js');
const menuBlock = promptsSrc.match(/export const FIGURE_MENU = `([\s\S]*?)`;/)?.[1] || '';
const menuTypes = new Set(
  [...menuBlock.matchAll(/^- ([a-z][a-z-]+)：/gm)].map((m) => m[1]),
);

// 4) FIGURE_RULES.md 规则 6 的「只允许：」行
const rulesSrc = await read('docs/FIGURE_RULES.md');
const rulesLine = rulesSrc.match(/只允许：([^\n]+)。\n/)?.[1] || '';
const rulesTypes = new Set(rulesLine.split('、').map((s) => s.trim()).filter(Boolean));

// 5) server.js alternatives pool
const serverSrc = await read('server.js');
const poolTypes = new Set(
  (serverSrc.match(/const pool = \[([\s\S]*?)\];/)?.[1] || '').match(/'([a-z-]+)'/g)?.map((s) => s.replace(/'/g, '')) || [],
);

const results = [
  diff('normalize.js TYPES', normalizeTypes),
  diff('schema.js allowed', schemaAllowed),
  diffMenu('prompts.js FIGURE_MENU', menuTypes),
  diff('FIGURE_RULES.md 只允许', rulesTypes),
  diff('server.js pool', poolTypes),
];

let bad = 0;
for (const r of results) {
  if (r.ok) {
    console.log(`✓ ${r.name}（${r.missing.length + r.extra.length === 0 ? canonical.size : '?'} 图型一致）`);
  } else {
    bad += 1;
    console.log(`✗ ${r.name}`);
    if (r.missing.length) console.log(`    缺：${r.missing.join('、')}`);
    if (r.extra.length) console.log(`    多：${r.extra.join('、')}`);
  }
}
console.log(`\n图型注册表基准：${[...canonical].sort().join('、')}`);
if (bad > 0) {
  console.error(`\n图型双源不一致：${bad} 处需要修正（改对应源文件，使图型集合等于注册表）。`);
  process.exit(1);
}
console.log(`全部一致，共 ${canonical.size} 种图型。`);
