import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import {
  LOCAL_ADMIN_PASSWORD_MIN_LENGTH,
  USER_CREDENTIAL_MESSAGES,
  USER_PASSWORD_MIN_LENGTH,
} from "@local/lib/admin-credentials";
import { withCurrentAdmin } from "@local/lib/api-auth";
import { isSystemAdmin } from "@local/lib/auth";
import {
  apiError,
  getStringField,
  jsonBodyError,
  LOCAL_JSON_BODY_LIMITS,
  readJsonBody,
} from "@local/lib/http";
import { prisma } from "@local/lib/prisma";
import {
  consumeLocalRateLimit,
  hashLocalRateLimitKey,
  localRateLimitResponse,
  resetLocalRateLimit,
} from "@local/lib/rate-limit";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@local/lib/session";

export const dynamic = "force-dynamic";

const MAX_PASSWORD_LENGTH = 128;

export async function POST(request: Request) {
  return withCurrentAdmin(async (admin) => {
    const userLimitKey = hashLocalRateLimitKey(admin.id);
    const limit = consumeLocalRateLimit("change-password-user", userLimitKey, {
      limit: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!limit.allowed) {
      return localRateLimitResponse("修改密码尝试过于频繁，请稍后再试", limit.retryAfterSeconds);
    }

    const parsedBody = await readJsonBody(request, LOCAL_JSON_BODY_LIMITS.small);
    if (!parsedBody.ok) return jsonBodyError(parsedBody, USER_CREDENTIAL_MESSAGES.invalidJson);
    const body = parsedBody.value;

    const currentPassword = getStringField(body, "currentPassword");
    const newPassword = getStringField(body, "newPassword");
    const newPasswordConfirm = getStringField(body, "newPasswordConfirm");

    const isSysAdmin =
      typeof admin.isAdmin === "boolean" ? admin.isAdmin : await isSystemAdmin(admin.id);
    const minLength = isSysAdmin ? LOCAL_ADMIN_PASSWORD_MIN_LENGTH : USER_PASSWORD_MIN_LENGTH;

    if (newPassword.length < minLength) {
      return apiError(`新密码至少需要 ${minLength} 个字符`, "BAD_REQUEST", 400);
    }
    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      return apiError(`密码长度不能超过 ${MAX_PASSWORD_LENGTH} 个字符`, "BAD_REQUEST", 400);
    }
    if (newPassword !== newPasswordConfirm) {
      return apiError(USER_CREDENTIAL_MESSAGES.passwordMismatch, "BAD_REQUEST", 400);
    }

    const dbUser = await prisma.localAdmin.findUnique({
      where: { id: admin.id },
      select: {
        id: true,
        username: true,
        passwordHash: true,
        sessionVersion: true,
      },
    });
    if (!dbUser) {
      return apiError("账户不存在", "NOT_FOUND", 404);
    }

    const hadPassword = Boolean(dbUser.passwordHash);
    if (hadPassword) {
      if (!currentPassword) {
        return apiError("请输入当前密码", "BAD_REQUEST", 400);
      }
      const valid = await bcrypt.compare(currentPassword, dbUser.passwordHash!);
      if (!valid) {
        return apiError("当前密码不正确", "UNAUTHORIZED", 401);
      }
      if (newPassword === currentPassword) {
        return apiError("新密码不能与当前密码相同", "BAD_REQUEST", 400);
      }
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const updated = await prisma.localAdmin.update({
      where: { id: dbUser.id },
      data: {
        passwordHash,
        sessionVersion: { increment: 1 },
        updatedAt: new Date(),
      },
      select: {
        id: true,
        username: true,
        sessionVersion: true,
      },
    });

    resetLocalRateLimit("change-password-user", userLimitKey);

    const nextSessionVersion =
      typeof updated.sessionVersion === "number"
        ? updated.sessionVersion
        : (typeof dbUser.sessionVersion === "number" ? dbUser.sessionVersion : 0) + 1;

    const response = NextResponse.json({
      success: true,
      hasPassword: true,
      message: hadPassword ? "密码已修改，其他设备会话已失效" : "登录密码已设置",
    });
    response.cookies.set(
      SESSION_COOKIE,
      await signSession({
        adminId: updated.id,
        username: updated.username,
        sessionVersion: nextSessionVersion,
      }),
      sessionCookieOptions()
    );
    return response;
  });
}
