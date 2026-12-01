# 图稿硬规则

这些规则是硬约束，不是“尽量”。改动渲染器前先看这里；回归测试必须继续通过。

## 1. 文字永不被遮挡

- 文字不能被图元、曲线、另一个标签压住。
- 布局完成后做碰撞检测；冲突就扩大画布、移动标签或改路由。
- 仍然冲突就不出这张图，降级为纯文字，绝不硬画。

## 2. 文字永不被画布裁掉

- 时间线首尾标签、概念地图边缘节点、图例都要完整落在 viewBox 内。
- 时间线两端必须预留“半个标签宽度”，不能只留固定 padding。
- 宽标签要撑宽画布，不允许从左右两边被切掉。

代码：`src/figures/timeline.js` 的 `edge` / `width` 计算。

## 3. 两条线永不重合

- 同一对节点之间有多条关系时，每条边必须有独立的曲线偏移：
  - 2 条：左 / 右
  - 3 条：左 / 中 / 右
  - 更多条：等距展开
- 偏移方向按“无向节点对”的规范方向计算，`A→B` 和 `B→A` 也不能叠。
- 共享节点处的连接点再错开几像素，避免在节点边缘粘成一根。
- 每条关系必须有可区分的样式；关系超过 5 条时继续扩展样式，不能复用同一种黑线。

代码：`src/figures/concept-map.js` 的 `edgeGeometry()`。

## 4. 图和文字必须对得上

- 图不能脱离正文自说自话。
- 图里的节点、边、坐标轴、柱子都要有文字标签，标签沿用正文术语。
- 图和这一页的主张不一致时，宁可不出图。

## 5. 场景图不能指错人

- 人物说话必须用 `partner + dialogue`，并写清 `who`。
- 没有明确说话人的气泡不能画成指向某个人的对话气泡，只能当普通说明标签。
- `crowd` 只用于多人围坐；主角 + 道具 + 对话不能用 `crowd`。
- `carry` 已经画了手里的箱子时，不再重复画第二个箱子。

代码：`src/pipeline/normalize.js`、`src/figures/scene.js`、`src/pipeline/validate.js`。

## 6. 图型只能用白名单

- 只允许：concept-map、causal-chain、flow、compare、timeline、quantity、scene、infographic、matrix、mind-map、pyramid、funnel、architecture、sequence、state-machine、tree、venn、swimlane、nested。
- 不存在 dashboard / radar / table / 仪表盘这类类型。
- 多目标权衡用 mind-map 或 compare，不要硬造图型。
- 技术主题优先 architecture / sequence / state-machine / tree；人物/历史主题优先 timeline / compare / scene / mind-map。
- 多方协作 / 前后端交互 / 家庭分工这类“谁在什么时候做什么、彼此怎么接”的主张，用 swimlane（泳道图）。
- “两个概念的边界与交集”类主张用 venn（韦恩图）；“由表及里 / 分层防御 / 圈层”类主张用 nested（嵌套层级）。

### 新图型硬规则（validate.js lintFigure）

- venn：至少 2 组、最多 3 组集合；每组必须有 label；每个交集必须写明 between（哪几组的下标）。交集区文字要短（建议 ≤6 字），长句改用别的图型。
- swimlane：2～4 条泳道；总步骤 ≤12，超过拆图；每条泳道必须有名称（角色/系统）。`links` 用 `'泳道下标-步骤下标'` 引用步骤。
- nested：3～5 层，layers 由外向内排列；必须用 focus 标出最内层标签（中心强调是这张图的全部意义）。

## 7. 视觉增强字段

图规格可以带四类增强字段，渲染器必须向后兼容：

- `variant`：构图变体。概念地图 `radial|hub`，因果链 `grid|linear`，流程 `vertical|pipeline`，对比 `columns|scale|stacked|table`，时间线 `horizontal|vertical`，数量图 `bars|line`，思维导图 `tree|radial|bilateral`，架构图 `columns|layers`，状态机 `grid|cycle`，信息图 `row|column`。
  - 对比 stacked：上下两卡 + 向下箭头，讲“先这样、后这样”的阶段转变；table：表格式双卡，对比项 ≥3 且能逐行对应时用。
  - 思维导图 bilateral：根在中央、分支左右各半，讲“一件事的两面”；radial：中心向外放射，只在叶节点 ≤8 时生效，超过自动回退默认左→右树。
  - 未知 variant 一律回退该图型默认构图。
- `focus`：唯一视觉重点，必须匹配图内已有标签。
- `annotations`：最多 3 条 `{at,text,icon?}`，用编号贴纸和图下注释栏呈现，不参与节点遮挡校验。
- `takeaway`：图下“记住”一栏，不超过 30 字。

`density:"rich"` 的图必须同时有 `focus`、至少一条 `annotations` 和 `takeaway`；不满足时会在生成阶段重试或提示。注释和结语追加在画布下方，不遮挡原图。

## 回归测试对应关系

| 规则 | 测试 |
| --- | --- |
| 时间线两端标签不被裁掉 | `时间线两端的长标签不会被画布裁掉` |
| 同一对节点两条线不重合 | `同一对节点的两条关系线不会重合` |
| 场景顶层动作不会丢 | `场景顶层动作会包成 panels` |
| 场景 panels 的动作字段不丢 | `场景 panels 里的动作字段不会被 parts 模式吃掉` |
| 文字不重叠 | `线段穿过文字会被抓到`、`带底片的标签不算遮挡` |
| 图和文字一致 | `图和文字对不上会被拦下` |
| 图型白名单 | `图型规格校验` |
| 信息图必须有文字 | 运行时校验：`src/figures/infographic.js` |
| 视觉增强字段保留 | `图规格保留视觉增强字段` |
| 注释和结语不遮挡原图 | `注释和 takeaway 会追加到图下方` |
| 新构图变体可渲染 | `新构图变体都能渲染且无遮挡` |

## 改动流程

1. 先改渲染器。
2. 跑 `node --test`，相关规则测试必须通过。
3. 用真实图或测试图目测一遍，重点看边缘、重合、遮挡。
4. 如果规则本身要变，先改这份文档，再改测试，最后改实现。
