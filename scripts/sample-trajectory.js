import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTrajectory } from '../src/trajectory.js';
import { normalizeTrajectory } from '../src/pipeline/stages.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'out');

const lq = {
  title: '李清照：把失去写成词',
  subtitle: '从章丘到临安，一条被战乱推着走的路。',
  intro: '她活了大约七十一岁，经历了北宋最安稳的几十年，也经历了靖康之变后的整个南渡。收藏、婚姻、词，三样东西一路失去，又一路被她写下来。',
  range: '1084—1155',
  theme: 'terracotta',
  highlights: [
    { value: '71 年', label: '一生' },
    { value: '16 站', label: '从章丘到临安' },
    { value: '十五车', label: '南渡带走的书' },
    { value: '约 50 首', label: '存词' },
  ],
  chapters: [
    { before: 1, label: '北宋', range: '1084—1126', note: '读书、成婚、收藏，日子在青州慢下来。', quote: '和羞走，倚门回首，却把青梅嗅。', quoteBy: '《点绛唇》' },
    { before: 8, label: '南渡', range: '1127—1131', note: '靖康之变把生活劈成两半，藏品一路走一路散。', quote: '生当作人杰，死亦为鬼雄。', quoteBy: '《夏日绝句》' },
    { before: 13, label: '晚年', range: '1132—1155', note: '她一个人整理、写作，把失去变成词。', quote: '寻寻觅觅，冷冷清清，凄凄惨惨戚戚。', quoteBy: '《声声慢》' },
  ],
  stops: [
    {
      date: '1084', place: '齐州章丘', title: '生于书香门第',
      detail: '父亲李格非是苏轼门生，家中藏书很多；母亲王氏也出身官宦人家，能文章。',
      body: [
        '她从小跟着父亲读书，少年时已能写诗。李家不是大富大贵，但书多、客人多，苏轼一门的文章和议论都在耳边。',
        '后来她在《金石录后序》里回忆自己的来处，只用了很轻的笔触；真正被她反复写下的，是婚后和藏书一起过的那些年。',
      ],
      facts: [
        { label: '家世', value: '父李格非，苏门后四学士之一' },
        { label: '母亲', value: '王氏，亦能文' },
        { label: '籍贯', value: '齐州章丘（今山东济南）' },
      ],
      aside: '她的起点不是苦难，是一个藏书很多的家庭。',
      kind: 'station', icon: 'book',
    },
    {
      date: '约 1100', place: '汴京', title: '少女词名',
      detail: '十几岁写《如梦令》，一句“绿肥红瘦”让汴京的文士记住了她。',
      body: [
        '另一首《如梦令》写“争渡，争渡，惊起一滩鸥鹭”，也是少女口吻。早期词里，天气、花事、酒和游玩占了大半。',
        '她还写《点绛唇》“和羞走，倚门回首，却把青梅嗅”，把一个小动作写得很好看。',
      ],
      facts: [
        { label: '作品', value: '《如梦令》两首' },
        { label: '地点', value: '汴京（今开封）' },
        { label: '风格', value: '清丽、轻快' },
      ],
      quote: '', kind: 'quote', icon: 'chat',
      excerpt: {
        kind: 'poem', title: '《如梦令》', by: '李清照',
        lines: [
          '昨夜雨疏风骤，浓睡不消残酒。',
          '试问卷帘人，却道海棠依旧。',
          '知否，知否？应是绿肥红瘦。',
        ],
      },
      works: [{ title: '《如梦令》', year: '约 1100', note: '少女时期' }],
      aside: '她不是一开始就写苦难。先有生活，才有后来的失去。',
      kind: 'quote', icon: 'chat',
    },
    {
      date: '1101', place: '汴京', title: '嫁给赵明诚',
      detail: '她十八岁，他二十一岁，还是太学生。两人常典当衣物，换钱去相国寺买碑文和果子。',
      body: [
        '赵明诚喜欢金石，她跟着一起看碑帖、拓片和古器。婚后头几年，两人的日子清简，但共同爱好把他们绑得很紧。',
        '《金石录后序》里写，他们每得到一部书、一幅画，就一起校正、题签；那种快乐，比后来拥有多少藏品都具体。',
      ],
      facts: [
        { label: '丈夫', value: '赵明诚，金石学家' },
        { label: '相识', value: '汴京' },
        { label: '日常', value: '质衣取半千钱，市碑文果实' },
      ],
      works: [{ title: '《金石录》', year: '婚后开始', note: '两人共同的收藏与研究' }],
      aside: '后来《金石录》的收藏，就是从相国寺地摊上的碑文开始的。',
      kind: 'station', icon: 'heart',
    },
    {
      date: '1102', place: '汴京', title: '党争上书',
      detail: '蔡京当政，元祐党人遭清算，李格非在名单里。她上书公公赵挺之，替父亲求情。',
      body: [
        '赵挺之当时正得势。她写诗说“炙手可热心可寒”，又说“何况人间父子情”。这不是普通家书，是一个女儿在权势面前能做的少数几件事之一。',
        '党争后来反复起落。赵家也没有一直站在安全的一边，十几年后同样失势。',
      ],
      facts: [
        { label: '背景', value: '元祐党籍' },
        { label: '对象', value: '公公赵挺之' },
        { label: '结果', value: '李格非仕途受挫' },
      ],
      quote: '炙手可热心可寒，何况人间父子情。', quoteBy: '李清照诗句（残句）',
      aside: '这场党争也埋下了赵家失势、夫妻屏居青州的伏笔。',
      kind: 'quote', icon: 'warning',
    },
    {
      date: '1107', place: '青州', title: '屏居乡里十年',
      detail: '赵挺之去世后，赵家失势，夫妻迁居青州。她把收藏整理成《金石录》的底稿。',
      body: [
        '青州的日子不富裕，但安静。他们给书房取名“归来堂”，把碑帖、书画、古器分类编目。十年里，收藏从爱好变成了工作。',
        '李清照在《金石录后序》里说，自己甘愿在这样的日子里老去。那是她一生中少有的、可以自己安排时间的阶段。',
      ],
      number: '10 年',
      facts: [
        { label: '地点', value: '青州（今山东青州）' },
        { label: '书斋', value: '归来堂' },
        { label: '成果', value: '《金石录》初稿' },
      ],
      aside: '没有这十年，就没有后来那本《金石录》。',
      kind: 'number', icon: 'book',
    },
    {
      date: '1117', place: '青州', title: '归来堂的日常',
      detail: '饭后烹茶，指着满架书说某事在某书第几页，说中者先饮。茶凉了也笑。',
      body: [
        '她在《金石录后序》里写这段日子，语气难得轻快。两人也会为买一幅字画争执，最后一起把衣服押出去。',
        '十年屏居结束时，藏品已经装满了十几间屋子。她后来失去的，正是这些一间一间攒起来的东西。',
      ],
      quote: '甘心老是乡矣。', quoteBy: '《金石录后序》',
      facts: [
        { label: '游戏', value: '赌书泼茶' },
        { label: '地点', value: '青州归来堂' },
        { label: '记录', value: '《金石录后序》' },
      ],
      aside: '她后来反复回忆的，不是哪件宝物，而是这种日常。',
      kind: 'quote', icon: 'chat',
    },
    {
      date: '1126', place: '淄州', title: '开始舍弃',
      detail: '金兵逼近，她筛拣满屋藏品：重的书、多幅的画、没有款识的器物，一件件留下。',
      body: [
        '赵明诚在淄州任上，她跟着收拾行装。收藏太多，车马太少，只能按“先书之重大印本，后画之多幅者”的顺序减。',
        '她写“且恋恋，且怅怅，知其必不为己物矣”。那不是事后追悔，是当时就知道守不住。',
      ],
      quote: '且恋恋，且怅怅，知其必不为己物矣。', quoteBy: '《金石录后序》',
      facts: [
        { label: '背景', value: '靖康之变前夕' },
        { label: '取舍', value: '先舍重书、多幅画、无款识古器' },
        { label: '结果', value: '仍有十五车书南下' },
      ],
      aside: '收藏第一次从“拥有”变成“挑选”。',
      kind: 'quote', icon: 'box',
    },
    {
      date: '1127', place: '南渡途中', title: '装车上路',
      detail: '北宋灭亡。几次减装之后，跟着她南下的，还有十五车书。',
      body: [
        '建炎元年，赵明诚的母亲去世，他南下奔丧，她押着藏书随后。路上兵荒马乱，十五车书是全部家当里最舍不得的部分。',
        '她后来写，过江时“连舻渡江”，一路提心吊胆。到了建康，书还在，但已经不是原来那个数量。',
      ],
      number: '十五车',
      facts: [
        { label: '时间', value: '建炎元年（1127）' },
        { label: '路线', value: '淄州 → 建康' },
        { label: '藏品', value: '书十五车，另有金石拓片' },
      ],
      aside: '这些书后来大多散在江南，再也没能完整回到北方。',
      kind: 'number', icon: 'road',
    },
    {
      date: '1129', place: '建康', title: '兵变之夜',
      detail: '御营统制官王亦在江宁谋变，赵明诚与通判缒城逃走。事后他被罢官。',
      body: [
        '李清照在《金石录后序》里没有替丈夫遮掩。她写他“缒城宵遁”，也写自己替他羞愧。',
        '几个月后，赵明诚奉命知湖州，赴任途中病倒。一个地方官的失职，很快被更大的离散盖过去。',
      ],
      facts: [
        { label: '地点', value: '建康（今南京）' },
        { label: '事件', value: '王亦兵变' },
        { label: '后果', value: '赵明诚罢官，转知湖州' },
      ],
      aside: '《夏日绝句》常被放在这样的背景下读：至今思项羽，不肯过江东。',
      kind: 'station', icon: 'warning',
    },
    {
      date: '1129', place: '建康', title: '赵明诚病逝',
      detail: '他死在建康，她四十六岁。安葬之后，她不知道自己还能去哪里。',
      body: [
        '赵明诚八月十八日病逝。她写“葬毕，余无所之”，又写“又患无子孙，谁复知之”。两人没有子女，收藏和记忆都只剩她一个人守着。',
        '从这一刻起，她的词里“物是人非”成了常客。她不再只是藏书的妻子，而是藏书的最后一个主人。',
      ],
      quote: '葬毕，余无所之。', quoteBy: '《金石录后序》',
      facts: [
        { label: '时间', value: '建炎三年八月' },
        { label: '年龄', value: '李清照 46 岁' },
        { label: '子女', value: '无' },
      ],
      aside: '她后来所有的奔波，都是为了守住这些“余物”。',
      kind: 'quote', icon: 'hourglass',
    },
    {
      date: '1130', place: '海上', title: '追随朝廷',
      detail: '她带着剩下的藏品，跟着高宗一行从越州到明州，再往海上逃。',
      body: [
        '南宋朝廷被金兵追着跑，她也跟着跑。船上潮湿，藏品怕水；一路上又丢了一部分。',
        '她后来写“所谓岿然独存者，无几矣”。这句话不是修辞，是她清点完剩余箱子后的结论。',
      ],
      quote: '所谓岿然独存者，无几矣。', quoteBy: '《金石录后序》',
      facts: [
        { label: '路线', value: '越州 → 明州 → 台州/温州' },
        { label: '方式', value: '海船' },
        { label: '结果', value: '藏品再散' },
      ],
      aside: '她护着的已经不只是文物，是一段婚姻留下的证据。',
      kind: 'quote', icon: 'map',
    },
    {
      date: '1131', place: '会稽', title: '五箱被偷',
      detail: '寄居在钟氏家中，一夜之间有人凿壁偷走五箱藏品。她贴出赏格，只赎回少数。',
      body: [
        '她把剩下的东西寄存在会稽钟氏家，结果被人从墙洞里搬走五簏。她悬赏求赎，邻人交出一些，但最精的几件再没回来。',
        '这件事之后，她手里的藏品已经不足以支撑《金石录》的全貌。她只能靠记忆和残存的目录把书编完。',
      ],
      facts: [
        { label: '地点', value: '会稽（今绍兴）' },
        { label: '损失', value: '五簏' },
        { label: '结果', value: '只赎回一部分' },
      ],
      aside: '从那以后，她守的不再是收藏，而是一部书的完整性。',
      kind: 'station', icon: 'lock',
    },
    {
      date: '1132', place: '临安', title: '再婚与讼离',
      detail: '再嫁张汝舟，很快发现所托非人。她告发对方，按宋律自己也入狱，九天后获释。',
      body: [
        '张汝舟娶她，多半是冲着剩下的藏品。她发现对方虚报官历，便告官。宋律规定妻告夫要坐牢，她宁愿坐牢也要把这桩婚事断掉。',
        '綦崇礼后来为她求情，她才免于更重的处罚。这场婚姻只维持了几个月，却成了后世争论她人品的一个把柄。',
      ],
      number: '九天',
      facts: [
        { label: '再婚', value: '张汝舟' },
        { label: '罪名', value: '妄增举数入官' },
        { label: '结果', value: '离婚，系狱九日' },
      ],
      aside: '这桩婚事在宋代就有人议论，今天的研究者也还有不同看法。',
      kind: 'number', icon: 'scale',
    },
    {
      date: '1134', place: '金华', title: '写完《金石录后序》',
      detail: '距赵明诚去世五年，她独自整理完三十卷《金石录》，写下那篇很长的序。',
      body: [
        '序里既有藏书目录，也有两人的日常、逃亡和散失。她写“今手泽如新，而墓木已拱”，把一本书的来历写成了一个人的后半生。',
        '她还在序末提到，自己把剩下的书献给朝廷，希望它们不要再散失。那是她能想到的、最后的保存方式。',
      ],
      quote: '今手泽如新，而墓木已拱。', quoteBy: '《金石录后序》',
      facts: [
        { label: '卷数', value: '三十卷' },
        { label: '时间', value: '绍兴四年（1134）' },
        { label: '地点', value: '金华' },
      ],
      works: [{ title: '《金石录后序》', year: '1134', note: '藏书史与自述' }],
      aside: '《金石录》是赵明诚的学术成果，后序是李清照自己的作品。',
      kind: 'quote', icon: 'book',
    },
    {
      date: '1135', place: '金华', title: '写《武陵春》',
      detail: '避乱金华，听说双溪春色正好，她却提不起出游的兴致。',
      body: [
        '词里写“闻说双溪春尚好，也拟泛轻舟”，下一句却拐回“只恐双溪舴艋舟，载不动许多愁”。',
        '这一年她五十二岁，离丧夫六年。春色还在，能一起看春色的人不在了。',
      ],
      excerpt: {
        kind: 'poem', title: '《武陵春》', by: '李清照',
        lines: [
          '风住尘香花已尽，日晚倦梳头。',
          '物是人非事事休，欲语泪先流。',
          '闻说双溪春尚好，也拟泛轻舟。',
          '只恐双溪舴艋舟，载不动许多愁。',
        ],
      },
      facts: [
        { label: '时间', value: '绍兴五年（1135）' },
        { label: '地点', value: '金华' },
        { label: '年龄', value: '约 52 岁' },
      ],
      works: [{ title: '《武陵春》', year: '1135', note: '金华避乱时作' }],
      aside: '“愁”第一次有了重量，需要用船来载。',
      kind: 'quote', icon: 'chat',
    },
    {
      date: '1155', place: '临安', title: '去世',
      detail: '她在临安走完一生，大约七十一岁。没有子女，词稿散落，后来被人一首首捡回来。',
      body: [
        '她的卒年没有确切记载，1155 是通行的说法。死后，她的词被收进《漱玉词》，但原集早已不存。',
        '今天能读到的李清照词大约五十首。数量不多，却把北宋末到南宋初的天气、花事和离乱都留了下来。',
      ],
      number: '71 岁',
      facts: [
        { label: '卒年', value: '约 1155' },
        { label: '享年', value: '约 71 岁' },
        { label: '存词', value: '约 50 首' },
      ],
      works: [{ title: '《漱玉词》', year: '后世辑本', note: '原集已佚' }],
      aside: '她没能保住藏书，却保住了自己的句子。',
      kind: 'number', icon: 'clock',
    },
  ],
  figures: [
    {
      after: 8,
      type: 'route',
      title: '一生的路线',
      note: '只标主要落脚点，不按实际地理比例。',
      points: [
        { name: '章丘', year: '1084', x: 86, y: 10, note: '出生' },
        { name: '汴京', year: '1101', x: 12, y: 24, note: '成婚' },
        { name: '青州', year: '1107', x: 64, y: 38, note: '屏居十年' },
        { name: '建康', year: '1129', x: 26, y: 56, note: '丧夫' },
        { name: '明州', year: '1130', x: 88, y: 70, note: '海上' },
        { name: '临安', year: '1132', x: 46, y: 86, note: '晚年' },
      ],
    },
    {
      after: 13,
      type: 'relations',
      title: '她身边的人',
      note: '只画主要关系；年份和细节见正文。',
      nodes: [
        { name: '李清照', note: '主人公', x: 44, y: 50 },
        { name: '赵明诚', note: '丈夫 · 1101', x: 90, y: 34 },
        { name: '张汝舟', note: '再婚 · 1132', x: 90, y: 72 },
        { name: '李格非', note: '父亲', x: 8, y: 24 },
        { name: '赵挺之', note: '公公 · 上书求情', x: 45, y: 8 },
        { name: '綦崇礼', note: '讼离时营救', x: 8, y: 86 },
      ],
      edges: [
        { from: '李格非', to: '李清照', label: '父女' },
        { from: '赵挺之', to: '赵明诚', label: '父子' },
        { from: '赵挺之', to: '李清照', label: '' },
        { from: '赵明诚', to: '李清照', label: '夫妻' },
        { from: '李清照', to: '张汝舟', label: '再婚' },
        { from: '綦崇礼', to: '李清照', label: '营救' },
      ],
    },
    {
      after: 15,
      type: 'works',
      title: '她留下的句子',
      note: '实心为确定系年，空心为约，虚线为有争议。',
      items: [
        { year: '约 1100', title: '《如梦令》', note: '少女时期', certainty: 'approx' },
        { year: '约 1103', title: '《醉花阴》', note: '重阳 · 系年有争议', certainty: 'disputed' },
        { year: '约 1129', title: '《夏日绝句》', note: '南渡前后', certainty: 'approx' },
        { year: '1134', title: '《金石录后序》', note: '金华', certainty: 'exact' },
        { year: '1135', title: '《武陵春》', note: '金华', certainty: 'exact' },
        { year: '约 1130 年代', title: '《声声慢》', note: '南渡之后 · 系年有争议', certainty: 'disputed' },
      ],
    },
  ],
  closing: {
    title: '一条主线',
    text: '战乱拿走了她的收藏、婚姻和安稳。她把剩下的部分，写成了词。',
  },
  epilogue: {
    title: '身后',
    paragraphs: [
      '她去世后，词稿散落。《漱玉词》的原集没有留下来，今天能读到的约五十首，多半靠宋人的词选、笔记和后来的辑佚。',
      '明清以后，她不断被重印、被争论：有人只记得“婉约”，有人拿《夏日绝句》和《金石录后序》反驳。两种读法加在一起，才接近她。',
      '她没能保住十五车书，也没能保住一段安稳的婚姻；但那些句子留下来了，而且比藏书走得更远。',
    ],
    points: [
      { label: '存词', text: '约 50 首' },
      { label: '原集', text: '《漱玉词》已佚' },
      { label: '辑佚', text: '靠词选、笔记与后人整理' },
    ],
    quote: '不如向、帘儿底下，听人笑语。',
    quoteBy: '《永遇乐》',
  },
  uncertain: [
    '卒年有 1151、1155、1156 等说法，这里取通行的 1155。',
    '再嫁张汝舟与讼离的细节，部分学者有不同看法。',
    '《如梦令》《夏日绝句》的写作年份没有定论，样张只作大致系年。',
    '《声声慢》写作年代没有定论，这份样张没有给它系年。',
  ],
  sources: [
    { title: '李清照《金石录后序》', note: '南渡、藏书散失、再婚与讼离的主要自述' },
    { title: '《宋史·李格非传》', note: '家世与父辈交游' },
    { title: '李清照词作', note: '《如梦令》《武陵春》等原文' },
  ],
};

const fiber = {
  title: 'React Fiber：一次更新的旅程',
  subtitle: '从一次 setState，到屏幕上真正改变的那一帧。',
  intro: '一次 setState 之后，React 先在内存里算一棵新树，再把变化落到 DOM。render 可以停，commit 不能停；理解这条分界线，就理解了 Fiber 的大部分设计。',
  range: 'setState → 下一帧',
  theme: 'indigo',
  highlights: [
    { value: '5 ms', label: '每帧预算' },
    { value: '2 棵', label: '双缓冲树' },
    { value: '3 段', label: 'render · commit · paint' },
    { value: '1 帧', label: '用户看见' },
  ],
  chapters: [
    { before: 1, label: '调度', range: '01—02', note: '从一次点击到一次任务。', quote: '先登记，再决定什么时候算。' },
    { before: 3, label: 'render', range: '03—06', note: '可以中断的准备工作。', quote: '能复用就复用，能跳过就跳过。' },
    { before: 7, label: 'commit', range: '07—10', note: '不能中断的落地。', quote: 'DOM 一旦开始改，就不能停。' },
    { before: 11, label: '绘制之后', range: '11—12', note: '屏幕亮起之后。', quote: '先让用户看见，再处理副作用。' },
  ],
  stops: [
    {
      date: '01', place: '事件', title: '一次点击',
      detail: 'onClick 里调用 setState。React 建一个 update，挂到对应 fiber 的更新队列上，并标记 lane。',
      body: [
        'React 不直接改 DOM，而是先在内存里建一棵 workInProgress 树。setState 只是把“要更新”写进队列，真正的工作还没开始。',
        '同一个事件里连续 setState 会被合并成一次渲染；这就是为什么你在 onClick 里改三次 state，界面只闪一下。',
      ],
      facts: [
        { label: '入口', value: 'enqueueSetState' },
        { label: '队列', value: 'updateQueue' },
        { label: '标记', value: 'lane' },
      ],
      aside: '更新的第一件事不是算 UI，是登记。',
      kind: 'station', icon: 'bolt',
    },
    {
      date: '02', place: '调度', title: '排进 Scheduler',
      detail: 'scheduleUpdateOnFiber 从 fiber 一路找到 root，再按 lane 的优先级安排一次工作。',
      body: [
        'Scheduler 不是 setTimeout。它按优先级把 root 排进任务队列，浏览器空闲时执行；同步更新则直接进入 render。',
        '一次点击通常触发离散输入优先级；过渡动画可以用 startTransition 降到更低优先级。',
      ],
      facts: [
        { label: '入口', value: 'ensureRootIsScheduled' },
        { label: '调度器', value: 'Scheduler' },
        { label: '优先级', value: 'lane' },
      ],
      aside: '优先级决定谁先跑，也决定谁能打断谁。',
      kind: 'station', icon: 'clock',
    },
    {
      date: '03', place: 'render', title: '从 root 往下',
      detail: 'beginWork 逐层向下 diff。子节点类型和 key 没变就复用；能跳过就直接 bailout。',
      body: [
        'beginWork 给每个 fiber 算新的 props 和 state，再调用 reconcileChildren 对比子节点。类型相同、key 相同，就复用旧 fiber。',
        '如果整棵子树都没有更新，React 会直接 bailout，不再往下走。这是 Fiber 在大型树上仍然快的关键。',
      ],
      facts: [
        { label: '方向', value: '自上而下' },
        { label: '关键', value: 'reconcileChildren' },
        { label: '结果', value: 'workInProgress 树' },
      ],
      aside: 'render 阶段只算，不改 DOM。',
      kind: 'station', icon: 'layers',
    },
    {
      date: '04', place: 'render', title: '可以被打断',
      detail: '浏览器每帧只给一小段时间。时间用完就把主线程交还，下一帧从停下的地方接着做。',
      body: [
        'Scheduler 的帧预算默认是 5ms。时间到了，React 让出主线程，浏览器先处理输入和绘制，下一次回调再继续。',
        '被打断的前提是工作可以分片。render 阶段可以停；commit 阶段不行，所以它被单独放在最后。',
      ],
      number: '5 ms',
      facts: [
        { label: '帧预算', value: '5ms' },
        { label: '可中断', value: 'render' },
        { label: '恢复', value: '下一个回调' },
      ],
      aside: '这不是多线程，是主动让路。',
      kind: 'number', icon: 'hourglass',
    },
    {
      date: '05', place: 'render', title: '归途',
      detail: 'completeWork 自底向上，为新增节点创建 DOM 实例，把 flags 冒泡到父节点。',
      body: [
        '向下是 beginWork，向上是 completeWork。归途上，React 创建 DOM、计算属性、把子节点挂到父节点上。',
        '它不把整棵树都改掉，只记录哪些节点需要插入、更新或删除。这些 flags 会在 commit 阶段被消费。',
      ],
      facts: [
        { label: '方向', value: '自下而上' },
        { label: '产物', value: 'DOM 实例 + flags' },
        { label: '时机', value: 'commit 之前' },
      ],
      aside: 'render 结束时，屏幕上什么都还没变。',
      kind: 'station', icon: 'stairs',
    },
    {
      date: '06', place: 'commit', title: '先读快照',
      detail: 'commitBeforeMutationEffects 在改动 DOM 之前，调用 getSnapshotBeforeUpdate。',
      body: [
        '这个阶段给类组件一次读取旧布局的机会：滚动位置、输入框选区、列表高度。返回值会传给 componentDidUpdate。',
        '函数组件没有这个生命周期；useLayoutEffect 的清理函数在 mutation 阶段执行，创建函数在 layout 阶段执行。',
      ],
      facts: [
        { label: '阶段', value: 'before mutation' },
        { label: '用途', value: '读取变更前布局' },
        { label: '对应', value: 'getSnapshotBeforeUpdate' },
      ],
      aside: '先记下旧的样子，再动手改。',
      kind: 'station', icon: 'eye',
    },
    {
      date: '07', place: 'commit', title: '真正改 DOM',
      detail: 'commitMutationEffects 执行插入、更新和删除。这一步必须一次走完，中途不能停。',
      body: [
        '它遍历 flags，把新节点插进 DOM，更新属性，移除旧节点；同时执行 componentWillUnmount 和 layout effect 的清理。',
        '因为 DOM 已经改到一半，如果这里被打断，用户会看到不完整的界面。所以 commit 是同步的，也不接受时间切片。',
      ],
      kind: 'compare', left: 'render 可中断', right: 'commit 不可中断',
      excerpt: {
        kind: 'code',
        lines: [
          'while (nextEffect !== null) {',
          '  commitMutationEffects(root, nextEffect);',
          '  nextEffect = nextEffect.nextEffect;',
          '}',
        ],
      },
      facts: [
        { label: '操作', value: 'DOM 增删改' },
        { label: '副作用', value: '卸载 / 清理' },
        { label: '特性', value: '同步、不可中断' },
      ],
      aside: '一次更新的“不可回头点”就在这里。',
      icon: 'warning',
    },
    {
      date: '08', place: 'commit', title: '切换双树',
      detail: 'DOM 改完后，root.current 从旧树切到 workInProgress 树。两棵树互换身份。',
      body: [
        'Fiber 用双缓冲：current 是屏幕上的树，workInProgress 是正在算的树。commit 时一次指针切换，界面就对应到新树。',
        '旧树不会被立刻扔掉，它会在下一次更新时被复用。这样 React 不用每次都从零建树。',
      ],
      facts: [
        { label: '操作', value: 'root.current = finishedWork' },
        { label: '结构', value: '双缓冲' },
        { label: '旧树', value: '下次复用' },
      ],
      excerpt: {
        kind: 'code',
        lines: [
          'root.current = finishedWork;',
          'root.finishedWork = null;',
        ],
      },
      aside: '切换是一行指针赋值，代价却在前面所有的计算里。',
      kind: 'station', icon: 'refresh',
    },
    {
      date: '09', place: 'commit', title: '布局副作用',
      detail: 'commitLayoutEffects 同步执行 useLayoutEffect 和 ref 回调。此时 DOM 已更新，但屏幕还没画。',
      body: [
        'useLayoutEffect 在浏览器绘制前同步执行，适合读取布局、同步调整样式，避免用户看到闪烁。',
        'ref 回调也在这一阶段执行。等它跑完，React 才把主线程还给浏览器。',
      ],
      facts: [
        { label: '同步', value: '是' },
        { label: '内容', value: 'useLayoutEffect / ref' },
        { label: '时机', value: '绘制前' },
      ],
      aside: '想改布局又不想闪，就用它。',
      kind: 'station', icon: 'layers',
    },
    {
      date: '10', place: 'paint', title: '浏览器绘制',
      detail: '浏览器把新的 DOM 画到屏幕上。到这一刻，用户才真正看见变化。',
      body: [
        '绘制由浏览器决定：样式计算、布局、绘制、合成。React 只负责把 DOM 改成正确的样子。',
        '如果这一帧里还有高优先级输入，浏览器会先处理输入，再决定什么时候画。',
      ],
      facts: [
        { label: '触发', value: '浏览器渲染' },
        { label: '结果', value: '用户可见' },
        { label: 'React', value: '不参与' },
      ],
      aside: 'React 的工作结束了，浏览器的工作才开始。',
      kind: 'station', icon: 'eye',
    },
    {
      date: '11', place: 'paint 之后', title: 'useEffect',
      detail: 'flushPassiveEffects 在绘制后异步执行 useEffect；上一次的清理函数会先跑。',
      body: [
        'useEffect 不阻塞绘制，所以适合请求、订阅、日志这类不急着看到结果的工作。',
        '它也不是“空闲才跑”：React 会用普通优先级调度它，通常在这一帧之后、下一帧之前。',
      ],
      facts: [
        { label: '时机', value: '绘制后' },
        { label: '调度', value: '异步' },
        { label: '顺序', value: '清理 → 执行' },
      ],
      aside: '想让用户先看到界面，就把副作用放到这里。',
      kind: 'station', icon: 'refresh',
    },
    {
      date: '12', place: '下一帧', title: '一次更新的边界',
      detail: '从 setState 到屏幕改变，一次更新结束了；下一次点击会重新走一遍。',
      body: [
        '如果 render 被更高优先级打断，低优先级的工作会被丢弃重做。Fiber 保存的是“做到哪”，不是“做完的结果”。',
        '这就是可中断渲染的代价：中间结果可能白算，但用户输入永远优先。',
      ],
      facts: [
        { label: '中断', value: '丢弃低优先级工作' },
        { label: '保留', value: '进行中的 fiber' },
        { label: '收益', value: '输入不被长任务卡住' },
      ],
      aside: '一次更新不是一条直线，是一棵可以被随时修剪的树。',
      kind: 'station', icon: 'arrow',
    },
  ],
  figures: [
    {
      after: 8,
      type: 'split',
      title: '两棵树',
      note: 'commit 时切换 root.current；旧树留作下一次更新复用。',
      centerLabel: 'root.current',
      left: { label: 'current · 屏幕上的树', items: ['App', 'List', 'Item'] },
      right: { label: 'workInProgress · 内存里的树', items: ['App', 'List', 'Item'] },
    },
    {
      after: 9,
      type: 'sequence',
      title: 'commit 的顺序',
      note: '五步同步走完，中间不接受时间切片。',
      steps: [
        { label: 'before mutation', detail: '读取快照' },
        { label: 'mutation', detail: '改 DOM' },
        { label: 'current 切换', detail: '换树' },
        { label: 'layout', detail: 'ref / useLayoutEffect' },
        { label: 'paint', detail: '浏览器绘制' },
      ],
    },
  ],
  closing: {
    title: '两段节奏',
    text: 'render 可以停下来等一等，commit 必须一口气走完。一次更新就这样穿过两棵树，落到屏幕上。',
  },
  epilogue: {
    title: '这套设计留下了什么',
    paragraphs: [
      'Fiber 不是一次单纯的性能优化。它把一次更新拆成可中断的 render 和不可中断的 commit，让输入、动画和后台计算可以排优先级。',
      '后来的 concurrent features——startTransition、Suspense、useDeferredValue——都长在这套结构上：先有一棵可中断的树，才有“让低优先级等一等”的可能。',
      '理解 render / commit 的边界，也能解释日常问题：为什么 useLayoutEffect 会挡绘制、为什么 useEffect 在屏幕更新后才跑、为什么某些更新会被丢弃重做。',
    ],
    points: [
      { label: 'render', text: '可中断，可丢弃' },
      { label: 'commit', text: '同步，不可中断' },
      { label: '双树', text: 'current / workInProgress' },
    ],
  },
  uncertain: [
    '不同 React 版本的实现细节会变，这里按 18/19 的 Fiber 工作循环描述。',
    '并发更新是否被打断，取决于 lane 优先级和浏览器是否让出主线程。',
  ],
  sources: [
    { title: 'React 源码', note: 'ReactFiberWorkLoop / ReactFiberCommitWork / ReactFiberBeginWork' },
    { title: 'React 文档', note: 'Render and Commit' },
    { title: 'Scheduler', note: 'frameYieldMs 的 5ms 帧预算' },
  ],
};

await mkdir(outDir, { recursive: true });
for (const [name, item] of [['lq', lq], ['fiber', fiber]]) {
  const data = normalizeTrajectory(item, {});
  await writeFile(path.join(outDir, `sample-trajectory-${name}.html`), renderTrajectory(data, { title: data.title }), 'utf8');
  console.log(`sample-trajectory-${name}.html`);
}
await copyFile(path.join(root, 'src', 'trajectory.css'), path.join(outDir, 'trajectory.css'));
