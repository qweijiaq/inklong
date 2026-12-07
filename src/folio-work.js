/**
 * 把已发布到七牛的图解页登记进 folio 的外链作品墙。
 *
 * 与旧「发布到 Folio」（folio-publish.js，建草稿、传图、塞正文）是两条不同的路径：
 * 这里只登记一张卡片——标题、摘要、外链、封面全指向七牛托管页，folio 只负责陈列与跳转。
 *
 * 幂等靠 dedupeKey（形如 `trajectory:<jobId>` / `report:<jobId>`）：重复登记只更新元数据，
 * 不会在作品墙里长出多张卡。任何一步失败都不应阻塞「已发布到七牛」这件事本身，
 * 所以这里只返回状态，由调用方决定是否提示。
 */

export function folioWorkEndpoint(baseUrl) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  return base ? `${base}/api/admin/works-publish` : '';
}

/**
 * @param {object} cfg 完整配置（含 folioBaseUrl / folioToken）
 * @param {{kind:'trajectory'|'webdoc', jobId:string, title:string, summary?:string, origin?:string, url:string, coverUrl?:string, publishedAt?:string}} work
 * @returns {Promise<{ok:boolean, skipped?:boolean, error?:string, updated?:boolean}>}
 */
export async function registerFolioWork(cfg, work) {
  const base = String(cfg?.folioBaseUrl || '').trim().replace(/\/+$/, '');
  const token = String(cfg?.folioToken || '').trim();
  if (!base || !token) return { ok: false, skipped: true, error: '未配置 folio 地址或令牌' };
  if (!work?.url) return { ok: false, skipped: true, error: '没有七牛发布地址' };

  // 频道：轨迹 → 人生轨迹；长文/报告 → 影音观止。报告（report）与长文（webdoc）
  // 都归到 watch，因为它们是「对一段影音的精读」，不是「人生轨迹」。
  const channel = work.kind === 'trajectory' ? 'trajectory' : 'watch';
  const payload = {
    channel,
    title: String(work.title || '').trim() || '未命名作品',
    summary: String(work.summary || '').slice(0, 500),
    sourceURL: work.url,
    // 分类：频道即大类；标签用下方 inferWorkTags 生成（产出类型/来源/主题词）。
    tags: inferWorkTags(work),
    coverURL: work.coverUrl || '',
    origin: String(work.origin || '').slice(0, 200),
    dedupeKey: `${work.kind === 'trajectory' ? 'trajectory' : 'report'}:${work.jobId}`,
    publishedAt: work.publishedAt || new Date().toISOString(),
  };

  try {
    const res = await fetch(folioWorkEndpoint(base), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let msg = text;
      try {
        const data = JSON.parse(text);
        msg = data.error || data.message || text;
      } catch {}
      return { ok: false, error: msg || `HTTP ${res.status}` };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, updated: Boolean(data.updated) };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/** 从 job 里挑出适合当卡片摘要的一句话。 */
export function workSummaryOf(job) {
  return (
    job?.understanding?.argument?.claim ||
    job?.webdoc?.summary ||
    job?.report?.summary ||
    job?.trajectory?.summary ||
    ''
  );
}

/**
 * 推断作品标签：把「产出类型 / 来源平台 / 主题词 / 作者给的显式标签」合成一组，
 * 供 folio 的分类与检索用。主题词从标题与主题里提取，不臆造内容。
 * 返回最多 6 个、去重后的短标签。
 */
export function inferWorkTags(work) {
  const tags = []
  const push = (t) => {
    const v = String(t || '').trim().replace(/^#+/, '').slice(0, 16)
    if (v && !tags.some((x) => x.toLowerCase() === v.toLowerCase())) tags.push(v)
  }

  // 产出类型
  if (work.kind === 'trajectory') push('人生轨迹')
  else if (work.report) push('音视频精读')
  else push('图解长文')

  // 来源平台（B站 / YouTube / 抖音 / 播客…）作为来源标签，便于按出处归拢。
  if (work.origin) {
    const platform = String(work.origin).split(/[·|｜:：/]/)[0].trim()
    if (platform && platform.length <= 12) push(platform)
  }

  // 显式标签优先并入（调用方可以传入）。
  for (const t of work.tags || []) push(t)

  // 主题词：从主题/标题里取一个最像「话题」的片段（取标题前半，遇标点截断）。
  const topic = String(work.topic || work.title || '').trim()
  if (topic) {
    // 先按标点切成短语；短语过长（例如整句标题）再按空格取前两三个词。
    let head = topic.split(/[：:，,。.、·|｜—-]/)[0].trim()
    if (head.length > 12) {
      head = head.split(/\s+/).slice(0, 3).join(' ')
    }
    if (head && head.length >= 2) push(head)
  }

  return tags.slice(0, 6)
}
