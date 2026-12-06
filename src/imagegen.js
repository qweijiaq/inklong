/**
 * 场景配图生图客户端：结构图（SVG）之外，场景图可改走图像生成模型，
 * 换来 ian-xiaohei 那种「任意怪机器/物件」的隐喻空间。
 * 只实现 OpenAI 兼容的 /images/generations（base64 返回），失败即由上层回退 SVG。
 */
function trimBase(url) {
  return String(url || '').replace(/\/+$/, '');
}

/**
 * @param {object} cfg { baseUrl, apiKey, model, headers?, size? }
 * @param {string} prompt 画面描述（中文即可）
 * @returns {Promise<{ dataUri: string, mime: string }>}
 */
export async function generateImage(cfg, prompt, { timeoutMs = 180000, extra = {} } = {}) {
  if (!cfg || !cfg.baseUrl) throw new Error('没有配置生图地址');
  if (!cfg.apiKey) throw new Error('没有配置生图 API key');
  const model = cfg.model || 'gpt-image-1';
  const size = cfg.size || '1536x1024'; // 16:9 偏 3:2，小红书/正文都可用；也可填 auto 让模型按提示词定构图

  const request = (responseFormat) => fetch(`${trimBase(cfg.baseUrl)}/images/generations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.apiKey}`,
      ...(cfg.headers || {}),
    },
    body: JSON.stringify({
      model,
      prompt,
      n: 1,
      size,
      response_format: responseFormat,
      ...extra, // negative_prompt / prompt_extend / seed 等扩展字段（服务商忽略未知字段也无妨）
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  let res = await request('b64_json');
  // 部分服务商不支持 b64_json：退回默认 url 模式再试一次。
  if (!res.ok && (res.status === 400 || res.status === 422)) {
    await res.text().catch(() => '');
    res = await request('url');
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`生图失败 ${res.status}：${text.slice(0, 300)}`);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`生图返回的不是 JSON：${text.slice(0, 200)}`);
  }
  const item = data?.data?.[0];
  if (item?.b64_json) {
    return { dataUri: `data:image/png;base64,${item.b64_json}`, mime: 'image/png' };
  }
  if (item?.url) {
    // 少数服务商只给临时 URL：抓回来转 base64，避免成品依赖外部链接。
    const img = await fetch(item.url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!img.ok) throw new Error(`下载生成图失败 ${img.status}`);
    const buf = Buffer.from(await img.arrayBuffer());
    const mime = img.headers.get('content-type') || 'image/png';
    return { dataUri: `data:${mime};base64,${buf.toString('base64')}`, mime };
  }
  throw new Error('生图返回里没有图片');
}
