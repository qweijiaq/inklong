#!/usr/bin/env node
// UI 几何守卫：把本轮视觉修复锁成可复跑的断言。
// 需要工作台已在 8789 运行（launchd 常驻），用系统 Chrome 无头跑一遍桌面 + 手机两种视口。
// 任何一处断言失败或缺少可测量的证据，进程以非零码退出——不允许"空证据通过"。
import { createRequire } from 'node:module';

const BASE = process.env.UI_GUARD_BASE || 'http://127.0.0.1:8789/';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PW_PKG = process.env.PLAYWRIGHT_PKG || '/Users/weijia/.npm-global/lib/node_modules/@playwright/cli/package.json';
const DANGER_RGB = 'rgb(179, 38, 30)';

async function loadChromium() {
  try {
    return (await import('playwright-core')).chromium;
  } catch {
    return createRequire(PW_PKG)('playwright-core').chromium;
  }
}

const HELPERS = `
window.__ui = {
  lines(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    const rects = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0);
    return new Set(rects.map((x) => Math.round(x.top))).size;
  },
  visible(el) {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0;
  },
  overflow() {
    return document.documentElement.scrollWidth - window.innerWidth;
  },
  placeholderWidth(input) {
    const cs = getComputedStyle(input);
    const s = document.createElement('span');
    s.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:pre;visibility:hidden';
    s.style.fontFamily = cs.fontFamily;
    s.style.fontSize = cs.fontSize;
    s.style.fontWeight = cs.fontWeight;
    s.style.letterSpacing = cs.letterSpacing;
    s.textContent = input.placeholder || '';
    document.body.appendChild(s);
    const w = s.getBoundingClientRect().width;
    s.remove();
    const avail = input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return { w: Math.round(w), avail: Math.round(avail) };
  },
};
`;

const failures = [];
const evidence = [];
const fail = (where, msg) => failures.push(`[${where}] ${msg}`);
const note = (where, msg) => evidence.push(`[${where}] ${msg}`);

async function inject(page) {
  await page.addScriptTag({ content: HELPERS });
}

async function checkOverflow(page, where) {
  const over = await page.evaluate(() => window.__ui.overflow());
  if (over > 1) fail(where, `横向溢出 ${over}px`);
  else note(where, `无横向溢出（余量 ${-over}px）`);
}

async function openMore(page, attr) {
  const summary = page.locator(`li:has([${attr}]) summary`).first();
  await summary.scrollIntoViewIfNeeded();
  if (!(await summary.evaluate((el) => el.parentElement.open))) await summary.click();
  await page.locator(`li:has([${attr}]) [${attr}]`).first().click();
}

async function run(width, height, label) {
  const where = (s) => `${label}/${s}`;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await inject(page);

  // —— 创作页：AV 模式输入框占位符不被截断、打开示例单行 ——
  await checkOverflow(page, where('make'));
  await page.click('.mode-card[data-mode="av"]');
  await page.waitForTimeout(300);
  const av = await page.evaluate(() => {
    const input = document.querySelector('#av-url');
    if (!input) return { missing: true };
    const ph = window.__ui.placeholderWidth(input);
    const btns = [...document.querySelectorAll('.composer-head button.text-btn')].filter(window.__ui.visible);
    return {
      ph,
      btns: btns.map((b) => ({ text: b.textContent.trim(), lines: window.__ui.lines(b) })),
    };
  });
  if (av.missing) fail(where('make-av'), '找不到 #av-url，无法测量占位符');
  else {
    if (av.ph.w > av.ph.avail) fail(where('make-av'), `占位符被截断：需要 ${av.ph.w}px，只有 ${av.ph.avail}px`);
    else note(where('make-av'), `占位符放得下（${av.ph.w}/${av.ph.avail}px）`);
    if (!av.btns.length) fail(where('make-av'), '找不到 composer-head 里的 text-btn，无证据');
    for (const b of av.btns) if (b.lines !== 1) fail(where('make-av'), `「${b.text}」折成 ${b.lines} 行`);
  }
  await page.click('.mode-card[data-mode="trajectory"]');
  await page.waitForTimeout(200);

  // —— 作品页：标题有链接下划线 ——
  await page.click('.tab[data-tab="shelf"]');
  await page.waitForTimeout(900);
  await checkOverflow(page, where('shelf'));
  const shelf = await page.evaluate(() => {
    const link = document.querySelector('.shelf .name-link');
    if (!link) return { missing: true };
    const cs = getComputedStyle(link);
    return { line: cs.textDecorationLine, color: cs.textDecorationColor };
  });
  if (shelf.missing) fail(where('shelf'), '找不到 .shelf .name-link，无证据');
  else if (!shelf.line.includes('underline')) fail(where('shelf'), `标题没有链接下划线（text-decoration-line: ${shelf.line}）`);
  else note(where('shelf'), `标题下划线 ${shelf.line} / ${shelf.color}`);

  // —— 轨迹编辑器：行内操作按钮不被裁切、关闭按钮单行 ——
  await openMore(page, 'data-edit-traj');
  await page.waitForTimeout(900);
  const closeBtn = await page.evaluate(() => {
    const b = document.querySelector('#traj-editor .traj-editor__head > button');
    return b && window.__ui.visible(b) ? window.__ui.lines(b) : null;
  });
  if (closeBtn === null) fail(where('traj'), '轨迹编辑器没打开或找不到关闭按钮');
  else if (closeBtn !== 1) fail(where('traj'), `关闭按钮折成 ${closeBtn} 行`);

  for (const tab of ['stops', 'chapters', 'figures']) {
    await page.click(`[data-traj-tab="${tab}"]`);
    await page.waitForTimeout(350);
    const rows = await page.evaluate(() => {
      const sel = '.traj-edit-row, .traj-edit-chapter, .traj-edit-figure';
      const all = [...document.querySelectorAll(sel)].filter(window.__ui.visible);
      return all.map((row) => {
        const rb = row.getBoundingClientRect();
        const ra = row.querySelector('.row-actions');
        const btns = ra ? [...ra.querySelectorAll('button')].filter(window.__ui.visible) : [];
        return {
          cls: row.className,
          rowOverflow: row.scrollWidth - row.clientWidth,
          actionsRight: ra ? Math.round(ra.getBoundingClientRect().right - rb.right) : null,
          btnOver: btns.map((b) => Math.round(b.getBoundingClientRect().right - rb.right)),
          btnLines: btns.map((b) => window.__ui.lines(b)),
        };
      });
    });
    if (!rows.length) fail(where(`traj-${tab}`), '没有可测量的行，无证据');
    for (const r of rows) {
      if (r.rowOverflow > 1) fail(where(`traj-${tab}`), `${r.cls} 行内横向溢出 ${r.rowOverflow}px`);
      if (r.actionsRight === null) fail(where(`traj-${tab}`), `${r.cls} 缺 .row-actions`);
      else if (r.actionsRight > 1) fail(where(`traj-${tab}`), `${r.cls} 的 .row-actions 超出右边界 ${r.actionsRight}px`);
      for (const over of r.btnOver) if (over > 1) fail(where(`traj-${tab}`), `${r.cls} 的按钮被裁切 ${over}px`);
      for (const lines of r.btnLines) if (lines > 1) fail(where(`traj-${tab}`), `${r.cls} 的行内按钮折成 ${lines} 行`);
    }
    if (rows.length) note(where(`traj-${tab}`), `${rows.length} 行均在容器内`);
  }
  await page.locator('#traj-editor [data-traj-close]').last().click();
  await page.waitForTimeout(400);

  // —— 事实核查面板：关闭按钮单行 ——
  await openMore(page, 'data-verify');
  await page.waitForTimeout(600);
  const verifyClose = await page.evaluate(() => {
    const b = document.querySelector('#verify-panel .traj-editor__head > button');
    return b && window.__ui.visible(b) ? window.__ui.lines(b) : null;
  });
  if (verifyClose === null) fail(where('verify'), '核查面板没打开或找不到关闭按钮');
  else if (verifyClose !== 1) fail(where('verify'), `关闭按钮折成 ${verifyClose} 行`);
  await page.locator('#verify-panel [data-verify-close]').last().click();
  await page.waitForTimeout(400);

  // —— 编辑页：工具条按钮单行、空提示不占位、预览 iframe 有内容 ——
  await openMore(page, 'data-figjob');
  await page.waitForTimeout(2500);
  await checkOverflow(page, where('editor'));
  const editor = await page.evaluate(() => {
    const acts = [...document.querySelectorAll('.editor-bar__acts button')].filter(window.__ui.visible);
    const msg = document.querySelector('#save-msg');
    const frame = document.querySelector('#preview-frame');
    return {
      acts: acts.map((b) => ({ text: b.textContent.trim(), lines: window.__ui.lines(b) })),
      msgDisplay: msg ? getComputedStyle(msg).display : null,
      frameSrc: frame ? frame.getAttribute('src') : null,
    };
  });
  if (!editor.acts.length) fail(where('editor'), '找不到 .editor-bar__acts button，无证据');
  for (const b of editor.acts) if (b.lines !== 1) fail(where('editor'), `「${b.text}」折成 ${b.lines} 行`);
  if (editor.msgDisplay !== 'none') fail(where('editor'), `空的 #save-msg 仍占位（display: ${editor.msgDisplay}）`);
  if (!editor.frameSrc) fail(where('editor'), '预览 iframe 没有 src，编辑页预览是空的');

  const frameEl = await page.$('#preview-frame');
  const frame = frameEl ? await frameEl.contentFrame() : null;
  if (!frame) fail(where('editor'), '拿不到预览 iframe 的 contentFrame');
  else {
    try {
      await frame.waitForSelector('.rp-tool', { timeout: 15000 });
      await frame.addScriptTag({ content: HELPERS });
      const doc = await frame.evaluate(() => {
        const tools = [...document.querySelectorAll('.rp-tool')].filter(window.__ui.visible);
        const bar = document.querySelector('.rp-editbar');
        const hint = document.querySelector('.rp-editbar__hint');
        return {
          url: location.href,
          vw: window.innerWidth,
          overflow: window.__ui.overflow(),
          tools: tools.map((t) => ({ text: t.textContent.trim(), lines: window.__ui.lines(t) })),
          bar: bar && window.__ui.visible(bar)
            ? {
                left: Math.round(bar.getBoundingClientRect().left),
                right: Math.round(window.innerWidth - bar.getBoundingClientRect().right),
              }
            : null,
          hintLines: hint && window.__ui.visible(hint) ? window.__ui.lines(hint) : null,
        };
      });
      if (doc.overflow > 1) fail(where('preview'), `输出页横向溢出 ${doc.overflow}px`);
      if (!doc.tools.length) fail(where('preview'), '输出页没有可见的 .rp-tool，无证据');
      for (const t of doc.tools) if (t.lines !== 1) fail(where('preview'), `输出页工具「${t.text}」折成 ${t.lines} 行`);
      if (!doc.bar) fail(where('preview'), '输出页浮动编辑条不可见，无证据');
      else {
        if (doc.bar.left < 0 || doc.bar.right < 0) fail(where('preview'), `浮动编辑条出界 left=${doc.bar.left} right=${doc.bar.right}`);
        else note(where('preview'), `浮动编辑条在视口内（左右余量 ${doc.bar.left}/${doc.bar.right}px）`);
      }
      if (doc.hintLines !== null && doc.hintLines !== 1) fail(where('preview'), `编辑条提示折成 ${doc.hintLines} 行`);
      note(where('preview'), `预览加载 ${doc.url}`);
    } catch (e) {
      fail(where('preview'), `预览 iframe 检查失败：${e.message.split('\n')[0]}`);
    }
  }

  // —— 删除确认弹窗：确认按钮是危险红，且与强调色可区分 ——
  await page.click('.tab[data-tab="shelf"]');
  await page.waitForTimeout(700);
  await openMore(page, 'data-del-job');
  await page.waitForTimeout(500);
  const modal = await page.evaluate(() => {
    const ok = document.querySelector('#ui-modal [data-modal-ok]');
    if (!ok || !window.__ui.visible(ok)) return null;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    return { bg: getComputedStyle(ok).backgroundColor, accent, lines: window.__ui.lines(ok) };
  });
  if (!modal) fail(where('modal'), '删除确认弹窗没打开，无证据');
  else {
    if (modal.bg !== DANGER_RGB) fail(where('modal'), `确认按钮底色是 ${modal.bg}，应为 ${DANGER_RGB}`);
    else note(where('modal'), `确认按钮 ${modal.bg}，强调色 ${modal.accent}`);
    if (modal.lines !== 1) fail(where('modal'), `确认按钮折成 ${modal.lines} 行`);
  }
  const cancel = page.locator('#ui-modal [data-modal-cancel]');
  if (await cancel.isVisible()) await cancel.click();
  await page.waitForTimeout(300);

  if (errors.length) fail(where('console'), errors.slice(0, 6).join(' | '));
  else note(where('console'), '无控制台错误');

  await ctx.close();
}

const chromium = await loadChromium();
const browser = await chromium.launch({ executablePath: CHROME, headless: true });

try {
  const res = await fetch(BASE);
  if (!res.ok) throw new Error(`工作台返回 ${res.status}`);
} catch (e) {
  console.error(`工作台不可达（${BASE}）：${e.message}。先启动工作台再跑守卫。`);
  await browser.close();
  process.exit(2);
}

await run(1440, 900, 'd');
await run(390, 844, 'm');
await browser.close();

for (const line of evidence) console.log('  ok  ' + line);
if (failures.length) {
  console.error(`\n${failures.length} 处断言失败：`);
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log(`\nUI 几何守卫全部通过（${evidence.length} 项证据）`);
