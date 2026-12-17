import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalRateLimitsForTests } from "@local/lib/rate-limit";

const mocks = vi.hoisted(() => ({
  canSendVerificationCode: vi.fn(),
  createVerificationCode: vi.fn(),
  sendVerificationCodeEmail: vi.fn(),
  isSmtpConfigured: vi.fn(),
  isEmailWhitelisted: vi.fn(async (): Promise<{ allowed: boolean; suffixes: string[] }> => ({ allowed: true, suffixes: [] })),
  prisma: {
    localAdmin: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
  verifyVerificationCode: vi.fn(),
  sessionCookieOptions: vi.fn(() => ({ httpOnly: true, path: "/" })),
  signSession: vi.fn(async () => "test-session-token"),
  getCurrentAdmin: vi.fn(async () => null as { id: string; username: string } | null),
  isSetupRequired: vi.fn(async () => false),
  enforceTurnstileVerification: vi.fn(async () => null as Response | null),
}));

vi.mock("@local/lib/prisma", () => ({
  prisma: mocks.prisma,
}));

vi.mock("@local/lib/auth", () => ({
  getCurrentAdmin: mocks.getCurrentAdmin,
  isSetupRequired: mocks.isSetupRequired,
}));

vi.mock("@local/lib/turnstile", () => ({
  enforceTurnstileVerification: mocks.enforceTurnstileVerification,
}));

vi.mock("@local/lib/email-service", () => ({
  isSmtpConfigured: mocks.isSmtpConfigured,
  isEmailWhitelisted: mocks.isEmailWhitelisted,
  sendVerificationCodeEmail: mocks.sendVerificationCodeEmail,
}));

vi.mock("@local/lib/verification-code", () => ({
  canSendVerificationCode: mocks.canSendVerificationCode,
  createVerificationCode: mocks.createVerificationCode,
  verifyVerificationCode: mocks.verifyVerificationCode,
}));

vi.mock("@local/lib/session", () => ({
  SESSION_COOKIE: "subfuse_local_session",
  sessionCookieOptions: mocks.sessionCookieOptions,
  signSession: mocks.signSession,
}));

async function readJson(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("Email Auth Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearLocalRateLimitsForTests();
    mocks.getCurrentAdmin.mockResolvedValue(null);
    mocks.isSetupRequired.mockResolvedValue(false);
    mocks.enforceTurnstileVerification.mockResolvedValue(null);
  });

  describe("POST /api/auth/email/send-code", () => {
    it("returns 503 if SMTP is not configured", async () => {
      const { POST } = await import("./send-code/route");
      mocks.isSmtpConfigured.mockResolvedValueOnce(false);

      const res = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", purpose: "login" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 503,
        body: { error: "系统未配置 SMTP 邮件服务，无法发送验证码", code: "CONFIGURATION_ERROR" },
      });
    });

    it("sends verification code successfully", async () => {
      const { POST } = await import("./send-code/route");
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.canSendVerificationCode.mockResolvedValueOnce({ allowed: true });
      mocks.createVerificationCode.mockResolvedValueOnce("123456");
      mocks.sendVerificationCodeEmail.mockResolvedValueOnce({ success: true });

      const res = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", purpose: "login" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 200,
        body: { success: true, message: "验证码已发送至您的邮箱，请查收" },
      });
      expect(mocks.createVerificationCode).toHaveBeenCalledWith("user@example.com", "login");
      expect(mocks.sendVerificationCodeEmail).toHaveBeenCalledWith("user@example.com", "123456", "login");
    });

    it("rejects send-code for registration if email is not whitelisted", async () => {
      const { POST } = await import("./send-code/route");
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.isEmailWhitelisted.mockResolvedValueOnce({ allowed: false, suffixes: ["@company.com"] });

      const res = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "user@gmail.com", purpose: "register" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 400,
        body: {
          error: "该邮箱后缀不在允许注册的范围内，仅允许以下后缀：@company.com",
          code: "BAD_REQUEST",
        },
      });
      expect(mocks.sendVerificationCodeEmail).not.toHaveBeenCalled();
    });

    it("rejects send-code for login if user does not exist and email is not whitelisted", async () => {
      const { POST } = await import("./send-code/route");
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
      mocks.isEmailWhitelisted.mockResolvedValueOnce({ allowed: false, suffixes: ["@company.com"] });

      const res = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "stranger@gmail.com", purpose: "login" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 400,
        body: {
          error: "该邮箱后缀不在允许注册的范围内，仅允许以下后缀：@company.com",
          code: "BAD_REQUEST",
        },
      });
      expect(mocks.sendVerificationCodeEmail).not.toHaveBeenCalled();
    });

    it("allows send-code for login if user already exists even when not in whitelist", async () => {
      const { POST } = await import("./send-code/route");
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({ id: "existing-user-1" });
      mocks.canSendVerificationCode.mockResolvedValueOnce({ allowed: true });
      mocks.createVerificationCode.mockResolvedValueOnce("654321");
      mocks.sendVerificationCodeEmail.mockResolvedValueOnce({ success: true });

      const res = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "olduser@gmail.com", purpose: "login" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 200,
        body: { success: true, message: "验证码已发送至您的邮箱，请查收" },
      });
      expect(mocks.sendVerificationCodeEmail).toHaveBeenCalledWith("olduser@gmail.com", "654321", "login");
    });

    it("enforces Turnstile for public send-code and bypasses Turnstile for authenticated bind purpose", async () => {
      const { POST } = await import("./send-code/route");
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.enforceTurnstileVerification.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "请先完成人机验证", code: "BAD_REQUEST" }), { status: 400 })
      );

      const blockedRes = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", purpose: "login" }),
        })
      );
      expect(await readJson(blockedRes)).toEqual({
        status: 400,
        body: { error: "请先完成人机验证", code: "BAD_REQUEST" },
      });
      expect(mocks.sendVerificationCodeEmail).not.toHaveBeenCalled();

      // Unauthenticated purpose="bind" should be rejected with 401
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.getCurrentAdmin.mockResolvedValueOnce(null);
      const unauthBindRes = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", purpose: "bind" }),
        })
      );
      expect(unauthBindRes.status).toBe(401);

      // Authenticated purpose="bind" skips Turnstile
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.getCurrentAdmin.mockResolvedValueOnce({ id: "user-1", username: "alice" });
      mocks.canSendVerificationCode.mockResolvedValueOnce({ allowed: true });
      mocks.createVerificationCode.mockResolvedValueOnce("111222");
      mocks.sendVerificationCodeEmail.mockResolvedValueOnce({ success: true });
      const authBindRes = await POST(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", purpose: "bind" }),
        })
      );
      expect(authBindRes.status).toBe(200);
      expect(mocks.enforceTurnstileVerification).toHaveBeenCalledTimes(1);
    });
  });

  describe("POST /api/auth/email/login", () => {
    it("logs in existing user with valid code", async () => {
      const { POST } = await import("./login/route");
      mocks.verifyVerificationCode.mockResolvedValueOnce({ valid: true });
      mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({
        id: "user-1",
        username: "testuser",
        email: "user@example.com",
      });
      mocks.prisma.localAdmin.update.mockResolvedValueOnce({});

      const res = await POST(
        new Request("https://test.local/api/auth/email/login", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", code: "123456" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 200,
        body: { success: true, user: { id: "user-1", username: "testuser" } },
      });
      expect(mocks.signSession).toHaveBeenCalledWith({ adminId: "user-1", username: "testuser" });
      expect(res.headers.get("set-cookie")).toContain("subfuse_local_session=test-session-token");
    });

    it("auto-registers new user on first email code login", async () => {
      const { POST } = await import("./login/route");
      mocks.verifyVerificationCode.mockResolvedValueOnce({ valid: true });
      mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
      mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce(null);
      mocks.prisma.localAdmin.create.mockResolvedValueOnce({
        id: "new-user-1",
        username: "user_1234",
        email: "user@example.com",
      });

      const res = await POST(
        new Request("https://test.local/api/auth/email/login", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", code: "123456" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 200,
        body: { success: true, user: { id: "new-user-1", username: "user_1234" } },
      });
      expect(mocks.prisma.localAdmin.create).toHaveBeenCalled();
    });

    it("rejects auto-registration on email login if email is not whitelisted", async () => {
      const { POST } = await import("./login/route");
      mocks.verifyVerificationCode.mockResolvedValueOnce({ valid: true });
      mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce(null);
      mocks.isEmailWhitelisted.mockResolvedValueOnce({ allowed: false, suffixes: ["@company.com"] });

      const res = await POST(
        new Request("https://test.local/api/auth/email/login", {
          method: "POST",
          body: JSON.stringify({ email: "intruder@gmail.com", code: "123456" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 400,
        body: {
          error: "该邮箱后缀不在允许注册的范围内，仅允许以下后缀：@company.com",
          code: "BAD_REQUEST",
        },
      });
      expect(mocks.prisma.localAdmin.create).not.toHaveBeenCalled();
    });

    it("rejects email login when Turnstile verification fails", async () => {
      const { POST } = await import("./login/route");
      mocks.enforceTurnstileVerification.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "人机验证未通过，请重试", code: "FORBIDDEN" }), { status: 403 })
      );

      const res = await POST(
        new Request("https://test.local/api/auth/email/login", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", code: "123456", turnstileToken: "bad" }),
        })
      );

      expect(await readJson(res)).toEqual({
        status: 403,
        body: { error: "人机验证未通过，请重试", code: "FORBIDDEN" },
      });
      expect(mocks.verifyVerificationCode).not.toHaveBeenCalled();
    });

    it("blocks send-code and email login before initial admin setup completes", async () => {
      const { POST: sendCode } = await import("./send-code/route");
      const { POST: emailLogin } = await import("./login/route");
      mocks.isSmtpConfigured.mockResolvedValueOnce(true);
      mocks.isSetupRequired.mockResolvedValue(true);

      const sendRes = await sendCode(
        new Request("https://test.local/api/auth/email/send-code", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", purpose: "register" }),
        })
      );
      expect(sendRes.status).toBe(403);

      const loginRes = await emailLogin(
        new Request("https://test.local/api/auth/email/login", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", code: "123456" }),
        })
      );
      expect(loginRes.status).toBe(403);
      expect(mocks.prisma.localAdmin.create).not.toHaveBeenCalled();
    });

    it("forwards non-zero sessionVersion during email login", async () => {
      const { POST } = await import("./login/route");
      mocks.verifyVerificationCode.mockResolvedValueOnce({ valid: true });
      mocks.prisma.localAdmin.findFirst.mockResolvedValueOnce({
        id: "user-1",
        username: "testuser",
        email: "user@example.com",
        sessionVersion: 3,
      });
      mocks.prisma.localAdmin.update.mockResolvedValueOnce({});

      const res = await POST(
        new Request("https://test.local/api/auth/email/login", {
          method: "POST",
          body: JSON.stringify({ email: "user@example.com", code: "123456" }),
        })
      );
      expect(res.status).toBe(200);
      expect(mocks.signSession).toHaveBeenCalledWith({
        adminId: "user-1",
        username: "testuser",
        sessionVersion: 3,
      });
    });
  });
});
