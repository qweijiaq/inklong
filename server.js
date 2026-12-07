#!/usr/bin/env node
import http from 'node:http';
import { readFile, writeFile, stat, mkdir, readdir, rename, copyFile, rm, open } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { PROVIDERS, findProvider } from './src/models.js';
import { loadConfig, saveConfig, resolveModelConfig, publicConfig, dataDir, configFile } from './src/config.js';
import { createModel, ping } from './src/llm.js';
import { comprehend, writeScript, planFigure, critiqueFigure, reviewBook, verifyClaims, buildGlossary, mergeGlossary, researchTopic, planTopicOutline, planTrajectory, verifyTrajectory, reviewFigureVisual, planSceneMetaphor, REPORT_DETAIL_GUIDE } from './src/pipeline/stages.js';
import { generateImage } from './src/imagegen.js';
import { composeScene } from './src/scene-compose.js';
import { buildMarkdownBundle } from './src/markdown.js';
import { buildFolioLayoutBundle } from './src/folio-layout.js';
import { rasterizeSvg } from './src/raster.js';
import { renderXhsZip, renderXhsHtmlZip } from './src/xhs.js';
import { coverSvg } from './src/cover.js';
import { publishBookToFolio, publishLayoutToFolio } from './src/folio-publish.js';
import { pdfToText, epubToText, splitChapters } from './src/ingest.js';
import JSZip from 'jszip';
import { composeDocument } from './src/pipeline/document.js';
import { renderWebDoc } from './src/webdoc.js';
import { renderReport } from './src/report.js';
import { extractKeyInfo, missingEntities, missingViewpoints } from './src/pipeline/coverage.js';
import { avToTranscript } from './src/av.js';
import { renderTrajectory } from './src/trajectory.js';
import { checkTrajectory } from './src/trajectory-check.js';
import { renderTrajectoryOg } from './src/og.js';
import { testQiniu, publishTrajectory, publishWebdoc, normalizeQiniu, qiniuReady } from './src/qiniu.js';
import { registerFolioWork, workSummaryOf } from './src/folio-work.js';
import { hydrateInfographic } from './src/figures/infographic.js';
import { sanitizeFigure, sanitizeJobVisuals } from './src/sanitize.js';
import { send, readJSON, safeJoin, serveFile, blockedRequest, sendZipBuffer, sendZip, sendStaticZip } from './src/server/http.js';
import { decodeEntities, isPrivateIp, isPrivateHost, assertPublicHost, safeFetch, fetchUrlText } from './src/server/security.js';
import { lintFigure, autoFixFigure, figureQualityIssues, figureVarietyWarnings } from './src/pipeline/validate.js';
import { renderFigure } from './src/figures/index.js';
import { checkOcclusion, relaxFigure } from './src/layout.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const outDir = process.env.OUT_DIR ? path.resolve(process.env.OUT_DIR) : path.join(root, 'out');
const webDir = path.join(root, 'web');
const jobsDir = path.join(dataDir, 'jobs');
const cacheDir = path.join(dataDir, 'cache');
const backupsDir = path.join(dataDir, 'backups');
const snapshotsDir = path.join(dataDir, 'snapshots');
const booksDir = path.join(dataDir, 'books');
const bookStore = new Map();
const runningBooks = new Set();
const runningJobs = new Set();
const MAX_CHAPTER_CHARS = 60000;
const DOC_VERSION = 7; // v7: 事实核查结果落成品（节内待核实标记 + 文末区块）
// 改动 src/pipeline/prompts.js 时手动 +1，避免旧缓存把新提示词顶掉。
const PROMPT_VERSION = 'p9';
const MAX_SECTIONS = 20;
const MAX_STOPS = 30;
const MAX_RUNNING_JOBS = 2;
const PORT = Number(process.env.PORT || 8789);

const jobs = new Map();
const startedAt = Date.now();
const jobAborts = new Map();
const modelsCache = new Map();
// 单次 runJob 内的场景生图缓存（节 index → 图字段），避免重画时重复生图；不进磁盘。
const sceneImageCaches = new Map();
function getSceneCache(jobId) {
  if (!sceneImageCaches.has(jobId)) sceneImageCaches.set(jobId, {});
  return sceneImageCaches.get(jobId);
}

function tooManyRunning(res) {
  if (runningJobs.size < MAX_RUNNING_JOBS) return false;
  send(res, 429, {
    error: `已经有 ${runningJobs.size} 个任务在跑，等其中一篇结束再开新的，免得一起撞上模型限流`,
  });
  return true;
}

/** 已占坑的任务真正启动：绑定取消信号，兜住一切 rejection。 */
function spawnClaimed(job, run) {
  const abort = new AbortController();
  jobAborts.set(job.id, abort);
  Promise.resolve()
    .then(() => run(job, abort.signal))
    .catch((err) => {
      console.error(`任务 ${job.id} 后台异常：`, err);
      job.status = 'error';
      job.error = err.message;
      job.stage = '失败';
      saveJob(job).catch(() => {});
    })
    .finally(() => jobAborts.delete(job.id));
}

/** 检查 + 同步占位 + 绑定取消 + 兜住一切 rejection。占不到坑位返回 false。 */
function spawnJob(job, run) {
  if (runningJobs.has(job.id) || runningJobs.size >= MAX_RUNNING_JOBS) return false;
  runningJobs.add(job.id);
  spawnClaimed(job, run);
  return true;
}

const books = [
  { id: 'chapter01', name: '经济学原理 · 第一章（通勤版）', file: 'chapter01.html' },
  { id: 'chapter01-study', name: '经济学原理 · 第一章（学习版）', file: 'chapter01-study.html' },
];

function hashKey(...parts) {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 24);
}

function cacheScope(cfg) {
  return `${cfg.provider || ''}|${cfg.baseUrl || ''}|${cfg.model || ''}|render-v3|${PROMPT_VERSION}`;
}

async function cached(key, producer, valid = () => true) {
  const file = path.join(cacheDir, `${key}.json`);
  try {
    const value = JSON.parse(await readFile(file, 'utf8'));
    if (valid(value)) return value;
  } catch {
    /* 没有缓存，或缓存已失效 */
  }
  const value = await producer();
  if (valid(value)) {
    await mkdir(cacheDir, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(value), 'utf8');
    await rename(tmp, file);
  }
  return value;
}

async function saveJob(job) {
  if (job.deleted) return; // 已删除的任务不能再被后台收尾写回来
  await mkdir(jobsDir, { recursive: true });
  const file = path.join(jobsDir, `${job.id}.json`);
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await writeFile(tmp, JSON.stringify(job), 'utf8');
  await rename(tmp, file);
}

async function backupData() {
  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, '-')
    .slice(0, 19);
  const dir = path.join(backupsDir, stamp);
  try {
    await mkdir(dir, { recursive: true });
    try {
      await copyFile(configFile, path.join(dir, 'config.json'));
    } catch {
      /* 还没有配置 */
    }
    try {
      const files = await readdir(jobsDir);
      const target = path.join(dir, 'jobs');
      await mkdir(target, { recursive: true });
      for (const f of files.filter((f) => f.endsWith('.json'))) {
        await copyFile(path.join(jobsDir, f), path.join(target, f));
      }
    } catch {
      /* 还没有任务 */
    }
    try {
      const files = await readdir(booksDir);
      const target = path.join(dir, 'books');
      await mkdir(target, { recursive: true });
      for (const f of files.filter((f) => f.endsWith('.json'))) {
        await copyFile(path.join(booksDir, f), path.join(target, f));
      }
    } catch {
      /* 还没有整书 */
    }
    const all = (await readdir(backupsDir)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - 10))) {
      await rm(path.join(backupsDir, old), { recursive: true, force: true });
    }
  } catch {
    /* 备份失败不影响启动 */
  }
}

async function loadJobs() {
  try {
    const files = await readdir(jobsDir);
    for (const file of files.filter((f) => f.endsWith('.json'))) {
      try {
        const job = JSON.parse(await readFile(path.join(jobsDir, file), 'utf8'));
        if (!job?.id) continue;
        if (job.script && job.approved === undefined) job.approved = true;
        if (job.status === 'running') {
          job.status = 'error';
          job.error = '服务重启，任务中断';
          job.log = [...(job.log || []), '服务重启，任务中断，可点「从断点继续」'];
          await saveJob(job);
        }
        if (sanitizeJobVisuals(job)) await saveJob(job); // 旧任务里的未净化 SVG 一次性洗掉
        jobs.set(job.id, job);
      } catch {
        /* 跳过坏文件 */
      }
    }
  } catch {
    /* 还没有任务 */
  }
}

async function ensureAssets() {
  await mkdir(outDir, { recursive: true });
  await copyFile(path.join(root, 'src', 'webdoc.css'), path.join(outDir, 'webdoc.css')).catch(() => {});
  await copyFile(path.join(root, 'src', 'trajectory.css'), path.join(outDir, 'trajectory.css')).catch(() => {});
  await copyFile(path.join(root, 'src', 'print.css'), path.join(outDir, 'print.css')).catch(() => {});
  await copyFile(path.join(root, 'src', 'report.css'), path.join(outDir, 'report.css')).catch(() => {});
  await copyFile(path.join(root, 'src', 'fonts', 'LXGWWenKai-subset.woff2'), path.join(outDir, 'LXGWWenKai-subset.woff2')).catch(() => {});
}

/** 18MB 完整 TTF 只有 OG 图要用，按需拷进 out/，不再每次启动都复制。 */
async function ttfFontPath() {
  const fontOut = path.join(outDir, 'LXGWWenKai-Regular.ttf');
  try {
    await stat(fontOut);
  } catch {
    await mkdir(outDir, { recursive: true });
    await copyFile(path.join(root, 'src', 'fonts', 'LXGWWenKai-Regular.ttf'), fontOut).catch(() => {});
  }
  return fontOut;
}

/** 导出端点共用：按 bookId 或 jobId 解析出 { book, chapters, name }。 */
function resolveBookChapters(body) {
  const bookId = String(body.bookId || '').replace(/[^a-z0-9]/g, '');
  const jobId = String(body.jobId || '').replace(/[^a-z0-9]/g, '');
  if (bookId) {
    const book = bookStore.get(bookId);
    if (!book) return { error: '没有这个合集', code: 404 };
    const chapters = book.chapters
      .map((ch) => ({ title: ch.title, job: jobs.get(ch.jobId) }))
      .filter((ch) => ch.job && ch.job.status === 'done');
    return { book, chapters, name: bookId };
  }
  if (jobId) {
    const job = jobs.get(jobId);
    if (!job || job.status !== 'done') return { error: '这一篇还没生成好', code: 404 };
    return { book: { title: job.title, summary: '', created: job.created }, chapters: [{ title: job.title, job }], name: jobId };
  }
  return { error: '缺少 bookId 或 jobId', code: 400 };
}

async function snapshotJob(job, reason = 'edit') {
  await mkdir(snapshotsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(snapshotsDir, `${stamp}-${job.id}-${reason}.json`);
  await writeFile(file, JSON.stringify({ reason, at: Date.now(), job }), 'utf8');
  const files = (await readdir(snapshotsDir))
    .filter((f) => f.endsWith('.json') && f.includes(`-${job.id}-`))
    .sort()
    .reverse();
  for (const old of files.slice(10)) {
    await rm(path.join(snapshotsDir, old), { force: true }).catch(() => {});
  }
}

async function listJobSnapshots(jobId) {
  const files = (await readdir(snapshotsDir).catch(() => []))
    .filter((f) => f.endsWith('.json') && f.includes(`-${jobId}-`))
    .sort()
    .reverse()
    .slice(0, 10);
  const items = [];
  for (const file of files) {
    try {
      const data = JSON.parse(await readFile(path.join(snapshotsDir, file), 'utf8'));
      items.push({ file, reason: data.reason || '', at: data.at || 0 });
    } catch {
      /* skip */
    }
  }
  return items;
}

async function restoreLatestJobSnapshot(jobId, file = '') {
  const files = (await readdir(snapshotsDir).catch(() => []))
    .filter((f) => f.endsWith('.json') && f.includes(`-${jobId}-`))
    .sort()
    .reverse();
  if (files.length === 0) throw new Error('没有可撤销的操作');
  const target = file && files.includes(file) ? file : files[0];
  const data = JSON.parse(await readFile(path.join(snapshotsDir, target), 'utf8'));
  const job = data.job || data;
  if (!job?.id || job.id !== jobId) throw new Error('快照损坏');
  jobs.set(job.id, job);
  await saveJob(job);
  return { job, reason: data.reason || '', at: data.at || 0 };
}

async function writeJobOutput(job) {
  if (!job?.script) return;
  const doc = composeDocument({
    title: job.title,
    understanding: job.understanding,
    script: job.script,
    figures: job.figures,
    depth: '学习',
    model: job.config?.model || '',
    brief: job.brief,
  });
  const url = `/out/generated-${job.id}-study.html`;
  await writeFile(
    path.join(outDir, `generated-${job.id}-study.html`),
    renderWebDoc(doc, { title: job.title, description: doc.dek }),
    'utf8',
  );
  job.urls = { doc: url, study: url };
  job.sections = doc.sections.length;
  job.reading = { minutes: doc.meta.readMinutes };
  job.docVersion = DOC_VERSION;
  job.warnings = [...new Set(doc.warnings)];
  await saveJob(job);
}

async function saveBook(book) {
  await mkdir(booksDir, { recursive: true });
  const file = path.join(booksDir, `${book.id}.json`);
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await writeFile(tmp, JSON.stringify(book), 'utf8');
  await rename(tmp, file);
}

async function loadBooks() {
  try {
    const files = await readdir(booksDir);
    for (const f of files.filter((x) => x.endsWith('.json'))) {
      try {
        const b = JSON.parse(await readFile(path.join(booksDir, f), 'utf8'));
        if (b?.id) {
          if (b.status === 'running') {
            b.status = 'error';
            b.error = '服务重启，生成长文中断';
            b.log = [...(b.log || []), '服务重启，生成长文中断，可点「继续」从断点恢复'];
            await saveBook(b);
          }
          bookStore.set(b.id, b);
        }
      } catch {
        /* skip */
      }
    }
  } catch {
    /* none */
  }
}


async function assembleBook(book, cfg) {
  const sections = [];
  const claims = [];
  const warnings = [];
  book.stats = { calls: 0, http: 0, input: 0, output: 0 };
  let closing = null;

  for (let i = 0; i < book.chapters.length; i += 1) {
    const ch = book.chapters[i];
    const job = jobs.get(ch.jobId);
    if (!job || job.status !== 'done') continue;
    const doc = composeDocument({
      title: job.title,
      understanding: job.understanding,
      script: job.script,
      figures: job.figures,
      depth: '学习',
      model: cfg?.model || '',
      brief: job.brief,
    });
    sections.push({
      type: 'chapter',
      id: `chapter-${i + 1}`,
      kicker: `第 ${i + 1} 篇`,
      title: job.title,
      claim: job.understanding?.argument?.claim || '',
    });
    sections.push(...doc.sections.map((s) => ({ ...s, id: `c${i + 1}-${s.id}` })));
    warnings.push(...(doc.warnings || []));
    closing = doc.closing || closing;

    if (job.stats) {
      book.stats.calls += job.stats.calls || 0;
      book.stats.http += job.stats.http || 0;
      book.stats.input += job.stats.input || 0;
      book.stats.output += job.stats.output || 0;
    }
    if (job.script?.blocks) {
      for (const b of job.script.blocks) {
        claims.push({ chapter: job.title, text: `${b.title || ''}｜${b.claim || ''}` });
      }
    }
  }

  // 跨篇重复检测（归一化后完全一致）
  const norm = (t) => String(t).replace(/[\s，。、；：！？…—-]/g, '');
  const seen = new Map();
  const duplicates = [];
  for (const c of claims) {
    const key = norm(c.text);
    if (!key) continue;
    if (seen.has(key) && seen.get(key).chapter !== c.chapter) {
      duplicates.push({ a: seen.get(key).chapter, b: c.chapter, text: c.text });
    } else if (!seen.has(key)) {
      seen.set(key, c);
    }
  }
  book.duplicates = duplicates;

  const firstClaim = jobs.get(book.chapters[0]?.jobId)?.understanding?.argument?.claim || '';
  const doc = {
    title: book.title,
    dek: book.summary || firstClaim,
    summary: book.summary || firstClaim,
    sections,
    closing: closing || {
      type: 'closing',
      title: '读完这一组',
      lead: book.summary || firstClaim,
      figure: null,
      remember: '把几篇放在一起看，找出共同的主线。',
    },
    sources: [],
    uncertain: [],
    warnings: [...new Set(warnings)],
    meta: {
      sections: sections.length,
      readMinutes: Math.max(4, Math.round(sections.reduce((n, s) => n + (s.prose || []).join('').length + (s.definition || '').length, 0) / 350)),
      model: cfg?.model || '',
      date: new Date().toISOString().slice(0, 10),
      depth: '合集',
    },
  };
  const url = `/out/book-${book.id}.html`;
  await writeFile(path.join(outDir, `book-${book.id}.html`), renderWebDoc(doc, {
    title: book.title,
    description: doc.dek,
  }), 'utf8');
  book.sections = sections.length;
  book.reading = { minutes: doc.meta.readMinutes };
  book.url = url;
  book.warnings = doc.warnings;
  book.docVersion = DOC_VERSION;
  await saveBook(book);
  return sections.length;
}

async function runBook(book) {
  if (runningBooks.has(book.id)) return;
  runningBooks.add(book.id);
  const push = (msg) => {
    book.log = book.log || [];
    book.log.push(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${msg}`);
    if (book.log.length > 300) book.log.splice(0, book.log.length - 300);
  };
  book.status = 'running';
  book.error = '';
  book.cancelRequested = false;
  book.stage = '准备';
  try {
    await saveBook(book);
    const cfg = await resolveModelConfig({ sessionId: `ses_book_${book.id}` });
    const model = createModel(cfg);
    let glossary = book.glossary || [];
    const failed = [];

    for (let i = 0; i < book.chapters.length; i += 1) {
      if (book.cancelRequested) throw new Error('已取消');
      const ch = book.chapters[i];
      if (book.chapters[i].status === 'done' && jobs.get(book.chapters[i].jobId)?.status === 'done') continue;
      book.current = i;
      book.stage = `第 ${i + 1}/${book.chapters.length} 篇`;
      push(`第 ${i + 1}/${book.chapters.length} 篇：${ch.title}`);
      await saveBook(book);

      const jobId = `${book.id}c${i}`;
      const job = {
        id: jobId,
        title: ch.title,
        text: ch.text || jobs.get(ch.jobId)?.text || '',
        config: {},
        created: Date.now(),
        figures: [],
        approved: true,
        truncated: Boolean(ch.truncated),
        style: book.style || 'standard',
        glossary,
        bookId: book.id,
        log: [],
      };
      jobs.set(jobId, job);
      await saveJob(job);
      runningJobs.add(jobId);
      const chapterAbort = new AbortController();
      jobAborts.set(jobId, chapterAbort);
      try {
        await runJob(job, chapterAbort.signal);
      } finally {
        jobAborts.delete(jobId);
      }

      if (book.cancelRequested) throw new Error('已取消');

      if (job.status !== 'done') failed.push(ch.title);

      if (job.understanding && job.status === 'done') {
        const fresh = await buildGlossary(model, job.understanding).catch(() => []);
        const before = glossary.length;
        glossary = mergeGlossary(glossary, fresh);
        book.glossary = glossary;
        push(
          before === 0
            ? `术语表：${glossary.length} 个词`
            : `术语表 +${glossary.length - before} 个词（共 ${glossary.length}）`,
        );
        await saveBook(book);
      }

      book.chapters[i] = {
        ...ch,
        title: ch.title,
        jobId,
        status: job.status === 'done' ? 'done' : 'error',
      };
      await saveBook(book);
    }

    const pages = await assembleBook(book, cfg);
    if (failed.length > 0) {
      book.status = 'error';
      book.stage = '部分完成';
      book.error = `${failed.length} 篇生成失败：${failed.join('、')}。已完成篇已保留，可点「继续」重试失败篇。`;
      push(book.error);
    } else {
      book.status = 'done';
      book.stage = '完成';
      push(`完成：${book.chapters.length} 篇，${pages} 节`);
    }
    await saveBook(book);
  } catch (err) {
    book.status = 'error';
    book.stage = err.message === '已取消' ? '已取消' : '失败';
    book.error = err.message;
    push(`失败：${err.message}`);
    await saveBook(book);
  } finally {
    runningBooks.delete(book.id);
  }
}

async function listGeneratedFiles() {
  try {
    const files = await readdir(outDir);
    const out = [];
    for (const name of files) {
      const m = name.match(/^generated-(.+)-(study|commute)\.html$/);
      if (!m) continue;
      const [, id, kind] = m;
      let title = id;
      try {
        const fh = await open(path.join(outDir, name), 'r');
        try {
          const buf = Buffer.alloc(4096);
          const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
          const html = buf.subarray(0, bytesRead).toString('utf8');
          title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || id;
        } finally {
          await fh.close();
        }
      } catch {
        /* 读不到就用文件名 */
      }
      out.push({ id, kind, name, title, url: `/out/${name}` });
    }
    return out;
  } catch {
    return [];
  }
}

async function writeJobBook(job) {
  const doc = composeDocument({
    title: job.title,
    understanding: job.understanding,
    script: job.script,
    figures: job.figures,
    depth: '学习',
    model: job.config?.model || '',
    brief: job.brief,
  });
  const url = `/out/generated-${job.id}-study.html`;
  await writeFile(
    path.join(outDir, `generated-${job.id}-study.html`),
    renderWebDoc(doc, { title: job.title, description: doc.dek }),
    'utf8',
  );
  job.urls = { doc: url, study: url };
  job.sections = doc.sections.length;
  job.reading = { minutes: doc.meta.readMinutes };
  job.warnings = [...new Set(doc.warnings)];
  job.docVersion = DOC_VERSION;
  await saveJob(job);
  return doc;
}

function createJobModel(job, cfg, signal) {
  const rawModel = createModel({
    ...cfg,
    onUsage: (u) => {
      job.stats.input += u.input || 0;
      job.stats.output += u.output || 0;
    },
    onAttempt: () => {
      job.stats.http = (job.stats.http || 0) + 1;
    },
  });
  return {
    name: rawModel.name,
    async complete(args) {
      job.stats.calls += 1;
      job.calls = job.stats.calls;
      return rawModel.complete({ ...args, signal: args.signal ?? signal });
    },
  };
}

function pushJobLog(job, msg, limit = 400) {
  job.log = job.log || [];
  job.log.push(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${msg}`);
  if (job.log.length > limit) job.log.splice(0, job.log.length - limit);
}

/**
 * 视觉审稿人：把渲染好的图转 PNG 给多模态模型「看图」，不合格带着原因重画。
 * off=关闭；auto=配了 visionModel 才启用；on=没配 visionModel 就用当前模型赌一把，
 * 调用失败（模型不支持图片等）自动停用，不阻塞画图主流程。
 */
/** 生图尺寸字符串（如 1536x1024 / auto）→ 合成画布像素尺寸。auto 时按 3:2 估。 */
function parseImageSize(size) {
  const m = String(size || '').match(/(\d+)\s*[x*]\s*(\d+)/i);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return { width: 1536, height: 1024 };
}

async function createVisualReviewer(job, cfg, signal) {
  const saved = await loadConfig();
  const mode = ['off', 'auto', 'on'].includes(saved.visualReview) ? saved.visualReview : 'off';
  if (mode === 'off') return null;
  if (mode === 'auto' && !saved.visionModel) return null;
  const vCfg = await resolveModelConfig({
    sessionId: job.config?.sessionId || `ses_${job.id}`,
    ...(saved.visionModel ? { model: saved.visionModel } : {}),
  });
  const model = createJobModel(job, vCfg, signal);
  const fontPath = await ttfFontPath();
  let disabled = false;
  return {
    get active() { return !disabled; },
    async review(block, svg, width, height, figureType, variant) {
      if (disabled) return { ok: true, issues: [] };
      try {
        const png = await rasterizeSvg(svg, width, height, { fontPath });
        if (!png) return { ok: true, issues: [] }; // 没有 Chrome 时静默跳过
        return await reviewFigureVisual(model, block, `data:image/png;base64,${png.toString('base64')}`, figureType, variant);
      } catch (err) {
        disabled = true;
        pushJobLog(job, `视觉审稿停用：${err.message}`);
        return { ok: true, issues: [] };
      }
    },
  };
}

async function runTopicResearch(job, signal) {
  try {
    job.status = 'running';
    job.error = null;
    job.stage = '调研主题';
    job.stats = job.stats || { calls: 0, http: 0, input: 0, output: 0 };
    job.log = job.log || [];
    pushJobLog(job, `开始调研：${job.topic}`);
    await saveJob(job);
    const cfg = await resolveModelConfig({ sessionId: `ses_${job.id}` });
    if (!cfg.apiKey && cfg.provider !== 'ollama') throw new Error('还没有填 API key');
    const model = createJobModel(job, cfg, signal);
    const brief = await researchTopic(model, {
      topic: job.topic,
      audience: job.audience,
      angle: job.angle,
      sourceText: job.sourceText,
      style: job.style,
    });
    if (job.cancelRequested) throw new Error('已取消');
    job.brief = brief;
    job.title = brief.title || job.topic;
    job.status = 'brief';
    job.stage = '资料待确认';
    pushJobLog(job, `知识简报完成：${brief.concepts.length} 个概念、${brief.events.length} 个事件、${brief.relations.length} 条关系`);
    await saveJob(job);
  } catch (err) {
    job.status = 'error';
    job.error = err.message;
    job.stage = err.message === '已取消' ? '已取消' : '调研失败';
    pushJobLog(job, `失败：${err.message}`);
    await saveJob(job);
  } finally {
    runningJobs.delete(job.id);
  }
}

async function runTopicOutline(job, { note = '', sectionCount = 0 } = {}, signal) {
  try {
    if (!job.brief) throw new Error('还没有知识简报');
    job.status = 'running';
    job.error = null;
    job.stage = '规划视觉提纲';
    job.stats = job.stats || { calls: 0, http: 0, input: 0, output: 0 };
    pushJobLog(job, `开始规划 ${Number(sectionCount) || job.sectionCount || 8} 节视觉提纲`);
    await saveJob(job);
    const cfg = await resolveModelConfig({ sessionId: `ses_${job.id}` });
    if (!cfg.apiKey && cfg.provider !== 'ollama') throw new Error('还没有填 API key');
    const model = createJobModel(job, cfg, signal);
    const outline = await planTopicOutline(model, {
      topic: job.topic,
      brief: job.brief,
      sectionCount: Number(sectionCount) || job.sectionCount || 8,
      style: job.style,
      note: [job.angle ? `原始角度：${job.angle}` : '', note].filter(Boolean).join('；'),
    });
    if (job.cancelRequested) throw new Error('已取消');
    job.title = outline.title || job.brief.title || job.title;
    job.understanding = {
      concepts: job.brief.concepts.map((c) => ({
        name: c.name,
        definition: c.definition,
        where: c.why || '',
      })),
      relations: job.brief.relations.map((r) => ({
        from: r.from,
        to: r.to,
        kind: r.kind,
        note: r.note,
      })),
      argument: {
        claim: job.brief.thesis || job.brief.summary || job.topic,
        steps: outline.sections.map((p) => p.claim).slice(0, 4),
      },
      difficulties: job.brief.misconceptions.map((m) => m.claim),
      quotables: [],
    };
    job.script = {
      blocks: outline.sections.map((p) => ({
        title: p.title,
        claim: p.claim,
        prose: p.prose,
        visual: p.visual,
        recap: p.recap || p.takeaway || p.claim,
        voice: '',
        definition: job.brief.concepts.find((c) => p.claim.includes(c.name))?.definition || p.prose[0] || p.claim,
        examples: [],
        question: '',
        depth: '学习',
        figureType: p.figureType,
        variant: p.variant,
        focus: p.focus,
        annotations: p.annotations,
        takeaway: p.takeaway,
      })),
    };
    job.figures = [];
    job.figureLocks = {};
    job.approved = false;
    job.status = 'draft';
    job.output = 'webdoc';
    job.stage = '等待确认提纲';
    pushJobLog(job, `视觉提纲完成：${job.script.blocks.length} 节`);
    await saveJob(job);
  } catch (err) {
    job.status = 'error';
    job.error = err.message;
    job.stage = err.message === '已取消' ? '已取消' : '提纲失败';
    pushJobLog(job, `失败：${err.message}`);
    await saveJob(job);
  } finally {
    runningJobs.delete(job.id);
  }
}

async function runTopicTrajectory(job, { sectionCount = 0 } = {}, signal) {
  try {
    if (!job.brief) throw new Error('还没有知识简报');
    job.status = 'running';
    job.error = null;
    job.stage = '规划长图轨迹';
    job.stats = job.stats || { calls: 0, http: 0, input: 0, output: 0 };
    pushJobLog(job, `开始规划 ${job.trajectoryStopCount ? `${job.trajectoryStopCount} 站` : '自动站数'}的长图轨迹`);
    await saveJob(job);
    const cfg = await resolveModelConfig({ sessionId: `ses_${job.id}` });
    if (!cfg.apiKey && cfg.provider !== 'ollama') throw new Error('还没有填 API key');
    const model = createJobModel(job, cfg, signal);
    const trajectory = await planTrajectory(model, {
      topic: job.topic,
      brief: job.brief,
      stopCount: sectionCount === 0 ? 0 : (Number(sectionCount) || Number(job.trajectoryStopCount) || 0),
      theme: job.trajectoryTheme || 'terracotta',
      style: job.style,
      onProgress: ({ done, total, failed }) => {
        pushJobLog(job, `${failed ? '这一段补齐失败，先保留短卡' : '补齐正文'} ${done}/${total} 站`);
      },
    });
    if (job.cancelRequested) throw new Error('已取消');
    const check = checkTrajectory(trajectory);
    trajectory.check = check;
    for (const issue of check.issues) {
      if (issue.stop && trajectory.stops[issue.stop - 1]) {
        trajectory.stops[issue.stop - 1].check = issue.message;
      }
    }
    job.trajectoryCheck = check;
    if (!check.ok) pushJobLog(job, `自检发现 ${check.issues.length} 处待核实`);
    const ogName = `trajectory-${job.id}-og.png`;
    const ogOk = await renderTrajectoryOg(trajectory, path.join(outDir, ogName), {
      fontPath: await ttfFontPath(),
    });
    if (ogOk) trajectory.ogImage = `/out/${ogName}`;
    const url = `/out/trajectory-${job.id}.html`;
    await writeFile(path.join(outDir, `trajectory-${job.id}.html`), renderTrajectory(trajectory, {
      title: trajectory.title,
      ogImage: trajectory.ogImage,
    }), 'utf8');
    job.trajectory = trajectory;
    job.trajectoryWarnings = (trajectory.enrichFailures || []).map((x) => `第 ${x.indices.join('、')} 站正文补齐失败：${x.error}`);
    job.output = 'trajectory';
    job.title = trajectory.title || job.title;
    job.sections = trajectory.stops.length;
    job.reading = {
      minutes: Math.max(5, Math.round(trajectory.stops.reduce((n, s) =>
        n + (s.title || '').length + (s.detail || '').length + (s.body || []).join('').length
        + (s.facts || []).reduce((m, f) => m + (f.label || '').length + f.value.length, 0)
        + (s.works || []).reduce((m, w) => m + w.title.length + (w.note || '').length, 0)
        + (s.quote || '').length + (s.excerpt?.lines || []).join('').length + (s.aside || '').length, 0) / 360)),
    };
    job.urls = { story: url };
    job.docVersion = DOC_VERSION;
    job.status = 'done';
    job.stage = '完成';
    pushJobLog(job, `长图轨迹完成：${trajectory.stops.length} 站`);
    await saveJob(job);
  } catch (err) {
    job.status = 'error';
    job.error = err.message;
    job.stage = err.message === '已取消' ? '已取消' : '轨迹失败';
    pushJobLog(job, `失败：${err.message}`);
    await saveJob(job);
  } finally {
    runningJobs.delete(job.id);
  }
}

async function runJob(job, signal) {
  const push = (msg) => {
    job.log = job.log || [];
    job.log.push(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${msg}`);
    if (job.log.length > 400) job.log.splice(0, job.log.length - 400);
  };

  try {
    const resuming = Boolean(job.understanding || job.script || (job.log || []).length);
    job.status = 'running';
    job.error = null;
    job.cancelRequested = false;
    job.output = job.output || 'webdoc';
    job.log = resuming ? [...(job.log || []), '—— 继续生成 ——'] : [];
    job.stage = '准备';
    job.progress = { done: 0, total: 0 };

    const cfg = await resolveModelConfig({
      ...(job.config || {}),
      sessionId: job.config?.sessionId || `ses_${job.id}`,
    });
    const saved = await loadConfig();
    job.style = job.style || saved.figureStyle || 'standard';
    if (!cfg.apiKey && cfg.provider !== 'ollama') throw new Error('还没有填 API key');
    job.stats = job.stats || { calls: 0, http: 0, input: 0, output: 0 };
    const model = createJobModel(job, cfg, signal);
    const reviewer = await createVisualReviewer(job, cfg, signal);
    const imgCfg = saved.imageGen?.model
      ? {
          baseUrl: saved.imageGen.baseUrl || cfg.baseUrl,
          apiKey: saved.imageGen.apiKey || cfg.apiKey,
          model: saved.imageGen.model,
          size: saved.imageGen.size,
          negativePrompt: saved.imageGen.negativePrompt || '',
        }
      : null;
    if (imgCfg) push(`场景图走生图：${imgCfg.model || '默认模型'}`);
    push(`使用 ${cfg.model}`);

    const { title, text } = job;
    if (job.mode !== 'topic' && (!text || text.length < 50)) throw new Error('正文太短，至少 50 字');
    if (job.truncated) push(`正文超过 ${MAX_CHAPTER_CHARS} 字，只使用前 ${MAX_CHAPTER_CHARS} 字`);
    if (job.cancelRequested) throw new Error('已取消');
    const reviewSource = job.mode === 'topic'
      ? JSON.stringify(job.brief || {}).slice(0, 12000)
      : text;

    if (!job.understanding) {
      job.stage = '理解内容';
      push(`理解内容（${text.length} 字）`);
      job.understanding = await cached(hashKey('u', cacheScope(cfg), text, job.revScript || 0), () =>
        comprehend(model, { title, text }),
      );
      push(`抽出 ${job.understanding.concepts.length} 个概念、${job.understanding.relations.length} 条关系`);
      await saveJob(job);
    } else {
      push('理解内容（用上次的结果）');
    }

    if (job.cancelRequested) throw new Error('已取消');

    let reportKeyInfo = null;
    if (job.output === 'report' && job.script) {
      // 已有讲稿（续跑/重排）：直接抽一次用于兜底覆盖检查。
      reportKeyInfo = await extractKeyInfo(model, reviewSource).catch(() => null);
    }

    if (!job.script) {
      job.stage = '写讲稿';
      push('写讲稿（学习版）');
      let scriptDetail = job.output === 'report' ? REPORT_DETAIL_GUIDE : '';
      // 报告模式：先抽原文的关键实体和作者观点，直接喂给讲稿，避免"先写泛、再重写"的往返。
      let keyFingerprint = '';
      if (job.output === 'report') {
        push('提取原文关键实体与观点…');
        reportKeyInfo = await extractKeyInfo(model, reviewSource).catch(() => null);
        if (reportKeyInfo && (reportKeyInfo.entities.length || reportKeyInfo.viewpoints.length)) {
          keyFingerprint = 'ki' + reportKeyInfo.entities.length + 'v' + reportKeyInfo.viewpoints.length;
          scriptDetail += `\n\n【原文里必须写进正文的具体内容，不许抽象化】\n具体人物/机构/数字/地名：${reportKeyInfo.entities.join('、')}\n必须保留的作者观点（原意保留并标明"${reportKeyInfo.viewpoints[0]?.who || '作者'}认为"）：\n${reportKeyInfo.viewpoints.map((v) => `- （${v.who}）${v.claim}`).join('\n')}`;
        }
      }
      job.script = await cached(
        hashKey('s', cacheScope(cfg), text, job.revScript || 0, (job.glossary || []).map((g) => g.term).join('|'), job.output === 'report' ? 'report-detail' : '', keyFingerprint),
        () => writeScript(model, job.understanding, { depth: '学习', glossary: job.glossary || [], detail: scriptDetail }),
      );
      push(`得到 ${job.script.blocks.length} 节讲稿`);
      await saveJob(job);
    } else {
      push('写讲稿（用上次的结果）');
    }

    // 报告模式：兜底覆盖检查——大部分已被上面的"先抽后写"覆盖；这里只处理仍然漏掉的，局部重写一次。
    if (job.output === 'report') {
      try {
        const info = reportKeyInfo || (await extractKeyInfo(model, reviewSource).catch(() => null));
        if (info) {
          const missEnt = missingEntities(info.entities, job.script);
          const missView = await missingViewpoints(model, info.viewpoints, job.script);
          if (missEnt.length > 0 || missView.length > 0) {
            const parts = [];
            if (missEnt.length) parts.push(`这些具体人物/机构/数字要原样写进正文：${missEnt.slice(0, 10).join('、')}。`);
            if (missView.length) {
              parts.push(
                `这些关键观点被删掉或抽象成空话了，必须把原意讲回来（并标明"${missView[0].who}认为"）：\n` +
                missView.map((v) => `- （${v.who}）${v.claim}`).join('\n'),
              );
            }
            push(`忠实度兜底：实体缺 ${missEnt.length}、观点缺 ${missView.length}，补写讲稿`);
            const beforeMiss = missEnt.length + missView.length;
            const fixDetail = `${REPORT_DETAIL_GUIDE}\n\n【必须补写】上一版正文丢了下述内容，这次务必补回，且不许再抽象成空泛概括：\n${parts.join('\n')}`;
            const rewritten = await writeScript(model, job.understanding, { depth: '学习', glossary: job.glossary || [], detail: fixDetail });
            // 重写不一定更好：校验重写版缺失数，没减少就保留原稿（避免"越改越空"）。
            const afterEnt = missingEntities(info.entities, rewritten).length;
            const afterView = (await missingViewpoints(model, info.viewpoints, rewritten).catch(() => [])).length;
            if (afterEnt + afterView < beforeMiss) {
              job.script = rewritten;
              job.revScript = (job.revScript || 0) + 1;
              await saveJob(job);
              push(`补写后 ${job.script.blocks.length} 节讲稿（缺失 ${beforeMiss}→${afterEnt + afterView}）`);
            } else {
              push(`补写没改善（缺失 ${beforeMiss}→${afterEnt + afterView}），保留原讲稿`);
            }
          }
        }
      } catch {
        /* 覆盖检查失败不影响生成 */
      }
    }

    if (!job.approved) {
      job.status = 'draft';
      job.stage = '等待确认提纲';
      push('提纲已就绪，等待你确认后再画图');
      await saveJob(job);
      return;
    }

    if (job.cancelRequested) throw new Error('已取消');
    job.stage = '规划插图';

    if (!Array.isArray(job.figures)) job.figures = [];
    let planned = 0;
    let failed = 0;
    const renderable = (figure) => {
      if (typeof figure?.image === 'string' && /^data:image\//.test(figure.image)) return true;
      try {
        const out = renderFigure(figure);
        return checkOcclusion(out.boxes).length === 0;
      } catch {
        return false;
      }
    };

    // 报告模式：图是点缀。纯文字版(text)完全不配图；其余最多 5 节配图。
    let figureSpots = null;
    if (job.output === 'report') {
      const n = job.script.blocks.length;
      if (job.reportMode === 'text') {
        figureSpots = new Set(); // 纯文字：一张图都不画
        push('纯文字版：跳过所有配图');
      } else {
        const maxFigs = Math.min(5, n);
        const step = n / maxFigs;
        figureSpots = new Set(Array.from({ length: maxFigs }, (_, k) => Math.min(n - 1, Math.round(k * step))));
      }
    }

    const pending = [];
    for (let i = 0; i < job.script.blocks.length; i += 1) {
      if (figureSpots && !figureSpots.has(i)) { job.figures[i] = null; continue; } // 报告模式未选中的节不配图
      if (job.figures[i] && renderable(job.figures[i])) continue;
      if (job.figures[i]) {
        push(`图 ${i + 1} 渲染不合格，重新画`);
        job.figures[i] = null;
      }
      pending.push(i);
    }

    // 三路并发同时画图，avoid 必须共享，否则彼此看不见对方刚选的图型。
    const usedTypes = new Set((job.figures || []).filter(Boolean).map((f) => f.type));
    const usedMetaphors = new Set((job.figures || []).filter((f) => f?.metaphor).map((f) => f.metaphor));
    const planOne = async (i) => {
      const block = job.script.blocks[i];
      const key = hashKey('f', cacheScope(cfg), job.style || 'standard', block.title || '', block.visual || '', block.claim || '', job.revFigure || 0);

      const result = await cached(
        key,
        async () => {
          const hydrate = async (r) => {
            if (r.figure && r.figure.type === 'infographic') {
              try {
                r.figure = sanitizeFigure(await hydrateInfographic(r.figure));
              } catch (err) {
                r.figure = null;
                r.error = `信息图渲染失败：${err.message}`;
              }
            }
            if (r.figure && r.figure.type === 'scene' && imgCfg) {
              // 生图很贵（60-90s/张）：同一节只生一次，重画时复用，不再重复出图。
              const sceneCache = getSceneCache(job.id);
              if (sceneCache[i]) {
                Object.assign(r.figure, sceneCache[i]);
                return r;
              }
              try {
                const meta = await planSceneMetaphor(model, block, { avoid: [...usedMetaphors] });
                const { dataUri } = await generateImage(imgCfg, meta.prompt, {
                  extra: {
                    ...(imgCfg.negativePrompt ? { negative_prompt: imgCfg.negativePrompt } : {}),
                    prompt_extend: true,
                  },
                });
                // 生图只出画面，中文批注由 SVG 后期叠加，避免错字/错位。
                const size = parseImageSize(imgCfg.size);
                const composed = composeScene(dataUri, meta.annotations || [], size);
                const imgFields = {
                  image: dataUri,
                  composedSvg: composed.svg,
                  annotations: meta.annotations || [],
                  metaphor: meta.metaphor || '',
                };
                r.figure = { ...r.figure, ...imgFields, caption: r.figure.caption || meta.subject || '' };
                sceneCache[i] = imgFields;
                if (meta.metaphor) usedMetaphors.add(meta.metaphor);
                push(`图 ${i + 1} 场景生图完成：${meta.metaphor || meta.subject || ''}（${(meta.annotations || []).length} 条批注由程序叠加）`);
              } catch (err) {
                delete r.figure.image;
                delete r.figure.composedSvg;
                push(`图 ${i + 1} 场景生图失败，回退手绘 SVG：${err.message}`);
              }
            }
            return r;
          };

          const inspect = async (figure) => {
            // 已经生好图的场景：lint/几何/文本 critique 都是针对 SVG 规格的，直接放行。
            if (typeof figure.image === 'string' && /^data:image\//.test(figure.image)) {
              return { issues: [], figure };
            }
            const lintIssues = [...lintFigure(figure, block), ...figureQualityIssues(figure)];
            if (lintIssues.length > 0) return { issues: lintIssues, figure };

            const verdict = await critiqueFigure(model, block, figure);
            if (!verdict.ok) return { issues: [verdict.reason || '图和这一节的主张对不上'], figure };

            let current = figure;
            let overlapCount = 0;
            for (let relief = 0; relief <= 2; relief += 1) {
              let out;
              try {
                out = renderFigure(current);
              } catch (err) {
                return { issues: [`图渲染失败：${err.message}`], figure: current };
              }
              const overlap = checkOcclusion(out.boxes);
              overlapCount = overlap.length;
              if (overlap.length === 0) {
                if (reviewer?.active) {
                  const visual = await reviewer.review(block, out.svg, out.width, out.height, current.type, current.variant);
                  if (!visual.ok) {
                    return { issues: visual.issues.map((s) => `视觉：${s}`), figure: current };
                  }
                }
                return { issues: [], figure: current };
              }
              const relaxed = relaxFigure(current, relief + 1);
              if (relaxed) {
                push(`图 ${i + 1} 有 ${overlap.length} 处重叠，自动${relief === 0 ? '截短超长标签' : '精简节点数量'}后重查`);
                current = relaxed;
              }
              // 该档无可放宽内容时继续下一档
            }
            return { issues: [`渲染后有 ${overlapCount} 处文字重叠，请减少节点数量、缩短标签`], figure: current };
          };

          const fallbackOrder = (type) =>
            ['compare', 'flow', 'mind-map', 'causal-chain', 'concept-map', 'infographic']
              .filter((t) => t !== type)
              .slice(0, 2);

          let issues = [];
          let firstType = null;
          let altTypes = [];
          for (let attempt = 0; attempt < 4; attempt += 1) {
            let hint = '';
            if (attempt >= 2 && altTypes.length > 0) {
              hint = `请改用 ${altTypes[Math.min(attempt - 2, altTypes.length - 1)]} 图型来表达同一件事。`;
            }
            const r = await hydrate(await planFigure(model, block, issues, hint, {
              style: job.style,
              avoid: [...usedTypes],
            }));
            if (!r.figure) {
              issues = [r.error || '没有返回可识别的图型或缺少必要字段'];
              push(`图 ${i + 1} 第 ${attempt + 1} 次没有可用图型：${issues[0]}`);
              continue;
            }
            r.figure = autoFixFigure(r.figure, block);
            if (!firstType) {
              firstType = r.figure.type;
              altTypes = fallbackOrder(firstType);
            }
            const checked = await inspect(r.figure);
            r.figure = checked.figure;
            issues = checked.issues;
            if (issues.length === 0) return r;
            push(`图 ${i + 1} 第 ${attempt + 1} 次不合格：${issues.join('；')}`);
            if (attempt === 1 && altTypes.length > 0) {
              push(`图 ${i + 1} 改用 ${altTypes[0]} 图型再试`);
            }
          }
          return { figure: null, error: `连续 4 次不合格：${issues.join('；')}` };
        },
        (v) => Boolean(v && v.figure) && renderable(v.figure),
      );

      if (result.figure) {
        job.figures[i] = result.figure;
        usedTypes.add(result.figure.type);
        job.progress = {
          done: (job.progress?.done || 0) + 1,
          total: job.script.blocks.length,
        };
        push(`图 ${i + 1}/${job.script.blocks.length} 完成`);
      } else {
        job.figures[i] = null;
        job.progress = {
          done: (job.progress?.done || 0) + 1,
          total: job.script.blocks.length,
        };
        push(`图 ${i + 1} 改成纯文字（${result.error || '未通过检查'}）`);
      }
      await saveJob(job);
    };

    job.progress = {
      done: (job.figures || []).filter(Boolean).length,
      total: job.script.blocks.length,
    };
    // 滑动并发池：始终让最多 3 张图同时在跑，谁先完成就补下一张，不再等整批。
    const CONCURRENCY = 3;
    {
      const queue = pending.slice();
      let cursor = 0;
      const worker = async () => {
        while (cursor < queue.length) {
          if (job.cancelRequested) throw new Error('已取消');
          const idx = queue[cursor];
          cursor += 1;
          await planOne(idx);
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, () => worker()));
    }
    if (pending.length === 0) push('图（用上次的结果）');

    const sceneCount = (job.figures || []).filter((f) => f?.type === 'scene').length;
    const actionCue = /(人|你|我|他|她|选择|拖延|焦虑|坚持|放弃|推|拉|挡|够|买|吃|刷|工作|学习|手机|门|路|桌|钱|时间)/;
    const sceneCandidates = (job.script?.blocks || []).filter((b) =>
      actionCue.test(`${b.claim || ''} ${(b.prose || []).join(' ')}`),
    );
    if (sceneCount === 0 && sceneCandidates.length > 0) {
      push(`提示：这一篇 0 张场景图，有 ${sceneCandidates.length} 个观点可能适合场景，可点「重配本篇图」再试`);
    }

    // 事实核查在排版前做，结果直接落到成品（文末待核实区 + 节内标记），读者能看见。
    try {
      job.claims = await verifyClaims(model, reviewSource, job.script);
      if (job.claims.length) push(`事实核查：${job.claims.length} 条论断需要留意，已标在正文`);
    } catch {
      job.claims = [];
    }

    push('排版');
    job.stage = '排版';
    const doc = composeDocument({
      title,
      understanding: job.understanding,
      script: job.script,
      figures: job.figures,
      depth: '学习',
      model: cfg.model,
      brief: job.brief,
      claims: job.claims,
    });

    const warnings = [...new Set([...doc.warnings, ...figureVarietyWarnings(job.figures)])];
    for (const w of warnings) push(`提示：${w}`);

    const isReport = job.output === 'report';
    const url = isReport ? `/out/report-${job.id}.html` : `/out/generated-${job.id}-study.html`;
    // 分享卡：1200×630，失败不影响正文
    let ogImage = '';
    try {
      const png = await rasterizeSvg(coverSvg({ title, subtitle: doc.dek || '' }), 1200, 630, {
        fontPath: await ttfFontPath(),
        scale: 1,
      });
      if (png) {
        await writeFile(path.join(outDir, `og-${job.id}.png`), png);
        ogImage = `/out/og-${job.id}.png`;
        job.ogImage = ogImage;
      }
    } catch {
      /* 没 Chrome 或字体缺失时跳过 */
    }
    if (isReport) {
      await writeFile(
        path.join(outDir, `report-${job.id}.html`),
        renderReport(doc, {
          title,
          mode: ['brief', 'text'].includes(job.reportMode) ? job.reportMode : 'standard',
          platformName: job.source?.platformName || '',
          sourceUrl: job.source?.url || '',
          dek: doc.dek,
        }),
        'utf8',
      );
    } else {
      await writeFile(
        path.join(outDir, `generated-${job.id}-study.html`),
        renderWebDoc(doc, { title, description: doc.dek, ogImage }),
        'utf8',
      );
    }

    job.status = 'done';
    job.stage = '完成';
    job.progress = { done: (job.figures || []).filter(Boolean).length, total: job.script.blocks.length };
    job.urls = isReport ? { doc: url, report: url } : { doc: url, study: url };
    job.sections = doc.sections.length;
    job.reading = { minutes: doc.meta.readMinutes };
    job.docVersion = DOC_VERSION;
    job.warnings = warnings;
    push('完成');
    await saveJob(job); // 先落盘 done，自检期间服务被重启也不会把已完成的长文留在 running

    try {
      const review = await reviewBook(model, reviewSource, job.script);
      job.review = review;
      if (review.ok) {
        push('自检：通过');
      } else {
        push(`自检：漏 ${review.missing.length} 处，错 ${review.wrong.length} 处`);
      }
      await saveJob(job);
    } catch {
      /* 自检失败不影响长文 */
    }
    await saveJob(job);
  } catch (err) {
    job.status = 'error';
    job.error = err.message;
    job.stage = err.message === '已取消' ? '已取消' : '失败';
    push(`失败：${err.message}`);
    await saveJob(job);
  } finally {
    runningJobs.delete(job.id);
    sceneImageCaches.delete(job.id);
  }
}

async function refreshDocs() {
  for (const job of jobs.values()) {
    if (job.docVersion === DOC_VERSION) continue;
    if (job.output === 'trajectory' && job.trajectory) {
      try {
        await writeFile(path.join(outDir, `trajectory-${job.id}.html`), renderTrajectory(job.trajectory, {
          title: job.trajectory.title,
          ogImage: job.trajectory.ogImage,
        }), 'utf8');
        job.docVersion = DOC_VERSION;
        await saveJob(job);
      } catch {
        /* 旧轨迹渲染失败时保留原文件 */
      }
      continue;
    }
    if (!job.script) continue;
    try {
      if (job.output === 'report') {
        const doc = composeDocument({
          title: job.title,
          understanding: job.understanding,
          script: job.script,
          figures: job.figures,
          depth: '学习',
          model: job.config?.model || '',
          brief: job.brief,
          claims: job.claims,
        });
        await writeFile(path.join(outDir, `report-${job.id}.html`), renderReport(doc, {
          title: job.title,
          mode: ['brief', 'text'].includes(job.reportMode) ? job.reportMode : 'standard',
          platformName: job.source?.platformName || '',
          sourceUrl: job.source?.url || '',
          dek: doc.dek,
        }), 'utf8');
        job.docVersion = DOC_VERSION;
        await saveJob(job);
      } else {
        await writeJobBook(job);
      }
    } catch {
      /* 旧任务渲染失败时保留原文件 */
    }
  }
  for (const book of bookStore.values()) {
    if (book.docVersion === DOC_VERSION || !book.url) continue;
    try {
      await assembleBook(book, { model: '' });
    } catch {
      /* 保留旧合集 */
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname.startsWith('/api/')) {
    const deny = blockedRequest(req);
    if (deny) return send(res, 403, { error: deny });
  }

  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return serveFile(req, res, path.join(webDir, 'index.html'));
    }
    if (url.pathname.startsWith('/web/')) {
      const p = safeJoin(webDir, url.pathname.slice('/web/'.length));
      return p ? serveFile(req, res, p) : send(res, 403, { error: 'forbidden' });
    }
    if (url.pathname.startsWith('/out/')) {
      const p = safeJoin(outDir, url.pathname.slice('/out/'.length));
      return p ? serveFile(req, res, p) : send(res, 403, { error: 'forbidden' });
    }

    if (url.pathname === '/api/state' && req.method === 'GET') {
      const cfg = await loadConfig();
      const files = await listGeneratedFiles();
      return send(res, 200, {
        config: publicConfig(cfg),
        providers: PROVIDERS,
        books,
        files,
        library: [...bookStore.values()]
          .sort((a, b) => (b.created || 0) - (a.created || 0))
          .map((b) => ({
            id: b.id,
            title: b.title,
            status: b.status,
            chapters: b.chapters.length,
            pages: b.pages || 0,
            sections: b.sections || b.pages || 0,
            current: b.current || 0,
            stage: b.stage || '',
            error: b.error || null,
            url: b.url,
            created: b.created,
            stats: b.stats || null,
            chapterJobs: (b.chapters || []).map((c) => ({ id: c.jobId, title: c.title, status: c.status, stats: jobs.get(c.jobId)?.stats || null })),
          })),
        jobs: [...jobs.values()]
          .sort((a, b) => (b.created || 0) - (a.created || 0))
          .map((j) => ({
            id: j.id,
            status: j.status,
            mode: j.mode || 'chapter',
            output: j.output || 'webdoc',
            urls: j.urls,
            pages: j.pages,
            sections: j.sections || j.pages?.study || 0,
            title: j.title,
            bookId: j.bookId || null,
            created: j.created,
            error: j.error || null,
            stage: j.stage || '',
            progress: j.progress || null,
            truncated: Boolean(j.truncated),
            qiniuUrl: j.qiniu?.url || '',
          })),
      });
    }

    if (url.pathname === '/api/health' && req.method === 'GET') {
      return send(res, 200, {
        ok: true,
        uptime: Math.round((Date.now() - startedAt) / 1000),
        jobs: jobs.size,
        books: bookStore.size,
        version: '0.5',
      });
    }

    if (url.pathname === '/api/config' && req.method === 'POST') {
      const patch = await readJSON(req);
      if (patch.qiniu || patch.imageGen) {
        const current = await loadConfig();
        if (patch.qiniu) {
          const prev = current.qiniu || {};
          patch.qiniu = {
            ...prev,
            ...patch.qiniu,
            accessKey: patch.qiniu.accessKey || prev.accessKey || '',
            secretKey: patch.qiniu.secretKey || prev.secretKey || '',
          };
        }
        if (patch.imageGen) {
          const prev = current.imageGen || {};
          patch.imageGen = { ...prev, ...patch.imageGen, apiKey: patch.imageGen.apiKey || prev.apiKey || '' };
        }
      }
      const next = await saveConfig(patch);
      return send(res, 200, { config: publicConfig(next) });
    }

    if (url.pathname === '/api/qiniu/test' && req.method === 'POST') {
      try {
        const cfg = await loadConfig();
        const info = await testQiniu(cfg.qiniu || {});
        return send(res, 200, { ok: true, ...info });
      } catch (err) {
        return send(res, 400, { error: err.message });
      }
    }

    const qiniuPublishMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/publish\/qiniu$/);
    if (qiniuPublishMatch && req.method === 'POST') {
      const job = jobs.get(qiniuPublishMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      const isTrajectory = job.output === 'trajectory';
      if (isTrajectory && !job.trajectory) return send(res, 404, { error: '没有这条轨迹' });
      if (!isTrajectory && job.status !== 'done') return send(res, 404, { error: '这篇长文还没生成好' });
      const cfg = await loadConfig();
      if (!qiniuReady(normalizeQiniu(cfg.qiniu || {}))) return send(res, 400, { error: '先在设置里填好七牛 AccessKey、SecretKey、bucket 和公开域名' });
      try {
        const result = isTrajectory
          ? await publishTrajectory({ job, cfg, outDir })
          : await publishWebdoc({ job, cfg, outDir });
        job.qiniu = { url: result.url, keys: result.keys, publishedAt: new Date().toISOString(), kind: isTrajectory ? 'trajectory' : 'webdoc' };
        await saveJob(job);
        // 顺手登记到 folio 的外链作品墙（人生轨迹 / 影音观止）。
        // 失败不影响「已发布到七牛」，只把结果带回前端提示。
        let folio = null;
        if (cfg.folioBaseUrl && cfg.folioToken) {
          folio = await registerFolioWork(cfg, {
            kind: job.output === 'trajectory' ? 'trajectory' : 'webdoc',
            report: job.output === 'report',
            jobId: job.id,
            // topic 供 inferWorkTags 提取主题词；title 是给卡片看的标题。
            topic: job.topic || job.title || '',
            title: job.title || job.trajectory?.title || '未命名作品',
            summary: workSummaryOf(job),
            // 报告类带来源平台（B站/YouTube…），轨迹类用产出类型当来源。
            origin: job.source?.platformName || job.origin || job.trajectory?.origin || '',
            url: result.url,
            coverUrl: job.ogImage ? `${new URL(result.url).origin}${new URL(result.url).pathname.replace(/index\.html$/, 'og.png')}` : '',
            publishedAt: job.qiniu.publishedAt,
          });
        }
        return send(res, 200, { ...result, folio });
      } catch (err) {
        return send(res, 500, { error: `七牛发布失败：${err.message}` });
      }
    }

    if (url.pathname === '/api/test' && req.method === 'POST') {
      const body = await readJSON(req);
      const cfg = await resolveModelConfig(body.config || {});
      if (!cfg.apiKey && cfg.provider !== 'ollama') throw new Error('还没有填 API key');
      return send(res, 200, await ping(cfg));
    }

    if (url.pathname === '/api/models' && req.method === 'GET') {
      const id = url.searchParams.get('provider');
      const kind = ['text', 'image', 'all'].includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : 'text';
      const provider = findProvider(id);
      // 生图卡片可传自己的 baseUrl/key；否则用主模型配置。
      const ownBase = String(url.searchParams.get('baseUrl') || '').trim();
      const cfg = ownBase
        ? { baseUrl: ownBase, apiKey: String(url.searchParams.get('apiKey') || '').trim() || (await resolveModelConfig({ provider: provider.id })).apiKey, protocol: 'openai', headers: {} }
        : await resolveModelConfig({ provider: provider.id });
      if (!cfg.apiKey && provider.id !== 'ollama') {
        return send(res, 400, { error: '先在下面填好 key，再刷新列表' });
      }
      if (cfg.protocol !== 'openai') {
        return send(res, 200, { models: [], note: '这家服务商不支持自动拉取，请手动填模型名' });
      }

      const isImageModel = (mid) => /image|imagen|flux|dall|midjourney|stable-diffusion|\bsd[-_]|seedream|kolors|wan(?:2|x)?[\d.]*-image|z-image|t2i|txt2img/i.test(String(mid));
      const baseKey = cfg.baseUrl.replace(/\/+$/, '');
      const cacheKey = `models:${baseKey}:${kind}`;
      const cached = modelsCache.get(cacheKey);
      if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
        return send(res, 200, { models: cached.ids, note: `拉取到 ${cached.ids.length} 个${kind === 'image' ? '图像' : '对话'}模型（缓存）` });
      }
      try {
        const modelsUrl = id === 'opencode-go' ? 'https://opencode.ai/inference/go/v1/models' : `${baseKey}/models`;
        const r = await fetch(modelsUrl, {
          headers: { authorization: `Bearer ${cfg.apiKey}`, ...(cfg.headers || {}) },
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok) throw new Error(`服务商返回 ${r.status}`);
        const data = await r.json();
        const raw = data.data || data.models || [];
        let ids = raw.map((m) => m.id || m.name).filter(Boolean);
        if (id === 'opencode' || id === 'opencode-go') {
          ids = raw.filter((m) => m.api && m.api['chat-completions']).map((m) => m.id).filter(Boolean);
        }
        ids = [...new Set(ids)];
        if (kind === 'image') ids = ids.filter(isImageModel);
        else if (kind === 'text') ids = ids.filter((mid) => !isImageModel(mid));
        ids.sort();
        modelsCache.set(cacheKey, { ids, at: Date.now() });
        const label = kind === 'image' ? '图像' : kind === 'text' ? '对话' : '';
        return send(res, 200, { models: ids, note: `拉取到 ${ids.length} 个${label}模型` });
      } catch (err) {
        return send(res, 200, { models: [], note: `自动拉取失败：${err.message}` });
      }
    }

    if (url.pathname === '/api/book' && req.method === 'POST') {
      const body = await readJSON(req, 10 * 1024 * 1024);
      const chapters = (body.chapters || [])
        .map((c) => {
          const raw = String(c.text || '');
          return {
            title: String(c.title || '未命名长文').slice(0, 80),
            text: raw.slice(0, MAX_CHAPTER_CHARS),
            truncated: Boolean(c.truncated) || raw.length > MAX_CHAPTER_CHARS,
          };
        })
        .filter((c) => c.text.length > 100);
      if (chapters.length === 0) return send(res, 400, { error: '没有可用的篇章' });
      const id = `bk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      const book = {
        id,
        title: String(body.title || '未命名').slice(0, 80),
        style: ['standard', 'rich', 'minimal'].includes(body.style) ? body.style : 'standard',
        status: 'running',
        chapters: chapters.map((c) => ({ ...c, status: 'pending' })),
        log: [],
        created: Date.now(),
      };
      if (tooManyRunning(res)) return;
      bookStore.set(id, book);
      await saveBook(book);
      runBook(book);
      return send(res, 200, { bookId: id });
    }

    const bookResumeMatch = url.pathname.match(/^\/api\/book\/([a-z0-9]+)\/resume$/);
    if (bookResumeMatch && req.method === 'POST') {
      const book = bookStore.get(bookResumeMatch[1]);
      if (!book) return send(res, 404, { error: '没有这个合集' });
      if (runningBooks.has(book.id)) return send(res, 409, { error: '这个合集还在生成' });
      const pending = (book.chapters || []).some((c) => c.status !== 'done');
      if (book.status === 'done' && !pending) return send(res, 200, { ok: true, status: 'done' });
      book.status = 'running';
      book.error = '';
      book.cancelRequested = false;
      book.stage = '准备';
      await saveBook(book);
      runBook(book);
      return send(res, 200, { ok: true, status: 'running' });
    }

    const bookCancelMatch = url.pathname.match(/^\/api\/book\/([a-z0-9]+)\/cancel$/);
    if (bookCancelMatch && req.method === 'POST') {
      const book = bookStore.get(bookCancelMatch[1]);
      if (!book) return send(res, 404, { error: '没有这个合集' });
      if (book.status !== 'running' && !runningBooks.has(book.id)) {
        return send(res, 400, { error: '这个合集没有在生成' });
      }
      book.cancelRequested = true;
      for (const [jid, ac] of jobAborts) {
        if (jid.startsWith(`${book.id}c`)) ac.abort();
      }
      book.log = book.log || [];
      book.log.push(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })} 收到取消请求，当前篇结束后停止`);
      await saveBook(book);
      return send(res, 200, { ok: true, cancelRequested: true });
    }

    const dedupeMatch = url.pathname.match(/^\/api\/book\/([a-z0-9]+)\/dedupe$/);
    if (dedupeMatch && req.method === 'POST') {
      const book = bookStore.get(dedupeMatch[1]);
      if (!book) return send(res, 404, { error: '没有这个合集' });
      if (runningBooks.has(book.id)) return send(res, 409, { error: '这个合集还在生成' });
      const body = await readJSON(req);
      const target = book.chapters.find((c) => c.title === String(body.b || ''));
      if (!target?.jobId) return send(res, 404, { error: '找不到要合并的篇章' });
      const job = jobs.get(target.jobId);
      if (!job?.script?.blocks) return send(res, 404, { error: '这一篇还没有讲稿' });
      const norm = (t) => String(t || '').replace(/[\s，。、；：！？…—-]/g, '');
      const wanted = norm(body.text);
      const index = job.script.blocks.findIndex(
        (block) => norm(`${block.title || ''}｜${block.claim || ''}`) === wanted,
      );
      if (index < 0) return send(res, 404, { error: '找不到这条重复观点' });
      await snapshotJob(job, 'dedupe');
      const removed = job.script.blocks.splice(index, 1)[0];
      if (Array.isArray(job.figures)) job.figures.splice(index, 1);
      await saveJob(job);
      await writeJobOutput(job);
      const cfg = await resolveModelConfig();
      const pages = await assembleBook(book, cfg);
      return send(res, 200, { removed: index, title: removed?.title || '', pages, duplicates: book.duplicates || [] });
    }

    const reassembleMatch = url.pathname.match(/^\/api\/book\/([a-z0-9]+)\/reassemble$/);
    if (reassembleMatch && req.method === 'POST') {
      const book = bookStore.get(reassembleMatch[1]);
      if (!book) return send(res, 404, { error: '没有这个合集' });
      if (runningBooks.has(book.id)) return send(res, 409, { error: '这个合集还在生成' });
      const cfg = await resolveModelConfig();
      const pages = await assembleBook(book, cfg);
      return send(res, 200, { url: book.url, pages, duplicates: book.duplicates });
    }

    const bookMatch = url.pathname.match(/^\/api\/book\/([a-z0-9]+)$/);
    if (bookMatch && req.method === 'GET') {
      const book = bookStore.get(bookMatch[1]);
      if (!book) return send(res, 404, { error: '没有这个合集' });
      return send(res, 200, {
        id: book.id,
        title: book.title,
        status: book.status,
        style: book.style || 'standard',
        current: book.current || 0,
        total: book.chapters.length,
        chapters: book.chapters.map((c) => ({ title: c.title, status: c.status, jobId: c.jobId, stats: jobs.get(c.jobId)?.stats || null })),
        log: (book.log || []).slice(-20),
        url: book.url,
        pages: book.pages,
        sections: book.sections || book.pages || 0,
        reading: book.reading || null,
        error: book.error,
        stage: book.stage || '',
        failed: (book.chapters || []).filter((c) => c.status === 'error').map((c) => c.title),
        warnings: book.warnings || [],
        stats: book.stats || null,
        duplicates: book.duplicates || [],
      });
    }

    if (url.pathname === '/api/av' && req.method === 'POST') {
      // 两种输入：octet-stream 上传音视频文件（x-file-name），或 JSON { url | text }。
      const rawType = String(req.headers['content-type'] || '');
      let input;
      let filePath = '';
      let tmpFile = '';
      try {
        if (rawType.includes('application/octet-stream')) {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 500 * 1024 * 1024) return send(res, 413, { error: '音视频超过 500MB' });
            chunks.push(chunk);
          }
          await mkdir(path.join(dataDir, 'av'), { recursive: true });
          tmpFile = path.join(dataDir, 'av', `upload-${Date.now()}`);
          await writeFile(tmpFile, Buffer.concat(chunks));
          filePath = tmpFile;
          input = { source: 'file', filePath, title: decodeURIComponent(String(req.headers['x-file-name'] || '')) };
        } else {
          const body = await readJSON(req);
          const link = String(body.url || '').trim();
          if (link) input = { source: 'url', url: link.slice(0, 800), title: String(body.title || '').slice(0, 120) };
          else return send(res, 400, { error: '没有提供链接或文件' });
        }
        const log = [];
        const result = await avToTranscript(await loadConfig(), input, (m) => log.push(m));
        return send(res, 200, { ...result, log });
      } catch (err) {
        return send(res, 400, { error: err.message, crawl: Boolean(err.crawl) });
      } finally {
        if (tmpFile) await rm(tmpFile, { force: true }).catch(() => {});
      }
    }

    if (url.pathname === '/api/ingest' && req.method === 'POST') {
      const rawType = String(req.headers['content-type'] || '');
      let buffer;
      let name;
      if (rawType.includes('application/octet-stream')) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 60 * 1024 * 1024) return send(res, 413, { error: '文件超过 60MB' });
          chunks.push(chunk);
        }
        buffer = Buffer.concat(chunks);
        name = decodeURIComponent(String(req.headers['x-file-name'] || ''));
      } else {
        const body = await readJSON(req, 80 * 1024 * 1024);
        buffer = Buffer.from(String(body.data || ''), 'base64');
        name = String(body.name || '');
      }
      if (buffer.length < 100) return send(res, 400, { error: '文件是空的' });
      let text = '';
      try {
        if (/\.pdf$/i.test(name)) text = await pdfToText(buffer);
        else if (/\.epub$/i.test(name)) text = await epubToText(buffer);
        else text = buffer.toString('utf8');
      } catch (err) {
        return send(res, 400, { error: `解析失败：${err.message}` });
      }
      if (!text || text.length < 200) return send(res, 400, { error: '没有提取到足够的文字' });
      const chapters = splitChapters(text).map((c, i) => ({
        index: i,
        title: c.title,
        chars: c.text.length,
        originalChars: c.text.length,
        truncated: c.text.length > MAX_CHAPTER_CHARS,
        text: c.text.slice(0, MAX_CHAPTER_CHARS),
      }));
      return send(res, 200, { chapters, total: text.length });
    }

    if (url.pathname === '/api/publish/folio' && req.method === 'POST') {
      const body = await readJSON(req);
      const bookId = String(body.bookId || '').replace(/[^a-z0-9]/g, '');
      if (!bookId) return send(res, 400, { error: '缺少 bookId' });
      const book = bookStore.get(bookId);
      if (!book) return send(res, 404, { error: '没有这个合集' });
      const chapters = book.chapters
        .map((ch) => ({ title: ch.title, job: jobs.get(ch.jobId) }))
        .filter((ch) => ch.job && ch.job.status === 'done');
      if (chapters.length === 0) return send(res, 400, { error: '没有可发布的篇章' });
      const cfg = await loadConfig();
      if (!cfg.folioBaseUrl || !cfg.folioToken) {
        return send(res, 400, { error: '先在「模型与 Key」页填好 Folio 地址和 token' });
      }
      try {
        const mode = cfg.folioMode === 'book' ? 'book' : 'series';
        const result = body.layout
          ? await publishLayoutToFolio({
              book,
              chapters,
              baseUrl: cfg.folioBaseUrl,
              token: cfg.folioToken,
              outDir,
              mode,
            })
          : await publishBookToFolio({
              book,
              chapters,
              baseUrl: cfg.folioBaseUrl,
              token: cfg.folioToken,
              fontPath: await ttfFontPath(),
              mode,
            });
        return send(res, 200, result);
      } catch (err) {
        return send(res, 500, { error: err.message });
      }
    }

    if (url.pathname === '/api/export/folio' && req.method === 'POST') {
      const body = await readJSON(req);
      const target = resolveBookChapters(body);
      if (target.error) return send(res, target.code, { error: target.error });
      const { book, chapters, name } = target;
      if (chapters.length === 0) return send(res, 400, { error: '没有可导出的篇章' });

      try {
        const bundle = await buildFolioLayoutBundle({ book, chapters, outDir });
        const zip = new JSZip();
        for (const file of bundle.files) zip.file(file.name, file.content);
        zip.file(
          'README.txt',
          `Folio 布局版\n生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}\n\n` +
            `用法：\n` +
            `1. 确认 folio 已支持 html-book 围栏（web/src/utils/markdown.js 已加）。\n` +
            `2. 打开 book-folio-body.md，复制全文（含 html-book 围栏）到 folio 编辑器。\n` +
            `3. 保存后正文会保留左右分栏、场景图和卡片布局。\n\n` +
            `book-folio.md / chapters-folio/*.md 带 YAML frontmatter，适合导入工具；\n` +
            `*-body.md 不带 frontmatter，适合直接复制粘贴。\n`,
        );
        await sendZip(res, `${name}-folio-layout.zip`, zip);
        return undefined;
      } catch (err) {
        return send(res, 500, { error: `导出失败：${err.message}` });
      }
    }

    if (url.pathname === '/api/export/markdown' && req.method === 'POST') {
      const body = await readJSON(req);
      const target = resolveBookChapters(body);
      if (target.error) return send(res, target.code, { error: target.error });
      const { book, chapters, name } = target;
      if (chapters.length === 0) return send(res, 400, { error: '没有可导出的篇章' });

      try {
        const fontPath = await ttfFontPath();
        const summary =
          book.summary ||
          chapters[0]?.job?.understanding?.argument?.claim ||
          '';
        const coverPng = await rasterizeSvg(
          coverSvg({ title: book.title, subtitle: summary }),
          1200,
          630,
          { fontPath, scale: 1 },
        );
        const bundle = await buildMarkdownBundle({
          book,
          chapters,
          rasterize: (svg, width, height) => rasterizeSvg(svg, width, height, { fontPath }),
          cover: coverPng ? 'cover.png' : '',
        });
        const zip = new JSZip();
        if (coverPng) zip.file('cover.png', coverPng);
        for (const file of bundle.files) zip.file(`images/${file.name}`, file.data);
        for (const md of bundle.markdowns) zip.file(md.name, md.content);
        const note = bundle.usedPng
          ? '图片为 2x PNG，可直接上传到博客。保持 images/ 目录，或把 Markdown 里的相对路径替换成上传后的地址。'
          : '本机没有找到 Chrome，图片暂为 SVG。Folio 的图片上传只接受 png/jpg/gif/webp，请先把 SVG 转成 PNG 再上传。';
        zip.file(
          'README.txt',
          `图解长文 Markdown 导出\n生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}\n\n包含：\n- book.md（合集，带 YAML frontmatter、abstract、cover）\n- chapters/*.md（单篇，带 series / seriesOrder，适合按系列发布）\n- images/*（插图）\n- cover.png（1200×630，可上传为博客封面）\n\n${note}\n`,
        );
        await sendZip(res, `${name}-markdown.zip`, zip);
        return undefined;
      } catch (err) {
        return send(res, 500, { error: `导出失败：${err.message}` });
      }
    }

    if (url.pathname === '/api/export/trajectory' && req.method === 'POST') {
      const body = await readJSON(req);
      const id = String(body.id || '').replace(/[^a-z0-9]/g, '');
      const job = jobs.get(id);
      if (!job || job.output !== 'trajectory') return send(res, 404, { error: '还没有生成好的轨迹' });
      const htmlName = `trajectory-${id}.html`;
      try {
        const zip = new JSZip();
        zip.file(htmlName, await readFile(path.join(outDir, htmlName)));
        zip.file('trajectory.css', await readFile(path.join(outDir, 'trajectory.css')));
        zip.file('LXGWWenKai-subset.woff2', await readFile(path.join(outDir, 'LXGWWenKai-subset.woff2')));
        zip.file('README.txt', `《${job.title || '长图轨迹'}》\n\n直接双击 ${htmlName} 即可阅读。\ntrajectory.css 与字体文件必须和 HTML 放在同一目录。\n\n${job.sections || 0} 站 · ${job.trajectory?.theme || 'terracotta'}\n`);
        await sendZip(res, `trajectory-${id}.zip`, zip);
        return undefined;
      } catch {
        return send(res, 404, { error: '导出失败' });
      }
    }

    if (url.pathname === '/api/export/xhs' && req.method === 'POST') {
      const body = await readJSON(req);
      const id = String(body.id || '').replace(/[^a-z0-9]/g, '');
      const count = Math.min(18, Math.max(1, Number(body.count) || 18));
      const job = jobs.get(id);
      if (!job || !job.trajectory) return send(res, 404, { error: '还没有生成好的轨迹' });
      try {
        let buffer; let cards; let htmlFallback = false;
        try {
          ({ buffer, cards } = await renderXhsZip({
            trajectory: job.trajectory,
            max: count,
            fontPath: path.join(outDir, 'LXGWWenKai-subset.woff2'),
          }));
        } catch (err) {
          // 没装 Chrome 或截图失败：降级为 HTML 卡组（每张 1080×1440，浏览器打开自行截图）
          pushJobLog(job, `小红书 PNG 导出失败，改用 HTML 卡组：${err.message}`);
          ({ buffer, cards } = await renderXhsHtmlZip(job.trajectory, {
            max: count,
            fontPath: path.join(outDir, 'LXGWWenKai-subset.woff2'),
          }));
          htmlFallback = true;
        }
        job.xhs = { cards, count, at: new Date().toISOString(), html: htmlFallback };
        await saveJob(job);
        sendZipBuffer(res, `xhs-${id}${htmlFallback ? '-html' : ''}.zip`, buffer, { 'x-xhs-cards': String(cards), 'x-xhs-html': String(htmlFallback) });
        return undefined;
      } catch (err) {
        return send(res, 500, { error: `小红书卡组导出失败：${err.message}` });
      }
    }

    if (url.pathname === '/api/export' && req.method === 'POST') {
      const body = await readJSON(req);
      const bookId = String(body.bookId || '').replace(/[^a-z0-9]/g, '');
      if (bookId) {
        const book = bookStore.get(bookId);
        if (!book || !book.url) return send(res, 404, { error: '这个合集还没生成好' });
        try {
          await sendStaticZip(res, `book-${bookId}.zip`, [
            [`book-${bookId}.html`, path.join(outDir, `book-${bookId}.html`)],
            ['webdoc.css', path.join(outDir, 'webdoc.css')],
            ['LXGWWenKai-subset.woff2', path.join(outDir, 'LXGWWenKai-subset.woff2')],
          ]);
          return undefined;
        } catch {
          return send(res, 404, { error: '导出失败' });
        }
      }
      const id = String(body.id || '').replace(/[^a-z0-9]/g, '');
      const htmlName = `generated-${id}-study.html`;
      try {
        await sendStaticZip(res, `book-${id}.zip`, [
          [htmlName, path.join(outDir, htmlName)],
          ['webdoc.css', path.join(outDir, 'webdoc.css')],
          ['LXGWWenKai-subset.woff2', path.join(outDir, 'LXGWWenKai-subset.woff2')],
        ]);
        return undefined;
      } catch {
        return send(res, 404, { error: '还没有生成好的长文' });
      }
    }

    if (url.pathname === '/api/topic' && req.method === 'POST') {
      const body = await readJSON(req);
      const topic = String(body.topic || '').trim().slice(0, 120);
      if (topic.length < 2) return send(res, 400, { error: '主题太短，至少写一个完整名词' });
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const style = ['standard', 'rich', 'minimal'].includes(body.style) ? body.style : 'standard';
      const sectionCount = Math.max(6, Math.min(MAX_SECTIONS, Number(body.sectionCount) || 8));
      const job = {
        id,
        mode: 'topic',
        topic,
        title: topic,
        text: String(body.sourceText || ''),
        sourceText: String(body.sourceText || '').slice(0, 24000),
        audience: String(body.audience || '').slice(0, 60),
        angle: String(body.angle || '').slice(0, 300),
        sectionCount,
        trajectoryTheme: ['terracotta', 'indigo', 'jade', 'crimson'].includes(body.theme) ? body.theme : 'terracotta',
        style,
        status: 'running',
        stage: '调研主题',
        figures: [],
        config: {},
        stats: { calls: 0, http: 0, input: 0, output: 0 },
        created: Date.now(),
        log: [],
      };
      if (tooManyRunning(res)) return;
      runningJobs.add(id);
      jobs.set(id, job);
      await saveJob(job);
      spawnClaimed(job, runTopicResearch);
      return send(res, 200, { jobId: id, mode: 'topic' });
    }

    const topicOutlineMatch = url.pathname.match(/^\/api\/topic\/([a-z0-9]+)\/outline$/);
    if (topicOutlineMatch && req.method === 'POST') {
      const job = jobs.get(topicOutlineMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个主题任务' });
      if (job.mode !== 'topic' || !job.brief) return send(res, 400, { error: '还没有知识简报' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      if (tooManyRunning(res)) return;
      runningJobs.add(job.id);
      let body;
      try {
        body = await readJSON(req);
      } catch (err) {
        runningJobs.delete(job.id);
        throw err;
      }
      const sectionCount = Math.max(6, Math.min(MAX_SECTIONS, Number(body.sectionCount) || job.sectionCount || 8));
      job.sectionCount = sectionCount;
      job.cancelRequested = false;
      spawnClaimed(job, (j, s) => runTopicOutline(j, { note: String(body.note || '').slice(0, 300), sectionCount }, s));
      return send(res, 200, { jobId: job.id });
    }

    const topicTrajectoryMatch = url.pathname.match(/^\/api\/topic\/([a-z0-9]+)\/trajectory$/);
    if (topicTrajectoryMatch && req.method === 'POST') {
      const job = jobs.get(topicTrajectoryMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个主题任务' });
      if (job.mode !== 'topic' || !job.brief) return send(res, 400, { error: '还没有知识简报' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      if (tooManyRunning(res)) return;
      runningJobs.add(job.id);
      let body;
      try {
        body = await readJSON(req);
      } catch (err) {
        runningJobs.delete(job.id);
        throw err;
      }
      const requested = Number(body.sectionCount);
      const sectionCount = requested === 0 ? 0 : Math.max(6, Math.min(MAX_STOPS, requested || job.trajectoryStopCount || 0));
      const theme = ['terracotta', 'indigo', 'jade', 'crimson'].includes(body.theme)
        ? body.theme
        : job.trajectoryTheme || 'terracotta';
      job.trajectoryStopCount = sectionCount;
      job.trajectoryTheme = theme;
      job.cancelRequested = false;
      spawnClaimed(job, (j, s) => runTopicTrajectory(j, { sectionCount }, s));
      return send(res, 200, { jobId: job.id });
    }

    const trajJobMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/trajectory$/);
    if (trajJobMatch && req.method === 'GET') {
      const job = jobs.get(trajJobMatch[1]);
      if (!job || job.output !== 'trajectory' || !job.trajectory) return send(res, 404, { error: '没有这条轨迹' });
      return send(res, 200, { trajectory: job.trajectory, url: job.urls?.story || '' });
    }
    if (trajJobMatch && req.method === 'POST') {
      const job = jobs.get(trajJobMatch[1]);
      if (!job || job.output !== 'trajectory' || !job.trajectory) return send(res, 404, { error: '没有这条轨迹' });
      const body = await readJSON(req);
      const clean = (v, n) => String(v ?? '').trim().slice(0, n);
      const old = job.trajectory.stops || [];
      const next = (Array.isArray(body.stops) ? body.stops : []).slice(0, MAX_STOPS).map((s) => {
        const base = Number.isInteger(s?.key) && old[s.key] ? old[s.key] : { kind: 'station', icon: '', body: [], facts: [] };
        return {
          ...base,
          date: clean(s?.date, 24),
          place: clean(s?.place, 30),
          title: clean(s?.title, 40),
          detail: clean(s?.detail, 240),
          number: clean(s?.number, 24),
        };
      }).filter((s) => s.title);
      if (next.length < 5) return send(res, 400, { error: '至少保留 5 站' });
      job.trajectory.stops = next;
      if (Array.isArray(body.chapters)) {
        job.trajectory.chapters = body.chapters.slice(0, 6).map((c) => ({
          label: clean(c?.label, 24),
          range: clean(c?.range, 30),
          note: clean(c?.note, 140),
          quote: clean(c?.quote, 160),
          quoteBy: clean(c?.quoteBy, 40),
          before: Math.max(1, Math.min(next.length, Number(c?.before) || 1)),
        })).filter((c) => c.label);
      } else {
        job.trajectory.chapters = (job.trajectory.chapters || []).map((c) => ({ ...c, before: Math.min(c.before || 1, next.length) }));
      }
      if (Array.isArray(body.figures)) {
        const oldFigures = job.trajectory.figures || [];
        job.trajectory.figures = body.figures.slice(0, 5).map((f) => {
          const base = Number.isInteger(f?.key) && oldFigures[f.key] ? oldFigures[f.key] : null;
          if (!base) return null;
          return {
            ...base,
            title: clean(f?.title, 60) || base.title,
            note: clean(f?.note, 160),
            after: Math.max(1, Math.min(next.length, Number(f?.after) || 1)),
          };
        }).filter(Boolean);
      } else {
        job.trajectory.figures = (job.trajectory.figures || []).map((f) => ({ ...f, after: Math.min(f.after || 1, next.length) }));
      }
      const check = checkTrajectory(job.trajectory);
      job.trajectory.check = check;
      job.trajectoryCheck = check;
      for (const issue of check.issues) {
        if (issue.stop && next[issue.stop - 1]) next[issue.stop - 1].check = issue.message;
      }
      job.sections = next.length;
      const chars = next.reduce((n, s) => n + (s.title || '').length + (s.detail || '').length + (s.body || []).join('').length + (s.facts || []).reduce((m, f) => m + (f.label || '').length + f.value.length, 0) + (s.aside || '').length, 0);
      job.reading = { minutes: Math.max(5, Math.round(chars / 360)) };
      const editOgName = `trajectory-${job.id}-og.png`;
      const editOg = await renderTrajectoryOg(job.trajectory, path.join(outDir, editOgName), {
        fontPath: await ttfFontPath(),
      });
      if (editOg) job.trajectory.ogImage = `/out/${editOgName}`;
      await writeFile(path.join(outDir, `trajectory-${job.id}.html`), renderTrajectory(job.trajectory, {
        title: job.trajectory.title,
        ogImage: job.trajectory.ogImage,
      }), 'utf8');
      await saveJob(job);
      return send(res, 200, { url: job.urls?.story || '', sections: next.length, check });
    }

    const verifyMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/verify$/);
    if (verifyMatch && req.method === 'POST') {
      const job = jobs.get(verifyMatch[1]);
      if (!job || job.output !== 'trajectory' || !job.trajectory) return send(res, 404, { error: '没有这条轨迹' });
      const body = await readJSON(req);
      const targetUrl = String(body.url || '').trim().slice(0, 800);
      let sourceText = String(body.sourceText || job.sourceText || '').trim().slice(0, 24000);
      let fetched = null;
      if (targetUrl) {
        try {
          fetched = await fetchUrlText(targetUrl);
          sourceText = `来源：${fetched.title}\n链接：${fetched.url}\n\n${fetched.text}\n\n${sourceText}`.slice(0, 24000);
          job.sourceUrl = fetched.url;
        } catch (err) {
          return send(res, 400, { error: `链接抓取失败：${err.message}` });
        }
      }
      if (sourceText.length < 40) {
        return send(res, 200, { needsSources: true, message: '先粘贴参考资料或原文，才能做外部核查。' });
      }
      job.sourceText = sourceText;
      try {
        const cfg = await resolveModelConfig({ sessionId: `ses_${job.id}` });
        if (!cfg.apiKey && cfg.provider !== 'ollama') return send(res, 400, { error: '还没有填 API key' });
        const model = createJobModel(job, cfg);
        pushJobLog(job, '开始核查参考资料');
        const report = await verifyTrajectory(model, { trajectory: job.trajectory, sourceText });
        job.verifyReport = report;
        pushJobLog(job, `核查完成：${report.issues.length} 处问题`);
        await saveJob(job);
        return send(res, 200, { report });
      } catch (err) {
        pushJobLog(job, `核查失败：${err.message}`);
        await saveJob(job);
        return send(res, 500, { error: err.message });
      }
    }

    if (url.pathname === '/api/generate' && req.method === 'POST') {
      const body = await readJSON(req);
      if (body.source === 'builtin') {
        const book = books.find((b) => b.id === body.bookId);
        if (!book) return send(res, 404, { error: '没有这个合集' });
        return send(res, 200, { done: true, url: `/out/${book.file}` });
      }
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const rawText = String(body.text || '');
      const text = rawText.slice(0, MAX_CHAPTER_CHARS);
      const style = ['standard', 'rich', 'minimal'].includes(body.style) ? body.style : 'standard';
      const job = {
        id,
        status: 'running',
        log: [],
        title: body.title || '未命名长文',
        text,
        truncated: rawText.length > MAX_CHAPTER_CHARS,
        style,
        config: {},
        created: Date.now(),
        figures: [],
        ...(body.output === 'report'
          ? {
              output: 'report',
              reportMode: ['brief', 'text'].includes(body.reportMode) ? body.reportMode : 'standard',
              source: body.sourceMeta || null,
              approved: true, // 转写稿已由用户在输入框确认过，报告一键生成、不再停提纲
            }
          : {}),
      };
      if (tooManyRunning(res)) return;
      runningJobs.add(id);
      jobs.set(id, job);
      await saveJob(job);
      spawnClaimed(job, runJob);
      return send(res, 200, { jobId: id, truncated: job.truncated });
    }

    const confirmMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/confirm$/);
    if (confirmMatch && req.method === 'POST') {
      const job = jobs.get(confirmMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status !== 'draft' || runningJobs.has(job.id)) {
        return send(res, 409, { error: '这个任务不在等待确认状态' });
      }
      if (tooManyRunning(res)) return;
      runningJobs.add(job.id);
      let body;
      try {
        body = await readJSON(req);
      } catch (err) {
        runningJobs.delete(job.id);
        throw err;
      }
      if (Array.isArray(body.blocks) && job.script?.blocks) {
        const current = job.script.blocks;
        const next = [];
        for (const b of body.blocks) {
          const rawId = b.id;
          const id = rawId === null || rawId === undefined || rawId === '' ? NaN : Number(rawId);
          const base = Number.isInteger(id) && current[id]
            ? { ...current[id] }
            : { title: '', claim: '', prose: [], definition: '', examples: [], think: '', recap: '', voice: '', visual: '' };
          if (typeof b.title === 'string') base.title = b.title.trim().slice(0, 60);
          if (typeof b.claim === 'string') base.claim = b.claim.trim().slice(0, 120);
          if (!base.title && !base.claim) continue;
          if (!base.title) base.title = base.claim.slice(0, 60);
          if (!base.prose || base.prose.length === 0) base.prose = [base.claim || base.title];
          if (!base.definition) base.definition = base.claim || base.title;
          if (!base.think) base.think = '你能举一个自己的例子吗？';
          if (!base.visual) base.visual = `用一张图说明「${base.claim || base.title}」`;
          next.push(base);
        }
        if (next.length === 0) {
          runningJobs.delete(job.id);
          return send(res, 400, { error: '至少保留一个观点' });
        }
        job.script.blocks = next;
        job.figures = [];
        job.figureLocks = {};
      }
      job.approved = true;
      job.status = 'running';
      job.error = null;
      job.stage = '准备画图';
      await saveJob(job);
      spawnClaimed(job, runJob);
      return send(res, 200, { jobId: job.id });
    }

    const contentMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/content$/);
    if (contentMatch && req.method === 'GET') {
      const job = jobs.get(contentMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      return send(res, 200, { title: job.title, blocks: job.script?.blocks || [] });
    }
    if (contentMatch && req.method === 'POST') {
      const job = jobs.get(contentMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status === 'running' || runningJobs.has(job.id)) {
        return send(res, 409, { error: '这个任务还在跑，稍后再保存' });
      }
      const body = await readJSON(req);
      if (typeof body.title === 'string' && body.title.trim()) {
        job.title = body.title.trim().slice(0, 80);
        if (job.bookId) {
          const book = bookStore.get(job.bookId);
          const chapter = book?.chapters?.find((c) => c.jobId === job.id);
          if (chapter) {
            chapter.title = job.title;
            await saveBook(book);
          }
        }
      }
      if (Array.isArray(body.blocks)) {
        body.blocks.forEach((v, i) => {
          const target = job.script?.blocks?.[i];
          if (!target) return;
          for (const key of ['title', 'claim', 'definition', 'think', 'recap', 'voice']) {
            if (typeof v[key] === 'string') target[key] = v[key].trim().slice(0, 400);
          }
          if (typeof v.prose === 'string') {
            target.prose = v.prose.split(/\n+/).map((x) => x.trim()).filter(Boolean);
          }
          if (typeof v.examples === 'string') {
            target.examples = v.examples.split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 4);
          }
        });
      }
      await saveJob(job);
      await writeJobBook(job);
      return send(res, 200, { url: job.urls.study });
    }

    const figListMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/figures$/);
    if (figListMatch && req.method === 'GET') {
      const job = jobs.get(figListMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      const list = (job.script?.blocks || []).map((block, i) => {
        const figure = job.figures?.[i] || null;
        let svg = '';
        try {
          if (figure) svg = renderFigure(figure).svg;
        } catch {
          svg = '';
        }
        return {
          index: i,
          title: block.title || '',
          claim: block.claim || '',
          type: figure?.type || null,
          variant: figure?.variant || '',
          hasFigure: Boolean(figure),
          locked: Boolean(job.figureLocks?.[i]),
          svg,
        };
      });
      return send(res, 200, { title: job.title, figures: list });
    }

    const lockMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/figures\/(\d+)\/lock$/);
    if (lockMatch && req.method === 'POST') {
      const job = jobs.get(lockMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      const index = Number(lockMatch[2]);
      if (!job.script?.blocks?.[index]) return send(res, 400, { error: '小节不对' });
      const body = await readJSON(req);
      job.figureLocks = job.figureLocks || {};
      if (body.locked) job.figureLocks[index] = true;
      else delete job.figureLocks[index];
      await saveJob(job);
      return send(res, 200, { index, locked: Boolean(job.figureLocks[index]) });
    }

    const altMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/figures\/(\d+)\/alternatives$/);
    if (altMatch && req.method === 'POST') {
      const job = jobs.get(altMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      const index = Number(altMatch[2]);
      const block = job.script?.blocks?.[index];
      if (!block) return send(res, 400, { error: '小节不对' });
      const body = await readJSON(req);
      const note = String(body.note || '').slice(0, 200);
      const requested = String(body.type || '');
      const requestedVariant = String(body.variant || '').slice(0, 20);

      const cfg = await resolveModelConfig({ sessionId: `ses_${job.id}` });
      const model = createModel(cfg);
      const current = job.figures?.[index]?.type;
      const pool = ['architecture', 'sequence', 'state-machine', 'tree', 'scene', 'mind-map', 'matrix', 'flow', 'compare', 'causal-chain', 'concept-map', 'infographic', 'timeline', 'quantity', 'pyramid', 'funnel', 'venn', 'swimlane', 'nested'];
      const picks = requested && pool.includes(requested)
        ? [requested, ...pool.filter((t) => t !== requested).sort(() => Math.random() - 0.5).slice(0, 1)]
        : pool.filter((t) => t !== current).sort(() => Math.random() - 0.5).slice(0, 2);
      const out = [];
      for (const type of picks) {
        try {
          let r = await planFigure(model, block, [], `${note ? `用户希望：${note}。` : ''}请改用 ${type} 图型来表达。${requestedVariant ? `variant 用 ${requestedVariant}。` : ''}`, {
            style: job.style,
            avoid: [current].filter(Boolean),
          });
          if (r.figure && r.figure.type === 'infographic') r.figure = sanitizeFigure(await hydrateInfographic(r.figure));
          if (!r.figure) continue;
          const issues = lintFigure(r.figure, block);
          if (issues.length > 0) continue;
          out.push({ type: r.figure.type, figure: r.figure, svg: renderFigure(r.figure).svg });
        } catch {
          /* 跳过这一个候选 */
        }
      }
      return send(res, 200, { alternatives: out });
    }

    const selMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/figures\/(\d+)\/select$/);
    if (selMatch && req.method === 'POST') {
      const job = jobs.get(selMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      const index = Number(selMatch[2]);
      const body = await readJSON(req);
      if (!body.figure) return send(res, 400, { error: '没有图' });
      if (!Number.isInteger(index) || !job.script?.blocks?.[index]) return send(res, 400, { error: '小节不对' });
      await snapshotJob(job, 'select-figure');
      job.figures[index] = sanitizeFigure(body.figure);
      await writeJobBook(job);
      return send(res, 200, { url: job.urls.study });
    }

    const regenMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/regenerate$/);
    if (regenMatch && req.method === 'POST') {
      const body = await readJSON(req);
      const job = jobs.get(regenMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      if (tooManyRunning(res)) return;
      runningJobs.add(job.id);
      try {
        const scope = body.scope === 'all' ? 'all' : 'figures';
        await snapshotJob(job, scope === 'all' ? 'regen-all' : 'regen-figures');
        if (scope === 'all' && job.mode === 'topic' && job.brief) {
          job.revScript = (job.revScript || 0) + 1;
          job.understanding = null;
          job.script = null;
          job.approved = false;
          job.figureLocks = {};
          job.figures = [];
          job.status = 'running';
          job.stage = '重新规划视觉提纲';
          job.error = null;
          job.cancelRequested = false;
          await saveJob(job);
          spawnClaimed(job, (j, s) => runTopicOutline(j, {}, s));
          return send(res, 200, { jobId: job.id, scope, mode: 'topic' });
        }
        if (scope === 'all') {
          job.revScript = (job.revScript || 0) + 1;
          job.understanding = null;
          job.script = null;
          job.approved = false;
          job.figureLocks = {};
          job.figures = [];
        } else {
          const locks = job.figureLocks || {};
          job.figures = (job.figures || []).map((f, i) => (locks[i] ? f : null));
        }
        job.revFigure = (job.revFigure || 0) + 1;
        job.status = 'running';
        job.error = null;
        job.cancelRequested = false;
        job.stage = '准备';
        await saveJob(job);
        spawnClaimed(job, runJob);
        return send(res, 200, { jobId: job.id, scope });
      } catch (err) {
        runningJobs.delete(job.id);
        throw err;
      }
    }

    const resumeMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/resume$/);
    if (resumeMatch && req.method === 'POST') {
      const job = jobs.get(resumeMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status === 'done' && job.urls) return send(res, 200, { ok: true, status: 'done' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      if (tooManyRunning(res)) return;
      runningJobs.add(job.id);
      if (job.mode === 'topic' && !job.script) {
        job.cancelRequested = false;
        if (job.output === 'trajectory') spawnClaimed(job, (j, s) => runTopicTrajectory(j, {}, s));
        else if (job.brief) spawnClaimed(job, (j, s) => runTopicOutline(j, {}, s));
        else spawnClaimed(job, runTopicResearch);
        return send(res, 200, { jobId: job.id });
      }
      job.cancelRequested = false;
      spawnClaimed(job, runJob);
      return send(res, 200, { jobId: job.id });
    }

    const cancelMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/cancel$/);
    if (cancelMatch && req.method === 'POST') {
      const job = jobs.get(cancelMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status !== 'running' && !runningJobs.has(job.id)) return send(res, 400, { error: '这个任务没有在跑' });
      job.cancelRequested = true;
      jobAborts.get(job.id)?.abort();
      job.log = job.log || [];
      job.log.push(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })} 收到取消请求，进行中的模型调用会立即中止`);
      await saveJob(job);
      return send(res, 200, { ok: true, cancelRequested: true });
    }

    const snapsMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/snapshots$/);
    if (snapsMatch && req.method === 'GET') {
      const items = await listJobSnapshots(snapsMatch[1]);
      return send(res, 200, { items });
    }

    const undoMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)\/undo$/);
    if (undoMatch && req.method === 'POST') {
      const job = jobs.get(undoMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (job.status === 'running' || runningJobs.has(job.id)) return send(res, 409, { error: '这个任务还在跑' });
      try {
        const body = await readJSON(req).catch(() => ({}));
        const restored = await restoreLatestJobSnapshot(job.id, String(body.file || ''));
        await writeJobOutput(restored.job);
        let bookUrl = null;
        if (restored.job.bookId) {
          const book = bookStore.get(restored.job.bookId);
          if (book) {
            const cfg = await resolveModelConfig();
            await assembleBook(book, cfg);
            bookUrl = book.url;
          }
        }
        return send(res, 200, {
          jobId: restored.job.id,
          reason: restored.reason,
          url: restored.job.urls?.doc || restored.job.urls?.study,
          bookUrl,
        });
      } catch (err) {
        return send(res, 404, { error: err.message });
      }
    }

    const jobMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)$/);
    if (jobMatch && req.method === 'GET') {
      const job = jobs.get(jobMatch[1]);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      return send(res, 200, {
        id: job.id,
        title: job.title,
        mode: job.mode || 'chapter',
        output: job.output || 'webdoc',
        brief: job.brief || null,
        topic: job.topic || '',
        audience: job.audience || '',
        sectionCount: job.sectionCount || 0,
        status: job.status,
        log: job.log,
        urls: job.urls,
        pages: job.pages,
        sections: job.sections || job.pages?.study || 0,
        trajectory: job.trajectory ? { theme: job.trajectory.theme, range: job.trajectory.range, stops: job.trajectory.stops?.length || 0 } : null,
        trajectoryCheck: job.trajectoryCheck || null,
        verifyReport: job.verifyReport || null,
        sourceText: job.sourceText ? job.sourceText.slice(0, 20000) : '',
        sourceUrl: job.sourceUrl || '',
        trajectoryWarnings: job.trajectoryWarnings || null,
        qiniuUrl: job.qiniu?.url || '',
        reading: job.reading || null,
        warnings: job.warnings,
        error: job.error,
        review: job.review || null,
        claims: job.claims || [],
        calls: job.calls || 0,
        http: job.stats?.http || 0,
        stage: job.stage || '',
        progress: job.progress || null,
        truncated: Boolean(job.truncated),
        cancelRequested: Boolean(job.cancelRequested),
        blocks: job.status === 'draft' ? job.script?.blocks || [] : undefined,
      });
    }

    const deleteJobMatch = url.pathname.match(/^\/api\/job\/([a-z0-9]+)$/);
    if (deleteJobMatch && req.method === 'DELETE') {
      const id = deleteJobMatch[1];
      const job = jobs.get(id);
      if (!job) return send(res, 404, { error: '没有这个任务' });
      if (runningJobs.has(id) || job.status === 'running') {
        return send(res, 409, { error: '这个任务还在跑，先取消再删' });
      }
      job.deleted = true;
      jobs.delete(id);
      await rm(path.join(jobsDir, `${id}.json`), { force: true }).catch(() => {});
      await rm(path.join(snapshotsDir, id), { recursive: true, force: true }).catch(() => {});
      for (const name of [
        `generated-${id}-study.html`,
        `generated-${id}-commute.html`,
        `trajectory-${id}.html`,
        `trajectory-${id}-og.png`,
      ]) {
        await rm(path.join(outDir, name), { force: true }).catch(() => {});
      }
      for (const book of bookStore.values()) {
        const chapter = (book.chapters || []).find((c) => c.jobId === id);
        if (chapter) {
          chapter.missing = true;
          await saveBook(book);
        }
      }
      return send(res, 200, { ok: true });
    }

    const deleteBookMatch = url.pathname.match(/^\/api\/book\/([a-z0-9]+)$/);
    if (deleteBookMatch && req.method === 'DELETE') {
      const id = deleteBookMatch[1];
      const book = bookStore.get(id);
      if (!book) return send(res, 404, { error: '没有这个合集' });
      if (runningBooks.has(id) || book.status === 'running') {
        return send(res, 409, { error: '这个合集还在生成，先取消再删' });
      }
      bookStore.delete(id);
      await rm(path.join(booksDir, `${id}.json`), { force: true }).catch(() => {});
      for (const name of [`book-${id}.html`, `book-${id}-markdown.zip`, `book-${id}-folio-layout.zip`]) {
        await rm(path.join(outDir, name), { force: true }).catch(() => {});
      }
      return send(res, 200, { ok: true });
    }

    if (url.pathname === '/api/cache' && req.method === 'GET') {
      let files = 0;
      let bytes = 0;
      try {
        for (const name of await readdir(cacheDir)) {
          try {
            const info = await stat(path.join(cacheDir, name));
            if (info.isFile()) {
              files += 1;
              bytes += info.size;
            }
          } catch {
            /* skip */
          }
        }
      } catch {
        /* empty */
      }
      return send(res, 200, { files, bytes });
    }

    if (url.pathname === '/api/cache' && req.method === 'DELETE') {
      let removed = 0;
      try {
        for (const name of await readdir(cacheDir)) {
          await rm(path.join(cacheDir, name), { force: true, recursive: true }).catch(() => {});
          removed += 1;
        }
      } catch {
        /* empty */
      }
      return send(res, 200, { ok: true, removed });
    }

    if (url.pathname === '/api/backup' && req.method === 'GET') {
      const cfg = await loadConfig();
      const redact = url.searchParams.get('redact') === '1';
      const scrub = (value) => {
        if (!value || typeof value !== 'object') return value;
        const clone = JSON.parse(JSON.stringify(value));
        const kill = (node) => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) { node.forEach(kill); return; }
          for (const key of Object.keys(node)) {
            if (key === 'apiKey' || key === 'secretKey' || key === 'accessKey' || key === 'folioToken' || key === 'token') {
              if (typeof node[key] === 'string' && node[key]) node[key] = '';
            } else {
              kill(node[key]);
            }
          }
        };
        kill(clone);
        return clone;
      };
      const outConfig = redact ? scrub(cfg) : cfg;
      const outJobs = redact ? [...jobs.values()].map(scrub) : [...jobs.values()];
      const payload = {
        version: 1,
        redacted: redact,
        exportedAt: new Date().toISOString(),
        config: outConfig,
        library: [...bookStore.values()]
          .sort((a, b) => (b.created || 0) - (a.created || 0))
          .map((b) => ({
            id: b.id,
            title: b.title,
            status: b.status,
            chapters: b.chapters.length,
            pages: b.pages || 0,
            sections: b.sections || b.pages || 0,
            current: b.current || 0,
            stage: b.stage || '',
            error: b.error || null,
            url: b.url,
            created: b.created,
            stats: b.stats || null,
            chapterJobs: (b.chapters || []).map((c) => ({ id: c.jobId, title: c.title, status: c.status, stats: jobs.get(c.jobId)?.stats || null })),
          })),
        jobs: outJobs,
        books: redact ? [...bookStore.values()].map(scrub) : [...bookStore.values()],
      };
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="illustrated-book-backup${redact ? '-redacted' : ''}.json"`,
        'cache-control': 'no-store',
      });
      return res.end(JSON.stringify(payload, null, 2));
    }

    if (url.pathname === '/api/restore' && req.method === 'POST') {
      if (runningJobs.size > 0 || runningBooks.size > 0) {
        return send(res, 409, { error: '还有任务在生成，先等它结束再恢复备份' });
      }
      const body = await readJSON(req, 50 * 1024 * 1024);
      if (!body || typeof body !== 'object') throw new Error('备份文件格式不对');
      if (body.config && typeof body.config === 'object') {
        await saveConfig(body.config);
      }
      let restored = 0;
      if (Array.isArray(body.jobs)) {
        await mkdir(jobsDir, { recursive: true });
        for (const job of body.jobs) {
          if (!job || !job.id) continue;
          if (job.status === 'running') {
            job.status = 'error';
            job.error = '从备份恢复，任务未在运行';
            job.log = [...(job.log || []), '从备份恢复，任务未在运行，可点「从断点继续」'];
          }
          jobs.set(job.id, job);
          await saveJob(job);
          restored += 1;
        }
      }
      let restoredBooks = 0;
      if (Array.isArray(body.books)) {
        await mkdir(booksDir, { recursive: true });
        for (const book of body.books) {
          if (!book || !book.id) continue;
          if (book.status === 'running') {
            book.status = 'error';
            book.error = '从备份恢复，生成长文未在运行';
            book.log = [...(book.log || []), '从备份恢复，生成长文未在运行，可点「继续」'];
          }
          bookStore.set(book.id, book);
          await saveBook(book);
          restoredBooks += 1;
        }
      }
      return send(res, 200, { ok: true, jobs: restored, books: restoredBooks });
    }

    send(res, 404, { error: 'not found' });
  } catch (err) {
    console.error(`[${req.method} ${req.url}] ${err.message}`);
    if (!res.headersSent) {
      send(res, 500, { error: err.message });
    } else {
      res.end();
    }
  }
});

await mkdir(outDir, { recursive: true });
await backupData();
await loadJobs();
await loadBooks();
await ensureAssets();
await refreshDocs();
server.listen(PORT, '127.0.0.1', () => {
  console.log(`图解长文工作台：http://127.0.0.1:${PORT}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`收到 ${signal}，正在关闭服务…`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2500).unref();
  });
}
