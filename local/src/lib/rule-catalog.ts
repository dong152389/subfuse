import "server-only";

import { createRuleCatalogService, type PersistedRuleIndexRecord } from "@subfuse/server-core/rules";
import { prisma } from "./prisma";

export const RULE_INDEX_CACHE_SETTING_KEY = "rule_index_cache_v1";

async function loadPersistedRuleIndex(): Promise<PersistedRuleIndexRecord | null> {
  if (typeof prisma?.systemSetting?.findUnique !== "function") return null;
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: RULE_INDEX_CACHE_SETTING_KEY },
      select: { value: true },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as PersistedRuleIndexRecord;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

async function savePersistedRuleIndex(record: PersistedRuleIndexRecord): Promise<void> {
  if (typeof prisma?.systemSetting?.upsert !== "function") return;
  const serialized = JSON.stringify(record);
  await prisma.systemSetting.upsert({
    where: { key: RULE_INDEX_CACHE_SETTING_KEY },
    create: { key: RULE_INDEX_CACHE_SETTING_KEY, value: serialized },
    update: { value: serialized },
  });
}

export const localRuleCatalogService = createRuleCatalogService({
  getGitHubToken: () => process.env.GITHUB_TOKEN,
  logger: console,
  persistence: {
    load: loadPersistedRuleIndex,
    save: savePersistedRuleIndex,
  },
});

export const searchRules = localRuleCatalogService.searchRules;
export const refreshRuleIndex = localRuleCatalogService.refreshRuleIndex;
export const getCnRuleCandidateDiscovery = localRuleCatalogService.getCnRuleCandidateDiscovery;
