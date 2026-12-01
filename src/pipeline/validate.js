const IMBALANCE = /重|轻|大|小|高|低|失衡|差距|不足|过多|远大|极少|偏多|偏少/;

/**
 * 图和文字的逻辑一致性检查（不调用模型）。
 * 目的是：宁可这一页没有图，也不要放一张和文字对不上的图。
 */
export function lintFigure(fig, block) {
  if (!fig) return [];
  const issues = [];
  const text = `${block.title || ''} ${block.claim || ''} ${(block.prose || []).join(' ')}`;

  if (fig.type === 'scene') {
    for (const panel of fig.panels || []) {
      if (
        Array.isArray(panel.crowd) &&
        panel.crowd.length > 1 &&
        (panel.actor || panel.object || (panel.extra && panel.extra.length) || (panel.dialogue && panel.dialogue.length))
      ) {
        issues.push('多人围坐场景又放了主角/道具/对话，会丢失内容；请改用 partner 或拆成两张图');
      }
      for (const part of panel.parts || []) {
        if (part.part === 'scale') {
          if (!part.left || !part.right) {
            issues.push('天平两端没有标出名称');
          }
          if (Math.abs(Number(part.tilt) || 0) < 0.08 && IMBALANCE.test(text)) {
            issues.push('文字在讲轻重或失衡，但天平画成了水平');
          }
        }
        if (part.part === 'bubble' && !part.label && !part.text) {
          issues.push('气泡里没有文字');
        }
      }
    }
  }

  if (fig.type === 'matrix') {
    if (!fig.marker) issues.push('四象限没有标出重点格');
    if (!fig.xAxis?.left || !fig.xAxis?.right) issues.push('四象限缺少横轴标签');
    if (!fig.yAxis?.top || !fig.yAxis?.bottom) issues.push('四象限缺少纵轴标签');
  }

  if (fig.type === 'venn') {
    const sets = Array.isArray(fig.sets) ? fig.sets : [];
    if (sets.length < 2) issues.push('韦恩图至少要有两组集合');
    if (sets.length > 3) issues.push('韦恩图最多三组集合，再多就看不懂交集了');
    for (const s of sets) {
      if (!String(s?.label || '').trim()) issues.push('韦恩图每组集合必须有名称');
    }
    for (const ov of Array.isArray(fig.overlaps) ? fig.overlaps : []) {
      if (!Array.isArray(ov?.between) || ov.between.length < 2) {
        issues.push('韦恩图交集必须写明是哪几组（between）');
      }
    }
  }

  if (fig.type === 'swimlane') {
    const lanes = Array.isArray(fig.lanes) ? fig.lanes : [];
    if (lanes.length < 2 || lanes.length > 4) issues.push('泳道图要 2～4 条泳道，多了排不下');
    const stepCount = lanes.reduce((n, l) => n + (Array.isArray(l?.steps) ? l.steps.length : 0), 0);
    if (stepCount === 0) issues.push('泳道图没有任何步骤');
    if (stepCount > 12) issues.push('泳道图步骤总数超过 12，请拆成两张图');
    for (const l of lanes) {
      if (!String(l?.label || '').trim()) issues.push('泳道必须写名称（角色/系统）');
    }
  }

  if (fig.type === 'nested') {
    const layers = Array.isArray(fig.layers) ? fig.layers : [];
    if (layers.length < 3 || layers.length > 5) issues.push('嵌套层级要 3～5 层');
    const inner = layers[layers.length - 1];
    const innerLabel = String(typeof inner === 'string' ? inner : inner?.label || '').trim();
    if (!innerLabel) issues.push('嵌套图最内层必须有标签');
    const focus = String(fig.focus || '').trim();
    if (!focus) issues.push('嵌套图必须用 focus 标出最内层');
    else if (innerLabel && !(focus === innerLabel || focus.includes(innerLabel) || innerLabel.includes(focus))) {
      issues.push('嵌套图的 focus 必须写最内层的标签，读者才知道核心是什么');
    }
  }

  if (fig.type === 'infographic' && !fig.syntax && !fig.svg) {
    issues.push('信息图没有语法内容');
  }

  return issues;
}

/**
 * 能确定性修的，就别再花一次模型调用。
 * 例如：文字明确说"A 大于 B"，天平却没倾斜 —— 直接给它补上倾斜和两端名称。
 */
export function autoFixFigure(fig, block) {
  if (!fig || fig.type !== 'scene') return fig;
  const text = `${block.claim || ''} ${(block.prose || []).join(' ')}`;
  const m = text.match(/([\u4e00-\u9fa5]{1,4})(?:远|更)?(?:大于|高于|强于|多于)\s*([\u4e00-\u9fa5]{1,4})/);
  const fix = (part) => {
    if (part.part !== 'scale') return part;
    if (Math.abs(Number(part.tilt) || 0) >= 0.08) return part;
    if (m) {
      return { ...part, tilt: -0.55, left: part.left || m[1], right: part.right || m[2] };
    }
    return part;
  };
  return {
    ...fig,
    panels: (fig.panels || []).map((panel) => ({
      ...panel,
      parts: (panel.parts || []).map(fix),
    })),
  };
}

export function figureQualityIssues(fig) {
  if (!fig || fig.density !== 'rich') return [];
  const issues = [];
  if (!fig.focus) issues.push('rich 图缺少 focus，读者不知道先看哪里');
  if (!Array.isArray(fig.annotations) || fig.annotations.length === 0) {
    issues.push('rich 图缺少 annotations，请补一条读图注释');
  }
  if (!fig.takeaway) issues.push('rich 图缺少 takeaway，请补一句结论');
  return issues;
}

export function figureVarietyWarnings(figures = []) {
  const types = figures.filter(Boolean).map((f) => f.type).filter(Boolean);
  const signatures = figures
    .filter(Boolean)
    .map((f) => `${f.type || ''}:${f.variant || 'default'}`);
  const warnings = [];
  for (let i = 2; i < types.length; i += 1) {
    if (types[i] === types[i - 1] && types[i] === types[i - 2]) {
      warnings.push(`连续 3 张都是 ${types[i]}，建议换一种图型或 variant`);
      break;
    }
  }
  for (let i = 2; i < signatures.length; i += 1) {
    if (signatures[i] === signatures[i - 1] && signatures[i] === signatures[i - 2]) {
      warnings.push(`连续 3 张构图相同（${signatures[i]}），建议换一个 variant`);
      break;
    }
  }
  const unique = new Set(types);
  if (types.length >= 4 && unique.size < 3) {
    warnings.push(`这一章只用了 ${unique.size} 种图型，建议增加变化`);
  }
  return warnings;
}
