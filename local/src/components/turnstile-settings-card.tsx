"use client";

import * as React from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FlaskConical,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@subfuse/ui/lib/utils";
import { Button } from "@subfuse/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@subfuse/ui/components/ui/card";
import { FormField } from "@subfuse/ui/components/ui/form-field";
import { Input } from "@subfuse/ui/components/ui/input";
import { SwitchField } from "@subfuse/ui/components/ui/switch-field";
import { copyTextToClipboard } from "@subfuse/ui/lib/clipboard";
import { TurnstileWidget, type TurnstileWidgetHandle } from "./turnstile-widget";

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export function TurnstileSettingsCard() {
  const [enabled, setEnabled] = React.useState(false);
  const [siteKey, setSiteKey] = React.useState("");
  const [secretKey, setSecretKey] = React.useState("");
  const [hasSecretKey, setHasSecretKey] = React.useState(false);
  const [configured, setConfigured] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [copiedHost, setCopiedHost] = React.useState(false);
  const [showTester, setShowTester] = React.useState(false);
  const [testToken, setTestToken] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const [notice, setNotice] = React.useState<{ text: string; error?: boolean } | null>(null);
  const testWidgetRef = React.useRef<TurnstileWidgetHandle | null>(null);

  const browserHostname = React.useMemo(() => {
    if (typeof window === "undefined") return "";
    return window.location.hostname;
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    void fetch("/api/settings/turnstile", { cache: "no-store" })
      .then((res) =>
        readJson<{
          configured: boolean;
          enabled: boolean;
          config?: {
            enabled?: boolean;
            siteKey?: string;
            hasSecretKey?: boolean;
            secretKey?: string;
          } | null;
        }>(res)
      )
      .then((data) => {
        if (cancelled) return;
        setConfigured(Boolean(data.configured));
        if (data.config) {
          setEnabled(Boolean(data.config.enabled));
          setSiteKey(data.config.siteKey || "");
          const hasSecret = Boolean(data.config.hasSecretKey);
          setHasSecretKey(hasSecret);
          if (hasSecret) {
            setSecretKey("••••••••");
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopyHostname = async () => {
    if (!browserHostname) return;
    const copied = await copyTextToClipboard(browserHostname);
    if (!copied) return;
    setCopiedHost(true);
    setTimeout(() => setCopiedHost(false), 2000);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSaving(true);
    try {
      const response = await fetch("/api/settings/turnstile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          siteKey: siteKey.trim(),
          secretKey: secretKey.trim(),
        }),
      });
      const data = await readJson<{
        error?: string;
        message?: string;
        configured?: boolean;
        enabled?: boolean;
        hasSecretKey?: boolean;
      }>(response);
      if (!response.ok) throw new Error(data.error || "保存失败");
      setConfigured(Boolean(data.configured));
      const nextHasSecret = Boolean(data.hasSecretKey);
      setHasSecretKey(nextHasSecret);
      if (nextHasSecret) {
        setSecretKey("••••••••");
      } else {
        setSecretKey("");
      }
      setNotice({ text: data.message || "Turnstile 配置已保存" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "保存失败", error: true });
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyTest = async () => {
    if (!testToken) {
      setNotice({ text: "请先完成测试框中的 Turnstile 验证", error: true });
      return;
    }
    setNotice(null);
    setTesting(true);
    try {
      const response = await fetch("/api/settings/turnstile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteKey: siteKey.trim(),
          secretKey: secretKey.trim(),
          token: testToken,
        }),
      });
      const data = await readJson<{ error?: string; message?: string }>(response);
      if (!response.ok) throw new Error(data.error || "验证测试失败");
      setNotice({ text: data.message || "Turnstile 校验测试通过" });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "验证测试失败", error: true });
    } finally {
      setTesting(false);
      setTestToken("");
      testWidgetRef.current?.reset();
    }
  };

  const active = Boolean(enabled && configured);
  const canOpenTester = Boolean(siteKey.trim() && (secretKey.trim() || hasSecretKey));

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-row items-center gap-3 space-y-0">
        <div
          className={cn(
            "rounded-lg p-2 transition-colors",
            active
              ? "bg-amber-500/15 text-amber-600 dark:bg-amber-500/25 dark:text-amber-300 ring-1 ring-amber-500/30 shadow-sm shadow-amber-500/10"
              : "bg-zinc-500/10 text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500 ring-1 ring-zinc-500/10"
          )}
        >
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Cloudflare Turnstile 人机验证</CardTitle>
            {!loading && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium border",
                  active
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                    : configured
                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                    : "bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 border-zinc-500/20"
                )}
              >
                {active ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    已启用
                  </>
                ) : configured ? (
                  "已配置（未启用）"
                ) : (
                  "未配置"
                )}
              </span>
            )}
          </div>
          <p className="text-xs text-fg-50 mt-0.5">
            配置 Cloudflare Turnstile，保护登录、注册、找回密码、GitHub 绑定及邮箱验证码接口免受机器人滥用
          </p>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="h-28 animate-pulse rounded-lg bg-ink/5" />
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="rounded-xl border border-ink/10 bg-ink/5 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                <div>
                  <h4 className="text-xs font-semibold text-fg">设置引导</h4>
                  <p className="text-xs text-fg-50 mt-0.5">
                    在 Cloudflare Turnstile 中添加站点域名并创建 Widget（推荐使用 Managed 托管模式或 Non-interactive 模式；若选 Invisible 模式则后台自动验证不显示框）后，将密钥填入下方。
                  </p>
                </div>
                <a
                  href="https://dash.cloudflare.com/?to=/:account/turnstile"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1 shrink-0"
                >
                  前往 Cloudflare 控制台
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-surface p-3 border border-ink/5 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <span className="font-medium text-fg">当前访问域名（Hostname）</span>
                  <p className="text-[11px] text-fg-50 font-mono select-all break-all">
                    {browserHostname || "your-domain.com"}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyHostname()}
                  disabled={!browserHostname}
                  className="shrink-0 h-8 gap-1.5 self-end sm:self-center"
                >
                  {copiedHost ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      复制
                    </>
                  )}
                </Button>
              </div>
            </div>

            <SwitchField
              label="启用 Cloudflare Turnstile 人机验证"
              description="开启后，用户在登录、注册、找回密码及发送邮箱验证码时必须通过 Turnstile 验证；建议先测试通过后再启用"
              checked={enabled}
              onCheckedChange={setEnabled}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField
                label="Site Key（站点密钥）"
                required={enabled}
                description="公开展示给前端页面的 Turnstile Widget Site Key"
              >
                <Input
                  placeholder="0x4AAAAAAA..."
                  value={siteKey}
                  onChange={(e) => {
                    setSiteKey(e.target.value);
                    setTestToken("");
                  }}
                />
              </FormField>
              <FormField
                label="Secret Key（服务端密钥）"
                required={enabled}
                description={hasSecretKey ? "已加密保存，如需更换可直接输入新密钥" : "用于服务端调用 siteverify 校验的密钥"}
              >
                <Input
                  type="password"
                  placeholder="0x4AAAAAAA..."
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                />
              </FormField>
            </div>

            {showTester && siteKey.trim() ? (
              <div className="rounded-xl border border-ink/10 bg-ink/5 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-fg">
                    密钥连通性测试（验证当前域名与 Secret Key 是否匹配）
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setShowTester(false);
                      setTestToken("");
                    }}
                    className="h-7 px-2 text-xs"
                  >
                    收起
                  </Button>
                </div>
                <TurnstileWidget
                  ref={testWidgetRef}
                  siteKey={siteKey.trim()}
                  onVerify={setTestToken}
                  onExpire={() => setTestToken("")}
                  onError={() => setTestToken("")}
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={testing || !testToken}
                    onClick={() => void handleVerifyTest()}
                    className="gap-1.5"
                  >
                    {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
                    提交测试校验
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="pt-2 border-t border-ink/10 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!canOpenTester}
                  onClick={() => {
                    setNotice(null);
                    setShowTester((prev) => !prev);
                  }}
                  className="gap-1.5"
                >
                  <FlaskConical className="h-4 w-4" />
                  {showTester ? "隐藏测试验证" : "测试验证"}
                </Button>
                {notice ? (
                  <p className={`text-xs ${notice.error ? "text-red-400" : "text-emerald-400"}`}>
                    {notice.text}
                  </p>
                ) : null}
              </div>

              <Button
                type="submit"
                disabled={saving || (enabled && (!siteKey.trim() || (!secretKey.trim() && !hasSecretKey)))}
                className="w-full sm:w-auto"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                保存 Turnstile 设置
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
