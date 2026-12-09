# 视觉一致性：以 folio（知微）为基准

本项目生成的图解书和本地工作台，视觉上必须与同机的 folio 项目一致：

```
~/Desktop/blog/folio/web/src/styles/base.css
```

folio 是**唯一视觉基准**。本项目不另立一套配色，只做映射。

## 令牌

代码里的唯一来源是 `src/theme.js`，CSS 里的变量在 `src/print.css`、`src/webdoc.css` 顶部。工作台 `web/app.css` 是独立的一套令牌，不跟 folio。

| 用途 | 令牌 | 值 |
| --- | --- | --- |
| 纸面 | `--paper` | `#f4f3ee` |
| 卡片 / 图底 | `--surface` | `#fbfaf5` |
| 深一层的纸 | `--paper-deep` | `#ecebe4` |
| 墨色正文 | `--ink` | `#1e1e1a` |
| 次要正文 | `--ink-soft` | `#56554d` |
| 注释 / 页码 | `--ink-faint` | `#6f6d62` |
| 细线 | `--line` | `#d7d4c9` |
| 强线 / 卡片边 | `--line-strong` | `#b6b2a4` |
| 强调色 | `--accent` | `#2f4f9e` |
| 强调深色 | `--accent-strong` | `#223d80` |
| 强调浅底 | `--accent-soft` | `#e1e6f3` |
| 成功 / 关系色 | `--success` | `#3f6b57` |
| 警示 / 关系色 | `--danger` | `#a64232` |

深色模式跟随 folio 的 `html[data-theme="dark"]`，变量在 `src/theme.js` 的 `folioDark`。

## 字体分工

| 角色 | 字体栈 | 用在哪 |
| --- | --- | --- |
| 手写标题 | `--hand`：Hannotate SC → HanziPen SC → Kaiti → LXGW WenKai | 章节标题、封面、图题、工作台标题 |
| 正文 | `--serif`：Songti SC → Noto Serif CJK → LXGW WenKai | 书的正文、例子、答案 |
| 界面 | `--sans`：PingFang SC → Noto Sans CJK | 工作台正文、按钮、标签、页码 |

`LXGW WenKai` 是随书分发的兜底字体（`out/LXGWWenKai-Regular.ttf`），排在 folio 的系统字体之后。folio 机器上有 Hannotate 时以 Hannotate 为准，没有时仍然保持手写感。

## 图形颜色

SVG 图形统一从 `src/tokens.js` 取色，语义如下：

| 语义 | 颜色 |
| --- | --- |
| 墨线 / 文字 | `--ink` |
| 强调 / 重点 | `--accent` |
| 高亮块 | `--accent-soft` |
| 对照左栏 | `tint1`（冷蓝灰） |
| 对照右栏 | `tint2`（冷绿灰） |
| 成功 / 下降 | `--success` |
| 警示 / 冲突 | `--danger` |
| 材质（木、皮肤） | 冷灰米色，饱和度不超过 folio 的纸色 |

**不要**再往图里加暖黄、砖红、奶油底。原来的 `#FFE27A` / `#C05A3A` / `#FFFDF4` 已全部替换。

图形画布始终保持浅色纸面（即使页面切到深色模式），相当于一张贴在深色页面上的插图。这是有意为之：SVG 里的墨线需要浅底才可读。

## 校验

```bash
npm run theme:check
```

会读取同机 folio 的 `base.css`，逐项比对 `src/theme.js` 的浅色和深色令牌。folio 不存在时自动跳过。

发现漂移时，二选一：

1. folio 改了基准 → 更新 `src/theme.js` 和两个 CSS 的变量表；
2. 本项目写错了 → 改回 folio 的值。

## 嵌入 folio 时

生成的 HTML 是一个完整的单页文件，根节点是 `<main class="book">`。如果要作为 folio 的一篇文章/文档嵌入：

- 把 `print.css` 一起带上（或者把其中 `.book` 作用域内的规则并进 folio）；
- 不要外层再套 `prose` 的排版，书自己有正文样式；
- folio 的 `html[data-theme="dark"]` 会自动作用到 `print.css` 的深色变量；
- 图仍然是浅底卡片，这是设计约定。

## 不要做的事

- 不要在工作台或书里直接写十六进制颜色，先加到 `src/theme.js` / CSS 变量。
- 不要把强调色换回砖红或暖黄。
- 不要在正文里用无衬线字体（界面才用无衬线）。
- 不要给标题加粗到 700；folio 的手写标题是 500。
