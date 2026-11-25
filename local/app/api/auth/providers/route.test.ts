import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isSmtpConfigured: vi.fn(async () => false),
  getEmailWhitelistSuffixes: vi.fn(async () => [] as string[]),
  isGitHubOAuthEnabled: vi.fn(async () => false),
  getActiveTurnstileConfig: vi.fn(async () => null as { enabled: boolean; siteKey: string; secretKey: string } | null),
}));

vi.mock("@local/lib/email-service", () => ({
  isSmtpConfigured: mocks.isSmtpConfigured,
  getEmailWhitelistSuffixes: mocks.getEmailWhitelistSuffixes,
}));

vi.mock("@local/lib/github-oauth", () => ({
  isGitHubOAuthEnabled: mocks.isGitHubOAuthEnabled,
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
  });

  it("returns disabled Turnstile state when not active", async () => {
    const res = await GET();
    expect(await res.json()).toEqual({
      emailEnabled: false,
      githubEnabled: false,
      emailWhitelistSuffixes: [],
      turnstileEnabled: false,
      turnstileSiteKey: "",
    });
  });

  it("exposes Turnstile siteKey when active without leaking secretKey", async () => {
    mocks.isSmtpConfigured.mockResolvedValueOnce(true);
    mocks.isGitHubOAuthEnabled.mockResolvedValueOnce(true);
    mocks.getEmailWhitelistSuffixes.mockResolvedValueOnce(["@example.com"]);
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
    });
    expect(JSON.stringify(payload)).not.toContain("0x4AAAAAAA_private_secret_key");
  });
});
