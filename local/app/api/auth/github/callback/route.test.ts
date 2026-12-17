import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentAdmin: vi.fn(),
  isSetupRequired: vi.fn(async () => false),
  fetchGitHubUser: vi.fn(),
  getGitHubOAuthConfig: vi.fn(async () => ({ clientId: "cid", clientSecret: "csec" })),
  resolveGitHubOAuthUrls: vi.fn(() => ({
    baseUrl: "https://local.test",
    redirectUri: "https://local.test/api/auth/github/callback",
  })),
  signGitHubBindTicket: vi.fn(),
  verifyGitHubOAuthState: vi.fn(),
  prisma: {
    localAdmin: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
  signSession: vi.fn(async () => "signed-session"),
  sessionCookieOptions: vi.fn(() => ({ httpOnly: true, path: "/" })),
}));

vi.mock("@local/lib/auth", () => ({
  getCurrentAdmin: mocks.getCurrentAdmin,
  isSetupRequired: mocks.isSetupRequired,
}));

vi.mock("@local/lib/github-oauth", () => ({
  fetchGitHubUser: mocks.fetchGitHubUser,
  getGitHubOAuthConfig: mocks.getGitHubOAuthConfig,
  resolveGitHubOAuthUrls: mocks.resolveGitHubOAuthUrls,
  signGitHubBindTicket: mocks.signGitHubBindTicket,
  verifyGitHubOAuthState: mocks.verifyGitHubOAuthState,
}));

vi.mock("@local/lib/prisma", () => ({
  prisma: mocks.prisma,
}));

vi.mock("@local/lib/session", () => ({
  SESSION_COOKIE: "subfuse_local_session",
  sessionCookieOptions: mocks.sessionCookieOptions,
  signSession: mocks.signSession,
}));

import { GET } from "./route";

describe("GET /api/auth/github/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSetupRequired.mockResolvedValue(false);
    mocks.verifyGitHubOAuthState.mockResolvedValue({ action: "login" });
  });

  it("rejects missing or invalid OAuth state before exchanging code", async () => {
    mocks.verifyGitHubOAuthState.mockResolvedValueOnce(null);

    const response = await GET(new Request("https://local.test/api/auth/github/callback?code=abc&state=bad"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("https://local.test/login?error=");
    expect(mocks.fetchGitHubUser).not.toHaveBeenCalled();
  });

  it("blocks login callback before initial admin setup completes", async () => {
    mocks.isSetupRequired.mockResolvedValueOnce(true);

    const response = await GET(new Request("https://local.test/api/auth/github/callback?code=abc&state=ok"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("https://local.test/login?error=");
    expect(mocks.fetchGitHubUser).not.toHaveBeenCalled();
  });

  it("forwards non-zero sessionVersion when signing in an existing GitHub user", async () => {
    mocks.fetchGitHubUser.mockResolvedValueOnce({
      id: "gh-1",
      login: "octo",
      avatar_url: "https://avatar.test/1.png",
      email: "octo@example.com",
    });
    mocks.prisma.localAdmin.findUnique.mockResolvedValueOnce({
      id: "user-1",
      username: "octo",
      sessionVersion: 5,
      isBanned: false,
      banReason: null,
    });
    mocks.prisma.localAdmin.update.mockResolvedValueOnce({});

    const response = await GET(new Request("https://local.test/api/auth/github/callback?code=abc&state=ok"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://local.test/dashboard");
    expect(mocks.signSession).toHaveBeenCalledWith({
      adminId: "user-1",
      username: "octo",
      sessionVersion: 5,
    });
  });
});
