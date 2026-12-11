import qiniu from 'qiniu';
import { readFile, writeFile, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export function normalizeQiniu(cfg = {}) {
  const q = cfg.qiniu || cfg || {};
  return {
    accessKey: String(q.accessKey || '').trim(),
    secretKey: String(q.secretKey || '').trim(),
    bucket: String(q.bucket || '').trim(),
    domain: String(q.domain || '').trim().replace(/\/+$/, ''),
    prefix: String(q.prefix || 'trajectory').trim().replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9/_-]/g, '') || 'trajectory',
  };
}

export function qiniuReady(q) {
  return Boolean(q.accessKey && q.secretKey && q.bucket && q.domain);
}

function publicBase(domain) {
  return /^https?:\/\//i.test(domain) ? domain.replace(/\/+$/, '') : `https://${domain.replace(/\/+$/, '')}`;
}

const zoneCache = new Map();

function zoneFor(accessKey, bucket) {
  const cacheKey = `${accessKey}:${bucket}`;
  if (zoneCache.has(cacheKey)) return Promise.resolve(zoneCache.get(cacheKey));
  return new Promise((resolve, reject) => {
    qiniu.zone.getZoneInfo(accessKey, bucket, (err, zone) => {
      if (err) return reject(new Error(`无法识别 bucket 区域：${err.message || err}`));
      zoneCache.set(cacheKey, zone);
      resolve(zone);
    });
  });
}

function putFile({ mac, zone, bucket, key, filePath, mimeType }) {
  const policy = new qiniu.rs.PutPolicy({ scope: `${bucket}:${key}` });
  const token = policy.uploadToken(mac);
  const config = new qiniu.conf.Config();
  config.zone = zone;
  const uploader = new qiniu.form_up.FormUploader(config);
  const extra = new qiniu.form_up.PutExtra();
  extra.mimeType = mimeType;
  return new Promise((resolve, reject) => {
    uploader.putFile(token, key, filePath, extra, (err, body, info) => {
      if (err) return reject(new Error(`上传 ${key} 失败：${err.message || err}`));
      if (info?.statusCode !== 200) return reject(new Error(`上传 ${key} 失败：HTTP ${info?.statusCode || '?'}`));
      resolve(body);
    });
  });
}

/** 通用上传：把本地文件传到七牛并返回公网直链（音视频转写要求百炼能下载到该 URL）。 */
export async function uploadToQiniu(raw, filePath, key, mimeType = 'application/octet-stream') {
  const q = normalizeQiniu(raw);
  if (!qiniuReady(q)) throw new Error('七牛配置不完整：需要 AccessKey、SecretKey、bucket 和公开域名');
  const mac = new qiniu.auth.digest.Mac(q.accessKey, q.secretKey);
  const zone = await zoneFor(q.accessKey, q.bucket);
  const safeKey = `${q.prefix}/${key}`.replace(/[^a-zA-Z0-9/._-]/g, '_');
  await putFile({ mac, zone, bucket: q.bucket, key: safeKey, filePath, mimeType });
  return { url: `${publicBase(q.domain)}/${safeKey}`, key: safeKey };
}

export async function testQiniu(raw) {
  const q = normalizeQiniu(raw);
  if (!q.accessKey || !q.secretKey || !q.bucket) throw new Error('先填 AccessKey、SecretKey 和 bucket');
  const mac = new qiniu.auth.digest.Mac(q.accessKey, q.secretKey);
  const manager = new qiniu.rs.BucketManager(mac, new qiniu.conf.Config());
  let lookupError = null;
  try {
    const info = await new Promise((resolve, reject) => {
      manager.getBucketInfo(q.bucket, (err, body, resp) => {
        if (err) return reject(new Error(err.message || String(err)));
        if (resp?.statusCode === 401) return reject(new Error('AK/SK 不正确，或没有这个 bucket 的权限'));
        if (resp?.statusCode === 404 || resp?.statusCode === 612) return reject(new Error(`HTTP ${resp.statusCode}`));
        if (resp?.statusCode !== 200) return reject(new Error(`HTTP ${resp?.statusCode || '?'}`));
        resolve(body);
      });
    });
    return { bucket: info?.bucket || q.bucket, region: info?.region || '' };
  } catch (err) {
    lookupError = err;
  }

  // 612/404 常见于 bucket 名写错或 AK 不属于该空间；列出当前 AK 下的空间帮助定位。
  if (/612|404|not found|不存在/i.test(lookupError.message)) {
    const names = await new Promise((resolve) => {
      manager.listBucket((err, body) => {
        if (err) return resolve([]);
        const list = Array.isArray(body) ? body : Array.isArray(body?.buckets) ? body.buckets : [];
        resolve(list.map((x) => (typeof x === 'string' ? x : x?.name || '')).filter(Boolean));
      });
    });
    const hint = names.length ? `当前 AK 下的空间：${names.join('、')}` : '当前 AK 下没有可列出的空间，或这个 AK 没有列举权限';
    throw new Error(`没有找到 bucket「${q.bucket}」。${hint}。检查名称是否和七牛控制台完全一致（区分大小写）。`);
  }
  throw new Error(`查询 bucket 失败：${lookupError.message}`);
}

/**
 * 发布长文 / 报告到七牛。
 * @param {{ job:object, cfg:object, outDir:string, html?:string }} params
 *   html 传入时用它（报告的对外静态版，不带本地编辑控件）；否则读本地成品文件。
 */
export async function publishWebdoc({ job, cfg, outDir, html = '' }) {
  const q = normalizeQiniu(cfg);
  if (!qiniuReady(q)) throw new Error('七牛配置不完整：需要 AccessKey、SecretKey、bucket 和公开域名');
  const isReport = job.output === 'report';
  const htmlName = isReport ? `report-${job.id}.html` : `generated-${job.id}-study.html`;
  const htmlPath = path.join(outDir, htmlName);
  if (!html) {
    try {
      await stat(htmlPath);
    } catch {
      throw new Error(isReport ? '这篇报告还没生成好' : '还没有生成好的长文页面');
    }
  }

  const mac = new qiniu.auth.digest.Mac(q.accessKey, q.secretKey);
  const zone = await zoneFor(q.accessKey, q.bucket);
  const base = publicBase(q.domain);
  const dir = `${q.prefix}/${isReport ? 'report' : 'webdoc'}-${job.id}`;
  const indexUrl = `${base}/${dir}/index.html`;
  const cssName = isReport ? 'report.css' : 'webdoc.css';

  // 插图是内联 SVG，只需外链 css 与字体；OG 若存在则改写为站内地址。
  let markup = html || await readFile(htmlPath, 'utf8');
  const ogPath = job.ogImage ? path.join(outDir, path.basename(job.ogImage)) : '';
  let hasOg = false;
  try {
    if (ogPath) { await stat(ogPath); hasOg = true; }
  } catch {
    hasOg = false;
  }
  if (hasOg) {
    const ogUrl = `${base}/${dir}/og.png`;
    markup = markup.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${ogUrl}">`);
  } else {
    markup = markup.replace(/<meta property="og:image"[^>]*>\s*/g, '').replace(/<meta property="og:image:width"[^>]*>\s*/g, '').replace(/<meta property="og:image:height"[^>]*>\s*/g, '');
  }

  const tempHtml = path.join(os.tmpdir(), `qiniu-webdoc-${job.id}-${Date.now()}.html`);
  await writeFile(tempHtml, markup, 'utf8');
  try {
    const uploaded = [];
    await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/index.html`, filePath: tempHtml, mimeType: 'text/html; charset=utf-8' });
    uploaded.push(`${dir}/index.html`);
    await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/${cssName}`, filePath: path.join(outDir, cssName), mimeType: 'text/css; charset=utf-8' });
    uploaded.push(`${dir}/${cssName}`);
    await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/LXGWWenKai-subset.woff2`, filePath: path.join(outDir, 'LXGWWenKai-subset.woff2'), mimeType: 'font/woff2' });
    uploaded.push(`${dir}/LXGWWenKai-subset.woff2`);
    if (hasOg) {
      await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/og.png`, filePath: ogPath, mimeType: 'image/png' });
      uploaded.push(`${dir}/og.png`);
    }
    let purged = false;
    try {
      const cdn = new qiniu.cdn.CdnManager(mac);
      const urls = [indexUrl, `${base}/${dir}/${cssName}`, `${base}/${dir}/LXGWWenKai-subset.woff2`, ...(hasOg ? [`${base}/${dir}/og.png`] : [])];
      purged = await new Promise((resolve) => cdn.refreshUrls(urls, (err) => resolve(!err)));
    } catch {}
    return { url: indexUrl, keys: uploaded, bucket: q.bucket, prefix: q.prefix, purged };
  } finally {
    await rm(tempHtml, { force: true }).catch(() => {});
  }
}

export async function publishTrajectory({ job, cfg, outDir }) {
  const q = normalizeQiniu(cfg);
  if (!qiniuReady(q)) throw new Error('七牛配置不完整：需要 AccessKey、SecretKey、bucket 和公开域名');
  const htmlName = `trajectory-${job.id}.html`;
  const htmlPath = path.join(outDir, htmlName);
  try {
    await stat(htmlPath);
  } catch {
    throw new Error('还没有生成好的轨迹页面');
  }

  const mac = new qiniu.auth.digest.Mac(q.accessKey, q.secretKey);
  const zone = await zoneFor(q.accessKey, q.bucket);
  const base = publicBase(q.domain);
  const dir = `${q.prefix}/${job.id}`;
  const indexUrl = `${base}/${dir}/index.html`;

  let html = await readFile(htmlPath, 'utf8');
  const ogPath = job.trajectory?.ogImage ? path.join(outDir, path.basename(job.trajectory.ogImage)) : '';
  let hasOg = false;
  try {
    if (ogPath) { await stat(ogPath); hasOg = true; } else { hasOg = false; }
  } catch {
    hasOg = false;
  }
  if (hasOg) {
    const ogUrl = `${base}/${dir}/og.png`;
    html = html.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${ogUrl}">`);
  } else {
    html = html.replace(/<meta property="og:image"[^>]*>\s*/g, '').replace(/<meta property="og:image:width"[^>]*>\s*/g, '').replace(/<meta property="og:image:height"[^>]*>\s*/g, '');
  }

  const tempHtml = path.join(os.tmpdir(), `qiniu-trajectory-${job.id}-${Date.now()}.html`);
  await writeFile(tempHtml, html, 'utf8');
  try {
    const uploaded = [];
    await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/index.html`, filePath: tempHtml, mimeType: 'text/html; charset=utf-8' });
    uploaded.push(`${dir}/index.html`);
    const css = path.join(outDir, 'trajectory.css');
    await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/trajectory.css`, filePath: css, mimeType: 'text/css; charset=utf-8' });
    uploaded.push(`${dir}/trajectory.css`);
    const font = path.join(outDir, 'LXGWWenKai-subset.woff2');
    await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/LXGWWenKai-subset.woff2`, filePath: font, mimeType: 'font/woff2' });
    uploaded.push(`${dir}/LXGWWenKai-subset.woff2`);
    if (hasOg) {
      await putFile({ mac, zone, bucket: q.bucket, key: `${dir}/og.png`, filePath: ogPath, mimeType: 'image/png' });
      uploaded.push(`${dir}/og.png`);
    }
    let purged = false;
    try {
      const cdn = new qiniu.cdn.CdnManager(mac);
      const urls = [indexUrl, `${base}/${dir}/trajectory.css`, `${base}/${dir}/LXGWWenKai-subset.woff2`, ...(hasOg ? [`${base}/${dir}/og.png`] : [])];
      purged = await new Promise((resolve) => cdn.refreshUrls(urls, (err) => resolve(!err)));
    } catch {}
    return { url: indexUrl, keys: uploaded, bucket: q.bucket, prefix: q.prefix, purged };
  } finally {
    await rm(tempHtml, { force: true }).catch(() => {});
  }
}
