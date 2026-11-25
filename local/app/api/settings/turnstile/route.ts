import { NextResponse } from "next/server";
import { withCurrentAdmin } from "@local/lib/api-auth";
import { isSystemAdmin } from "@local/lib/auth";
import {
  apiError,
  getBooleanField,
  getStringField,
  jsonBodyError,
  LOCAL_JSON_BODY_LIMITS,
  readJsonBody,
} from "@local/lib/http";
import {
  getActiveTurnstileConfig,
  getTrustedTurnstileClientIp,
  getTurnstileConfig,
  saveTurnstileConfig,
  verifyTurnstileToken,
  type TurnstileConfig,
} from "@local/lib/turnstile";

const SECRET_MASK = "••••••••";
const MAX_KEY_LENGTH = 256;

export const dynamic = "force-dynamic";

function isValidTurnstileKeyFormat(key: string): boolean {
  return key.length <= MAX_KEY_LENGTH && !/\s/.test(key);
}

export async function GET() {
  return withCurrentAdmin(async (admin) => {
    const isAdmin = await isSystemAdmin(admin.id);
    if (!isAdmin) {
      return apiError("仅系统管理员可查看 Turnstile 人机验证配置", "FORBIDDEN", 403);
    }

    const config = await getTurnstileConfig();
    const configured = Boolean(config?.siteKey && config?.secretKey);
    const enabled = Boolean(config?.enabled && configured);

    return NextResponse.json({
      configured,
      enabled,
      config: config
        ? {
            enabled: config.enabled,
            siteKey: config.siteKey,
            hasSecretKey: Boolean(config.secretKey),
            secretKey: config.secretKey ? SECRET_MASK : "",
          }
        : null,
    });
  });
}

export async function PATCH(request: Request) {
  return withCurrentAdmin(async (admin) => {
    const isAdmin = await isSystemAdmin(admin.id);
    if (!isAdmin) {
      return apiError("仅系统管理员可修改 Turnstile 人机验证配置", "FORBIDDEN", 403);
    }

    const parsedBody = await readJsonBody(request, LOCAL_JSON_BODY_LIMITS.small);
    if (!parsedBody.ok) return jsonBodyError(parsedBody);
    const body = parsedBody.value;

    const enabled = getBooleanField(body, "enabled");
    const siteKey = getStringField(body, "siteKey").trim();
    const inputSecretKey = getStringField(body, "secretKey").trim();

    if (siteKey && !isValidTurnstileKeyFormat(siteKey)) {
      return apiError("Site Key 格式无效，请勿包含空白字符", "BAD_REQUEST", 400);
    }
    if (inputSecretKey && inputSecretKey !== SECRET_MASK && !isValidTurnstileKeyFormat(inputSecretKey)) {
      return apiError("Secret Key 格式无效，请勿包含空白字符", "BAD_REQUEST", 400);
    }

    const currentConfig = await getTurnstileConfig();
    const secretKey =
      !enabled && !siteKey && !inputSecretKey
        ? ""
        : inputSecretKey && inputSecretKey !== SECRET_MASK
        ? inputSecretKey
        : currentConfig?.secretKey || "";

    if (enabled) {
      if (!siteKey) {
        return apiError("启用 Turnstile 前请填写 Site Key", "BAD_REQUEST", 400);
      }
      if (!secretKey) {
        return apiError("启用 Turnstile 前请填写 Secret Key", "BAD_REQUEST", 400);
      }
    }

    const nextConfig: TurnstileConfig = {
      enabled,
      siteKey,
      secretKey,
    };

    await saveTurnstileConfig(nextConfig);

    const configured = Boolean(siteKey && secretKey);
    return NextResponse.json({
      success: true,
      configured,
      enabled: Boolean(enabled && configured),
      hasSecretKey: Boolean(secretKey),
      message: enabled
        ? "Cloudflare Turnstile 人机验证配置已保存并启用"
        : "Cloudflare Turnstile 人机验证配置已保存（当前未启用）",
    });
  });
}

export async function POST(request: Request) {
  return withCurrentAdmin(async (admin) => {
    const isAdmin = await isSystemAdmin(admin.id);
    if (!isAdmin) {
      return apiError("仅系统管理员可执行测试", "FORBIDDEN", 403);
    }

    const parsedBody = await readJsonBody(request, LOCAL_JSON_BODY_LIMITS.small);
    if (!parsedBody.ok) return jsonBodyError(parsedBody);
    const body = parsedBody.value;

    const siteKey = getStringField(body, "siteKey").trim();
    const inputSecretKey = getStringField(body, "secretKey").trim();
    const token = getStringField(body, "token") || getStringField(body, "turnstileToken");

    const currentConfig = await getTurnstileConfig();
    const activeFallback = await getActiveTurnstileConfig();
    const resolvedSiteKey = siteKey || currentConfig?.siteKey || activeFallback?.siteKey || "";
    const resolvedSecretKey =
      inputSecretKey && inputSecretKey !== SECRET_MASK
        ? inputSecretKey
        : currentConfig?.secretKey || activeFallback?.secretKey || "";

    if (!resolvedSecretKey) {
      return apiError("请先填写或保存 Secret Key 后再进行验证测试", "BAD_REQUEST", 400);
    }
    if (!token) {
      return apiError("请先完成下方 Turnstile 验证组件", "BAD_REQUEST", 400);
    }

    const result = await verifyTurnstileToken(token, {
      remoteIp: getTrustedTurnstileClientIp(request),
      config: {
        enabled: true,
        siteKey: resolvedSiteKey,
        secretKey: resolvedSecretKey,
      },
    });

    if (!result.success) {
      return apiError(result.error || "Turnstile 校验测试失败", "BAD_REQUEST", 400);
    }

    return NextResponse.json({
      success: true,
      message: "Turnstile 人机验证测试通过，Site Key 与 Secret Key 配置有效",
    });
  });
}
