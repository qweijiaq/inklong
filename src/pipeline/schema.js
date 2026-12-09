const REQUIRED = {
  understanding: ['concepts', 'relations', 'argument', 'difficulties'],
  script: ['blocks'],
  condensed: ['blocks'],
  figure: ['type'],
};

/**
 * 模型输出的 JSON 常见毛病：中文引号、尾逗号、属性名漏引号、控制字符。
 * 先严格解析；失败再逐条做保守修复后重试。只动“明显是格式笔误”的地方，不改内容。
 */
function repairJSON(s) {
  let out = s;
  // 中文/全角引号 → 半角（只在不破坏已有合法字符串的程度上替换：成对的 “”‘’）
  out = out.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  // 属性名漏引号：{ definition": 或 , name" : → 统一补成 "name":
  //   (1) 已有尾引号但缺前引号：definition":
  out = out.replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*"\s*:/g, '$1"$2":');
  //   (2) 完全没有引号：name:
  out = out.replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:(?!\/\/)/g, '$1"$2":');
  // 尾逗号：,] 或 ,}
  out = out.replace(/,\s*([}\]])/g, '$1');
  // 去掉未转义的裸换行/制表符（在字符串内会导致 parse 失败）
  out = out.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  return out;
}

export function parseJSON(text) {
  const trimmed = String(text).trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('模型没有返回 JSON');
  const body = trimmed.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    try {
      return JSON.parse(repairJSON(body));
    } catch (err) {
      throw new Error(`JSON 解析失败：${err.message}`);
    }
  }
}

export function assertShape(kind, data) {
  const keys = REQUIRED[kind];
  if (!keys) throw new Error(`未知的数据类型：${kind}`);
  for (const key of keys) {
    if (!(key in data)) throw new Error(`${kind} 缺少字段：${key}`);
  }
  if (kind === 'understanding') {
    if (!Array.isArray(data.concepts) || data.concepts.length === 0) {
      throw new Error('understanding.concepts 必须是非空数组');
    }
    for (const c of data.concepts) {
      if (!c.name || !c.definition) throw new Error('概念必须有 name 和 definition');
    }
    if (!Array.isArray(data.relations)) throw new Error('relations 必须是数组');
    if (!Array.isArray(data.difficulties)) throw new Error('difficulties 必须是数组');
  }
  if (kind === 'script') {
    if (!Array.isArray(data.blocks) || data.blocks.length === 0) {
      throw new Error('script.blocks 必须是非空数组');
    }
    for (const b of data.blocks) {
      for (const key of ['goal', 'prose', 'visual']) {
        if (!b[key]) throw new Error(`段落缺少字段：${key}`);
      }
    }
  }
  if (kind === 'condensed') {
    if (!Array.isArray(data.blocks) || data.blocks.length === 0) {
      throw new Error('condensed.blocks 必须是非空数组');
    }
    for (const b of data.blocks) {
      for (const key of ['title', 'claim', 'prose', 'recap']) {
        if (!b[key]) throw new Error(`压缩稿缺少字段：${key}`);
      }
    }
  }
  if (kind === 'figure') {
    const allowed = [
      'concept-map',
      'causal-chain',
      'flow',
      'compare',
      'timeline',
      'quantity',
      'scene',
      'infographic',
      'matrix',
      'mind-map',
      'pyramid',
      'funnel',
      'architecture',
      'sequence',
      'state-machine',
      'tree',
      'venn',
      'swimlane',
      'nested',
    ];
    if (!allowed.includes(data.type)) {
      throw new Error(`未知图型：${data.type}，可选 ${allowed.join(' / ')}`);
    }
  }
  return data;
}
