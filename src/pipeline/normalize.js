const TYPES = ['concept-map', 'causal-chain', 'flow', 'compare', 'timeline', 'quantity', 'scene', 'infographic', 'matrix', 'mind-map', 'pyramid', 'funnel', 'architecture', 'sequence', 'state-machine', 'tree', 'venn', 'swimlane', 'nested'];

const WRAPPERS = ['figure', 'spec', 'diagram', 'data', 'result', 'output'];

function pickLabel(v) {
  return String(v ?? '').trim().slice(0, 14);
}

/**
 * 模型经常把图规格包一层、漏掉 type、或者字段名略有出入。
 * 这里尽量把它修成渲染器能吃的形状；修不了就返回 null，由上层降级。
 */
export function normalizeFigure(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  let o = raw;
  for (const key of WRAPPERS) {
    if (o[key] && typeof o[key] === 'object' && !Array.isArray(o[key])) {
      o = o[key];
      break;
    }
  }

  let type = o.type || o.figureType || o.kind || o.diagramType;
  if (!type) {
    if (o.panels) type = 'scene';
    else if (o.steps || o.flow) type = 'flow';
    else if (o.bars) type = 'quantity';
    else if (o.events) type = 'timeline';
    else if (o.left && o.right) type = 'compare';
    else if (o.actors || o.messages) type = 'sequence';
    else if (o.states || o.transitions) type = 'state-machine';
    else if (o.layers) type = 'architecture';
    else if (o.root && (o.root.children || o.tree)) type = 'tree';
    else if (Array.isArray(o.nodes) && Array.isArray(o.edges)) type = 'concept-map';
  }
  if (!type || !TYPES.includes(type)) return null;

  const out = { ...o, type };

  // 视觉增强字段：变体、重点、注释、结语。旧规格没有这些字段也能继续渲染。
  out.variant = String(o.variant || o.layoutVariant || '').trim().slice(0, 20);
  out.focus = String(o.focus || o.highlight || '').trim().slice(0, 20);
  out.takeaway = String(o.takeaway || o.summary || '').trim().slice(0, 72);
  out.density = ['minimal', 'standard', 'rich'].includes(o.density) ? o.density : 'standard';
  const annotationSource = Array.isArray(o.annotations) ? o.annotations : o.annotations ? [o.annotations] : [];
  out.annotations = annotationSource
    .map((item) => {
      if (typeof item === 'string') return { text: item.slice(0, 54) };
      if (!item || typeof item !== 'object') return null;
      const text = String(item.text || item.label || '').trim().slice(0, 54);
      if (!text) return null;
      return {
        text,
        ...(item.at || item.target ? { at: String(item.at || item.target).slice(0, 20) } : {}),
        ...(item.icon ? { icon: String(item.icon).slice(0, 20) } : {}),
      };
    })
    .filter(Boolean)
    .slice(0, 3);

  if (type === 'concept-map' || type === 'causal-chain') {
    const nodes = (out.nodes || []).map((n, i) => ({
      id: String(n.id || `n${i}`),
      label: pickLabel(n.label ?? n.name ?? n.text),
      ...(n.fill ? { fill: n.fill } : {}),
    })).filter((n) => n.label);
    if (nodes.length < 2) return null;
    const ids = new Set(nodes.map((n) => n.id));
    const edges = (out.edges || [])
      .map((e) => ({
        from: String(e.from ?? e.source ?? ''),
        to: String(e.to ?? e.target ?? ''),
        ...(e.label ? { label: String(e.label).slice(0, 10) } : {}),
        ...(e.emphasis ? { emphasis: true } : {}),
        ...(e.note ? { note: String(e.note).slice(0, 8) } : {}),
      }))
      .filter((e) => ids.has(e.from) && ids.has(e.to));
    if (edges.length === 0) return null;
    out.nodes = nodes;
    out.edges = edges;
  }

  if (type === 'flow') {
    const steps = (out.steps || out.flow || []).map((s) => ({
      label: pickLabel(s.label ?? s.name ?? s.text ?? s),
      ...(s.detail ? { detail: String(s.detail).slice(0, 28) } : {}),
    })).filter((s) => s.label);
    if (steps.length < 2) return null;
    out.steps = steps;
  }

  if (type === 'compare') {
    const clean = (side) => ({
      title: pickLabel(side?.title ?? side?.name ?? ''),
      items: (side?.items || []).map((i) => String(i).slice(0, 18)).filter(Boolean),
      tone: side?.tone === 'highlight' ? 'highlight' : 'info',
    });
    if (!out.left || !out.right) return null;
    out.left = clean(out.left);
    out.right = clean(out.right);
    if (out.left.items.length === 0 && out.right.items.length === 0) return null;
  }

  if (type === 'timeline') {
    const events = (out.events || []).map((e) => ({
      at: pickLabel(e.at ?? e.time ?? e.date),
      label: pickLabel(e.label ?? e.name ?? e.text),
    })).filter((e) => e.label);
    if (events.length < 2) return null;
    out.events = events;
  }

  if (type === 'quantity') {
    const bars = (out.bars || []).map((b) => ({
      at: pickLabel(b.at ?? b.label ?? b.name),
      value: Number(b.value ?? 0),
      label: String(b.label ?? b.value ?? ''),
      ...(b.emphasis ? { emphasis: true } : {}),
    })).filter((b) => Number.isFinite(b.value));
    if (bars.length < 2) return null;
    out.bars = bars;
  }

  if (type === 'pyramid' || type === 'funnel') {
    const levels = (out.levels || []).map((l) => ({
      label: String(l.label ?? l.name ?? l ?? '').slice(0, 16),
      ...(l.note ? { note: String(l.note).slice(0, 18) } : {}),
    })).filter((l) => l.label);
    if (levels.length < 2) return null;
    out.levels = levels;
  }

  if (type === 'mind-map') {
    const root = String(out.root || out.label || '').slice(0, 16);
    const branches = (out.branches || out.children || []).map((b) => ({
      label: String(b.label || b.name || '').slice(0, 14),
      children: (b.children || b.items || []).map((c) => String(c).slice(0, 18)).slice(0, 6),
    })).filter((b) => b.label);
    if (!root || branches.length < 2) return null;
    out.root = root;
    out.branches = branches;
  }

  if (type === 'matrix') {
    out.xAxis = { left: String(out.xAxis?.left || ''), right: String(out.xAxis?.right || '') };
    out.yAxis = { top: String(out.yAxis?.top || ''), bottom: String(out.yAxis?.bottom || '') };
    out.cells = (out.cells || []).map((c) => ({
      x: c.x === 'right' ? 'right' : 'left',
      y: c.y === 'bottom' ? 'bottom' : 'top',
      label: String(c.label || '').slice(0, 22),
      ...(c.note ? { note: String(c.note).slice(0, 14) } : {}),
    }));
    if (out.cells.length < 2) return null;
  }

  if (type === 'infographic') {
    const syntax = out.syntax || out.source || '';
    if (typeof syntax !== 'string' || !syntax.trim()) return null;
    out.syntax = syntax;
  }

  if (type === 'architecture') {
    const nodes = (out.nodes || []).map((n, i) => ({
      id: String(n.id || `n${i}`),
      label: pickLabel(n.label ?? n.name ?? n.text),
      ...(n.group ? { group: String(n.group).slice(0, 20) } : {}),
      ...(n.note ? { note: String(n.note).slice(0, 40) } : {}),
    })).filter((n) => n.label);
    if (nodes.length < 2) return null;
    const ids = new Set(nodes.map((n) => n.id));
    const edges = (out.edges || []).map((e) => ({
      from: String(e.from ?? e.source ?? ''),
      to: String(e.to ?? e.target ?? ''),
      ...(e.label ? { label: String(e.label).slice(0, 18) } : {}),
    })).filter((e) => ids.has(e.from) && ids.has(e.to));
    out.nodes = nodes;
    out.edges = edges;
  }

  if (type === 'sequence') {
    const actors = (out.actors || []).map((a, i) => ({
      id: String(a.id || `a${i}`),
      label: pickLabel(a.label ?? a.name ?? a.text),
    })).filter((a) => a.label);
    if (actors.length < 2) return null;
    const ids = new Set(actors.map((a) => a.id));
    const messages = (out.messages || []).map((m) => ({
      from: String(m.from ?? m.source ?? ''),
      to: String(m.to ?? m.target ?? ''),
      label: String(m.label ?? m.text ?? '').slice(0, 30),
      ...(m.dashed ? { dashed: true } : {}),
    })).filter((m) => ids.has(m.from) && ids.has(m.to) && m.label);
    if (messages.length === 0) return null;
    out.actors = actors;
    out.messages = messages;
  }

  if (type === 'state-machine') {
    const states = (out.states || []).map((s, i) => ({
      id: String(s.id || `s${i}`),
      label: pickLabel(s.label ?? s.name ?? s.text),
    })).filter((s) => s.label);
    if (states.length < 2) return null;
    const ids = new Set(states.map((s) => s.id));
    const transitions = (out.transitions || []).map((t) => ({
      from: String(t.from ?? t.source ?? ''),
      to: String(t.to ?? t.target ?? ''),
      ...(t.label ? { label: String(t.label).slice(0, 18) } : {}),
    })).filter((t) => ids.has(t.from) && ids.has(t.to));
    if (transitions.length === 0) return null;
    out.states = states;
    out.transitions = transitions;
  }

  if (type === 'tree') {
    const cleanNode = (node, depth = 0) => {
      if (!node || depth > 5) return null;
      if (typeof node === 'string') return { label: pickLabel(node), children: [] };
      const label = pickLabel(node.label ?? node.name ?? node.title);
      if (!label) return null;
      const children = (Array.isArray(node.children) ? node.children : [])
        .map((c) => cleanNode(c, depth + 1))
        .filter(Boolean)
        .slice(0, 6);
      return { label, children };
    };
    const root = cleanNode(out.root || out.tree || out);
    if (!root) return null;
    out.root = root;
  }

  if (type === 'venn') {
    const sets = (out.sets || []).map((s) => ({
      label: pickLabel(s?.label ?? s?.name ?? ''),
      items: (s?.items || []).map((i) => String(i).slice(0, 16)).filter(Boolean).slice(0, 4),
    })).filter((s) => s.label);
    if (sets.length < 2) return null;
    out.sets = sets;
    out.overlaps = (out.overlaps || [])
      .map((o) => ({
        between: (o?.between || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < sets.length).slice(0, 3),
        label: String(o?.label ?? '').slice(0, 12),
      }))
      .filter((o) => o.label && o.between.length >= 2);
  }

  if (type === 'swimlane') {
    const lanes = (out.lanes || [])
      .map((l) => ({
        label: pickLabel(l?.label ?? l?.name ?? ''),
        steps: (l?.steps || [])
          .map((s) => ({
            text: String(s?.text ?? s?.label ?? s ?? '').trim().slice(0, 16),
            ...(s && typeof s === 'object' && s.note ? { note: String(s.note).slice(0, 14) } : {}),
          }))
          .filter((s) => s.text)
          .slice(0, 6),
      }))
      .filter((l) => l.label && l.steps.length);
    if (lanes.length < 2 || lanes.length > 4) return null;
    if (lanes.reduce((n, l) => n + l.steps.length, 0) > 12) return null;
    out.lanes = lanes;
    out.links = (out.links || [])
      .map((k) => ({
        from: String(k?.from ?? ''),
        to: String(k?.to ?? ''),
        ...(k?.label ? { label: String(k.label).slice(0, 10) } : {}),
      }))
      .filter((k) => k.from && k.to);
  }

  if (type === 'nested') {
    const layers = (out.layers || [])
      .map((l) => ({
        label: String(l?.label ?? l?.name ?? l ?? '').slice(0, 14),
        ...(l && typeof l === 'object' && l.note ? { note: String(l.note).slice(0, 18) } : {}),
      }))
      .filter((l) => l.label);
    if (layers.length < 3 || layers.length > 5) return null;
    out.layers = layers;
  }

  if (type === 'scene') {
    const cleanPart = (x) =>
      x && typeof x === 'object'
        ? {
            part: String(x.part || x.type || 'person'),
            ...(x.pose ? { pose: String(x.pose) } : {}),
            ...(x.label ? { label: String(x.label).slice(0, 12) } : {}),
          }
        : null;

    const cleanPanel = (p) => {
      if (!p || typeof p !== 'object') return null;
      const panel = {
        ...(p.caption ? { caption: String(p.caption).slice(0, 40) } : {}),
        ...(p.actor ? { actor: cleanPart(p.actor) } : {}),
        ...(p.object ? { object: cleanPart(p.object) } : {}),
        ...(p.action ? { action: String(p.action) } : {}),
        ...(Array.isArray(p.extra) ? { extra: p.extra.map(cleanPart).filter(Boolean).slice(0, 2) } : {}),
        ...(p.partner ? { partner: cleanPart(p.partner) } : {}),
        ...(Array.isArray(p.dialogue)
          ? {
              dialogue: p.dialogue.slice(0, 2).map((d) => ({
                who: d.who === 'partner' ? 'partner' : 'actor',
                text: String(d.text || '').slice(0, 24),
              })),
            }
          : {}),
        ...(Array.isArray(p.crowd)
          ? { crowd: p.crowd.slice(0, 4).map((c) => cleanPart({ part: 'person', ...c })).filter(Boolean) }
          : {}),
        ...(typeof p.table === 'boolean' ? { table: p.table } : {}),
        ...(p.setting ? { setting: String(p.setting) } : {}),
        ...(p.mood ? { mood: String(p.mood) } : {}),
        ...(p.direction ? { direction: String(p.direction) } : {}),
      };
      if (Array.isArray(p.parts) && p.parts.length > 0) {
        panel.parts = p.parts.map((part) => ({
          part: part.part || part.type || 'box',
          at: Array.isArray(part.at) ? part.at : [180, 180],
          ...(part.pose ? { pose: part.pose } : {}),
          ...(part.label ? { label: String(part.label).slice(0, 10) } : {}),
        }));
      }

      // 一个人 + 一个 actor 其实是"对话/对峙"，不是围坐。
      if (panel.actor && Array.isArray(panel.crowd) && panel.crowd.length === 1 && !panel.partner) {
        panel.partner = panel.crowd[0];
        delete panel.crowd;
        const bubble = (panel.extra || []).find((x) => x.part === 'bubble' && x.label);
        if (bubble && !(panel.dialogue && panel.dialogue.length)) {
          panel.dialogue = [{ who: 'actor', text: bubble.label }];
          panel.extra = panel.extra.filter((x) => x !== bubble);
        }
      }
      return panel;
    };

    // 单张场景可以写成顶层 actor/action/object，也可以写成 panels。
    let panels = Array.isArray(out.panels) ? out.panels : [];
    if (panels.length === 0 && (out.actor || out.action || out.object || out.crowd || out.partner || out.parts)) {
      panels = [out];
    }
    out.panels = panels.map(cleanPanel).filter(Boolean);
    if (out.panels.length === 0) return null;
    const drawable = out.panels.some(
      (panel) => panel.actor || panel.partner || (panel.crowd && panel.crowd.length) || (panel.parts && panel.parts.length),
    );
    if (!drawable) return null;
  }

  return out;
}
