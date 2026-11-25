import { prisma } from "./prisma";
import { decryptJson, encryptJson } from "./crypto";
import { apiError, getStringField } from "./http";

export type TurnstileConfig = {
  enabled: boolean;
  siteKey: string;
  secretKey: string;
};

export type TurnstileVerifyResult = {
  success: boolean;
  error?: string;
  errorCodes?: string[];
};

const TURNSTILE_SETTING_KEY = "turnstile_config";
const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TURNSTILE_MAX_TOKEN_LENGTH = 4096;

/**
 * Extract trusted client IP without hashing, respecting TRUST_PROXY_HEADERS.
 */
export function getTrustedTurnstileClientIp(request: Request): string | null {
  const runtimeIp = (request as Request & { ip?: unknown }).ip;
  if (typeof runtimeIp === "string" && runtimeIp.trim()) {
    return runtimeIp.trim();
  }
  if (process.env.TRUST_PROXY_HEADERS !== "true") return null;

  const forwarded =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0] ||
    "";
  const normalized = forwarded.trim();
  return normalized || null;
}

function normalizeTurnstileConfig(raw: Partial<TurnstileConfig> | null | undefined): TurnstileConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const siteKey = typeof raw.siteKey === "string" ? raw.siteKey.trim() : "";
  const secretKey = typeof raw.secretKey === "string" ? raw.secretKey.trim() : "";
  const enabled = Boolean(raw.enabled);
  if (!siteKey && !secretKey && !enabled) return null;
  return { enabled, siteKey, secretKey };
}

/**
 * Retrieve Turnstile configuration from database or fallback to environment variables.
 */
export async function getTurnstileConfig(): Promise<TurnstileConfig | null> {
  if (typeof prisma?.systemSetting?.findUnique === "function") {
    try {
      const setting = await prisma.systemSetting.findUnique({
        where: { key: TURNSTILE_SETTING_KEY },
      });

      if (setting?.value) {
        const parsed = decryptJson<TurnstileConfig | null>(setting.value, null);
        const normalized = normalizeTurnstileConfig(parsed);
        if (normalized) return normalized;
        if (parsed && typeof parsed === "object" && parsed.enabled === false) {
          return { enabled: false, siteKey: "", secretKey: "" };
        }
      }
    } catch (error) {
      console.error("Failed to read Turnstile config from database:", error);
    }
  }

  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim() || "";
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim() || "";
  if (siteKey && secretKey) {
    return {
      enabled: process.env.TURNSTILE_ENABLED !== "false",
      siteKey,
      secretKey,
    };
  }

  return null;
}

/**
 * Return Turnstile config only when it is actively enabled and has both keys configured.
 */
export async function getActiveTurnstileConfig(): Promise<TurnstileConfig | null> {
  const config = await getTurnstileConfig();
  if (!config || !config.enabled || !config.siteKey || !config.secretKey) {
    return null;
  }
  return config;
}

export async function isTurnstileEnabled(): Promise<boolean> {
  return Boolean(await getActiveTurnstileConfig());
}

/**
 * Save Turnstile configuration to database (encrypted).
 */
export async function saveTurnstileConfig(config: TurnstileConfig): Promise<void> {
  const normalized: TurnstileConfig = {
    enabled: Boolean(config.enabled),
    siteKey: config.siteKey.trim(),
    secretKey: config.secretKey.trim(),
  };
  const encrypted = encryptJson(normalized);
  await prisma.systemSetting.upsert({
    where: { key: TURNSTILE_SETTING_KEY },
    update: { value: encrypted },
    create: { key: TURNSTILE_SETTING_KEY, value: encrypted },
  });
}

function mapTurnstileErrorCodes(errorCodes: string[]): string {
  if (errorCodes.includes("timeout-or-duplicate")) {
    return "人机验证已过期或重复提交，请重新验证后再试";
  }
  if (errorCodes.includes("invalid-input-response") || errorCodes.includes("missing-input-response")) {
    return "人机验证无效，请重新完成验证";
  }
  if (errorCodes.includes("invalid-input-secret") || errorCodes.includes("missing-input-secret")) {
    return "Turnstile 服务端密钥配置无效，请联系管理员检查设置";
  }
  if (errorCodes.includes("bad-request")) {
    return "人机验证请求参数异常，请刷新页面后重试";
  }
  return "人机验证未通过，请重试";
}

/**
 * Verify a Cloudflare Turnstile token against Cloudflare's siteverify endpoint.
 */
export async function verifyTurnstileToken(
  token: string,
  options?: { remoteIp?: string | null; config?: TurnstileConfig | null }
): Promise<TurnstileVerifyResult> {
  const trimmedToken = typeof token === "string" ? token.trim() : "";
  if (!trimmedToken) {
    return { success: false, error: "请先完成人机验证" };
  }
  if (trimmedToken.length > TURNSTILE_MAX_TOKEN_LENGTH) {
    return { success: false, error: "人机验证令牌格式无效，请重新验证" };
  }

  const config = options?.config ?? (await getActiveTurnstileConfig());
  if (!config || !config.secretKey) {
    return { success: false, error: "Turnstile 人机验证尚未配置" };
  }

  const params = new URLSearchParams();
  params.set("secret", config.secretKey);
  params.set("response", trimmedToken);
  if (options?.remoteIp) {
    params.set("remoteip", options.remoteIp);
  }

  try {
    const response = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return { success: false, error: "人机验证服务暂不可用，请稍后重试" };
    }

    const payload = (await response.json()) as {
      success?: boolean;
      "error-codes"?: unknown;
    };

    if (payload.success === true) {
      return { success: true };
    }

    const errorCodes = Array.isArray(payload["error-codes"])
      ? payload["error-codes"].filter((code): code is string => typeof code === "string")
      : [];

    return {
      success: false,
      error: mapTurnstileErrorCodes(errorCodes),
      errorCodes,
    };
  } catch (error) {
    console.error("Cloudflare Turnstile siteverify failed:", error);
    return { success: false, error: "无法连接 Cloudflare 验证服务，请稍后重试" };
  }
}

/**
 * Enforce Turnstile verification on a parsed JSON request body when Turnstile is enabled.
 * Returns null if Turnstile is disabled or verification succeeds, otherwise returns an error Response.
 */
export async function enforceTurnstileVerification(request: Request, body: unknown): Promise<Response | null> {
  const config = await getActiveTurnstileConfig();
  if (!config) return null;

  const token =
    getStringField(body, "turnstileToken") || getStringField(body, "cf-turnstile-response");
  if (!token) {
    return apiError("请先完成人机验证", "BAD_REQUEST", 400);
  }

  const result = await verifyTurnstileToken(token, {
    remoteIp: getTrustedTurnstileClientIp(request),
    config,
  });

  if (!result.success) {
    return apiError(result.error || "人机验证未通过，请重试", "FORBIDDEN", 403);
  }

  return null;
}
