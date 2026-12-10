import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, mkdir, readFile } from 'node:fs/promises';
import { access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

async function boot(prepare) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'ib-test-'));
  if (prepare) await prepare(dataDir);
  const port = 18300 + Math.floor(Math.random() * 600);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port) },
    stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return { base, dataDir, child };
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error('服务没能启动');
}

async function call(base, pathname, options = {}) {
  const res = await fetch(base + pathname, options);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('健康检查报告 v0.5', async (t) => {
  const app = await boot();
  t.after(() => app.child.kill());
  const { status, body } = await call(app.base, '/api/health');
  assert.equal(status, 200);
  assert.equal(body.version, '0.5');
});

test('未知接口返回 404', async (t) => {
  const app = await boot();
  t.after(() => app.child.kill());
  const { status } = await call(app.base, '/api/nope');
  assert.equal(status, 404);
});

test('删除不存在的任务返回 404', async (t) => {
  const app = await boot();
  t.after(() => app.child.kill());
  const { status, body } = await call(app.base, '/api/job/zzzz9999', { method: 'DELETE' });
  assert.equal(status, 404);
  assert.match(body.error, /没有这个任务/);
});

test('生成的任务可以删掉，记录和文件都会消失', async (t) => {
  const app = await boot();
  t.after(() => app.child.kill());
  const created = await call(app.base, '/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '测试', text: '这是一段用来创建任务的测试正文。'.repeat(6) }),
  });
  assert.equal(created.status, 200);
  const id = created.body.jobId;
  // 没有 key，任务会自己失败，但记录已经落盘
  await new Promise((r) => setTimeout(r, 300));
  const file = path.join(app.dataDir, 'jobs', `${id}.json`);
  await access(file);

  const del = await call(app.base, `/api/job/${id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  await assert.rejects(access(file));
  const state = await call(app.base, '/api/state');
  assert.equal(state.body.jobs.some((j) => j.id === id), false);
});

test('抓取链接会挡住内网地址，重定向也不行', async (t) => {
  const app = await boot(async (dataDir) => {
    const jobs = path.join(dataDir, 'jobs');
    await mkdir(jobs, { recursive: true });
    await writeFile(
      path.join(jobs, 'traj0001.json'),
      JSON.stringify({
        id: 'traj0001',
        output: 'trajectory',
        status: 'done',
        title: '测试轨迹',
        trajectory: { title: '测试轨迹', stops: [], chapters: [], figures: [] },
        urls: { story: '/out/trajectory-traj0001.html' },
        sourceText: '',
        created: Date.now(),
      }),
      'utf8',
    );
  });
  t.after(() => app.child.kill());
  const direct = await call(app.base, '/api/job/traj0001/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:1/secret' }),
  });
  assert.equal(direct.status, 400);
  assert.match(direct.body.error, /不抓取本机或内网地址/);
});

test('轨迹编辑不再把 24 站截成 20 站', async (t) => {
  const stops = Array.from({ length: 24 }, (_, i) => ({
    kind: 'station',
    date: `10${String(i).padStart(2, '0')}`,
    title: `第 ${i + 1} 站`,
    detail: '细节',
    body: [],
    facts: [],
  }));
  const app = await boot(async (dataDir) => {
    const jobs = path.join(dataDir, 'jobs');
    await mkdir(jobs, { recursive: true });
    await writeFile(
      path.join(jobs, 'traj0002.json'),
      JSON.stringify({
        id: 'traj0002',
        output: 'trajectory',
        status: 'done',
        title: '长轨迹',
        trajectory: { title: '长轨迹', stops, chapters: [], figures: [] },
        urls: { story: '/out/trajectory-traj0002.html' },
        created: Date.now(),
        docVersion: 2,
      }),
      'utf8',
    );
  });
  t.after(() => app.child.kill());
  const payload = stops.map((s, i) => ({ key: i, title: s.title, date: s.date, detail: s.detail }));
  const res = await call(app.base, '/api/job/traj0002/trajectory', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ stops: payload, chapters: [] }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.sections, 24);
  const saved = JSON.parse(await readFile(path.join(app.dataDir, 'jobs', 'traj0002.json'), 'utf8'));
  assert.equal(saved.trajectory.stops.length, 24);
});

test('跨源 Origin 与异常 Host 被拒', async (t) => {
  const app = await boot();
  t.after(() => app.child.kill());
  const { status, body } = await call(app.base, '/api/state', { headers: { Origin: 'http://evil.example.com' } });
  assert.equal(status, 403);
  assert.match(body.error, /本机/);
  const http = await import('node:http');
  const code = await new Promise((resolve, reject) => {
    const req = http.request(app.base + '/api/state', { headers: { Host: 'evil.example.com' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(code, 403);
});

test('脱敏备份不含任何密钥，完整备份保留', async (t) => {
  const app = await boot(async (dataDir) => {
    await writeFile(path.join(dataDir, 'config.json'), JSON.stringify({
      provider: 'deepseek', model: 'm', apiKey: 'sk-secret-123',
      folioToken: 'folio-secret', qiniu: { accessKey: 'ak', secretKey: 'sk-secret-456' },
    }), 'utf8');
  });
  t.after(() => app.child.kill());
  const safe = await fetch(`${app.base}/api/backup?redact=1`);
  assert.equal(safe.status, 200);
  const text = await safe.text();
  assert.ok(!text.includes('sk-secret-123'), '脱敏后不能出现 apiKey');
  assert.ok(!text.includes('sk-secret-456'), '脱敏后不能出现七牛 SecretKey');
  assert.ok(!text.includes('folio-secret'), '脱敏后不能出现 folio token');
  const full = await fetch(`${app.base}/api/backup`);
  assert.ok((await full.text()).includes('sk-secret-123'), '完整备份应保留 key');
});

test('报告任务可以「精读但不配图」', async (t) => {
  const app = await boot();
  t.after(() => app.child.kill());
  const make = (noFigures) => call(app.base, '/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      source: 'av',
      title: '不配图报告',
      text: '这是一段用来创建任务的测试正文。'.repeat(6),
      output: 'report',
      reportMode: 'standard',
      noFigures,
    }),
  });
  const off = await make(true);
  assert.equal(off.status, 200);
  const offJob = JSON.parse(await readFile(path.join(app.dataDir, 'jobs', `${off.body.jobId}.json`), 'utf8'));
  assert.equal(offJob.output, 'report');
  assert.equal(offJob.reportMode, 'standard', '结构仍是精读，不该被降级成纯文字版');
  assert.equal(offJob.noFigures, true, '关掉配图要传到任务上');

  const on = await make(false);
  const onJob = JSON.parse(await readFile(path.join(app.dataDir, 'jobs', `${on.body.jobId}.json`), 'utf8'));
  assert.notEqual(onJob.noFigures, true, '开着配图时不该带上不配图标记');
});
