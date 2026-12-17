import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentAdmin: vi.fn(),
  isSystemAdmin: vi.fn(),
  getRegistrationPolicy: vi.fn(async () => ({ allowPublicRegistration: true })),
  saveRegistrationPolicy: vi.fn(async (policy: { allowPublicRegistration: boolean }) => policy),
}));

vi.mock("@local/lib/auth", () => ({
  getCurrentAdmin: mocks.getCurrentAdmin,
  isSystemAdmin: mocks.isSystemAdmin,
}));

vi.mock("@local/lib/registration-settings", () => ({
  getRegistrationPolicy: mocks.getRegistrationPolicy,
  saveRegistrationPolicy: mocks.saveRegistrationPolicy,
}));

import { GET, PATCH } from "./route";

async function readJson(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("/api/settings/registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentAdmin.mockResolvedValue({ id: "admin-1", username: "root", isAdmin: true });
    mocks.isSystemAdmin.mockResolvedValue(true);
    mocks.getRegistrationPolicy.mockResolvedValue({ allowPublicRegistration: true });
  });

  it("requires system admin privileges", async () => {
    mocks.getCurrentAdmin.mockResolvedValueOnce(null);
    expect((await GET()).status).toBe(401);

    mocks.isSystemAdmin.mockResolvedValueOnce(false);
    const forbidden = await PATCH(
      new Request("https://local.test/api/settings/registration", {
        method: "PATCH",
        body: JSON.stringify({ allowPublicRegistration: false }),
      })
    );
    expect(forbidden.status).toBe(403);
  });

  it("reads and updates registration policy for system admins", async () => {
    mocks.getRegistrationPolicy.mockResolvedValueOnce({ allowPublicRegistration: false });
    expect(await readJson(await GET())).toEqual({
      status: 200,
      body: { allowPublicRegistration: false },
    });

    const bad = await PATCH(
      new Request("https://local.test/api/settings/registration", {
        method: "PATCH",
        body: JSON.stringify({ allowPublicRegistration: "yes" }),
      })
    );
    expect(bad.status).toBe(400);

    const ok = await PATCH(
      new Request("https://local.test/api/settings/registration", {
        method: "PATCH",
        body: JSON.stringify({ allowPublicRegistration: false }),
      })
    );
    expect(await readJson(ok)).toEqual({
      status: 200,
      body: {
        success: true,
        allowPublicRegistration: false,
        message: "已关闭开放注册，仅允许现有账号登录或由管理员创建账号",
      },
    });
    expect(mocks.saveRegistrationPolicy).toHaveBeenCalledWith({ allowPublicRegistration: false });
  });
});
