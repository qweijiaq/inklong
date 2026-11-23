function trimBase(url) {
  return url.replace(/\/+$/, '');
}

async function postJSON(url, headers, body, timeoutMs = 180000, attempts = 3) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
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

function openaiModel(cfg) {
  return {
    name: cfg.model,
    async complete({ system, prompt, timeoutMs = 180000, attempts = 3 }) {
      const data = await postJSON(
        `${trimBase(cfg.baseUrl)}/chat/completions`,
        { authorization: `Bearer ${cfg.apiKey}`, ...(cfg.headers || {}) },
        {
          model: cfg.model,
          temperature: 0.4,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
        },
        timeoutMs,
        attempts,
      );
      if (data.usage && cfg.onUsage) {
        cfg.onUsage({
          input: data.usage.prompt_tokens || 0,
          output: data.usage.completion_tokens || 0,
        });
      }
      return data.choices?.[0]?.message?.content ?? '';
    },
  };
}

function anthropicModel(cfg) {
  return {
    name: cfg.model,
    async complete({ system, prompt, timeoutMs = 180000, attempts = 3 }) {
      const providerAuth =
        cfg.provider === 'opencode-go' || cfg.provider === 'opencode'
          ? { authorization: `Bearer ${cfg.apiKey}` }
          : { 'x-api-key': cfg.apiKey };
      const data = await postJSON(
        `${trimBase(cfg.baseUrl)}/v1/messages`,
        {
          ...providerAuth,
          'anthropic-version': '2023-06-01',
          ...(cfg.headers || {}),
        },
        {
          model: cfg.model,
          max_tokens: 8192,
          temperature: 0.4,
          system,
          messages: [{ role: 'user', content: prompt }],
        },
        timeoutMs,
        attempts,
      );
      if (data.usage && cfg.onUsage) {
        cfg.onUsage({
          input: data.usage.input_tokens || 0,
          output: data.usage.output_tokens || 0,
        });
      }
      return (data.content || [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('');
    },
  };
}

function googleModel(cfg) {
  return {
    name: cfg.model,
    async complete({ system, prompt, timeoutMs = 180000, attempts = 3 }) {
      const url = `${trimBase(cfg.baseUrl)}/v1beta/models/${encodeURIComponent(
        cfg.model,
      )}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const data = await postJSON(url, { ...(cfg.headers || {}) }, {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
      }, timeoutMs, attempts);
      if (data.usageMetadata && cfg.onUsage) {
        cfg.onUsage({
          input: data.usageMetadata.promptTokenCount || 0,
          output: data.usageMetadata.candidatesTokenCount || 0,
        });
      }
      return (data.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || '')
        .join('');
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
