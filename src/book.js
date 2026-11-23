import { renderConceptMap } from './figures/concept-map.js';
import { renderCausalChain } from './figures/causal-chain.js';
import { renderFlow } from './figures/flow.js';
import { renderCompare } from './figures/compare.js';
import { renderTimeline } from './figures/timeline.js';
import { renderQuantity } from './figures/quantity.js';
import { renderScene } from './figures/scene.js';
import { infographicSize } from './figures/infographic.js';
import { renderMatrix } from './figures/matrix.js';
import { renderMindMap } from './figures/mind-map.js';
import { renderPyramid, renderFunnel } from './figures/pyramid.js';
import { renderArchitecture } from './figures/architecture.js';
import { renderSequence } from './figures/sequence.js';
import { renderStateMachine } from './figures/state-machine.js';
import { renderTree } from './figures/tree.js';
import { renderIP, renderIPInline, renderIPFull } from './ip.js';

const RENDERERS = {
  'concept-map': renderConceptMap,
  'causal-chain': renderCausalChain,
  flow: renderFlow,
  compare: renderCompare,
  timeline: renderTimeline,
  quantity: renderQuantity,
  scene: renderScene,
  matrix: renderMatrix,
  'mind-map': renderMindMap,
  pyramid: renderPyramid,
  funnel: renderFunnel,
  architecture: renderArchitecture,
  sequence: renderSequence,
  'state-machine': renderStateMachine,
  tree: renderTree,
  infographic: (spec) => {
    if (!spec.svg) throw new Error('infographic 还没有渲染');
    const { width, height } = infographicSize(spec.svg);
    return { svg: spec.svg, width, height, boxes: { nodes: [], texts: [], segments: [] } };
  },
};

export function renderFigure(spec) {
  const fn = RENDERERS[spec.type];
  if (!fn) throw new Error(`未知图型：${spec.type}`);
  return fn(spec);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function escMultiline(s) {
  return esc(s).replace(/\n/g, '<br>');
}

function figureBlock(fig, maxH = 480) {
  if (!fig) return '';
  const out = renderFigure(fig);
  const title = fig.title ? `<div class="fig-title">${esc(fig.title)}</div>` : '';
  const caption = fig.caption
    ? `<figcaption><span class="fig-no">图 ${esc(fig.no || '')}</span>${esc(fig.caption)}</figcaption>`
    : '';
  const label = fig.title || fig.caption || '插图';
  return `<figure class="fig fig-${fig.type} fig-${fig.layout || 'block'}" aria-label="${esc(label)}">${title}<div class="fig-box">${out.svg}</div>${caption}</figure>`;
}

function ipRow(ip) {
  if (!ip) return '';
  return `<div class="ip-row">${renderIPInline(ip.pose || 'neutral', ip.text, 100)}</div>`;
}

function paragraphs(body) {
  if (!body) return '';
  const list = Array.isArray(body) ? body : [body];
  return list.map((p) => `<p>${esc(p)}</p>`).join('');
}

export function renderPage(page, index, meta) {
  const no = String(index + 1).padStart(2, '0');
  const runhead = `<div class="runhead"><span>${esc(meta.shortTitle)}</span><span>CH.${esc(meta.chapterNo)} · ${no}</span></div>`;
  const pageno = `<div class="folio">${no}</div>`;

  if (page.type === 'cover') {
    return `<section class="page cover">
      ${meta.chapterNo && meta.chapterNo !== '00' ? `<div class="cover-ghost"><span>${esc(meta.chapterNo)}</span></div>` : ''}
      <div class="cover-art">${renderIPFull(176)}</div>
      <div class="cover-kicker">${esc(page.kicker)}</div>
      <h1>${escMultiline(page.title)}</h1>
      <p class="cover-sub">${escMultiline(page.subtitle)}</p>
      ${page.meta ? `<div class="cover-meta">${esc(page.meta)}</div>` : ''}
      ${page.foot ? `<div class="cover-foot">${esc(page.foot)}</div>` : ''}
    </section>`;
  }

  if (page.type === 'divider') {
    return `<section class="page divider">
      <div class="kicker">${esc(page.kicker || '章节')}</div>
      <h2 class="divider-title">${esc(page.title)}</h2>
      ${page.subtitle ? `<p class="lead">${esc(page.subtitle)}</p>` : ''}
    </section>`;
  }

  if (page.type === 'toc') {
    const items = page.items
      .map((it, i) => {
        const name = typeof it === 'string' ? it : it.name;
        const pg = typeof it === 'string' ? '' : it.page;
        const target = pg === '' ? '' : `#sec-${Number(pg)}`;
        const label = target ? `<a href="${target}">${esc(name)}</a>` : esc(name);
        return `<li><span class="toc-no">${String(i + 1).padStart(2, '0')}</span><span class="toc-name">${label}</span><span class="toc-dots"></span><span class="toc-page">↓</span></li>`;
      })
      .join('');
    return `<section class="page toc${page.items.length > 12 ? ' toc-dense' : ''}">
      ${runhead}
      <h2 class="title">${esc(page.title || '这一章讲什么')}</h2>
      <p class="lead">${esc(page.lead)}</p>
      <ol class="toc-list">${items}</ol>
      ${page.quote ? `<div class="toc-quote">“${esc(page.quote)}”</div>` : ''}
      <div class="howto">
        <div class="howto-h">怎么读</div>
        <div class="howto-row">
          <div class="howto-step"><b>1</b><span>先扫一眼图，<br>别急着读字</span></div>
          <div class="howto-step"><b>2</b><span>再读上面那句话，<br>它是这一页的主张</span></div>
          <div class="howto-step"><b>3</b><span>最后看例子，<br>把图对到生活里</span></div>
        </div>
      </div>
      ${pageno}
    </section>`;
  }

  if (page.type === 'open') {
    return `<section class="page open">
      ${runhead}
      <div class="kicker">${esc(page.kicker)}</div>
      <h2 class="title">${esc(page.title)}</h2>
      <p class="lead">${esc(page.lead)}</p>
      <div class="body">${paragraphs(page.body)}</div>
      ${page.figure ? figureBlock(page.figure, 370) : ''}
      ${ipRow(page.ip)}
      ${pageno}
    </section>`;
  }

  if (page.type === 'summary') {
    return `<section class="page summary">
      ${runhead}
      <div class="kicker">${esc(page.kicker)}</div>
      <h2 class="title">${esc(page.title)}</h2>
      <p class="lead">${esc(page.lead)}</p>
      ${figureBlock(page.figure, 370)}
      <div class="remember big"><b>带走这一句</b><span>${esc(page.remember)}</span></div>
      ${pageno}
    </section>`;
  }

  if (page.type === 'plate') {
    return `<section class="page plate">
      ${runhead}
      <div class="kicker">${esc(page.kicker)}</div>
      <h2 class="title">${esc(page.title)}</h2>
      <p class="lead">${esc(page.lead)}</p>
      ${figureBlock(page.figure, 580)}
      ${ipRow(page.ip)}
      ${pageno}
    </section>`;
  }

  if (page.type === 'study-side') {
    const ex = Array.isArray(page.example) ? page.example : [page.example];
    return `<section class="page study study-side">
      ${runhead}
      <div class="kicker">${esc(page.kicker)}</div>
      <h2 class="title">${esc(page.title)}</h2>
      <p class="lead">${esc(page.lead)}</p>
      <div class="split-2">
        <div class="col-text">
          <div class="sbox"><b>定义</b><span>${esc(page.define)}</span></div>
          <div class="sbox"><b>例子</b><span>${ex.map((e) => `<i>·</i>${esc(e)}`).join('<br>')}</span></div>
          <div class="think"><b>想一想</b><span>${esc(page.think)}</span></div>
        </div>
        <div class="col-fig">
          ${figureBlock(page.figure, 460)}
        </div>
      </div>
      ${ipRow(page.ip)}
      ${pageno}
    </section>`;
  }

  if (page.type === 'study') {
    const ex = Array.isArray(page.example) ? page.example : [page.example];
    return `<section class="page study">
      ${runhead}
      <div class="kicker">${esc(page.kicker)}</div>
      <h2 class="title">${esc(page.title)}</h2>
      <p class="lead">${esc(page.lead)}</p>
      ${figureBlock(page.figure, 370)}
      <div class="sbox"><b>定义</b><span>${esc(page.define)}</span></div>
      <div class="sbox"><b>例子</b><span>${ex.map((e) => `<i>·</i>${esc(e)}`).join('<br>')}</span></div>
      <div class="think"><b>想一想</b><span>${esc(page.think)}</span></div>
      ${ipRow(page.ip)}
      ${pageno}
    </section>`;
  }

  if (page.type === 'answers') {
    const items = (page.items || [])
      .map(
        (it) => `<li>
          <div class="ans-q"><span class="ans-no">${esc(it.no)}</span>${esc(it.q)}</div>
          <div class="ans-a">${esc(it.a)}</div>
        </li>`,
      )
      .join('');
    return `<section class="page answers">
      ${runhead}
      <div class="kicker">${esc(page.kicker)}</div>
      <h2 class="title">${esc(page.title)}</h2>
      <p class="lead">${esc(page.lead)}</p>
      <ol class="ans-list">${items}</ol>
      ${page.note ? `<div class="remember big"><b>下一步</b><span>${esc(page.note)}</span></div>` : ''}
      ${pageno}
    </section>`;
  }

  if (page.type === 'checklist') {
    const items = page.items
      .map((it, i) => `<li><span class="ck">${String(i + 1).padStart(2, '0')}</span>${esc(it)}</li>`)
      .join('');
    return `<section class="page checklist">
      ${runhead}
      <div class="kicker">${esc(page.kicker)}</div>
      <h2 class="title">${esc(page.title)}</h2>
      <p class="lead">${esc(page.lead)}</p>
      <ol class="ck-list">${items}</ol>
      ${ipRow(page.ip)}
      ${pageno}
    </section>`;
  }

  return `<section class="page principle">
    ${runhead}
    <div class="kicker">${esc(page.kicker)}</div>
    <h2 class="title">${esc(page.title)}</h2>
    <p class="lead">${esc(page.lead)}</p>
    ${figureBlock(page.figure, 480)}
    <div class="body">${paragraphs(page.body)}</div>
    ${page.remember ? `<div class="remember"><b>记住</b><span>${esc(page.remember)}</span></div>` : ''}
    ${ipRow(page.ip)}
    ${pageno}
  </section>`;
}

function chapterNav(nav) {
  const links = [];
  if (nav.prev) {
    links.push(
      `<a class="nav-prev" href="#sec-${nav.prev.page}"><span>上一章</span><b>← ${esc(nav.prev.title)}</b></a>`,
    );
  }
  links.push('<a class="nav-toc" href="#sec-2">目录</a>');
  if (nav.next) {
    links.push(
      `<a class="nav-next" href="#sec-${nav.next.page}"><span>下一章</span><b>${esc(nav.next.title)} →</b></a>`,
    );
  }
  return `<nav class="chapter-nav">${links.join('')}</nav>`;
}

export function renderBook(meta, pages) {
  const body = pages
    .map((p, i) => {
      const section = renderPage(p, i, meta).replace(
        '<section class="page',
        `<section id="sec-${i + 1}" class="page`,
      );
      return p.nav ? `${section}\n${chapterNav(p.nav)}` : section;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="illustrated-book v0.4">
<meta name="theme-color" content="#f4f3ee">
<meta name="description" content="${esc(meta.description || meta.title)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.description || meta.title)}">
<title>${esc(meta.title)}</title>
<link rel="stylesheet" href="print.css">
</head>
<body>
<main class="book">
${body}
</main>
</body>
</html>`;
}
