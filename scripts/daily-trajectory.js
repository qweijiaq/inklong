#!/usr/bin/env node
/**
 * 每日人生轨迹自动任务：挑一个还没做过的名人 → 生成轨迹 → 发布七牛 → 登记 folio。
 *
 *   node scripts/daily-trajectory.js            # 正常执行
 *   node scripts/daily-trajectory.js --dry-run  # 只看会选哪个主题，不生成
 *   node scripts/daily-trajectory.js --topic=辛弃疾
 *
 * 依赖工作台服务在跑（默认 http://127.0.0.1:8789），走的是同一套 API，
 * 所以配置、密钥、标签规则都与手动发布完全一致。日志写到 .data/daily-trajectory.log。
 */
import { appendFile, mkdir, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPIC_POOL, THEMES } from '../content/trajectory-topics.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.data');
const jobsDir = path.join(dataDir, 'jobs');
const logFile = path.join(dataDir, 'daily-trajectory.log');
const BASE = process.env.WORKBENCH_URL || 'http://127.0.0.1:8789';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const forcedTopic = (args.find((a) => a.startsWith('--topic=')) || '').split('=')[1];

async function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  await mkdir(dataDir, { recursive: true }).catch(() => {});
  await appendFile(logFile, `${line}\n`).catch(() => {});
}

async function api(pathname, options) {
  const res = await fetch(BASE + pathname, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** 已做过的人名集合：扫本地 jobs 的标题与主题。 */
async function doneNames() {
  const done = new Set();
  let files = [];
  try {
    files = (await readdir(jobsDir)).filter((f) => f.endsWith('.json'));
  } catch {
    return done;
  }
  for (const f of files) {
    try {
      const raw = await readFile(path.join(jobsDir, f), 'utf8');
      const j = JSON.parse(raw);
      if (j.output !== 'trajectory' || j.status !== 'done') continue;
      const hay = `${j.topic || ''} ${j.title || ''} ${j.trajectory?.title || ''}`;
      for (const t of TOPIC_POOL) {
        if (hay.includes(t.name)) done.add(t.name);
      }
    } catch {
      /* 跳过坏文件 */
    }
  }
  return done;
}

function pickTopic(done) {
  if (forcedTopic) {
    return TOPIC_POOL.find((t) => t.topic.includes(forcedTopic) || t.name.includes(forcedTopic))
      || { name: forcedTopic, topic: forcedTopic, angle: '' };
  }
  // 按池子顺序取第一个没做过的；都做完了就从头循环（允许重做，但会换主题色）。
  const next = TOPIC_POOL.find((t) => !done.has(t.name));
  if (next) return next;
  return TOPIC_POOL[Math.floor(Math.random() * TOPIC_POOL.length)];
}

async function waitJob(id, { timeoutMs = 45 * 60 * 1000 } = {}) {
  const started = Date.now();
  let lastStage = '';
  for (;;) {
    const job = await api(`/api/job/${id}`);
    if (job.stage !== lastStage) {
      lastStage = job.stage;
      const p = job.progress?.total ? ` ${job.progress.done}/${job.progress.total}` : '';
      await log(`  [${job.status}] ${job.stage}${p}`);
    }
    if (job.status === 'done') return job;
    if (job.status === 'error') throw new Error(job.error || '生成失败');
    if (job.status === 'brief') return job; // 调研完还没转轨迹，由调用方继续
    if (Date.now() - started > timeoutMs) throw new Error('生成超时（45 分钟）');
    await new Promise((r) => setTimeout(r, 3000));
  }
}

async function main() {
  await log('—— 每日人生轨迹开始 ——');
  const health = await api('/api/health').catch((e) => {
    throw new Error(`工作台服务不可用（${BASE}）：${e.message}`);
  });
  await log(`工作台在线：jobs=${health.jobs} version=${health.version}`);

  const done = await doneNames();
  await log(`已做过 ${done.size} 位；主题池共 ${TOPIC_POOL.length} 位`);

  const topic = pickTopic(done);
  const theme = THEMES[done.size % THEMES.length];
  await log(`选中：${topic.name}（theme=${theme}）${topic.angle ? `\n  角度：${topic.angle}` : ''}`);

  if (dryRun) {
    await log('--dry-run，不生成。');
    return;
  }

  // 1) 调研主题 → 得到知识简报
  const created = await api('/api/topic', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      topic: topic.topic,
      angle: topic.angle,
      audience: '有基础',
      sectionCount: 16,
      theme,
      style: 'rich',
    }),
  });
  await log(`已创建调研任务 ${created.jobId}`);

  const briefJob = await waitJob(created.jobId);
  if (briefJob.status === 'error') throw new Error(briefJob.error || '调研失败');
  await log(`知识简报完成：${briefJob.brief?.title || topic.name}`);

  // 2) 用简报生成轨迹
  await api(`/api/topic/${created.jobId}/trajectory`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sectionCount: 0, theme }),
  });
  await log('开始规划长图轨迹…');
  const job = await waitJob(created.jobId);
  if (job.status !== 'done') throw new Error(`轨迹未完成：${job.status}`);

  // 3) 补图解（复用已验证的补图端点；模型规划失败会自动走结构兜底）
  try {
    const figs = await api(`/api/job/${created.jobId}/trajectory/figures`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'append' }),
    });
    await log(`图解：+${figs.added} 张（${figs.source}），共 ${figs.total} 张`);
  } catch (e) {
    await log(`图解补配跳过：${e.message}`);
  }

  // 4) 发布七牛 + 登记 folio（同一接口，标签由服务端按人物档案生成）
  const pub = await api(`/api/job/${created.jobId}/publish/qiniu`, { method: 'POST' });
  await log(`已发布：${pub.url}`);
  await log(`folio：${JSON.stringify(pub.folio)}`);
  await log(`—— 完成：${topic.name} ——`);
}

main().catch(async (err) => {
  await log(`失败：${err.message}`);
  process.exitCode = 1;
});
