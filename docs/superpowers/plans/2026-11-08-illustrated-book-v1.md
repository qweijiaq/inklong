# 图解书编译器 v1 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把《经济学原理》第一章生成一本可读、可打印的图解书，并跑通"规格 → 渲染 → 成书 → 校验"整条流水线。

**Architecture:** Node 22 + ESM，无构建步骤、无第三方依赖。图先由模型/手工写成 JSON 规格，再由 `src/figures/*` 渲染成 SVG 字符串；`src/layout` 做文字与图元的碰撞校验；`src/book` 把页面拼成 HTML 并导出打印版 PDF。

**Tech Stack:** Node 22（`node:test`、ESM）、手写 SVG、HTML + print CSS、无头 Chrome 导出 PDF。

**Spec:** `docs/superpowers/specs/2026-11-08-illustrated-book-design.md`

## Global Constraints

- 主色：`ink #2B2A26`、`paper #FFFDF4`、`accent #C05A3A`、`highlight #FFE27A`、`info #BFD7EA`、`skin #F2C9A8`、`hair #3A2A22`、`coat #F7F3EA`
- 线宽：2.2–2.8；字体栈：`"LXGW WenKai", "Kaiti SC", "STKaiti", serif`
- 文字永不被图元覆盖；任何文字包围盒不得与任何线/图形相交
- 所有图输出 `{ svg, width, height, boxes }`，`boxes` 用于校验
- 每个渲染器自己负责避让；校验失败即抛错，不产出半成品

## Review Focus

- 中文长标签会撑破节点，渲染器必须按文字宽度自适应节点尺寸
- 连线穿过标签：所有边标签必须带纸色底片，且 `checkOcclusion` 必须真的能抓到
- 同一张图节点过多（>7）会挤成一团：超过阈值自动换行/分栏
- 空章节、单段章节：不能崩，至少产出一页
- 打印时分页把图切断：`break-inside: avoid` 必须覆盖所有 figure

---

### Task 1: 脚手架与设计令牌

**Files:** Create `package.json`, `src/tokens.js`, `test/tokens.test.js`

**Interfaces:**
- Produces: `tokens` 对象，键为上述颜色名；`fontStack` 字符串

- [ ] 写测试：`tokens.ink === '#2B2A26'`，`tokens.paper === '#FFFDF4'`
- [ ] 运行 `node --test` 确认失败
- [ ] 实现 `src/tokens.js`
- [ ] 运行 `node --test` 确认通过

### Task 2: SVG 基础件

**Files:** Create `src/svg.js`, `test/svg.test.js`

**Interfaces:**
- `wobbleLine(x1,y1,x2,y2,opts) -> string`（轻微抖动的线）
- `arrow(x1,y1,x2,y2,opts) -> string`（带箭头）
- `chipLabel(x,y,text,opts) -> {svg, box}`（纸色底片 + 文字，`box` 为包围盒）
- `roundRect(x,y,w,h,r,opts) -> string`
- `estimateTextWidth(text, fontSize) -> number`（中文按 1em、西文按 0.55em）

- [ ] 测试：`estimateTextWidth('稀缺', 14) === 28`；`chipLabel` 返回的 `box.w > text.length*fontSize*0.5`
- [ ] 实现并跑通

### Task 3: 碰撞校验

**Files:** Create `src/layout.js`, `test/layout.test.js`

**Interfaces:**
- `rectsIntersect(a,b) -> boolean`
- `segmentIntersectsRect(seg, rect) -> boolean`
- `checkOcclusion({texts, shapes}) -> issues[]`，`texts` 与 `shapes` 均为 `{x,y,w,h}` 或线段
- `assertNoOcclusion(result)` 抛错并列出冲突

- [ ] 测试：两条相交矩形返回 true；文字与线段相交被捕获
- [ ] 实现并跑通

### Task 4: 概念地图

**Files:** Create `src/figures/concept-map.js`, `test/concept-map.test.js`

**Interfaces:**
- `renderConceptMap(spec) -> {svg,width,height,boxes}`
- spec: `{title?, nodes:[{id,label,fill?}], edges:[{from,to,label?}]}`
- 节点按圆环布局；边标签放在中点并带底片

- [ ] 测试：两节点一标签时输出含 `<svg`、`boxes.texts.length >= 2`
- [ ] 测试：节点标签过长时宽度自适应（返回宽度变大）
- [ ] 实现并跑通

### Task 5: 因果链

**Files:** Create `src/figures/causal-chain.js`, `test/causal-chain.test.js`

**Interfaces:**
- `renderCausalChain(spec) -> {svg,width,height,boxes}`
- spec: `{nodes:[{id,label}], edges:[{from,to,emphasis?,note?}]}`，超过 5 个节点自动换行

- [ ] 测试：4 节点输出 4 个 rect、3 条箭头
- [ ] 测试：6 节点时高度大于单行高度
- [ ] 实现并跑通

### Task 6: 流程、对比、时间线、数量图

**Files:** Create `src/figures/flow.js`, `compare.js`, `timeline.js`, `quantity.js` + 对应测试

**Interfaces:**
- 统一签名 `render(spec) -> {svg,width,height,boxes}`

- [ ] 每个类型一条冒烟测试 + 一条尺寸测试
- [ ] 实现并跑通

### Task 7: 场景插图与零件库

**Files:** Create `src/parts.js`, `src/figures/scene.js`, `test/scene.test.js`

**Interfaces:**
- `PARTS = { person, cart, box, road, bulb, arrowDown }`
- `renderScene(spec) -> {svg,width,height,boxes}`；面板 360×220，坐标按脚下中点，重叠自动右移 20px

- [ ] 测试：三个 person 输出三段 `<g`
- [ ] 测试：两个部件坐标相同时，第二个 x 被推开
- [ ] 实现并跑通

### Task 8: IP

**Files:** Create `src/ip.js`, `test/ip.test.js`

**Interfaces:**
- `IP_POSES = ['neutral','confused','aha','point','shrug']`
- `renderIP(pose, scale=1) -> string`（含 `<svg` 的独立小图）

- [ ] 测试：五种姿态都返回非空且含 `viewBox`
- [ ] 实现并跑通

### Task 9: 页面与成书

**Files:** Create `src/book.js`, `src/print.css`, `scripts/build.js`, `test/book.test.js`

**Interfaces:**
- `renderPage(block) -> string`（HTML 片段）
- `renderBook(meta, pages) -> string`（完整 HTML）
- `validateBook(book) -> issues[]`

- [ ] 测试：两页书籍含两个 `.page`；打印 CSS 含 `break-inside: avoid`
- [ ] 实现并跑通

### Task 10: 第一章内容

**Files:** Create `content/chapter01.js`, `test/content.test.js`

- [ ] 写 10 个页面的内容：十大原理，每页一句话 + 一张图 + 一个例子
- [ ] 测试：每个 figure 都能被对应渲染器渲染且 `assertNoOcclusion` 通过
- [ ] 构建 `out/chapter01.html`

### Task 11: 导出 PDF 与自检

**Files:** Create `scripts/pdf.sh`, `scripts/check.js`

- [ ] `node scripts/check.js` 输出零冲突
- [ ] 无头 Chrome 导出 `out/chapter01.pdf`
- [ ] 打开 HTML 截图确认版面
