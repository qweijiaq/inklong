import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { chapter01 } from '../content/chapter01.js';
import { chapter01Study } from '../content/chapter01-study.js';
import { docFromPages } from '../src/pipeline/document.js';
import { renderWebDoc } from '../src/webdoc.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'out');

await mkdir(outDir, { recursive: true });

const books = [
  { content: chapter01, file: 'chapter01' },
  { content: chapter01Study, file: 'chapter01-study' },
];

for (const { content, file } of books) {
  const doc = docFromPages(content.meta, content.pages);
  const html = renderWebDoc(doc, content.meta);
  await writeFile(path.join(outDir, `${file}.html`), html, 'utf8');
  console.log(`已生成 out/${file}.html（${doc.sections.length} 节，${(html.length / 1024).toFixed(1)} KB）`);
}

await copyFile(path.join(root, 'src', 'webdoc.css'), path.join(outDir, 'webdoc.css'));
await copyFile(path.join(root, 'src', 'trajectory.css'), path.join(outDir, 'trajectory.css'));
await copyFile(path.join(root, 'src', 'print.css'), path.join(outDir, 'print.css'));
await copyFile(path.join(root, 'src', 'fonts', 'LXGWWenKai-subset.woff2'), path.join(outDir, 'LXGWWenKai-subset.woff2'));
await copyFile(
  path.join(root, 'src', 'fonts', 'LXGWWenKai-Regular.ttf'),
  path.join(outDir, 'LXGWWenKai-Regular.ttf'),
);
