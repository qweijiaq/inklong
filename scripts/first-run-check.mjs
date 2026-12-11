import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire('/Users/weijia/.npm-global/lib/node_modules/@playwright/cli/package.json');
const { chromium } = require('playwright-core');

const root = process.cwd();
const dataDir = await mkdtemp(path.join(tmpdir(), 'ib-fresh-data-'));
const outDir = await mkdtemp(path.join(tmpdir(), 'ib-fresh-out-'));
const PORT = 18777;
const base = `http://127.0.0.1:${PORT}`;
const child = spawn(process.execPath, ['server.js'], {
  cwd: root, env: { ...process.env, DATA_DIR: dataDir, OUT_DIR: outDir, PORT: String(PORT) }, stdio: 'ignore',
});
for (let i = 0; i < 80; i += 1) {
  try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* 等启动 */ }
  await new Promise((r) => setTimeout(r, 100));
}
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
let bad = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, extra); if (!ok) bad++; };

for (const [w, h, tag] of [[1440, 900, 'd'], [390, 844, 'm']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e.message)));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  check(`${tag} 首屏引导横幅可见`, await page.locator('#setup-banner').isVisible());
  check(`${tag} 引导横幅不溢出`, (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1);
  await page.fill('#topic', '苏轼的一生');
  await page.click('#start-topic');
  await page.waitForTimeout(700);
  const modal = await page.locator('#ui-modal').isVisible();
  check(`${tag} 无 key 点生成弹引导而非提交`, modal);
  const cancel = page.locator('#ui-modal [data-modal-cancel]');
  if (await cancel.isVisible()) await cancel.click();
  await page.waitForTimeout(300);
  const jobs = (await (await fetch(`${base}/api/state`)).json()).jobs.length;
  check(`${tag} 后端没有留下脏任务`, jobs === 0, `jobs=${jobs}`);
  check(`${tag} 无控制台错误`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close();
child.kill();
await rm(dataDir, { recursive: true, force: true }).catch(() => {});
await rm(outDir, { recursive: true, force: true }).catch(() => {});
if (bad) console.error(`\n${bad} 项首启验收失败`);
else console.log('\n首启验收全部通过（10 项）');
process.exit(bad ? 1 : 0);
