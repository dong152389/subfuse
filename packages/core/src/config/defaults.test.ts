import { describe, expect, it } from "vitest";
import { loadMihomoYaml } from "../config/yaml-schema";
import { DEFAULT_DNS_CONFIG, formatDnsConfigYaml } from "../generator/dns";
import {
  DEFAULT_GEOIP_ASN_URL,
  DEFAULT_RULE_PROVIDER_BASE_URL,
  RULE_PROVIDER_MIRRORS,
  buildGeoxUrlConfig,
  isValidRuleProviderBaseUrl,
  matchRuleProviderMirror,
  normalizeRuleProviderBaseUrl,
} from "../rules/metadata";
import { SUBFUSE_TEMPLATE_CONFIG_SCHEMA } from "../templates/config-template";
import {
  DEFAULT_BASE_CONFIG_YAML,
  DEFAULT_SUBFUSE_CONFIG,
  buildDefaultBaseConfigPatch,
  buildDefaultSubFuseTemplateConfig,
  buildDefaultUserConfig,
} from "./defaults";

describe("default config builders", () => {
  it("builds user config from the requested template and default runtime knobs", () => {
    const config = buildDefaultUserConfig("minimal");

    expect(config).toMatchObject({
      autoSelectStrategy: "url-test",
      testUrl: DEFAULT_SUBFUSE_CONFIG.testUrl,
      testInterval: DEFAULT_SUBFUSE_CONFIG.testInterval,
      ruleProviderBaseUrl: DEFAULT_SUBFUSE_CONFIG.ruleProviderBaseUrl,
      cnIpNoResolve: true,
      experimentalCnUseCnRuleSet: true,
      dnsYaml: "",
      mixedPort: 7897,
      allowLan: true,
    });
    expect(config.enabledGroups).toContain("select");
    expect(config.enabledRules).toEqual(config.enabledGroups);
    expect(config.customRules).not.toBe(DEFAULT_SUBFUSE_CONFIG.customRules);
    expect(config.ruleOrder).not.toBe(DEFAULT_SUBFUSE_CONFIG.ruleOrder);
  });

  it("builds the base Clash patch with optional overrides", () => {
    const patch = buildDefaultBaseConfigPatch({
      mixedPort: 12345,
      allowLan: false,
    });

    expect(patch).toMatchObject({
      "mixed-port": 12345,
      "allow-lan": false,
      mode: "rule",
      "log-level": "info",
      profile: {
        "store-selected": true,
        "store-fake-ip": false,
      },
      sniffer: {
        enable: true,
        "parse-pure-ip": true,
      },
    });
    expect(patch.dns?.enable).toBe(true);
    expect(patch["geox-url"]?.geoip).toContain("MetaCubeX");

    const defaultPatch = buildDefaultBaseConfigPatch();
    expect(defaultPatch).toMatchObject({
      "mixed-port": DEFAULT_SUBFUSE_CONFIG.mixedPort,
      "allow-lan": DEFAULT_SUBFUSE_CONFIG.allowLan,
    });
  });

  it("builds the full SubFuse template config with empty user customization fields", () => {
    const config = buildDefaultSubFuseTemplateConfig("full");

    expect(config).toMatchObject({
      schema: SUBFUSE_TEMPLATE_CONFIG_SCHEMA,
      template: "full",
      hiddenProxyGroups: [],
      customProxyGroups: [],
      proxyGroupAdvanced: {},
      proxyGroupAdvancedModeEnabled: false,
      customRuleSets: [],
      builtinRuleEdits: {},
      customRules: [],
      ruleOrder: [],
      dialerProxyGroups: [],
      proxyGroupNameOverrides: {},
      mixedPort: DEFAULT_SUBFUSE_CONFIG.mixedPort,
      allowLan: DEFAULT_SUBFUSE_CONFIG.allowLan,
      testUrl: DEFAULT_SUBFUSE_CONFIG.testUrl,
      testInterval: DEFAULT_SUBFUSE_CONFIG.testInterval,
      ruleProviderBaseUrl: DEFAULT_SUBFUSE_CONFIG.ruleProviderBaseUrl,
    });
    expect(config.enabledProxyGroups.length).toBeGreaterThan(0);
  });

  it("keeps the default YAML example aligned with important base defaults", () => {
    expect(DEFAULT_BASE_CONFIG_YAML).toContain(`mixed-port: ${DEFAULT_SUBFUSE_CONFIG.mixedPort}`);
    expect(DEFAULT_BASE_CONFIG_YAML).toContain(`allow-lan: ${DEFAULT_SUBFUSE_CONFIG.allowLan}`);
    expect(DEFAULT_BASE_CONFIG_YAML).toContain("sniffer:");
    expect(DEFAULT_BASE_CONFIG_YAML).toContain("QUIC: {ports: [443, 8443]}");
    expect(DEFAULT_BASE_CONFIG_YAML).toContain("geodata-mode: true");
    expect(DEFAULT_BASE_CONFIG_YAML).not.toContain("geox-url:");

    const parsed = loadMihomoYaml(DEFAULT_BASE_CONFIG_YAML) as { dns?: unknown };
    expect(parsed.dns).toEqual(DEFAULT_DNS_CONFIG);
    expect(loadMihomoYaml(formatDnsConfigYaml(DEFAULT_DNS_CONFIG))).toEqual({ dns: DEFAULT_DNS_CONFIG });

    expect(DEFAULT_DNS_CONFIG.nameserver).toEqual([
      "https://223.5.5.5/dns-query",
      "https://doh.pub/dns-query",
    ]);
    expect(DEFAULT_DNS_CONFIG["proxy-server-nameserver"]).toEqual([
      "https://223.5.5.5/dns-query",
      "https://doh.pub/dns-query",
    ]);
    expect(DEFAULT_DNS_CONFIG.fallback).not.toContain("https://dns.alidns.com/dns-query");
    expect(DEFAULT_DNS_CONFIG.fallback).not.toContain("https://doh.pub/dns-query");
    expect(DEFAULT_DNS_CONFIG["fake-ip-filter"]).not.toContain("*.xiami.com");
  });

  it("provides valid, normalized rule-provider mirror presets and URL helpers", () => {
    const ids = new Set(RULE_PROVIDER_MIRRORS.map((mirror) => mirror.id));
    expect(ids.size).toBe(RULE_PROVIDER_MIRRORS.length);
    for (const mirror of RULE_PROVIDER_MIRRORS) {
      expect(mirror.baseUrl).toMatch(/^https:\/\//);
      expect(mirror.baseUrl.endsWith("/")).toBe(false);
      expect(isValidRuleProviderBaseUrl(mirror.baseUrl)).toBe(true);
    }

    expect(RULE_PROVIDER_MIRRORS[0]?.baseUrl).toBe(DEFAULT_RULE_PROVIDER_BASE_URL);
    expect(matchRuleProviderMirror("https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/")?.id).toBe(
      "jsdelivr-cdn",
    );
    expect(matchRuleProviderMirror("https://custom.example.com/rules")).toBeNull();
    expect(normalizeRuleProviderBaseUrl(" https://rules.example.com/geo/// ")).toBe("https://rules.example.com/geo");
    expect(normalizeRuleProviderBaseUrl("ftp://invalid.example.com")).toBe(DEFAULT_RULE_PROVIDER_BASE_URL);
    expect(isValidRuleProviderBaseUrl("https://user:pass@example.com/geo")).toBe(false);

    expect(buildGeoxUrlConfig(RULE_PROVIDER_MIRRORS[0]!.baseUrl)).toEqual({
      geoip: "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geoip.dat",
      geosite: "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geosite.dat",
      mmdb: "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/country.mmdb",
      asn: DEFAULT_GEOIP_ASN_URL,
    });
    expect(buildGeoxUrlConfig("https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo")).toMatchObject({
      geoip: "https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat",
      geosite: "https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat",
      mmdb: "https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/country.mmdb",
    });
    expect(buildGeoxUrlConfig("https://ghfast.top/https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo")).toEqual({
      geoip: "https://ghfast.top/https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geoip.dat",
      geosite: "https://ghfast.top/https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geosite.dat",
      mmdb: "https://ghfast.top/https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/country.mmdb",
      asn: `https://ghfast.top/${DEFAULT_GEOIP_ASN_URL}`,
    });
    expect(
      buildDefaultBaseConfigPatch({
        ruleProviderBaseUrl: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo",
      })["geox-url"]?.geoip,
    ).toBe("https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat");
  });
});
