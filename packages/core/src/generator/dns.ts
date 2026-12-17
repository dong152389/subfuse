/**
 * DNS 配置生成器
 */

import type { DNSConfig } from "@subfuse/core/types/config";

export const DEFAULT_DNS_CONFIG: DNSConfig = {
  enable: true,
  "cache-algorithm": "arc",
  "prefer-h3": false,
  listen: "127.0.0.1:5335",
  "use-system-hosts": false,
  "enhanced-mode": "fake-ip",
  "fake-ip-range": "198.18.0.1/16",
  "default-nameserver": [
    "223.5.5.5",
    "119.29.29.29",
  ],
  "proxy-server-nameserver": [
    "https://223.5.5.5/dns-query",
    "https://doh.pub/dns-query",
  ],
  nameserver: [
    "https://223.5.5.5/dns-query",
    "https://doh.pub/dns-query",
  ],
  fallback: [
    "https://1.1.1.1/dns-query",
    "https://8.8.8.8/dns-query",
    "https://dns.quad9.net/dns-query",
    "tls://8.8.4.4:853",
    "tls://1.0.0.1:853",
  ],
  "fallback-filter": {
    geoip: true,
    "geoip-code": "CN",
    ipcidr: ["240.0.0.0/4", "0.0.0.0/32", "127.0.0.1/32"],
    domain: [
      "+.google.com",
      "+.googleapis.com",
      "+.gvt1.com",
      "+.youtube.com",
      "+.facebook.com",
      "+.x.com",
      "+.twitter.com",
      "+.github.com",
      "+.openai.com",
      "+.anthropic.com",
    ],
  },
  "fake-ip-filter": [
    "*.lan",
    "*.local",
    "*.arpa",
    "stun.*.*",
    "stun.*.*.*",
    "+.stun.*.*",
    "+.stun.*.*.*",
    "*.ntp.org.cn",
    "*.openwrt.pool.ntp.org",
    "pool.ntp.org",
    "ntp.ubuntu.com",
    "ntp.*.com",
    "time.*.com",
    "time.*.gov",
    "time.*.edu.cn",
    "time.*.apple.com",
    "*.msftconnecttest.com",
    "*.msftncsi.com",
    "localhost.ptlogin2.qq.com",
    "localhost.sec.qq.com",
    "*.srv.nintendo.net",
    "*.stun.playstation.net",
    "xbox.*.microsoft.com",
    "xnotify.xboxlive.com",
    "*.ipv6.microsoft.com",
    "*.*.xboxlive.com",
    "music.163.com",
    "*.music.163.com",
    "*.126.net",
    "y.qq.com",
    "*.y.qq.com",
    "*.music.tc.qq.com",
    "*.qqmusic.qq.com",
    "songsearch.kugou.com",
    "trackercdn.kugou.com",
    "*.kuwo.cn",
    "*.music.migu.cn",
    "music.migu.cn",
    "speedtest.cros.wr.pvp.net",
  ],
};

function escapeDnsYamlString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
}

function shouldQuoteDnsYamlString(value: string): boolean {
  if (value === "" || value.trim() !== value) return true;
  if (/[+":,\[\]{}#&*!|>'%@`?\n\r\t]/.test(value) || value.includes(" ")) return true;
  if (/^[-?]/.test(value)) return true;
  const lower = value.toLowerCase();
  if (
    lower === "null" ||
    lower === "~" ||
    lower === "true" ||
    lower === "false" ||
    lower === "yes" ||
    lower === "no" ||
    lower === "on" ||
    lower === "off"
  ) {
    return true;
  }
  if (/^[+-]?(?:\d+|\d*\.\d+|\d+\.\d*)(?:[eE][+-]?\d+)?$/.test(value)) return true;
  return false;
}

function formatDnsInlineYaml(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    return shouldQuoteDnsYamlString(value)
      ? `"${escapeDnsYamlString(value)}"`
      : value;
  }
  if (Array.isArray(value)) {
    return `[${value.map(formatDnsInlineYaml).join(", ")}]`;
  }
  if (typeof value === "object") {
    const pairs = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .map(([entryKey, entryValue]) => `${formatDnsInlineYaml(entryKey)}: ${formatDnsInlineYaml(entryValue)}`);
    return `{${pairs.join(", ")}}`;
  }
  return String(value);
}

/**
 * 将 DNSConfig 格式化为 `dns:` YAML 块，确保默认值示例与运行时默认配置同源。
 */
export function formatDnsConfigYaml(dns: DNSConfig): string {
  const lines = ["dns:"];
  for (const [key, value] of Object.entries(dns as Record<string, unknown>)) {
    if (value === undefined) continue;
    lines.push(`  ${formatDnsInlineYaml(key)}: ${formatDnsInlineYaml(value)}`);
  }
  return lines.join("\n");
}
