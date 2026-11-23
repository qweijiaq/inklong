import { writeFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chapter01 } from '../content/chapter01.js';
import { chapter01Study } from '../content/chapter01-study.js';
import { docFromPages } from '../src/pipeline/document.js';
import { renderWebDoc } from '../src/webdoc.js';

const BOOKS = { chapter01, 'chapter01-study': chapter01Study };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const name = BOOKS[process.argv[2]] ? process.argv[2] : 'chapter01';
const book = BOOKS[name];
const doc = docFromPages(book.meta, book.pages);
const from = Number(process.argv[3] || 1);
const to = Number(process.argv[4] || doc.sections.length);

const sections = doc.sections.slice(from - 1, to);
const part = { ...doc, sections, meta: { ...doc.meta, sections: sections.length } };
const html = renderWebDoc(part, book.meta).replace(
  '</main>',
  `</main><div style="position:fixed;left:8px;top:8px;background:#fff;border:1px solid #000;padding:2px 6px;font:11px monospace">${name} 节 ${from}-${to}</div>`,
);
await writeFile(path.join(root, 'out', 'preview.html'), html, 'utf8');
await copyFile(path.join(root, 'src', 'webdoc.css'), path.join(root, 'out', 'webdoc.css'));
console.log(`preview ${name} 节 ${from}-${to}`);
