import { prisma } from "./prisma";

export const REGISTRATION_POLICY_SETTING_KEY = "registration_policy_v1";
export const REGISTRATION_CLOSED_MESSAGE = "管理员已关闭开放注册，请联系管理员创建账号";

export interface RegistrationPolicy {
  allowPublicRegistration: boolean;
}

export const DEFAULT_REGISTRATION_POLICY: RegistrationPolicy = {
  allowPublicRegistration: true,
};

export async function getRegistrationPolicy(): Promise<RegistrationPolicy> {
  if (typeof prisma?.systemSetting?.findUnique !== "function") {
    return { ...DEFAULT_REGISTRATION_POLICY };
  }
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: REGISTRATION_POLICY_SETTING_KEY },
      select: { value: true },
    });
    if (!row?.value) {
      return { ...DEFAULT_REGISTRATION_POLICY };
    }
    const parsed = JSON.parse(row.value) as Partial<RegistrationPolicy> | null;
    if (!parsed || typeof parsed !== "object" || typeof parsed.allowPublicRegistration !== "boolean") {
      return { ...DEFAULT_REGISTRATION_POLICY };
    }
    return {
      allowPublicRegistration: parsed.allowPublicRegistration,
    };
  } catch {
    return { ...DEFAULT_REGISTRATION_POLICY };
  }
}

export async function isPublicRegistrationAllowed(): Promise<boolean> {
  const policy = await getRegistrationPolicy();
  return policy.allowPublicRegistration;
}

export async function saveRegistrationPolicy(policy: RegistrationPolicy): Promise<RegistrationPolicy> {
  const normalized: RegistrationPolicy = {
    allowPublicRegistration: Boolean(policy.allowPublicRegistration),
  };
  const serialized = JSON.stringify(normalized);
  await prisma.systemSetting.upsert({
    where: { key: REGISTRATION_POLICY_SETTING_KEY },
    create: {
      key: REGISTRATION_POLICY_SETTING_KEY,
      value: serialized,
    },
    update: {
      value: serialized,
    },
  });
  return normalized;
}
