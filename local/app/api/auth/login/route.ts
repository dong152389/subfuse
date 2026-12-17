import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { apiError, getStringField, jsonBodyError, LOCAL_JSON_BODY_LIMITS, readJsonBody } from "@local/lib/http";
import { prisma } from "@local/lib/prisma";
import { sessionCookieOptions, signSession, SESSION_COOKIE } from "@local/lib/session";
import {
  consumeLocalRateLimit,
  getTrustedClientRateLimitKey,
  hashLocalRateLimitKey,
  localRateLimitResponse,
  resetLocalRateLimit,
} from "@local/lib/rate-limit";
import { enforceTurnstileVerification } from "@local/lib/turnstile";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  const clientKey = getTrustedClientRateLimitKey(request);
  if (clientKey) {
    const clientLimit = consumeLocalRateLimit("auth-login-client", clientKey, {
      limit: 30,
      windowMs: LOGIN_WINDOW_MS,
    });
    if (!clientLimit.allowed) {
      return localRateLimitResponse("Too many login attempts. Try again later.", clientLimit.retryAfterSeconds);
    }
  }

  const parsedBody = await readJsonBody(request, LOCAL_JSON_BODY_LIMITS.small);
  if (!parsedBody.ok) return jsonBodyError(parsedBody);
  const body = parsedBody.value;

  const username = (getStringField(body, "username") || getStringField(body, "identifier")).trim();
  const password = getStringField(body, "password");
  const usernameLimitKey = hashLocalRateLimitKey(username.toLowerCase() || "missing");
  const usernameLimit = consumeLocalRateLimit("auth-login-username", usernameLimitKey, {
    limit: 8,
    windowMs: LOGIN_WINDOW_MS,
  });
  if (!usernameLimit.allowed) {
    return localRateLimitResponse("Too many login attempts. Try again later.", usernameLimit.retryAfterSeconds);
  }

  const turnstileError = await enforceTurnstileVerification(request, body);
  if (turnstileError) return turnstileError;

  const selectFields = {
    id: true,
    username: true,
    passwordHash: true,
    sessionVersion: true,
    isBanned: true,
    banReason: true,
  } as const;
  let admin = null;
  if (username) {
    if (username.includes("@")) {
      admin = await prisma.localAdmin.findUnique({
        where: { email: username.toLowerCase() },
        select: selectFields,
      });
    }
    if (!admin) {
      admin = await prisma.localAdmin.findUnique({
        where: { username },
        select: selectFields,
      });
    }
  }
  const valid = admin && admin.passwordHash ? await bcrypt.compare(password, admin.passwordHash) : false;
  if (!admin || !valid) {
    return apiError("Invalid username or password.", "UNAUTHORIZED", 401);
  }

  if (admin.isBanned) {
    const reasonMsg = admin.banReason ? ` 原因：${admin.banReason}` : "";
    return apiError(`该账号已被管理员封禁，无法登录。${reasonMsg}`, "FORBIDDEN", 403);
  }

  resetLocalRateLimit("auth-login-username", usernameLimitKey);

  await prisma.localAdmin.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
  const sessionVersion = typeof admin.sessionVersion === "number" ? admin.sessionVersion : 0;
  const response = NextResponse.json({ success: true, user: { id: admin.id, username: admin.username } });
  response.cookies.set(
    SESSION_COOKIE,
    await signSession({
      adminId: admin.id,
      username: admin.username,
      ...(sessionVersion > 0 ? { sessionVersion } : {}),
    }),
    sessionCookieOptions()
  );
  return response;
}
