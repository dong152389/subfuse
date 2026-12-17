import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalRateLimitsForTests } from "@local/lib/rate-limit";

const mocks = vi.hoisted(() => ({
  getCurrentAdmin: vi.fn(),
  isSystemAdmin: vi.fn(async () => false),
  bcryptCompare: vi.fn(),
  bcryptHash: vi.fn(async () => "new-hashed-password"),
  signSession: vi.fn(async () => "reissued-session-token"),
  sessionCookieOptions: vi.fn(() => ({ httpOnly: true, path: "/" })),
  prisma: {
    localAdmin: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: {
    compare: mocks.bcryptCompare,
    hash: mocks.bcryptHash,
  },
}));

vi.mock("@local/lib/auth", () => ({
  getCurrentAdmin: mocks.getCurrentAdmin,
  isSystemAdmin: mocks.isSystemAdmin,
}));

vi.mock("@local/lib/session", () => ({
  SESSION_COOKIE: "subfuse_local_session",
  sessionCookieOptions: mocks.sessionCookieOptions,
  signSession: mocks.signSession,
}));

vi.mock("@local/lib/prisma", () => ({
  prisma: mocks.prisma,
}));

import { POST } from "./route";

async function readJson(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("POST /api/auth/me/password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearLocalRateLimitsForTests();
    mocks.getCurrentAdmin.mockResolvedValue({
      id: "user-1",
      username: "alice",
      isAdmin: false,
      hasPassword: true,
    });
    mocks.isSystemAdmin.mockResolvedValue(false);
    mocks.bcryptHash.mockResolvedValue("new-hashed-password");
    mocks.signSession.mockResolvedValue("reissued-session-token");
  });

  it("rejects unauthenticated requests with 401", async () => {
    mocks.getCurrentAdmin.mockResolvedValueOnce(null);

    const res = await POST(
      new Request("https://local.test/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({ newPassword: "password123", newPasswordConfirm: "password123" }),
      })
    );
    expect(res.status).toBe(401);
  });

  it("enforces password min length based on admin status", async () => {
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "admin-1",
      username: "root",
      isAdmin: true,
      hasPassword: true,
    });

    const adminRes = await POST(
      new Request("https://local.test/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: "old-long-password",
          newPassword: "shortpass",
          newPasswordConfirm: "shortpass",
        }),
      })
    );
    expect(await readJson(adminRes)).toEqual({
      status: 400,
      body: { error: "新密码至少需要 10 个字符", code: "BAD_REQUEST" },
    });

    const userRes = await POST(
      new Request("https://local.test/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: "old-password",
          newPassword: "short",
          newPasswordConfirm: "short",
        }),
      })
    );
    expect(await readJson(userRes)).toEqual({
      status: 400,
      body: { error: "新密码至少需要 8 个字符", code: "BAD_REQUEST" },
    });
  });

  it("verifies current password when user already has a password and rejects reuse", async () => {
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "user-1",
      username: "alice",
      passwordHash: "stored-hash",
      sessionVersion: 0,
    });
    mocks.bcryptCompare.mockResolvedValueOnce(false);

    const wrongRes = await POST(
      new Request("https://local.test/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: "wrong-password",
          newPassword: "new-password123",
          newPasswordConfirm: "new-password123",
        }),
      })
    );
    expect(await readJson(wrongRes)).toEqual({
      status: 401,
      body: { error: "当前密码不正确", code: "UNAUTHORIZED" },
    });

    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "user-1",
      username: "alice",
      passwordHash: "stored-hash",
      sessionVersion: 0,
    });
    mocks.bcryptCompare.mockResolvedValueOnce(true);

    const reuseRes = await POST(
      new Request("https://local.test/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: "same-password123",
          newPassword: "same-password123",
          newPasswordConfirm: "same-password123",
        }),
      })
    );
    expect(await readJson(reuseRes)).toEqual({
      status: 400,
      body: { error: "新密码不能与当前密码相同", code: "BAD_REQUEST" },
    });
  });

  it("changes password, increments sessionVersion, and re-issues session cookie", async () => {
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "user-1",
      username: "alice",
      passwordHash: "stored-hash",
      sessionVersion: 2,
    });
    mocks.bcryptCompare.mockResolvedValueOnce(true);
    mocks.prisma.localAdmin.update.mockResolvedValueOnce({
      id: "user-1",
      username: "alice",
      sessionVersion: 3,
    });

    const res = await POST(
      new Request("https://local.test/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: "old-password123",
          newPassword: "new-password123",
          newPasswordConfirm: "new-password123",
        }),
      })
    );

    expect(await readJson(res)).toEqual({
      status: 200,
      body: {
        success: true,
        hasPassword: true,
        message: "密码已修改，其他设备会话已失效",
      },
    });
    expect(mocks.prisma.localAdmin.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        passwordHash: "new-hashed-password",
        sessionVersion: { increment: 1 },
        updatedAt: expect.any(Date),
      },
      select: { id: true, username: true, sessionVersion: true },
    });
    expect(mocks.signSession).toHaveBeenCalledWith({
      adminId: "user-1",
      username: "alice",
      sessionVersion: 3,
    });
    expect(res.headers.get("set-cookie")).toContain("subfuse_local_session=reissued-session-token");
  });

  it("allows setting initial password without currentPassword when passwordHash is null", async () => {
    mocks.getCurrentAdmin.mockResolvedValueOnce({
      id: "oauth-user",
      username: "octocat",
      isAdmin: false,
      hasPassword: false,
    });
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "oauth-user",
      username: "octocat",
      passwordHash: null,
      sessionVersion: 0,
    });
    mocks.prisma.localAdmin.update.mockResolvedValueOnce({
      id: "oauth-user",
      username: "octocat",
      sessionVersion: 1,
    });

    const res = await POST(
      new Request("https://local.test/api/auth/me/password", {
        method: "POST",
        body: JSON.stringify({
          newPassword: "first-password123",
          newPasswordConfirm: "first-password123",
        }),
      })
    );

    expect(await readJson(res)).toEqual({
      status: 200,
      body: {
        success: true,
        hasPassword: true,
        message: "登录密码已设置",
      },
    });
    expect(mocks.bcryptCompare).not.toHaveBeenCalled();
    expect(mocks.signSession).toHaveBeenCalledWith({
      adminId: "oauth-user",
      username: "octocat",
      sessionVersion: 1,
    });
  });
});
