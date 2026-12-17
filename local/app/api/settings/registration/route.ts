import { NextResponse } from "next/server";
import { withSystemAdmin } from "@local/lib/api-auth";
import {
  apiError,
  jsonBodyError,
  LOCAL_JSON_BODY_LIMITS,
  readJsonBody,
} from "@local/lib/http";
import {
  getRegistrationPolicy,
  saveRegistrationPolicy,
} from "@local/lib/registration-settings";

export const dynamic = "force-dynamic";

const FORBIDDEN_MESSAGE = "仅系统管理员可查看或修改开放注册策略";

export async function GET() {
  return withSystemAdmin(async () => {
    const policy = await getRegistrationPolicy();
    return NextResponse.json(policy);
  }, FORBIDDEN_MESSAGE);
}

export async function PATCH(request: Request) {
  return withSystemAdmin(async () => {
    const parsedBody = await readJsonBody(request, LOCAL_JSON_BODY_LIMITS.small);
    if (!parsedBody.ok) return jsonBodyError(parsedBody);
    const body = parsedBody.value;

    const allowPublicRegistration =
      body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>).allowPublicRegistration
        : undefined;

    if (typeof allowPublicRegistration !== "boolean") {
      return apiError("请提供有效的 allowPublicRegistration 布尔值", "BAD_REQUEST", 400);
    }

    const saved = await saveRegistrationPolicy({ allowPublicRegistration });
    return NextResponse.json({
      success: true,
      allowPublicRegistration: saved.allowPublicRegistration,
      message: saved.allowPublicRegistration
        ? "已开启开放注册"
        : "已关闭开放注册，仅允许现有账号登录或由管理员创建账号",
    });
  }, FORBIDDEN_MESSAGE);
}
