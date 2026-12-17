import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    localAdmin: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

vi.mock("./prisma", () => ({
  prisma: mocks.prisma,
}));

import {
  ADMIN_USER_QUOTA,
  DEFAULT_USER_QUOTA,
  VIP_USER_QUOTA,
  isSystemAdmin,
  resolveUserQuota,
} from "./auth";

describe("resolveUserQuota", () => {
  it("returns DEFAULT_USER_QUOTA for regular non-VIP user without overrides", () => {
    const quota = resolveUserQuota(null, false);
    expect(quota).toEqual(DEFAULT_USER_QUOTA);
  });

  it("returns VIP_USER_QUOTA for active VIP user without overrides", () => {
    const quota = resolveUserQuota(
      { isVip: true, vipExpiresAt: new Date(Date.now() + 86400000) },
      false
    );
    expect(quota).toEqual(VIP_USER_QUOTA);
  });

  it("falls back to DEFAULT_USER_QUOTA when VIP has expired", () => {
    const quota = resolveUserQuota(
      { isVip: true, vipExpiresAt: new Date(Date.now() - 86400000) },
      false
    );
    expect(quota).toEqual(DEFAULT_USER_QUOTA);
  });

  it("returns ADMIN_USER_QUOTA for system administrator without overrides", () => {
    const quota = resolveUserQuota(null, true);
    expect(quota).toEqual(ADMIN_USER_QUOTA);
  });

  it("applies custom subscription, template, and node overrides for normal user", () => {
    const quota = resolveUserQuota(
      {
        isVip: false,
        maxSubscriptions: 5,
        maxCustomTemplates: 3,
        maxNodesPerSubscription: 500,
      },
      false
    );
    expect(quota).toEqual({
      ...DEFAULT_USER_QUOTA,
      maxSubscriptions: 5,
      maxCustomTemplates: 3,
      maxNodesPerSubscription: 500,
    });
  });

  it("applies custom quota overrides for VIP user", () => {
    const quota = resolveUserQuota(
      {
        isVip: true,
        vipExpiresAt: null,
        maxSubscriptions: 100,
        maxNodesPerSubscription: 5000,
      },
      false
    );
    expect(quota).toEqual({
      ...VIP_USER_QUOTA,
      maxSubscriptions: 100,
      maxNodesPerSubscription: 5000,
    });
  });

  it("allows setting 0 for quotas", () => {
    const quota = resolveUserQuota(
      {
        isVip: true,
        maxSubscriptions: 0,
        maxCustomTemplates: 0,
        maxNodesPerSubscription: 0,
      },
      false
    );
    expect(quota.maxSubscriptions).toBe(0);
    expect(quota.maxCustomTemplates).toBe(0);
    expect(quota.maxNodesPerSubscription).toBe(0);
  });

  it("ignores negative or null values and preserves base quota", () => {
    const quota = resolveUserQuota(
      {
        isVip: false,
        maxSubscriptions: -1,
        maxCustomTemplates: null,
      },
      false
    );
    expect(quota.maxSubscriptions).toBe(DEFAULT_USER_QUOTA.maxSubscriptions);
    expect(quota.maxCustomTemplates).toBe(DEFAULT_USER_QUOTA.maxCustomTemplates);
  });
});

describe("isSystemAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns true for unbanned system admins and false for regular/banned/missing users", async () => {
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({ id: "admin-1", isAdmin: true, isBanned: false });
    await expect(isSystemAdmin("admin-1")).resolves.toBe(true);

    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({ id: "user-1", isAdmin: false, isBanned: false });
    await expect(isSystemAdmin("user-1")).resolves.toBe(false);

    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({ id: "admin-1", isAdmin: true, isBanned: true });
    await expect(isSystemAdmin("admin-1")).resolves.toBe(false);

    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce(null);
    await expect(isSystemAdmin("missing")).resolves.toBe(false);
    await expect(isSystemAdmin("")).resolves.toBe(false);
  });

  it("fails closed when database lookup throws or legacy fallback returns null", async () => {
    mocks.prisma.localAdmin.findUnique.mockRejectedValueOnce(new Error("db error"));
    await expect(isSystemAdmin("admin-1")).resolves.toBe(false);

    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({ id: "admin-1" });
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
    await expect(isSystemAdmin("admin-1")).resolves.toBe(false);
  });
});
