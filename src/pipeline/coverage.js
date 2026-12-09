/**
 * 忠实度覆盖检查：报告/长文容易把原文的具体实体和作者观点抽象成空话。
 * 两层检查：
 *  1) 实体（人物/机构/条约/数字/地名）——按名字字面核对，缺了补。
 *  2) 关键观点（作者明确的判断/预测/因果论断）——用模型判断讲稿有没有真的传达，缺了把原话塞回补写清单。
 */
import { parseJSON } from './schema.js';

const EXTRACT_SYSTEM = `你是事实校对助手。从原文中抽出两类"绝不能丢"的东西，只抽、不解释。
只输出 JSON：
{"entities":["实体1","实体2"],"viewpoints":[{"claim":"原话里体现的具体判断","who":"作者/某人的看法"}]}

entities（最多 20 个）：具体人物、机构/组织、条约/文件、具体数字、具体地名。不要抽象概念和泛称。
viewpoints（最多 5 条）：原文作者或讲述者明确表达的具体判断/预测/因果论断，尤其是带锐度、争议性的观点。要抓"某件事的原因/本质是 XXX"这类结论，抓原话里的关键措辞（如"自救活动""政治生存""为了选票"）。不要抓泛泛的背景陈述。`;

async function callJSON(model, stage, system, prompt) {
  const raw = await model.complete({ stage, system, prompt, json: true, timeoutMs: 120000, attempts: 1 });
  return parseJSON(raw);
}

export async function extractKeyInfo(model, text) {
  try {
    const data = await callJSON(model, 'coverage-extract', EXTRACT_SYSTEM, `原文：\n${String(text || '').slice(0, 14000)}`);
    const entities = (Array.isArray(data?.entities) ? data.entities : [])
      .map((x) => String(x || '').trim()).filter(Boolean).slice(0, 20);
    const viewpoints = (Array.isArray(data?.viewpoints) ? data.viewpoints : [])
      .map((v) => ({
        claim: String(v?.claim || (typeof v === 'string' ? v : '') || '').trim(),
        who: String(v?.who || '作者').trim(),
      }))
      .filter((v) => v.claim).slice(0, 5);
    return { entities, viewpoints };
  } catch {
    return { entities: [], viewpoints: [] };
  }
}

/** 检查讲稿正文覆盖了哪些实体，返回缺失的（只算正文）。 */
export function missingEntities(entities, script) {
  const body = (script?.blocks || [])
    .map((b) => `${b.title || ''} ${b.claim || ''} ${(b.prose || []).join(' ')} ${b.definition || ''}`)
    .join(' ');
  return entities.filter((e) => e && !body.includes(e));
}

/**
 * 用模型判断每条关键观点是否在讲稿里被"真正传达"（不是只出现几个词）。
 * 返回没被传达（被删掉或抽象成空话）的那些观点。
 */
export async function missingViewpoints(model, viewpoints, script) {
  if (!viewpoints || viewpoints.length === 0) return [];
  const body = (script?.blocks || []).map((b) => `${b.title}：${b.claim}。${(b.prose || []).join('')}`).join('\n');
  try {
    const data = await callJSON(
      model,
      'coverage-viewpoints',
      `你是严格的事实校对。给定一组"必须保留的关键观点"和一份讲稿，逐条判断：讲稿有没有**真正传达**这条观点的具体意思（保留了人名/对象/因果方向/锐度），还是被删掉了、或被抽象成了不痛不痒的空话（如把"某人为了自救发动战争"写成"受安全因素影响"）。
只输出 JSON：{"missing":[{"index":0,"reason":"为什么缺失"}]}，index 是观点的序号（从 0 开始）。全部保留就输出 {"missing":[]}。`,
      `关键观点：\n${viewpoints.map((v, i) => `${i}. （${v.who}）${v.claim}`).join('\n')}\n\n讲稿：\n${body.slice(0, 12000)}`,
    );
    const idx = new Set((Array.isArray(data?.missing) ? data.missing : []).map((m) => Number(m?.index)).filter((n) => Number.isInteger(n)));
    return viewpoints.filter((_, i) => idx.has(i));
  } catch {
    return [];
  }
}
