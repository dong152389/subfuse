import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentAdmin: vi.fn(),
  isSystemAdmin: vi.fn(),
  refreshRuleIndex: vi.fn(),
}));

vi.mock("@local/lib/auth", () => ({
  getCurrentAdmin: mocks.getCurrentAdmin,
  isSystemAdmin: mocks.isSystemAdmin,
}));

vi.mock("@local/lib/rule-catalog", () => ({
  refreshRuleIndex: mocks.refreshRuleIndex,
}));

import { POST } from "./route";

describe("POST /api/admin/rule-index/refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentAdmin.mockResolvedValue({ id: "admin-1", username: "root", isAdmin: true });
    mocks.isSystemAdmin.mockResolvedValue(true);
  });

  it("blocks non-admin callers", async () => {
    mocks.getCurrentAdmin.mockResolvedValueOnce(null);
    expect((await POST()).status).toBe(401);

    mocks.isSystemAdmin.mockResolvedValueOnce(false);
    expect((await POST()).status).toBe(403);
  });

  it("returns refreshed rule counts and handles upstream outage gracefully", async () => {
    mocks.refreshRuleIndex.mockResolvedValueOnce({
      status: "refreshed",
      index: {
        geosite: ["openai", "meta", "anthropic"],
        geoip: ["cn", "private"],
        fetchedAt: 1000,
        expiresAt: 2000,
        source: "remote",
      },
      diff: {
        missingCuratedRules: [],
        missingModuleRuleRefs: [{ id: "legacy" }],
      },
    });

    const okRes = await POST();
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      status: "refreshed",
      geositeCount: 3,
      geoipCount: 2,
      totalRules: 5,
      fetchedAt: 1000,
      expiresAt: 2000,
      missingCuratedCount: 0,
      missingModuleRefCount: 1,
    });
    expect(mocks.refreshRuleIndex).toHaveBeenCalledWith({ force: true });

    mocks.refreshRuleIndex.mockResolvedValueOnce({
      status: "unavailable",
      error: "GitHub API rate limit exceeded",
    });

    const errRes = await POST();
    expect(errRes.status).toBe(503);
    expect(await errRes.json()).toEqual({
      status: "unavailable",
      error: "GitHub API rate limit exceeded",
    });
  });
});
