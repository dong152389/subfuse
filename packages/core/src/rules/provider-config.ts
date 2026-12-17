export const RULE_PROVIDER_CONFIG = {
  baseUrl: "https://github.com/MetaCubeX/meta-rules-dat/raw/refs/heads/meta/geo",
  github: {
    owner: "MetaCubeX",
    repo: "meta-rules-dat",
    ref: "meta",
  },
  treePath: "geo",
  directories: {
    geosite: "geosite",
    geoip: "geoip",
  },
  cacheTtlMs: 24 * 60 * 60 * 1000,
  categories: {
    ads: { name: "广告拦截", emoji: "🛑" },
    ai: { name: "AI 服务", emoji: "🤖" },
    common: { name: "常用服务", emoji: "🌐" },
    media: { name: "流媒体", emoji: "🎬" },
    social: { name: "社交通讯", emoji: "💬" },
    game: { name: "游戏平台", emoji: "🎮" },
    tech: { name: "技术服务", emoji: "🛠️" },
    finance: { name: "金融服务", emoji: "💰" },
    geo: { name: "地理位置", emoji: "🗺️" },
    edu: { name: "教育学术", emoji: "🎓" },
    shopping: { name: "购物电商", emoji: "🛍️" },
    news: { name: "新闻资讯", emoji: "📰" },
    cn: { name: "中国服务", emoji: "🇨🇳" },
    privacy: { name: "隐私安全", emoji: "🔒" },
    other: { name: "其他", emoji: "✨" },
  },
} as const;

export const DEFAULT_RULE_PROVIDER_BASE_URL = RULE_PROVIDER_CONFIG.baseUrl;
export const RULE_CATEGORIES = RULE_PROVIDER_CONFIG.categories;
export type RuleCategory = keyof typeof RULE_CATEGORIES;

export interface RuleProviderMirror {
  id: string;
  label: string;
  description: string;
  baseUrl: string;
}

export const RULE_PROVIDER_MIRRORS: readonly RuleProviderMirror[] = [
  {
    id: "github-raw",
    label: "GitHub 官方源",
    description: "MetaCubeX 官方仓库直连（海外网络推荐）",
    baseUrl: RULE_PROVIDER_CONFIG.baseUrl,
  },
  {
    id: "jsdelivr-cdn",
    label: "jsDelivr CDN",
    description: "全球 CDN 加速（国内网络推荐）",
    baseUrl: "https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo",
  },
  {
    id: "jsdelivr-fastly",
    label: "jsDelivr Fastly",
    description: "Fastly 节点加速",
    baseUrl: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo",
  },
  {
    id: "jsdelivr-testingcf",
    label: "jsDelivr Cloudflare",
    description: "Cloudflare 节点加速",
    baseUrl: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo",
  },
  {
    id: "ghfast",
    label: "ghfast.top 镜像",
    description: "GitHub 反代镜像",
    baseUrl: "https://ghfast.top/https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo",
  },
  {
    id: "gh-proxy",
    label: "gh-proxy.com 镜像",
    description: "GitHub 反代镜像",
    baseUrl: "https://gh-proxy.com/https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo",
  },
];

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

export function isValidRuleProviderBaseUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function normalizeRuleProviderBaseUrl(value: string): string {
  const trimmed = stripTrailingSlashes(value.trim());
  return isValidRuleProviderBaseUrl(trimmed) ? trimmed : DEFAULT_RULE_PROVIDER_BASE_URL;
}

export function matchRuleProviderMirror(value: string): RuleProviderMirror | null {
  const normalized = stripTrailingSlashes(value.trim()).toLowerCase();
  if (!normalized) return null;
  return (
    RULE_PROVIDER_MIRRORS.find((mirror) => stripTrailingSlashes(mirror.baseUrl).toLowerCase() === normalized) ?? null
  );
}
