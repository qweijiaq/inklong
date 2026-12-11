import test from 'node:test';
import assert from 'node:assert/strict';
import { renderReport } from '../src/report.js';

const doc = {
  title: '测试报告',
  dek: '一句导读。',
  meta: { readMinutes: 4 },
  sections: [{ id: 's0', number: '01', title: '第一节', claim: '主张', prose: ['正文。'], definition: '要点', remember: '记住' }],
  sources: [],
  uncertain: [],
};

test('带 jobId 的本地版注入编辑入口，且编辑条默认 hidden', () => {
  const html = renderReport(doc, { title: '测试报告', jobId: 'abc123' });
  assert.ok(html.includes('id="rp-edit"'));
  assert.ok(html.includes('data-job="abc123"'));
  assert.ok(html.includes('<div class="rp-editbar" id="rp-editbar" hidden>'), '编辑条必须带 hidden');
});

test('对外静态版不含任何本地编辑控件与接口调用', () => {
  const html = renderReport(doc, { title: '测试报告', jobId: '' });
  assert.ok(!html.includes('rp-editbar'));
  assert.ok(!html.includes('rp-tools'));
  assert.ok(!html.includes('data-job='));
  assert.ok(!html.includes('/api/job/'));
  assert.ok(html.includes('测试报告'), '正文照常渲染');
});

test('报告样式里 [hidden] 必须能压过 .rp-editbar 的 display:flex', async () => {
  const css = await import('node:fs/promises').then((fs) => fs.readFile(new URL('../src/report.css', import.meta.url), 'utf8'));
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});
