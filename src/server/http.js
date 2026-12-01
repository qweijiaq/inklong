// HTTP 传输层助手：静态文件、请求体读取、来源校验、zip 下载。无任务/模型状态依赖。
import path from 'node:path';
import { stat, readFile } from 'node:fs/promises';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import JSZip from 'jszip';

const gzipAsync = promisify(gzip);

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
};

export function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

export async function readJSON(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('请求体太大');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function safeJoin(base, target) {
  const p = path.resolve(base, target);
  const rel = path.relative(base, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? p : rel === '' ? p : null;
}

/** 服务只绑 127.0.0.1，Host 不是本机就是 DNS rebinding；Origin 存在时必须同源。 */
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
export function blockedRequest(req) {
  const rawHost = String(req.headers.host || '');
  const hostname = rawHost.startsWith('[')
    ? rawHost.slice(0, rawHost.indexOf(']') + 1)
    : rawHost.split(':')[0].toLowerCase();
  if (!ALLOWED_HOSTS.has(hostname)) return '只接受本机地址访问';
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (!ALLOWED_HOSTS.has(new URL(origin).hostname.toLowerCase())) return '来源不是本机';
    } catch {
      return '来源不合法';
    }
  }
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return '来源不是本机';
  return null;
}

export async function serveFile(req, res, filePath) {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return send(res, 404, { error: 'not found' });
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const body = await readFile(filePath);
    const compressible = ['.html', '.css', '.js', '.json'].includes(ext);
    const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    const cache =
      ext === '.ttf' || ext === '.png'
        ? 'public, max-age=604800, stale-while-revalidate=86400'
        : ext === '.css' || ext === '.js'
          ? 'no-cache'
          : 'no-store';
    const willGzip = compressible && acceptsGzip && body.length > 1024;
    const etag = `W/"${info.size}-${Math.floor(info.mtimeMs || 0)}${willGzip ? '-gz' : ''}"`;
    const headers = {
      'content-type': type,
      'cache-control': cache,
      etag,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      vary: 'Accept-Encoding',
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    if (willGzip) {
      const packed = await gzipAsync(body);
      headers['content-encoding'] = 'gzip';
      res.writeHead(200, headers);
      return res.end(packed);
    }
    res.writeHead(200, headers);
    return res.end(body);
  } catch {
    send(res, 404, { error: 'not found' });
  }
}

export function sendZipBuffer(res, filename, buf, extraHeaders = {}) {
  res.writeHead(200, {
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="${filename}"`,
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(buf);
}

export function sendZip(res, filename, zip) {
  return zip.generateAsync({ type: 'nodebuffer' }).then((buf) => sendZipBuffer(res, filename, buf));
}

/** 把 out/ 里现成的几个文件打成 zip 直接下载。 */
export async function sendStaticZip(res, filename, files) {
  const zip = new JSZip();
  for (const [name, p] of files) zip.file(name, await readFile(p));
  await sendZip(res, filename, zip);
}
