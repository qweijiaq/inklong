# Folio 布局版

普通 Markdown 是流式的，folio 的 Markdown 渲染器又是 `html:false`，所以左右分栏、图文并排、卡片这些布局走 Markdown 必然会被拍平。

「Folio 布局版」解决这个问题：把书的原始 HTML 结构 + 作用域 CSS 放进一个受信任的 `html-book` 围栏，folio 只对这个围栏放行原始 HTML。

## folio 侧的一次性改动

`web/src/utils/markdown.js` 的 fence 渲染器里加：

```js
if ((token.info || '').trim() === 'html-book') return token.content
```

这段只对 `html-book` 生效，其他内容仍然是 `html:false`，不影响现有文章。

改完执行：

```bash
cd web && npm run build
```

Docker 部署需要重新 build 镜像并重启 app。

## 导出与使用

工作台里点：

- 整本结果区「导出 Folio 布局版」
- 或书架书行「布局版」

zip 内容：

```
book-folio-body.md          直接复制到 folio 编辑器（推荐）
book-folio.md               带 YAML frontmatter，适合导入工具
chapters-folio/01-body.md   单章布局版，适合按系列发布
chapters-folio/01.md        带 frontmatter 的单章
README.txt
```

使用：

1. 打开 `book-folio-body.md`
2. 全选复制（包括 ````html-book` 围栏）
3. 粘贴到 folio 编辑器，保存
4. 正文会保留左右分栏、场景图、卡片、章末导航

## 样式隔离

导出的 CSS 全部由 `src/print.css` 自动加 `.book-embed` 作用域：

- 不会污染 folio 其他页面
- 深色模式跟着 `html[data-theme="dark"] .book-embed`
- 章节标题的锚点仍然可用，滚动时预留 90px 顶部空间

## 注意

- `html-book` 围栏会执行原始 HTML，只应该用于你自己信任的内容。
- 布局版不依赖图片上传，插图是内联 SVG，文字可选、可搜索。
- 普通 Markdown 导出继续保留，适合 RSS、搜索和纯文本阅读。
