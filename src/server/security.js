// 抓取外部链接的安全层：SSRF 防护（DNS 解析后判 IP）、手动跟随跳转、正文提取。
import dns from 'node:dns/promises';

export function decodeEntities(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

export function isPrivateIp(v) {
  const host = String(v || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host === '::' || host === '::1' || host === '0.0.0.0') return true;
  if (/\.local$|\.internal$|^metadata\./.test(host)) return true;
  const mapped = host.startsWith('::ffff:') ? host.slice(7) : host;
  if (mapped.includes(':')) {
    const h = mapped.replace(/[^0-9a-f:.]/g, '');
    if (h === '' || h === '::' || h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
    if (/^f[cd][0-9a-f]{2}:/i.test(h) || /^fe[89ab][0-9a-f]:/i.test(h)) return true; // ULA / link-local
    return false;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(mapped)) {
    const [a, b] = mapped.split('.').map(Number);
    if ([a, b].some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 192 && b === 0) return true;
    return false;
  }
  return false;
}

export function isPrivateHost(hostname) {
  return isPrivateIp(hostname);
}

/** 域名先解析成 IP 再判，挡住解析到内网的域名和 DNS rebinding。 */
export async function assertPublicHost(hostname) {
  if (isPrivateIp(hostname)) throw new Error('不抓取本机或内网地址');
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) && !hostname.includes(':')) {
    let records;
    try {
      records = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new Error('域名解析失败');
    }
    if (records.length === 0) throw new Error('域名解析失败');
    if (records.some((r) => isPrivateIp(r.address))) throw new Error('不抓取解析到内网地址的域名');
  }
}

/** 抓网页：手动跟随跳转，每一跳都重新校验，避免 302 跳进内网。 */
export async function safeFetch(rawUrl, maxHops = 4) {
  let target;
  try {
    target = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('链接格式不对');
  }
  for (let hop = 0; hop < maxHops; hop += 1) {
    if (!['http:', 'https:'].includes(target.protocol)) throw new Error('只支持 http/https 链接');
    await assertPublicHost(target.hostname);
    const res = await fetch(target, {
      redirect: 'manual',
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.7',
        accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(20000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`抓取失败：HTTP ${res.status}`);
      target = new URL(location, target);
      continue;
    }
    return { res, target };
  }
  throw new Error('链接跳转次数太多');
}

export async function fetchUrlText(rawUrl) {
  const { res, target } = await safeFetch(rawUrl);
  if (!res.ok) throw new Error(`抓取失败：HTTP ${res.status}`);
  const type = String(res.headers.get('content-type') || '');
  if (!/html|xml|text/i.test(type)) throw new Error('这个链接不是网页正文');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > 2_500_000) throw new Error('页面太大，换一个更精简的来源');
  const html = buffer.toString('utf8');
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  const text = decodeEntities(html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, '\n'))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
    .slice(0, 18000);
  if (text.length < 80) throw new Error('页面正文太少，可能是动态加载');
  return { title: title || target.hostname, text, url: target.href };
}
