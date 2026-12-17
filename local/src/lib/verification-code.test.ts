import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    verificationCode: {
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("./prisma", () => ({
  prisma: mocks.prisma,
}));

import { createVerificationCode, verifyVerificationCode } from "./verification-code";

describe("verification code lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.verificationCode.deleteMany.mockResolvedValue({ count: 0 });
    mocks.prisma.verificationCode.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.verificationCode.create.mockResolvedValue({ id: "vc-1" });
  });

  it("purges expired codes and invalidates prior unused codes before creating a new one", async () => {
    const code = await createVerificationCode("Alice@Example.com", "register");

    expect(code).toMatch(/^\d{6}$/);
    expect(mocks.prisma.verificationCode.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: expect.any(Date) } },
    });
    expect(mocks.prisma.verificationCode.updateMany).toHaveBeenCalledWith({
      where: { target: "alice@example.com", purpose: "register", usedAt: null },
      data: { usedAt: expect.any(Date) },
    });
    expect(mocks.prisma.verificationCode.create).toHaveBeenCalledWith({
      data: {
        target: "alice@example.com",
        code,
        purpose: "register",
        expiresAt: expect.any(Date),
      },
    });
  });

  it("atomically claims a verification code once and rejects concurrent replays", async () => {
    mocks.prisma.verificationCode.findFirst.mockResolvedValue({ id: "vc-1" });
    mocks.prisma.verificationCode.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await expect(verifyVerificationCode("Alice@Example.com", "register", "123456")).resolves.toEqual({
      valid: true,
    });
    expect(mocks.prisma.verificationCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: "vc-1",
        usedAt: null,
        expiresAt: { gt: expect.any(Date) },
      },
      data: { usedAt: expect.any(Date) },
    });

    await expect(verifyVerificationCode("Alice@Example.com", "register", "123456")).resolves.toEqual({
      valid: false,
      error: "验证码无效或已过期，请重新获取",
    });
  });
});
