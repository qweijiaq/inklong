/**
 * 音视频取材：本地文件抽音轨；视频链接用 yt-dlp 优先字幕、否则下音频再转写。
 * 反爬/登录被拦时抛带「反爬」标识的错误，让上层提示改上传。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';

const run = promisify(execFile);

function tool(name, candidates) {
  return candidates.find(Boolean) && name;
}

import { existsSync } from 'node:fs';

// 服务进程（launchd / Dock 启动）常常拿不到 shell 的 PATH，逐个候选试。
function resolveTool(envName, name, candidates) {
  const fromEnv = process.env[envName];
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const home = process.env.HOME || '';
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const spots = [...candidates.map((c) => c.replace('~', home)), ...dirs.map((d) => path.join(d, name))];
  return spots.find((c) => c && existsSync(c)) || '';
}

export function toolPaths() {
  return {
    ffmpeg: resolveTool('FFMPEG_PATH', 'ffmpeg', ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']),
    ytdlp: resolveTool('YTDLP_PATH', 'yt-dlp', [`${process.env.HOME || ''}/.local/bin/yt-dlp`, '/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp']),
  };
}

const missingTool = (name) => new Error(`本机未安装 ${name}。装好后重启工作台，或展开「高级选项」直接粘贴文字稿。`);
// yt-dlp 默认要 deno 做 JS runtime，本机没有；用 node（yt-dlp 支持 --js-runtimes node）。
const ytBaseArgs = (ffmpeg) => ['--ffmpeg-location', ffmpeg ? path.dirname(ffmpeg) : '/opt/homebrew/bin', '--js-runtimes', 'node'];

export function detectPlatform(url) {
  const u = String(url || '');
  if (/bilibili\.com|b23\.tv|bili2233/i.test(u)) return 'bilibili';
  if (/youtube\.com|youtu\.be/i.test(u)) return 'youtube';
  if (/douyin\.com|iesdouyin/i.test(u)) return 'douyin';
  if (/xiaohongshu\.com|xhslink/i.test(u)) return 'xiaohongshu';
  return 'generic';
}

const PLATFORM_NAME = { bilibili: 'B站', youtube: 'YouTube', douyin: '抖音', xiaohongshu: '小红书', generic: '链接' };

// 短链域名：yt-dlp 会把 xhslink 跟随到 login 页，必须先手动解析到真实笔记 URL。
const SHORTLINK_HOSTS = /(^|\.)(xhslink\.com|b23\.tv|t\.cn|v\.douyin\.com)$/i;

/**
 * 把短链展开成真实 URL。只跟随重定向拿到 Location，不下载内容。
 * 抖音/小红书这类短链常 302 到带 xsec_token 的笔记页；解析不到就原样返回。
 */
export async function expandShortUrl(rawUrl) {
  let host = '';
  try {
    host = new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
  if (!SHORTLINK_HOSTS.test(host)) return rawUrl;
  for (let i = 0; i < 5; i += 1) {
    try {
      const res = await fetch(rawUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'user-agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
        },
        signal: AbortSignal.timeout(15000),
      });
      const loc = res.headers.get('location');
      if (!loc) return rawUrl;
      const next = new URL(loc, rawUrl).toString();
      // 跟随到 login 页就没必要再跟，退回上一层的真实笔记地址
      if (/\/login\b/i.test(next)) return rawUrl;
      if (!SHORTLINK_HOSTS.test(new URL(next).hostname)) return next;
      rawUrl = next;
    } catch {
      return rawUrl;
    }
  }
  return rawUrl;
}

class CrawlError extends Error {
  constructor(message) {
    super(message);
    this.crawl = true; // 标记「反爬/访问受限」，上层据此提示改上传
  }
}

/** 用 ffmpeg 从本地音视频抽出 16k 单声道 mp3。 */
export async function extractAudio(inputPath, outDir) {
  await mkdir(outDir, { recursive: true });
  const out = path.join(outDir, `audio-${Date.now()}.mp3`);
  const ffmpeg = toolPaths().ffmpeg;
  if (!ffmpeg) throw missingTool('ffmpeg');
  try {
    await run(ffmpeg, ['-y', '-i', inputPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', out], {
      timeout: 10 * 60 * 1000,
      maxBuffer: 1024 * 1024 * 16,
    });
  } catch (err) {
    if (err && err.code === 'ENOENT') throw missingTool('ffmpeg');
    throw new Error(`抽取音轨失败：${(err.stderr || err.message || '').slice(-300)}`);
  }
  return out;
}

/** 从 yt-dlp 的 vtt 字幕里取纯文本（去时间轴/重复行）。 */
function vttToText(vtt) {
  const lines = String(vtt).split(/\r?\n/);
  const out = [];
  const seen = new Set();
  for (const line of lines) {
    const t = line.trim();
    if (!t || t === 'WEBVTT' || /^\d+$/.test(t) || /-->/.test(t) || /^NOTE\b/.test(t)) continue;
    if (/^(Kind|Language|NOTE)\s*:/i.test(t)) continue; // YouTube 自动字幕的元数据头
    const clean = t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
    if (!clean || seen.has(clean)) continue; // VTT 常滚动重复上一行
    seen.add(clean);
    out.push(clean);
  }
  return out.join('\n').replace(/\n{2,}/g, '\n').trim();
}

/**
 * 抓视频链接：
 * 1) 先试字幕（--write-subs --write-auto-subs --skip-download）
 * 2) 无字幕则下音频（-x）再交给 ASR
 * useCookies=true 时额外带本机 Chrome 登录态（--cookies-from-browser chrome），
 * 作为「平台要求登录」时的兜底；默认关闭。
 * 返回 { kind:'subtitle'|'audio', text?|audioPath?, title, platform }
 */
export async function fetchFromUrl(rawUrl, workDir, { useCookies = false } = {}) {
  const platform = detectPlatform(rawUrl);
  const tools = toolPaths();
  const ytdlp = tools.ytdlp;
  const ffmpeg = tools.ffmpeg;
  if (!ytdlp) throw missingTool('yt-dlp');
  // 先把短链展开成真实笔记 URL（否则 yt-dlp 会跟到 login 页判失败）
  const url = await expandShortUrl(rawUrl);
  await mkdir(workDir, { recursive: true });
  const name = PLATFORM_NAME[platform];
  const cookieArgs = useCookies ? ['--cookies-from-browser', process.env.YT_COOKIES_BROWSER || 'chrome'] : [];
  let title = '';

  // 1) 字幕优先（顺带打印标题）
  try {
    const { stdout } = await run(ytdlp, [
      ...ytBaseArgs(ffmpeg),
      ...cookieArgs,
      '--skip-download', '--write-subs', '--write-auto-subs',
      '--sub-langs', 'zh.*,en.*,zh-Hans,zh-CN', '--sub-format', 'vtt',
      '--no-playlist', '-o', path.join(workDir, 'sub.%(ext)s'),
      '--print', '%(title)s',
      url,
    ], { timeout: 3 * 60 * 1000, maxBuffer: 1024 * 1024 * 16 });
    const t = String(stdout || '').trim().split('\n').filter(Boolean).pop();
    if (t) title = t;
  } catch (err) {
    const msg = String(err.stderr || err.message || '');
    if (/login|sign in|cookie|blocked|403|private|members-only|需要确认|请求过于频繁/i.test(msg)) {
      // 字幕可能要登录，先不判死，继续尝试匿名下音频
    }
  }

  // 收集字幕文件
  try {
    const files = (await readdir(workDir)).filter((f) => /^sub\..+\.vtt$/i.test(f) || /^sub\.vtt$/i.test(f));
    if (files.length) {
      const contents = await Promise.all(files.map((f) => readFile(path.join(workDir, f), 'utf8')));
      const text = contents.map(vttToText).sort((a, b) => b.length - a.length)[0];
      if (text && text.length > 60) {
        return { kind: 'subtitle', text, title, platform, platformName: name };
      }
    }
  } catch {
    /* 没字幕 */
  }

  // 2) 下音频。只抽音轨，不需要视频——直接取 best audio（DASH 分离平台如 B站
  //    视频/音频是分开的，写成“要带音轨的视频流”会匹配不到）。没有独立音频流时才退回整段。
  const downloadArgs = (withCookies) => [
    ...ytBaseArgs(ffmpeg),
    ...(withCookies ? ['--cookies-from-browser', process.env.YT_COOKIES_BROWSER || 'chrome'] : []),
    '--no-playlist', '-f', 'ba/b',
    '-x', '--audio-format', 'mp3', '--audio-quality', '5',
    '-o', path.join(workDir, 'audio.%(ext)s'), url,
  ];
  const tryDownload = async (withCookies) => {
    await run(ytdlp, downloadArgs(withCookies), { timeout: 15 * 60 * 1000, maxBuffer: 1024 * 1024 * 32 });
  };
  const AUDIO_RE = /^audio\.(mp3|m4a|wav|webm|opus|aac)$/i;
  const hasAudio = async () => (await readdir(workDir)).some((f) => AUDIO_RE.test(f));

  let lastErrMsg = '';
  try {
    await tryDownload(useCookies);
  } catch (err) {
    lastErrMsg = String(err.stderr || err.message || '');
    // useCookies=false 且匿名失败：自动用本机浏览器登录态再试一次（兜底，不打扰用户）
    if (!useCookies) {
      if (!(await hasAudio())) {
        try {
          await tryDownload(true);
        } catch (err2) {
          lastErrMsg = String(err2.stderr || err2.message || '') || lastErrMsg;
        }
      }
    }
  }
  if (!(await hasAudio())) {
    const authHint = '已自动试过本机 Chrome 登录态仍拿不到。建议在 App 里保存视频后上传音视频文件，或展开「高级选项」直接粘贴文字稿。';
    if (/login|sign in|cookie|blocked|403|private|members-only|requested format|signature|No video formats|Unsupported URL/i.test(lastErrMsg)) {
      throw new CrawlError(`${name}可能要求登录或反爬拦截，抓不到音频。${authHint}`);
    }
    throw new CrawlError(`${name}抓取失败：${lastErrMsg.slice(-200) || '没有拿到音频'}`);
  }

  const audioFiles = (await readdir(workDir)).filter((f) => /^audio\.(mp3|m4a|wav|webm|opus|aac)$/i.test(f));
  if (!audioFiles.length) throw new CrawlError(`${name}没有拿到音频，请改用上传文件`);
  return { kind: 'audio', audioPath: path.join(workDir, audioFiles[0]), title, platform, platformName: name };
}
