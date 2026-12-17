"use client";

import * as React from "react";
import {
  Activity,
  AlertTriangle,
  Database,
  FileCode2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Badge } from "@subfuse/ui/components/ui/badge";
import { Button } from "@subfuse/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@subfuse/ui/components/ui/card";

interface RecentSubscriptionIssue {
  subscriptionId: string;
  name: string;
  ownerUsername: string;
  autoUpdateInterval: number | null;
  lastUpdatedAt: string | null;
  externalFailureCount: number;
  nodeQuotaFailureCount: number;
  lastNodeQuotaActual: number | null;
  lastNodeQuotaLimit: number | null;
  disabledAt: string | null;
  disabledReason: string | null;
  lastFailedAt: string | null;
  lastAttemptedAt: string | null;
}

export interface AdminOverviewData {
  generatedAt: string;
  database: {
    ok: boolean;
    latencyMs: number;
  };
  users: {
    total: number;
    admins: number;
    banned: number;
    vip: number;
  };
  subscriptions: {
    total: number;
    templatesTotal: number;
    autoUpdateEnabled: number;
    disabledByFailures: number;
    withExternalFailures: number;
    withNodeQuotaFailures: number;
    recentIssues: RecentSubscriptionIssue[];
  };
  ruleIndex: {
    status: "fresh" | "stale" | "empty";
    geositeCount: number;
    geoipCount: number;
    totalRules: number;
    fetchedAt: number | null;
    expiresAt: number | null;
  };
  security: {
    allowPublicRegistration: boolean;
    allowUnsafeSubscriptionSources: boolean;
    smtpConfigured: boolean;
    githubOAuthEnabled: boolean;
    turnstileEnabled: boolean;
    trustProxyHeaders: boolean;
    githubTokenConfigured: boolean;
  };
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

function formatTimestamp(ms: number | string | null | undefined): string {
  if (!ms) return "暂无记录";
  const date = typeof ms === "number" ? new Date(ms) : new Date(ms);
  if (Number.isNaN(date.getTime())) return "暂无记录";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRuleIndexStatus(status: AdminOverviewData["ruleIndex"]["status"]): {
  label: string;
  variant: "success" | "warning" | "secondary";
} {
  if (status === "fresh") return { label: "缓存有效", variant: "success" };
  if (status === "stale") return { label: "缓存已过期", variant: "warning" };
  return { label: "尚未拉取", variant: "secondary" };
}

export function AdminSystemOverviewCard() {
  const [overview, setOverview] = React.useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshingOverview, setRefreshingOverview] = React.useState(false);
  const [refreshingRules, setRefreshingRules] = React.useState(false);
  const [error, setError] = React.useState("");
  const [ruleMessage, setRuleMessage] = React.useState<{ text: string; error?: boolean } | null>(null);

  const loadOverview = React.useCallback(async (isManual = false) => {
    if (isManual) {
      setRefreshingOverview(true);
    } else {
      setLoading(true);
    }
    setError("");
    try {
      const response = await fetch("/api/admin/overview", { cache: "no-store" });
      const data = await readJson<AdminOverviewData & { error?: string }>(response);
      if (!response.ok) {
        throw new Error(data.error || "加载系统运行概览失败");
      }
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载系统运行概览失败");
    } finally {
      setLoading(false);
      setRefreshingOverview(false);
    }
  }, []);

  React.useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const handleRefreshRules = async () => {
    setRefreshingRules(true);
    setRuleMessage(null);
    try {
      const response = await fetch("/api/admin/rule-index/refresh", { method: "POST" });
      const data = await readJson<{
        status?: string;
        totalRules?: number;
        geositeCount?: number;
        geoipCount?: number;
        error?: string;
      }>(response);
      if (!response.ok) {
        throw new Error(data.error || "规则索引刷新失败");
      }
      setRuleMessage({
        text:
          data.status === "stale"
            ? `上游暂不可达，已继续保留过期缓存（共 ${data.totalRules ?? 0} 条规则）`
            : `规则索引已刷新：共 ${data.totalRules ?? 0} 条（geosite ${data.geositeCount ?? 0} / geoip ${data.geoipCount ?? 0}）`,
        error: data.status === "stale",
      });
      await loadOverview(true);
    } catch (err) {
      setRuleMessage({
        text: err instanceof Error ? err.message : "规则索引刷新失败",
        error: true,
      });
    } finally {
      setRefreshingRules(false);
    }
  };

  const ruleStatus = overview ? formatRuleIndexStatus(overview.ruleIndex.status) : null;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-indigo-500/20 p-2 text-indigo-400">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <CardTitle className="text-base">系统运行健康概览</CardTitle>
            <p className="text-xs text-fg-50 mt-0.5">
              实时观测数据库、订阅自动更新、规则库缓存与核心安全开关状态
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || refreshingOverview}
            onClick={() => void loadOverview(true)}
            className="gap-1.5"
          >
            {refreshingOverview ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            刷新概览
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshingRules}
            onClick={() => void handleRefreshRules()}
            className="gap-1.5"
          >
            {refreshingRules ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileCode2 className="h-3.5 w-3.5" />
            )}
            刷新规则索引
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {error && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            {error}
          </p>
        )}

        {ruleMessage && (
          <p
            className={`rounded-lg border px-3 py-2 text-xs ${
              ruleMessage.error
                ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
            }`}
            aria-live="polite"
          >
            {ruleMessage.text}
          </p>
        )}

        {loading && !overview ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="h-24 animate-pulse rounded-xl bg-ink/5" />
            <div className="h-24 animate-pulse rounded-xl bg-ink/5" />
            <div className="h-24 animate-pulse rounded-xl bg-ink/5" />
            <div className="h-24 animate-pulse rounded-xl bg-ink/5" />
          </div>
        ) : overview ? (
          <>
            {/* Top KPI Grid */}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-ink/10 bg-ink/5 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-fg-50 flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5 text-sky-400" />
                    数据库状态
                  </span>
                  <Badge variant={overview.database.ok ? "success" : "destructive"}>
                    {overview.database.ok ? "正常" : "异常"}
                  </Badge>
                </div>
                <div className="text-lg font-semibold text-fg">
                  {overview.database.latencyMs} ms
                </div>
                <div className="text-[11px] text-fg-45">
                  更新于 {formatTimestamp(overview.generatedAt)}
                </div>
              </div>

              <div className="rounded-xl border border-ink/10 bg-ink/5 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-fg-50 flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-indigo-400" />
                    用户规模
                  </span>
                  <Badge variant="outline">管理员 {overview.users.admins}</Badge>
                </div>
                <div className="text-lg font-semibold text-fg">
                  {overview.users.total} 位用户
                </div>
                <div className="text-[11px] text-fg-45">
                  VIP {overview.users.vip} · 封禁 {overview.users.banned} · 模板 {overview.subscriptions.templatesTotal}
                </div>
              </div>

              <div className="rounded-xl border border-ink/10 bg-ink/5 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-fg-50 flex items-center gap-1.5">
                    <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
                    订阅与自动更新
                  </span>
                  <Badge
                    variant={
                      overview.subscriptions.disabledByFailures > 0
                        ? "destructive"
                        : overview.subscriptions.withExternalFailures +
                              overview.subscriptions.withNodeQuotaFailures >
                            0
                          ? "warning"
                          : "success"
                    }
                  >
                    已熔断 {overview.subscriptions.disabledByFailures}
                  </Badge>
                </div>
                <div className="text-lg font-semibold text-fg">
                  {overview.subscriptions.autoUpdateEnabled} / {overview.subscriptions.total} 自动更新
                </div>
                <div className="text-[11px] text-fg-45">
                  拉取异常 {overview.subscriptions.withExternalFailures} · 超额拦截 {overview.subscriptions.withNodeQuotaFailures}
                </div>
              </div>

              <div className="rounded-xl border border-ink/10 bg-ink/5 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-fg-50 flex items-center gap-1.5">
                    <FileCode2 className="h-3.5 w-3.5 text-violet-400" />
                    规则索引缓存
                  </span>
                  {ruleStatus && <Badge variant={ruleStatus.variant}>{ruleStatus.label}</Badge>}
                </div>
                <div className="text-lg font-semibold text-fg">
                  {overview.ruleIndex.totalRules} 条规则
                </div>
                <div className="text-[11px] text-fg-45">
                  geosite {overview.ruleIndex.geositeCount} · geoip {overview.ruleIndex.geoipCount} ·{" "}
                  {formatTimestamp(overview.ruleIndex.fetchedAt)}
                </div>
              </div>
            </div>

            {/* Security & Integration Status Badges */}
            <div className="rounded-xl border border-ink/10 bg-ink/5 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-fg-65">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>安全与集成配置状态</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant={overview.security.allowPublicRegistration ? "success" : "warning"}>
                  开放注册：{overview.security.allowPublicRegistration ? "已开启" : "已关闭"}
                </Badge>
                <Badge variant={overview.security.allowUnsafeSubscriptionSources ? "warning" : "success"}>
                  局域网/本机订阅源：{overview.security.allowUnsafeSubscriptionSources ? "已允许" : "已拦截"}
                </Badge>
                <Badge variant={overview.security.smtpConfigured ? "success" : "secondary"}>
                  SMTP：{overview.security.smtpConfigured ? "已配置" : "未配置"}
                </Badge>
                <Badge variant={overview.security.githubOAuthEnabled ? "success" : "secondary"}>
                  GitHub OAuth：{overview.security.githubOAuthEnabled ? "已启用" : "未启用"}
                </Badge>
                <Badge variant={overview.security.turnstileEnabled ? "success" : "secondary"}>
                  Turnstile：{overview.security.turnstileEnabled ? "已启用" : "未启用"}
                </Badge>
                <Badge variant={overview.security.trustProxyHeaders ? "success" : "secondary"}>
                  代理头信任：{overview.security.trustProxyHeaders ? "已开启" : "未开启"}
                </Badge>
                <Badge variant={overview.security.githubTokenConfigured ? "success" : "secondary"}>
                  GITHUB_TOKEN：{overview.security.githubTokenConfigured ? "已配置" : "未配置"}
                </Badge>
              </div>
            </div>

            {/* Troubled subscriptions list */}
            {overview.subscriptions.recentIssues.length > 0 && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>近期自动更新异常订阅（最多显示 8 条）</span>
                </div>
                <div className="space-y-1.5">
                  {overview.subscriptions.recentIssues.map((issue) => (
                    <div
                      key={issue.subscriptionId}
                      className="flex flex-col gap-1 rounded-lg border border-ink/10 bg-surface-raised/60 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-fg">{issue.name}</span>
                        <span className="text-fg-50 ml-2">@{issue.ownerUsername}</span>
                        {issue.disabledReason && (
                          <p className="text-[11px] text-fg-55 truncate mt-0.5">{issue.disabledReason}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {issue.disabledAt ? (
                          <Badge variant="destructive">已停用</Badge>
                        ) : null}
                        {issue.externalFailureCount > 0 ? (
                          <Badge variant="warning">外源失败 ×{issue.externalFailureCount}</Badge>
                        ) : null}
                        {issue.nodeQuotaFailureCount > 0 ? (
                          <Badge variant="warning">
                            节点超额 {issue.lastNodeQuotaActual ?? "?"}/{issue.lastNodeQuotaLimit ?? "?"}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
