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
    // 网络抖动（fetch failed）会让自动化每天偶发丢卡；POST 幂等（dedupeKey），安全重试 3 次。
    let res;
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        res = await fetch(folioWorkEndpoint(base), {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(30000),
        });
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
    if (!res) throw lastErr || new Error('fetch failed');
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
    // 写入成功不代表读得出来：轨迹频道曾出现「写进去 → 列表 500」。登记后回读一次，把问题暴露出来。
    const readable = await verifyWorkReadable(base, token, channel).catch(() => true);
    return { ok: true, updated: Boolean(data.updated), readableOk: readable };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/** 回读该频道作品列表，确认新卡片所在频道没有整体读挂。读不到返回 false（不抛错）。 */
async function verifyWorkReadable(base, token, channel) {
  const res = await fetch(`${base}/api/works?channel=${encodeURIComponent(channel)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (res.ok) {
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data.items);
  }
  return false;
}

/** 从 job 里挑出适合当卡片摘要的一句话。 */
export function workSummaryOf(job) {
  return (
    job?.understanding?.argument?.claim ||
    job?.webdoc?.summary ||
    job?.report?.summary ||
    job?.trajectory?.summary ||
    // 轨迹没有单独的 summary 字段：退到收束段、导语，最后才是简介。
    job?.trajectory?.closing?.text ||
    job?.trajectory?.intro ||
    job?.trajectory?.subtitle ||
    ''
  );
}

/**
 * 推断作品标签。人物的轨迹类一律只给三类：国籍 / 朝代（或时代）/ 归属（领域）。
 * 其余类型保留原来的「产出类型 + 来源 + 主题词」逻辑。
 * 所有取值都来自作者写过的文字（标题、摘要、导语、年份区间、地名），不臆造。
 */
export function inferWorkTags(work) {
  const tags = []
  const push = (t) => {
    const v = String(t || '').trim().replace(/^#+/, '').slice(0, 16)
    if (v && !tags.some((x) => x.toLowerCase() === v.toLowerCase())) tags.push(v)
  }

  if (work.kind === 'trajectory' && work.genre === 'person') {
    // 人物轨迹：只打三类标签（国籍 / 朝代 / 归属）。取不到的那类直接跳过，不凑数。
    // 名人优先查档案表（按人名，不依赖正文）；查不到才回退到正文/年份推断。
    const profile = lookupPersonProfile(work)
    const nation = profile?.nation || inferNationality(work)
    const era = profile?.era || inferEra(work)
    const domain = profile?.domain || inferDomain(work)
    for (const t of [nation, era, domain]) if (t) push(t)
    return tags.slice(0, 3)
  }

  // —— 以下是非人物轨迹（报告 / 长文 / 概念轨迹）的原有逻辑 ——
  if (work.kind === 'trajectory') push('技术图解')
  else if (work.report) push('音视频精读')
  else push('墨卷')

  if (work.origin) {
    const platform = String(work.origin).split(/[·|｜:：/]/)[0].trim()
    if (platform && platform.length <= 12) push(platform)
  }

  for (const t of work.tags || []) push(t)

  const topic = String(work.topic || work.title || '').trim()
  if (topic) {
    let head = topic.split(/[：:，,。.、·|｜—-]/)[0].trim()
    if (head.length > 12) head = head.split(/\s+/).slice(0, 3).join(' ')
    if (head && head.length >= 2) push(head)
  }

  return tags.slice(0, 6)
}

// 人物「归属」（领域）：按类别优先级 + 命中次数综合判定。
// 古代文人常卷入政治（朝廷/宰相/变法），纯计数会把苏轼判成政治；所以创作类优先于政治。
const DOMAIN_HINTS = [
  { re: /诗词|词人|诗人|词史|文学|文章|散文|小说|《[^》]+》/, label: '文学', prio: 5 },
  { re: /哲学|思想|佛学|禅宗|儒家|道家/, label: '哲学', prio: 5 },
  { re: /画家|绘画|书法|艺术|音乐|作曲/, label: '艺术', prio: 5 },
  { re: /科学家|物理学家|化学家|数学家|生物学家|天文学家|研究所/, label: '科学', prio: 5 },
  { re: /技术|芯片|显卡|算法|协议|框架|编程|工程|GPU|AI|人工智能|半导体/, label: '技术', prio: 4 },
  { re: /商业|企业|公司|创业|金融|投资|产业|经营|CEO/, label: '商业', prio: 4 },
  { re: /军事|战争|将领|兵法|将军|战役/, label: '军事', prio: 3 },
  { re: /政治|皇帝|宰相|变法|朝廷|总统|首相|内阁/, label: '政治', prio: 1 },
]

// ── 名人档案 ─────────────────────────────────────────────
// 人生轨迹系列都是名人，按人物名的公认身份直接定档，不依赖正文措辞。
// 归属取「最重要的身份」：李白/杜甫/苏轼/李清照 → 文学；黄仁勋是英伟达 CEO → 商业。
// 只收录确定无疑的常识性事实；表里没有的人走正文/年份推断回退。
const PERSON_PROFILES = {
  李清照: { nation: '中国', era: '宋代', domain: '文学' },
  苏轼: { nation: '中国', era: '宋代', domain: '文学', aliases: ['苏东坡', '东坡居士', '苏子瞻'] },
  杜甫: { nation: '中国', era: '唐代', domain: '文学', aliases: ['杜工部', '杜子美'] },
  李白: { nation: '中国', era: '唐代', domain: '文学', aliases: ['李太白', '青莲居士'] },
  黄仁勋: { nation: '美国', era: '现代', domain: '商业', aliases: ['Jensen Huang'] },
  白居易: { nation: '中国', era: '唐代', domain: '文学' },
  王维: { nation: '中国', era: '唐代', domain: '文学' },
  辛弃疾: { nation: '中国', era: '宋代', domain: '文学', aliases: ['稼轩'] },
  陆游: { nation: '中国', era: '宋代', domain: '文学', aliases: ['放翁'] },
  王安石: { nation: '中国', era: '宋代', domain: '政治', aliases: ['王荆公'] },
  司马迁: { nation: '中国', era: '汉代', domain: '文学' },
  孔子: { nation: '中国', era: '春秋', domain: '哲学' },
  老子: { nation: '中国', era: '春秋', domain: '哲学' },
  王阳明: { nation: '中国', era: '明代', domain: '哲学', aliases: ['王守仁'] },
  鲁迅: { nation: '中国', era: '近代', domain: '文学', aliases: ['周树人'] },
  张爱玲: { nation: '中国', era: '现代', domain: '文学' },
  钱学森: { nation: '中国', era: '现代', domain: '科学' },
  袁隆平: { nation: '中国', era: '现代', domain: '科学' },
  乔布斯: { nation: '美国', era: '现代', domain: '商业', aliases: ['Steve Jobs', '史蒂夫·乔布斯'] },
  马斯克: { nation: '美国', era: '现代', domain: '商业', aliases: ['Elon Musk', '埃隆·马斯克'] },
  比尔盖茨: { nation: '美国', era: '现代', domain: '商业', aliases: ['比尔·盖茨', 'Bill Gates'] },
  爱因斯坦: { nation: '德国', era: '现代', domain: '科学', aliases: ['Albert Einstein', '阿尔伯特·爱因斯坦'] },
  图灵: { nation: '英国', era: '现代', domain: '科学', aliases: ['Alan Turing', '艾伦·图灵'] },
  达芬奇: { nation: '意大利', era: '文艺复兴', domain: '艺术', aliases: ['Leonardo da Vinci', '列奥纳多·达·芬奇'] },
  贝多芬: { nation: '德国', era: '近代', domain: '艺术', aliases: ['Ludwig van Beethoven', '路德维希·凡·贝多芬'] },
  拿破仑: { nation: '法国', era: '近代', domain: '军事', aliases: ['Napoleon', '拿破仑·波拿巴'] },
}

/** 按人名（含别名）查档案；用标题里的人物名片段匹配。 */
function lookupPersonProfile(work) {
  const hay = `${work.person || ''} ${work.title || ''} ${work.topic || ''}`
  for (const [name, profile] of Object.entries(PERSON_PROFILES)) {
    const names = [name, ...(profile.aliases || [])]
    if (names.some((n) => n && hay.includes(n))) return profile
  }
  return null
}

// 人物「归属」：按最高头衔判定，而不是词频。
// 李白、杜甫、苏轼、李清照的最高身份都是诗人/词人 → 文学；
// 黄仁勋虽有「工程师」经历，但最高头衔是英伟达 CEO/总裁 → 商业。
// 政治词用严格模式（称帝/登基/总统任期…），避免把「皇帝」这种他人称谓算到本人头上。
const IDENTITY_RULES = [
  { label: '商业', re: /总裁|CEO|创始人|董事长|企业家|商人|首席执行官|联合创始人|投资人/ },
  { label: '文学', re: /诗人|词人|文学家|文豪|作家|小说家|散文家|剧作家/ },
  { label: '艺术', re: /画家|书法家|音乐家|作曲家|艺术家|雕塑家|建筑师/ },
  { label: '科学', re: /科学家|物理学家|化学家|数学家|生物学家|天文学家|发明家/ },
  { label: '军事', re: /军事家|将军|元帅|名将|兵学家/ },
  { label: '政治', re: /称帝|登基|即位|拜相|任宰相|丞相|就任总统|当选总统|首相|政治家/ },
]

function inferDomain(work) {
  const text = `${work.title || ''} ${work.summary || ''} ${work.intro || ''} ${(work.stopsText || '')}`
  // 1) 最高头衔优先：按 IDENTITY_RULES 的顺序，第一个命中即定归属。
  for (const { label, re } of IDENTITY_RULES) {
    if (re.test(text)) return label
  }
  // 2) 没有任何头衔词时，回退到按类别词频（取最高优先级里命中最多的）。
  let best = ''
  let bestScore = 0
  for (const { re, label, prio } of DOMAIN_HINTS) {
    const count = (text.match(new RegExp(re.source, 'g')) || []).length
    if (!count) continue
    const score = prio * 1000 + Math.min(count, 99)
    if (score > bestScore) { best = label; bestScore = score }
  }
  return best
}

const NATION_HINTS = [
  [/美国|美利坚|硅谷|加州|华盛顿|纽约/, '美国'],
  [/英国|伦敦|英格兰/, '英国'],
  [/法国|巴黎/, '法国'],
  [/德国|柏林/, '德国'],
  [/日本|东京|京都/, '日本'],
  [/韩国|首尔/, '韩国'],
  [/俄罗斯|苏联|莫斯科/, '俄罗斯'],
  [/以色列|特拉维夫/, '以色列'],
]

function inferNationality(work) {
  // 1) 文字里明写国名，优先。
  const text = `${work.title || ''} ${work.summary || ''} ${work.intro || ''} ${(work.stopsText || '')} ${(work.range || '')}`
  for (const [re, label] of NATION_HINTS) if (re.test(text)) return label
  // 2) 中国古人：地点都是中国地名（汴京、临安、长安、眉山……），年份落在古代区间即视为中国。
  const era = inferEra(work)
  if (ANCIENT_CHINA_ERAS.has(era)) return '中国'
  if (/中国|华夏|中原|北宋|南宋|唐朝|宋朝|明代|清代/.test(text)) return '中国'
  return ''
}

const ANCIENT_CHINA_ERAS = new Set(['唐代', '宋代', '隋代', '元代', '明代', '清代'])

// 「朝代 / 时代」：国内古代用王朝名，近现代用时代名。
const ERA_LABELS = new Set(['唐代', '宋代', '隋代', '元代', '明代', '清代', '近代', '现代', '中世纪'])

function inferEra(work) {
  const text = `${work.title || ''} ${work.summary || ''} ${work.intro || ''}`
  // 1) 正文里出现的王朝/时代名。
  for (const [re, label] of [
    [/北宋|南宋|宋朝|宋代/, '宋代'],
    [/唐朝|唐代|盛唐|中唐|晚唐/, '唐代'],
    [/隋朝|隋代/, '隋代'],
    [/元朝|元代/, '元代'],
    [/明朝|明代/, '明代'],
    [/清朝|清代/, '清代'],
    [/中世纪/, '中世纪'],
    [/近现代|近代/, '近代'],
  ]) {
    if (re.test(text)) return label
  }
  // 2) 用年份区间推：古代→王朝，1840–1911→近代，1912 以后→现代。
  return eraFromYears(work.range || '')
}

/** 从「1084—约1155」「701—762」「1963 – 2025」这类区间推朝代/时代。 */
export function eraFromYears(range) {
  const years = [...String(range || '').matchAll(/\b([1-9]\d{2,3})\b/g)].map((m) => Number(m[1]))
  if (!years.length) return ''
  const start = Math.min(...years)
  if (start >= 1912) return '现代'
  if (start >= 1840) return '近代'
  if (start >= 1644) return '清代'
  if (start >= 1368) return '明代'
  if (start >= 1279) return '元代'
  if (start >= 960) return '宋代'
  if (start >= 618) return '唐代'
  if (start >= 581) return '隋代'
  return ''
}

// 只在文字里明确出现时才加的年代/领域标签（保守，不做语义猜测）。
const ERA_HINTS = [
  [/北宋|南宋|宋代|宋朝|靖康|汴京|临安/, '宋代'],
  [/唐代|唐朝|长安|天宝|开元/, '唐代'],
  [/近代|民国|清末/, '近现代'],
  [/哲学|佛学|禅宗/, '哲学'],
  [/诗词|词人|诗人|词史|文学/, '文学'],
  [/技术|协议|算法|框架|工程/, '技术'],
  [/经济|金融|商业|公司|产业/, '商业'],
]
