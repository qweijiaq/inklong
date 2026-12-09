function trimBase(url) {
  return url.replace(/\/+$/, '');
}

/** data URI 拆成 mime + base64，供各家协议的图片块使用。 */
function splitDataUri(uri) {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(String(uri || ''));
  if (!m) throw new Error('图片必须是 base64 data URI');
  return { mime: m[1], data: m[2] };
}

class TruncatedError extends Error {
  constructor(model) {
    super(`模型输出被截断（${model} 达到输出长度上限），可换支持更长输出的模型`);
    this.name = 'TruncatedError';
    this.truncated = true;
  }
}

function combineSignals(timeoutMs, signal) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;
}

async function postJSON(url, headers, body, timeoutMs = 180000, attempts = 3, signal, onAttempt) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (signal?.aborted) throw new Error('已取消');
    try {
      onAttempt?.();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: combineSignals(timeoutMs, signal),
      });
      const text = await res.text();
      if (!res.ok) {
        const retryable = [429, 500, 502, 503, 504].includes(res.status);
        const err = new Error(`模型请求失败 ${res.status}：${text.slice(0, 400)}`);
        if (retryable && attempt < attempts - 1) {
          lastError = err;
          await sleep(700 * (attempt + 1) ** 2);
          continue;
        }
        throw err;
      }
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`模型返回的不是 JSON：${text.slice(0, 200)}`);
      }
    } catch (err) {
      if (signal?.aborted) throw new Error('已取消');
      const retryable =
        err.name === 'TimeoutError' ||
        err.name === 'AbortError' ||
        /fetch failed|network|socket|ECONN/i.test(err.message || '');
      if (retryable && attempt < attempts - 1) {
        lastError = err;
        await sleep(700 * (attempt + 1) ** 2);
        continue;
      }
      throw err;
    }
  }
  throw lastError || new Error('模型请求失败');
}

// 截断时先加大输出预算重试一次，仍截断才报错
async function withTruncationRetry(cfg, once, { canEscalate, initial, ceiling = 32768 }) {
  let budget = initial;
  for (let round = 0; ; round += 1) {
    const { text, truncated } = await once(budget);
    if (!truncated) return text;
    if (!canEscalate || round >= 1 || budget >= ceiling) throw new TruncatedError(cfg.model);
    budget = Math.min(budget * 2, ceiling);
  }
}

function openaiModel(cfg) {
  return {
    name: cfg.model,
    async complete({ system, prompt, image, timeoutMs = 180000, attempts = 3, signal, json = false }) {
      const userContent = image
        ? [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: image } },
          ]
        : prompt;
      const body = {
        model: cfg.model,
        temperature: 0.4,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userContent },
        ],
        // 需要 JSON 时强制 json_object，从源头避免坏 JSON（qwen 兼容模式/OpenAI 都支持）。
        ...(json && !image ? { response_format: { type: 'json_object' } } : {}),
      };
      let data;
      try {
        data = await postJSON(
          `${trimBase(cfg.baseUrl)}/chat/completions`,
          { authorization: `Bearer ${cfg.apiKey}`, ...(cfg.headers || {}) },
          body,
          timeoutMs,
          attempts,
          signal,
          cfg.onAttempt,
        );
      } catch (err) {
        // 服务商不支持 response_format：去掉该字段重试一次（不影响其它能力）。
        if (json && /response_format|json_object|invalid.*parameter|400/i.test(err.message || '')) {
          delete body.response_format;
          data = await postJSON(
            `${trimBase(cfg.baseUrl)}/chat/completions`,
            { authorization: `Bearer ${cfg.apiKey}`, ...(cfg.headers || {}) },
            body,
            timeoutMs,
            attempts,
            signal,
            cfg.onAttempt,
          );
        } else {
          throw err;
        }
      }
      if (data.usage && cfg.onUsage) {
        cfg.onUsage({
          input: data.usage.prompt_tokens || 0,
          output: data.usage.completion_tokens || 0,
        });
      }
      const text = data.choices?.[0]?.message?.content ?? '';
      if (data.choices?.[0]?.finish_reason === 'length') {
        throw new TruncatedError(cfg.model);
      }
      return text;
    },
  };
}

function anthropicModel(cfg) {
  return {
    name: cfg.model,
    async complete({ system, prompt, image, timeoutMs = 180000, attempts = 3, maxTokens = 8192, signal }) {
      const providerAuth =
        cfg.provider === 'opencode-go' || cfg.provider === 'opencode'
          ? { authorization: `Bearer ${cfg.apiKey}` }
          : { 'x-api-key': cfg.apiKey };
      const imageBlock = image ? (() => { const { mime, data } = splitDataUri(image); return { type: 'image', source: { type: 'base64', media_type: mime, data } }; })() : null;
      return withTruncationRetry(cfg, async (budget) => {
        const data = await postJSON(
          `${trimBase(cfg.baseUrl)}/v1/messages`,
          {
            ...providerAuth,
            'anthropic-version': '2023-06-01',
            ...(cfg.headers || {}),
          },
          {
            model: cfg.model,
            max_tokens: budget,
            temperature: 0.4,
            system,
            messages: [{ role: 'user', content: imageBlock ? [imageBlock, { type: 'text', text: prompt }] : prompt }],
          },
          timeoutMs,
          attempts,
          signal,
          cfg.onAttempt,
        );
        if (data.usage && cfg.onUsage) {
          cfg.onUsage({
            input: data.usage.input_tokens || 0,
            output: data.usage.output_tokens || 0,
          });
        }
        const text = (data.content || [])
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('');
        return { text, truncated: data.stop_reason === 'max_tokens' };
      }, { canEscalate: true, initial: maxTokens });
    },
  };
}

function googleModel(cfg) {
  return {
    name: cfg.model,
    async complete({ system, prompt, image, timeoutMs = 180000, attempts = 3, maxTokens = 8192, signal }) {
      const url = `${trimBase(cfg.baseUrl)}/v1beta/models/${encodeURIComponent(
        cfg.model,
      )}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const imagePart = image ? (() => { const { mime, data } = splitDataUri(image); return { inlineData: { mimeType: mime, data } }; })() : null;
      return withTruncationRetry(cfg, async (budget) => {
        const data = await postJSON(url, { ...(cfg.headers || {}) }, {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: imagePart ? [imagePart, { text: prompt }] : [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: 'application/json',
            maxOutputTokens: budget,
          },
        }, timeoutMs, attempts, signal, cfg.onAttempt);
        if (data.usageMetadata && cfg.onUsage) {
          cfg.onUsage({
            input: data.usageMetadata.promptTokenCount || 0,
            output: data.usageMetadata.candidatesTokenCount || 0,
          });
        }
        const text = (data.candidates?.[0]?.content?.parts || [])
          .map((p) => p.text || '')
          .join('');
        return { text, truncated: data.candidates?.[0]?.finishReason === 'MAX_TOKENS' };
      }, { canEscalate: true, initial: maxTokens });
    },
  };
}

export function createModel(cfg) {
  if (!cfg || !cfg.baseUrl) throw new Error('没有配置模型地址');
  if (cfg.protocol === 'anthropic') return anthropicModel(cfg);
  if (cfg.protocol === 'google') return googleModel(cfg);
  return openaiModel(cfg);
}

export async function ping(cfg) {
  const model = createModel(cfg);
  const text = await model.complete({
    system: '只输出 JSON。',
    prompt: '返回 {"ok":true}',
  });
  return { ok: true, sample: text.slice(0, 80) };
}
