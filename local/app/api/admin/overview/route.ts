import { NextResponse } from "next/server";
import { withSystemAdmin } from "@local/lib/api-auth";
import { isSmtpConfigured } from "@local/lib/email-service";
import { isGitHubOAuthEnabled } from "@local/lib/github-oauth";
import { prisma } from "@local/lib/prisma";
import { isPublicRegistrationAllowed } from "@local/lib/registration-settings";
import {
  localRuleCatalogService,
  RULE_INDEX_CACHE_SETTING_KEY,
} from "@local/lib/rule-catalog";
import { getAllowUnsafeSubscriptionSources } from "@local/lib/source-import-settings";
import { getActiveTurnstileConfig } from "@local/lib/turnstile";

export const dynamic = "force-dynamic";

type RuleIndexHealthStatus = "fresh" | "stale" | "empty";

type RuleIndexOverview = {
  status: RuleIndexHealthStatus;
  geositeCount: number;
  geoipCount: number;
  totalRules: number;
  fetchedAt: number | null;
  expiresAt: number | null;
};

async function readRuleIndexOverview(nowMs: number): Promise<RuleIndexOverview> {
  if (typeof prisma?.systemSetting?.findUnique === "function") {
    try {
      const row = await prisma.systemSetting.findUnique({
        where: { key: RULE_INDEX_CACHE_SETTING_KEY },
        select: { value: true },
      });
      if (row?.value) {
        const parsed = JSON.parse(row.value) as {
          geosite?: unknown;
          geoip?: unknown;
          fetchedAt?: unknown;
          expiresAt?: unknown;
        } | null;
        if (parsed && typeof parsed === "object") {
          const geositeCount = Array.isArray(parsed.geosite) ? parsed.geosite.length : 0;
          const geoipCount = Array.isArray(parsed.geoip) ? parsed.geoip.length : 0;
          const totalRules = geositeCount + geoipCount;
          const fetchedAt = typeof parsed.fetchedAt === "number" ? parsed.fetchedAt : null;
          const expiresAt = typeof parsed.expiresAt === "number" ? parsed.expiresAt : null;
          if (totalRules > 0 && fetchedAt && expiresAt) {
            return {
              status: nowMs < expiresAt ? "fresh" : "stale",
              geositeCount,
              geoipCount,
              totalRules,
              fetchedAt,
              expiresAt,
            };
          }
        }
      }
    } catch {
      // Fall back to in-memory rule catalog cache below.
    }
  }

  const memCached = localRuleCatalogService.getCachedRuleIndex?.() ?? null;
  if (memCached) {
    const geositeCount = memCached.geosite.length;
    const geoipCount = memCached.geoip.length;
    return {
      status: memCached.source === "remote" && nowMs < memCached.expiresAt ? "fresh" : "stale",
      geositeCount,
      geoipCount,
      totalRules: geositeCount + geoipCount,
      fetchedAt: memCached.fetchedAt,
      expiresAt: memCached.expiresAt,
    };
  }

  return {
    status: "empty",
    geositeCount: 0,
    geoipCount: 0,
    totalRules: 0,
    fetchedAt: null,
    expiresAt: null,
  };
}

export async function GET() {
  return withSystemAdmin(async () => {
    const now = new Date();
    const nowMs = now.getTime();

    const dbStart = Date.now();
    let dbOk = true;
    try {
      if (typeof prisma.$queryRaw === "function") {
        await prisma.$queryRaw`SELECT 1`;
      } else {
        await prisma.localAdmin.count();
      }
    } catch {
      dbOk = false;
    }
    const dbLatencyMs = Math.max(0, Date.now() - dbStart);

    const [
      totalUsers,
      adminUsers,
      bannedUsers,
      vipUsers,
      totalSubscriptions,
      autoUpdateEnabled,
      totalTemplates,
      disabledByFailures,
      withExternalFailures,
      withNodeQuotaFailures,
      recentIssueRows,
      ruleIndex,
      allowPublicRegistration,
      allowUnsafeSubscriptionSources,
      smtpConfigured,
      githubOAuthEnabled,
      turnstileConfig,
    ] = await Promise.all([
      prisma.localAdmin.count(),
      prisma.localAdmin.count({ where: { isAdmin: true } }),
      prisma.localAdmin.count({ where: { isBanned: true } }),
      prisma.localAdmin.count({
        where: {
          isVip: true,
          OR: [{ vipExpiresAt: null }, { vipExpiresAt: { gt: now } }],
        },
      }),
      prisma.subscription.count(),
      prisma.subscription.count({ where: { autoUpdateInterval: { not: null } } }),
      prisma.localTemplate.count(),
      prisma.subscriptionAutoUpdateState.count({ where: { disabledAt: { not: null } } }),
      prisma.subscriptionAutoUpdateState.count({
        where: { externalFailureCount: { gt: 0 }, disabledAt: null },
      }),
      prisma.subscriptionAutoUpdateState.count({
        where: { nodeQuotaFailureCount: { gt: 0 }, disabledAt: null },
      }),
      prisma.subscriptionAutoUpdateState.findMany({
        where: {
          OR: [
            { disabledAt: { not: null } },
            { externalFailureCount: { gt: 0 } },
            { nodeQuotaFailureCount: { gt: 0 } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        take: 8,
        select: {
          subscriptionId: true,
          externalFailureCount: true,
          nodeQuotaFailureCount: true,
          lastNodeQuotaActual: true,
          lastNodeQuotaLimit: true,
          disabledAt: true,
          disabledReason: true,
          lastFailedAt: true,
          lastAttemptedAt: true,
          subscription: {
            select: {
              id: true,
              name: true,
              autoUpdateInterval: true,
              lastUpdatedAt: true,
              owner: {
                select: {
                  username: true,
                },
              },
            },
          },
        },
      }),
      readRuleIndexOverview(nowMs),
      isPublicRegistrationAllowed(),
      getAllowUnsafeSubscriptionSources(),
      isSmtpConfigured(),
      isGitHubOAuthEnabled(),
      getActiveTurnstileConfig(),
    ]);

    const recentIssues = recentIssueRows.map((row) => ({
      subscriptionId: row.subscriptionId,
      name: row.subscription.name,
      ownerUsername: row.subscription.owner.username,
      autoUpdateInterval: row.subscription.autoUpdateInterval,
      lastUpdatedAt: row.subscription.lastUpdatedAt
        ? row.subscription.lastUpdatedAt.toISOString()
        : null,
      externalFailureCount: row.externalFailureCount,
      nodeQuotaFailureCount: row.nodeQuotaFailureCount,
      lastNodeQuotaActual: row.lastNodeQuotaActual,
      lastNodeQuotaLimit: row.lastNodeQuotaLimit,
      disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
      disabledReason: row.disabledReason,
      lastFailedAt: row.lastFailedAt ? row.lastFailedAt.toISOString() : null,
      lastAttemptedAt: row.lastAttemptedAt ? row.lastAttemptedAt.toISOString() : null,
    }));

    return NextResponse.json({
      generatedAt: now.toISOString(),
      database: {
        ok: dbOk,
        latencyMs: dbLatencyMs,
      },
      users: {
        total: totalUsers,
        admins: adminUsers,
        banned: bannedUsers,
        vip: vipUsers,
      },
      subscriptions: {
        total: totalSubscriptions,
        templatesTotal: totalTemplates,
        autoUpdateEnabled,
        disabledByFailures,
        withExternalFailures,
        withNodeQuotaFailures,
        recentIssues,
      },
      ruleIndex,
      security: {
        allowPublicRegistration,
        allowUnsafeSubscriptionSources,
        smtpConfigured,
        githubOAuthEnabled,
        turnstileEnabled: Boolean(turnstileConfig),
        trustProxyHeaders: process.env.TRUST_PROXY_HEADERS === "true",
        githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
      },
    });
  }, "仅系统管理员可查看系统运行概览");
}
