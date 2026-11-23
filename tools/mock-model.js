import http from 'node:http';

const understanding = {
  concepts: [
    { name: '稀缺', definition: '资源有限', where: '开头' },
    { name: '选择', definition: '必须放弃', where: '开头' },
    { name: '机会成本', definition: '放弃的最高价值', where: '中段' },
    { name: '边际', definition: '再多一个的变化', where: '后段' },
  ],
  relations: [
    { from: '稀缺', to: '选择', kind: '导致' },
    { from: '选择', to: '机会成本', kind: '产生' },
    { from: '机会成本', to: '边际', kind: '影响' },
  ],
  argument: { claim: '经济学研究人在有限资源下怎么选。', steps: ['资源有限', '必须选择', '选择有代价'] },
  difficulties: ['机会成本容易被忽略'],
  quotables: ['天下没有免费的午餐'],
};

const script = {
  blocks: [
    {
      goal: '理解稀缺',
      title: '资源总是有限的',
      claim: '有限，所以必须选。',
      prose: ['这是测试正文。', '第二段测试正文。'],
      visual: '画一张概念地图：稀缺 → 选择',
      recap: '有限，所以必须选。',
      voice: '所以这就是起点？',
      definition: '稀缺指资源相对于欲望是有限的。',
      examples: ['时间有限', '预算有限'],
      question: '你最近一次因为时间不够而放弃什么？',
      depth: '通勤',
    },
    {
      goal: '理解机会成本',
      title: '代价是你放弃的东西',
      claim: '真正的成本是放弃的选项。',
      prose: ['测试正文。'],
      visual: '画一条因果链：选择 → 机会成本',
      recap: '成本是放弃的选项。',
      voice: '那我怎么算得清？',
      definition: '机会成本是放弃的最高价值选项。',
      examples: ['看电影', '读大学'],
      question: '你的两小时值多少钱？',
      depth: '通勤',
    },
    {
      goal: '理解边际',
      title: '看再多一个值不值',
      claim: '决策看边际。',
      prose: ['测试正文。'],
      visual: '画一张数量图：每小时收益递减',
      recap: '看边际，不看总量。',
      voice: '再来一个还划算吗？',
      definition: '边际是再多一个单位的变化。',
      examples: ['第二杯奶茶', '第四小时加班'],
      question: '你哪件事已经不值得再来一次？',
      depth: '通勤',
    },
  ],
};

const condensed = {
  blocks: script.blocks.map((b) => ({
    title: b.title,
    claim: b.claim,
    prose: [b.prose[0]],
    recap: b.recap,
    voice: b.voice,
  })),
};

const condensedSame = {
  blocks: script.blocks.map((b) => ({
    title: b.title,
    claim: b.claim,
    prose: b.prose,
    recap: b.recap,
    voice: b.voice,
  })),
};

const infoFigure = {
  type: 'infographic',
  title: '三套大脑',
  syntax: `infographic list-row-simple-horizontal-arrow
data
  lists
    - label 本能脑
      desc 最老，管生存
    - label 情绪脑
      desc 居中，管情绪
    - label 理智脑
      desc 最新，管理性`,
};

const figures = [
  {
    type: 'concept-map',
    nodes: [{ id: 'a', label: '稀缺' }, { id: 'b', label: '选择' }],
    edges: [{ from: 'a', to: 'b', label: '导致' }],
  },
  {
    type: 'causal-chain',
    nodes: [{ id: 'a', label: '选择' }, { id: 'b', label: '机会成本' }],
    edges: [{ from: 'a', to: 'b', emphasis: true, note: '代价' }],
  },
  {
    type: 'quantity',
    bars: [
      { at: '第1小时', value: 10, label: '10' },
      { at: '第2小时', value: 6, label: '6' },
      { at: '第3小时', value: 3, label: '3', emphasis: true },
    ],
  },
];

const technicalFigures = {
  architecture: {
    type: 'architecture',
    nodes: [
      { id: 'scheduler', label: 'Scheduler', group: '调度' },
      { id: 'reconciler', label: 'Reconciler', group: 'render' },
      { id: 'commit', label: 'Commit', group: '提交' },
    ],
    edges: [{ from: 'scheduler', to: 'reconciler', label: '工作' }, { from: 'reconciler', to: 'commit', label: '提交' }],
  },
  sequence: {
    type: 'sequence',
    actors: [{ id: 'ui', label: '界面' }, { id: 'scheduler', label: '调度器' }, { id: 'reconciler', label: '协调器' }],
    messages: [
      { from: 'ui', to: 'scheduler', label: 'setState' },
      { from: 'scheduler', to: 'reconciler', label: 'scheduleUpdate' },
      { from: 'reconciler', to: 'ui', label: 'commit' },
    ],
  },
  'state-machine': {
    type: 'state-machine',
    variant: 'cycle',
    states: [{ id: 'idle', label: 'Idle' }, { id: 'render', label: 'Render' }, { id: 'commit', label: 'Commit' }],
    transitions: [{ from: 'idle', to: 'render', label: 'update' }, { from: 'render', to: 'commit', label: 'complete' }, { from: 'commit', to: 'idle', label: 'done' }],
  },
  tree: {
    type: 'tree',
    root: { label: 'Fiber Root', children: [{ label: 'App', children: [{ label: 'Header' }, { label: 'List' }] }, { label: 'Sidebar' }] },
  },
};

const topicBrief = {
  title: '图解 React Fiber',
  thesis: 'Fiber 把渲染拆成可中断的工作单元。',
  summary: '从旧栈协调的卡顿出发，解释 Fiber 的工作单元、双缓存树、render/commit 和优先级。',
  audience: '有 React 基础的开发者',
  concepts: [
    { name: 'Fiber', definition: '可中断的工作单元', why: '让 render 可以暂停和恢复' },
    { name: 'current 树', definition: '已经提交到屏幕的树', why: '和 workInProgress 形成双缓存' },
    { name: 'workInProgress 树', definition: '正在构建的树', why: 'render 阶段的主要工作对象' },
    { name: 'lanes', definition: '优先级位掩码', why: '决定先处理哪些更新' },
  ],
  events: [
    { at: 'schedule', label: '调度更新', note: '选择优先级' },
    { at: 'render', label: '构建 Fiber', note: '可中断' },
    { at: 'commit', label: '提交 DOM', note: '不可中断' },
  ],
  relations: [
    { from: 'current 树', to: 'workInProgress 树', kind: '双缓存', note: '交替成为当前树' },
    { from: 'Fiber', to: 'render', kind: '参与', note: 'Fiber 是 render 的工作单元' },
    { from: 'lanes', to: 'schedule', kind: '决定', note: '优先级决定调度顺序' },
  ],
  processes: [
    { name: '一次更新', steps: ['触发更新', '调度优先级', 'render 构建', 'commit 提交'], note: 'render 可中断，commit 不可中断' },
  ],
  comparisons: [
    { a: 'render', b: 'commit', dimensions: ['是否可中断', '是否操作 DOM'], note: '两阶段职责不同' },
  ],
  numbers: [],
  misconceptions: [
    { claim: 'Fiber 是一棵新的 DOM 树', correction: 'Fiber 是 React 内部的工作单元树，不是 DOM' },
  ],
  sources: [{ title: 'React 官方文档 / 源码（示例）', note: '测试用占位来源' }],
  uncertain: ['不同 React 版本的 lanes 实现细节可能不同'],
};

const topicOutline = {
  title: '图解 React Fiber',
  pages: [
    { title: '旧协调为什么会卡', claim: '一次 render 不能中断，长任务会阻塞浏览器。', prose: ['旧栈协调会一口气算完。'], visual: '画一条被长任务占满的主线程', figureType: 'timeline', annotations: [{ at: '长任务', text: '主线程被占住' }], takeaway: '卡顿来自不可中断的长任务', recap: '长任务会卡住界面' },
    { title: 'Fiber 是什么', claim: 'Fiber 是可中断的工作单元。', prose: ['每个节点都是一个工作单元。'], visual: '画工作单元和指针', figureType: 'concept-map', annotations: [{ at: 'Fiber', text: '可以暂停和恢复' }], takeaway: '先记住：Fiber 不是 DOM', recap: 'Fiber 是工作单元' },
    { title: '双缓存树', claim: 'current 和 workInProgress 交替成为当前树。', prose: ['两棵树通过 alternate 连接。'], visual: '画两棵树和切换箭头', figureType: 'tree', annotations: [{ at: 'workInProgress', text: 'render 在这里发生' }], takeaway: '双缓存保证提交时能快速切换', recap: '两棵树交替' },
    { title: 'render 工作循环', claim: 'render 阶段按 Fiber 单元推进。', prose: ['beginWork 向下，completeWork 向上。'], visual: '画 beginWork / completeWork 循环', figureType: 'state-machine', annotations: [{ at: 'beginWork', text: '处理当前节点' }], takeaway: 'render 是一个可暂停的循环', recap: 'render 可中断' },
    { title: '优先级与 lanes', claim: 'lanes 决定哪些更新先做。', prose: ['不同更新有不同优先级。'], visual: '画 lanes 位掩码和调度', figureType: 'architecture', annotations: [{ at: 'lanes', text: '优先级位掩码' }], takeaway: '先做用户感知最强的更新', recap: 'lanes 管优先级' },
    { title: 'commit 为什么不能中断', claim: 'commit 要一次性把变更落到 DOM。', prose: ['提交阶段必须保持界面一致。'], visual: '画 render 和 commit 两阶段', figureType: 'sequence', annotations: [{ at: 'commit', text: '不可中断' }], takeaway: 'render 和 commit 的规则不同', recap: 'commit 不可中断' },
    { title: 'Hooks 挂在哪里', claim: 'Hooks 以链表形式挂在 Fiber 上。', prose: ['每个 Fiber 保存自己的 hooks 链表。'], visual: '画 Fiber 和 hooks 链表', figureType: 'tree', annotations: [{ at: 'hooks', text: '按调用顺序排列' }], takeaway: 'Hooks 顺序不能变', recap: 'Hooks 挂在 Fiber 上' },
    { title: '一张总图', claim: '调度、render、commit 串成一次更新。', prose: ['从 setState 到屏幕更新。'], visual: '画完整链路总图', figureType: 'flow', annotations: [{ at: 'commit', text: '最后落到 DOM' }], takeaway: '先分层，再看整体流程', recap: '调度→render→commit' },
  ],
};


const topicTrajectory = {
  title: '李清照：一生一条线',
  subtitle: '从济南到临安，词风也跟着变',
  range: '1084—1155',
  theme: 'indigo',
  stops: [
    { date: '1084', place: '齐州章丘', title: '出生在书香门第', detail: '父亲李格非是苏轼门生，家中藏书很多。', kind: 'station', icon: 'book' },
    { date: '1101', place: '汴京', title: '与赵明诚成婚', detail: '两人一起收集金石书画，日子清简。', kind: 'station', icon: 'heart' },
    { date: '1107', place: '青州', title: '屏居乡里十年', detail: '把收藏整理成《金石录》的底稿。', kind: 'station', icon: 'book' },
    { date: '1127', place: '靖康之变', title: '南渡', detail: '北宋灭亡，她带着藏书和器物南下。', kind: 'station', icon: 'map' },
    { date: '1129', place: '建康', title: '丧夫', detail: '赵明诚病逝，她独自面对战乱和流离。', kind: 'quote', quote: '物是人非事事休。', quoteBy: '李清照' },
    { date: '1132', place: '临安', title: '再婚与讼离', detail: '一段短暂的婚姻，最后以诉讼收场。', kind: 'station', icon: 'warning' },
    { date: '1155', place: '临安', title: '晚年', detail: '词风由清丽转为沉郁，写下《声声慢》。', kind: 'number', number: '71 岁', icon: 'clock' },
  ],
  closing: { title: '一条主线', text: '时代把她的生活推着走，她把经历写成了词。' },
  uncertain: ['部分年份和作品归属仍有争议'],
};

const topicTrajectorySpine = {
  ...topicTrajectory,
  intro: '她的一生被战乱推着走，却把每一步都写进了词。',
  highlights: [
    { value: '71 年', label: '一生' },
    { value: '7 站', label: '轨迹' },
  ],
  chapters: [
    { before: 1, label: '北宋', range: '1084—1126', note: '读书、成婚、收藏。', quote: '知否，知否？应是绿肥红瘦。', quoteBy: '《如梦令》' },
    { before: 4, label: '南渡', range: '1127—1155', note: '战乱把生活劈成两半。', quote: '物是人非事事休。', quoteBy: '《武陵春》' },
  ],
  figures: [
    { after: 3, type: 'route', title: '南渡路线', note: '只标主要落脚点。', points: [{ name: '章丘', year: '1084', x: 70, y: 14 }, { name: '汴京', year: '1101', x: 34, y: 28 }, { name: '青州', year: '1107', x: 62, y: 38 }, { name: '临安', year: '1132', x: 56, y: 78 }] },
  ],
  epilogue: { title: '身后', paragraphs: ['词稿散落，后人辑成《漱玉词》。'], points: [{ label: '存词', text: '约 50 首' }] },
  stops: topicTrajectory.stops.map((s) => ({ ...s, body: [], facts: [], works: [], aside: '' })),
};


http
  .createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    let system = '';
    let userPrompt = '';
    try {
      const data = JSON.parse(body || '{}');
      system = data.messages?.[0]?.content || '';
      userPrompt = data.messages?.[1]?.content || '';
    } catch {}

    let out = understanding;
    if (system.includes('审稿人')) out = { ok: true, reason: '' };
    if (system.includes('这本书的审稿人')) out = { ok: true, missing: [], wrong: [], note: '结构完整' };
    if (system.includes('事实核查员')) out = { claims: [] };
    if (system.includes('网页长卷的策划编辑')) out = topicTrajectorySpine;
    else if (system.includes('网页长卷的撰稿人')) {
      const indexes = [...userPrompt.matchAll(/"index"\s*:\s*(\d+)/g)].map((m) => Number(m[1]));
      out = { stops: indexes.map((index) => ({ index, body: [`第 ${index} 站的补充正文。`], facts: [{ label: '地点', value: '某地' }], aside: '一句旁注。' })) };
    }
    else if (system.includes('长卷的视觉编辑')) out = topicTrajectory;
    else if (system.includes('知识编辑')) out = topicBrief;
    else if (system.includes('视觉主编')) out = topicOutline;
    else if (system.includes('图解书')) out = script;
    else if (system.includes('压缩成通勤版')) out = process.env.MOCK_BAD_CONDENSE ? condensedSame : condensed;
    else if (system.includes('信息设计师')) {
      if (process.env.MOCK_FLAKY && !globalThis.__flaky) {
        globalThis.__flaky = true;
        out = {
          type: 'matrix',
          xAxis: { left: '简单', right: '困难' },
          yAxis: { top: '立即', bottom: '长期' },
          cells: [
            { x: 'left', y: 'top', label: '简单·立即' },
            { x: 'right', y: 'bottom', label: '困难·长期' },
          ],
        };
      } else if (process.env.MOCK_INFOGRAPHIC) {
        out = infoFigure;
      } else if (process.env.MOCK_BAD_FIGURE) {
        out = { note: '忘了给 type' };
      } else {
        const preferred = userPrompt.match(/优先图型：([a-z-]+)/)?.[1];
        out = technicalFigures[preferred] || figures[Math.floor(Math.random() * figures.length)];
      }
    }

    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(out) } }],
      }),
    );
  })
  .listen(9999, '127.0.0.1', () => console.log('mock model on 9999'));
