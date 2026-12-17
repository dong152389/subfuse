import { withSystemAdmin } from "@local/lib/api-auth";
import { apiError, json, jsonBodyError, LOCAL_JSON_BODY_LIMITS, readJsonBody } from "@local/lib/http";
import { prisma } from "@local/lib/prisma";

const FORBIDDEN_MESSAGE = "仅系统管理员可管理订阅源安全设置";

export async function GET() {
  return withSystemAdmin(async (admin) => {
    const settings = await prisma.localAdmin.findUnique({
      where: { id: admin.id },
      select: { allowUnsafeSubscriptionSources: true },
    });

    if (!settings) return apiError("Local admin not found.", "NOT_FOUND", 404);
    return json(settings);
  }, FORBIDDEN_MESSAGE);
}

export async function PATCH(request: Request) {
  return withSystemAdmin(async (admin) => {
    const parsedBody = await readJsonBody(request, LOCAL_JSON_BODY_LIMITS.small);
    if (!parsedBody.ok) return jsonBodyError(parsedBody);
    const body = parsedBody.value;

    const allowUnsafeSubscriptionSources =
      typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>).allowUnsafeSubscriptionSources
        : undefined;
    if (typeof allowUnsafeSubscriptionSources !== "boolean") {
      return apiError("allowUnsafeSubscriptionSources must be a boolean.", "VALIDATION_ERROR", 400);
    }

    const settings = await prisma.localAdmin.update({
      where: { id: admin.id },
      data: { allowUnsafeSubscriptionSources },
      select: { allowUnsafeSubscriptionSources: true },
    });

    return json(settings);
  }, FORBIDDEN_MESSAGE);
}
