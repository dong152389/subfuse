import { NextResponse } from "next/server";
import { getEmailWhitelistSuffixes, isSmtpConfigured } from "@local/lib/email-service";
import { isGitHubOAuthEnabled } from "@local/lib/github-oauth";
import { isPublicRegistrationAllowed } from "@local/lib/registration-settings";
import { getActiveTurnstileConfig } from "@local/lib/turnstile";

export const dynamic = "force-dynamic";

export async function GET() {
  const [
    emailEnabled,
    githubEnabled,
    emailWhitelistSuffixes,
    turnstileConfig,
    registrationEnabled,
  ] = await Promise.all([
    isSmtpConfigured(),
    isGitHubOAuthEnabled(),
    getEmailWhitelistSuffixes(),
    getActiveTurnstileConfig(),
    isPublicRegistrationAllowed(),
  ]);

  return NextResponse.json({
    emailEnabled,
    githubEnabled,
    emailWhitelistSuffixes,
    turnstileEnabled: Boolean(turnstileConfig),
    turnstileSiteKey: turnstileConfig?.siteKey || "",
    registrationEnabled,
  });
}
