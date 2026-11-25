import { NextResponse } from "next/server";
import { getEmailWhitelistSuffixes, isSmtpConfigured } from "@local/lib/email-service";
import { isGitHubOAuthEnabled } from "@local/lib/github-oauth";
import { getActiveTurnstileConfig } from "@local/lib/turnstile";

export const dynamic = "force-dynamic";

export async function GET() {
  const [emailEnabled, githubEnabled, emailWhitelistSuffixes, turnstileConfig] = await Promise.all([
    isSmtpConfigured(),
    isGitHubOAuthEnabled(),
    getEmailWhitelistSuffixes(),
    getActiveTurnstileConfig(),
  ]);

  return NextResponse.json({
    emailEnabled,
    githubEnabled,
    emailWhitelistSuffixes,
    turnstileEnabled: Boolean(turnstileConfig),
    turnstileSiteKey: turnstileConfig?.siteKey || "",
  });
}
