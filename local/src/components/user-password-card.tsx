"use client";

import * as React from "react";
import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@subfuse/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@subfuse/ui/components/ui/card";
import { PasswordField } from "@subfuse/ui/components/ui/password-field";
import {
  LOCAL_ADMIN_PASSWORD_MIN_LENGTH,
  USER_PASSWORD_MIN_LENGTH,
} from "@local/lib/admin-credentials";

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export function UserPasswordCard({
  hasPassword = true,
  isAdmin = false,
  onPasswordUpdated,
}: {
  hasPassword?: boolean;
  isAdmin?: boolean;
  onPasswordUpdated?: () => void;
}) {
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState("");
  const [success, setSuccess] = React.useState("");

  const minLength = isAdmin ? LOCAL_ADMIN_PASSWORD_MIN_LENGTH : USER_PASSWORD_MIN_LENGTH;
  const requiresCurrentPassword = hasPassword !== false;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (requiresCurrentPassword && !currentPassword) {
      setError("请输入当前密码");
      return;
    }
    if (newPassword.length < minLength) {
      setError(`新密码至少需要 ${minLength} 个字符`);
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setError("两次输入的新密码不一致，请重新确认");
      return;
    }
    if (requiresCurrentPassword && newPassword === currentPassword) {
      setError("新密码不能与当前密码相同");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/me/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(requiresCurrentPassword ? { currentPassword } : {}),
          newPassword,
          newPasswordConfirm,
        }),
      });
      const data = await readJson<{ error?: string; message?: string }>(response);
      if (!response.ok) {
        throw new Error(data.error || "密码更新失败");
      }
      setCurrentPassword("");
      setNewPassword("");
      setNewPasswordConfirm("");
      setSuccess(data.message || (requiresCurrentPassword ? "密码已修改，其他设备会话已失效" : "登录密码已设置"));
      onPasswordUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "密码更新失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-3 space-y-0">
        <div className="rounded-lg bg-amber-500/20 p-2 text-amber-400">
          <KeyRound className="h-5 w-5" />
        </div>
        <CardTitle className="text-base">
          {requiresCurrentPassword ? "修改密码" : "设置登录密码"}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xs text-fg-50 mb-4 leading-relaxed">
          {requiresCurrentPassword
            ? `修改登录密码（至少 ${minLength} 个字符）。保存后当前会话保持有效，其他已登录设备将自动失效。`
            : `当前账号尚未设置登录密码（通过邮箱验证码或 GitHub 快捷注册）。设置密码（至少 ${minLength} 个字符）后可使用用户名/密码登录或解绑第三方账号。`}
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          {requiresCurrentPassword && (
            <PasswordField
              label="当前密码"
              autoComplete="current-password"
              placeholder="输入当前登录密码"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          )}

          <PasswordField
            label="新密码"
            autoComplete="new-password"
            placeholder={`至少 ${minLength} 个字符`}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />

          <PasswordField
            label="确认新密码"
            autoComplete="new-password"
            placeholder="再次输入新密码"
            value={newPasswordConfirm}
            onChange={(event) => setNewPasswordConfirm(event.target.value)}
          />

          {error && (
            <p className="text-xs text-red-400" aria-live="polite">
              {error}
            </p>
          )}

          {success && (
            <p className="flex items-center gap-1.5 text-xs text-emerald-400" aria-live="polite">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{success}</span>
            </p>
          )}

          <Button
            type="submit"
            disabled={
              submitting ||
              (requiresCurrentPassword && !currentPassword) ||
              !newPassword ||
              !newPasswordConfirm
            }
            className="gap-2"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {requiresCurrentPassword ? "保存新密码" : "设置密码"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
