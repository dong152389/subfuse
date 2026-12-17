import { getCurrentAdmin, isSystemAdmin, type CurrentAdmin } from "@local/lib/auth";
import { apiError } from "@local/lib/http";

type AdminResponseHandler = (admin: CurrentAdmin) => Response | Promise<Response>;

export function localAdminRequiredResponse(): Response {
  return apiError("Authentication required.", "UNAUTHORIZED", 401);
}

export async function getOptionalCurrentAdmin(): Promise<CurrentAdmin | null> {
  return getCurrentAdmin();
}

export async function withCurrentAdmin(handler: AdminResponseHandler): Promise<Response> {
  const admin = await getCurrentAdmin();
  if (!admin) return localAdminRequiredResponse();
  return handler(admin);
}

export async function withSystemAdmin(
  handler: AdminResponseHandler,
  forbiddenMessage = "仅系统管理员可执行此操作"
): Promise<Response> {
  return withCurrentAdmin(async (admin) => {
    if (!(await isSystemAdmin(admin.id))) {
      return apiError(forbiddenMessage, "FORBIDDEN", 403);
    }
    return handler(admin);
  });
}
