const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const state = {
  providers: [],
  config: null,
  books: [],
  jobs: [],
  source: 'topic',
  mode: 'trajectory',
  shelfFilter: 'all',
  runTimer: null,
  av: null,
  maxRunning: 2,
};

const ui = {};

async function api(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error('连接本地服务失败：请确认工作台服务在运行（没有断开或重启），再重试。');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 ${res.status}`);
  return data;
}

// 所有 ui-select 共享一个 document 级点击代理，避免每个实例 addEventListener 泄漏
const openSelects = new Set();
function closeAllOpenSelects() {
  for (const close of [...openSelects]) {
    if (!close._host || !close._host.isConnected) {
      openSelects.delete(close);
      continue;
    }
    close();
  }
}
document.addEventListener('click', closeAllOpenSelects);

function makeSelect(host, { items, value, onChange, label, search: withSearch = true }) {
  host.classList.add('ui-select');
  host.innerHTML = `
    <button type="button" class="ui-select__btn" aria-haspopup="listbox" aria-expanded="false">
      <span class="ui-select__val"></span>
      <span class="ui-select__caret" aria-hidden="true"></span>
    </button>
    <div class="ui-select__menu" hidden>
      <input type="search" class="ui-select__search" placeholder="搜索…" aria-label="搜索选项" />
      <div class="ui-select__list" role="listbox"></div>
    </div>`;

  const btn = host.querySelector('.ui-select__btn');
  const val = host.querySelector('.ui-select__val');
  const menu = host.querySelector('.ui-select__menu');
  const search = host.querySelector('.ui-select__search');
  const listEl = host.querySelector('.ui-select__list');
  let list = items || [];
  let current = value;
  if (label) btn.setAttribute('aria-label', label);
  if (host.id) btn.id = `${host.id}-btn`;

  const labelOf = (v) => (list.find((i) => i.value === v) || {}).label;
  const filtered = () => {
    const q = search.value.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) => String(i.label).toLowerCase().includes(q) || String(i.value).toLowerCase().includes(q),
    );
  };

  function renderOptions() {
    const choices = filtered();
    listEl.innerHTML = choices.length
      ? choices
          .map(
            (i) =>
              `<button type="button" role="option" aria-selected="${i.value === current}" class="ui-select__opt${i.value === current ? ' is-on' : ''}" data-v="${escText(i.value)}">${escText(i.label)}</button>`,
          )
          .join('')
      : '<div class="ui-select__empty">没有匹配项</div>';
    search.hidden = !withSearch || list.length <= 8;
  }

  function paint() {
    val.textContent = labelOf(current) || '请选择';
    renderOptions();
  }

  function close() {
    if (menu.hidden) {
      openSelects.delete(close);
      return;
    }
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    openSelects.delete(close);
  }
  close._host = host;

  function open() {
    closeAllOpenSelects();
    menu.hidden = false;
    // 靠近视口底部时向上展开，否则菜单会被屏幕边缘裁掉
    const rect = btn.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    menu.classList.toggle('is-up', below < 240 && rect.top > below);
    openSelects.add(close);
    btn.setAttribute('aria-expanded', 'true');
    search.value = '';
    renderOptions();
    if (!search.hidden) search.focus();
    else listEl.querySelector('.ui-select__opt.is-on, .ui-select__opt')?.focus();
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (menu.hidden) open();
    else close();
  });

  btn.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      open();
      listEl.querySelector('.ui-select__opt')?.focus();
    } else if (e.key === 'Escape') {
      close();
    }
  });

  search.addEventListener('input', renderOptions);

  menu.addEventListener('click', (e) => e.stopPropagation());

  listEl.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-v]');
    if (!opt) return;
    current = opt.dataset.v;
    close();
    paint();
    onChange?.(current);
  });

  menu.addEventListener('keydown', (e) => {
    const options = [...listEl.querySelectorAll('.ui-select__opt')];
    const index = options.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? Math.min(index + 1, options.length - 1) : Math.max(index - 1, 0);
      options[next]?.focus();
    } else if (e.key === 'Enter' && document.activeElement?.dataset?.v !== undefined) {
      e.preventDefault();
      document.activeElement.click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
      btn.focus();
    }
  });

  host._set = (nextItems, nextValue) => {
    list = nextItems;
    if (nextValue !== undefined) current = nextValue;
    if (!list.some((i) => i.value === current)) current = list[0]?.value;
    paint();
    if (!menu.hidden) renderOptions();
  };
  host._value = () => current;

  renderOptions();
  paint();
  return host;
}

function nativeOptions(select) {
  return [...select.options].map((o) => ({ value: o.value, label: o.textContent.trim() }));
}

function upgradeSelect(select) {
  if (!select || select.dataset.upgraded || select.multiple) return;
  select.dataset.upgraded = '1';
  const label = (select.getAttribute('aria-label') || select.labels?.[0]?.textContent || '').replace(/\s+/g, ' ').trim();
  const host = document.createElement('div');
  host.className = 'select-host';
  select.parentNode.insertBefore(host, select.nextSibling);
  select.classList.add('select-native');

  makeSelect(host, {
    items: nativeOptions(select),
    value: select.value,
    label,
    search: false,
    onChange: (value) => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
  });

  const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(select, 'value', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(value) {
      desc.set.call(this, value);
      host._set(nativeOptions(select), value);
    },
  });

  new MutationObserver(() => host._set(nativeOptions(select), select.value))
    .observe(select, { childList: true, subtree: true });

  // 原生 <select> 被藏起来后，<label for> 会点了没反应，转发给自定义按钮
  const btn = host.querySelector('.ui-select__btn');
  if (btn && select.id) {
    document.querySelectorAll(`label[for="${select.id}"]`).forEach((lb) => {
      lb.style.cursor = 'pointer';
      lb.addEventListener('click', (e) => {
        e.preventDefault();
        btn.click();
      });
    });
  }
}

function upgradeAllSelects(root = document) {
  if (root.matches?.('select')) upgradeSelect(root);
  root.querySelectorAll?.('select:not([data-upgraded])').forEach(upgradeSelect);
}

// 只处理新增节点、且仅在子树里真的有 select 时才扫描（动态模板注入的 select 需要升级）
new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (!node.matches?.('select') && !node.querySelector?.('select')) continue;
      upgradeAllSelects(node);
    }
  }
}).observe(document.body, { childList: true, subtree: true });
upgradeAllSelects();

let modalClose = null;
let toastTimer = null;

function showModal({ title, message, kicker = '提示', okText = '确定', cancelText = '取消', confirm = false, danger = false }) {
  if (modalClose) modalClose(false, true);
  const root = $('#ui-modal');
  if (!root) return Promise.resolve(false);
  const body = $('#ui-modal-body');
  const titleEl = $('#ui-modal-title');
  const kickerEl = $('#ui-modal-kicker');
  const ok = root.querySelector('[data-modal-ok]');
  const cancel = root.querySelector('[data-modal-cancel]');
  const returnFocus = document.activeElement;

  titleEl.textContent = title || '';
  body.textContent = message || '';
  kickerEl.textContent = kicker;
  ok.textContent = okText;
  cancel.textContent = cancelText;
  cancel.hidden = !confirm;
  ok.classList.toggle('danger', danger);
  document.body.classList.add('modal-open');
  root.hidden = false;
  requestAnimationFrame(() => root.classList.add('is-open'));

  return new Promise((resolve) => {
    const finish = (value) => {
      root.classList.remove('is-open');
      document.body.classList.remove('modal-open');
      document.removeEventListener('keydown', onKey, true);
      window.setTimeout(() => { if (!root.classList.contains('is-open')) root.hidden = true; }, 160);
      modalClose = null;
      resolve(value);
      if (returnFocus && returnFocus.focus) window.setTimeout(() => returnFocus.focus(), 0);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      } else if (e.key === 'Enter' && document.activeElement !== cancel) {
        e.preventDefault();
        // 危险操作（删除等）不允许 Enter 直接确认，必须显式点击（或空格）
        if (!danger) finish(true);
      } else if (e.key === 'Tab') {
        // 简单焦点陷阱：只在弹窗内的两个按钮之间循环
        const focusables = [ok, cancel].filter((el) => el && !el.hidden);
        if (focusables.length === 0) return;
        e.preventDefault();
        const idx = focusables.indexOf(document.activeElement);
        const next = focusables[(idx + (e.shiftKey ? focusables.length - 1 : 1)) % focusables.length];
        next.focus();
      }
    };
    modalClose = finish;
    ok.onclick = () => finish(true);
    cancel.onclick = () => finish(false);
    root.querySelector('[data-modal-close]').onclick = () => finish(false);
    document.addEventListener('keydown', onKey, true);
    ok.focus();
  });
}

function uiAlert(message, opts = {}) {
  return showModal({ title: '提示', kicker: '提示', message, okText: '知道了', ...opts });
}

function uiConfirm(message, opts = {}) {
  return showModal({ title: '确认操作', kicker: '确认', message, confirm: true, ...opts });
}

function uiToast(message, type = 'ok') {
  const el = $('#ui-toast');
  if (!el) return;
  el.textContent = message;
  el.dataset.type = type;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('is-on'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-on');
    setTimeout(() => { el.hidden = true; }, 180);
  }, 2800);
}

// URL 插值防护：拒绝 javascript:/data:/vbscript: 之类协议
function safeHref(url) {
  const s = String(url == null ? '' : url).trim();
  if (!s) return '';
  const squashed = s.replace(/[\s\x00-\x1f]+/g, '');
  if (/^(javascript|data|vbscript):/i.test(squashed)) return '';
  return s;
}

function openExternal(url) {
  const href = safeHref(url);
  if (href) window.open(href, '_blank', 'noopener');
  return Boolean(href);
}

// 弹层焦点陷阱：与 ui-modal 内的 Tab 循环同思路，按面板收集可聚焦元素
function makeFocusTrap(panel) {
  return (e) => {
    if (e.key !== 'Tab' || panel.hidden) return;
    const items = [...panel.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]')]
      .filter((el) => el.offsetWidth || el.offsetHeight || el === document.activeElement);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (!panel.contains(active)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
}

let trajectoryEditId = null;
let trajDirty = false;
let trajStops = 0;

function setTrajDirty(on) {
  trajDirty = Boolean(on);
  paintTrajMsg();
}

function paintTrajMsg() {
  const el = $('#traj-editor-msg');
  if (!el) return;
  const n = $('#traj-editor-list')?.querySelectorAll('.traj-edit-row').length ?? trajStops;
  el.textContent = trajDirty ? `有未保存修改 · 共 ${n} 站` : `共 ${n} 站`;
}

// 站号跟着顺序走，用户才不会数错行
function renumberStops() {
  const rows = [...($('#traj-editor-list')?.querySelectorAll('.traj-edit-row') || [])];
  rows.forEach((row, i) => {
    const badge = row.querySelector('.stop-no');
    if (badge) badge.textContent = pad2(i + 1);
    row.querySelectorAll('[aria-label]').forEach((el) => {
      el.setAttribute('aria-label', el.getAttribute('aria-label').replace(/第 \d+ 站/, `第 ${i + 1} 站`));
    });
  });
  paintTrajMsg();
}

const cell = (label, inner) => `<label class="traj-cell"><span class="traj-cell__k">${label}</span>${inner}</label>`;
const pad2 = (n) => String(n).padStart(2, '0');

function trajectoryEditRow(stop = {}, key = '', index = 0) {
  const value = (name) => escText(stop[name] || '');
  return `<div class="traj-edit-row" data-key="${key}">
    <span class="stop-no" aria-hidden="true">${pad2(index + 1)}</span>
    ${cell('年份', `<input class="ui-input" data-f="date" value="${value('date')}" placeholder="如 1079" aria-label="第 ${index + 1} 站年份" />`)}
    ${cell('地点', `<input class="ui-input" data-f="place" value="${value('place')}" placeholder="地点" aria-label="第 ${index + 1} 站地点" />`)}
    ${cell('标题', `<input class="ui-input" data-f="title" value="${value('title')}" placeholder="标题" aria-label="第 ${index + 1} 站标题" />`)}
    ${cell('细节', `<textarea class="ui-input" data-f="detail" placeholder="一到两句具体细节" aria-label="第 ${index + 1} 站细节">${value('detail')}</textarea>`)}
    ${cell('亮点数字', `<input class="ui-input" data-f="number" value="${value('number')}" placeholder="数字" aria-label="第 ${index + 1} 站亮点数字" />`)}
    <div class="row-actions">
      <button type="button" data-move="-1" aria-label="上移">↑</button>
      <button type="button" data-move="1" aria-label="下移">↓</button>
      <button type="button" data-del aria-label="删除">×</button>
    </div>
  </div>`;
}

function trajectoryChapterRow(chapter = {}) {
  const v = (name) => escText(chapter[name] || '');
  return `<div class="traj-edit-chapter">
    ${cell('章节名', `<input class="ui-input" data-c="label" value="${v('label')}" placeholder="章节名" aria-label="章节名" />`)}
    ${cell('时间范围', `<input class="ui-input" data-c="range" value="${v('range')}" placeholder="时间范围" aria-label="时间范围" />`)}
    ${cell('位于第几站前', `<input class="ui-input" data-c="before" type="number" min="1" value="${v('before') || 1}" aria-label="放在第几站前" />`)}
    ${cell('本章概述', `<textarea class="ui-input" data-c="note" placeholder="一句本章内容" aria-label="本章内容">${v('note')}</textarea>`)}
    ${cell('题记', `<textarea class="ui-input" data-c="quote" placeholder="题记（可空）" aria-label="题记">${v('quote')}</textarea>`)}
    ${cell('出处', `<input class="ui-input" data-c="quoteBy" value="${v('quoteBy')}" placeholder="出处" aria-label="出处" />`)}
    <div class="row-actions"><button type="button" data-chapter-del aria-label="删除章节">×</button></div>
  </div>`;
}

function trajectoryFigureRow(figure = {}, key = '') {
  const v = (name) => escText(figure[name] || '');
  return `<div class="traj-edit-figure" data-key="${key}">
    ${cell('类型', `<span class="fig-kind">${escText(figure.type || 'figure')}</span>`)}
    ${cell('图解标题', `<input class="ui-input" data-g="title" value="${v('title')}" placeholder="图解标题" aria-label="图解标题" />`)}
    ${cell('图下说明', `<textarea class="ui-input" data-g="note" placeholder="图下说明" aria-label="图下说明">${v('note')}</textarea>`)}
    ${cell('位于第几站后', `<input class="ui-input" data-g="after" type="number" min="1" value="${v('after') || 1}" aria-label="放在第几站后" />`)}
    <div class="row-actions"><button type="button" data-figure-del aria-label="删除图解">×</button></div>
  </div>`;
}

const TRAJ_HEADS = {
  stops: ['站', '年份', '地点', '标题', '细节', '亮点数字', ''],
  chapters: ['章节名', '时间范围', '位于第几站前', '本章概述', '题记', '出处', ''],
  figures: ['类型', '图解标题', '图下说明', '位于第几站后', ''],
};

function trajHead(tab) {
  const cells = TRAJ_HEADS[tab] || [];
  return `<div class="traj-edit-head traj-edit-head--${tab}" aria-hidden="true">${cells
    .map((c) => `<span>${escText(c)}</span>`)
    .join('')}</div>`;
}

function switchTrajectoryTab(tab) {
  document.querySelectorAll('[data-traj-tab]').forEach((b) => b.classList.toggle('active', b.dataset.trajTab === tab));
  document.querySelectorAll('[data-traj-panel]').forEach((p) => { p.hidden = p.dataset.trajPanel !== tab; });
  const add = $('#traj-editor-add');
  if (add) {
    add.hidden = tab === 'figures';
    add.textContent = tab === 'chapters' ? '添加章节' : '添加一站';
  }
}

async function openTrajectoryEditor(id) {
  try {
    const data = await api(`/api/job/${id}/trajectory`);
    trajectoryEditId = id;
    $('#traj-editor-title').textContent = data.trajectory.title || '编辑轨迹';
    $('#traj-editor-msg').textContent = '';
    $('#traj-editor-list').innerHTML = trajHead('stops') + (data.trajectory.stops || []).map((s, i) => trajectoryEditRow(s, i, i)).join('');
    $('#traj-editor-chapters').innerHTML = trajHead('chapters') + (data.trajectory.chapters || []).map((c) => trajectoryChapterRow(c)).join('');
    $('#traj-editor-figures').innerHTML = trajHead('figures') + (data.trajectory.figures || []).map((f, i) => trajectoryFigureRow(f, i)).join('');
    trajStops = (data.trajectory.stops || []).length;
    setTrajDirty(false);
    paintTrajMsg();
    switchTrajectoryTab('stops');
    $('#traj-editor').hidden = false;
    document.body.classList.add('modal-open');
    $('#traj-editor-list').querySelector('input')?.focus();
  } catch (err) {
    uiAlert(err.message);
  }
}

async function closeTrajectoryEditor() {
  // 改了 10 分钟，手滑点到遮罩就全没了——脏态必须先确认
  if (trajDirty) {
    const ok = await uiConfirm('轨迹有未保存的修改，关闭会丢掉这些改动。确认关闭？', { danger: true, okText: '丢弃并关闭' });
    if (!ok) return;
  }
  $('#traj-editor').hidden = true;
  document.body.classList.remove('modal-open');
  trajectoryEditId = null;
  trajDirty = false;
}

function bindTrajectoryEditor() {
  const root = $('#traj-editor');
  if (!root || root.dataset.bound) return;
  root.dataset.bound = '1';
  root.querySelectorAll('[data-traj-close]').forEach((b) => b.addEventListener('click', () => closeTrajectoryEditor()));
  // 任何输入、增删、移动都算脏
  root.addEventListener('input', () => setTrajDirty(true));
  root.addEventListener('click', (e) => {
    if (e.target.closest('#traj-editor-add, [data-del], [data-chapter-del], [data-figure-del], [data-move]')) setTrajDirty(true);
  });
  root.querySelectorAll('[data-traj-tab]').forEach((b) => b.addEventListener('click', () => switchTrajectoryTab(b.dataset.trajTab)));
  $('#traj-editor-add').addEventListener('click', () => {
    const tab = document.querySelector('[data-traj-tab].active')?.dataset.trajTab || 'stops';
    if (tab === 'chapters') {
      $('#traj-editor-chapters').insertAdjacentHTML('beforeend', trajectoryChapterRow({ before: 1 }));
      $('#traj-editor-chapters').lastElementChild?.querySelector('input')?.focus();
      return;
    }
    if (tab === 'figures') {
      uiToast('图解暂不支持新增，可在生成时指定；这里可以改标题和位置', 'error');
      return;
    }
    const list = $('#traj-editor-list');
    list.insertAdjacentHTML('beforeend', trajectoryEditRow({}, '', list.querySelectorAll('.traj-edit-row').length));
    list.lastElementChild?.querySelector('input')?.focus();
    renumberStops();
  });
  $('#traj-editor-list').addEventListener('click', (e) => {
    const row = e.target.closest('.traj-edit-row');
    if (!row) return;
    const move = e.target.closest('[data-move]');
    if (move) {
      const dir = Number(move.dataset.move);
      const rows = [...$('#traj-editor-list').querySelectorAll('.traj-edit-row')];
      const at = rows.indexOf(row);
      const swap = rows[at + dir];
      if (swap) {
        if (dir < 0) row.parentElement.insertBefore(row, swap);
        else row.parentElement.insertBefore(swap, row);
        renumberStops();
      }
      return;
    }
    if (e.target.closest('[data-del]')) {
      if ($('#traj-editor-list').querySelectorAll('.traj-edit-row').length <= 5) return uiToast('至少保留 5 站', 'error');
      row.remove();
      renumberStops();
    }
  });
  $('#traj-editor-chapters').addEventListener('click', (e) => {
    if (e.target.closest('[data-chapter-del]')) e.target.closest('.traj-edit-chapter')?.remove();
  });
  $('#traj-editor-figures').addEventListener('click', (e) => {
    if (e.target.closest('[data-figure-del]')) e.target.closest('.traj-edit-figure')?.remove();
  });
  const submitTrajEdit = async (openAfter) => {
    if (!trajectoryEditId) return;
    const rows = [...$('#traj-editor-list').querySelectorAll('.traj-edit-row')];
    if (rows.length < 5) return uiAlert('至少保留 5 站');
    const stops = rows.map((row) => ({
      key: row.dataset.key === '' ? null : Number(row.dataset.key),
      date: row.querySelector('[data-f="date"]').value,
      place: row.querySelector('[data-f="place"]').value,
      title: row.querySelector('[data-f="title"]').value,
      detail: row.querySelector('[data-f="detail"]').value,
      number: row.querySelector('[data-f="number"]').value,
    }));
    const btn = $('#traj-editor-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    $('#traj-editor-save-open').disabled = true;
    try {
      trajDirty = false;
      const res = await api(`/api/job/${trajectoryEditId}/trajectory`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          stops,
          chapters: [...$('#traj-editor-chapters').querySelectorAll('.traj-edit-chapter')].map((row) => ({
            label: row.querySelector('[data-c="label"]').value,
            range: row.querySelector('[data-c="range"]').value,
            before: Number(row.querySelector('[data-c="before"]').value) || 1,
            note: row.querySelector('[data-c="note"]').value,
            quote: row.querySelector('[data-c="quote"]').value,
            quoteBy: row.querySelector('[data-c="quoteBy"]').value,
          })),
          figures: [...$('#traj-editor-figures').querySelectorAll('.traj-edit-figure')].map((row) => ({
            key: row.dataset.key === '' ? null : Number(row.dataset.key),
            title: row.querySelector('[data-g="title"]').value,
            note: row.querySelector('[data-g="note"]').value,
            after: Number(row.querySelector('[data-g="after"]').value) || 1,
          })),
        }),
      });
      const id = trajectoryEditId;
      closeTrajectoryEditor();
      uiToast(`已保存 · ${res.sections} 站`);
      renderShelf();
      if (openAfter) window.open(`/out/trajectory-${id}.html`, '_blank', 'noopener');
    } catch (err) {
      trajDirty = true;
      uiAlert(err.message);
    } finally {
      btn.disabled = false;
      $('#traj-editor-save-open').disabled = false;
      btn.textContent = '保存并重渲染';
      $('#traj-editor-save-open').textContent = '保存并打开';
    }
  };
  $('#traj-editor-save').addEventListener('click', () => submitTrajEdit(false));
  $('#traj-editor-save-open').addEventListener('click', (e) => {
    e.target.textContent = '保存中…';
    submitTrajEdit(true);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !root.hidden) closeTrajectoryEditor();
  });
  document.addEventListener('keydown', makeFocusTrap(root));
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-edit-traj]');
  if (btn) openTrajectoryEditor(btn.dataset.editTraj);
});

async function generateTrajFigures(btn) {
  const id = btn.dataset.trajFigures;
  const replace = btn.dataset.mode === 'replace';
  if (replace && !(await uiConfirm('重配会替换当前轨迹里的全部图解（正文不动）。继续？'))) return;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '配图中…';
  btn.closest('.row-more')?.removeAttribute('open');
  try {
    const res = await api(`/api/job/${id}/trajectory/figures`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: replace ? 'replace' : 'append' }),
    });
    uiToast(`已补 ${res.added} 张图解（共 ${res.total} 张，${res.source === 'fallback' ? '按结构自动生成' : 'AI 智能规划'}）`);
    renderShelf();
    if (res.url) window.open(res.url, '_blank', 'noopener');
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = label;
  }
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-traj-figures]');
  if (btn) generateTrajFigures(btn);
  const jump = e.target.closest('[data-goto-stop]');
  if (jump) jumpToTrajStop(Number(jump.dataset.gotoStop));
});

let verifyJobId = null;
let verifyAbort = null;
let verifyBusy = false;

function setVerifyBusy(busy) {
  verifyBusy = busy;
  const title = $('#verify-title');
  if (title) title.textContent = busy ? '核对中…（可能要一两分钟）' : '用参考资料核对';
}

function verifyReportHtml(report) {
  if (!report) return '';
  const items = (report.issues || []).map((x) => {
    const stop = Number(x.stop);
    const jump = Number.isInteger(stop) && stop >= 1
      ? `<button type="button" class="mini" data-goto-stop="${stop}">去改第 ${stop} 站</button>`
      : '';
    return `<div class="verify-issue">
    <div class="verify-issue__head">
      <b>第 ${escText(x.stop || '?')} 站</b>
      <span class="verify-verdict" data-v="${escText(x.verdict)}">${x.verdict === 'contradicted' ? '与资料矛盾' : '资料未支持'}</span>
      ${jump}
    </div>
    <p>${escText(x.claim)}</p>
    <small>${escText(x.note)}</small>
  </div>`;
  }).join('');
  return `<h4>${escText(report.summary || '核查完成')}</h4>
    ${items || '<p class="hint">没有发现明确矛盾或无法支持的断言；仍建议回查原始资料。</p>'}`;
}

async function openVerifyPanel(id) {
  try {
    const job = await api(`/api/job/${id}`);
    verifyJobId = id;
    if (!verifyBusy) {
      const runBtn = $('#verify-run');
      runBtn.disabled = false;
      runBtn.textContent = '开始核查';
      setVerifyBusy(false);
    }
    $('#verify-url').value = job.sourceUrl || '';
    $('#verify-source').value = job.sourceText || '';
    $('#verify-msg').textContent = job.verifyReport ? `上次核查：${job.verifyReport.issues?.length || 0} 处问题` : '';
    $('#verify-result').innerHTML = verifyReportHtml(job.verifyReport);
    $('#verify-panel').hidden = false;
    document.body.classList.add('modal-open');
    $('#verify-source').focus();
  } catch (err) {
    uiAlert(err.message);
  }
}

async function closeVerifyPanel() {
  if (verifyBusy) {
    const ok = await uiConfirm('事实核查正在进行中，现在关闭会中止这次核查。确认中止？', { danger: true, okText: '中止并关闭' });
    if (!ok) return;
    if (verifyAbort) verifyAbort.abort();
  }
  $('#verify-panel').hidden = true;
  document.body.classList.remove('modal-open');
  verifyJobId = null;
}

// 从核查结论跳到轨迹编辑器里的对应站点
async function jumpToTrajStop(stop) {
  const id = verifyJobId;
  if (!id) return;
  closeVerifyPanel();
  await openTrajectoryEditor(id);
  const rows = $('#traj-editor-list')?.querySelectorAll('.traj-edit-row') || [];
  const row = rows[stop - 1];
  if (!row) return uiToast(`没找到第 ${stop} 站`, 'error');
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.add('is-flash');
  setTimeout(() => row.classList.remove('is-flash'), 2200);
  row.querySelector('[data-f="title"]')?.focus({ preventScroll: true });
}

async function runVerify() {
  if (!verifyJobId) return;
  const btn = $('#verify-run');
  const msg = $('#verify-msg');
  btn.disabled = true;
  btn.textContent = '核查中…';
  msg.textContent = '正在抓取链接、读参考资料，可能需要一两分钟…';
  verifyAbort = new AbortController();
  const jobId = verifyJobId;
  setVerifyBusy(true);
  try {
    const data = await api(`/api/job/${jobId}/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceText: $('#verify-source').value, url: $('#verify-url').value.trim() }),
      signal: verifyAbort.signal,
    });
    const panelOpen = !$('#verify-panel').hidden && verifyJobId === jobId;
    if (data.needsSources) {
      if (panelOpen) msg.textContent = data.message;
      else uiToast(`核查未完成：${data.message}`, 'error');
      return;
    }
    const checked = data.report?.checked ?? '?';
    const issues = data.report?.issues?.length || 0;
    if (panelOpen) {
      msg.textContent = `已核对 ${checked} 站`;
      $('#verify-result').innerHTML = verifyReportHtml(data.report);
    } else {
      uiToast(`核查完成：已核对 ${checked} 站，发现 ${issues} 处问题`, issues ? 'error' : 'ok');
    }
  } catch (err) {
    if (err && err.name === 'AbortError') {
      uiToast('核查已取消', 'error');
      return;
    }
    if (!$('#verify-panel').hidden) msg.textContent = err.message;
    else uiToast(`核查失败：${err.message}`, 'error');
  } finally {
    setVerifyBusy(false);
    verifyAbort = null;
    if ($('#verify-panel') && !$('#verify-panel').hidden) {
      btn.disabled = false;
      btn.textContent = '开始核查';
    }
  }
}

function bindVerifyPanel() {
  const root = $('#verify-panel');
  if (!root || root.dataset.bound) return;
  root.dataset.bound = '1';
  root.querySelectorAll('[data-verify-close]').forEach((b) => b.addEventListener('click', closeVerifyPanel));
  $('#verify-run').addEventListener('click', runVerify);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !root.hidden) closeVerifyPanel();
  });
  document.addEventListener('keydown', makeFocusTrap(root));
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-verify]');
  if (btn) openVerifyPanel(btn.dataset.verify);
});

window.alert = (message) => {
  uiAlert(String(message ?? ''));
};

function providerById(id) {
  return state.providers.find((p) => p.id === id) || state.providers[0];
}

function currentTabName() {
  // 注意：edit 页没有对应的 .tab 按钮，高亮在 panel 上，这里以 panel 为准
  return $('.panel.active')?.id?.replace(/^tab-/, '') || 'make';
}

function switchTab(name, { push = true } = {}) {
  const from = currentTabName();
  // 离开编辑器且有未保存修改：先走确认，确认「放弃并切换」之后才清 dirty
  if (from === 'edit' && name !== 'edit' && state.dirty) {
    uiConfirm('编辑器里有未保存的修改，切换会丢弃这些修改。确认切换？', {
      okText: '放弃并切换',
      cancelText: '留下保存',
      danger: true,
    }).then((ok) => {
      if (!ok) {
        // 若是 hash/前进后退触发的切换被拒绝，把地址恢复到原页签
        if (!push && location.hash !== `#${from}`) history.replaceState({ tab: from }, '', `#${from}`);
        return;
      }
      state.dirty = false;
      switchTab(name, { push });
    });
    return;
  }
  $$('.tab').forEach((t) => {
    const active = t.dataset.tab === name;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
  if (location.hash !== `#${name}`) {
    const url = `#${name}`;
    if (push) history.pushState({ tab: name }, '', url);
    else history.replaceState({ tab: name }, '', url);
  }
  if (name === 'shelf') renderShelf();
  if (name === 'edit') loadEditor();
  // 切页签回到顶部：从很长的作品页切到设置，否则会停在半空
  window.scrollTo({ top: 0, behavior: 'auto' });
}

$$('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

// tablist 键盘导航（左右方向键 + Home/End），符合 WAI-ARIA tabs 模式
$('.tabs')?.addEventListener('keydown', (e) => {
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
  if (!keys.includes(e.key)) return;
  const tabs = $$('.tabs .tab');
  const idx = tabs.indexOf(document.activeElement);
  if (idx < 0) return;
  e.preventDefault();
  const next = e.key === 'Home' ? 0
    : e.key === 'End' ? tabs.length - 1
    : e.key === 'ArrowRight' ? (idx + 1) % tabs.length
    : (idx - 1 + tabs.length) % tabs.length;
  tabs[next].focus();
  switchTab(tabs[next].dataset.tab);
});

const MODE_COPY = {
  trajectory: {
    kicker: '一条线',
    title: '先给这条线一个主题',
    note: '给出主题，其余交给 AI：自动调研、规划、写稿、配图、成页。约 3-6 分钟（开 AI 生图每张再多加约 1 分钟），中途可随时取消。',
  },
  longform: {
    kicker: '一篇长文',
    title: '先给这篇长文一个主题',
    note: '给出主题，其余交给 AI：自动调研、提纲、写稿、配图、成页。约 2-4 分钟（开 AI 生图每张再多加约 1 分钟），中途可随时取消。',
  },
  text: {
    kicker: '从文本开始',
    title: '把现成的文字放进来',
    note: '同一段文本重复生成会用缓存，不重复花额度。约 1-3 分钟，中途失败可以从断点继续。',
  },
  av: {
    kicker: '音视频',
    title: '把一段音视频变成精读报告',
    note: '先自动转写成文字稿（链接会自动抓字幕或音频），再生成精读报告。约 2-5 分钟。',
  },
};

function setMode(mode, { scroll = false } = {}) {
  const copy = MODE_COPY[mode] || MODE_COPY.trajectory;
  state.mode = mode;
  state.source = mode === 'text' ? 'text' : mode === 'av' ? 'av' : 'topic';
  $$('.mode-card').forEach((card) => {
    const active = card.dataset.mode === mode;
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', String(active));
  });
  $('#src-builtin').hidden = true;
  $('#src-topic').hidden = mode !== 'topic' && mode !== 'trajectory' && mode !== 'longform';
  $('#src-text').hidden = mode !== 'text';
  $('#src-av').hidden = mode !== 'av';
  $('#start-topic').hidden = mode === 'text' || mode === 'av';
  $('#generate').hidden = mode !== 'text';
  $('#composer-kicker').textContent = copy.kicker;
  $('#composer-title').textContent = copy.title;
  $('#composer-note').textContent = copy.note;
  if (mode !== 'text' && mode !== 'av') {
    $('#start-topic').textContent = '开始生成';
    $('#topic-sections').value = mode === 'longform' ? '8' : '12';
    $('#field-theme').hidden = mode !== 'trajectory';
    $('#field-sections').hidden = mode !== 'longform';
  }
  // 音视频模式的「插画风格」仍然可用
  $('.composer-settings').hidden = false;
  $('#show-examples').textContent = '打开示例';
  updateGenerateState();
  if (scroll) $('#composer').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$$('.mode-card').forEach((card) => card.addEventListener('click', () => setMode(card.dataset.mode, { scroll: true })));

// 「打开示例」是一个独立视图：进入时清掉所有创作表单与设置，按钮变「返回创作」
function enterExamples() {
  if (state.mode !== 'example') state.prevMode = state.mode || 'trajectory';
  state.mode = 'example';
  state.source = 'builtin';
  $('#src-builtin').hidden = false;
  $('#src-topic').hidden = true;
  $('#src-text').hidden = true;
  $('#src-av').hidden = true;
  $('#start-topic').hidden = true;
  $('#generate').hidden = true;
  $('.composer-settings').hidden = true;
  $$('.mode-card').forEach((card) => {
    card.classList.remove('active');
    card.setAttribute('aria-pressed', 'false');
  });
  $('#composer-kicker').textContent = '示例';
  $('#composer-title').textContent = '先看一篇做好的长文';
  $('#composer-note').textContent = '示例长文已内置做好，无需配置模型即可直接打开；想用自己的材料，点上方任一模式或「返回创作」。';
  $('#show-examples').textContent = '返回创作';
  updateGenerateState();
}

function exitExamples() {
  setMode(state.prevMode || 'trajectory');
}

$('#show-examples').addEventListener('click', () => {
  if (state.mode === 'example') exitExamples();
  else enterExamples();
});

$('#edit-back').addEventListener('click', () => switchTab('shelf'));
document.querySelector('.brand')?.addEventListener('click', (e) => { e.preventDefault(); switchTab('make'); });

function paintKeyState(cfg = {}) {
  const has = Boolean(cfg.hasKey);
  const box = $('#apikey');
  const stateEl = $('#key-state');
  if (stateEl) stateEl.textContent = has ? '已保存 key（不显示）。留空则沿用已保存的。' : '还没有保存 key。';
  if (box) box.placeholder = has ? '已保存，留空不修改' : cfg.keyHint || 'sk-...';
}

// 没 key 就别把请求发出去：后端会先落一个必然失败的任务，作品页留下一条脏记录
function hasUsableModel() {
  return Boolean(state.config?.hasKey) || state.config?.provider === 'ollama';
}

async function requireModelOrGuide(action = '生成') {
  if (hasUsableModel()) return true;
  const go = await uiConfirm(`${action}前要先连一个 AI 模型。现在去「设置」填密钥吗？也可以先看已经做好的示例。`, {
    okText: '去设置模型',
    cancelText: '先看示例',
    danger: false,
  });
  if (go) {
    switchTab('setup');
    $('#apikey')?.focus();
  } else {
    $('#show-examples')?.click();
  }
  return false;
}

function paintSetupBanner() {
  const bar = $('#setup-banner');
  if (!bar) return;
  bar.hidden = hasUsableModel();
}

function updateModelHint() {
  if (!ui.provider) return;
  if (state.source === 'builtin') {
    $('#model-hint').textContent = '示例长文已经做好了，直接打开即可。要生成自己的内容，点上方任一模式。';
    return;
  }
  const p = providerById(ui.provider._value());
  const model = p.id === 'custom' ? $('#model-custom').value : ui.model._value();
  const hasKey = state.config?.hasKey || $('#apikey').value.length > 0;
  if (!hasKey && p.id !== 'ollama') {
    $('#model-hint').innerHTML = '还没配置 key。去 <a href="#" id="goto-setup">设置</a> 填一个。';
    $('#goto-setup')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('setup');
    });
    return;
  }
  $('#model-hint').textContent = `当前：${p.name} · ${model || '未选择'}`;
  paintSetupBanner();
}

function updateGenerateState() {
  const btn = $('#generate');
  const builtin = state.source === 'builtin';
  const topic = state.source === 'topic';
  btn.disabled = builtin || topic;
  btn.textContent = builtin ? '示例长文无需生成' : '开始生成';
  updateModelHint();
}

function fillModels() {
  const p = providerById(ui.provider._value());
  const isCustom = p.id === 'custom';

  $('#provider-note').textContent = p.note || '';
  $('#provider-note').hidden = !p.note;

  // 当前已保存的模型可能不在内置列表里（如手动填的 qwen3.8-flash），要并进候选，避免“模型没了”。
  const savedModel = state.config?.provider === p.id ? state.config.model : '';
  const baseModels = isCustom ? [] : [...p.models];
  if (savedModel && !baseModels.includes(savedModel)) baseModels.unshift(savedModel);

  ui.model._set(
    baseModels.map((m) => ({ value: m, label: m })),
    isCustom ? '' : (savedModel || p.models[0]),
  );
  $('#model-select').hidden = isCustom;
  $('#model-custom').hidden = !isCustom;

  if (isCustom) $('#model-custom').value = state.config?.model || '';

  const base = $('#baseurl');
  if (!base.value || state.config?.provider !== p.id) base.value = p.baseUrl;
  base.placeholder = p.baseUrl || '把服务商给的接口地址粘贴到这里';
}

async function loadState() {
  const data = await api('/api/state');
  state.providers = data.providers;
  state.config = data.config;
  state.books = data.books;
  state.jobs = data.jobs;
  state.av = data.av || null;
  state.maxRunning = data.maxRunning || 2;
  paintAvCaps();

  ui.provider = makeSelect($('#provider'), {
    items: state.providers.map((p) => ({ value: p.id, label: p.name })),
    value: data.config.provider,
    label: '服务商',
    onChange: () => {
      const p = providerById(ui.provider._value());
      $('#baseurl').value = p.baseUrl;
      state.config = { ...state.config, provider: p.id };
      fillModels();
      updateModelHint();
    },
  });

  ui.model = makeSelect($('#model-select'), {
    items: [],
    value: '',
    label: '模型',
    onChange: () => updateModelHint(),
  });

  ui.book = makeSelect($('#book-select'), {
    items: state.books.map((b) => ({ value: b.id, label: b.name })),
    value: state.books[0]?.id,
    label: '示例长文',
  });

  fillModels();

  $('#baseurl').value = data.config.baseUrl || providerById(data.config.provider).baseUrl;
  if (data.config.provider === 'custom') $('#model-custom').value = data.config.model;

  paintKeyState(data.config);
  $('#folio-baseurl').value = data.config.folioBaseUrl || '';
  $('#folio-mode').value = data.config.folioMode === 'book' ? 'book' : 'series';
  if ($('#with-figures')) $('#with-figures').checked = data.config.withFigures !== false;
  $('#visual-review').value = data.config.visualReview || 'off';
  $('#vision-model').value = data.config.visionModel || '';
  $('#review-state').textContent = data.config.visualReview === 'off' || !data.config.visualReview
    ? '当前：视觉审稿关闭。'
    : `当前：${data.config.visualReview === 'auto' ? '自动' : '强制'}${data.config.visionModel ? '，视觉模型 ' + data.config.visionModel : '，用当前模型'}。`;
  const ig = data.config.imageGen || {};
  $('#imagegen-baseurl').value = ig.baseUrl || '';
  $('#imagegen-model').value = ig.model || '';
  $('#imagegen-size').value = ig.size || '1536x1024';
  $('#imagegen-negative').value = ig.negativePrompt || '';
  $('#imagegen-key').placeholder = ig.hasKey ? '已保存，留空不修改' : '留空则用主模型 key';
  $('#imagegen-state').textContent = ig.ready
    ? `已启用：${ig.model}${ig.usesMainKey ? '（复用主模型 key）' : ''}，场景图会走生图。`
    : ig.model
      ? '填了模型但还没有可用 key（主模型也没配 key），场景图仍用手绘 SVG。'
      : '未启用：场景图仍用手绘 SVG。填「生图模型」即可，地址和 key 可留空复用主模型。';
  $('#folio-state').textContent = data.config.hasFolioToken
    ? '已保存密钥（不显示）。发布时会在 Folio 建一篇草稿并上传插图。'
    : '还没有保存密钥。先在 Folio 登录，从浏览器本地存储里复制 token 贴到这里。';
  $('#folio-token').placeholder = data.config.hasFolioToken ? '已保存，留空不修改' : '登录 Folio 后从浏览器本地存储复制 token';
  const q = data.config.qiniu || {};
  $('#qiniu-ak').placeholder = q.hasAccessKey ? '已保存，留空不修改' : '七牛 AccessKey';
  $('#qiniu-sk').placeholder = q.hasSecretKey ? '已保存，留空不修改' : '七牛 SecretKey';
  $('#qiniu-bucket').value = q.bucket || '';
  $('#qiniu-domain').value = q.domain || '';
  $('#qiniu-prefix').value = q.prefix || 'trajectory';

  paintConfigPills(data.config);
  updateGenerateState();
  renderShelf();
  showDraftBanner(data.jobs || []);
  showRunningBanner(data.jobs || [], data.library || []);
}

function showRunningBanner(jobs, library) {
  const el = $('#run-banner');
  if (!el) return;
  const job = jobs.find((j) => j.status === 'running');
  const book = library.find((b) => b.status === 'running');
  if (!job && !book) {
    el.hidden = true;
    $$('.tabs .tab').forEach((t) => t.classList.remove('is-busy'));
    return;
  }
  el.hidden = false;
  const title = job?.title || book?.title || '未命名';
  $$('.tabs .tab').forEach((t) => t.classList.toggle('is-busy', t.dataset.tab === 'make'));
  const running = jobs.filter((j) => j.status === 'running').length + library.filter((b) => b.status === 'running').length;
  const cap = state.maxRunning || 2;
  el.innerHTML = `正在生成（${running}/${cap}）《${escText(title)}》<button id="view-running">查看进度</button>`;
  $('#view-running').addEventListener('click', () => {
    switchTab('make');
    if (job) showRunning(job, 'job', title);
    else showRunning(book, 'book', title);
  });
}

function showDraftBanner(jobs) {
  const el = $('#draft-banner');
  if (!el) return;
  const draft = jobs.find((j) => j.status === 'draft');
  const brief = jobs.find((j) => j.status === 'brief');
  const item = draft || brief;
  if (!item) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.innerHTML = draft
    ? `有一份还没画完的提纲：《${escText(draft.title || '未命名')}》<button id="open-draft">继续处理</button>`
    : `有一份知识简报待确认：《${escText(brief.title || '未命名')}》<button id="open-brief">查看简报</button>`;
  $('#open-draft')?.addEventListener('click', async () => {
    const job = await api(`/api/job/${draft.id}`).catch(() => null);
    if (!job) return;
    switchTab('make');
    showOutline(job, job.title || '未命名');
  });
  $('#open-brief')?.addEventListener('click', async () => {
    const job = await api(`/api/job/${brief.id}`).catch(() => null);
    if (!job) return;
    switchTab('make');
    showTopicBrief(job);
  });
}

function paintConfigPills(cfg) {
  const set = (id, text, tone = '') => {
    const el = $(`#${id}`);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-on', tone === 'on');
    el.classList.toggle('is-warn', tone === 'warn');
  };
  if (!cfg) return;
  set('model-pill', cfg.hasKey || cfg.provider === 'ollama' ? '可生成' : '缺 key', cfg.hasKey || cfg.provider === 'ollama' ? 'on' : 'warn');
  const ig = cfg.imageGen || {};
  set('imagegen-pill', ig.ready ? '已启用' : ig.model ? '缺 key' : '未启用', ig.ready ? 'on' : ig.model ? 'warn' : '');
  set(
    'review-pill',
    !cfg.visualReview || cfg.visualReview === 'off' ? '关闭' : cfg.visualReview === 'auto' ? '自动' : '强制',
    !cfg.visualReview || cfg.visualReview === 'off' ? '' : 'on',
  );
  const q = cfg.qiniu || {};
  set('qiniu-pill', q.hasAccessKey && q.hasSecretKey && q.bucket ? '已配置' : '未配置', q.hasAccessKey && q.hasSecretKey && q.bucket ? 'on' : '');
}

async function saveConfig() {
  const p = providerById(ui.provider._value());
  const model = p.id === 'custom' ? $('#model-custom').value.trim() : ui.model._value();
  const apiKey = $('#apikey').value.trim();
  const body = {
    provider: p.id,
    model,
    baseUrl: $('#baseurl').value.trim() || p.baseUrl,
    figureStyle: state.config?.figureStyle || 'standard',
    withFigures: $('#with-figures') ? Boolean($('#with-figures').checked) : (state.config?.withFigures !== false),
    visualReview: $('#visual-review')?.value || 'off',
    visionModel: $('#vision-model')?.value.trim() || '',
    imageGen: (() => {
      const patch = {
        baseUrl: $('#imagegen-baseurl')?.value.trim() || '',
        model: $('#imagegen-model')?.value.trim() || '',
        size: $('#imagegen-size')?.value || '1536x1024',
        negativePrompt: $('#imagegen-negative')?.value.trim() || '',
      };
      const key = $('#imagegen-key')?.value.trim();
      if (key) patch.apiKey = key;
      return patch;
    })(),
  };
  if (apiKey) body.apiKey = apiKey;
  const data = await api('/api/config', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  state.config = data.config;
  $('#apikey').value = '';
  paintKeyState(state.config);
  $('#folio-token').value = '';
  updateModelHint();
  paintConfigPills(state.config);
  $('#setup-msg').textContent = '已保存。密钥只存在你这台电脑本地，不会上传。';
}

$('#save-config').addEventListener('click', async () => {
  const btn = $('#save-config');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = '保存中…';
  try {
    await saveConfig();
  } catch (err) {
    $('#setup-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

// Folio 之前没有自己的保存按钮，填完地址和 token 不知道点哪里
$('#folio-save')?.addEventListener('click', async () => {
  const btn = $('#folio-save');
  btn.disabled = true;
  try {
    const body = {
      folioBaseUrl: $('#folio-baseurl').value.trim(),
      folioMode: $('#folio-mode').value,
    };
    const token = $('#folio-token').value.trim();
    if (token) body.folioToken = token;
    const data = await api('/api/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    state.config = data.config;
    $('#folio-token').value = '';
    $('#folio-token').placeholder = state.config?.hasFolioToken ? '已保存，留空不修改' : '登录 Folio 后从浏览器本地存储复制 token';
    $('#folio-state').textContent = state.config?.hasFolioToken ? '已保存。token 只存在你这台电脑里。' : '已保存地址，还没填 token。';
    paintConfigPills(state.config);
  } catch (err) {
    $('#folio-state').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#qiniu-save').addEventListener('click', async () => {
  const msg = $('#qiniu-msg');
  msg.textContent = '保存中…';
  try {
    const res = await api('/api/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        qiniu: {
          accessKey: $('#qiniu-ak').value.trim(),
          secretKey: $('#qiniu-sk').value.trim(),
          bucket: $('#qiniu-bucket').value.trim(),
          domain: $('#qiniu-domain').value.trim(),
          prefix: $('#qiniu-prefix').value.trim() || 'trajectory',
        },
      }),
    });
    state.config = res.config;
    $('#qiniu-ak').value = '';
    $('#qiniu-sk').value = '';
    $('#qiniu-ak').placeholder = res.config.qiniu.hasAccessKey ? '已保存，留空不修改' : '七牛 AccessKey';
    $('#qiniu-sk').placeholder = res.config.qiniu.hasSecretKey ? '已保存，留空不修改' : '七牛 SecretKey';
    msg.textContent = '七牛配置已保存。';
    paintConfigPills(res.config);
  } catch (err) {
    msg.textContent = err.message;
  }
});

$('#qiniu-test').addEventListener('click', async () => {
  const msg = $('#qiniu-msg');
  msg.textContent = '测试中…';
  try {
    const res = await api('/api/qiniu/test', { method: 'POST' });
    msg.textContent = `连接成功：${res.bucket}${res.region ? ` · ${res.region}` : ''}`;
  } catch (err) {
    msg.textContent = err.message;
  }
});

async function publishToQiniu(id, btn) {
  const label = btn?.textContent || '';
  if (btn) { btn.disabled = true; btn.textContent = '发布中…'; }
  try {
    const res = await api(`/api/job/${id}/publish/qiniu`, { method: 'POST' });
    try { await navigator.clipboard.writeText(res.url); } catch {}
    // 有登记到 folio 时把结果显示出来：用户能一眼知道作品墙里也有了这张卡。
    if (res.folio?.ok && res.folio.readableOk === false) {
      uiAlert('已发布到七牛，卡片也写进了作品墙，但这个频道目前在 folio 那边读不出来（列表接口报错）。链接仍可直接打开，建议去 folio 后台看一眼频道的读取。');
    } else if (res.folio?.ok) {
      uiToast(res.folio.updated ? '已发布，并更新了作品墙卡片' : '已发布，并登记到作品墙');
    } else if (res.folio && !res.folio.skipped) {
      uiAlert(`已发布到七牛，但登记作品墙失败：${res.folio.error}`);
    } else {
      uiToast('已发布，链接已复制');
    }
    openExternal(res.url);
    renderShelf();
  } catch (err) {
    uiAlert(err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-publish-qiniu]');
  if (btn) publishToQiniu(btn.dataset.publishQiniu, btn);
});

$('#cache-info').addEventListener('click', async () => {
  const msg = $('#cache-msg');
  msg.textContent = '读取中…';
  try {
    const data = await api('/api/cache');
    msg.textContent = `模型缓存：${data.files} 个文件 · ${(data.bytes / 1024 / 1024).toFixed(1)} MB。`;
  } catch (err) {
    msg.textContent = err.message;
  }
});

$('#cache-clear').addEventListener('click', async () => {
  if (!(await uiConfirm('清理模型缓存？之后同样的内容会重新调用模型。'))) return;
  const msg = $('#cache-msg');
  msg.textContent = '清理中…';
  try {
    const data = await api('/api/cache', { method: 'DELETE' });
    msg.textContent = `已清理 ${data.removed} 个缓存文件。`;
  } catch (err) {
    msg.textContent = err.message;
  }
});

$('#test-config').addEventListener('click', async () => {
  const msg = $('#setup-msg');
  msg.textContent = '测试中…';
  const tbtn = $('#test-config');
  tbtn.disabled = true;
  try {
    const p = providerById(ui.provider._value());
    const model = p.id === 'custom' ? $('#model-custom').value.trim() : ui.model._value();
    const res = await api('/api/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: {
          provider: p.id,
          model,
          baseUrl: $('#baseurl').value.trim() || p.baseUrl,
          apiKey: $('#apikey').value.trim() || undefined,
        },
      }),
    });
    msg.textContent = `连接成功，模型回了一句：${res.sample || 'ok'}`;
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    tbtn.disabled = false;
  }
});

function imageGenPatch() {
  const patch = {
    baseUrl: $('#imagegen-baseurl')?.value.trim() || '',
    model: $('#imagegen-model')?.value.trim() || '',
    size: $('#imagegen-size')?.value || '1536x1024',
    negativePrompt: $('#imagegen-negative')?.value.trim() || '',
  };
  const key = $('#imagegen-key')?.value.trim();
  if (key) patch.apiKey = key;
  return patch;
}

// 生图配置独立保存，避免和主模型卡片的保存按钮混淆、刷新后丢字段。
const imageGenSave = $('#imagegen-save');
if (imageGenSave) {
  imageGenSave.addEventListener('click', async () => {
    imageGenSave.disabled = true;
    try {
      const data = await api('/api/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ imageGen: imageGenPatch() }),
      });
      state.config = data.config;
      $('#imagegen-key').value = '';
      const ig = data.config.imageGen || {};
      $('#imagegen-key').placeholder = ig.hasKey ? '已保存，留空不修改' : '留空则用主模型 key';
      $('#imagegen-state').textContent = ig.ready
        ? `已保存并启用：${ig.model || '默认生图模型'}。场景图会走生图。`
        : '已保存，但还没填全（需要 key 和模型）——场景图仍用手绘 SVG。';
      paintConfigPills(data.config);
    } catch (err) {
      $('#imagegen-state').textContent = `保存失败：${err.message}`;
    } finally {
      imageGenSave.disabled = false;
    }
  });
}

const imageGenPull = $('#imagegen-pull');
if (imageGenPull) {
  imageGenPull.addEventListener('click', async () => {
    const msg = $('#imagegen-pull-msg');
    const baseUrl = $('#imagegen-baseurl').value.trim();
    const key = $('#imagegen-key').value.trim();
    const p = providerById(ui.provider._value());
    msg.textContent = '拉取中…';
    try {
      const payload = { provider: p.id, kind: 'image' };
      if (baseUrl) payload.baseUrl = baseUrl;
      if (key) payload.apiKey = key;
      const data = await api('/api/models', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!data.models?.length) {
        msg.textContent = data.note || '没拉到图像模型（这家服务商可能不提供 /models 或没有图像模型），请手填模型名，如 qwen-image-3.0';
        return;
      }
      showModelPicker(data.models, $('#imagegen-model'));
      msg.textContent = `${data.note}：点上面下拉选一个，或直接在输入框改。`;
    } catch (err) {
      msg.textContent = err.message;
    }
  });
}

// 拉取到的模型用一个临时列表让用户自己选，选完写回目标输入框。
function showModelPicker(models, targetInput) {
  // 每个目标输入框一个宿主，否则「拉取图像模型」会挂到视觉模型下面
  const hostId = `picker-host-${targetInput.id}`;
  document.querySelectorAll('[id^="picker-host-"]').forEach((el) => { if (el.id !== hostId) el.remove(); });
  let picker = document.querySelector('#' + hostId);
  if (!picker) {
    picker = document.createElement('div');
    picker.id = hostId;
    picker.style.marginTop = '8px';
    targetInput.insertAdjacentElement('afterend', picker);
  }
  const cur = models.includes(targetInput.value.trim()) ? targetInput.value.trim() : models[0];
  makeSelect(picker, {
    items: models.map((m) => ({ value: m, label: m })),
    value: cur,
    label: '选择模型',
    onChange: (v) => { targetInput.value = v; },
  });
  targetInput.value = cur;
}

// 视觉审稿：拉取候选 + 独立保存
const visionPull = $('#vision-pull');
if (visionPull) {
  visionPull.addEventListener('click', async () => {
    const msg = $('#vision-pull-msg');
    const p = providerById(ui.provider._value());
    msg.textContent = '拉取中…';
    try {
      const data = await api('/api/models', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: p.id, kind: 'all', baseUrl: $('#baseurl').value.trim(), apiKey: $('#apikey').value.trim() }),
      });
      const vlm = (data.models || []).filter((m) => /vl|vision|omni|4o|4\.1|gemini|claude|gpt-5|qwen3-vl|qwen-vl|glm-4v|internvl|llava/i.test(m));
      if (!vlm.length) {
        msg.textContent = '没识别到视觉模型（有些服务商不标注），可直接手填模型名';
        return;
      }
      showModelPicker(vlm, $('#vision-model'));
      msg.textContent = `识别到 ${vlm.length} 个可能支持图片的模型，选一个或手填。`;
    } catch (err) {
      msg.textContent = err.message;
    }
  });
}
const reviewSave = $('#review-save');
if (reviewSave) {
  reviewSave.addEventListener('click', async () => {
    reviewSave.disabled = true;
    try {
      const data = await api('/api/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          visualReview: $('#visual-review').value || 'off',
          visionModel: $('#vision-model').value.trim() || '',
        }),
      });
      state.config = data.config;
      const vr = data.config.visualReview || 'off';
      $('#review-state').textContent = vr === 'off'
        ? '已保存：视觉审稿关闭。'
        : `已保存：${vr === 'auto' ? '自动' : '强制'}${data.config.visionModel ? '，视觉模型 ' + data.config.visionModel : '，用当前模型'}。`;
      paintConfigPills(data.config);
    } catch (err) {
      $('#review-state').textContent = `保存失败：${err.message}`;
    } finally {
      reviewSave.disabled = false;
    }
  });
}

$('#refresh-models').addEventListener('click', async () => {  const p = providerById(ui.provider._value());
  const msg = $('#setup-msg');
  msg.textContent = '拉取中…';
  try {
    const data = await api('/api/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: p.id, kind: 'text', baseUrl: $('#baseurl').value.trim(), apiKey: $('#apikey').value.trim() }),
    });
    if (data.models?.length && p.id !== 'custom') {
      const currentModel = ui.model._value();
      const next = data.models.includes(currentModel) ? currentModel : data.models[0];
      ui.model._set(
        data.models.map((m) => ({ value: m, label: m })),
        next,
      );
    }
    msg.textContent = data.note || '已更新';
  } catch (err) {
    msg.textContent = err.message;
  }
});

function downloadBackup(redact) {
  const a = document.createElement('a');
  a.href = redact ? '/api/backup?redact=1' : '/api/backup';
  a.download = `illustrated-book-backup${redact ? '-redacted' : ''}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  $('#backup-msg').textContent = redact
    ? '脱敏备份已开始下载（不含任何密钥），可以安全地发给别人排障。'
    : '已开始下载完整备份。含 key，只放本机，别外发。';
}
$('#backup').addEventListener('click', () => downloadBackup(false));
const backupRedactedBtn = $('#backup-redacted');
if (backupRedactedBtn) backupRedactedBtn.addEventListener('click', () => downloadBackup(true));

$('#restore-btn').addEventListener('click', () => $('#restore-file').click());

$('#restore-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const redacted = data.config && !data.config.apiKey;
    const summary = [
      `${Array.isArray(data.jobs) ? data.jobs.length : 0} 个任务`,
      `${Array.isArray(data.books) ? data.books.length : 0} 个合集`,
      redacted ? '脱敏备份（不含密钥）' : '完整备份（含密钥，会覆盖本机配置）',
    ].join(' · ');
    const ok = await uiConfirm(`将用「${escText(file.name)}」覆盖本机内容：${summary}。当前已配置模型与已生成的作品都会被替换。确认恢复？`, { danger: true, okText: '确认恢复' });
    if (!ok) {
      e.target.value = '';
      return;
    }
    const res = await api('/api/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    $('#backup-msg').textContent = `恢复完成：${res.jobs} 个任务、${res.books || 0} 个合集。`;
    await loadState();
  } catch (err) {
    $('#backup-msg').textContent = `恢复失败：${err.message}`;
  } finally {
    e.target.value = '';
  }
});

$('#make-book').addEventListener('click', async () => {
  const picks = [...document.querySelectorAll('[data-check]:checked')].map((x) => Number(x.dataset.check));
  if (picks.length === 0) return uiToast('至少选一篇', 'error');
  if (!(await uiConfirm(`生成 ${picks.length} 篇会逐篇调用模型，可能消耗较多额度。继续？`))) return;
  const chapters = picks.map((i) => state.ingest[i]).map((c) => ({ title: c.title, text: c.text, truncated: Boolean(c.truncated) }));
  const btn = $('#make-book');
  btn.disabled = true;
  btn.textContent = '生成中…';
  $('#book-msg').textContent = '';
  try {
    const res = await api('/api/book', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: $('#title').value || '未命名',
        chapters,
        style: state.config?.figureStyle || 'standard',
        noFigures: !$('#with-figures')?.checked,
      }),
    });
    showRunning(
      { id: res.bookId, title: $('#title').value || '未命名', chapters: picks.length, current: 0, stage: '准备' },
      'book',
      $('#title').value || '未命名',
    );
    await pollBook(res.bookId, $('#title').value || '未命名');
  } catch (err) {
    $('#book-msg').textContent = `失败：${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = '生成合集';
  }
});

async function pollBookInner(bookId, title = '') {
  const box = $('#book-msg');
  let failures = 0;
  for (;;) {
    let b = null;
    try {
      b = await api(`/api/book/${bookId}`);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (failures > 10) throw err;
      box.textContent = `连接中断，正在重试（${failures}/10）…`;
      await wait(Math.min(2000 * failures, 8000));
      continue;
    }
    const stage = b.stage ? ` · ${b.stage}` : '';
    box.textContent = `第 ${Math.min((b.current || 0) + 1, b.total)}/${b.total} 篇${
      b.status === 'done' ? ' · 完成' : b.status === 'error' ? ' · 有篇失败' : ' · 生成中'
    }${stage}`;
    const stageEl = $('#run-stage');
    if (stageEl) stageEl.textContent = box.textContent;
    showLog(b.log || []);
    if (b.status === 'done') {
      showBookResult(b);
      renderShelf();
      await loadState().catch(() => {});
      return b;
    }
    if (b.status === 'error') {
      showBookResult(b, true);
      renderShelf();
      await loadState().catch(() => {});
      return b;
    }
    await wait(3000);
  }
}

$('#open-book').addEventListener('click', async () => {
  try {
    const res = await api('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'builtin', bookId: ui.book._value() }),
    });
    openExternal(res.url);
  } catch (err) {
    uiToast(err.message, 'error');
  }
});

$('#file-btn').addEventListener('click', () => {
  // 上传中再点一次就是取消
  if (currentUpload) {
    currentUpload.abort();
    return;
  }
  $('#file').click();
});

let currentUpload = null;

function uploadIngest(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    currentUpload = xhr;
    xhr.open('POST', '/api/ingest');
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const ratio = ev.loaded / ev.total;
      onProgress(ratio);
      // 传完之后服务端还要拆 PDF，这段时间最容易让人以为死机
      if (ratio >= 1) onProgress(1, true);
    };
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      reject(new Error(data.error || `请求失败 ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('上传失败，检查网络'));
    xhr.onabort = () => reject(new Error('已取消'));
    xhr.send(file);
  }).finally(() => {
    currentUpload = null;
  });
}

$('#file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  e.target.value = ''; // 允许重选同一个文件再次触发 change
  $('#file-name').textContent = file.name;
  if (!$('#title').value) $('#title').value = file.name.replace(/\.[^.]+$/, '');
  $('#chapter-box').hidden = true;

  if (!/\.(pdf|epub)$/i.test(file.name)) {
    $('#text').value = await file.text();
    return;
  }

  const btn = $('#file-btn');
  const btnLabel = btn.textContent;
  btn.textContent = '取消上传';
  $('#file-name').textContent = `${file.name} · 上传 0%`;
  try {
    const res = await uploadIngest(file, (ratio, parsing) => {
      $('#file-name').textContent = parsing
        ? `${file.name} · 正在解析章节…`
        : `${file.name} · 上传 ${Math.round(ratio * 100)}%`;
    });
    $('#file-name').textContent = `${file.name} · 共 ${res.chapters.length} 篇`;
    state.ingest = res.chapters;
    $('#chapter-list').innerHTML = `<div class="chapter-tools">
        <button type="button" class="mini" id="chapter-all">取消全选</button>
        <span class="hint" id="chapter-count"></span>
      </div>`
      + res.chapters
        .map(
          (c) =>
            `<div class="chapter-row"><label class="chapter-check"><input type="checkbox" data-check="${c.index}" checked />选入</label><button type="button" class="name" data-chapter="${c.index}">${escText(c.title)}</button><span class="chars">${
              c.truncated ? `超长，仅用前 ${(60000 / 10000).toFixed(0)} 万字` : `${c.chars} 字`
            }</span></div>`,
        )
        .join('');
    const syncChapterCount = () => {
      const boxes = [...$('#chapter-list').querySelectorAll('[data-check]')];
      const n = boxes.filter((b) => b.checked).length;
      const el = $('#chapter-count');
      if (el) el.textContent = `已选 ${n} / ${boxes.length} 篇`;
      const all = $('#chapter-all');
      if (all) all.textContent = n === boxes.length ? '取消全选' : '全选';
    };
    $('#chapter-all').addEventListener('click', () => {
      const boxes = [...$('#chapter-list').querySelectorAll('[data-check]')];
      const turn = !boxes.every((b) => b.checked);
      boxes.forEach((b) => { b.checked = turn; });
      syncChapterCount();
    });
    $('#chapter-list').addEventListener('change', (e) => { if (e.target.matches('[data-check]')) syncChapterCount(); });
    syncChapterCount();
    $('#chapter-box').hidden = false;
    $('#make-book').hidden = false;
    $('#chapter-list').querySelectorAll('[data-chapter]').forEach((b) =>
      b.addEventListener('click', () => {
        const chapter = res.chapters[Number(b.dataset.chapter)];
        $('#title').value = chapter.title;
        $('#text').value = chapter.text;
        $('#file-name').textContent = `${file.name} · ${chapter.title}（${chapter.chars} 字）`;
      }),
    );
  } catch (err) {
    $('#file-name').textContent = err.message === '已取消' ? '已取消上传' : `解析失败：${err.message}`;
  } finally {
    btn.textContent = btnLabel;
  }
});

// 轻量分段选择：data-target 指向被代理的原生 select（保持 value/change 语义）
function bindSegmented(root = document) {
  root.querySelectorAll('.segmented[data-target]').forEach((seg) => {
    if (seg.dataset.bound) return;
    seg.dataset.bound = '1';
    const select = document.getElementById(seg.dataset.target);
    if (!select) return;
    const sync = () => {
      seg.querySelectorAll('[data-value]').forEach((b) => {
        b.setAttribute('aria-checked', String(b.dataset.value === select.value));
      });
    };
    seg.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-value]');
      if (!btn) return;
      select.value = btn.dataset.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      sync();
    });
    select.addEventListener('change', sync);
    sync();
  });
}

function showLog(lines) {
  const wrap = $('#log-wrap');
  const el = $('#log');
  if (!wrap || !el) return;
  const list = Array.isArray(lines) ? lines : [String(lines || '')];
  wrap.hidden = list.length === 0;
  el.textContent = list.join('\n');
  const last = list[list.length - 1] || '';
  const peek = $('#log-peek');
  if (peek) peek.textContent = last.length > 56 ? `${last.slice(0, 56)}…` : last;
  // 出错时自动展开，方便直接复制排障；平时收着不吓人
  if (/失败|错误|中断|不合格|Error/i.test(last)) wrap.open = true;
  el.scrollTop = el.scrollHeight;
}

// 统一的二进制导出通道：网络错误也转成可读 message，调用方只需 catch
async function apiBlob(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error('网络错误：导出请求没有到达本地服务');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `导出失败 ${res.status}`);
  }
  return res;
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function downloadMarkdown(btn, payload, filename) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '导出中…';
  try {
    const res = await apiBlob('/api/export/markdown', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    downloadBlob(await res.blob(), filename);
    btn.textContent = '已导出';
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = label;
    }, 1500);
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = label;
  }
}

async function downloadFolioLayout(btn, payload, filename) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '导出中…';
  try {
    const res = await apiBlob('/api/export/folio', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    downloadBlob(await res.blob(), filename);
    btn.textContent = '已导出';
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = label;
    }, 1500);
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = label;
  }
}

async function publishToFolio(btn, bookId, layout = false) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '发布中…';
  try {
    const res = await api('/api/publish/folio', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bookId, layout }),
    });
    btn.textContent = res.mode === 'series' ? '已建系列' : layout ? '已建布局草稿' : '已建草稿';
    const openUrl = res.mode === 'series' ? res.seriesUrl || res.items?.[0]?.url : res.url;
    openExternal(openUrl);
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = label;
    }, 2000);
  } catch (err) {
    btn.disabled = false;
    btn.textContent = label;
    if (/Folio|token|地址/i.test(err.message)) {
      if (await uiConfirm(`${err.message}\n\n现在去设置吗？`)) switchTab('setup');
    } else {
      uiToast(err.message, 'error');
    }
  }
}

function showBookResult(book, partial = false) {
  const box = $('#result');
  box.hidden = false;
  const stats = book.stats
    ? `模型调用 ${book.stats.calls} 次${book.stats.http && book.stats.http !== book.stats.calls ? ` · 实际请求 ${book.stats.http} 次（含重试）` : ''}${book.stats.input ? ` · 用了 ${book.stats.input} / ${book.stats.output} 额度` : ''}`
    : '';
  const dup = book.duplicates?.length ? `<p class="hint">发现 ${book.duplicates.length} 处跨篇重复，可在「编辑」里查看。</p>` : '';
  const chapters = book.chapters || [];
  const failed = (book.failed || chapters.filter((c) => c.status === 'error').map((c) => c.title)).filter(Boolean);
  const maxCalls = Math.max(...chapters.map((c) => c.stats?.calls || 0), 1);
  const usage = chapters.some((c) => c.stats)
    ? `<div class="usage">
        <div class="usage-head">各篇用量</div>
        ${chapters
          .map((c) => {
            const st = c.stats || {};
            const pct = Math.round(((st.calls || 0) / maxCalls) * 100);
            return `<div class="usage-row">
              <span class="usage-name">${escText(c.title)}</span>
              <span class="usage-bar"><i style="width:${pct}%"></i></span>
              <span class="usage-num">${st.calls || 0} 次${st.http && st.http !== st.calls ? `（${st.http} 请求）` : ''}${st.input ? ` · ${Math.round(st.input / 1000)}k in` : ''}</span>
            </div>`;
          })
          .join('')}
      </div>`
    : '';
  box.innerHTML = `<h3>《${escText(book.title)}》${partial ? '部分生成' : '生成好了'}</h3>
    <p class="hint">${chapters.length} 篇 · ${book.sections || 0} 节${stats ? ` · ${stats}` : ''}</p>
    ${
      partial
        ? `<div class="review"><b>未完成</b><p>${escText(book.error || '有篇生成失败')}</p>${
            failed.length ? `<p>失败篇：${failed.map(escText).join('、')}</p>` : ''
          }</div>`
        : ''
    }
    ${dup}
    ${usage}
    ${
      book.warnings?.length
        ? `<div class="review"><b>排版提示</b>${book.warnings.map((w) => `<p>${escText(w)}</p>`).join('')}</div>`
        : ''
    }
    <div class="ver-list">
      <div class="ver-item">
        <div class="ver-name">合集<span>${chapters.length} 篇</span></div>
        ${book.url && safeHref(book.url) ? `<button class="primary" data-open="${escText(safeHref(book.url))}">打开</button>` : ''}
      </div>
    </div>
    <div class="row" style="margin-top:12px">
      ${partial ? `<button class="primary" id="resume-book-result">继续生成失败部分</button>` : ''}
      ${
        book.url
          ? `<button data-export-book="${book.id}">导出网页包</button>
             <button data-export-md="${book.id}">导出 Markdown</button>
             <button data-publish-folio="${book.id}">发布到 Folio</button>`
          : ''
      }
    </div>`;
  $('#resume-book-result')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '继续中…';
    try {
      await api(`/api/book/${book.id}/resume`, { method: 'POST' });
      showRunning(
        { id: book.id, title: book.title, current: book.current || 0, chapters: chapters.length, stage: '继续生成' },
        'book',
        book.title,
      );
      await pollBook(book.id, book.title);
    } catch (err) {
      uiToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '继续生成失败部分';
    }
  });
  box.querySelectorAll('[data-open]').forEach((b) =>
    b.addEventListener('click', () => {
      const href = safeHref(b.dataset.open);
      if (href) window.open(href, '_blank', 'noopener');
    }),
  );
  box.querySelectorAll('[data-export-md]').forEach((b) =>
    b.addEventListener('click', () => downloadMarkdown(b, { bookId: b.dataset.exportMd }, `book-${b.dataset.exportMd}-markdown.zip`)),
  );
  box.querySelectorAll('[data-export-folio]').forEach((b) =>
    b.addEventListener('click', () =>
      downloadFolioLayout(b, { bookId: b.dataset.exportFolio }, `book-${b.dataset.exportFolio}-folio-layout.zip`),
    ),
  );
  box.querySelectorAll('[data-publish-folio]').forEach((b) =>
    b.addEventListener('click', () => publishToFolio(b, b.dataset.publishFolio)),
  );
  box.querySelectorAll('[data-publish-folio-layout]').forEach((b) =>
    b.addEventListener('click', () => publishToFolio(b, b.dataset.publishFolioLayout, true)),
  );
  box.querySelectorAll('[data-export-book]').forEach((b) =>
    b.addEventListener('click', () =>
      downloadWebPackage({ bookId: b.dataset.exportBook }, `book-${b.dataset.exportBook}.zip`, b),
    ),
  );
}

async function downloadXhsZip(id, btn) {
  const label = btn?.textContent || '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '生成中…';
  }
  uiToast('正在生成 18 张 3:4 卡片，约 15 秒');
  try {
    const res = await apiBlob('/api/export/xhs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, count: 18 }),
    });
    const isHtml = res.headers.get('x-xhs-html') === 'true';
    const cards = res.headers.get('x-xhs-cards') || '18';
    downloadBlob(await res.blob(), `xhs-${id}${isHtml ? '-html' : ''}.zip`);
    uiToast(isHtml
      ? `已导出 ${cards} 张 HTML 卡片（本机没装 Chrome，走降级）：用浏览器打开 preview.html 逐张截图即可`
      : `已导出 ${cards} 张，解开 ZIP 直接上传`);
  } catch (err) {
    uiAlert(err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = label;
    }
  }
}

async function downloadTrajectoryZip(id) {
  try {
    const res = await apiBlob('/api/export/trajectory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    downloadBlob(await res.blob(), `trajectory-${id}.zip`);
    uiToast('网页包已开始下载');
  } catch (err) {
    uiAlert(err.message);
  }
}

async function downloadWebPackage(payload, filename, btn) {
  const label = btn?.textContent || '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '导出中…';
  }
  try {
    const res = await apiBlob('/api/export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    downloadBlob(await res.blob(), filename);
    if (btn) btn.textContent = '已导出';
  } catch (err) {
    uiToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = label;
    }
  }
}

function showTrajectoryResult(job, title) {
  const box = $('#result');
  box.hidden = false;
  revealResult();
  const url = safeHref(job.urls?.story || job.urls?.doc || job.urls?.study);
  const qiniuHref = safeHref(job.qiniuUrl);
  const theme = job.trajectory?.theme || 'terracotta';
  const themeNames = { terracotta: '陶土橙', indigo: '靛蓝', jade: '玉绿', crimson: '绯红' };
  box.innerHTML = `<h3>《${escText(job.title || title || '长图轨迹')}》轨迹长图好了</h3>
    <p class="hint">${job.sections || 0} 站 · ${escText(themeNames[theme] || theme)} · 一条主线，往下滚动阅读。</p>
    <div class="ver-list">
      <div class="ver-item">
        <div class="ver-name">长图轨迹<span>${job.sections || 0} 站</span></div>
        ${url ? `<button class="primary" data-open="${escText(url)}">打开长图</button>` : ''}
        ${qiniuHref ? `<button class="ghost" data-copy="${escText(qiniuHref)}">复制链接</button>` : ''}
        ${qiniuHref ? `<a class="text-btn" href="${escText(qiniuHref)}" target="_blank" rel="noopener">七牛链接</a>` : ''}
      </div>
    </div>
    <div class="row" style="margin-top:12px">
      <button data-export-traj="${job.id}">导出网页包</button>
      <button data-export-xhs="${job.id}">小红书 18 张</button>
      <button data-publish-qiniu="${job.id}">发布到七牛</button>
      <button data-verify="${job.id}">核查事实</button>
      <button data-edit-traj="${job.id}">编辑站点</button>
      <button class="ghost" data-retraj="${job.id}">重做一遍</button>
    </div>
    ${
      job.trajectoryCheck && !job.trajectoryCheck.ok
        ? `<div class="review"><b>自检</b>${job.trajectoryCheck.issues.map((x) => `<p>${x.stop ? `第 ${escText(x.stop)} 站 · ` : ''}${escText(x.message)}</p>`).join('')}</div>`
        : ''
    }`;
  box.querySelectorAll('[data-open]').forEach((b) =>
    b.addEventListener('click', () => {
      const href = safeHref(b.dataset.open);
      if (href) window.open(href, '_blank', 'noopener');
    }),
  );
  box.querySelectorAll('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      const href = safeHref(b.dataset.copy);
      if (!href) return;
      try {
        await navigator.clipboard.writeText(href);
        uiToast('链接已复制');
      } catch {
        uiAlert(href);
      }
    }),
  );
  box.querySelectorAll('[data-export-traj]').forEach((b) =>
    b.addEventListener('click', () => downloadTrajectoryZip(b.dataset.exportTraj)),
  );
  box.querySelectorAll('[data-export-xhs]').forEach((b) =>
    b.addEventListener('click', () => downloadXhsZip(b.dataset.exportXhs, b)),
  );
  box.querySelectorAll('[data-retraj]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await uiConfirm('重新生成这条轨迹？会覆盖当前版本。'))) return;
      const btn = b;
      btn.disabled = true;
      btn.textContent = '重做中…';
      try {
        await api(`/api/topic/${job.id}/trajectory`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sectionCount: job.sections || 12, theme }),
        });
        showLog(['已提交，重新规划长图轨迹…']);
        showRunning({ id: job.id, title: job.title, stage: '重新规划轨迹' }, 'job', job.title);
        await pollJob(job.id, job.title);
      } catch (err) {
        uiAlert(err.message);
        btn.disabled = false;
        btn.textContent = '重做一遍';
      }
    }),
  );
}

function showResult(job, title) {
  const box = $('#result');
  box.hidden = false;
  revealResult();
  const bookTitle = job.title || title || '未命名长文';
  const rows = [['网页长文', safeHref(job.urls?.doc || job.urls?.study), job.sections]];
  box.innerHTML = `<h3>《${escText(bookTitle)}》生成好了</h3>
    <p class="hint">先通读一遍，重点看图有没有和文字对不上。</p>
    ${job.truncated ? '<p class="hint">正文超过 6 万字，本次只使用了前 6 万字。</p>' : ''}
    <div class="ver-list">
      ${rows
        .map(
          ([name, url, sections]) => `<div class="ver-item">
            <div class="ver-name">${name}<span>${sections || ''} 节</span></div>
            ${url ? `<button class="primary" data-open="${escText(url)}">打开</button>` : ''}
          </div>`,
        )
        .join('')}
    </div>
    <div class="row" style="margin-top:12px">
      <button data-regen="figures" data-regen-scope="figures">重画插图</button>
      <button data-regen="all" data-regen-scope="all" class="ghost">整篇重来</button>
      <button data-export="${job.id}">导出网页包</button>
      <button data-publish-qiniu="${job.id}">发布到七牛</button>
      ${safeHref(job.qiniuUrl) ? `<button class="ghost" data-copy="${escText(safeHref(job.qiniuUrl))}">复制链接</button>` : ''}
      ${safeHref(job.qiniuUrl) ? `<a class="text-btn" href="${escText(safeHref(job.qiniuUrl))}" target="_blank" rel="noopener">七牛链接</a>` : ''}
    </div>
    ${job.review && (!job.review.ok || job.review.missing?.length || job.review.wrong?.length) ? `<div class="review">
        <b>自检</b>
        ${job.review.note ? `<p>${escText(job.review.note)}</p>` : ''}
        ${job.review.missing?.length ? `<p>可能漏讲：${job.review.missing.map(escText).join('；')}</p>` : ''}
        ${job.review.wrong?.length ? `<p>可能讲错：${job.review.wrong.map(escText).join('；')}</p>` : ''}
      </div>` : ''}
    ${job.warnings?.length ? `<div class="review">
        <b>排版提示</b>
        ${job.warnings.map((w) => `<p>${escText(w)}</p>`).join('')}
      </div>` : ''}
    ${job.claims && job.claims.length ? `<div class="review">
        <b>待核实</b>
        ${job.claims.map((c) => `<p>#${c.index} ${c.verdict === 'wrong' ? '可能讲错' : '原文未提'}：${escText(c.note)}</p>`).join('')}
      </div>` : ''}`;
  box.querySelectorAll('[data-open]').forEach((b) =>
    b.addEventListener('click', () => {
      const href = safeHref(b.dataset.open);
      if (href) window.open(href, '_blank', 'noopener');
    }),
  );
  box.querySelectorAll('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      const href = safeHref(b.dataset.copy);
      if (!href) return;
      try {
        await navigator.clipboard.writeText(href);
        uiToast('链接已复制');
      } catch {
        uiAlert(href);
      }
    }),
  );
  box.querySelectorAll('[data-export]').forEach((b) =>
    b.addEventListener('click', () =>
      downloadWebPackage({ id: b.dataset.export }, `book-${b.dataset.export}.zip`, b),
    ),
  );
  box.querySelectorAll('[data-regen]').forEach((b) =>
    b.addEventListener('click', async () => {
      const scope = b.dataset.regen;
      if (!(await uiConfirm(scope === 'all' ? '整篇重来会重新理解原文并重写讲稿，消耗较多额度。继续？' : '重画插图会重新调用模型生成插图。继续？'))) return;
      const label = b.textContent;
      b.disabled = true;
      b.textContent = scope === 'all' ? '重新生成中…' : '重新配图中…';
      try {
        await api(`/api/job/${job.id}/regenerate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ scope }),
        });
        await pollJob(job.id, title);
      } catch (err) {
        uiToast(err.message, 'error');
      } finally {
        b.disabled = false;
        b.textContent = label;
      }
    }),
  );
}

const polling = new Map();

// 复用同一 promise：重复调用不会提前 resolve 造成“误判完成”
function pollJob(id, title) {
  const key = `job:${id}`;
  if (polling.has(key)) return polling.get(key);
  const p = pollJobInner(id, title).finally(() => polling.delete(key));
  polling.set(key, p);
  return p;
}

function pollBook(bookId, title = '') {
  const key = `book:${bookId}`;
  if (polling.has(key)) return polling.get(key);
  const p = pollBookInner(bookId, title).finally(() => polling.delete(key));
  polling.set(key, p);
  return p;
}

function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}:${String(s % 60).padStart(2, '0')}` : `${s} 秒`;
}

function showRunning(target, kind, title) {
  const box = $('#result');
  box.hidden = false;
  const name = escText(target.title || title || '未命名');
  const isBook = kind === 'book';
  const total = Array.isArray(target.chapters) ? target.chapters.length : target.chapters || target.total || 0;
  const cur = (target.current || 0) + (isBook ? 1 : 0);
  box.innerHTML = `<div class="run-head"><span class="run-dot" aria-hidden="true"></span><h3>${isBook ? `正在生成《${name}》` : `《${name}》生成中`}</h3></div>
    <p class="hint" id="run-stage">${escText(target.stage || '准备')}${isBook && total ? ` · 第 ${Math.min(cur || 1, total)}/${total} 篇` : ''}</p>
    <div class="run-meta">
      <span id="run-progress">${target.progress?.total ? `${target.progress.done || 0}/${target.progress.total} 张图` : '正在准备…'}</span>
      <span class="run-timer" id="run-timer">0 秒</span>
    </div>
    <div class="run-bar is-indeterminate" role="progressbar" aria-label="生成进度"><i id="run-bar-fill"></i></div>
    <p class="hint">可以离开这个标签页，作品里会保留进度。</p>
    <div class="row"><button id="cancel-run" class="ghost">取消这次生成</button></div>`;
  revealResult();

  // 计时器：展示真实等待时长，避免「是不是卡住了」的焦虑
  const startedAt = target.startedAt || target.created || Date.now();
  clearInterval(state.runTimer);
  const tick = () => {
    const el = $('#run-timer');
    if (!el) { clearInterval(state.runTimer); return; }
    el.textContent = `已用 ${fmtElapsed(Date.now() - startedAt)}`;
  };
  tick();
  state.runTimer = setInterval(tick, 1000);

  // 刷新页面后重新进来时，进度面板必须自己续上轮询，否则一直停在旧阶段。
  setTimeout(() => {
    if (kind === 'book') {
      if (!polling.has(`book:${target.id}`)) pollBook(target.id, target.title || title).catch(() => {});
    } else if (!polling.has(`job:${target.id}`)) {
      pollJob(target.id, target.title || title).catch(() => {});
    }
  }, 0);
  $('#cancel-run').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '取消中…';
    try {
      await api(`/api/${kind}/${target.id}/cancel`, { method: 'POST' });
      btn.textContent = '已请求取消';
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '取消这次生成';
      uiToast(err.message, 'error');
    }
  });
}

// 运行中的阶段条：有 total 就按张数推进，否则走不确定动画
function paintRunProgress(job) {
  const bar = $('#run-bar-fill');
  if (!bar) return;
  const wrap = bar.parentElement;
  const done = job.progress?.done || 0;
  const total = job.progress?.total || 0;
  if (total > 0) {
    wrap.classList.remove('is-indeterminate');
    const pct = Math.min(100, Math.max(6, Math.round((done / total) * 100)));
    bar.style.width = `${pct}%`;
    const label = $('#run-progress');
    if (label) label.textContent = `画图 ${done}/${total}`;
  } else {
    wrap.classList.add('is-indeterminate');
  }
}

async function pollJobInner(id, title) {
  let failures = 0;
  for (;;) {
    let job = null;
    try {
      job = await api(`/api/job/${id}`);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (failures > 10) throw err;
      showLog([`连接中断，正在重试（${failures}/10）…`]);
      await wait(Math.min(2000 * failures, 8000));
      continue;
    }
    showLog(job.log || []);
    const stageEl = $('#run-stage');
    if (stageEl) {
      const progress = job.progress?.total ? ` · ${job.progress.done || 0}/${job.progress.total} 张图` : '';
      stageEl.textContent = `${job.stage || '生成中'}${progress}`;
    }
    paintRunProgress(job);
    if (job.status === 'done') {
      const finalTitle = job.title || title;
      state.jobs.unshift({ id, status: 'done', urls: job.urls, sections: job.sections, pages: job.pages, output: job.output, title: finalTitle });
      if (job.output === 'trajectory') showTrajectoryResult(job, finalTitle);
      else showResult(job, finalTitle);
      renderShelf();
      showRunningBanner([], []);
      return;
    }
    if (job.status === 'draft') {
      showOutline(job, job.title || title);
      return;
    }
    if (job.status === 'brief') {
      showTopicBrief(job);
      renderShelf();
      return;
    }
    if (job.status === 'error') {
      showError(job, job.title || title);
      renderShelf();
      await loadState().catch(() => {});
      return;
    }
    await wait(1200);
  }
}

function showTopicBrief(job) {
  clearInterval(state.runTimer);
  state.runTimer = null;
  const box = $('#result');
  box.hidden = false;
  const brief = job.brief || {};
  const list = (items, render) => (items && items.length ? items.map(render).join('') : '<p class="hint">暂无</p>');
  const sources = brief.sources || [];
  const uncertain = brief.uncertain || [];
  box.innerHTML = `<div class="eyebrow">选题单</div><h3>《${escText(brief.title || job.title || job.topic || '未命名')}》</h3>
    <p class="hint">先确认事实和角度，再决定做成一条线还是一篇长文。有不确定项时，建议先补参考资料。</p>
    ${brief.thesis ? `<p class="lead">${escText(brief.thesis)}</p>` : ''}
    ${brief.summary ? `<p class="hint">${escText(brief.summary)}</p>` : ''}
    <details class="brief-more"><summary>调研资料 <span>概念、事件、关系、来源</span></summary>
    <div class="outline">
      <div class="text-block">
        <h3>核心概念</h3>
        ${list(brief.concepts, (c) => `<p><b>${escText(c.name)}</b>：${escText(c.definition)}${c.why ? `<span class="hint">（${escText(c.why)}）</span>` : ''}</p>`)}
      </div>
      ${
        brief.events?.length
          ? `<div class="text-block"><h3>时间线 / 事件</h3>${list(brief.events, (e) => `<p><b>${escText(e.at || '—')}</b> · ${escText(e.label)}${e.note ? `：${escText(e.note)}` : ''}</p>`)}</div>`
          : ''
      }
      ${
        brief.relations?.length
          ? `<div class="text-block"><h3>关系</h3>${list(brief.relations, (r) => `<p>${escText(r.from)} → ${escText(r.to)}（${escText(r.kind)}）${r.note ? `：${escText(r.note)}` : ''}</p>`)}</div>`
          : ''
      }
      ${
        brief.processes?.length
          ? `<div class="text-block"><h3>流程</h3>${list(brief.processes, (p) => `<p><b>${escText(p.name)}</b>：${p.steps.map(escText).join(' → ')}</p>`)}</div>`
          : ''
      }
      ${
        brief.comparisons?.length
          ? `<div class="text-block"><h3>对比</h3>${list(brief.comparisons, (c) => `<p><b>${escText(c.a)}</b> vs <b>${escText(c.b)}</b>：${escText((c.dimensions || []).join('、'))}${c.note ? `（${escText(c.note)}）` : ''}</p>`)}</div>`
          : ''
      }
      ${
        brief.numbers?.length
          ? `<div class="text-block"><h3>数字 / 指标</h3>${list(brief.numbers, (n) => `<p><b>${escText(n.label)}</b>：${escText(n.value)}${n.note ? `（${escText(n.note)}）` : ''}</p>`)}</div>`
          : ''
      }
      ${
        brief.misconceptions?.length
          ? `<div class="text-block"><h3>常见误解</h3>${list(brief.misconceptions, (m) => `<p><s>${escText(m.claim)}</s> → ${escText(m.correction)}</p>`)}</div>`
          : ''
      }
      ${
        sources.length
          ? `<div class="text-block"><h3>来源</h3>${list(sources, (s) => `<p>${escText(s.title)}${s.note ? `：${escText(s.note)}` : ''}</p>`)}</div>`
          : ''
      }
      ${
        uncertain.length
          ? `<div class="text-block"><h3>待核实 / 有争议</h3>${list(uncertain, (u) => `<p>${escText(u)}</p>`)}</div>`
          : ''
      }
    </div></details>
    <label for="brief-note">补充要求（可空）</label>
    <textarea id="brief-note" class="ui-input" rows="3" placeholder="例如：重点讲双缓存树；不要展开 hooks；面向非技术读者"></textarea>
    <div class="row" style="margin-top:12px; gap:12px; align-items:end">
      <div>
        <label for="traj-stops">轨迹站点</label>
        <select id="traj-stops" class="ui-input">
          <option value="0" selected>自动 · 按内容决定</option>
          <option value="8">8 站 · 短</option>
          <option value="12">12 站 · 中</option>
          <option value="16">16 站 · 长</option>
          <option value="20">20 站 · 更丰富</option>
          <option value="24">24 站 · 很丰富</option>
          <option value="30">30 站 · 尽可能完整</option>
        </select>
      </div>
      <div>
        <label for="traj-theme">轨迹主题色</label>
        <select id="traj-theme" class="ui-input">
          ${['terracotta', 'indigo', 'jade', 'crimson'].map((t) => `<option value="${t}"${(job.trajectoryTheme || 'terracotta') === t ? ' selected' : ''}>${{ terracotta: '陶土橙', indigo: '靛蓝', jade: '玉绿', crimson: '绯红' }[t]}</option>`).join('')}
        </select>
      </div>
    </div>
    <p class="hint">站数由内容决定：通常 8–16，材料足够可以到 30；也可以手动锁定。</p>
    <div class="row" style="margin-top:12px">
      <button class="${state.mode === 'longform' ? 'primary' : 'ghost'}" id="make-topic-outline">写成长文</button>
      <button class="${state.mode === 'longform' ? 'ghost' : 'primary'}" id="make-trajectory">生成一条线</button>
    </div>`;
  $('#make-topic-outline').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '规划中…';
    try {
      await api(`/api/topic/${job.id}/outline`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          note: $('#brief-note')?.value.trim() || '',
          sectionCount: Number($('#topic-sections')?.value) || Number(job.sectionCount) || 8,
        }),
      });
      showLog(['已确认知识简报，开始规划视觉提纲…']);
      showRunning({ id: job.id, title: job.title, stage: '规划视觉提纲' }, 'job', job.title);
      await pollJob(job.id, job.title);
    } catch (err) {
      uiToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '写成长文';
    }
  });

  revealResult();
  $('#make-trajectory').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '规划中…';
    try {
      await api(`/api/topic/${job.id}/trajectory`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sectionCount: Number($('#traj-stops')?.value) || 0,
          theme: $('#traj-theme')?.value || job.trajectoryTheme || 'terracotta',
        }),
      });
      showLog(['已确认知识简报，开始规划长图轨迹…']);
      showRunning({ id: job.id, title: job.title, stage: '规划长图轨迹' }, 'job', job.title);
      await pollJob(job.id, job.title);
    } catch (err) {
      uiToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '生成一条线';
    }
  });
}

function showOutline(job, title) {
  clearInterval(state.runTimer);
  state.runTimer = null;
  const box = $('#result');
  box.hidden = false;
  const blocks = job.blocks || [];
  const rowHtml = (b, id) => `<div class="outline-row" data-row data-id="${id}">
      <span class="outline-no"></span>
      <input data-field="title" aria-label="观点标题" value="${escText(b.title || '')}" />
      <input data-field="claim" aria-label="一句话主张" value="${escText(b.claim || '')}" />
      <div class="outline-actions">
        <button type="button" class="mini" data-move="-1" title="上移" aria-label="上移">↑</button>
        <button type="button" class="mini" data-move="1" title="下移" aria-label="下移">↓</button>
        <button type="button" class="mini" data-remove title="删除" aria-label="删除">✕</button>
      </div>
    </div>`;
  box.innerHTML = `<h3>《${escText(title)}》提纲好了，先确认再画图</h3>
    <p class="hint">这一步最便宜：先看它理解得对不对、观点拆得合不合理。可以改、删、加、调整顺序，确认后才开始画图。</p>
    <div class="outline" id="outline-rows">${blocks.map((b, i) => rowHtml(b, i)).join('')}</div>
    <div class="row" style="margin-top:10px">
      <button id="add-outline" class="ghost">+ 新增观点</button>
    </div>
    <div class="row" style="margin-top:12px">
      <button class="primary" id="confirm-outline">确认，开始画图</button>
    </div>`;

  const rowsBox = $('#outline-rows');
  const renumber = () => {
    [...rowsBox.querySelectorAll('[data-row]')].forEach((row, i) => {
      row.querySelector('.outline-no').textContent = String(i + 1).padStart(2, '0');
    });
  };
  rowsBox.addEventListener('click', (e) => {
    const row = e.target.closest('[data-row]');
    if (!row) return;
    if (e.target.closest('[data-remove]')) {
      row.remove();
      renumber();
      return;
    }
    const move = e.target.closest('[data-move]');
    if (!move) return;
    const dir = Number(move.dataset.move);
    const sibling = dir < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (sibling) {
      if (dir < 0) rowsBox.insertBefore(row, sibling);
      else rowsBox.insertBefore(sibling, row);
      renumber();
    }
  });
  $('#add-outline').addEventListener('click', () => {
    rowsBox.insertAdjacentHTML('beforeend', rowHtml({ title: '', claim: '' }, ''));
    renumber();
    rowsBox.lastElementChild?.querySelector('[data-field="title"]')?.focus();
  });
  renumber();

  $('#confirm-outline').addEventListener('click', async () => {
    const btn = $('#confirm-outline');
    const payload = [...rowsBox.querySelectorAll('[data-row]')]
      .map((row) => ({
        id: row.dataset.id === '' ? null : Number(row.dataset.id),
        title: row.querySelector('[data-field="title"]').value.trim(),
        claim: row.querySelector('[data-field="claim"]').value.trim(),
      }))
      .filter((b) => b.title || b.claim);
    if (payload.length === 0) {
      uiToast('至少保留一个观点。', 'error');
      return;
    }
    btn.disabled = true;
    btn.textContent = '开始画图…';
    try {
      await api(`/api/job/${job.id}/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ blocks: payload }),
      });
      showLog(['已确认，开始画图…']);
      showRunning({ id: job.id, title, stage: '准备画图' }, 'job', title);
      await pollJob(job.id, title);
    } catch (err) {
      uiToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '确认，开始画图';
    }
  });
}

function showError(job, title) {
  clearInterval(state.runTimer);
  state.runTimer = null;
  const box = $('#result');
  box.hidden = false;
  const cancelled = job.stage === '已取消' || /取消/.test(job.error || '');
  box.innerHTML = `<div class="run-head"><span class="run-dot is-off" aria-hidden="true"></span><h3>${cancelled ? '已取消' : '生成中断了'}</h3></div>
    <p class="hint">${escText(job.error || '未知错误')}</p>
    <p class="hint">已经完成的部分都存下来了（理解、讲稿、画好的图）。点「从断点继续」只会补没做完的部分，不会重复花前面的额度。</p>
    <div class="row">
      ${/API key|api 键|还没有填 API key|401|未配置/i.test(job.error || '') ? '<button class="primary" id="goto-setup-for-key">去设置检查密钥</button>' : '<button class="primary" id="resume-job">从断点继续</button>'}
      ${job.error ? `<button class="ghost" id="copy-error">复制错误信息</button>` : ''}
    </div>`;
  $('#copy-error')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(job.error || '');
      uiToast('错误信息已复制');
    } catch {
      uiAlert(job.error || '');
    }
  });
  $('#goto-setup-for-key')?.addEventListener('click', () => {
    switchTab('setup');
    $('#apikey')?.focus();
  });
  const btn = $('#resume-job');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = '继续中…';
    try {
      await api(`/api/job/${job.id}/resume`, { method: 'POST' });
      await pollJob(job.id, title);
    } catch (err) {
      uiToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '从断点继续';
    }
  });
}

$('#generate').addEventListener('click', async () => {
  const btn = $('#generate');
  const title = $('#title').value.trim() || '未命名长文';
  const text = $('#text').value.trim();
  if (text.length < 50) {
    uiToast('正文太短，至少 50 字。', 'error');
    return;
  }
  if (text.length > 60000 && !(await uiConfirm('正文超过 6 万字，本次只会使用前 6 万字。继续？'))) return;
  btn.disabled = true;
  btn.textContent = '生成中…';
  $('#result').hidden = true;
  showLog(['准备中…']);
  if (!await requireModelOrGuide('生成')) { btn.disabled = false; btn.textContent = '开始生成'; return; }
  try {
    const res = await api('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        source: 'text',
        title,
        text,
        style: state.config?.figureStyle || 'standard',
        noFigures: !$('#with-figures')?.checked,
      }),
    });
    if (res.done) {
      openExternal(res.url);
    } else {
      if (res.truncated) showLog(['正文超过 6 万字，只使用前 6 万字。']);
      showRunning({ id: res.jobId, title, stage: '准备' }, 'job', title);
      await pollJob(res.jobId, title);
    }
  } catch (err) {
    showLog([`失败：${err.message}`]);
    uiToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '开始生成';
  }
});

// 音视频取材/转写/生成报告
let avState = { file: null, sourceMeta: null };
const avDrop = $('#av-dropzone');
function paintTextCount() {
  const box = $('#text');
  const el = $('#text-count');
  if (!box || !el) return;
  const n = box.value.trim().length;
  if (n === 0) el.textContent = '';
  else if (n < 50) el.textContent = `已输入 ${n.toLocaleString('zh-CN')} 字，还差 ${50 - n} 字达到 50 字门槛`;
  else if (n > 60000) el.textContent = `已输入 ${n.toLocaleString('zh-CN')} 字，超出 6 万字的部分会自动截断`;
  else el.textContent = `已输入 ${n.toLocaleString('zh-CN')} 字`;
}
$('#text')?.addEventListener('input', paintTextCount);

const pickAvFile = (f) => {
  if (!f) return;
  avState.file = f;
  const mb = f.size / 1024 / 1024;
  const size = mb >= 1 ? `${Math.round(mb)}MB` : `${Math.max(1, Math.round(f.size / 1024))}KB`;
  $('#av-file-name').textContent = `${f.name} · ${size}`;
  if (avDrop) avDrop.classList.add('has-file');
  $('#av-url').value = ''; // 文件优先，清链接避免歧义
  const clear = $('#av-file-clear');
  if (clear) clear.hidden = false;
};

function clearAvFile() {
  avState.file = null;
  const input = $('#av-file');
  if (input) input.value = '';
  if (avDrop) avDrop.classList.remove('has-file');
  const name = $('#av-file-name');
  if (name) name.textContent = '或点击选择 · mp3 / m4a / wav / mp4 / mov';
  const clear = $('#av-file-clear');
  if (clear) clear.hidden = true;
}

$('#av-file-clear')?.addEventListener('click', (e) => {
  e.stopPropagation();
  clearAvFile();
});

// 反过来也一样：贴了新链接就不该继续用之前选过的本地文件
$('#av-url')?.addEventListener('input', (e) => {
  if (e.target.value.trim() && avState.file) clearAvFile();
});
$('#av-file-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('#av-file').click();
});
if (avDrop) {
  avDrop.addEventListener('click', () => $('#av-file').click());
  avDrop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      $('#av-file').click();
    }
  });
  for (const type of ['dragenter', 'dragover']) {
    avDrop.addEventListener(type, (e) => {
      e.preventDefault();
      avDrop.classList.add('is-drag');
    });
  }
  for (const type of ['dragleave', 'dragend']) {
    avDrop.addEventListener(type, () => avDrop.classList.remove('is-drag'));
  }
  avDrop.addEventListener('drop', (e) => {
    e.preventDefault();
    avDrop.classList.remove('is-drag');
    const f = e.dataTransfer?.files?.[0];
    if (f) pickAvFile(f);
  });
}
$('#av-file').addEventListener('change', (e) => {
  pickAvFile(e.target.files?.[0] || null);
});
async function runAVTranscribe(btn, msg, { silent = false, manageButton = true } = {}) {
  const url = $('#av-url').value.trim();
  if (!avState.file && !url) {
    if (!silent) uiToast('先上传音视频，或粘贴视频链接。', 'error');
    throw new Error('先上传音视频，或粘贴视频链接。');
  }
  const label = btn.textContent;
  if (manageButton) {
    btn.disabled = true;
    btn.textContent = '取材中…';
  }
  msg.textContent = '开始取材…';
  try {
    let res;
    if (avState.file) {
      msg.textContent = '上传中…';
      res = await apiBlob('/api/av', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(avState.file.name) },
        body: avState.file,
      }).then((r) => r.json());
    } else {
      res = await api('/api/av', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url, title: $('#av-title').value.trim() }),
      });
    }
    if (res.error) throw new Error(res.error);
    $('#av-transcript').value = res.transcript || '';
    if (res.title && !$('#av-title').value.trim()) $('#av-title').value = res.title;
    avState.sourceMeta = { platformName: res.platform || '', url: url || '' };
    msg.textContent = `转写完成：${(res.transcript || '').length} 字${res.sourceKind === 'subtitle' ? '（来自字幕）' : '（语音转写）'}。`;
    renderAVLog(res.log);
    return res;
  } catch (err) {
    msg.textContent = `失败：${err.message}`;
    // 缺工具 / 缺七牛 / 缺 key 这类问题，直接把「贴文字稿」的路铺到眼前
    if (/未安装|七牛|语音转写还缺|API Key/i.test(err.message)) {
      const adv = $('#av-advanced');
      if (adv) adv.open = true;
      $('#av-transcript')?.focus();
    }
    if (url && !avState.file) {
      const box = $('#av-cookie-fallback');
      if (box) {
        box.classList.add('is-recommended');
        box.open = true;
        const note = $('#av-cookie-note');
        if (note) note.textContent = `抓取失败：${err.message}。最稳的办法是在 App 里保存视频后上传文件；程序已自动试过本机浏览器登录态。`;
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    if (!silent) uiToast(err.message, 'error');
    throw err;
  } finally {
    if (manageButton) {
      btn.disabled = false;
      btn.textContent = label;
    }
  }
}

// 能力就绪提示：让用户在点之前就知道走哪条路
function paintAvCaps() {
  const el = $('#av-caps');
  if (!el) return;
  const caps = state.av;
  if (!caps) { el.hidden = true; return; }
  el.hidden = false;
  if (caps.asrReady) {
    el.textContent = '本机 ffmpeg / yt-dlp、上传与语音转写都已就绪：字幕和音频两条路都能走。';
    el.classList.remove('is-warn');
    return;
  }
  el.classList.add('is-warn');
  const miss = [];
  if (!caps.ytdlp) miss.push('本机 yt-dlp');
  if (!caps.ffmpeg) miss.push('本机 ffmpeg');
  if (!caps.qiniu) miss.push('七牛上传配置');
  if (!caps.asr) miss.push('转写用的 API Key');
  el.textContent = caps.subtitleReady
    ? `带字幕的链接可以直接生成；语音转写还缺 ${miss.join('、')}。没有字幕时请把文字稿贴进「高级选项」。`
    : `缺少 ${miss.join('、')}，暂时无法取材。可以先在「高级选项」里粘贴已有文字稿。`;
}

$('#av-paste')?.addEventListener('click', () => {
  const adv = $('#av-advanced');
  if (adv) adv.open = true;
  $('#av-transcript')?.focus();
});

$('#av-transcribe').addEventListener('click', async () => {
  try { await runAVTranscribe($('#av-transcribe'), $('#av-msg')); } catch { /* 已提示 */ }
});
$('#av-generate').addEventListener('click', async () => {
  const btn = $('#av-generate');
  btn.disabled = true;
  btn.textContent = '生成中…';
  $('#av-gen-msg').textContent = '准备中…';
  if (!await requireModelOrGuide('生成报告')) {
    btn.disabled = false;
    btn.textContent = '一键生成报告';
    return;
  }
  try {
    // 一键：转写稿为空时，先自动取材转写。
    let text = $('#av-transcript').value.trim();
    if (text.length < 50) {
      $('#av-gen-msg').textContent = '先取材转写…（可能需要 1-3 分钟）';
      const tr = await runAVTranscribe($('#av-generate'), $('#av-gen-msg'), { silent: true, manageButton: false });
      text = (tr.transcript || '').trim();
    }
    if (text.length < 50) throw new Error('转写稿太短，换个来源或直接上传文件试试。');
    const title = $('#av-title').value.trim() || '阅读报告';
    const res = await api('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        source: 'av',
        title,
        text,
        style: 'standard',
        output: 'report',
        // 「报告形式」决定结构，「生成配图」只决定画不画图：
        // 关掉配图仍然是精读/速览报告，不再被降级成纯文字版。
        reportMode: $('#av-mode')?.value || 'standard',
        noFigures: !$('#with-figures')?.checked,
        sourceMeta: avState.sourceMeta,
      }),
    });
    if (res.truncated) showLog(['转写稿超过 6 万字，只使用前 6 万字。']);
    $('#av-gen-msg').textContent = '已提交，正在生成报告…';
    showRunning({ id: res.jobId, title, stage: '准备' }, 'job', title);
    await pollJob(res.jobId, title);
    $('#av-gen-msg').textContent = '报告已生成，见下方结果。';
  } catch (err) {
    $('#av-gen-msg').textContent = `失败：${err.message}`;
    uiToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键生成报告';
  }
});
function renderAVLog(log) {
  if (!Array.isArray(log) || !log.length) return;
  const el = $('#av-msg');
  el.textContent = log.join(' · ');
}

$('#start-topic').addEventListener('click', async () => {
  const topic = $('#topic').value.trim();
  if (topic.length < 2) {
    uiToast('先写一个完整的主题，例如「React Fiber 的原理」。', 'error');
    return;
  }
  const btn = $('#start-topic');
  btn.disabled = true;
  btn.textContent = '生成中…';
  $('#result').hidden = true;
  showLog(['准备生成…']);
  if (!await requireModelOrGuide('生成')) {
    btn.disabled = false;
    btn.textContent = '开始生成';
    return;
  }
  try {
    const res = await api('/api/topic', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        topic,
        angle: $('#topic-angle').value.trim(),
        audience: $('#topic-audience').value,
        sectionCount: Number($('#topic-sections').value) || 8,
        theme: $('#topic-theme')?.value || 'terracotta',
        sourceText: $('#topic-source').value.trim(),
        style: 'standard',
        // 一键：AI 决定提纲，中途不停；是否配图由开关决定。
        auto: true,
        autoKind: state.mode === 'trajectory' ? 'trajectory' : 'longform',
        withFigures: Boolean($('#with-figures')?.checked),
      }),
    });
    showRunning({ id: res.jobId, title: topic, stage: '调研主题' }, 'job', topic);
    await pollJob(res.jobId, topic);
  } catch (err) {
    showLog([`失败：${err.message}`]);
    uiToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '开始生成';
  }
});

// 轨迹有专门的编辑器，混进正文编辑器只会得到一片空白
function isDocJob(j) {
  return j.status === 'done' && j.urls && j.output !== 'trajectory';
}

async function latestJob() {
  const data = await api('/api/state').catch(() => null);
  if (!data) return null;
  return (data.jobs || []).find(isDocJob) || null;
}

const FIGURE_TYPES = [
  ['', '自动（换两种）'],
  ['concept-map', '概念地图'],
  ['mind-map', '思维导图'],
  ['causal-chain', '因果链'],
  ['flow', '流程'],
  ['compare', '对比'],
  ['timeline', '时间线'],
  ['quantity', '数量图'],
  ['architecture', '架构图'],
  ['sequence', '时序图'],
  ['state-machine', '状态机'],
  ['tree', '树 / 层级'],
  ['matrix', '四象限'],
  ['pyramid', '金字塔'],
  ['funnel', '漏斗'],
  ['scene', '场景插图'],
  ['infographic', '信息图'],
];

function typeOptions(current) {
  return FIGURE_TYPES.map(
    ([v, label]) => `<option value="${v}"${v === current ? ' selected' : ''}>${label}</option>`,
  ).join('');
}

const FIGURE_VARIANTS = {
  'concept-map': [['', '默认构图'], ['radial', '环形'], ['hub', '中心辐射']],
  'causal-chain': [['', '默认构图'], ['grid', '换行网格'], ['linear', '单行直线']],
  flow: [['', '默认构图'], ['vertical', '纵向步骤'], ['pipeline', '横向流水线']],
  compare: [['', '默认构图'], ['columns', '左右两栏'], ['scale', '天平对照']],
  timeline: [['', '默认构图'], ['horizontal', '横向时间轴'], ['vertical', '纵向里程碑']],
  quantity: [['', '默认构图'], ['bars', '柱状图'], ['line', '折线趋势']],
  architecture: [['', '默认分栏'], ['columns', '按模块分栏'], ['layers', '按层分栏']],
  sequence: [['', '纵向时序'], ['vertical', '纵向时序']],
  'state-machine': [['', '网格'], ['grid', '网格'], ['cycle', '环形']],
  tree: [['', '树状'], ['tree', '树状']],
  'mind-map': [['', '默认构图'], ['tree', '树状'], ['radial', '放射']],
  infographic: [['', '默认构图'], ['row', '横向'], ['column', '纵向']],
};

function variantOptions(type, current) {
  const list = FIGURE_VARIANTS[type] || [['', '默认构图']];
  return list
    .map(([v, label]) => `<option value="${v}"${v === (current || '') ? ' selected' : ''}>${label}</option>`)
    .join('');
}

function editField(label, name, value, textarea) {
  return `<div class="text-field"><label>${label}</label>${
    textarea ? `<textarea data-f="${name}">${escText(value)}</textarea>` : `<input data-f="${name}" value="${escText(value)}" />`
  }</div>`;
}

function setPreview(url) {
  const frame = $('#preview-frame');
  if (!frame || !url) return;
  frame.src = `${url}?v=${Date.now()}`;
  const link = $('#preview-open');
  if (link) link.href = url;
}

async function fillEditTargets(currentId) {
  const st = await api('/api/state').catch(() => null);
  if (!st) return;
  const opts = [];
  for (const b of st.library || []) {
    if (!b.chapterJobs || b.chapterJobs.length === 0) continue;
    opts.push(`<optgroup label="《${escText(b.title)}》">`);
    for (const c of b.chapterJobs) {
      if (!c.id) continue;
      opts.push(`<option value="${c.id}" data-book="${b.id}"${c.id === currentId ? ' selected' : ''}>${escText(c.title)}</option>`);
    }
    opts.push('</optgroup>');
  }
  const single = (st.jobs || []).filter((j) => !j.bookId && isDocJob(j));
  if (single.length > 0) {
    opts.push('<optgroup label="单篇任务">');
    for (const j of single) {
      const mark = j.output === 'report' ? '[报告] ' : '[长文] ';
      opts.push(`<option value="${j.id}"${j.id === currentId ? ' selected' : ''}>${escText(mark + (j.title || '未命名'))}</option>`);
    }
    opts.push('</optgroup>');
  }
  $('#edit-target').innerHTML = opts.length
    ? opts.join('')
    : '<option value="">还没有可编辑的长文或报告（轨迹请在作品页「编辑站点」里改）</option>';
}

function paintEditCrumb(job) {
  const tag = $('#edit-kind');
  const name = $('#edit-name');
  if (!tag || !name) return;
  const label = job.output === 'report' ? '报告' : '长文';
  tag.textContent = `作品 / 编辑 · ${label}`;
  tag.hidden = false;
  name.textContent = job.title || '';
  name.hidden = false;
}

// 报告页在 iframe 里内联保存成功后，重新拉一次左侧表单，避免随后被旧内容覆盖
window.addEventListener('message', (e) => {
  if (e.data?.type !== 'mojuan:saved') return;
  const id = state.editingJob;
  if (!id || (e.data.jobId && e.data.jobId !== id)) return;
  uiToast('右侧已保存，正在刷新左侧内容');
  loadEditor(id).catch(() => {});
});

function figureReviewKey(jobId) {
  return `figreview:${jobId}`;
}

function loadFigureReview(jobId) {
  try {
    return JSON.parse(localStorage.getItem(figureReviewKey(jobId)) || '{}');
  } catch {
    return {};
  }
}

function saveFigureReview(jobId, data) {
  try {
    localStorage.setItem(figureReviewKey(jobId), JSON.stringify(data));
  } catch {
    /* ignore */
  }
}

function renderFigureOverview(jobId, content, figs) {
  const box = $('#fig-overview');
  if (!box) return;
  const review = loadFigureReview(jobId);
  const unpassedOnly = Boolean(state.overviewUnpassed);
  state.overviewContent = content;
  state.overviewFigs = figs;
  const total = content.blocks.length;
  const passed = content.blocks.filter((_, i) => review[i]).length;
  const typeCounts = {};
  for (const fig of figs?.figures || []) {
    if (fig?.type) typeCounts[fig.type] = (typeCounts[fig.type] || 0) + 1;
  }
  const typeSummary = Object.entries(typeCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => `${type} ${count}`)
    .join(' · ');
  const cards = content.blocks
    .map((block, i) => {
      if (unpassedOnly && review[i]) return '';
      const fig = figs?.figures?.[i];
      const locked = Boolean(fig?.locked);
      const passed = Boolean(review[i]);
      return `<div class="fig-ov-card${locked ? ' locked' : ''}${passed ? ' passed' : ''}" data-ov-card="${i}">
        <div class="fig-ov-thumb">${fig?.svg || '<span class="hint">这一节没有图</span>'}</div>
        <div class="fig-ov-head">
          <b>${String(i + 1).padStart(2, '0')} · ${escText(fig?.type || '无图')}${fig?.variant ? ` · ${escText(fig.variant)}` : ''}</b>
          ${locked ? '<span class="tag done">锁定</span>' : ''}
          ${passed ? '<span class="tag done">通过</span>' : ''}
        </div>
        <p class="fig-ov-claim">${escText(block.claim || '')}</p>
        <div class="fig-ov-actions">
          <button class="mini" data-ov-goto="${i}">定位</button>
          ${fig?.hasFigure ? `<button class="mini" data-ov-alt="${i}">换一张</button>` : ''}
          <button class="mini" data-ov-lock="${i}" data-locked="${locked ? 1 : 0}">${locked ? '解锁' : '锁定'}</button>
          <button class="mini" data-ov-pass="${i}">${passed ? '取消通过' : '通过'}</button>
        </div>
      </div>`;
    })
    .join('');

  box.innerHTML = cards || '<p class="hint">没有符合条件的图。</p>';
  const countEl = $('#ov-count');
  if (countEl) countEl.textContent = `${typeSummary}${typeSummary ? ' · ' : ''}${passed}/${total} 已通过`;
  const check = $('#ov-unpassed');
  if (check) check.checked = unpassedOnly;

  const scrollToBlock = (i) => {
    const el = document.querySelector(`.edit-block[data-i="${i}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  box.querySelectorAll('[data-ov-goto]').forEach((btn) =>
    btn.addEventListener('click', () => scrollToBlock(Number(btn.dataset.ovGoto))),
  );
  box.querySelectorAll('[data-ov-alt]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.ovAlt);
      scrollToBlock(i);
      document.querySelector(`[data-alt="${i}"]`)?.click();
    }),
  );
  box.querySelectorAll('[data-ov-lock]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const i = Number(btn.dataset.ovLock);
      const locked = btn.dataset.locked !== '1';
      btn.disabled = true;
      try {
        await api(`/api/job/${jobId}/figures/${i}/lock`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ locked }),
        });
        if (figs?.figures?.[i]) figs.figures[i].locked = locked;
        renderFigureOverview(jobId, content, figs);
      } catch (err) {
        uiToast(err.message, 'error');
        btn.disabled = false;
      }
    }),
  );
  box.querySelectorAll('[data-ov-pass]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.ovPass);
      const next = { ...loadFigureReview(jobId) };
      if (next[i]) delete next[i];
      else next[i] = true;
      saveFigureReview(jobId, next);
      renderFigureOverview(jobId, content, figs);
    }),
  );
}

let editorGen = 0;

async function loadEditor(jobId) {
  const gen = ++editorGen;
  const box = $('#edit-blocks');
  box.innerHTML = '<p class="hint">加载中…</p>';
  const job = jobId ? await api(`/api/job/${jobId}`).catch(() => null) : await latestJob();
  if (gen !== editorGen) return;
  if (!job) {
    box.innerHTML = '<p class="hint">还没有生成过长文。</p>';
    return;
  }
  const loaded = await loadEditorContent(job, gen);
  if (!loaded) return;
  renderEditorBlocks(job, loaded.content, loaded.figs);
  const duplicatesDone = await loadEditorDuplicates(gen);
  if (!duplicatesDone) return;
  setPreview(job.urls?.study || job.urls?.doc || job.url);
}

// 拉取正文与插图数据，并设置编辑器状态（含跨篇重复所需上下文）。
// 返回 null 表示代际已过期或内容加载失败，调用方须直接丢弃本次渲染。
async function loadEditorContent(job, gen) {
  const box = $('#edit-blocks');
  const [content, figs] = await Promise.all([
    api(`/api/job/${job.id}/content`).catch(() => null),
    api(`/api/job/${job.id}/figures`).catch(() => null),
  ]);
  if (gen !== editorGen) return null;
  if (!content) {
    box.innerHTML = '<p class="hint">加载失败。</p>';
    return null;
  }
  paintEditCrumb(job);
  state.editingJob = job.id;
  state.editingUrl = job.urls?.study || job.urls?.doc || job.url;
  state.dirty = false;
  $('#save-all').textContent = '保存并重排';
  await fillEditTargets(job.id);
  if (gen !== editorGen) return null;
  const sel = $('#edit-target');
  state.editingBook = sel?.selectedOptions?.[0]?.dataset?.book || null;
  $('#edit-book-title').value = content.title || job.title || '';
  return { content, figs };
}

function editorBlockHtml(content, figs, { isReport = false } = {}) {
  return content.blocks
    .map((b, i) => {
      const f = figs?.figures?.[i];
      return `<div class="edit-block${f?.locked ? ' is-locked' : ''}" data-i="${i}">
        <h3>观点 ${String(i + 1).padStart(2, '0')}${f?.type ? ` · ${escText(f.type)}` : ''}${f?.variant ? ` · ${escText(f.variant)}` : ''}${f?.locked ? ' · 已锁定' : ''}</h3>
        <div class="edit-body">
          <div class="edit-text">
            ${editField('标题', 'title', b.title || '')}
            ${editField('主张', 'claim', b.claim || '')}
            ${editField('正文', 'prose', (b.prose || []).join('\n'), true)}
            ${editField('定义', 'definition', b.definition || '', true)}
            ${isReport ? '' : editField('例子', 'examples', (b.examples || []).join('\n'), true)}
            ${isReport ? '' : editField('想一想', 'think', b.think || b.question || '')}
            ${editField('记住', 'recap', b.recap || '')}
            ${isReport ? '' : editField('导读旁白', 'voice', b.voice || '')}
          </div>
          <div class="edit-fig">
            <div class="thumb">${f?.svg || '<span class="hint">这一节没有图</span>'}</div>
            <select data-type="${i}">${typeOptions(f?.type || '')}</select>
            <select data-variant="${i}">${variantOptions(f?.type || '', f?.variant || '')}</select>
            <input class="ui-input fig-note" data-note="${i}" placeholder="想怎么改？（可空）" aria-label="图的修改意见" />
            <div class="row"><button data-alt="${i}">换一张</button></div>
            <div class="alts" id="alts-${i}"></div>
          </div>
        </div>
      </div>`;
    })
    .join('');
}

function renderEditorBlocks(job, content, figs) {
  const box = $('#edit-blocks');
  box.innerHTML = editorBlockHtml(content, figs, { isReport: job.output === 'report' });

  box.querySelectorAll('[data-alt]').forEach((btn) =>
    btn.addEventListener('click', () => openAlternatives(job.id, btn)),
  );

  box.querySelectorAll('[data-type]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const i = sel.dataset.type;
      const variantSel = box.querySelector(`[data-variant="${i}"]`);
      if (variantSel) variantSel.innerHTML = variantOptions(sel.value, '');
    });
  });

  renderFigureOverview(job.id, content, figs);
}

// 拉取当前合集的跨篇重复并渲染重复提示条。
// 返回 false 表示代际已过期，调用方须跳过后续步骤。
async function loadEditorDuplicates(gen) {
  if (!state.editingBook) {
    $('#dup-strip').hidden = true;
    return true;
  }
  const book = await api(`/api/book/${state.editingBook}`).catch(() => null);
  if (gen !== editorGen) return false;
  const strip = $('#dup-strip');
  state.duplicates = book?.duplicates || [];
  if (book && book.duplicates?.length) {
    strip.hidden = false;
    strip.innerHTML = `<b>跨篇重复</b>${book.duplicates
      .map(
        (d, i) => `<p>《${escText(d.a)}》 ↔ 《${escText(d.b)}》：${escText(d.text)}
            <button data-goto="${escText(d.a)}">看 A</button><button data-goto="${escText(d.b)}">看 B</button>
            <button data-merge-index="${i}">合并</button></p>`,
      )
      .join('')}`;
    strip.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = (book.chapters || []).find((c) => c.title === btn.dataset.goto && c.jobId);
        if (ch) loadEditor(ch.jobId);
      });
    });
    strip.querySelectorAll('[data-merge-index]').forEach((btn) => {
      btn.addEventListener('click', () => mergeDuplicateClick(btn));
    });
  } else {
    strip.hidden = true;
  }
  return true;
}

async function mergeDuplicateClick(btn) {
  const d = state.duplicates[Number(btn.dataset.mergeIndex)];
  if (!d) return;
  if (!(await uiConfirm(`从《${d.b}》删除重复观点「${d.text}」，保留《${d.a}》的版本？`))) return;
  btn.disabled = true;
  btn.textContent = '合并中…';
  try {
    await api(`/api/book/${state.editingBook}/dedupe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(d),
    });
    const current = state.editingJob;
    await loadEditor(current);
    const fresh = await api(`/api/book/${state.editingBook}`).catch(() => null);
    if (fresh?.url) setPreview(fresh.url);
    $('#save-msg').textContent = '已合并重复观点，合集已重排。';
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = '合并';
  }
}

async function openAlternatives(jobId, btn) {
  const index = btn.dataset.alt;
  const card = btn.closest('.edit-block');
  const note = card.querySelector(`[data-note="${index}"]`)?.value.trim() || '';
  const type = card.querySelector(`[data-type="${index}"]`).value;
  const variant = card.querySelector(`[data-variant="${index}"]`)?.value || '';
  const alts = card.querySelector(`#alts-${index}`);
  btn.disabled = true;
  btn.textContent = '生成中…';
  alts.innerHTML = '<p class="hint">正在生成两个候选…</p>';
  try {
    const res = await api(`/api/job/${jobId}/figures/${index}/alternatives`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ note, type, variant }),
    });
    if (!res.alternatives.length) {
      alts.innerHTML = '<p class="hint">这次没生成出合格候选，换个图型再试。</p>';
      return;
    }
    alts.innerHTML = res.alternatives
      .map(
        (a, k) => `<div class="alt">
          <div class="hint">候选 ${k + 1} · ${escText(a.type)}</div>
          <div>${a.svg}</div>
          <button class="primary" data-pick="${index}:${k}">用这张</button>
        </div>`,
      )
      .join('');
    alts.querySelectorAll('[data-pick]').forEach((pick) =>
      pick.addEventListener('click', async () => {
        const [idx, k] = pick.dataset.pick.split(':');
        pick.disabled = true;
        pick.textContent = '应用中…';
        try {
          await api(`/api/job/${jobId}/figures/${idx}/select`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ figure: res.alternatives[Number(k)].figure }),
          });
        } catch (err) {
          uiToast(err.message, 'error');
          pick.disabled = false;
          pick.textContent = '用这张';
          return;
        }
        const alt = res.alternatives[Number(k)];
        card.querySelector('.thumb').innerHTML = alt.svg;
        if (state.overviewFigs?.figures?.[Number(idx)]) {
          state.overviewFigs.figures[Number(idx)] = { ...alt.figure, svg: alt.svg };
          if (!$('#fig-overview').hidden) renderFigureOverview(jobId, state.overviewContent, state.overviewFigs);
        }
        const h3 = card.querySelector('h3');
        if (h3) h3.textContent = h3.textContent.replace(/·\s*[^·]+$/, `· ${alt.type || ''}`.trimEnd());
        setPreview(state.editingUrl);
        alts.innerHTML = '<p class="hint">已替换，预览已更新。</p>';
        pick.textContent = '已更新';
      }),
    );
  } catch (err) {
    alts.innerHTML = `<p class="hint">${escText(err.message)}</p>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '换一张';
  }
}

function markEditorDirty() {
  state.dirty = true;
  const btn = $('#save-all');
  if (btn && !btn.disabled) btn.textContent = '保存并重排 *';
  const msg = $('#save-msg');
  if (msg && !msg.textContent.startsWith('保存中')) msg.textContent = '有未保存修改';
}

async function saveEditor() {
  const id = state.editingJob;
  if (!id) return;
  const btn = $('#save-all');
  btn.disabled = true;
  btn.textContent = '保存中…';
  state.dirty = false;
  const blocks = [...document.querySelectorAll('.edit-block')].map((card) => {
    const out = {};
    card.querySelectorAll('[data-f]').forEach((el) => { out[el.dataset.f] = el.value; });
    return out;
  });
  try {
    const res = await api(`/api/job/${id}/content`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: $('#edit-book-title').value, blocks }),
    });
    state.editingUrl = res.url;
    if (state.editingBook) {
      const book = await api(`/api/book/${state.editingBook}/reassemble`, { method: 'POST' }).catch(() => null);
      if (book) {
        state.editingUrl = book.url;
        setPreview(book.url);
        const dup = book.duplicates?.length || 0;
        $('#save-msg').textContent = dup
          ? `已保存，合集已重排。发现 ${dup} 处跨篇重复。`
          : '已保存，合集已重排。';
      } else {
        setPreview(res.url);
        $('#save-msg').textContent = '已保存，预览已更新（合集重排失败）。';
      }
    } else {
      setPreview(res.url);
      $('#save-msg').textContent = '已保存，预览已更新。';
    }
    renderShelf();
  } catch (err) {
    state.dirty = true;
    $('#save-msg').textContent = `保存失败：${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = state.dirty ? '保存并重排 *' : '保存并重排';
  }
}

function revealResult() {
  clearInterval(state.runTimer);
  state.runTimer = null;
  const box = $('#result');
  if (box) setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
}

function escText(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function shelfActionGroup(label, items) {
  const alive = (items || []).filter(Boolean);
  if (alive.length === 0) return '';
  return `<div class="row-more__group"><span class="row-more__label">${label}</span>${alive.join('')}</div>`;
}

/** 作品卡「更多」：按 状态 / 编辑 / 导出 / 发布 / 删除 分组 */
function shelfActions(it) {
  const id = it.id;
  const state = it.book && it.bookStatus === 'running'
    ? `<button class="mini" data-watch-book="${id}">查看进度</button>`
    : it.book && it.bookStatus !== 'done'
      ? `<button class="mini" data-resume-book="${id}">继续生成</button>`
      : '';
  const edit = it.trajectory
    ? [`<button class="mini" data-edit-traj="${id}">编辑站点</button>`,
       `<button class="mini" data-traj-figures="${id}" data-mode="${it.figureCount ? 'replace' : 'append'}">${it.figureCount ? '重画图解' : '补配图解'}</button>`,
       `<button class="mini" data-verify="${id}">核查事实</button>`]
    : it.book
      ? []
      : [`<button class="mini" data-figjob="${id}">编辑正文</button>`,
         `<button class="mini" data-regen-job="${id}" data-scope="figures">重画插图</button>`,
         `<button class="mini" data-regen-job="${id}" data-scope="all">整篇重来</button>`];
  const exportItems = it.trajectory
    ? [`<button class="mini" data-export-traj="${id}">网页包</button>`,
       `<button class="mini" data-export-xhs="${id}">小红书 18 张</button>`]
    : it.book
      ? [`<button class="mini" data-export-md="${id}">Markdown 包</button>`]
      : [`<button class="mini" data-export-md-job="${id}">Markdown 包</button>`];
  const publish = it.trajectory
    ? [`<button class="mini" data-publish-qiniu="${id}">发布到七牛</button>`]
    : it.book
      ? [`<button class="mini" data-publish-folio="${id}">发布到 Folio</button>`]
      : [`<button class="mini" data-publish-qiniu="${id}">发布到七牛</button>`]; // 单篇长文 / 报告都支持七牛
  const del = it.book
    ? `<button class="mini danger" data-del-book="${id}">删除合集</button>`
    : `<button class="mini danger" data-del-job="${id}">删除</button>`;
  return `<details class="row-more"><summary>更多</summary><div class="row-more__panel">
      ${state}
      ${shelfActionGroup('编辑', edit)}
      ${shelfActionGroup('导出', exportItems)}
      ${shelfActionGroup('发布', publish)}
      <span class="row-more__sep"></span>
      ${del}
    </div></details>`;
}

// 书架：由 jobs 生成的条目（含排序，保持同合集内章节顺序）。
function shelfJobItems(data) {
  const bookById = new Map((data.library || []).map((b) => [b.id, b]));
  const jobItems = data.jobs.flatMap((j) => {
    const parentBook = j.bookId ? bookById.get(j.bookId) : null;
    if (j.status === 'done' && j.urls) {
      const isReport = j.output === 'report';
      const isTraj = j.output === 'trajectory';
      const kind = isTraj ? 'trajectory' : isReport ? 'report' : parentBook ? 'chapter' : 'longform';
      return [
        {
          title: j.title || '未命名',
          url: isTraj ? j.urls.story : (j.urls.doc || j.urls.study),
          tag: isTraj ? '轨迹' : isReport ? '报告' : parentBook ? '篇章' : '长文',
          kind,
          versionKey: String(j.title || '未命名').trim(), // 同标题视为同一作品的不同版本
          created: j.created || 0,
          trajectory: isTraj,
          figureCount: isTraj ? (j.figureCount || 0) : 0,
          group: parentBook ? `《${parentBook.title}》` : '',
          parentBookId: parentBook?.id || '',
          bookOrder: parentBook?.chapterJobs?.findIndex((c) => c.id === j.id) ?? 999,
          pages: `${j.sections || j.pages?.study || 0} ${isTraj ? '站' : '节'}`,
          id: j.id,
          qiniuUrl: j.qiniuUrl || '',
        },
      ];
    }
    const loose = (extra) => ({ title: j.title || '未命名', created: j.created || 0, id: j.id, ...extra });
    if (j.status === 'draft') {
      return loose({ tag: '待确认', draft: true });
    }
    if (j.status === 'brief') {
      return loose({ tag: '资料', brief: true });
    }
    if (j.status === 'error') {
      return loose({ tag: '中断', error: true, errorMsg: j.error || '', stage: j.stage || '' });
    }
    if (j.status === 'running') {
      const progress = j.progress?.total ? ` · ${j.progress.done || 0}/${j.progress.total} 张图` : '';
      return {
        title: j.title || '未命名',
        tag: '进行中',
        running: true,
        stage: `${j.stage || '生成中'}${progress}`,
        id: j.id,
      };
    }
    return [];
  });

  jobItems.sort((a, b) => {
    if (a.parentBookId && a.parentBookId === b.parentBookId) return a.bookOrder - b.bookOrder;
    return 0;
  });
  return jobItems;
}

// 书架：out 目录文件条目，按已展示 URL 去重。
function shelfFileItems(data, jobItems) {
  const shownUrls = new Set(jobItems.map((i) => i.url).filter(Boolean));
  for (const b of data.library || []) {
    for (const c of b.chapterJobs || []) {
      if (!c.id) continue;
      shownUrls.add(`/out/generated-${c.id}-study.html`);
      shownUrls.add(`/out/generated-${c.id}-commute.html`);
    }
  }
  return (data.files || [])
    .filter((f) => !shownUrls.has(f.url))
    .map((f) => ({
      title: `${f.title} · ${f.kind === 'study' ? '网页长文' : '旧版精简页'}`,
      url: f.url,
      tag: '文件',
      pages: '',
    }));
}

// 书架：合集与示例书条目。
function shelfBookItems(data) {
  return [
    ...(data.library || []).map((b) => ({
      title: `《${b.title}》`,
      url: b.url || '',
      id: b.id,
      book: true,
      bookStatus: b.status,
      tag: '合集',
      pages:
        b.status === 'done'
          ? `${b.chapters} 篇${b.sections ? ` · ${b.sections} 节` : ''}${b.stats ? ` · ${b.stats.http && b.stats.http !== b.stats.calls ? `${b.stats.http} 请求` : `${b.stats.calls} 次`} · ${Math.round(((b.stats.input || 0) + (b.stats.output || 0)) / 1000)}k 额度` : ''}`
          : `${b.current || 0}/${b.chapters}${b.stage ? ` · ${b.stage}` : ''}`,
    })),
    ...data.books.map((b) => ({
      title: b.name,
      url: `/out/${b.file}`,
      tag: '示例',
      pages: '',
    })),
  ];
}

function filterShelfItems(items) {
  const query = String(state.shelfQuery || '').trim().toLowerCase();
  return query
    ? items.filter((it) =>
        `${it.title || ''} ${it.group || ''} ${it.pages || ''}`.toLowerCase().includes(query),
      )
    : items;
}

// 单条书架记录的 <li> 模板。
function relTime(ts) {
  const t = Number(ts) || 0;
  if (!t) return '';
  const diff = Date.now() - t;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 172_800_000) return '昨天';
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return sameYear ? `${d.getMonth() + 1} 月 ${d.getDate()} 日` : `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
}

function shelfItemCard(it) {
  return it.running
    ? `<li>
            <span class="name">${escText(it.title)}${relTime(it.created) ? `<span class="meta"> · ${relTime(it.created)}</span>` : ''}</span>
            <span class="meta">${escText(it.stage || '')}</span>
            <span class="tag done">进行中</span>
            <button class="mini" data-running="${it.id}">查看进度</button>
            <button class="mini" data-cancel-job="${it.id}">取消</button>
          </li>`
    : it.draft
    ? `<li>
            <span class="name">${escText(it.title)}${relTime(it.created) ? `<span class="meta"> · ${relTime(it.created)}</span>` : ''}</span>
            <span class="tag">待确认</span>
            <button class="mini" data-draft="${it.id}">继续提纲</button>
            <button class="mini danger" data-del-job="${it.id}">删除</button>
          </li>`
    : it.brief
    ? `<li>
            <span class="name">${escText(it.title)}${relTime(it.created) ? `<span class="meta"> · ${relTime(it.created)}</span>` : ''}</span>
            <span class="tag">资料</span>
            <button class="mini" data-brief="${it.id}">查看简报</button>
            <button class="mini danger" data-del-job="${it.id}">删除</button>
          </li>`
    : it.error
    ? `<li>
            <span class="name">${escText(it.title)}${relTime(it.created) ? `<span class="meta"> · ${relTime(it.created)}</span>` : ''}</span>
            ${it.errorMsg ? `<span class="meta shelf-error" title="${escText(it.errorMsg)}">${escText(String(it.errorMsg).slice(0, 46))}</span>` : '<span class="meta"> </span>'}
            <span class="tag error">中断</span>
            <button class="mini" data-resume="${it.id}">继续</button>
            <button class="mini danger" data-del-job="${it.id}">删除</button>
          </li>`
    : `<li>
            <span class="name">${it.url && safeHref(it.url) ? `<a class="name-link" href="${escText(safeHref(it.url))}" target="_blank" rel="noopener">${escText(it.title)}</a>` : escText(it.title)}${it.group ? `<span class="meta"> · ${escText(it.group)}</span>` : ''}${(it.versions && it.versions.length > 1) ? `<span class="ver-badge">${it.versions.length} 个版本</span>` : ''}</span>
            <span class="meta">${escText(it.pages)}${relTime(it.created) ? ` · ${relTime(it.created)}` : ''}</span>
            ${it.qiniuUrl && safeHref(it.qiniuUrl) ? `<a class="open-work is-quiet" href="${escText(safeHref(it.qiniuUrl))}" target="_blank" rel="noopener">七牛链接</a>` : ''}
            ${
              it.id
                ? shelfActions(it)
                : ''
            }
            ${(it.versions && it.versions.length > 1)
              ? `<details class="ver-list"><summary>历史版本（${it.versions.length - 1}）</summary>${it.versions.slice(1).map((v) => {
                  const when = v.created ? new Date(v.created).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
                  return `<div class="ver-row"><span>${escText(v.pages || '')}</span><span class="meta">${escText(when)}</span>${v.url && safeHref(v.url) ? `<a class="open-work" href="${escText(safeHref(v.url))}" target="_blank" rel="noopener">打开</a>` : ''}${v.qiniuUrl && safeHref(v.qiniuUrl) ? `<a class="open-work" href="${escText(safeHref(v.qiniuUrl))}" target="_blank" rel="noopener">七牛</a>` : ''}</div>`;
                }).join('')}</details>`
              : ''}
          </li>`;
}

async function shelfDraftClick(btn) {
  const job = await api(`/api/job/${btn.dataset.draft}`).catch(() => null);
  if (!job) return;
  switchTab('make');
  showOutline(job, job.title || '未命名');
}

async function shelfBriefClick(btn) {
  const job = await api(`/api/job/${btn.dataset.brief}`).catch(() => null);
  if (!job) return;
  switchTab('make');
  showTopicBrief(job);
}

function shelfFigjobClick(btn) {
  switchTab('edit');
  loadEditor(btn.dataset.figjob);
}

async function shelfRunningClick(btn) {
  const job = await api(`/api/job/${btn.dataset.running}`).catch(() => null);
  if (!job) return;
  switchTab('make');
  showRunning(job, 'job', job.title);
  await pollJob(job.id, job.title).catch((err) => uiToast(err.message, 'error'));
}

async function shelfWatchBookClick(btn) {
  const book = await api(`/api/book/${btn.dataset.watchBook}`).catch(() => null);
  if (!book) return;
  switchTab('make');
  showRunning(
    { id: book.id, title: book.title, current: book.current, chapters: book.total, stage: book.stage },
    'book',
    book.title,
  );
  await pollBook(book.id, book.title).catch((err) => uiToast(err.message, 'error'));
}

async function shelfRegenJobClick(btn) {
  const scope = btn.dataset.scope;
  if (!(await uiConfirm(scope === 'all' ? '整篇重来会重新理解原文并重写讲稿，消耗较多额度。继续？' : '重画插图会重新调用模型生成插图。继续？'))) return;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '处理中…';
  const id = btn.dataset.regenJob;
  const job = await api(`/api/job/${id}`).catch(() => null);
  try {
    await api(`/api/job/${id}/regenerate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scope }),
    });
    switchTab('make');
    showRunning({ ...job, id, title: job?.title || '', stage: '准备' }, 'job', job?.title || '');
    await pollJob(id, job?.title || '');
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = label;
  }
}

async function shelfDeleteClick(btn) {
  const isBook = Boolean(btn.dataset.delBook);
  const id = btn.dataset.delBook || btn.dataset.delJob;
  const ok = await uiConfirm(
    `删除${isBook ? '这个合集' : '这一篇'}？相关文件和快照会一起删掉，不能撤销。`,
    { danger: true },
  );
  if (!ok) return;
  btn.disabled = true;
  btn.textContent = '删除中…';
  try {
    await api(`/api/${isBook ? 'book' : 'job'}/${id}`, { method: 'DELETE' });
    uiToast('已删除');
    await loadState().catch(() => {});
    renderShelf();
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = isBook ? '删除合集' : '删除';
  }
}

async function shelfResumeBookClick(btn) {
  btn.disabled = true;
  btn.textContent = '继续中…';
  const id = btn.dataset.resumeBook;
  const book = await api(`/api/book/${id}`).catch(() => null);
  try {
    await api(`/api/book/${id}/resume`, { method: 'POST' });
    switchTab('make');
    showRunning({ id, title: book?.title || '', current: book?.current || 0, chapters: book?.chapters?.length || 0, stage: '准备' }, 'book', book?.title || '');
    await pollBook(id, book?.title || '');
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = '继续';
  }
}

function shelfExportFolioClick(btn) {
  downloadFolioLayout(btn, { bookId: btn.dataset.exportFolio }, `book-${btn.dataset.exportFolio}-folio-layout.zip`);
}

function shelfPublishFolioLayoutClick(btn) {
  publishToFolio(btn, btn.dataset.publishFolioLayout, true);
}

function shelfPublishFolioClick(btn) {
  publishToFolio(btn, btn.dataset.publishFolio);
}

function shelfExportMdClick(btn) {
  downloadMarkdown(btn, { bookId: btn.dataset.exportMd }, `book-${btn.dataset.exportMd}-markdown.zip`);
}

function shelfExportMdJobClick(btn) {
  downloadMarkdown(btn, { jobId: btn.dataset.exportMdJob }, `chapter-${btn.dataset.exportMdJob}-markdown.zip`);
}

async function shelfResumeClick(btn) {
  btn.disabled = true;
  btn.textContent = '继续中…';
  const id = btn.dataset.resume;
  const job = await api(`/api/job/${id}`).catch(() => null);
  try {
    await api(`/api/job/${id}/resume`, { method: 'POST' });
    switchTab('make');
    showRunning({ ...job, id, title: job?.title || '', stage: '准备' }, 'job', job?.title || '');
    await pollJob(id, job?.title || '');
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = '继续';
  }
}

function bindShelfEvents() {
  const shelf = $('#shelf');
  const on = (sel, fn) =>
    shelf.querySelectorAll(sel).forEach((btn) => btn.addEventListener('click', () => fn(btn)));

  on('[data-draft]', shelfDraftClick);
  on('[data-brief]', shelfBriefClick);
  on('[data-figjob]', shelfFigjobClick);
  on('[data-running]', shelfRunningClick);
  on('[data-watch-book]', shelfWatchBookClick);
  on('[data-regen-job]', shelfRegenJobClick);
  on('[data-del-job], [data-del-book]', shelfDeleteClick);
  on('[data-resume-book]', shelfResumeBookClick);
  on('[data-export-folio]', shelfExportFolioClick);
  on('[data-publish-folio-layout]', shelfPublishFolioLayoutClick);
  on('[data-publish-folio]', shelfPublishFolioClick);
  on('[data-export-md]', shelfExportMdClick);
  on('[data-export-md-job]', shelfExportMdJobClick);
  on('[data-resume]', shelfResumeClick);
  on('[data-cancel-job]', shelfCancelClick);
  on('[data-clear-stuck]', shelfClearStuckClick);
}

async function shelfClearStuckClick(btn) {
  const scope = btn.dataset.clearStuck;
  const items = shelfStuckItems.filter((it) => shelfBucketOf(it) === scope || !scope);
  if (items.length === 0) return uiToast('没有中断任务了');
  if (!(await uiConfirm(`删除这 ${items.length} 条中断任务？已完成的其它作品不受影响。`, { danger: true, okText: '全部删除' }))) return;
  btn.disabled = true;
  let done = 0;
  for (const it of items) {
    try {
      await api(`/api/job/${it.id}`, { method: 'DELETE' });
      done += 1;
    } catch {
      /* 单条失败继续清其它 */
    }
  }
  uiToast(`已清理 ${done} 条`);
  renderShelf().catch(() => {});
}

async function shelfCancelClick(btn) {
  if (!(await uiConfirm('取消这次生成？已经完成的部分会保留，之后可以从断点继续。'))) return;
  btn.disabled = true;
  try {
    await api(`/api/job/${btn.dataset.cancelJob}/cancel`, { method: 'POST' });
    uiToast('已请求取消');
    renderShelf().catch(() => {});
  } catch (err) {
    uiToast(err.message, 'error');
    btn.disabled = false;
  }
}

const SHELF_SECTIONS = [
  { key: 'report', label: '阅读报告' },
  { key: 'longform', label: '网页长文' },
  { key: 'trajectory', label: '长图轨迹' },
  { key: 'chapter', label: '合集篇章' },
  { key: 'book', label: '合集与示例' },
  { key: 'pending', label: '进行中 / 待处理' },
];

const FILTER_TO_SECTIONS = {
  all: null,
  report: ['report'],
  longform: ['longform'],
  trajectory: ['trajectory'],
  book: ['book', 'chapter'],
  pending: ['pending'],
};

function shelfBucketOf(it) {
  if (it.kind) return it.kind;
  return it.book || it.tag === '示例' || it.tag === '文件' ? 'book' : 'pending';
}

function resetShelfFilters() {
  state.shelfQuery = '';
  state.shelfFilter = 'all';
  const input = $('#shelf-search');
  if (input) input.value = '';
  setShelfFilter('all');
}

function setShelfFilter(filter) {
  state.shelfFilter = filter;
  $$('.shelf-filters .chip').forEach((b) => {
    const on = b.dataset.filter === filter;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  renderShelf();
}

let shelfStuckItems = [];

async function renderShelf() {
  const shelfEl = $('#shelf');
  // 首次进入或空架子时给骨架，避免切过来是一片空白
  if (shelfEl && !shelfEl.dataset.loaded) {
    shelfEl.innerHTML = '<li class="shelf-empty"><span class="hint">读取作品中…</span></li>';
  }
  const data = await api('/api/state').catch(() => null);
  if (!data) return;
  shelfEl.dataset.loaded = '1';

  const jobItems = shelfJobItems(data);
  const all = [...shelfBookItems(data), ...jobItems, ...shelfFileItems(data, jobItems)];
  const filtered = filterShelfItems(all);
  const countEl = $('#shelf-count');

  if (filtered.length === 0) {
    if (countEl) countEl.textContent = '0 件';
    const hasQuery = Boolean(String(state.shelfQuery || '').trim());
    $('#shelf').innerHTML = `<li class="shelf-empty"><span class="hint">${
      all.length === 0
        ? '还没有生成过内容。去「创作」页给一个主题，或在「从文本开始」里贴一段文字。'
        : hasQuery
          ? `没有匹配「${escText(String(state.shelfQuery).trim())}」的作品。`
          : '这个分类下还没有作品。'
    }</span>${hasQuery || state.shelfFilter !== 'all' ? '<button class="mini" id="shelf-reset">清空筛选</button>' : ''}</li>`;
    $('#shelf-reset')?.addEventListener('click', resetShelfFilters);
    return;
  }

  // 同标题、同类型的已完成作品聚成一组，只展示最新版，其余折叠为历史版本。
  const groupsByKey = new Map();
  const buckets = Object.fromEntries(SHELF_SECTIONS.map((s) => [s.key, []]));
  for (const it of filtered) {
    if (!it.versionKey) continue;
    const verKey = `${it.kind}::${it.versionKey}`;
    if (!groupsByKey.has(verKey)) groupsByKey.set(verKey, []);
    groupsByKey.get(verKey).push(it);
  }
  const emitted = new Set();
  for (const it of filtered) {
    if (!it.kind) {
      buckets[shelfBucketOf(it)].push(it);
      continue;
    }
    const verKey = `${it.kind}::${it.versionKey}`;
    if (emitted.has(verKey)) continue; // 同组只出一次（携带所有版本）
    emitted.add(verKey);
    const versions = (groupsByKey.get(verKey) || [it]).sort((a, b) => (b.created || 0) - (a.created || 0));
    buckets[it.kind].push({ ...versions[0], versions });
  }

  shelfStuckItems = jobItems.filter((j) => j.error);
  const allowed = FILTER_TO_SECTIONS[state.shelfFilter];
  let html = '';
  let shown = 0;
  for (const sec of SHELF_SECTIONS) {
    if (allowed && !allowed.includes(sec.key)) continue;
    const list = buckets[sec.key];
    if (!list || list.length === 0) continue;
    shown += list.length;
    const stuck = sec.key === 'pending' ? list.filter((it) => it.error).length : 0;
    html += `<li class="shelf-group-head"><span>${escText(sec.label)}</span><i>${list.length}</i>${
      stuck >= 2 ? `<button class="mini" data-clear-stuck="${sec.key}">清理 ${stuck} 条中断任务</button>` : ''
    }</li>`;
    html += list.map((it) => shelfItemCard(it)).join('');
  }
  if (!shown) {
    const hasQuery = Boolean(String(state.shelfQuery || '').trim());
    $('#shelf').innerHTML = `<li class="shelf-empty"><span class="hint">${
      hasQuery ? `没有匹配「${escText(String(state.shelfQuery).trim())}」的作品。` : '这个分类下还没有作品。'
    }</span><button class="mini" id="shelf-reset">查看全部</button></li>`;
    $('#shelf-reset')?.addEventListener('click', resetShelfFilters);
    if (countEl) countEl.textContent = '0 件';
    bindShelfEvents();
    return;
  }
  $('#shelf').innerHTML = html;
  if (countEl) countEl.textContent = `${shown} 件`;

  bindShelfEvents();
}

$('#save-all').addEventListener('click', saveEditor);

$('#shelf-search')?.addEventListener('input', (e) => {
  state.shelfQuery = e.target.value;
  clearTimeout(state.shelfTimer);
  state.shelfTimer = setTimeout(() => renderShelf(), 180);
});

document.addEventListener('click', (e) => {
  const summary = e.target.closest('.row-more > summary');
  const menu = e.target.closest('.row-more');
  if (summary) {
    setTimeout(() => {
      document.querySelectorAll('.row-more[open]').forEach((d) => { if (d !== summary.parentElement) d.removeAttribute('open'); });
    }, 0);
  } else if (menu && e.target.closest('button, a')) {
    setTimeout(() => menu.removeAttribute('open'), 140);
  } else if (!menu) {
    document.querySelectorAll('.row-more[open]').forEach((d) => d.removeAttribute('open'));
  }
});

$('.shelf-filters')?.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip[data-filter]');
  if (chip) setShelfFilter(chip.dataset.filter);
});

$('#setup-goto')?.addEventListener('click', () => {
  switchTab('setup');
  $('#apikey')?.focus();
});
$('#setup-examples')?.addEventListener('click', () => $('#show-examples')?.click());

$('#with-figures')?.addEventListener('change', (e) => {
  // 只 PATCH 这一个偏好，不顺手提交设置页里的草稿
  state.config = { ...(state.config || {}), withFigures: e.target.checked };
  api('/api/config', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ withFigures: e.target.checked }),
  }).catch(() => {});
});

$('#edit-blocks').addEventListener('input', markEditorDirty);
$('#edit-book-title').addEventListener('input', markEditorDirty);

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (currentTabName() !== 'edit') return;
    if (state.editingJob && !$('#save-all').disabled) $('#save-all').click();
  }
  if (e.key === 'Escape') {
    // 关闭展开中的「更多」菜单，焦点回到它的 summary
    const open = document.querySelector('.row-more[open]');
    if (open) {
      open.open = false;
      open.querySelector('summary')?.focus();
    }
  }
});

window.addEventListener('beforeunload', (e) => {
  if (state.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

const SNAPSHOT_REASONS = {
  'regen-figures': '重画插图',
  'regen-all': '整篇重来',
  'select-figure': '换图',
  dedupe: '合并重复观点',
};

async function loadSnapshots() {
  const jobId = state.editingJob;
  if (!jobId) return;
  const panel = $('#snapshot-panel');
  panel.hidden = false;
  panel.innerHTML = '<p class="hint">加载中…</p>';
  try {
    const data = await api(`/api/job/${jobId}/snapshots`);
    if (!data.items.length) {
      panel.innerHTML = '<p class="hint">还没有可恢复的快照。</p>';
      return;
    }
    panel.innerHTML = `<b>历史快照（最近 10 份）</b>${data.items
      .map((item) => {
        const when = item.at ? new Date(item.at).toLocaleString('zh-CN', { hour12: false }) : '';
        return `<div class="snapshot-row">
          <span>${escText(SNAPSHOT_REASONS[item.reason] || item.reason || '操作')}</span>
          <span class="meta">${when}</span>
          <button class="mini" data-restore-snapshot="${item.file}">恢复</button>
        </div>`;
      })
      .join('')}`;
    panel.querySelectorAll('[data-restore-snapshot]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (!(await uiConfirm('恢复到这个快照？当前内容会被覆盖。'))) return;
        btn.disabled = true;
        btn.textContent = '恢复中…';
        try {
          const res = await api(`/api/job/${jobId}/undo`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ file: btn.dataset.restoreSnapshot }),
          });
          const current = state.editingJob;
          await loadEditor(current);
          if (res.bookUrl) setPreview(res.bookUrl);
          panel.hidden = true;
          $('#save-msg').textContent = '已恢复到所选快照。';
        } catch (err) {
          uiToast(err.message, 'error');
          btn.disabled = false;
          btn.textContent = '恢复';
        }
      }),
    );
  } catch (err) {
    panel.innerHTML = `<p class="hint">读取快照失败：${escText(err.message)}</p>`;
  }
}

$('#export-chapter-md').addEventListener('click', () => {
  if (!state.editingJob) return;
  downloadMarkdown($('#export-chapter-md'), { jobId: state.editingJob }, `chapter-${state.editingJob}-markdown.zip`);
});

$('#history-snapshots').addEventListener('click', () => {
  const panel = $('#snapshot-panel');
  if (!panel.hidden) {
    panel.hidden = true;
    return;
  }
  loadSnapshots();
});

$('#toggle-overview').addEventListener('click', () => {
  const box = $('#fig-overview');
  const bar = $('#ov-toolbar');
  const nextHidden = !box.hidden;
  box.hidden = nextHidden;
  bar.hidden = nextHidden;
  $('#toggle-overview').textContent = nextHidden ? '图稿总览' : '收起总览';
});

$('#ov-all-pass').addEventListener('click', () => {
  if (!state.editingJob || !state.overviewContent) return;
  const next = {};
  state.overviewContent.blocks.forEach((_, i) => {
    next[i] = true;
  });
  saveFigureReview(state.editingJob, next);
  renderFigureOverview(state.editingJob, state.overviewContent, state.overviewFigs);
});

$('#ov-unpassed').addEventListener('change', (e) => {
  state.overviewUnpassed = e.target.checked;
  if (state.editingJob && state.overviewContent) {
    renderFigureOverview(state.editingJob, state.overviewContent, state.overviewFigs);
  }
});

$('#undo-last').addEventListener('click', async () => {
  if (!state.editingJob) return;
  if (!(await uiConfirm('撤销上一次重画 / 换图 / 合并？'))) return;
  const btn = $('#undo-last');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '撤销中…';
  try {
    const res = await api(`/api/job/${state.editingJob}/undo`, { method: 'POST' });
    const current = state.editingJob;
    await loadEditor(current);
    if (res.bookUrl) setPreview(res.bookUrl);
    $('#save-msg').textContent = `已撤销：${res.reason || '上一次操作'}`;
  } catch (err) {
    uiToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

$('#regen-chapter').addEventListener('click', async () => {
  if (!state.editingJob) return;
  if (!(await uiConfirm('重新生成这一篇的所有图？讲稿和正文保留，会消耗模型调用。'))) return;
  const btn = $('#regen-chapter');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '重新配图中…';
  $('#save-msg').textContent = '正在重画，可能需要几分钟…';
  try {
    await api(`/api/job/${state.editingJob}/regenerate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scope: 'figures' }),
    });
    const deadline = Date.now() + 20 * 60 * 1000;
    let misses = 0;
    for (;;) {
      await new Promise((r) => setTimeout(r, 3000));
      if (Date.now() > deadline) throw new Error('等太久了，去作品里看进度');
      let job;
      try {
        job = await api(`/api/job/${state.editingJob}`);
        misses = 0;
      } catch (err) {
        misses += 1;
        if (misses > 10) throw err;
        continue;
      }
      if (job.status === 'done') break;
      if (job.status === 'error') throw new Error(job.error || '重画失败');
      if (job.status !== 'running') throw new Error('任务已停下（可能在重启），去作品里点「继续」');
    }
    let bookUrl = null;
    if (state.editingBook) {
      const b = await api(`/api/book/${state.editingBook}/reassemble`, { method: 'POST' }).catch(() => null);
      bookUrl = b?.url || null;
    }
    const current = state.editingJob;
    await loadEditor(current);
    if (bookUrl) setPreview(bookUrl);
    $('#save-msg').textContent = '本篇图已重画，合集已重排。';
  } catch (err) {
    $('#save-msg').textContent = `重画失败：${err.message}`;
    uiToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

$('#edit-target').addEventListener('change', async (e) => {
  if (state.dirty && !(await uiConfirm('当前篇有未保存修改，切换会丢失。继续？'))) {
    e.target.value = state.editingJob;
    return;
  }
  const opt = e.target.selectedOptions[0];
  state.editingBook = opt?.dataset?.book || null;
  loadEditor(e.target.value);
});

$('#shelf').addEventListener('click', (e) => {
  const trajBtn = e.target.closest('[data-export-traj]');
  if (trajBtn) return downloadTrajectoryZip(trajBtn.dataset.exportTraj);
  const xhsBtn = e.target.closest('[data-export-xhs]');
  if (xhsBtn) downloadXhsZip(xhsBtn.dataset.exportXhs, xhsBtn);
});

bindTrajectoryEditor();
bindVerifyPanel();
bindSegmented();
setMode('trajectory');

function showStartupError(err) {
  let card = $('#startup-error');
  if (!card) {
    card = document.createElement('div');
    card.id = 'startup-error';
    card.className = 'startup-error';
    card.innerHTML = `<div class="startup-error__box" role="alert">
      <h3>工作台没能加载</h3>
      <p class="hint" id="startup-error-msg"></p>
      <button class="primary" id="startup-retry" type="button">重试</button>
    </div>`;
    document.body.appendChild(card);
  }
  $('#startup-error-msg').textContent = `加载失败：${err?.message || err}。请确认本地服务已启动（node server.js），再点重试。`;
  $('#startup-retry').onclick = () => {
    loadState()
      .then(() => card.remove())
      .catch(showStartupError);
  };
}
loadState().catch(showStartupError);

const TABS = ['make', 'setup', 'shelf', 'edit'];
const hash = location.hash.slice(1);
if (TABS.includes(hash)) switchTab(hash, { push: false });

// 浏览器前进/后退能回到上一个标签页
window.addEventListener('popstate', () => {
  const name = location.hash.slice(1) || 'make';
  if (TABS.includes(name)) switchTab(name, { push: false });
});
