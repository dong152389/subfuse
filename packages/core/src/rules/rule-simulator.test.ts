import { describe, expect, it } from "vitest";
import {
  matchDstPort,
  matchIpv4Cidr,
  matchIpv4Suffix,
  matchIpv6Cidr,
  matchIpv6Suffix,
  parseSimulationQuery,
  simulateRouting,
  simulateRoutingFromYaml,
} from "./rule-simulator";

describe("rule-simulator", () => {
  it("parses domains, URLs, ports, IPv4, and IPv6 queries accurately", () => {
    expect(parseSimulationQuery("  https://Api.OpenAI.com:8443/v1/chat  ")).toEqual({
      raw: "https://Api.OpenAI.com:8443/v1/chat",
      host: "api.openai.com",
      kind: "domain",
      port: 8443,
      processName: null,
    });
    expect(parseSimulationQuery("muse.ai.")).toEqual({
      raw: "muse.ai.",
      host: "muse.ai",
      kind: "domain",
      port: null,
      processName: null,
    });
    expect(parseSimulationQuery("192.168.1.10:8080")).toEqual({
      raw: "192.168.1.10:8080",
      host: "192.168.1.10",
      kind: "ipv4",
      port: 8080,
      processName: null,
    });
    expect(parseSimulationQuery("[2001:4860:4860::8888]:443")).toEqual({
      raw: "[2001:4860:4860::8888]:443",
      host: "2001:4860:4860::8888",
      kind: "ipv6",
      port: 443,
      processName: null,
    });
    expect(parseSimulationQuery("fe80::1", { port: "53", processName: "curl" })).toEqual({
      raw: "fe80::1",
      host: "fe80::1",
      kind: "ipv6",
      port: 53,
      processName: "curl",
    });
    expect(parseSimulationQuery("   ")).toBeNull();
  });

  it("evaluates CIDR, IP suffix, and port specs accurately", () => {
    expect(matchIpv4Cidr("192.168.1.42", "192.168.0.0/16")).toBe(true);
    expect(matchIpv4Cidr("10.0.0.1", "192.168.0.0/16")).toBe(false);
    expect(matchIpv4Suffix("192.168.10.1", "0.0.0.1/8")).toBe(true);
    expect(matchIpv4Suffix("192.168.10.2", "0.0.0.1/8")).toBe(false);

    expect(matchIpv6Cidr("2001:67c:4e8:1234::1", "2001:67c:4e8::/48")).toBe(true);
    expect(matchIpv6Cidr("2001:4860:4860::8888", "2001:67c:4e8::/48")).toBe(false);
    expect(matchIpv6Suffix("fe80::abcd", "::abcd/16")).toBe(true);

    expect(matchDstPort(443, "80/443/8000-9000")).toBe(true);
    expect(matchDstPort(8500, "80/443/8000-9000")).toBe(true);
    expect(matchDstPort(22, "80/443/8000-9000")).toBe(false);
  });

  it("respects top-to-bottom rule priority and supports all inline rule types cleanly", () => {
    const config = {
      rules: [
        "DOMAIN,exact.example.com,REJECT",
        "DOMAIN-SUFFIX,example.com,🎯 自定义分组",
        "DOMAIN-KEYWORD,internal-corp,DIRECT",
        "DOMAIN-REGEX,^cdn[0-9]+\\.media\\.net$,🚀 节点选择",
        "DOMAIN-REGEX,[invalid-regex,REJECT",
        "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve",
        "IP-CIDR6,fc00::/7,DIRECT,no-resolve",
        "IP-SUFFIX,0.0.0.53/8,DIRECT",
        "DST-PORT,8443,🚀 节点选择",
        "PROCESS-NAME,curl,DIRECT",
        "MATCH,🐟 漏网之鱼",
      ],
      "proxy-groups": [
        { name: "🎯 自定义分组", type: "select" as const, proxies: ["🚀 节点选择"] },
        { name: "🚀 节点选择", type: "select" as const, proxies: ["⚡ 自动选择", "HK-01"] },
        { name: "⚡ 自动选择", type: "url-test" as const, proxies: ["HK-01", "JP-01"] },
        { name: "🐟 漏网之鱼", type: "select" as const, proxies: ["DIRECT"] },
      ],
    };

    const exact = simulateRouting(config, "exact.example.com");
    expect(exact.matchKind).toBe("exact");
    expect(exact.matchedRuleIndex).toBe(1);
    expect(exact.target).toBe("REJECT");

    const suffixWithChain = simulateRouting(config, "sub.example.com");
    expect(suffixWithChain.matchKind).toBe("exact");
    expect(suffixWithChain.matchedRuleIndex).toBe(2);
    expect(suffixWithChain.policyChain.map((s) => s.name)).toEqual([
      "🎯 自定义分组",
      "🚀 节点选择",
      "⚡ 自动选择",
    ]);

    expect(simulateRouting(config, "portal.internal-corp.org").matchedRuleType).toBe("DOMAIN-KEYWORD");
    expect(simulateRouting(config, "cdn12.media.net").matchedRuleType).toBe("DOMAIN-REGEX");
    expect(simulateRouting(config, "10.20.30.40").target).toBe("DIRECT");
    expect(simulateRouting(config, "fd12::1").matchedRuleType).toBe("IP-CIDR6");
    expect(simulateRouting(config, "1.2.3.53").matchedRuleType).toBe("IP-SUFFIX");
    expect(simulateRouting(config, "unknown.example.org:8443").matchedRuleType).toBe("DST-PORT");
    expect(simulateRouting(config, "unknown.example.org", { processName: "curl" }).matchedRuleType).toBe(
      "PROCESS-NAME",
    );
    expect(simulateRouting(config, "unmatched.test").matchKind).toBe("fallback");
  });

  it("matches curated rule-set hints (including muse.ai in meta) and reports preceding remote rule-sets", () => {
    const config = {
      "rule-providers": {
        "custom-unknown": {
          behavior: "domain",
          url: "https://example.com/custom-unknown.mrs",
        },
        meta: {
          behavior: "domain",
          url: "https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/meta.mrs",
        },
        "private-ip": {
          behavior: "ipcidr",
          url: "https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geoip/private.mrs",
        },
      },
      rules: [
        "RULE-SET,custom-unknown,🎯 未知集",
        "RULE-SET,meta,🤖 AI 平台",
        "RULE-SET,private-ip,DIRECT,no-resolve",
        "MATCH,🐟 漏网之鱼",
      ],
      "proxy-groups": [
        { name: "🤖 AI 平台", type: "select" as const, proxies: ["US-01"] },
        { name: "🐟 漏网之鱼", type: "select" as const, proxies: ["DIRECT"] },
      ],
    };

    const museResult = simulateRouting(config, "https://muse.ai/create");
    expect(museResult.matchKind).toBe("ruleset-hint");
    expect(museResult.target).toBe("🤖 AI 平台");
    expect(museResult.matchedRuleIndex).toBe(2);
    expect(museResult.precedingRuleSets.map((item) => item.providerName)).toEqual(["custom-unknown"]);

    const privateResult = simulateRouting(config, "192.168.1.1");
    expect(privateResult.matchKind).toBe("ruleset-hint");
    expect(privateResult.target).toBe("DIRECT");
    expect(privateResult.precedingRuleSets).toEqual([]);

    const fallbackUnknown = simulateRouting(config, "obscure-site.example.org");
    expect(fallbackUnknown.matchKind).toBe("fallback");
    expect(fallbackUnknown.precedingRuleSets.map((item) => item.providerName)).toEqual([
      "custom-unknown",
      "meta",
    ]);
  });

  it("handles YAML parsing safely and resolves cycle-safe policy chains", () => {
    const yaml = `
proxy-groups:
  - name: LoopA
    type: select
    proxies: [LoopB]
  - name: LoopB
    type: select
    proxies: [LoopA]
rules:
  - DOMAIN,loop.test,LoopA
  - MATCH,DIRECT
`;
    const result = simulateRoutingFromYaml(yaml, "loop.test");
    expect(result?.matchKind).toBe("exact");
    expect(result?.policyChain.map((step) => step.name)).toEqual(["LoopA", "LoopB", "LoopA"]);
    expect(result?.policyChain[2]?.description).toBe("检测到循环引用");
    expect(simulateRoutingFromYaml(":::bad_yaml", "loop.test")).toBeNull();
  });
});
