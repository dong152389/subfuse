import { DEFAULT_DNS_CONFIG, formatDnsConfigYaml } from "@subfuse/core/generator/dns";
import { DEFAULT_RULE_PROVIDER_BASE_URL } from "@subfuse/core/rules/metadata";
import { TEMPLATES } from "@subfuse/core/templates";
import { SUBFUSE_TEMPLATE_CONFIG_SCHEMA } from "@subfuse/core/templates/config-template";
import type { ClashConfig, TemplateType, UserConfig } from "@subfuse/core/types/config";
import type { SubFuseTemplateConfig } from "@subfuse/core/types/template-config";

export const DEFAULT_SUBFUSE_CONFIG = {
  autoSelectStrategy: "url-test",
  testUrl: "https://www.gstatic.com/generate_204",
  testInterval: 300,
  sharedHealthChecks: false,
  ruleProviderBaseUrl: DEFAULT_RULE_PROVIDER_BASE_URL,
  customRules: [],
  ruleOrder: [],
  cnIpNoResolve: true,
  experimentalCnUseCnRuleSet: true,
  dnsYaml: "",
  mixedPort: 7897,
  allowLan: true,
} as const satisfies Omit<UserConfig, "enabledGroups" | "enabledRules">;

export function buildDefaultUserConfig(template: TemplateType): UserConfig {
  const templateConfig = TEMPLATES[template];
  return {
    enabledGroups: templateConfig.groups,
    enabledRules: templateConfig.rules,
    autoSelectStrategy: DEFAULT_SUBFUSE_CONFIG.autoSelectStrategy,
    testUrl: DEFAULT_SUBFUSE_CONFIG.testUrl,
    testInterval: DEFAULT_SUBFUSE_CONFIG.testInterval,
    sharedHealthChecks: DEFAULT_SUBFUSE_CONFIG.sharedHealthChecks,
    ruleProviderBaseUrl: DEFAULT_SUBFUSE_CONFIG.ruleProviderBaseUrl,
    customRules: [...DEFAULT_SUBFUSE_CONFIG.customRules],
    ruleOrder: [...DEFAULT_SUBFUSE_CONFIG.ruleOrder],
    cnIpNoResolve: DEFAULT_SUBFUSE_CONFIG.cnIpNoResolve,
    experimentalCnUseCnRuleSet: DEFAULT_SUBFUSE_CONFIG.experimentalCnUseCnRuleSet,
    dnsYaml: DEFAULT_SUBFUSE_CONFIG.dnsYaml,
    mixedPort: DEFAULT_SUBFUSE_CONFIG.mixedPort,
    allowLan: DEFAULT_SUBFUSE_CONFIG.allowLan,
  };
}

export function buildDefaultBaseConfigPatch(options: {
  mixedPort?: number;
  allowLan?: boolean;
} = {}): ClashConfig {
  return {
    "mixed-port": options.mixedPort ?? DEFAULT_SUBFUSE_CONFIG.mixedPort,
    "allow-lan": options.allowLan ?? DEFAULT_SUBFUSE_CONFIG.allowLan,
    mode: "rule",
    "log-level": "info",
    "unified-delay": true,
    "tcp-concurrent": true,
    "find-process-mode": "strict",
    dns: DEFAULT_DNS_CONFIG,
    profile: {
      "store-selected": true,
      "store-fake-ip": false,
    },
    sniffer: {
      enable: true,
      "parse-pure-ip": true,
      sniff: {
        TLS: { ports: [443, 8443] },
        HTTP: { ports: [80, "8080-8880"], "override-destination": true },
        QUIC: { ports: [443, 8443] },
      },
    },
    "geodata-mode": true,
    "geo-auto-update": true,
    "geodata-loader": "standard",
    "geo-update-interval": 24,
    "geox-url": {
      geoip: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat",
      geosite: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat",
      mmdb: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/country.mmdb",
      asn: "https://github.com/xishang0128/geoip/releases/download/latest/GeoLite2-ASN.mmdb",
    },
  };
}

export function buildDefaultSubFuseTemplateConfig(type: TemplateType): SubFuseTemplateConfig {
  const template = TEMPLATES[type];
  return {
    schema: SUBFUSE_TEMPLATE_CONFIG_SCHEMA,
    template: type,
    enabledProxyGroups: template.groups,
    hiddenProxyGroups: [],
    customProxyGroups: [],
    proxyGroupAdvanced: {},
    proxyGroupAdvancedModeEnabled: false,
    customRuleSets: [],
    builtinRuleEdits: {},
    customRules: [],
    ruleOrder: [],
    cnIpNoResolve: DEFAULT_SUBFUSE_CONFIG.cnIpNoResolve,
    experimentalCnUseCnRuleSet: DEFAULT_SUBFUSE_CONFIG.experimentalCnUseCnRuleSet,
    dialerProxyGroups: [],
    proxyGroupNameOverrides: {},
    dnsYaml: DEFAULT_SUBFUSE_CONFIG.dnsYaml,
    mixedPort: DEFAULT_SUBFUSE_CONFIG.mixedPort,
    allowLan: DEFAULT_SUBFUSE_CONFIG.allowLan,
    testUrl: DEFAULT_SUBFUSE_CONFIG.testUrl,
    testInterval: DEFAULT_SUBFUSE_CONFIG.testInterval,
    ruleProviderBaseUrl: DEFAULT_SUBFUSE_CONFIG.ruleProviderBaseUrl,
    sharedHealthChecks: DEFAULT_SUBFUSE_CONFIG.sharedHealthChecks,
  };
}

export const DEFAULT_BASE_CONFIG_YAML = `# 基础配置
mixed-port: ${DEFAULT_SUBFUSE_CONFIG.mixedPort}
allow-lan: ${DEFAULT_SUBFUSE_CONFIG.allowLan}
mode: rule
log-level: info
unified-delay: true
tcp-concurrent: true
find-process-mode: strict

# DNS 配置
${formatDnsConfigYaml(DEFAULT_DNS_CONFIG)}
  # nameserver-policy 示例（full）
  # nameserver-policy:
  #   "rule-set:company": ["172.16.0.53", "172.16.0.54"]
  #   "geosite:cn": ["223.5.5.5", "119.29.29.29"]
  #   "+.home.arpa": ["192.168.1.1"]
  #   "+.example.com": ["https://dns.quad9.net/dns-query", "tls://1.1.1.1:853"]

# 配置文件管理
profile:
  store-selected: true
  store-fake-ip: false

# 域名/流量嗅探
sniffer:
  enable: true
  parse-pure-ip: true
  sniff:
    TLS: {ports: [443, 8443]}
    HTTP: {ports: [80, 8080-8880], override-destination: true}
    QUIC: {ports: [443, 8443]}`;
