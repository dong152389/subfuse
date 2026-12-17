import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

vi.mock("@local/lib/prisma", () => ({
  prisma: mocks.prisma,
}));

import {
  DEFAULT_REGISTRATION_POLICY,
  getRegistrationPolicy,
  isPublicRegistrationAllowed,
  REGISTRATION_POLICY_SETTING_KEY,
  saveRegistrationPolicy,
} from "./registration-settings";

describe("registration-settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("defaults to open registration when unset or malformed", async () => {
    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce(null);
    await expect(getRegistrationPolicy()).resolves.toEqual(DEFAULT_REGISTRATION_POLICY);
    await expect(isPublicRegistrationAllowed()).resolves.toBe(true);

    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({ value: "{invalid json" });
    await expect(getRegistrationPolicy()).resolves.toEqual({ allowPublicRegistration: true });

    mocks.prisma.systemSetting.findUnique.mockResolvedValueOnce({ value: JSON.stringify({ other: 123 }) });
    await expect(getRegistrationPolicy()).resolves.toEqual({ allowPublicRegistration: true });
  });

  it("reads and persists disabled registration policy", async () => {
    mocks.prisma.systemSetting.findUnique.mockResolvedValue({
      value: JSON.stringify({ allowPublicRegistration: false }),
    });
    await expect(getRegistrationPolicy()).resolves.toEqual({ allowPublicRegistration: false });
    await expect(isPublicRegistrationAllowed()).resolves.toBe(false);

    mocks.prisma.systemSetting.upsert.mockResolvedValueOnce({});
    const saved = await saveRegistrationPolicy({ allowPublicRegistration: false });
    expect(saved).toEqual({ allowPublicRegistration: false });
    expect(mocks.prisma.systemSetting.upsert).toHaveBeenCalledWith({
      where: { key: REGISTRATION_POLICY_SETTING_KEY },
      create: {
        key: REGISTRATION_POLICY_SETTING_KEY,
        value: JSON.stringify({ allowPublicRegistration: false }),
      },
      update: {
        value: JSON.stringify({ allowPublicRegistration: false }),
      },
    });
  });
});
