import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

let chromePathPromise;

async function findChrome() {
  if (!chromePathPromise) {
    chromePathPromise = (async () => {
      for (const candidate of CANDIDATES) {
        try {
          await access(candidate);
          return candidate;
        } catch {
          /* 继续找 */
        }
      }
      return null;
    })();
  }
  return chromePathPromise;
}

/** 调用方需要区分「没装 Chrome」和「渲染失败」时用它，别把两种失败混成一句话。 */
export { findChrome as findChromePath };

// 截图前留给页面的「虚拟时间」：字体、外链样式在这段预算里加载完才落画，
// 否则无头 Chrome 可能在 LXGW WenKai 就绪前就截图，出图变成系统字体的退行版。
const RENDER_BUDGET_MS = 15000;

const RENDER_FLAGS = [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--allow-file-access-from-files',
  '--run-all-compositor-stages-before-draw',
  `--virtual-time-budget=${RENDER_BUDGET_MS}`,
];

/**
 * 用本机 Chrome 把 SVG 渲染成 PNG。
 * 找不到 Chrome 或渲染失败时返回 null，调用方可以退回 SVG。
 */
export async function rasterizeSvg(svg, width, height, { fontPath, scale = 2 } = {}) {
  const chrome = await findChrome();
  if (!chrome) return null;

  const w = Math.max(1, Math.ceil(Number(width) || 600));
  const h = Math.max(1, Math.ceil(Number(height) || 400));
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bookfig-'));
  const htmlPath = path.join(dir, 'fig.html');
  const pngPath = path.join(dir, 'fig.png');

  try {
    const fontFace = fontPath
      ? `@font-face{font-family:"LXGW WenKai";src:url("${pathToFileURL(fontPath).href}") format("truetype");}`
      : '';
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFace}
html,body{margin:0;padding:0;background:#fbfaf5;}
svg{display:block;width:${w}px;height:${h}px;}
</style></head><body>${svg}</body></html>`;
    await writeFile(htmlPath, html, 'utf8');
    await execFileAsync(
      chrome,
      [
        ...RENDER_FLAGS,
        `--force-device-scale-factor=${scale}`,
        `--window-size=${w},${h}`,
        `--screenshot=${pngPath}`,
        pathToFileURL(htmlPath).href,
      ],
      { timeout: 45000, maxBuffer: 1024 * 1024 },
    );
    return await readFile(pngPath);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}


export async function screenshotHtml(html, width, height, { scale = 1 } = {}) {
  const chrome = await findChrome();
  if (!chrome) return null;
  const w = Math.max(1, Math.ceil(Number(width) || 1080));
  const h = Math.max(1, Math.ceil(Number(height) || 1440));
  const dir = await mkdtemp(path.join(os.tmpdir(), 'xhs-'));
  const htmlPath = path.join(dir, 'card.html');
  const pngPath = path.join(dir, 'card.png');
  try {
    await writeFile(htmlPath, html, 'utf8');
    await execFileAsync(
      chrome,
      [
        ...RENDER_FLAGS,
        `--force-device-scale-factor=${scale}`,
        `--window-size=${w},${h}`,
        `--screenshot=${pngPath}`,
        pathToFileURL(htmlPath).href,
      ],
      // 预算给足 15s 虚拟时间：卡片里的霞鹜文楷是本地字体，加载完才截图。
      { timeout: 45000, maxBuffer: 1024 * 1024 },
    );
    return await readFile(pngPath);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * 整页长图：按给定宽度、整页真实高度截成一张 PNG（用于分享/发媒体）。
 * 两趟：先用 --dump-dom 把内容高度写进 <title> 量出来，再按「宽 × 实测高」精确截图，
 * 避免 --screenshot 只截首屏或留大量空白。找不到 Chrome / 失败返回 null。
 */
export async function captureLongImage(pageUrl, { width = 900, maxHeight = 40000, scale = 2 } = {}) {
  const chrome = await findChrome();
  if (!chrome) return null;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'longimg-'));
  const measurePath = path.join(dir, 'measure.html');
  const pngPath = path.join(dir, 'final.png');
  const W = Math.max(320, Math.ceil(Number(width) || 900));
  try {
    // 测量页：把目标页渲染进固定宽度的容器，页面 onload 后把 scrollHeight 写进 title。
    const measureHtml = `<!doctype html><html><head><meta charset="utf-8"><title>0</title><style>
      html,body{margin:0;padding:0;background:#f6f4ee;}
      #wrap{width:${W}px;}
      iframe{display:block;border:0;width:${W}px;height:1px;}
    </style></head><body><div id="wrap">
    <iframe id="f" src="${pageUrl}" scrolling="no"></iframe>
    </div>
    <script>
      const f=document.getElementById('f');
      function fit(){try{const d=f.contentDocument;const h=Math.max(d.body.scrollHeight,d.documentElement.scrollHeight);if(h>1){f.style.height=h+'px';document.title=String(h);}}catch(e){document.title='0';}}
      f.addEventListener('load',()=>{fit();setTimeout(fit,400);setTimeout(fit,1200);setTimeout(fit,2000);});
    </script></body></html>`;
    await writeFile(measurePath, measureHtml, 'utf8');
    const url = pathToFileURL(measurePath).href;
    const { stdout } = await execFileAsync(
      chrome,
      ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--virtual-time-budget=12000`, '--dump-dom', url],
      { timeout: 60000, maxBuffer: 1024 * 1024 * 8 },
    );
    const m = String(stdout).match(/<title>(\d+)<\/title>/);
    const h = Math.min(maxHeight, Math.max(600, Math.ceil(Number(m?.[1]) || 0) || 3000));
    // 精确截图：窗口高 = 实测内容高（height 1px 的 iframe 已被脚本撑开）。
    await execFileAsync(
      chrome,
      [...RENDER_FLAGS, `--force-device-scale-factor=${scale}`, `--window-size=${W},${h}`, `--screenshot=${pngPath}`, url],
      { timeout: 60000, maxBuffer: 1024 * 1024 * 8 },
    );
    return await readFile(pngPath);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
