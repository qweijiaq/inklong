import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { findProvider } from './models.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(root, '.data');
export const configDir = dataDir;
const configFile = path.join(dataDir, 'config.json');
const defaultSession = `ses_illustrated_${randomUUID().replace(/-/g, '').slice(0, 20)}`;

const DEFAULTS = {
  provider: 'deepseek',
  model: 'deepseek-chat',
  baseUrl: '',
  apiKey: '',
  depth: '通勤',
  figureStyle: 'standard',
  withFigures: true, // 创作页「生成配图」开关，跨会话记住
  visualReview: 'off', // off=不审 / auto=配了视觉模型才审 / on=强制用当前或视觉模型审
  visionModel: '',
  imageGen: { baseUrl: '', apiKey: '', model: '', size: '1536x1024', negativePrompt: '' }, // 场景图生图（可选，空则场景仍用 SVG）
  qiniu: { accessKey: '', secretKey: '', bucket: '', domain: '', prefix: 'trajectory' },
};

export async function loadConfig() {
  try {
    const raw = await readFile(configFile, 'utf8');
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function saveConfig(patch) {
  const current = await loadConfig();
  const next = { ...current, ...patch };
  await mkdir(configDir, { recursive: true });
  await writeFile(configFile, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export async function resolveModelConfig(patch = {}) {
  const saved = await loadConfig();
  const merged = { ...saved, ...patch };
  const provider = findProvider(merged.provider);
  const headers = {};
  if (provider.id === 'opencode' || provider.id === 'opencode-go') {
    headers['x-opencode-session'] = merged.sessionId || defaultSession;
    headers['user-agent'] = 'illustrated-book/1.0';
  }
  return {
    provider: provider.id,
    protocol: provider.protocol,
    baseUrl: merged.baseUrl || provider.baseUrl,
    model: merged.model || provider.models[0],
    apiKey: merged.apiKey || process.env.OPENAI_API_KEY || '',
    headers,
  };
}

export function publicConfig(cfg) {
  const provider = findProvider(cfg.provider);
  return {
    provider: cfg.provider,
    providerName: provider.name,
    model: cfg.model,
    baseUrl: cfg.baseUrl || provider.baseUrl,
    hasKey: Boolean(cfg.apiKey) || provider.id === 'ollama',
    keyHint: provider.keyHint,
    depth: cfg.depth,
    figureStyle: ['standard', 'rich', 'minimal'].includes(cfg.figureStyle) ? cfg.figureStyle : 'standard',
    withFigures: cfg.withFigures !== false,
    visualReview: ['off', 'auto', 'on'].includes(cfg.visualReview) ? cfg.visualReview : 'off',
    visionModel: cfg.visionModel || '',
    imageGen: (() => {
      const g = cfg.imageGen || {};
      const ready = Boolean(g.model && (g.apiKey || cfg.apiKey));
      return {
        baseUrl: g.baseUrl || '',
        model: g.model || '',
        size: g.size || '1536x1024',
        negativePrompt: g.negativePrompt || '',
        hasKey: Boolean(g.apiKey),
        usesMainKey: Boolean(g.model && !g.apiKey && cfg.apiKey),
        ready,
      };
    })(),
    folioBaseUrl: cfg.folioBaseUrl || '',
    folioMode: cfg.folioMode === 'book' ? 'book' : 'series',
    hasFolioToken: Boolean(cfg.folioToken),
    qiniu: (() => {
      const q = cfg.qiniu || {};
      return {
        bucket: q.bucket || '',
        domain: q.domain || '',
        prefix: q.prefix || 'trajectory',
        hasAccessKey: Boolean(q.accessKey),
        hasSecretKey: Boolean(q.secretKey),
      };
    })(),
  };
}

export { configFile };
