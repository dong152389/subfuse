import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalRateLimitsForTests } from "@local/lib/rate-limit";

const mocks = vi.hoisted(() => ({
  allowPublicRegistration: true,
  isSetupRequired: vi.fn(async () => false),
  getCurrentAdmin: vi.fn(async () => null),
  enforceTurnstileVerification: vi.fn(async () => null),
  isSmtpConfigured: vi.fn(async () => true),
  isEmailWhitelisted: vi.fn(async () => ({ allowed: true, suffixes: [] as string[] })),
  getEmailWhitelistSuffixes: vi.fn(async () => [] as string[]),
  sendVerificationCodeEmail: vi.fn(async () => ({ success: true })),
  canSendVerificationCode: vi.fn(async () => ({ allowed: true })),
  createVerificationCode: vi.fn(async () => "123456"),
  verifyVerificationCode: vi.fn(async () => ({ valid: true })),
  verifyGitHubBindTicket: vi.fn(async () => ({
    githubId: "gh-123",
    githubUsername: "octocat",
    avatarUrl: "https://github.com/octocat.png",
  })),
  signSession: vi.fn(async () => "signed-token"),
  sessionCookieOptions: vi.fn(() => ({ httpOnly: true, path: "/" })),
  prisma: {
    localAdmin: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn(async () => "hashed") },
}));
vi.mock("@local/lib/auth", () => ({
  isSetupRequired: mocks.isSetupRequired,
  getCurrentAdmin: mocks.getCurrentAdmin,
}));
vi.mock("@local/lib/prisma", () => ({
  prisma: mocks.prisma,
}));
vi.mock("@local/lib/turnstile", () => ({
  enforceTurnstileVerification: mocks.enforceTurnstileVerification,
}));
vi.mock("@local/lib/email-service", () => ({
  isSmtpConfigured: mocks.isSmtpConfigured,
  isEmailWhitelisted: mocks.isEmailWhitelisted,
  getEmailWhitelistSuffixes: mocks.getEmailWhitelistSuffixes,
  sendVerificationCodeEmail: mocks.sendVerificationCodeEmail,
}));
vi.mock("@local/lib/verification-code", () => ({
  canSendVerificationCode: mocks.canSendVerificationCode,
  createVerificationCode: mocks.createVerificationCode,
  verifyVerificationCode: mocks.verifyVerificationCode,
}));
vi.mock("@local/lib/github-oauth", () => ({
  verifyGitHubBindTicket: mocks.verifyGitHubBindTicket,
}));
vi.mock("@local/lib/session", () => ({
  SESSION_COOKIE: "subfuse_local_session",
  sessionCookieOptions: mocks.sessionCookieOptions,
  signSession: mocks.signSession,
}));
vi.mock("@local/lib/registration-settings", () => ({
  REGISTRATION_CLOSED_MESSAGE: "管理员已关闭开放注册，请联系管理员创建账号",
  isPublicRegistrationAllowed: vi.fn(async () => mocks.allowPublicRegistration),
}));

import { POST as registerPost } from "./register/route";
import { POST as sendCodePost } from "./email/send-code/route";
import { POST as emailLoginPost } from "./email/login/route";
import { POST as githubBindPost } from "./github/bind/route";

describe("registration policy enforcement across signup routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearLocalRateLimitsForTests();
    mocks.allowPublicRegistration = false;
  });

  it("blocks POST /api/auth/register when public registration is closed", async () => {
    const res = await registerPost(
      new Request("https://local.test/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          username: "newuser",
          password: "password123",
          passwordConfirm: "password123",
        }),
      })
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "管理员已关闭开放注册，请联系管理员创建账号",
      code: "FORBIDDEN",
    });
    expect(mocks.prisma.localAdmin.create).not.toHaveBeenCalled();
  });

  it("blocks send-code for new registrations while still allowing existing users to request login codes", async () => {
    const regCodeRes = await sendCodePost(
      new Request("https://local.test/api/auth/email/send-code", {
        method: "POST",
        body: JSON.stringify({ email: "new@example.com", purpose: "register" }),
      })
    );
    expect(regCodeRes.status).toBe(403);

    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
    const newLoginCodeRes = await sendCodePost(
      new Request("https://local.test/api/auth/email/send-code", {
        method: "POST",
        body: JSON.stringify({ email: "unknown@example.com", purpose: "login" }),
      })
    );
    expect(newLoginCodeRes.status).toBe(403);

    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({ id: "existing-user" });
    const existingLoginCodeRes = await sendCodePost(
      new Request("https://local.test/api/auth/email/send-code", {
        method: "POST",
        body: JSON.stringify({ email: "existing@example.com", purpose: "login" }),
      })
    );
    expect(existingLoginCodeRes.status).toBe(200);
  });

  it("blocks email auto-create login and GitHub new-account creation while allowing existing accounts", async () => {
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
    const newEmailLogin = await emailLoginPost(
      new Request("https://local.test/api/auth/email/login", {
        method: "POST",
        body: JSON.stringify({ email: "unknown@example.com", code: "123456" }),
      })
    );
    expect(newEmailLogin.status).toBe(403);
    expect(mocks.prisma.localAdmin.create).not.toHaveBeenCalled();

    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce(null);
    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
    const newGithubBind = await githubBindPost(
      new Request("https://local.test/api/auth/github/bind", {
        method: "POST",
        body: JSON.stringify({
          ticket: "ticket",
          email: "unknown-gh@example.com",
          code: "123456",
        }),
      })
    );
    expect(newGithubBind.status).toBe(403);
    expect(mocks.prisma.localAdmin.create).not.toHaveBeenCalled();

    mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({
      id: "existing-user",
      username: "alice",
      email: "existing@example.com",
      sessionVersion: 0,
      isBanned: false,
      banReason: null,
    });
    const existingEmailLogin = await emailLoginPost(
      new Request("https://local.test/api/auth/email/login", {
        method: "POST",
        body: JSON.stringify({ email: "existing@example.com", code: "123456" }),
      })
    );
    expect(existingEmailLogin.status).toBe(200);
  });
});
