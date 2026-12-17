"use client";

import * as React from "react";
import { LogOut, Network, ServerCog, ShieldCheck } from "lucide-react";

import { Button } from "@subfuse/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@subfuse/ui/components/ui/card";
import { SwitchField } from "@subfuse/ui/components/ui/switch-field";
import { useUserStore } from "@subfuse/ui/store/user-store";
import { UserEmailBindCard } from "@local/components/user-email-bind-card";
import { UserGitHubBindCard } from "@local/components/user-github-bind-card";
import { UserPasswordCard } from "@local/components/user-password-card";

export default function SettingsPage() {
  const { user, fetchUser, logout } = useUserStore();
  const [allowUnsafeSubscriptionSources, setAllowUnsafeSubscriptionSources] = React.useState(false);
  const [sourceImportLoading, setSourceImportLoading] = React.useState(true);
  const [sourceImportSaving, setSourceImportSaving] = React.useState(false);
  const [sourceImportError, setSourceImportError] = React.useState<string | null>(null);
  const [urlMessage, setUrlMessage] = React.useState<{ type: "success" | "error" | "notice"; text: string } | null>(null);

  React.useEffect(() => {
    void fetchUser();
  }, [fetchUser]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const error = params.get("error");
    const success = params.get("success");
    const notice = params.get("notice");
    if (error) {
      setUrlMessage({ type: "error", text: decodeURIComponent(error) });
    } else if (success) {
      setUrlMessage({ type: "success", text: decodeURIComponent(success) });
    } else if (notice) {
      setUrlMessage({ type: "notice", text: decodeURIComponent(notice) });
    }
    if (error || success || notice) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const isAdmin = Boolean(user?.isAdmin);

  React.useEffect(() => {
    let cancelled = false;
    if (!isAdmin) {
      setSourceImportLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setSourceImportLoading(true);
    setSourceImportError(null);
    void fetch("/api/settings/source-import", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load source import settings.");
        const body = (await response.json()) as { allowUnsafeSubscriptionSources?: unknown };
        if (typeof body.allowUnsafeSubscriptionSources !== "boolean") {
          throw new Error("Invalid source import settings response.");
        }
        if (!cancelled) setAllowUnsafeSubscriptionSources(body.allowUnsafeSubscriptionSources);
      })
      .catch(() => {
        if (!cancelled) setSourceImportError("加载失败，请刷新重试");
      })
      .finally(() => {
        if (!cancelled) setSourceImportLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const handleLogout = async () => {
    await logout();
    // Clear the mounted authenticated page and its cached state after logout.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  };

  const handleUnsafeSourceToggle = async (checked: boolean) => {
    const previousValue = allowUnsafeSubscriptionSources;
    setAllowUnsafeSubscriptionSources(checked);
    setSourceImportSaving(true);
    setSourceImportError(null);

    try {
      const response = await fetch("/api/settings/source-import", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowUnsafeSubscriptionSources: checked }),
      });
      if (!response.ok) throw new Error("Unable to save source import settings.");
      const body = (await response.json()) as { allowUnsafeSubscriptionSources?: unknown };
      if (typeof body.allowUnsafeSubscriptionSources !== "boolean") {
        throw new Error("Invalid source import settings response.");
      }
      setAllowUnsafeSubscriptionSources(body.allowUnsafeSubscriptionSources);
    } catch {
      setAllowUnsafeSubscriptionSources(previousValue);
      setSourceImportError("保存失败，请重试");
    } finally {
      setSourceImportSaving(false);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold mb-1">账户设置</h1>
          <p className="text-fg-50">账户信息、邮箱与 GitHub 绑定及订阅源安全设置</p>
        </div>
      </div>

      {urlMessage && (
        <div
          className={`mb-6 rounded-lg border p-4 text-sm ${
            urlMessage.type === "error"
              ? "border-red-500/30 bg-red-500/10 text-red-300"
              : urlMessage.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-sky-500/30 bg-sky-500/10 text-sky-300"
          }`}
        >
          {urlMessage.text}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center gap-3 space-y-0">
            <div className="rounded-lg bg-indigo-500/20 p-2 text-indigo-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <CardTitle className="text-base">{user?.isAdmin ? "管理员账户" : "账户信息"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="text-xs text-fg-40">用户名</p>
              <p className="mt-1 font-medium">{user?.username || "未登录"}</p>
            </div>
            <div>
              <p className="text-xs text-fg-40">已保存订阅</p>
              <p className="mt-1 font-medium">{user ? `${user.subscriptionCount} / ${user.quota.maxSubscriptions}` : "-"}</p>
            </div>
            <Button variant="destructive" className="gap-2" onClick={() => void handleLogout()} disabled={!user}>
              <LogOut className="h-4 w-4" />
              退出登录
            </Button>
          </CardContent>
        </Card>

        {/* User Email Bind Card */}
        {user && (
          <UserEmailBindCard
            currentEmail={user.email}
            onEmailUpdated={() => {
              void fetchUser();
            }}
          />
        )}

        {/* User GitHub Bind Card */}
        {user && (
          <UserGitHubBindCard
            currentGithubUsername={user.githubUsername}
            currentGithubId={user.githubId}
            onUpdated={() => {
              void fetchUser();
            }}
          />
        )}

        {/* User Password Card */}
        {user && (
          <UserPasswordCard
            hasPassword={user.hasPassword}
            isAdmin={Boolean(user.isAdmin)}
            onPasswordUpdated={() => {
              void fetchUser();
            }}
          />
        )}

        {isAdmin && (
          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0">
              <div className="rounded-lg bg-emerald-500/20 p-2 text-emerald-300">
                <Network className="h-5 w-5" />
              </div>
              <CardTitle className="text-base">订阅源安全</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <SwitchField
                label="允许本机和局域网订阅"
                description="开启后，本机、局域网及其他保留地址都可作为订阅源。仅在信任来源时开启。"
                checked={allowUnsafeSubscriptionSources}
                disabled={!user || sourceImportLoading || sourceImportSaving}
                onCheckedChange={(checked) => void handleUnsafeSourceToggle(checked)}
              />
              {sourceImportError && <p className="text-xs text-red-300">{sourceImportError}</p>}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="flex flex-row items-center gap-3 space-y-0">
            <div className="rounded-lg bg-sky-500/20 p-2 text-sky-300">
              <ServerCog className="h-5 w-5" />
            </div>
            <CardTitle className="text-base">运行端点</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-fg-60">
            <div>
              <p className="text-xs text-fg-40">存活检查</p>
              <code className="mt-1 block rounded-md bg-ink/5 px-3 py-2 text-fg-70">/api/health/live</code>
            </div>
            <div>
              <p className="text-xs text-fg-40">就绪检查</p>
              <code className="mt-1 block rounded-md bg-ink/5 px-3 py-2 text-fg-70">/api/health/ready</code>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
