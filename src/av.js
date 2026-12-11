/**
 * 音视频 → 转写稿 的编排：链接优先字幕/否则下音频；本地文件抽音轨；
 * 音频一律先传七牛拿公网直链，再交给百炼转写（转写接口只吃公网 URL）。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractAudio, fetchFromUrl, toolPaths } from './videofetch.js';
import { uploadToQiniu, normalizeQiniu, qiniuReady } from './qiniu.js';
import { transcribeAudio } from './asr.js';

const PASTE_HINT = '也可以展开「高级选项」直接把已有文字稿贴进来生成报告。';

/**
 * 音视频能力探测：让界面在用户点之前就说清楚哪条路走得通。
 * 字幕路线只需要 yt-dlp；语音转写还要 ffmpeg + 七牛 + 百炼 key。
 */
export function avCapabilities(cfg = {}) {
  const tools = toolPaths();
  const q = normalizeQiniu(cfg);
  return {
    ffmpeg: Boolean(tools.ffmpeg),
    ytdlp: Boolean(tools.ytdlp),
    qiniu: qiniuReady(q),
    asr: Boolean(cfg.apiKey),
    get subtitleReady() { return Boolean(tools.ytdlp); },
    get asrReady() { return Boolean(tools.ffmpeg && tools.ytdlp && qiniuReady(q) && cfg.apiKey); },
  };
}

function missingAsrParts(caps) {
  const miss = [];
  if (!caps.ffmpeg) miss.push('本机 ffmpeg');
  if (!caps.ytdlp) miss.push('本机 yt-dlp');
  if (!caps.qiniu) miss.push('七牛上传配置');
  if (!caps.asr) miss.push('百炼语音转写用的 API Key');
  return miss;
}

/**
 * @param {object} cfg 完整配置（含 apiKey / imageGen.baseUrl / qiniu）
 * @param {{source:'url'|'file', url?:string, filePath?:string, title?:string, useCookies?:boolean}} input
 * @param {(msg:string)=>void} log
 * @returns {Promise<{title:string, transcript:string, sentences:any[], sourceKind:string, platform:string}>}
 */
export async function avToTranscript(cfg, input, log = () => {}) {
  const work = await mkdtemp(path.join(os.tmpdir(), 'ib-av-'));
  try {
    let audioPath = '';
    let title = input.title || '';
    let sourceKind = '';
    let platform = '';

    if (input.source === 'url') {
      log('识别平台并抓取…');
      const got = await fetchFromUrl(input.url, work, { useCookies: Boolean(input.useCookies) });
      platform = got.platform;
      title = title || got.title || got.platformName || '视频';
      if (got.kind === 'subtitle') {
        log(`拿到字幕（${got.text.length} 字）`);
        return { title, transcript: got.text, sentences: [], sourceKind: 'subtitle', platform };
      }
      audioPath = got.audioPath;
      sourceKind = 'asr';
      log('没有字幕，改用语音转写…');
    } else {
      log('抽取音轨…');
      audioPath = await extractAudio(input.filePath, work);
      sourceKind = 'asr';
    }

    // 只有走到语音转写才需要公网上传：有字幕的链接不该被七牛拦住
    const caps = avCapabilities(cfg);
    if (!caps.asrReady) {
      throw new Error(`语音转写还缺：${missingAsrParts(caps).join('、')}。${PASTE_HINT}`);
    }

    log('上传音频到七牛…');
    const up = await uploadToQiniu(cfg, audioPath, `av/${Date.now()}-${path.basename(audioPath)}`, 'audio/mpeg');
    log('提交百炼转写…');
    const r = await transcribeAudio(
      { baseUrl: cfg.imageGen?.baseUrl || cfg.baseUrl, apiKey: cfg.apiKey },
      up.url,
    );
    if (!r.text || r.text.length < 20) throw new Error('转写结果太短，可能是无语音或音频有问题');
    log(`转写完成（${r.text.length} 字，${r.sentences.length} 句）`);
    return { title, transcript: r.text, sentences: r.sentences, sourceKind, platform };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
