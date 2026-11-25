import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentAdmin: vi.fn(),
  isSystemAdmin: vi.fn(),
  getTurnstileConfig: vi.fn(),
  getActiveTurnstileConfig: vi.fn(),
  saveTurnstileConfig: vi.fn(),
  verifyTurnstileToken: vi.fn(),
  getTrustedTurnstileClientIp: vi.fn(() => null),
}));

vi.mock("@local/lib/auth", () => ({
  getCurrentAdmin: mocks.getCurrentAdmin,
  isSystemAdmin: mocks.isSystemAdmin,
}));

vi.mock("@local/lib/turnstile", () => ({
  getTurnstileConfig: mocks.getTurnstileConfig,
  getActiveTurnstileConfig: mocks.getActiveTurnstileConfig,
  saveTurnstileConfig: mocks.saveTurnstileConfig,
  verifyTurnstileToken: mocks.verifyTurnstileToken,
  getTrustedTurnstileClientIp: mocks.getTrustedTurnstileClientIp,
}));

import { GET, PATCH, POST } from "./route";

async function readJson(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("Turnstile settings route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentAdmin.mockResolvedValue({ id: "admin-1", username: "admin" });
    mocks.isSystemAdmin.mockResolvedValue(true);
    mocks.getActiveTurnstileConfig.mockResolvedValue(null);
  });

  describe("GET /api/settings/turnstile", () => {
    it("returns 403 when user is not system admin", async () => {
      mocks.isSystemAdmin.mockResolvedValueOnce(false);

      const response = await GET();
      expect(await readJson(response)).toEqual({
        status: 403,
        body: { error: "仅系统管理员可查看 Turnstile 人机验证配置", code: "FORBIDDEN" },
      });
    });

    it("returns unconfigured state when no config exists", async () => {
      mocks.getTurnstileConfig.mockResolvedValueOnce(null);

      const response = await GET();
      expect(await readJson(response)).toEqual({
        status: 200,
        body: { configured: false, enabled: false, config: null },
      });
    });

    it("returns masked secretKey when config exists", async () => {
      mocks.getTurnstileConfig.mockResolvedValueOnce({
        enabled: true,
        siteKey: "0x4AAAAAAA_site",
        secretKey: "0x4AAAAAAA_secret",
      });

      const response = await GET();
      expect(await readJson(response)).toEqual({
        status: 200,
        body: {
          configured: true,
          enabled: true,
          config: {
            enabled: true,
            siteKey: "0x4AAAAAAA_site",
            hasSecretKey: true,
            secretKey: "••••••••",
          },
        },
      });
    });
  });

  describe("PATCH /api/settings/turnstile", () => {
    it("rejects enabling without siteKey or secretKey", async () => {
      mocks.getTurnstileConfig.mockResolvedValueOnce(null);

      const missingSite = await PATCH(
        new Request("https://local.test/api/settings/turnstile", {
          method: "PATCH",
          body: JSON.stringify({ enabled: true, siteKey: "", secretKey: "0xsecret" }),
        })
      );
      expect(await readJson(missingSite)).toEqual({
        status: 400,
        body: { error: "启用 Turnstile 前请填写 Site Key", code: "BAD_REQUEST" },
      });

      mocks.getTurnstileConfig.mockResolvedValueOnce(null);
      const missingSecret = await PATCH(
        new Request("https://local.test/api/settings/turnstile", {
          method: "PATCH",
          body: JSON.stringify({ enabled: true, siteKey: "0xsite", secretKey: "" }),
        })
      );
      expect(await readJson(missingSecret)).toEqual({
        status: 400,
        body: { error: "启用 Turnstile 前请填写 Secret Key", code: "BAD_REQUEST" },
      });
    });

    it("saves config and preserves existing secretKey when masked placeholder is submitted", async () => {
      mocks.getTurnstileConfig.mockResolvedValueOnce({
        enabled: false,
        siteKey: "0xold",
        secretKey: "0xexisting_secret",
      });

      const response = await PATCH(
        new Request("https://local.test/api/settings/turnstile", {
          method: "PATCH",
          body: JSON.stringify({
            enabled: true,
            siteKey: "0xnew_site",
            secretKey: "••••••••",
          }),
        })
      );

      expect(await readJson(response)).toEqual({
        status: 200,
        body: {
          success: true,
          configured: true,
          enabled: true,
          hasSecretKey: true,
          message: "Cloudflare Turnstile 人机验证配置已保存并启用",
        },
      });
      expect(mocks.saveTurnstileConfig).toHaveBeenCalledWith({
        enabled: true,
        siteKey: "0xnew_site",
        secretKey: "0xexisting_secret",
      });
    });

    it("allows saving disabled state without keys", async () => {
      mocks.getTurnstileConfig.mockResolvedValueOnce(null);

      const response = await PATCH(
        new Request("https://local.test/api/settings/turnstile", {
          method: "PATCH",
          body: JSON.stringify({ enabled: false, siteKey: "", secretKey: "" }),
        })
      );

      expect(await readJson(response)).toEqual({
        status: 200,
        body: {
          success: true,
          configured: false,
          enabled: false,
          hasSecretKey: false,
          message: "Cloudflare Turnstile 人机验证配置已保存（当前未启用）",
        },
      });
      expect(mocks.saveTurnstileConfig).toHaveBeenCalledWith({
        enabled: false,
        siteKey: "",
        secretKey: "",
      });
    });
  });

  describe("POST /api/settings/turnstile", () => {
    it("verifies a live token with resolved secretKey", async () => {
      mocks.getTurnstileConfig.mockResolvedValueOnce({
        enabled: false,
        siteKey: "0xsite",
        secretKey: "0xsaved_secret",
      });
      mocks.verifyTurnstileToken.mockResolvedValueOnce({ success: true });

      const response = await POST(
        new Request("https://local.test/api/settings/turnstile", {
          method: "POST",
          body: JSON.stringify({
            siteKey: "0xsite",
            secretKey: "••••••••",
            token: "test-token-123",
          }),
        })
      );

      expect(await readJson(response)).toEqual({
        status: 200,
        body: {
          success: true,
          message: "Turnstile 人机验证测试通过，Site Key 与 Secret Key 配置有效",
        },
      });
      expect(mocks.verifyTurnstileToken).toHaveBeenCalledWith("test-token-123", {
        remoteIp: null,
        config: {
          enabled: true,
          siteKey: "0xsite",
          secretKey: "0xsaved_secret",
        },
      });
    });

    it("returns 400 when test token verification fails", async () => {
      mocks.getTurnstileConfig.mockResolvedValueOnce(null);
      mocks.verifyTurnstileToken.mockResolvedValueOnce({
        success: false,
        error: "Turnstile 服务端密钥配置无效，请联系管理员检查设置",
      });

      const response = await POST(
        new Request("https://local.test/api/settings/turnstile", {
          method: "POST",
          body: JSON.stringify({
            siteKey: "0xsite",
            secretKey: "0xbad_secret",
            token: "test-token",
          }),
        })
      );

      expect(await readJson(response)).toEqual({
        status: 400,
        body: {
          error: "Turnstile 服务端密钥配置无效，请联系管理员检查设置",
          code: "BAD_REQUEST",
        },
      });
    });
  });
});
