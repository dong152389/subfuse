import { loadMihomoYaml } from "../config/yaml-schema";
import type { ClashConfig, ProxyGroup } from "../types/config";

export type SimulationQueryKind = "domain" | "ipv4" | "ipv6";

export type SimulationMatchKind = "exact" | "ruleset-hint" | "fallback" | "none";

export interface ParsedSimulationQuery {
  raw: string;
  host: string;
  kind: SimulationQueryKind;
  port: number | null;
  processName: string | null;
}

export interface PolicyChainStep {
  name: string;
  kind: "builtin" | "group" | "proxy" | "unknown";
  groupType?: string;
  memberCount?: number;
  previewMembers?: string[];
  description?: string;
}

export interface PrecedingRuleSetInfo {
  ruleIndex: number;
  rule: string;
  providerName: string;
  canonicalName: string;
  target: string;
  behavior: "domain" | "ipcidr" | "classical" | "unknown";
}

export interface RuleSimulationResult {
  query: ParsedSimulationQuery | null;
  matchKind: SimulationMatchKind;
  matchedRuleIndex: number | null;
  matchedRule: string | null;
  matchedRuleType: string | null;
  target: string | null;
  hintReason: string | null;
  policyChain: PolicyChainStep[];
  precedingRuleSets: PrecedingRuleSetInfo[];
  totalRules: number;
  ruleSetCount: number;
  proxyGroupCount: number;
}

export interface SimulationOptions {
  port?: number | string | null;
  processName?: string | null;
}

export interface RuleProviderMeta {
  behavior?: string;
  url?: string;
}

export interface SimulationConfigInput {
  rules?: string[];
  "proxy-groups"?: ProxyGroup[];
  proxies?: Array<{ name?: string }>;
  "rule-providers"?: Record<string, RuleProviderMeta>;
}

const BUILTIN_POLICY_DESCRIPTIONS: Record<string, string> = {
  DIRECT: "直连出站（不经过代理服务器）",
  REJECT: "拒绝连接（常用于广告拦截）",
  "REJECT-DROP": "静默丢弃数据包",
  PASS: "跳过当前匹配，继续评估后续规则",
};

/**
 * 常见 meta-rules-dat 规则集的轻量内置提示索引，用于在无远程 .mrs 资产时给出可读的命中文案。
 * 优先级仍然严格遵循配置里的 rules 顺序，未收录域名会提示排在前面的远程 RULE-SET。
 */
const RULE_SET_DOMAIN_HINTS: Record<string, readonly string[]> = {
  private: ["localhost", "local", "lan", "arpa", "home.arpa", "localdomain"],
  openai: ["openai.com", "chatgpt.com", "oaistatic.com", "oaiusercontent.com", "sora.com"],
  anthropic: ["anthropic.com", "claude.ai", "claude.com", "clau.de"],
  "google-gemini": [
    "gemini.google.com",
    "aistudio.google.com",
    "generativelanguage.googleapis.com",
    "deepmind.google",
    "bard.google.com",
    "makersuite.google.com",
  ],
  gemini: [
    "gemini.google.com",
    "aistudio.google.com",
    "generativelanguage.googleapis.com",
    "deepmind.google",
  ],
  meta: [
    "meta.com",
    "meta.ai",
    "muse.ai",
    "facebook.com",
    "fbcdn.net",
    "instagram.com",
    "threads.net",
    "threads.com",
    "whatsapp.com",
    "messenger.com",
    "oculus.com",
  ],
  facebook: ["facebook.com", "fbcdn.net", "instagram.com", "threads.net", "whatsapp.com", "meta.com"],
  xai: ["x.ai", "grok.com"],
  perplexity: ["perplexity.ai"],
  cursor: ["cursor.sh", "cursor.com", "cursor-cdn.com"],
  copilot: ["copilot.microsoft.com", "githubcopilot.com"],
  "category-ai-!cn": [
    "openai.com",
    "chatgpt.com",
    "anthropic.com",
    "claude.ai",
    "gemini.google.com",
    "aistudio.google.com",
    "perplexity.ai",
    "x.ai",
    "grok.com",
    "meta.ai",
    "muse.ai",
    "cursor.com",
    "cursor.sh",
    "poe.com",
    "character.ai",
    "huggingface.co",
    "midjourney.com",
    "copilot.microsoft.com",
  ],
  "category-ai-chat-!cn": [
    "openai.com",
    "chatgpt.com",
    "anthropic.com",
    "claude.ai",
    "gemini.google.com",
    "perplexity.ai",
    "x.ai",
    "grok.com",
    "meta.ai",
    "muse.ai",
    "poe.com",
    "character.ai",
  ],
  google: [
    "google.com",
    "googleapis.com",
    "gstatic.com",
    "googleusercontent.com",
    "gmail.com",
    "ggpht.com",
    "android.com",
    "chromium.org",
  ],
  youtube: ["youtube.com", "youtu.be", "ytimg.com", "googlevideo.com"],
  github: ["github.com", "githubusercontent.com", "githubassets.com", "github.io", "ghcr.io"],
  microsoft: [
    "microsoft.com",
    "live.com",
    "outlook.com",
    "office.com",
    "office365.com",
    "msn.com",
    "bing.com",
    "azure.com",
    "windows.com",
  ],
  onedrive: ["onedrive.live.com", "1drv.ms", "sharepoint.com"],
  apple: ["apple.com", "icloud.com", "mzstatic.com", "cdn-apple.com", "itunes.apple.com"],
  telegram: ["t.me", "telegram.org", "telegram.me", "telegra.ph"],
  twitter: ["twitter.com", "x.com", "twimg.com", "t.co"],
  discord: ["discord.com", "discord.gg", "discordapp.com", "discordapp.net"],
  netflix: ["netflix.com", "nflxvideo.net", "nflxso.net", "nflximg.net", "fast.com"],
  disney: ["disneyplus.com", "disney-plus.net", "bamgrid.com", "dssott.com"],
  spotify: ["spotify.com", "scdn.co", "spoti.fi"],
  tiktok: ["tiktok.com", "tiktokv.com", "tiktokcdn.com", "musical.ly"],
  bilibili: ["bilibili.com", "b23.tv", "bilivideo.com", "hdslb.com"],
  steam: ["steampowered.com", "steamcommunity.com", "steamstatic.com", "steamcontent.com"],
  "category-ads-all": [
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "adnxs.com",
    "taboola.com",
    "outbrain.com",
  ],
  "category-ads": [
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "adnxs.com",
  ],
  cn: [
    "cn",
    "baidu.com",
    "qq.com",
    "wechat.com",
    "weixin.qq.com",
    "taobao.com",
    "tmall.com",
    "alipay.com",
    "aliyun.com",
    "alicdn.com",
    "jd.com",
    "163.com",
    "126.com",
    "netease.com",
    "weibo.com",
    "zhihu.com",
    "douyin.com",
    "bytedance.com",
    "toutiao.com",
    "meituan.com",
    "pinduoduo.com",
    "xiaomi.com",
    "mi.com",
    "huawei.com",
    "csdn.net",
    "dingtalk.com",
    "deepseek.com",
  ],
  "geolocation-cn": [
    "cn",
    "baidu.com",
    "qq.com",
    "wechat.com",
    "taobao.com",
    "tmall.com",
    "alipay.com",
    "aliyun.com",
    "jd.com",
    "163.com",
    "netease.com",
    "weibo.com",
    "zhihu.com",
    "douyin.com",
    "bilibili.com",
    "deepseek.com",
  ],
  "geolocation-!cn": [
    "google.com",
    "youtube.com",
    "github.com",
    "openai.com",
    "chatgpt.com",
    "claude.ai",
    "x.com",
    "twitter.com",
    "wikipedia.org",
    "reddit.com",
    "stackoverflow.com",
    "cloudflare.com",
    "medium.com",
    "docker.com",
    "npmjs.org",
    "pypi.org",
  ],
  gfw: [
    "google.com",
    "youtube.com",
    "github.com",
    "openai.com",
    "chatgpt.com",
    "claude.ai",
    "x.com",
    "twitter.com",
    "wikipedia.org",
    "reddit.com",
  ],
};

const RULE_SET_CIDR_HINTS: Record<string, readonly string[]> = {
  private: [
    "10.0.0.0/8",
    "127.0.0.0/8",
    "169.254.0.0/16",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "100.64.0.0/10",
    "224.0.0.0/4",
    "::1/128",
    "fc00::/7",
    "fe80::/10",
  ],
  "private-ip": [
    "10.0.0.0/8",
    "127.0.0.0/8",
    "169.254.0.0/16",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "100.64.0.0/10",
    "224.0.0.0/4",
    "::1/128",
    "fc00::/7",
    "fe80::/10",
  ],
  telegram: [
    "91.108.4.0/22",
    "91.108.8.0/22",
    "91.108.12.0/22",
    "91.108.16.0/22",
    "91.108.20.0/22",
    "91.108.56.0/22",
    "149.154.160.0/20",
    "2001:67c:4e8::/48",
    "2001:b28:f23d::/48",
    "2001:b28:f23f::/48",
  ],
  "telegram-ip": [
    "91.108.4.0/22",
    "91.108.8.0/22",
    "91.108.12.0/22",
    "91.108.16.0/22",
    "91.108.20.0/22",
    "91.108.56.0/22",
    "149.154.160.0/20",
    "2001:67c:4e8::/48",
    "2001:b28:f23d::/48",
    "2001:b28:f23f::/48",
  ],
  cn: [
    "114.114.114.0/24",
    "223.5.5.0/24",
    "223.6.6.0/24",
    "119.29.29.0/24",
    "180.76.76.0/24",
    "1.2.4.0/24",
    "101.6.6.0/24",
  ],
  "cn-ip": [
    "114.114.114.0/24",
    "223.5.5.0/24",
    "223.6.6.0/24",
    "119.29.29.0/24",
    "180.76.76.0/24",
    "1.2.4.0/24",
    "101.6.6.0/24",
  ],
};

function normalizePort(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
  return num;
}

export function parseIpv4(ip: string): number | null {
  const trimmed = ip.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function parseIpv6Hextets(group: string): number[] | null {
  if (group === "") return [];
  const rawParts = group.split(":");
  const hextets: number[] = [];
  for (let idx = 0; idx < rawParts.length; idx += 1) {
    const part = rawParts[idx]!;
    if (!part) return null;
    if (part.includes(".")) {
      if (idx !== rawParts.length - 1) return null;
      const ipv4 = parseIpv4(part);
      if (ipv4 === null) return null;
      hextets.push((ipv4 >>> 16) & 0xffff, ipv4 & 0xffff);
    } else {
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      hextets.push(Number.parseInt(part, 16));
    }
  }
  return hextets;
}

export function parseIpv6(ip: string): number[] | null {
  const trimmed = ip.trim().replace(/^\[/, "").replace(/\]$/, "");
  const withoutZone = trimmed.split("%")[0] ?? "";
  if (!withoutZone || !withoutZone.includes(":")) return null;

  const doubleColonParts = withoutZone.split("::");
  if (doubleColonParts.length > 2) return null;

  let fullHextets: number[];
  if (doubleColonParts.length === 2) {
    const left = parseIpv6Hextets(doubleColonParts[0]!);
    const right = parseIpv6Hextets(doubleColonParts[1]!);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    fullHextets = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const parts = parseIpv6Hextets(withoutZone);
    if (!parts || parts.length !== 8) return null;
    fullHextets = parts;
  }

  return fullHextets;
}

export function matchIpv4Cidr(ip: string, cidr: string): boolean {
  const ipNum = parseIpv4(ip);
  if (ipNum === null) return false;
  const [netRaw, prefixRaw] = cidr.trim().split("/");
  const netNum = netRaw ? parseIpv4(netRaw) : null;
  if (netNum === null) return false;
  const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

export function matchIpv4Suffix(ip: string, suffixCidr: string): boolean {
  const ipNum = parseIpv4(ip);
  if (ipNum === null) return false;
  const [netRaw, prefixRaw] = suffixCidr.trim().split("/");
  const netNum = netRaw ? parseIpv4(netRaw) : null;
  if (netNum === null) return false;
  const bits = prefixRaw === undefined ? 32 : Number(prefixRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : ((1 << bits) - 1) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

export function matchIpv6Cidr(ip: string, cidr: string): boolean {
  const ipParts = parseIpv6(ip);
  if (!ipParts) return false;
  const [netRaw, prefixRaw] = cidr.trim().split("/");
  const netParts = netRaw ? parseIpv6(netRaw) : null;
  if (!netParts) return false;
  const prefix = prefixRaw === undefined ? 128 : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
  if (prefix === 0) return true;
  const fullGroups = Math.floor(prefix / 16);
  for (let i = 0; i < fullGroups; i += 1) {
    if (ipParts[i] !== netParts[i]) return false;
  }
  const remBits = prefix % 16;
  if (remBits > 0) {
    const mask = (0xffff << (16 - remBits)) & 0xffff;
    if ((ipParts[fullGroups]! & mask) !== (netParts[fullGroups]! & mask)) return false;
  }
  return true;
}

export function matchIpv6Suffix(ip: string, suffixCidr: string): boolean {
  const ipParts = parseIpv6(ip);
  if (!ipParts) return false;
  const [netRaw, prefixRaw] = suffixCidr.trim().split("/");
  const netParts = netRaw ? parseIpv6(netRaw) : null;
  if (!netParts) return false;
  const bits = prefixRaw === undefined ? 128 : Number(prefixRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 128) return false;
  if (bits === 0) return true;
  const fullGroups = Math.floor(bits / 16);
  for (let i = 0; i < fullGroups; i += 1) {
    const idx = 7 - i;
    if (ipParts[idx] !== netParts[idx]) return false;
  }
  const remBits = bits % 16;
  if (remBits > 0) {
    const idx = 7 - fullGroups;
    const mask = (1 << remBits) - 1;
    if ((ipParts[idx]! & mask) !== (netParts[idx]! & mask)) return false;
  }
  return true;
}

function matchIpAnyCidr(ip: string, kind: "ipv4" | "ipv6", cidr: string): boolean {
  return kind === "ipv4" ? matchIpv4Cidr(ip, cidr) : matchIpv6Cidr(ip, cidr);
}

function matchDomainSuffix(host: string, suffix: string): boolean {
  const normalized = suffix.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  if (!normalized) return false;
  return host === normalized || host.endsWith(`.${normalized}`);
}

export function matchDstPort(port: number | null, spec: string): boolean {
  if (port === null) return false;
  const tokens = spec.split("/").map((item) => item.trim()).filter(Boolean);
  for (const token of tokens) {
    if (token.includes("-")) {
      const [startRaw, endRaw] = token.split("-");
      const start = normalizePort(startRaw);
      const end = normalizePort(endRaw);
      if (start !== null && end !== null && port >= Math.min(start, end) && port <= Math.max(start, end)) {
        return true;
      }
    } else {
      const exact = normalizePort(token);
      if (exact !== null && port === exact) return true;
    }
  }
  return false;
}

export function parseSimulationQuery(
  rawInput: string,
  options: SimulationOptions = {},
): ParsedSimulationQuery | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let extractedHost = "";
  let extractedPort: number | null = null;

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      extractedHost = parsed.hostname.replace(/^\[|\]$/g, "");
      extractedPort = normalizePort(parsed.port);
    } catch {
      return null;
    }
  } else {
    const bracketedIpv6Match = trimmed.match(/^\[([^\]]+)\](?::(\d+))?(?:[/?#].*)?$/);
    if (bracketedIpv6Match) {
      extractedHost = bracketedIpv6Match[1] ?? "";
      extractedPort = normalizePort(bracketedIpv6Match[2]);
    } else if (parseIpv6(trimmed) !== null) {
      extractedHost = trimmed;
    } else {
      const hostPortSegment = trimmed.split(/[/?#]/)[0] ?? "";
      const colonCount = (hostPortSegment.match(/:/g) ?? []).length;
      if (colonCount === 1) {
        const [hostPart, portPart] = hostPortSegment.split(":");
        extractedHost = hostPart ?? "";
        extractedPort = normalizePort(portPart);
      } else {
        extractedHost = hostPortSegment;
      }
    }
  }

  const cleanedHost = extractedHost.trim().replace(/\.+$/, "");
  if (!cleanedHost || /\s/.test(cleanedHost)) return null;

  const port = normalizePort(options.port) ?? extractedPort;
  const processName = options.processName?.trim() || null;

  if (parseIpv4(cleanedHost) !== null) {
    return { raw: trimmed, host: cleanedHost, kind: "ipv4", port, processName };
  }
  if (parseIpv6(cleanedHost) !== null) {
    return { raw: trimmed, host: cleanedHost.toLowerCase(), kind: "ipv6", port, processName };
  }
  return { raw: trimmed, host: cleanedHost.toLowerCase(), kind: "domain", port, processName };
}

function inferCanonicalRuleSetName(
  providerName: string,
  meta?: RuleProviderMeta,
): string {
  const url = meta?.url?.trim();
  if (url) {
    const match = url.match(/\/(?:geosite|geoip)\/([^/?#]+?)(?:\.(?:mrs|list|yaml|yml))?(?:[?#].*)?$/i);
    if (match?.[1]) {
      const rawName = decodeURIComponent(match[1]).toLowerCase();
      if (url.toLowerCase().includes("/geoip/") && !rawName.endsWith("-ip")) {
        return rawName;
      }
      return rawName;
    }
  }
  return providerName.trim().toLowerCase().replace(/^_+|_+$/g, "");
}

function resolveRuleSetBehavior(
  providerName: string,
  meta?: RuleProviderMeta,
): "domain" | "ipcidr" | "classical" | "unknown" {
  const behavior = meta?.behavior?.trim().toLowerCase();
  if (behavior === "domain" || behavior === "ipcidr" || behavior === "classical") {
    return behavior;
  }
  const url = meta?.url?.trim().toLowerCase() ?? "";
  if (url.includes("/geosite/")) return "domain";
  if (url.includes("/geoip/")) return "ipcidr";
  if (providerName.toLowerCase().endsWith("-ip") || providerName.toLowerCase().endsWith("_ip")) {
    return "ipcidr";
  }
  return "unknown";
}

function behaviorCanMatchQuery(
  behavior: "domain" | "ipcidr" | "classical" | "unknown",
  kind: SimulationQueryKind,
): boolean {
  if (behavior === "classical" || behavior === "unknown") return true;
  if (behavior === "domain") return kind === "domain";
  return kind === "ipv4" || kind === "ipv6";
}

function matchRuleSetHint(
  query: ParsedSimulationQuery,
  canonicalName: string,
  providerName: string,
  ruleSetType: "RULE-SET" | "GEOSITE" | "GEOIP",
  behavior: "domain" | "ipcidr" | "classical" | "unknown",
): string | null {
  const candidateKeys = Array.from(
    new Set(
      [canonicalName, providerName.trim().toLowerCase(), canonicalName.replace(/-ip$/, "")].filter(Boolean),
    ),
  );

  if (query.kind === "domain" && ruleSetType !== "GEOIP" && behavior !== "ipcidr") {
    for (const key of candidateKeys) {
      const domains = RULE_SET_DOMAIN_HINTS[key];
      if (!domains) continue;
      for (const suffix of domains) {
        if (matchDomainSuffix(query.host, suffix)) {
          return `规则集 ${providerName}（内置索引推断匹配 ${suffix}）`;
        }
      }
    }
  }

  if ((query.kind === "ipv4" || query.kind === "ipv6") && ruleSetType !== "GEOSITE" && behavior !== "domain") {
    for (const key of candidateKeys) {
      const cidrs = RULE_SET_CIDR_HINTS[key];
      if (!cidrs) continue;
      for (const cidr of cidrs) {
        if (matchIpAnyCidr(query.host, query.kind, cidr)) {
          return `IP 规则集 ${providerName}（内置索引推断匹配 ${cidr}）`;
        }
      }
    }
  }

  return null;
}

export function resolvePolicyChain(
  target: string,
  proxyGroups: ProxyGroup[] = [],
  proxies: Array<{ name?: string }> = [],
): PolicyChainStep[] {
  const trimmedTarget = target.trim();
  if (!trimmedTarget) return [];

  const groupMap = new Map<string, ProxyGroup>();
  for (const group of proxyGroups) {
    if (group && typeof group.name === "string" && group.name.trim()) {
      groupMap.set(group.name.trim(), group);
    }
  }
  const proxyNameSet = new Set(
    proxies
      .map((proxy) => (typeof proxy?.name === "string" ? proxy.name.trim() : ""))
      .filter(Boolean),
  );

  const steps: PolicyChainStep[] = [];
  const visited = new Set<string>();
  let current: string | null = trimmedTarget;

  while (current && steps.length < 8) {
    if (visited.has(current)) {
      steps.push({ name: current, kind: "unknown", description: "检测到循环引用" });
      break;
    }
    visited.add(current);

    if (BUILTIN_POLICY_DESCRIPTIONS[current]) {
      steps.push({
        name: current,
        kind: "builtin",
        description: BUILTIN_POLICY_DESCRIPTIONS[current],
      });
      break;
    }

    const group = groupMap.get(current);
    if (group) {
      const members = Array.isArray(group.proxies)
        ? group.proxies.map((item) => String(item).trim()).filter(Boolean)
        : [];
      const firstMember = members[0] ?? null;
      const description =
        members.length === 0
          ? "该策略组当前无成员"
          : group.type === "select"
            ? `手动选择（默认首位：${firstMember}）`
            : group.type === "fallback"
              ? `故障转移（优先：${firstMember}）`
              : group.type === "url-test"
                ? `自动测速选择（共 ${members.length} 项）`
                : group.type === "load-balance"
                  ? `负载均衡（共 ${members.length} 项）`
                  : `${group.type} 策略组`;

      steps.push({
        name: current,
        kind: "group",
        groupType: group.type,
        memberCount: members.length,
        previewMembers: members.slice(0, 6),
        description,
      });

      if (
        firstMember &&
        (group.type === "select" || group.type === "fallback") &&
        (groupMap.has(firstMember) || Boolean(BUILTIN_POLICY_DESCRIPTIONS[firstMember]))
      ) {
        current = firstMember;
        continue;
      }
      break;
    }

    if (proxyNameSet.has(current)) {
      steps.push({ name: current, kind: "proxy", description: "指定代理节点" });
      break;
    }

    steps.push({ name: current, kind: "unknown", description: "未在当前配置中找到对应策略组或节点" });
    break;
  }

  return steps;
}

export function simulateRouting(
  configInput: SimulationConfigInput,
  rawInput: string,
  options: SimulationOptions = {},
): RuleSimulationResult {
  const rules = Array.isArray(configInput.rules) ? configInput.rules : [];
  const proxyGroups = Array.isArray(configInput["proxy-groups"]) ? configInput["proxy-groups"] : [];
  const proxies = Array.isArray(configInput.proxies) ? configInput.proxies : [];
  const ruleProviders = configInput["rule-providers"] ?? {};
  const ruleSetCount = Object.keys(ruleProviders).length;

  const query = parseSimulationQuery(rawInput, options);
  if (!query) {
    return {
      query: null,
      matchKind: "none",
      matchedRuleIndex: null,
      matchedRule: null,
      matchedRuleType: null,
      target: null,
      hintReason: null,
      policyChain: [],
      precedingRuleSets: [],
      totalRules: rules.length,
      ruleSetCount,
      proxyGroupCount: proxyGroups.length,
    };
  }

  const precedingRuleSets: PrecedingRuleSetInfo[] = [];

  for (let i = 0; i < rules.length; i += 1) {
    const rawRule = rules[i];
    if (typeof rawRule !== "string") continue;
    const rule = rawRule.trim();
    if (!rule || rule.startsWith("#")) continue;

    const parts = rule.split(",").map((segment) => segment.trim());
    const ruleType = (parts[0] ?? "").toUpperCase();
    const ruleIndex = i + 1;

    if (ruleType === "MATCH") {
      const target = parts[1] ?? "";
      return {
        query,
        matchKind: "fallback",
        matchedRuleIndex: ruleIndex,
        matchedRule: rule,
        matchedRuleType: ruleType,
        target,
        hintReason: null,
        policyChain: resolvePolicyChain(target, proxyGroups, proxies),
        precedingRuleSets,
        totalRules: rules.length,
        ruleSetCount,
        proxyGroupCount: proxyGroups.length,
      };
    }

    if (parts.length < 3) continue;
    const value = parts[1] ?? "";
    const target = parts[2] ?? "";

    if (ruleType === "DOMAIN" && query.kind === "domain") {
      if (query.host === value.toLowerCase().replace(/\.+$/, "")) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "DOMAIN-SUFFIX" && query.kind === "domain") {
      if (matchDomainSuffix(query.host, value)) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "DOMAIN-KEYWORD" && query.kind === "domain") {
      const keyword = value.toLowerCase();
      if (keyword && query.host.includes(keyword)) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "DOMAIN-REGEX" && query.kind === "domain") {
      if (value && value.length <= 256) {
        try {
          if (new RegExp(value, "i").test(query.host)) {
            return {
              query,
              matchKind: "exact",
              matchedRuleIndex: ruleIndex,
              matchedRule: rule,
              matchedRuleType: ruleType,
              target,
              hintReason: null,
              policyChain: resolvePolicyChain(target, proxyGroups, proxies),
              precedingRuleSets,
              totalRules: rules.length,
              ruleSetCount,
              proxyGroupCount: proxyGroups.length,
            };
          }
        } catch {
          // Ignore invalid user regex during simulation.
        }
      }
      continue;
    }

    if (ruleType === "IP-CIDR" && query.kind === "ipv4") {
      if (matchIpv4Cidr(query.host, value)) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "IP-CIDR6" && query.kind === "ipv6") {
      if (matchIpv6Cidr(query.host, value)) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "IP-SUFFIX" && (query.kind === "ipv4" || query.kind === "ipv6")) {
      const matched =
        query.kind === "ipv4"
          ? matchIpv4Suffix(query.host, value)
          : matchIpv6Suffix(query.host, value);
      if (matched) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "DST-PORT") {
      if (matchDstPort(query.port, value)) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "PROCESS-NAME" && query.processName) {
      if (query.processName.toLowerCase() === value.toLowerCase()) {
        return {
          query,
          matchKind: "exact",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason: null,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }
      continue;
    }

    if (ruleType === "RULE-SET" || ruleType === "GEOSITE" || ruleType === "GEOIP") {
      const meta = ruleType === "RULE-SET" ? ruleProviders[value] : undefined;
      const behavior =
        ruleType === "GEOSITE"
          ? "domain"
          : ruleType === "GEOIP"
            ? "ipcidr"
            : resolveRuleSetBehavior(value, meta);
      const canonicalName =
        ruleType === "RULE-SET" ? inferCanonicalRuleSetName(value, meta) : value.toLowerCase();

      const hintReason = matchRuleSetHint(query, canonicalName, value, ruleType, behavior);
      if (hintReason) {
        return {
          query,
          matchKind: "ruleset-hint",
          matchedRuleIndex: ruleIndex,
          matchedRule: rule,
          matchedRuleType: ruleType,
          target,
          hintReason,
          policyChain: resolvePolicyChain(target, proxyGroups, proxies),
          precedingRuleSets,
          totalRules: rules.length,
          ruleSetCount,
          proxyGroupCount: proxyGroups.length,
        };
      }

      if (behaviorCanMatchQuery(behavior, query.kind)) {
        precedingRuleSets.push({
          ruleIndex,
          rule,
          providerName: value,
          canonicalName,
          target,
          behavior,
        });
      }
    }
  }

  return {
    query,
    matchKind: "none",
    matchedRuleIndex: null,
    matchedRule: null,
    matchedRuleType: null,
    target: null,
    hintReason: null,
    policyChain: [],
    precedingRuleSets,
    totalRules: rules.length,
    ruleSetCount,
    proxyGroupCount: proxyGroups.length,
  };
}

export function parseClashConfigForSimulation(yamlText: string): SimulationConfigInput | null {
  if (!yamlText || !yamlText.trim()) return null;
  try {
    const parsed = loadMihomoYaml(yamlText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Partial<ClashConfig> & Record<string, unknown>;
    return {
      rules: Array.isArray(record.rules)
        ? record.rules.filter((item): item is string => typeof item === "string")
        : [],
      "proxy-groups": Array.isArray(record["proxy-groups"])
        ? (record["proxy-groups"] as ProxyGroup[])
        : [],
      proxies: Array.isArray(record.proxies)
        ? (record.proxies as Array<{ name?: string }>)
        : [],
      "rule-providers":
        record["rule-providers"] &&
        typeof record["rule-providers"] === "object" &&
        !Array.isArray(record["rule-providers"])
          ? (record["rule-providers"] as Record<string, RuleProviderMeta>)
          : {},
    };
  } catch {
    return null;
  }
}

export function simulateRoutingFromYaml(
  yamlText: string,
  rawInput: string,
  options: SimulationOptions = {},
): RuleSimulationResult | null {
  const parsedConfig = parseClashConfigForSimulation(yamlText);
  if (!parsedConfig) return null;
  return simulateRouting(parsedConfig, rawInput, options);
}
