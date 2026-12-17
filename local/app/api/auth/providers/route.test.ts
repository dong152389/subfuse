import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isSmtpConfigured: vi.fn(async () => false),
  getEmailWhitelistSuffixes: vi.fn(async () => [] as string[]),
  isGitHubOAuthEnabled: vi.fn(async () => false),
  getActiveTurnstileConfig: vi.fn(async () => null as { enabled: boolean; siteKey: string; secretKey: string } | null),
  isPublicRegistrationAllowed: vi.fn(async () => true),
}));

vi.mock("@local/lib/email-service", () => ({
  isSmtpConfigured: mocks.isSmtpConfigured,
  getEmailWhitelistSuffixes: mocks.getEmailWhitelistSuffixes,
}));

vi.mock("@local/lib/github-oauth", () => ({
  isGitHubOAuthEnabled: mocks.isGitHubOAuthEnabled,
}));

vi.mock("@local/lib/registration-settings", () => ({
  isPublicRegistrationAllowed: mocks.isPublicRegistrationAllowed,
}));

vi.mock("@local/lib/turnstile", () => ({
  getActiveTurnstileConfig: mocks.getActiveTurnstileConfig,
}));

import { GET } from "./route";

describe("GET /api/auth/providers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSmtpConfigured.mockResolvedValue(false);
    mocks.getEmailWhitelistSuffixes.mockResolvedValue([]);
    mocks.isGitHubOAuthEnabled.mockResolvedValue(false);
    mocks.getActiveTurnstileConfig.mockResolvedValue(null);
    mocks.isPublicRegistrationAllowed.mockResolvedValue(true);
  });

  it("returns disabled Turnstile state when not active", async () => {
    const res = await GET();
    expect(await res.json()).toEqual({
      emailEnabled: false,
      githubEnabled: false,
      emailWhitelistSuffixes: [],
      turnstileEnabled: false,
      turnstileSiteKey: "",
      registrationEnabled: true,
    });
  });

  it("exposes Turnstile siteKey and closed registration flag without leaking secretKey", async () => {
    mocks.isSmtpConfigured.mockResolvedValueOnce(true);
    mocks.isGitHubOAuthEnabled.mockResolvedValueOnce(true);
    mocks.getEmailWhitelistSuffixes.mockResolvedValueOnce(["@example.com"]);
    mocks.isPublicRegistrationAllowed.mockResolvedValueOnce(false);
    mocks.getActiveTurnstileConfig.mockResolvedValueOnce({
      enabled: true,
      siteKey: "0x4AAAAAAA_public_site_key",
      secretKey: "0x4AAAAAAA_private_secret_key",
    });

    const res = await GET();
    const payload = await res.json();
    expect(payload).toEqual({
      emailEnabled: true,
      githubEnabled: true,
      emailWhitelistSuffixes: ["@example.com"],
      turnstileEnabled: true,
      turnstileSiteKey: "0x4AAAAAAA_public_site_key",
      registrationEnabled: false,
    });
    expect(JSON.stringify(payload)).not.toContain("0x4AAAAAAA_private_secret_key");
  });
});
