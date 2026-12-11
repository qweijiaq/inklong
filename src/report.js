/**
 * 精读报告排版：把视频/文章转写经「理解→讲稿→图」的产物，排成可扫读、可精读的 HTML 报告。
 * 两种模式：standard（逐节精读）/ brief（速览要点）。图复用我们的手绘 SVG + 场景生图。
 * 独立于 webdoc（教学式长文），卷面更紧凑、偏"摘要报告"。
 */
import { figureBlock } from './webdoc.js';
import { readAssistHtml, readAssistScript } from './read-assist.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function standardBody(sections) {
  return sections.map((s, i) => {
    const fig = s.figure ? figureBlock(s.figure, s.title || s.claim || '', s.id) : '';
    return `<section class="rp-section" id="sec-${i}" data-idx="${i}">
      <div class="rp-sec-head">
        <span class="rp-no">${esc(s.number || '')}</span>
        <h2 data-edit="title">${esc(s.title || '')}</h2>
      </div>
      ${s.claim ? `<p class="rp-claim" data-edit="claim">${esc(s.claim)}</p>` : ''}
      ${fig}
      <div class="rp-prose" data-edit="prose">${(s.prose || []).map((p) => `<p>${esc(p)}</p>`).join('')}</div>
      ${s.definition ? `<div class="rp-def"><b>要点</b><span data-edit="definition">${esc(s.definition)}</span></div>` : ''}
      ${s.remember ? `<div class="rp-remember" data-edit="recap">${esc(s.remember)}</div>` : ''}
      ${s.check ? `<p class="rp-check">${esc(s.check)}</p>` : ''}
    </section>`;
  }).join('');
}

function briefBody(sections) {
  // 速览：每节压成一行主张 + 可选图，整体更短。
  const items = sections.map((s, i) => `<li>
    <div class="rp-brief-claim"><span class="rp-no">${esc(s.number || String(i + 1))}</span>${esc(s.claim || s.title || '')}</div>
    ${s.remember ? `<div class="rp-brief-note">${esc(s.remember)}</div>` : ''}
  </li>`).join('');
  const figs = sections.filter((s) => s.figure).slice(0, 3)
    .map((s, i) => figureBlock({ ...s.figure, no: String(i + 1) }, s.title || '', `b-${i}`)).join('');
  return `<ol class="rp-brief-list">${items}</ol>
    ${figs ? `<div class="rp-brief-figs"><div class="rp-kicker">几张关键的图</div>${figs}</div>` : ''}`;
}

export function renderReport(doc, meta = {}) {
  const mode = ['brief', 'text'].includes(meta.mode) ? meta.mode : 'standard';
  const kicker = mode === 'brief' ? '速览报告' : mode === 'text' ? '纯文字报告' : '精读报告';
  const title = meta.title || doc.title || '阅读报告';
  const sections = doc.sections || [];
  const rawSource = String(meta.sourceUrl || '');
  const sourceHref = /^https?:\/\/[^\s"']+$/i.test(rawSource.trim()) ? rawSource.trim() : '';
  const sourceCell = sourceHref
    ? `<a class="rp-source-link" href="${esc(sourceHref)}" target="_blank" rel="noopener" title="${esc(rawSource)}">查看原来源 ↗</a>`
    : esc(rawSource);
  const sourceLine = [meta.platformName, sourceCell].filter(Boolean).join(' · ');
  const dek = meta.dek || doc.dek || '';
  const readMin = doc.meta?.readMinutes || 5;
  // 只有独立发布页（带 jobId）才开启编辑/导出；嵌入式渲染不注入。
  const jobId = meta.jobId || '';
  const editable = Boolean(jobId) && mode !== 'brief';

  // 4 节以上给一个默认折叠的目录，不占正文宽度
  const toc = mode === 'brief' || sections.length < 4 ? '' : `<details class="rp-toc">
    <summary>本篇目录 · ${sections.length} 节</summary>
    <ol>${sections.map((sec, i) => `<li><a href="#sec-${i}">${esc(sec.title || sec.claim || `第 ${i + 1} 节`)}</a></li>`).join('')}</ol>
  </details>`;
  const sources = (doc.sources || []).map((s) => `<li>${esc(s.title)}${s.note ? `<span>${esc(s.note)}</span>` : ''}</li>`).join('');
  const uncertain = (doc.uncertain || []).map((u) => `<p>${esc(u)}</p>`).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(dek)}">
<meta name="theme-color" content="#f6f4ee">
<link rel="stylesheet" href="report.css">
</head>
<body data-mode="${mode}"${editable ? ` data-job="${esc(jobId)}"` : ''}>
<div class="read-progress" aria-hidden="true"><i></i></div>
${editable ? `<div class="rp-tools" id="rp-tools">
  <button type="button" class="rp-tool" id="rp-edit">编辑</button>
  <button type="button" class="rp-tool" id="rp-export">导出长图</button>
</div>
<div class="rp-editbar" id="rp-editbar" hidden>
  <span class="rp-editbar__hint" id="rp-editbar-hint">点标题、主张或正文即可改</span>
  <button type="button" class="rp-tool rp-tool--primary" id="rp-save">保存并重生成</button>
  <button type="button" class="rp-tool" id="rp-cancel">取消</button>
</div>` : ''}
<main class="rp">
  <header class="rp-hero">
    <div class="rp-kicker">${kicker}</div>
    <h1${editable ? ' data-edit="title"' : ''}>${esc(title)}</h1>
    ${dek ? `<p class="rp-dek">${esc(dek)}</p>` : ''}
    <div class="rp-meta">
      <span>${sections.length} 节</span>
      <span>约 ${readMin} 分钟</span>
      ${sourceLine ? `<span>${sourceLine}</span>` : ''}
    </div>
  </header>
  ${toc}
  <article class="rp-body">
    ${mode === 'brief' ? briefBody(sections) : standardBody(sections)}
  </article>
  ${(sources || uncertain) ? `<footer class="rp-sources">
    <div class="rp-kicker">来源与说明</div>
    ${sources ? `<ul>${sources}</ul>` : ''}
    ${uncertain ? `<div class="rp-uncertain"><b>待核实</b>${uncertain}</div>` : ''}
  </footer>` : ''}
</main>
${readAssistHtml()}
<script>
(() => {${readAssistScript}
})();
</script>
<script>
(() => {
  const bar = document.querySelector('.read-progress i');
  if (bar) {
    let tick = false;
    addEventListener('scroll', () => {
      if (tick) return;
      tick = true;
      requestAnimationFrame(() => {
        const h = document.documentElement;
        const p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight);
        bar.style.transform = 'scaleX(' + Math.min(1, Math.max(0, p)) + ')';
        tick = false;
      });
    }, { passive: true });
  }
${editable ? `
  const jobId = document.body.dataset.job;
  const editBtn = document.getElementById('rp-edit');
  const bar2 = document.getElementById('rp-editbar');
  const hint = document.getElementById('rp-editbar-hint');
  const saveBtn = document.getElementById('rp-save');
  const cancelBtn = document.getElementById('rp-cancel');
  let editing = false;
  let snapshot = '';
  let armed = false;
  const DEFAULT_HINT = '点标题、主张或正文即可改';
  const editableEls = () => [...document.querySelectorAll('[data-edit]')];
  const grab = () => editableEls().map((el) => el.innerHTML).join('\u0001');
  function setEditing(on) {
    editing = on;
    document.body.classList.toggle('is-editing', on);
    bar2.hidden = !on;
    editBtn.textContent = on ? '编辑中…' : '编辑';
    editBtn.disabled = on;
    editableEls().forEach((el) => { el.contentEditable = on ? 'true' : 'false'; });
    if (on) { snapshot = grab(); armed = false; hint.textContent = DEFAULT_HINT; cancelBtn.textContent = '放弃修改'; }
  }
  // 放弃修改：没动过就直接退出，动过就二次确认后用快照还原，不整页刷新
  function exitEditing() {
    if (grab() === snapshot) { setEditing(false); return; }
    if (!armed) {
      armed = true;
      hint.textContent = '有未保存的修改，再点一次确认丢弃';
      cancelBtn.textContent = '确认丢弃';
      setTimeout(() => { armed = false; cancelBtn.textContent = '放弃修改'; hint.textContent = DEFAULT_HINT; }, 4000);
      return;
    }
    const parts = snapshot.split('\u0001');
    editableEls().forEach((el, i) => { if (parts[i] !== undefined) el.innerHTML = parts[i]; });
    setEditing(false);
  }
  editBtn.addEventListener('click', () => setEditing(true));
  cancelBtn.addEventListener('click', exitEditing);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && editing) exitEditing(); });
  saveBtn.addEventListener('click', async () => {
    const blocks = [];
    document.querySelectorAll('.rp-section').forEach((sec) => {
      const idx = Number(sec.dataset.idx);
      const t = sec.querySelector('[data-edit="title"]');
      const c = sec.querySelector('[data-edit="claim"]');
      const p = sec.querySelector('[data-edit="prose"]');
      const d = sec.querySelector('[data-edit="definition"]');
      const r = sec.querySelector('[data-edit="recap"]');
      blocks[idx] = {
        title: t ? t.textContent.trim() : '',
        claim: c ? c.textContent.trim() : '',
        prose: p ? [...p.querySelectorAll('p')].map((x) => x.textContent.trim()).filter(Boolean).join('\\n') : '',
        definition: d ? d.textContent.trim() : '',
        recap: r ? r.textContent.trim() : '',
      };
    });
    const newTitle = document.querySelector('.rp-hero h1').textContent.trim();
    saveBtn.disabled = true; saveBtn.textContent = '保存中…'; hint.textContent = '正在重新生成页面…';
    try {
      const res = await fetch('/api/job/' + jobId + '/content', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: newTitle, blocks: blocks.filter(Boolean) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || ('HTTP ' + res.status));
      hint.textContent = '已保存，正在刷新…';
      // 嵌在工作台编辑器 iframe 里时，通知父页面重拉左侧表单，避免两边各改各的
      if (window.parent && window.parent !== window) {
        try { window.parent.postMessage({ type: 'mojuan:saved', jobId }, '*'); } catch {}
      }
      setTimeout(() => location.reload(), 500);
    } catch (e) {
      saveBtn.disabled = false; saveBtn.textContent = '保存并重生成'; hint.textContent = '保存失败：' + e.message;
    }
  });
  function rpToast(msg, bad) {
    let t = document.getElementById('rp-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'rp-toast';
      t.className = 'rp-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.toggle('is-bad', Boolean(bad));
    t.classList.add('is-on');
    clearTimeout(t.__timer);
    t.__timer = setTimeout(() => t.classList.remove('is-on'), 3200);
  }
  document.getElementById('rp-export').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = '生成中…';
    try {
      const res = await fetch('/api/job/' + jobId + '/longimage', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || ('HTTP ' + res.status));
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (document.querySelector('.rp-hero h1').textContent.trim() || 'report') + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      btn.textContent = '已导出'; setTimeout(() => { btn.disabled = false; btn.textContent = label; }, 1500);
    } catch (err) {
      btn.disabled = false; btn.textContent = label; rpToast('导出失败：' + err.message, true);
    }
  });
` : ''}
})();
</script>
</body>
</html>`;
}
