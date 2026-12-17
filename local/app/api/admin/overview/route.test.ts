import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentAdmin: vi.fn(),
  isSystemAdmin: vi.fn(),
  isSmtpConfigured: vi.fn(async () => true),
  isGitHubOAuthEnabled: vi.fn(async () => false),
  isPublicRegistrationAllowed: vi.fn(async () => false),
  getAllowUnsafeSubscriptionSources: vi.fn(async () => true),
  getActiveTurnstileConfig: vi.fn(async () => ({ enabled: true, siteKey: "site", secretKey: "secret" })),
  getCachedRuleIndex: vi.fn(() => null as null | { geosite: string[]; geoip: string[]; fetchedAt: number; expiresAt: number; source: "remote" | "stale" }),
  prisma: {
    $queryRaw: vi.fn(async () => [{ "?column?": 1 }]),
    localAdmin: {
      count: vi.fn(),
    },
    subscription: {
      count: vi.fn(),
    },
    localTemplate: {
      count: vi.fn(),
    },
    subscriptionAutoUpdateState: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    systemSetting: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("@local/lib/auth", () => ({
  getCurrentAdmin: mocks.getCurrentAdmin,
  isSystemAdmin: mocks.isSystemAdmin,
}));
vi.mock("@local/lib/prisma", () => ({
  prisma: mocks.prisma,
}));
vi.mock("@local/lib/email-service", () => ({
  isSmtpConfigured: mocks.isSmtpConfigured,
}));
vi.mock("@local/lib/github-oauth", () => ({
  isGitHubOAuthEnabled: mocks.isGitHubOAuthEnabled,
}));
vi.mock("@local/lib/registration-settings", () => ({
  isPublicRegistrationAllowed: mocks.isPublicRegistrationAllowed,
}));
vi.mock("@local/lib/source-import-settings", () => ({
  getAllowUnsafeSubscriptionSources: mocks.getAllowUnsafeSubscriptionSources,
}));
vi.mock("@local/lib/turnstile", () => ({
  getActiveTurnstileConfig: mocks.getActiveTurnstileConfig,
}));
vi.mock("@local/lib/rule-catalog", () => ({
  RULE_INDEX_CACHE_SETTING_KEY: "rule_index_cache_v1",
  localRuleCatalogService: {
    getCachedRuleIndex: mocks.getCachedRuleIndex,
  },
}));

import { GET } from "./route";

describe("GET /api/admin/overview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentAdmin.mockResolvedValue({ id: "admin-1", username: "root", isAdmin: true });
    mocks.isSystemAdmin.mockResolvedValue(true);
    mocks.prisma.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  });

  it("blocks unauthenticated and non-admin callers", async () => {
    mocks.getCurrentAdmin.mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);

    mocks.isSystemAdmin.mockResolvedValueOnce(false);
    expect((await GET()).status).toBe(403);
  });

  it("aggregates database health, user/subscription metrics, rule cache, and security state", async () => {
    mocks.prisma.localAdmin.count
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(3);
    mocks.prisma.subscription.count.mockResolvedValueOnce(25).mockResolvedValueOnce(18);
    mocks.prisma.localTemplate.count.mockResolvedValueOnce(4);
    mocks.prisma.subscriptionAutoUpdateState.count
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);

    const disabledAt = new Date("2026-12-17T10:00:00.000Z");
    mocks.prisma.subscriptionAutoUpdateState.findMany.mockResolvedValueOnce([
      {
        subscriptionId: "sub-err-1",
        externalFailureCount: 4,
        nodeQuotaFailureCount: 0,
        lastNodeQuotaActual: null,
        lastNodeQuotaLimit: null,
        disabledAt,
        disabledReason: "连续拉取失败已熔断",
        lastFailedAt: disabledAt,
        lastAttemptedAt: disabledAt,
        subscription: {
          id: "sub-err-1",
          name: "Airport A",
          autoUpdateInterval: 86400,
          lastUpdatedAt: null,
          owner: { username: "bob" },
        },
      },
    ]);

    const futureExpiry = Date.now() + 3600_000;
    const fetchedAt = Date.now() - 1000;
    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({
      value: JSON.stringify({
        geosite: ["openai", "meta"],
        geoip: ["cn"],
        fetchedAt,
        expiresAt: futureExpiry,
      }),
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.database.ok).toBe(true);
    expect(typeof body.database.latencyMs).toBe("number");
    expect(body.users).toEqual({ total: 12, admins: 2, banned: 1, vip: 3 });
    expect(body.subscriptions).toMatchObject({
      total: 25,
      templatesTotal: 4,
      autoUpdateEnabled: 18,
      disabledByFailures: 2,
      withExternalFailures: 1,
      withNodeQuotaFailures: 1,
    });
    expect(body.subscriptions.recentIssues).toHaveLength(1);
    expect(body.subscriptions.recentIssues[0]).toMatchObject({
      subscriptionId: "sub-err-1",
      name: "Airport A",
      ownerUsername: "bob",
      disabledReason: "连续拉取失败已熔断",
    });
    expect(body.ruleIndex).toEqual({
      status: "fresh",
      geositeCount: 2,
      geoipCount: 1,
      totalRules: 3,
      fetchedAt,
      expiresAt: futureExpiry,
    });
    expect(body.security).toMatchObject({
      allowPublicRegistration: false,
      allowUnsafeSubscriptionSources: true,
      smtpConfigured: true,
      githubOAuthEnabled: false,
      turnstileEnabled: true,
    });
  });
});
