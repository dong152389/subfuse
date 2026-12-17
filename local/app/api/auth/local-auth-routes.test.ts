import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalRateLimitsForTests } from "@local/lib/rate-limit";

const mocks = vi.hoisted(() => ({
  bcryptCompare: vi.fn(),
  cleanupExpiredSessionRevocations: vi.fn(async () => 0),
  clearSessionCookieOptions: vi.fn(() => ({ maxAge: 0, path: "/" })),
  getCurrentAdmin: vi.fn(),
  isSetupRequired: vi.fn(),
  prisma: {
    $queryRaw: vi.fn(),
    localAdmin: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    localTemplate: {
      count: vi.fn(),
    },
    subscription: {
      count: vi.fn(),
    },
  },
  sessionCookieOptions: vi.fn(() => ({ httpOnly: true, path: "/" })),
  revokeCurrentSession: vi.fn(async () => true),
  SessionRevocationStoreUnavailableError: class SessionRevocationStoreUnavailableError extends Error {},
  signSession: vi.fn(async () => "signed-session"),
  enforceTurnstileVerification: vi.fn(async () => null as Response | null),
}));

vi.mock("bcryptjs", () => ({
  default: { compare: mocks.bcryptCompare },
}));

vi.mock("@local/lib/turnstile", () => ({
  enforceTurnstileVerification: mocks.enforceTurnstileVerification,
}));

vi.mock("@local/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@local/lib/auth")>();
  return {
    ...actual,
    getCurrentAdmin: mocks.getCurrentAdmin,
    isSetupRequired: mocks.isSetupRequired,
  };
});

vi.mock("@local/lib/prisma", () => ({
  prisma: mocks.prisma,
}));

vi.mock("@local/lib/session", () => ({
  cleanupExpiredSessionRevocations: mocks.cleanupExpiredSessionRevocations,
  clearSessionCookieOptions: mocks.clearSessionCookieOptions,
  revokeCurrentSession: mocks.revokeCurrentSession,
  SessionRevocationStoreUnavailableError: mocks.SessionRevocationStoreUnavailableError,
  SESSION_COOKIE: "subfuse-local-session",
  sessionCookieOptions: mocks.sessionCookieOptions,
  signSession: mocks.signSession,
}));

async function readJson(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("local auth and health routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearLocalRateLimitsForTests();
    mocks.prisma.localAdmin.findFirst.mockResolvedValue(null);
    mocks.enforceTurnstileVerification.mockResolvedValue(null);
  });

  it("logs in a valid local admin and sets the session cookie", async () => {
    const { POST } = await import("./login/route");
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "admin-1",
      username: "admin",
      passwordHash: "hash",
    });
    mocks.bcryptCompare.mockResolvedValueOnce(true);

    const response = await POST(
      new Request("https://local.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "admin", password: "secret" }),
      })
    );

    expect(await readJson(response)).toEqual({
      status: 200,
      body: { success: true, user: { id: "admin-1", username: "admin" } },
    });
    expect(mocks.prisma.localAdmin.update).toHaveBeenCalledWith({
      where: { id: "admin-1" },
      data: { lastLoginAt: expect.any(Date) },
    });
    expect(mocks.signSession).toHaveBeenCalledWith({ adminId: "admin-1", username: "admin" });
    expect(response.headers.get("set-cookie")).toContain("subfuse-local-session=signed-session");
  });

  it("logs in a user via email and password", async () => {
    const { POST } = await import("./login/route");
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "user-2",
      username: "alice",
      passwordHash: "hash",
    });
    mocks.bcryptCompare.mockResolvedValueOnce(true);

    const response = await POST(
      new Request("https://local.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "Alice@Example.com", password: "secret" }),
      })
    );

    expect(mocks.prisma.localAdmin.findUnique).toHaveBeenCalledWith({
      where: { email: "alice@example.com" },
      select: { id: true, username: true, passwordHash: true, sessionVersion: true, isBanned: true, banReason: true },
    });
    expect(await readJson(response)).toEqual({
      status: 200,
      body: { success: true, user: { id: "user-2", username: "alice" } },
    });
  });

  it("forwards non-zero sessionVersion when signing login session", async () => {
    const { POST } = await import("./login/route");
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "user-3",
      username: "bob",
      passwordHash: "hash",
      sessionVersion: 4,
    });
    mocks.bcryptCompare.mockResolvedValueOnce(true);

    const response = await POST(
      new Request("https://local.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "bob", password: "secret" }),
      })
    );

    expect(response.status).toBe(200);
    expect(mocks.signSession).toHaveBeenCalledWith({
      adminId: "user-3",
      username: "bob",
      sessionVersion: 4,
    });
  });

  it("rejects invalid JSON or invalid credentials", async () => {
    const { POST } = await import("./login/route");

    await expect(readJson(await POST(new Request("https://local.test/api/auth/login", { method: "POST", body: "{" })))).resolves.toEqual({
      status: 400,
      body: { error: "Invalid JSON body.", code: "BAD_REQUEST" },
    });

    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce(null);
    await expect(
      readJson(
        await POST(
          new Request("https://local.test/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ username: "admin", password: "bad" }),
          })
        )
      )
    ).resolves.toEqual({
      status: 401,
      body: { error: "Invalid username or password.", code: "UNAUTHORIZED" },
    });

    await expect(readJson(await POST(new Request("https://local.test/api/auth/login", {
      method: "POST",
      headers: { "content-length": String(64 * 1024 + 1) },
      body: "{}",
    })))).resolves.toEqual({
      status: 413,
      body: { error: "Request body is too large.", code: "PAYLOAD_TOO_LARGE" },
    });
  });

  it("persists logout revocation before clearing the session cookie", async () => {
    const { POST } = await import("./logout/route");

    const response = await POST();

    expect(await readJson(response)).toEqual({ status: 200, body: { success: true } });
    expect(mocks.revokeCurrentSession).toHaveBeenCalledTimes(1);
    expect(response.headers.get("set-cookie")).toContain("subfuse-local-session=");
  });

  it("does not clear the cookie or report success when revocation storage fails", async () => {
    const { POST } = await import("./logout/route");
    mocks.revokeCurrentSession.mockRejectedValueOnce(
      new mocks.SessionRevocationStoreUnavailableError("db down")
    );

    const response = await POST();

    expect(await readJson(response)).toEqual({
      status: 503,
      body: { error: "Session service unavailable.", code: "SESSION_STORE_UNAVAILABLE" },
    });
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("preserves successful logout when expired-session cleanup fails", async () => {
    const { POST } = await import("./logout/route");
    const cause = new Error("cleanup unavailable");
    mocks.cleanupExpiredSessionRevocations.mockRejectedValueOnce(cause);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await POST();
      expect(await readJson(response)).toEqual({ status: 200, body: { success: true } });
      expect(response.headers.get("set-cookie")).toContain("subfuse-local-session=");
      expect(log).toHaveBeenCalledWith("Local session revocation cleanup failed:", cause);
    } finally {
      log.mockRestore();
    }
  });

  it("propagates unexpected revocation errors without clearing the cookie", async () => {
    const { POST } = await import("./logout/route");
    const cause = new Error("unexpected failure");
    mocks.revokeCurrentSession.mockRejectedValueOnce(cause);
    await expect(POST()).rejects.toBe(cause);
    expect(mocks.clearSessionCookieOptions).not.toHaveBeenCalled();
    expect(mocks.cleanupExpiredSessionRevocations).not.toHaveBeenCalled();
  });

  it("returns the current admin snapshot and anonymous setup state", async () => {
    const { GET } = await import("./me/route");
    mocks.isSetupRequired.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mocks.getCurrentAdmin.mockResolvedValueOnce({ id: "admin-1", username: "admin" }).mockResolvedValueOnce(null);
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({ id: "admin-1" });
    mocks.prisma.subscription.count.mockResolvedValueOnce(2);
    mocks.prisma.localTemplate.count.mockResolvedValueOnce(3);

    let response = await GET();
    let payload = await response.json();
    expect(payload).toMatchObject({
      setupRequired: false,
      authenticated: true,
      user: {
        id: "admin-1",
        username: "admin",
        subscriptionCount: 2,
        templateCount: 3,
        quota: { maxSubscriptions: 9999 },
      },
    });

    response = await GET();
    payload = await response.json();
    expect(payload).toEqual({ setupRequired: true, authenticated: false, user: null });
  });

  it("derives isAdmin fail-closed in auth me when findFirst returns null or errors", async () => {
    const { GET } = await import("./me/route");
    mocks.isSetupRequired.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    mocks.getCurrentAdmin
      .mockResolvedValueOnce({ id: "user-9", username: "user9", isVip: false })
      .mockResolvedValueOnce({ id: "admin-1", username: "admin", isAdmin: true });
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
    mocks.prisma.subscription.count.mockResolvedValue(0);
    mocks.prisma.localTemplate.count.mockResolvedValue(0);

    const firstRes = await (await GET()).json();
    expect(firstRes.user.isAdmin).toBe(false);

    const secondRes = await (await GET()).json();
    expect(secondRes.user.isAdmin).toBe(true);
    expect(mocks.prisma.localAdmin.findFirst).toHaveBeenCalledTimes(1);
  });

  it("rejects login for banned user and returns ban reason", async () => {
    const { POST } = await import("./login/route");
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "banned-user",
      username: "bad_user",
      passwordHash: "hash",
      isBanned: true,
      banReason: "违反使用政策",
    });
    mocks.bcryptCompare.mockResolvedValueOnce(true);

    const response = await POST(
      new Request("https://local.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "bad_user", password: "secret" }),
      })
    );

    const { status, body } = await readJson(response);
    expect(status).toBe(403);
    expect(body.error).toContain("已被管理员封禁");
    expect(body.error).toContain("违反使用政策");
  });

  it("returns VIP status and quota for active VIP member in auth me", async () => {
    const { GET } = await import("./me/route");
    mocks.isSetupRequired.mockResolvedValueOnce(false);
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "vip-user-1",
      username: "vip_member",
      isVip: true,
      vipExpiresAt: new Date(Date.now() + 15 * 86400000),
    });
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({ id: "admin-root" });
    mocks.prisma.subscription.count.mockResolvedValueOnce(3);
    mocks.prisma.localTemplate.count.mockResolvedValueOnce(1);

    const response = await GET();
    const payload = await response.json();
    expect(payload).toMatchObject({
      authenticated: true,
      user: {
        id: "vip-user-1",
        username: "vip_member",
        isVip: true,
        quota: { maxSubscriptions: 50, maxCustomTemplates: 50 },
      },
    });
  });

  it("returns custom quota overrides when set by admin in auth me", async () => {
    const { GET } = await import("./me/route");
    mocks.isSetupRequired.mockResolvedValueOnce(false);
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "custom-user-1",
      username: "custom_member",
      isVip: false,
      maxSubscriptions: 8,
      maxCustomTemplates: 4,
      maxNodesPerSubscription: 600,
    });
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({ id: "admin-root" });
    mocks.prisma.subscription.count.mockResolvedValueOnce(1);
    mocks.prisma.localTemplate.count.mockResolvedValueOnce(2);

    const response = await GET();
    const payload = await response.json();
    expect(payload).toMatchObject({
      authenticated: true,
      user: {
        id: "custom-user-1",
        username: "custom_member",
        quota: {
          maxSubscriptions: 8,
          maxCustomTemplates: 4,
          maxNodesPerSubscription: 600,
        },
      },
    });
  });

  it("returns githubId and githubUsername in auth me when bound", async () => {
    const { GET } = await import("./me/route");
    mocks.isSetupRequired.mockResolvedValueOnce(false);
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "gh-user-1",
      username: "gh_member",
      email: "gh@example.com",
      githubId: "123456",
      githubUsername: "octocat",
      isVip: false,
    });
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({ id: "admin-root" });
    mocks.prisma.subscription.count.mockResolvedValueOnce(0);
    mocks.prisma.localTemplate.count.mockResolvedValueOnce(0);

    const response = await GET();
    const payload = await response.json();
    expect(payload).toMatchObject({
      authenticated: true,
      user: {
        id: "gh-user-1",
        username: "gh_member",
        email: "gh@example.com",
        githubId: "123456",
        githubUsername: "octocat",
      },
    });
  });

  it("unbinds github account successfully", async () => {
    const { POST } = await import("./me/unbind-github/route");
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "gh-user-1",
      username: "gh_member",
    });
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "gh-user-1",
      githubId: "123456",
      passwordHash: "some-hash",
      email: "gh@example.com",
    });
    mocks.prisma.localAdmin.update.mockResolvedValueOnce({});

    const response = await POST();
    const { status, body } = await readJson(response);
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(mocks.prisma.localAdmin.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "gh-user-1" },
        data: expect.objectContaining({
          githubId: null,
          githubUsername: null,
        }),
      })
    );
  });

  it("prevents unbinding github if user has no password and no email", async () => {
    const { POST } = await import("./me/unbind-github/route");
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "gh-user-1",
      username: "gh_member",
    });
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "gh-user-1",
      githubId: "123456",
      passwordHash: null,
      email: null,
    });

    const response = await POST();
    const { status, body } = await readJson(response);
    expect(status).toBe(400);
    expect(body.error).toContain("请先设置密码或绑定邮箱");
  });

  it("returns default user quota for regular member in auth me", async () => {
    const { GET } = await import("./me/route");
    mocks.isSetupRequired.mockResolvedValueOnce(false);
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "normal-user-1",
      username: "normal_member",
      isVip: false,
    });
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({ id: "admin-root" });
    mocks.prisma.subscription.count.mockResolvedValueOnce(0);
    mocks.prisma.localTemplate.count.mockResolvedValueOnce(0);

    const response = await GET();
    const payload = await response.json();
    expect(payload).toMatchObject({
      authenticated: true,
      user: {
        id: "normal-user-1",
        username: "normal_member",
        isVip: false,
        quota: {
          maxSubscriptions: 1,
          maxNodesPerSubscription: 200,
          maxCustomTemplates: 0,
          maxImportSourcesPerType: 1,
        },
      },
    });
  });

  it("reports live and ready health states", async () => {
    const live = await import("../health/live/route");
    const ready = await import("../health/ready/route");

    await expect(readJson(await live.GET())).resolves.toEqual({
      status: 200,
      body: { ok: true, service: "subfuse-local" },
    });

    mocks.prisma.$queryRaw.mockResolvedValueOnce([{ "?column?": 1 }]).mockRejectedValueOnce(new Error("db down"));
    await expect(readJson(await ready.GET())).resolves.toEqual({
      status: 200,
      body: { ok: true, database: "ready" },
    });
    await expect(readJson(await ready.GET())).resolves.toEqual({
      status: 503,
      body: { ok: false, database: "unavailable" },
    });
  });

  it("blocks login before credential lookup when Turnstile verification fails", async () => {
    const { POST } = await import("./login/route");
    mocks.enforceTurnstileVerification.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "请先完成人机验证", code: "BAD_REQUEST" }), { status: 400 })
    );

    const response = await POST(
      new Request("https://local.test/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "admin", password: "secret" }),
      })
    );

    expect(await readJson(response)).toEqual({
      status: 400,
      body: { error: "请先完成人机验证", code: "BAD_REQUEST" },
    });
    expect(mocks.prisma.localAdmin.findUnique).not.toHaveBeenCalled();
  });
});
