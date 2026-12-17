"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ShieldAlert, ShieldCheck } from "lucide-react";

import { Button } from "@subfuse/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@subfuse/ui/components/ui/card";
import { useUserStore } from "@subfuse/ui/store/user-store";
import { SmtpSettingsCard } from "@local/components/smtp-settings-card";
import { GitHubOAuthSettingsCard } from "@local/components/github-oauth-settings-card";
import { TurnstileSettingsCard } from "@local/components/turnstile-settings-card";
import { RegistrationSettingsCard } from "@local/components/registration-settings-card";
import { AdminSystemOverviewCard } from "@local/components/admin-system-overview-card";

export default function AdminSettingsPage() {
  const { user, isLoading, fetchUser } = useUserStore();

  React.useEffect(() => {
    void fetchUser();
  }, [fetchUser]);

  if (isLoading && !user) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="animate-pulse space-y-6">
          <div className="h-8 w-48 rounded bg-ink/10" />
          <div className="h-48 rounded-xl bg-ink/10" />
          <div className="h-40 rounded-xl bg-ink/10" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container mx-auto px-4 py-12">
        <Card className="mx-auto max-w-lg">
          <CardHeader className="flex flex-row items-center gap-3 space-y-0">
            <div className="rounded-lg bg-indigo-500/20 p-2 text-indigo-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <CardTitle className="text-base">需要管理员登录</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-fg-60">请使用系统管理员账号登录后访问管理员配置。</p>
            <Button asChild>
              <Link href="/login">前往登录</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!user.isAdmin) {
    return (
      <div className="container mx-auto px-4 py-12">
        <Card className="mx-auto max-w-lg">
          <CardHeader className="flex flex-row items-center gap-3 space-y-0">
            <div className="rounded-lg bg-amber-500/20 p-2 text-amber-300">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <CardTitle className="text-base">无权限访问</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-fg-60">仅系统管理员可查看和修改 SMTP 邮件服务、GitHub OAuth 登录与 Cloudflare Turnstile 人机验证配置。</p>
            <Button asChild variant="outline">
              <Link href="/dashboard">返回我的订阅</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">管理员配置</h2>
        <p className="text-sm text-fg-50 mt-0.5">查看系统运行健康状态，并配置开放注册、SMTP 邮件、GitHub OAuth 与 Turnstile 人机验证</p>
      </div>

      <AdminSystemOverviewCard />

      <div className="grid gap-4 lg:grid-cols-2">
        <RegistrationSettingsCard />
        <SmtpSettingsCard />
        <GitHubOAuthSettingsCard />
        <TurnstileSettingsCard />
      </div>
    </div>
  );
}
