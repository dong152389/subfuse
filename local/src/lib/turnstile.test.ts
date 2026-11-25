import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
  encryptJson: vi.fn((val: unknown) => JSON.stringify(val)),
  decryptJson: vi.fn((raw: string | null | undefined, fallback: unknown) => {
    if (!raw) return fallback;
    return JSON.parse(raw);
  }),
}));

vi.mock("./prisma", () => ({ prisma: mocks.prisma }));
vi.mock("./crypto", () => ({
  encryptJson: mocks.encryptJson,
  decryptJson: mocks.decryptJson,
}));

import {
  enforceTurnstileVerification,
  getActiveTurnstileConfig,
  getTrustedTurnstileClientIp,
  getTurnstileConfig,
  saveTurnstileConfig,
  verifyTurnstileToken,
} from "./turnstile";

const originalEnv = {
  TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  TURNSTILE_ENABLED: process.env.TURNSTILE_ENABLED,
  TRUST_PROXY_HEADERS: process.env.TRUST_PROXY_HEADERS,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("turnstile service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    restoreEnv();
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_ENABLED;
    delete process.env.TRUST_PROXY_HEADERS;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    restoreEnv();
  });

  it("reads config from SystemSetting and falls back to env vars", async () => {
    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce(null);
    await expect(getTurnstileConfig()).resolves.toBeNull();

    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({
      key: "turnstile_config",
      value: JSON.stringify({ enabled: true, siteKey: "0xsite", secretKey: "0xsecret" }),
    });
    await expect(getTurnstileConfig()).resolves.toEqual({
      enabled: true,
      siteKey: "0xsite",
      secretKey: "0xsecret",
    });

    process.env.TURNSTILE_SITE_KEY = "env-site";
    process.env.TURNSTILE_SECRET_KEY = "env-secret";
    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce(null);
    await expect(getActiveTurnstileConfig()).resolves.toEqual({
      enabled: true,
      siteKey: "env-site",
      secretKey: "env-secret",
    });

    process.env.TURNSTILE_ENABLED = "false";
    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce(null);
    await expect(getActiveTurnstileConfig()).resolves.toBeNull();
  });

  it("treats disabled or incomplete DB configs as inactive", async () => {
    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({
      key: "turnstile_config",
      value: JSON.stringify({ enabled: false, siteKey: "0xsite", secretKey: "0xsecret" }),
    });
    await expect(getActiveTurnstileConfig()).resolves.toBeNull();

    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({
      key: "turnstile_config",
      value: JSON.stringify({ enabled: true, siteKey: "0xsite", secretKey: "" }),
    });
    await expect(getActiveTurnstileConfig()).resolves.toBeNull();
  });

  it("saves encrypted Turnstile config into SystemSetting", async () => {
    await saveTurnstileConfig({
      enabled: true,
      siteKey: " 0xsite ",
      secretKey: " 0xsecret ",
    });

    expect(mocks.encryptJson).toHaveBeenCalledWith({
      enabled: true,
      siteKey: "0xsite",
      secretKey: "0xsecret",
    });
    expect(mocks.prisma.systemSetting.upsert).toHaveBeenCalledWith({
      where: { key: "turnstile_config" },
      update: { value: JSON.stringify({ enabled: true, siteKey: "0xsite", secretKey: "0xsecret" }) },
      create: {
        key: "turnstile_config",
        value: JSON.stringify({ enabled: true, siteKey: "0xsite", secretKey: "0xsecret" }),
      },
    });
  });

  it("verifies token via Cloudflare siteverify and maps error codes", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const ok = await verifyTurnstileToken("valid-token", {
      remoteIp: "203.0.113.10",
      config: { enabled: true, siteKey: "0xsite", secretKey: "0xsecret" },
    });
    expect(ok).toEqual({ success: true });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({
        method: "POST",
        body: "secret=0xsecret&response=valid-token&remoteip=203.0.113.10",
      })
    );

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, "error-codes": ["timeout-or-duplicate"] }), { status: 200 })
    );
    const expired = await verifyTurnstileToken("stale-token", {
      config: { enabled: true, siteKey: "0xsite", secretKey: "0xsecret" },
    });
    expect(expired).toEqual({
      success: false,
      error: "人机验证已过期或重复提交，请重新验证后再试",
      errorCodes: ["timeout-or-duplicate"],
    });

    const empty = await verifyTurnstileToken("  ", {
      config: { enabled: true, siteKey: "0xsite", secretKey: "0xsecret" },
    });
    expect(empty).toEqual({ success: false, error: "请先完成人机验证" });
  });

  it("extracts trusted client IP only when runtime ip or TRUST_PROXY_HEADERS=true", () => {
    const reqWithoutTrust = new Request("https://local.test", {
      headers: { "cf-connecting-ip": "198.51.100.2" },
    });
    expect(getTrustedTurnstileClientIp(reqWithoutTrust)).toBeNull();

    process.env.TRUST_PROXY_HEADERS = "true";
    expect(getTrustedTurnstileClientIp(reqWithoutTrust)).toBe("198.51.100.2");
  });

  it("enforces Turnstile verification on requests only when enabled", async () => {
    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce(null);
    await expect(
      enforceTurnstileVerification(new Request("https://local.test", { method: "POST" }), {})
    ).resolves.toBeNull();

    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({
      key: "turnstile_config",
      value: JSON.stringify({ enabled: true, siteKey: "0xsite", secretKey: "0xsecret" }),
    });
    const missingTokenRes = await enforceTurnstileVerification(
      new Request("https://local.test", { method: "POST" }),
      {}
    );
    expect(missingTokenRes?.status).toBe(400);
    expect(await missingTokenRes?.json()).toEqual({
      error: "请先完成人机验证",
      code: "BAD_REQUEST",
    });

    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({
      key: "turnstile_config",
      value: JSON.stringify({ enabled: true, siteKey: "0xsite", secretKey: "0xsecret" }),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }))
    );
    await expect(
      enforceTurnstileVerification(new Request("https://local.test", { method: "POST" }), {
        turnstileToken: "good-token",
      })
    ).resolves.toBeNull();
  });
});
