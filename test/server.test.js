import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, mkdir, readFile, readdir } from 'node:fs/promises';
import { access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

async function boot(prepare) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'ib-test-'));
  const outDir = await mkdtemp(path.join(tmpdir(), 'ib-out-'));
  if (prepare) await prepare(dataDir);
  const port = 18300 + Math.floor(Math.random() * 600);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, DATA_DIR: dataDir, OUT_DIR: outDir, PORT: String(port) },
    stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return { base, dataDir, outDir, child };
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error('服务没能启动');
}

// 生成类接口现在会先校验密钥，测试用假 key 过前置检查
async function seedKey(dataDir) {
  await writeFile(
    path.join(dataDir, 'config.json'),
    JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', apiKey: 'test-key-not-real' }),
    'utf8',
  );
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
  const app = await boot(seedKey);
  t.after(() => app.child.kill());
  const created = await call(app.base, '/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '测试', text: '这是一段用来创建任务的测试正文。'.repeat(6) }),
  });
  assert.equal(created.status, 200);
  const id = created.body.jobId;
  // 假 key 会让任务真的跑起来，先取消再等它落回非运行态
  await call(app.base, `/api/job/${id}/cancel`, { method: 'POST' });
  for (let i = 0; i < 50; i += 1) {
    const st = await call(app.base, '/api/state');
    const job = st.body.jobs.find((j) => j.id === id);
    if (job && job.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 100));
  }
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
  const app = await boot(seedKey);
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

// —— 报告类作品的生命周期（BOOK-04）——
const REPORT_ID = 'rpt0001';

function reportJobFixture(id, title = '测试报告') {
  return {
    id,
    status: 'done',
    output: 'report',
    reportMode: 'standard',
    title,
    docVersion: 0,
    created: Date.now(),
    log: [],
    understanding: { argument: { claim: '一句主张', steps: ['第一步'] } },
    script: {
      blocks: [
        { title: '第一节', claim: '主张一', prose: ['正文一。', '正文二。'], definition: '要点一', recap: '记住一' },
        { title: '第二节', claim: '主张二', prose: ['正文三。'], definition: '要点二', recap: '记住二' },
      ],
    },
    figures: [null, null],
    urls: { doc: `/out/report-${id}.html`, report: `/out/report-${id}.html` },
  };
}

async function bootReport(t, job = reportJobFixture(REPORT_ID)) {
  const app = await boot(async (dataDir) => {
    await mkdir(path.join(dataDir, 'jobs'), { recursive: true });
    await writeFile(path.join(dataDir, 'jobs', `${job.id}.json`), JSON.stringify(job), 'utf8');
  });
  t.after(() => app.child.kill());
  return app;
}

test('报告导出网页包返回 ZIP，且产物里没有本地编辑控件', async (t) => {
  const app = await bootReport(t);
  const res = await fetch(`${app.base}/api/export`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: REPORT_ID }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/zip/);
  const buf = Buffer.from(await res.arrayBuffer());
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files);
  assert.ok(names.includes(`report-${REPORT_ID}.html`), `zip 里应有报告：${names.join(',')}`);
  assert.ok(names.includes('report.css'));
  assert.ok(names.includes('LXGWWenKai-subset.woff2'));
  const html = await zip.file(`report-${REPORT_ID}.html`).async('string');
  assert.ok(!html.includes('rp-editbar'), '离线包不该带本地编辑条');
  assert.ok(!html.includes('data-job='), '离线包不该带任务 id');
  assert.ok(!html.includes('/api/job/'), '离线包不该带会 404 的本地接口调用');
});

test('报告撤销后仍是报告版式，不被覆写成长文', async (t) => {
  const app = await bootReport(t);
  const snapDir = path.join(app.dataDir, 'snapshots');
  await mkdir(snapDir, { recursive: true });
  const older = reportJobFixture(REPORT_ID);
  older.script.blocks[0].title = '被改之前的标题';
  await writeFile(
    path.join(snapDir, `2020-01-01T00-00-00-000Z-${REPORT_ID}-edit.json`),
    JSON.stringify({ reason: 'edit', at: 1, job: older }),
    'utf8',
  );
  const r = await call(app.base, `/api/job/${REPORT_ID}/undo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(r.status, 200);
  const html = await readFile(path.join(app.outDir, `report-${REPORT_ID}.html`), 'utf8');
  assert.ok(html.includes('被改之前的标题'), '撤销应回到快照内容');
  assert.ok(html.includes('精读报告'), '仍是报告模板');
  assert.ok(!html.includes('doc-hero'), '没被覆写成长文版式');
  const state = await call(app.base, '/api/state');
  const job = state.body.jobs.find((j) => j.id === REPORT_ID);
  assert.equal(job.urls.report, `/out/report-${REPORT_ID}.html`);
});

test('删除报告任务会清掉报告文件与平铺快照', async (t) => {
  const app = await bootReport(t);
  const snapDir = path.join(app.dataDir, 'snapshots');
  await mkdir(snapDir, { recursive: true });
  const snap = path.join(snapDir, `2020-01-01T00-00-00-000Z-${REPORT_ID}-edit.json`);
  await writeFile(snap, JSON.stringify({ reason: 'edit', at: 1, job: reportJobFixture(REPORT_ID) }), 'utf8');
  await readFile(path.join(app.outDir, `report-${REPORT_ID}.html`)); // 前置：文件确实存在
  const del = await call(app.base, `/api/job/${REPORT_ID}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  await assert.rejects(readFile(path.join(app.outDir, `report-${REPORT_ID}.html`)));
  const left = await readdir(snapDir).catch(() => []);
  assert.deepEqual(left.filter((f) => f.includes(`-${REPORT_ID}-`)), [], '快照文件应一并删除');
});

test('报告换图后返回可打开的链接而不是 undefined', async (t) => {
  const app = await bootReport(t);
  const r = await call(app.base, `/api/job/${REPORT_ID}/figures/0/select`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ figure: { type: 'metaphor', title: '换图测试', svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' } }),
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.url, `/out/report-${REPORT_ID}.html`);
});

test('未配置密钥时不产生任务，返回 NO_API_KEY', async (t) => {
  const app = await boot();
  t.after(() => app.child.kill());
  const before = await call(app.base, '/api/state');
  const gen = await call(app.base, '/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '不该被创建', text: '这是一段足够长的测试正文，用来验证前置校验。'.repeat(4) }),
  });
  assert.equal(gen.status, 400);
  assert.equal(gen.body.code, 'NO_API_KEY');
  const topic = await call(app.base, '/api/topic', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ topic: '测试主题' }),
  });
  assert.equal(topic.status, 400);
  assert.equal(topic.body.code, 'NO_API_KEY');
  const after = await call(app.base, '/api/state');
  assert.equal(after.body.jobs.length, before.body.jobs.length, '被拦下时不应该留下脏任务');
});
