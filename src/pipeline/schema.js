const REQUIRED = {
  understanding: ['concepts', 'relations', 'argument', 'difficulties'],
  script: ['blocks'],
  condensed: ['blocks'],
  figure: ['type'],
};

export function parseJSON(text) {
  const trimmed = String(text).trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('模型没有返回 JSON');
  return JSON.parse(trimmed.slice(start, end + 1));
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
