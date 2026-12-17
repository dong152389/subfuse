import { NextResponse } from "next/server";
import {
  apiError,
  getStringField,
  jsonBodyError,
  LOCAL_JSON_BODY_LIMITS,
  readJsonBody,
} from "@local/lib/http";
import {
  consumeLocalRateLimit,
  getTrustedClientRateLimitKey,
  hashLocalRateLimitKey,
  localRateLimitResponse,
  resetLocalRateLimit,
} from "@local/lib/rate-limit";
import { isValidEmail, USER_CREDENTIAL_MESSAGES } from "@local/lib/admin-credentials";
import { isSetupRequired } from "@local/lib/auth";
import { prisma } from "@local/lib/prisma";
import { verifyGitHubBindTicket } from "@local/lib/github-oauth";
import { verifyVerificationCode } from "@local/lib/verification-code";
import { isEmailWhitelisted } from "@local/lib/email-service";
import { isPublicRegistrationAllowed, REGISTRATION_CLOSED_MESSAGE } from "@local/lib/registration-settings";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@local/lib/session";
import { enforceTurnstileVerification } from "@local/lib/turnstile";

export async function POST(request: Request) {
  const clientKey = getTrustedClientRateLimitKey(request);
  if (clientKey) {
    const limit = consumeLocalRateLimit("github-bind-client", clientKey, {
      limit: 15,
      windowMs: 15 * 60 * 1000,
    });
    if (!limit.allowed) {
      return localRateLimitResponse("操作过于频繁，请稍后再试", limit.retryAfterSeconds);
    }
  }

  if (await isSetupRequired()) {
    return apiError("系统尚未完成管理员初始化，请先通过初始化流程创建管理员账号", "FORBIDDEN", 403);
  }

  const parsedBody = await readJsonBody(request, LOCAL_JSON_BODY_LIMITS.small);
  if (!parsedBody.ok) return jsonBodyError(parsedBody);
  const body = parsedBody.value;

  const ticket = getStringField(body, "ticket").trim();
  const rawEmail = getStringField(body, "email");
  const email = rawEmail.trim().toLowerCase();
  const code = getStringField(body, "code").trim();
  const customUsername = getStringField(body, "username").trim();

  if (!ticket) {
    return apiError("缺少 GitHub 绑定凭证，请重新授权", "BAD_REQUEST", 400);
  }

  const ticketPayload = await verifyGitHubBindTicket(ticket);
  if (!ticketPayload) {
    return apiError("GitHub 授权凭证已过期或无效，请重新发起 GitHub 登录", "UNAUTHORIZED", 401);
  }

  if (!email || !isValidEmail(email)) {
    return apiError(USER_CREDENTIAL_MESSAGES.emailInvalid, "BAD_REQUEST", 400);
  }

  if (!code || code.length !== 6) {
    return apiError(USER_CREDENTIAL_MESSAGES.codeRequired, "BAD_REQUEST", 400);
  }

  const turnstileError = await enforceTurnstileVerification(request, body);
  if (turnstileError) return turnstileError;

  const verifyRateKey = hashLocalRateLimitKey(`github-bind-${email}`);
  const attemptLimit = consumeLocalRateLimit("github-bind-verify", verifyRateKey, {
    limit: 5,
    windowMs: 10 * 60 * 1000,
  });
  if (!attemptLimit.allowed) {
    return localRateLimitResponse("验证码尝试次数过多，请重新获取验证码", attemptLimit.retryAfterSeconds);
  }

  // Verify verification code
  const verifyResult = await verifyVerificationCode(email, "github_bind", code);
  if (!verifyResult.valid) {
    return apiError(verifyResult.error || "验证码错误或已过期", "UNAUTHORIZED", 401);
  }

  resetLocalRateLimit("github-bind-verify", verifyRateKey);

  // Check if this githubId was already bound in between
  const githubTaken = await prisma.localAdmin.findUnique({
    where: { githubId: ticketPayload.githubId },
    select: { id: true },
  });
  if (githubTaken) {
    return apiError("该 GitHub 账号已被其他账户绑定", "CONFLICT", 409);
  }

  // Check if a user with this email already exists
  const existingUser = await prisma.localAdmin.findFirst({
    where: { email },
    select: {
      id: true,
      username: true,
      avatarUrl: true,
      sessionVersion: true,
      isBanned: true,
      banReason: true,
      githubId: true,
      emailVerifiedAt: true,
    },
  });

  let authUser: { id: string; username: string; sessionVersion?: number };

  if (existingUser) {
    if (existingUser.isBanned) {
      const reasonMsg = existingUser.banReason ? ` 原因：${existingUser.banReason}` : "";
      return apiError(`该账号已被管理员封禁，无法登录。${reasonMsg}`, "FORBIDDEN", 403);
    }

    if (existingUser.githubId && existingUser.githubId !== ticketPayload.githubId) {
      return apiError("该邮箱对应的账号已绑定其他 GitHub 账号，如需更换请先在个人设置中解绑", "CONFLICT", 409);
    }

    // 绑定 GitHub 至已有邮箱账号：
    // 用户名严格以邮箱注册时填写的用户名为准（existingUser.username），不采用自定义用户名，也不采用 GitHub 昵称
    await prisma.localAdmin.update({
      where: { id: existingUser.id },
      data: {
        githubId: ticketPayload.githubId,
        githubUsername: ticketPayload.githubUsername,
        avatarUrl: existingUser.avatarUrl || ticketPayload.avatarUrl,
        emailVerifiedAt: existingUser.emailVerifiedAt || new Date(),
        lastLoginAt: new Date(),
      },
    });

    authUser = {
      id: existingUser.id,
      username: existingUser.username,
      sessionVersion: typeof existingUser.sessionVersion === "number" ? existingUser.sessionVersion : 0,
    };
  } else {
    if (!(await isPublicRegistrationAllowed())) {
      return apiError(REGISTRATION_CLOSED_MESSAGE, "FORBIDDEN", 403);
    }
    // Create new user
    const whitelist = await isEmailWhitelisted(email);
    if (!whitelist.allowed) {
      return apiError(
        `该邮箱后缀不在允许注册的范围内，仅允许以下后缀：${whitelist.suffixes.join("、")}`,
        "BAD_REQUEST",
        400
      );
    }
    let candidateUsername = customUsername || ticketPayload.githubUsername || "user";
    // Sanitize candidate username
    candidateUsername = candidateUsername.replace(/[^a-zA-Z0-9_\-一-龥]/g, "").slice(0, 32);
    if (candidateUsername.length < 3) {
      candidateUsername = `user_${Math.floor(1000 + Math.random() * 9000)}`;
    }

    // Ensure uniqueness
    let attempts = 0;
    while (attempts < 5) {
      const existing = await prisma.localAdmin.findUnique({
        where: { username: candidateUsername },
        select: { id: true },
      });
      if (!existing) break;
      candidateUsername = `${candidateUsername.slice(0, 24)}_${Math.floor(1000 + Math.random() * 9000)}`;
      attempts++;
    }

    const createdUser = await prisma.localAdmin.create({
      data: {
        username: candidateUsername,
        email,
        emailVerifiedAt: new Date(),
        githubId: ticketPayload.githubId,
        githubUsername: ticketPayload.githubUsername,
        avatarUrl: ticketPayload.avatarUrl,
        lastLoginAt: new Date(),
      },
      select: { id: true, username: true },
    });

    authUser = createdUser;
  }

  const response = NextResponse.json({
    success: true,
    user: { id: authUser.id, username: authUser.username },
  });

  const sessionVersion = typeof authUser.sessionVersion === "number" ? authUser.sessionVersion : 0;
  response.cookies.set(
    SESSION_COOKIE,
    await signSession({
      adminId: authUser.id,
      username: authUser.username,
      ...(sessionVersion > 0 ? { sessionVersion } : {}),
    }),
    sessionCookieOptions()
  );

  return response;
}
