/**
 * 百炼 Qwen-Audio-ASR-Filetrans 异步转写：
 * 提交任务（需公网可下载的音频 URL）→ 轮询 → 下载结果 JSON → 取带时间戳的句子。
 * 复用业务空间域名（{WorkspaceId}.cn-beijing.maas.aliyuncs.com）。
 */

function trimBase(url) {
  return String(url || '').replace(/\/+$/, '');
}

/** 从业务空间 compatible 域名推出 api/v1 根（去掉 /compatible-mode/v1）。 */
export function asrBaseFrom(baseUrl) {
  const b = trimBase(baseUrl);
  const m = b.match(/^(https?:\/\/[^/]+)/);
  const host = m ? m[1] : b;
  return `${host}/api/v1`;
}

async function submitTask(base, apiKey, audioUrl, model) {
  const res = await fetch(`${base}/services/audio/asr/transcription`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      'X-DashScope-Async': 'enable',
    },
    body: JSON.stringify({ model, input: { file_urls: [audioUrl] }, parameters: {} }),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`转写提交失败 ${res.status}：${text.slice(0, 300)}`);
  const data = JSON.parse(text);
  const taskId = data?.output?.task_id;
  if (!taskId) throw new Error(`转写提交没有返回 task_id：${text.slice(0, 200)}`);
  return taskId;
}

async function pollTask(base, apiKey, taskId, { timeoutMs = 15 * 60 * 1000, intervalMs = 3000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${base}/tasks/${taskId}`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`转写查询失败 ${res.status}：${text.slice(0, 200)}`);
    const data = JSON.parse(text);
    const out = data?.output || {};
    if (out.task_status === 'SUCCEEDED') {
      const r = (out.results || []).find((x) => x.subtask_status === 'SUCCEEDED' && x.transcription_url);
      if (!r) throw new Error('转写成功但没有结果地址');
      return r.transcription_url;
    }
    if (out.task_status === 'FAILED') {
      throw new Error(`转写任务失败：${out.code || ''} ${out.message || ''}`.trim());
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('转写超时（音频较长或队列繁忙），稍后可重试');
}

async function downloadTranscript(transcriptionUrl) {
  const res = await fetch(transcriptionUrl, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`下载转写结果失败 ${res.status}`);
  return res.json();
}

/**
 * @returns {{ text:string, sentences:Array<{begin:number,end:number,text:string,speaker?:number}>, durationMs:number }}
 */
export async function transcribeAudio(cfg, audioUrl, opts = {}) {
  const base = cfg.apiBase || asrBaseFrom(cfg.baseUrl);
  if (!cfg.apiKey) throw new Error('没有配置百炼 API key');
  const model = cfg.model || 'qwen-audio-3.1-asr-flash-filetrans';
  const taskId = await submitTask(base, cfg.apiKey, audioUrl, model);
  const url = await pollTask(base, cfg.apiKey, taskId, opts);
  const json = await downloadTranscript(url);
  const track = (json.transcripts || [])[0] || {};
  const sentences = (track.sentences || []).map((s) => ({
    begin: s.begin_time || 0,
    end: s.end_time || 0,
    text: s.text || '',
    ...(s.speaker_id !== undefined ? { speaker: s.speaker_id } : {}),
  })).filter((s) => s.text);
  const text = track.text || sentences.map((s) => s.text).join('');
  return {
    text,
    sentences,
    durationMs: json?.properties?.original_duration_in_milliseconds || 0,
  };
}
