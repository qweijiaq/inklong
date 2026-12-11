#!/usr/bin/env node
// UI 几何守卫：把本轮视觉修复锁成可复跑的断言。
// 需要工作台已在 8789 运行（launchd 常驻），用系统 Chrome 无头跑一遍桌面 + 手机两种视口。
// 任何一处断言失败或缺少可测量的证据，进程以非零码退出——不允许"空证据通过"。
import { createRequire } from 'node:module';
import { mkdir, writeFile, rm, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { renderReport } from '../src/report.js';
import { renderTrajectory } from '../src/trajectory.js';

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
      const probe = () => frame.evaluate(() => {
        const tools = [...document.querySelectorAll('.rp-tool')].filter(window.__ui.visible);
        const bar = document.querySelector('.rp-editbar');
        const hint = document.querySelector('.rp-editbar__hint');
        return {
          url: location.href,
          overflow: window.__ui.overflow(),
          tools: tools.map((t) => ({ text: t.textContent.trim(), lines: window.__ui.lines(t) })),
          barVisible: Boolean(bar && window.__ui.visible(bar)),
          bar: bar && window.__ui.visible(bar)
            ? {
                left: Math.round(bar.getBoundingClientRect().left),
                right: Math.round(window.innerWidth - bar.getBoundingClientRect().right),
              }
            : null,
          hintLines: hint && window.__ui.visible(hint) ? window.__ui.lines(hint) : null,
        };
      });

      // 阅读态：底部编辑条必须藏着（.rp-editbar 是 flex，曾经盖掉 [hidden] 常驻遮挡画面）
      const idle = await probe();
      if (idle.overflow > 1) fail(where('preview'), `输出页横向溢出 ${idle.overflow}px`);
      if (!idle.tools.length) fail(where('preview'), '输出页没有可见的 .rp-tool，无证据');
      for (const t of idle.tools) if (t.lines !== 1) fail(where('preview'), `输出页工具「${t.text}」折成 ${t.lines} 行`);
      if (idle.barVisible) fail(where('preview'), '阅读态下浮动编辑条不该出现');
      else note(where('preview'), '阅读态编辑条隐藏（点「编辑」才出现）');

      // 编辑态：出现、不越界、提示单行（用脚本触发，避开半透明工具栏在窄屏的命中问题）
      await frame.evaluate(() => document.getElementById('rp-edit').click());
      await frame.waitForTimeout(250);
      const editing = await probe();
      if (!editing.barVisible) fail(where('preview'), '点「编辑」后编辑条没出现，无证据');
      else if (editing.bar.left < 0 || editing.bar.right < 0) fail(where('preview'), `编辑条出界 left=${editing.bar.left} right=${editing.bar.right}`);
      else note(where('preview'), `编辑态编辑条在视口内（左右余量 ${editing.bar.left}/${editing.bar.right}px）`);
      if (editing.hintLines !== null && editing.hintLines !== 1) fail(where('preview'), `编辑条提示折成 ${editing.hintLines} 行`);

      // Escape 退出编辑态
      await frame.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      await frame.waitForTimeout(250);
      const after = await probe();
      if (after.barVisible) fail(where('preview'), '按 Escape 后编辑条没收回');
      else note(where('preview'), 'Escape 可退出编辑态');
      note(where('preview'), `预览加载 ${idle.url}`);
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

// —— 输出页版面夹具：长链接必须换行、纯文字模式要放宽 ——
const LONG_URL = 'https://www.xiaohongshu.com/discovery/item/6b191fd300000000040181fb?source=webshare&xhsshare=pc_web&xsec_token='
  + 'A'.repeat(48) + '&xsec_source=pc_share';

function fixtureDoc() {
  return {
    title: '守卫夹具：版面测量',
    dek: '这是一段用于测量版面的说明文字，长度适中。',
    meta: { readMinutes: 3 },
    sections: Array.from({ length: 4 }, (_, i) => ({
      id: `s${i}`,
      number: String(i + 1).padStart(2, '0'),
      title: `夹具小节 ${i + 1}`,
      claim: '主张一句',
      prose: i === 0
        ? [`正文里放一个长链接用来测换行：${LONG_URL}`, '另一段正文，用来测量行宽和每行字数。']
        : ['一段正文，用来测量行宽和每行字数。'],
      definition: '要点一句',
      remember: '记住这句',
      check: '',
    })),
    sources: [{ title: LONG_URL, note: '' }],
    uncertain: ['待核实的一条'],
  };
}

async function checkReportLayout(browser) {
  const outDir = path.resolve('out');
  const files = { text: 'ui-guard-report-text.html', standard: 'ui-guard-report-standard.html' };
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, files.text),
    renderReport(fixtureDoc(), { mode: 'text', sourceUrl: LONG_URL, platformName: '小红书' }), 'utf8');
  await writeFile(path.join(outDir, files.standard),
    renderReport(fixtureDoc(), { mode: 'standard', sourceUrl: LONG_URL, platformName: '小红书' }), 'utf8');

  const measure = async (file, width, height) => {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(`${BASE.replace(/\/$/, '')}/out/${file}`, { waitUntil: 'networkidle' });
    await page.addScriptTag({ content: HELPERS });
    const r = await page.evaluate(() => {
      const prose = document.querySelector('.rp-prose');
      if (!prose) return null;
      const b = prose.getBoundingClientRect();
      const fs = parseFloat(getComputedStyle(prose).fontSize);
      return {
        overflow: window.__ui.overflow(),
        prose: Math.round(b.width),
        chars: Math.round(b.width / fs),
        mode: document.body.dataset.mode || '',
        tocLinks: document.querySelectorAll('.rp-toc a').length,
        printBtn: Boolean(document.querySelector('.read-assist__print')),
        sourceLink: Boolean(document.querySelector('a.rp-source-link')),
      };
    });
    await ctx.close();
    return r;
  };

  const text = await measure(files.text, 1440, 900);
  if (!text) fail('report/text', '夹具里没有 .rp-prose，无证据');
  else {
    if (text.mode !== 'text') fail('report/text', `body[data-mode] 是「${text.mode}」，纯文字模式没标出来`);
    if (text.overflow > 1) fail('report/text', `长链接把页面撑宽 ${text.overflow}px`);
    if (text.prose < 800) fail('report/text', `纯文字版正文只有 ${text.prose}px，没放宽`);
    if (text.chars < 40 || text.chars > 48) fail('report/text', `每行 ${text.chars} 个汉字，超出 40–48 的可读区间`);
    else note('report/text', `正文 ${text.prose}px · 每行 ${text.chars} 字 · 无横向溢出`);
    if (text.tocLinks !== 4) fail('report/text', `4 节报告应有 4 条目录链接，实际 ${text.tocLinks}`);
    if (!text.printBtn) fail('report/text', '报告页没有「打印 / 存 PDF」入口');
    if (!text.sourceLink) fail('report/text', '来源链接不可点击（或没渲染成 <a>）');
  }
  const textMobile = await measure(files.text, 390, 844);
  if (!textMobile) fail('report/text-mobile', '夹具页打不开，无证据');
  else if (textMobile.overflow > 1) fail('report/text-mobile', `手机上长链接撑宽 ${textMobile.overflow}px`);
  else note('report/text-mobile', `手机无横向溢出（正文 ${textMobile.prose}px）`);

  const std = await measure(files.standard, 1440, 900);
  if (!std) fail('report/standard', '夹具里没有 .rp-prose，无证据');
  else {
    if (std.overflow > 1) fail('report/standard', `带图模式被撑宽 ${std.overflow}px`);
    if (std.prose > 760) fail('report/standard', `带图模式正文放宽到 ${std.prose}px，不该跟着变宽`);
    else note('report/standard', `带图模式仍为 ${std.prose}px（未受影响）`);
  }

  const trajFixture = {
    title: '夹具轨迹',
    subtitle: '',
    intro: '一段引子。',
    range: '前701—761',
    theme: 'terracotta',
    stops: Array.from({ length: 6 }, (_, i) => ({ date: `约7${i}0`, place: `地${i}`, title: `站${i}`, detail: '细节一句。', kind: 'station' })),
    chapters: [],
    figures: [],
    sources: [],
  };
  const trajName = 'ui-guard-trajectory.html';
  await writeFile(path.join(outDir, trajName), renderTrajectory(trajFixture, { title: '夹具轨迹' }), 'utf8');
  const ctxT = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageT = await ctxT.newPage();
  await pageT.goto(`${BASE.replace(/\/$/, '')}/out/${trajName}`, { waitUntil: 'networkidle' });
  await pageT.addScriptTag({ content: HELPERS });
  const traj = await pageT.evaluate(() => ({
    overflow: window.__ui.overflow(),
    links: document.querySelectorAll('.route-link').length,
    first: Boolean(document.querySelector('.route-link[href="#stop-01"]')),
    printBtn: Boolean(document.querySelector('.read-assist__print')),
  }));
  await ctxT.close();
  await rm(path.join(outDir, trajName), { force: true });
  if (traj.overflow > 1) fail('report/trajectory', `轨迹页横向溢出 ${traj.overflow}px`);
  if (traj.links !== 6) fail('report/trajectory', `6 站应有 6 个可点节点，实际 ${traj.links}`);
  if (!traj.first) fail('report/trajectory', '路线节点没有链到 #stop-01');
  if (!traj.printBtn) fail('report/trajectory', '轨迹页没有「打印 / 存 PDF」入口');
  else note('report/trajectory', `${traj.links} 个节点可跳转 · 打印入口在位`);

  await rm(path.join(outDir, files.text), { force: true });
  await rm(path.join(outDir, files.standard), { force: true });
}

// —— 音视频入口的「报告形式」和「生成配图」是两个独立开关 ——
async function checkAvPayload(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  let captured = null;
  // 截获但不提交：守卫不该烧模型
  await page.route('**/api/generate', (route) => {
    const body = route.request().postData();
    if (body) captured = JSON.parse(body);
    return route.abort();
  });
  await page.route('**/api/config', (route) => route.abort());
  const send = async ({ figures, mode }) => {
    captured = null;
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.click('.mode-card[data-mode="av"]');
    await page.waitForTimeout(300);
    await page.evaluate(() => { document.querySelector('#av-advanced').open = true; });
    if (mode !== 'standard') await page.click(`.segmented[data-target="av-mode"] [data-value="${mode}"]`);
    await page.fill('#av-transcript', '这是一段足够长的测试转写稿，用来跳过自动取材环节，直接检查提交给后端的参数是否正确。再加一句让字数稳稳超过五十个字的门槛，避免走到取材分支。');
    await page.evaluate((v) => { document.querySelector('#with-figures').checked = v; }, figures);
    await page.click('#av-generate');
    for (let i = 0; i < 25 && !captured; i += 1) await page.waitForTimeout(200);
    return captured;
  };
  const cases = [
    { figures: false, mode: 'standard' },
    { figures: true, mode: 'brief' },
  ];
  for (const c of cases) {
    const b = await send(c);
    const where = `av-payload/${c.mode}${c.figures ? '' : '-nofigs'}`;
    if (!b) { fail(where, '没截到 /api/generate 请求，无证据'); continue; }
    if (b.output !== 'report') fail(where, `output 是 ${b.output}，不是 report`);
    if (b.reportMode !== c.mode) fail(where, `关掉配图把报告形式从 ${c.mode} 改成了 ${b.reportMode}`);
    if (b.noFigures !== !c.figures) fail(where, `生成配图=${c.figures} 却传了 noFigures=${b.noFigures}`);
    else note(where, `reportMode=${b.reportMode} · noFigures=${b.noFigures}`);
  }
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

// 输出页样式以源码为准：先刷新副本，否则前面几轮量到的是上一轮留下的旧 CSS
await mkdir(path.resolve('out'), { recursive: true });
await copyFile(path.resolve('src/report.css'), path.resolve('out/report.css'));

await run(1440, 900, 'd');
await run(390, 844, 'm');
await checkReportLayout(browser);
await checkAvPayload(browser);
await browser.close();

for (const line of evidence) console.log('  ok  ' + line);
if (failures.length) {
  console.error(`\n${failures.length} 处断言失败：`);
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log(`\nUI 几何守卫全部通过（${evidence.length} 项证据）`);
