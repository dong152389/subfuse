import { describe, expect, it } from "vitest";
import { PROXY_GROUP_MODULES } from "./generator/proxy-group-modules";
import {
  ALL_RULES,
  GEOIP_RULES,
  GEOSITE_RULES,
  RULE_CATEGORIES,
  TOTAL_RULES_COUNT,
} from "./rules-database";

describe("rules database index", () => {
  it("exports a merged rule index and category metadata", () => {
    expect(TOTAL_RULES_COUNT).toBe(GEOSITE_RULES.length + GEOIP_RULES.length);
    expect(ALL_RULES).toHaveLength(TOTAL_RULES_COUNT);
    expect(RULE_CATEGORIES.ai.name).toBe("AI 服务");
    expect(GEOSITE_RULES[0]).toMatchObject({
      behavior: "domain",
      format: "mrs",
    });
    expect(GEOIP_RULES[0]).toMatchObject({
      id: "cn-ip",
      behavior: "ipcidr",
      format: "mrs",
    });
  });

  it("keeps unique ids, valid categories, and covers every preset module rule", () => {
    const seenCuratedIds = new Set<string>();
    for (const rule of ALL_RULES) {
      expect(seenCuratedIds.has(rule.id)).toBe(false);
      seenCuratedIds.add(rule.id);
      expect(Object.prototype.hasOwnProperty.call(RULE_CATEGORIES, rule.category)).toBe(true);
    }

    const curatedById = new Map(ALL_RULES.map((rule) => [rule.id, rule]));
    const seenPresetIds = new Set<string>();
    for (const proxyModule of PROXY_GROUP_MODULES) {
      for (const rule of proxyModule.rules) {
        expect(seenPresetIds.has(rule.id)).toBe(false);
        seenPresetIds.add(rule.id);

        const curated = curatedById.get(rule.id);
        expect(curated).toBeDefined();
        expect(curated?.url.endsWith(`/${rule.path}`)).toBe(true);
      }
    }
  });

  it("excludes removed upstream rules and indexes updated Meta and AI services", () => {
    const byId = new Map(ALL_RULES.map((rule) => [rule.id, rule]));

    expect(byId.has("github@ads")).toBe(false);
    expect(byId.get("meta")).toMatchObject({
      category: "social",
      behavior: "domain",
      url: expect.stringMatching(/\/geosite\/meta\.mrs$/),
    });
    expect(byId.get("meta-ai")).toMatchObject({
      category: "ai",
      behavior: "domain",
      url: expect.stringMatching(/\/geosite\/meta-ai\.mrs$/),
    });
    expect(byId.get("meta-ai")?.nameZh).toContain("muse.ai");
    expect(byId.get("threads")).toMatchObject({
      category: "social",
      behavior: "domain",
      url: expect.stringMatching(/\/geosite\/threads\.mrs$/),
    });
    expect(byId.get("xai")).toMatchObject({
      category: "ai",
      behavior: "domain",
      url: expect.stringMatching(/\/geosite\/xai\.mrs$/),
    });
    expect(byId.get("xai")?.nameZh).toContain("Grok");
    expect(byId.get("openai")?.nameZh).toContain("ChatGPT");
    expect(byId.get("category-ai-!cn")).toMatchObject({
      category: "ai",
      behavior: "domain",
      url: expect.stringMatching(/\/geosite\/category-ai-!cn\.mrs$/),
    });
    expect(byId.get("apple-tvplus")).toMatchObject({
      category: "media",
      behavior: "domain",
      url: expect.stringMatching(/\/geosite\/apple-tvplus\.mrs$/),
    });
    expect(byId.get("google-scholar")).toMatchObject({
      category: "edu",
      behavior: "domain",
      url: expect.stringMatching(/\/geosite\/google-scholar\.mrs$/),
    });
  });
});
