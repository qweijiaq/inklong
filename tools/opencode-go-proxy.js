#!/usr/bin/env node
/**
 * OpenDesign BYOK -> OpenCode Go 本地代理
 *
 * OpenDesign 0.22.x 的 BYOK OpenCode Go 路径不会发送 x-opencode-session，
 * 所以网关会返回 400 MissingSessionID。这个代理在转发时补上该头。
 *
 * 用法：
 *   OPENCODE_API_KEY=oc_sk_... node tools/opencode-go-proxy.js
 *
 * OpenDesign 里填：
 *   Base URL: http://127.0.0.1:8791/v1
 *   API Key:  同一个 oc_sk_...
 *
 * 也可以不传 OPENCODE_API_KEY，脚本会尝试读取本项目的 .data/config.json。
 */
import http from 'node:http';
import https from 'node:https';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8791);
const UPSTREAM = 'https://opencode.ai/inference/go';
const SESSION =
  process.env.OPENCODE_SESSION ||
  `ses_opendesign_${randomUUID().replace(/-/g, '').slice(0, 24)}`;

function loadKey() {
  if (process.env.OPENCODE_API_KEY) return process.env.OPENCODE_API_KEY;
  try {
    const file = fileURLToPath(new URL('../.data/config.json', import.meta.url));
    const cfg = JSON.parse(readFileSync(file, 'utf8'));
    return cfg.apiKey || '';
  } catch {
    return '';
  }
}

const API_KEY = loadKey();
if (!API_KEY) {
  console.error('缺少 key：设置 OPENCODE_API_KEY，或先在本项目配置好模型 key。');
  process.exit(1);
}

function upstreamPath(pathname) {
  // OpenDesign 通常以 /v1 结尾拼接；按目标协议映射到 Go 的不同 wire path。
  if (pathname === '/v1/models' || pathname === '/models') return '/v1/models';
  if (pathname.startsWith('/v1/messages')) return pathname.replace('/v1', '/anthropic/v1');
  if (pathname.startsWith('/v1/responses')) return pathname.replace('/v1', '/openai/v1');
  if (pathname.startsWith('/v1/chat/completions')) {
    return pathname.replace('/v1', '/openai/v1');
  }
  if (pathname.startsWith('/v1/')) return pathname.replace('/v1', '/openai/v1');
  return `/openai${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const target = new URL(UPSTREAM + upstreamPath(req.url.split('?')[0]));
    target.search = new URL(req.url, 'http://localhost').search;

    const headers = { ...req.headers };
    delete headers.host;
    delete headers.connection;
    delete headers['content-length'];
    delete headers['accept-encoding'];
    headers.authorization = `Bearer ${API_KEY}`;
    headers['x-opencode-session'] = req.headers['x-opencode-session'] || SESSION;
    headers['user-agent'] = 'opendesign-go-proxy/1.0';
    if (body.length) headers['content-length'] = String(body.length);

    const upstream = https.request(
      target,
      { method: req.method, headers },
      (up) => {
        res.writeHead(up.statusCode || 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', (err) => {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: `上游请求失败：${err.message}` }));
    });
    if (body.length) upstream.write(body);
    upstream.end();
    console.log(`${req.method} ${req.url} -> ${target.pathname} ${res.statusCode || ''}`);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`OpenCode Go 代理：http://127.0.0.1:${PORT}/v1`);
  console.log(`session: ${SESSION}`);
});
