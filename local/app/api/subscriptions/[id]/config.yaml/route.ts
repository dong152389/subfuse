import { apiError } from "@local/lib/http";
import { generateSubscriptionYaml, SubscriptionOwnerBannedError } from "@local/lib/subscription-service";
import { buildSubscriptionResponseHeaders } from "@subfuse/server-core/subscription";
import {
  consumeLocalRateLimit,
  getTrustedClientRateLimitKey,
  hashLocalRateLimitKey,
  localRateLimitResponse,
} from "@local/lib/rate-limit";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, { params }: RouteContext) {
  const { id: token } = await params;
  const clientKey = getTrustedClientRateLimitKey(request);
  if (clientKey) {
    const clientLimit = consumeLocalRateLimit("subscription-yaml-client", clientKey, {
      limit: 600,
      windowMs: 60_000,
    });
    if (!clientLimit.allowed) {
      return localRateLimitResponse("Too many subscription requests. Try again later.", clientLimit.retryAfterSeconds);
    }
  }
  const tokenLimit = consumeLocalRateLimit("subscription-yaml-token", hashLocalRateLimitKey(token), {
    limit: 120,
    windowMs: 60_000,
  });
  if (!tokenLimit.allowed) {
    return localRateLimitResponse("Too many subscription requests. Try again later.", tokenLimit.retryAfterSeconds);
  }
  let result: Awaited<ReturnType<typeof generateSubscriptionYaml>>;
  try {
    result = await generateSubscriptionYaml(token);
  } catch (error) {
    if (
      (typeof SubscriptionOwnerBannedError === "function" &&
        error instanceof SubscriptionOwnerBannedError) ||
      (error instanceof Error && error.name === "SubscriptionOwnerBannedError")
    ) {
      return apiError(error.message, "FORBIDDEN", 403);
    }
    throw error;
  }
  if (!result) return apiError("Subscription YAML not found.", "NOT_FOUND", 404);
  return new Response(result.yaml, {
    headers: buildSubscriptionResponseHeaders(result.name, result.subscriptionInfo, {
      cacheControl: "no-store",
      cacheExpirySeconds: result.cacheExpirySeconds,
      autoUpdateIntervalSeconds: result.autoUpdateIntervalSeconds,
      isAdmin: result.isAdmin,
    }),
  });
}
