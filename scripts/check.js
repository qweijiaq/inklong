import { chapter01 } from '../content/chapter01.js';
import { chapter01Study } from '../content/chapter01-study.js';
import { renderFigure } from '../src/book.js';
import { checkOcclusion } from '../src/layout.js';
import { IP_POSES } from '../src/ip.js';

let problems = 0;
let figures = 0;

const books = [
  ['通勤版', chapter01],
  ['学习版', chapter01Study],
];

for (const [label, book] of books) {
  console.log(`\n[${label}]`);
  for (const page of book.pages) {
    if (page.ip && !IP_POSES.includes(page.ip.pose)) {
      console.error(`✗ 页「${page.title || page.type}」使用了未知 IP 姿态：${page.ip.pose}`);
      problems += 1;
    }
    if (!page.figure) continue;
    figures += 1;
    const out = renderFigure(page.figure);
    const issues = checkOcclusion(out.boxes);
    if (issues.length > 0) {
      problems += issues.length;
      console.error(`✗ 图 ${page.figure.no}（${page.figure.type}）`);
      for (const i of issues.slice(0, 6)) {
        console.error(`   - ${i.kind}`, JSON.stringify(i.a || i.text));
      }
    } else {
      console.log(`✓ 图 ${page.figure.no}（${page.figure.type}） ${out.width}×${out.height}`);
    }
  }
}

console.log(`\n共 ${figures} 张图，${problems} 个问题。`);
if (problems > 0) process.exit(1);
