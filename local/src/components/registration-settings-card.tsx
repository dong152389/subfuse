"use client";

import * as React from "react";
import { UserPlus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@subfuse/ui/components/ui/card";
import { SwitchField } from "@subfuse/ui/components/ui/switch-field";

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export function RegistrationSettingsCard() {
  const [allowPublicRegistration, setAllowPublicRegistration] = React.useState(true);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState<{ text: string; error?: boolean } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void fetch("/api/settings/registration", { cache: "no-store" })
      .then(async (response) => {
        const data = await readJson<{ allowPublicRegistration?: unknown; error?: string }>(response);
        if (!response.ok || typeof data.allowPublicRegistration !== "boolean") {
          throw new Error(data.error || "加载注册策略失败");
        }
        if (!cancelled) {
          setAllowPublicRegistration(data.allowPublicRegistration);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNotice({ text: "加载开放注册配置失败，请刷新重试", error: true });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggle = async (checked: boolean) => {
    const previous = allowPublicRegistration;
    setAllowPublicRegistration(checked);
    setSaving(true);
    setNotice(null);

    try {
      const response = await fetch("/api/settings/registration", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowPublicRegistration: checked }),
      });
      const data = await readJson<{
        allowPublicRegistration?: unknown;
        message?: string;
        error?: string;
      }>(response);
      if (!response.ok || typeof data.allowPublicRegistration !== "boolean") {
        throw new Error(data.error || "保存注册策略失败");
      }
      setAllowPublicRegistration(data.allowPublicRegistration);
      setNotice({ text: data.message || "注册策略已更新" });
    } catch (err) {
      setAllowPublicRegistration(previous);
      setNotice({
        text: err instanceof Error ? err.message : "保存失败，请重试",
        error: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-3 space-y-0">
        <div className="rounded-lg bg-cyan-500/20 p-2 text-cyan-400">
          <UserPlus className="h-5 w-5" />
        </div>
        <CardTitle className="text-base">开放注册控制</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <SwitchField
          label="允许开放注册"
          description="关闭后将禁止用户名密码注册，并阻止未注册的邮箱或 GitHub 账号自动创建新用户；已注册账号登录与管理员在「用户管理」中手动创建账号不受影响。"
          checked={allowPublicRegistration}
          disabled={loading || saving}
          onCheckedChange={(checked) => void handleToggle(checked)}
        />
        {notice && (
          <p
            className={`text-xs ${notice.error ? "text-red-400" : "text-emerald-400"}`}
            aria-live="polite"
          >
            {notice.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
