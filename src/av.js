/**
 * 音视频 → 转写稿 的编排：链接优先字幕/否则下音频；本地文件抽音轨；
 * 音频一律先传七牛拿公网直链，再交给百炼转写（转写接口只吃公网 URL）。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractAudio, fetchFromUrl } from './videofetch.js';
import { uploadToQiniu, normalizeQiniu, qiniuReady } from './qiniu.js';
import { transcribeAudio } from './asr.js';

/**
 * @param {object} cfg 完整配置（含 apiKey / imageGen.baseUrl / qiniu）
 * @param {{source:'url'|'file', url?:string, filePath?:string, title?:string, useCookies?:boolean}} input
 * @param {(msg:string)=>void} log
 * @returns {Promise<{title:string, transcript:string, sentences:any[], sourceKind:string, platform:string}>}
 */
export async function avToTranscript(cfg, input, log = () => {}) {
  const q = normalizeQiniu(cfg);
  if (!qiniuReady(q)) {
    throw new Error('转写需要先把音频传到公网：请在设置里填好七牛（bucket + 公开域名），或改用「贴转写文本」。');
  }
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
