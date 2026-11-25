"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@subfuse/ui/components/ui/button";

export type TurnstileWidgetHandle = {
  reset: () => void;
};

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "light" | "dark" | "auto";
      size?: "normal" | "compact" | "flexible";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: (errorCode?: string) => void;
      "timeout-callback"?: () => void;
    }
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptLoadPromise: Promise<TurnstileApi> | null = null;

function waitForTurnstileApi(timeoutMs = 5000): Promise<TurnstileApi> {
  if (typeof window !== "undefined" && window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      if (window.turnstile) {
        window.clearInterval(interval);
        resolve(window.turnstile);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        window.clearInterval(interval);
        reject(new Error("Cloudflare Turnstile 脚本初始化超时"));
      }
    }, 50);
  });
}

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile 仅可在浏览器环境加载"));
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-subfuse-turnstile="true"]');
    if (existing) {
      waitForTurnstileApi()
        .then(resolve)
        .catch((err) => {
          scriptLoadPromise = null;
          reject(err);
        });
      return;
    }

    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.dataset.subfuseTurnstile = "true";

    script.onload = () => {
      waitForTurnstileApi()
        .then(resolve)
        .catch((err) => {
          scriptLoadPromise = null;
          reject(err);
        });
    };

    script.onerror = () => {
      script.remove();
      scriptLoadPromise = null;
      reject(new Error("无法加载 Cloudflare Turnstile 验证脚本，请检查网络或屏蔽规则"));
    };

    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

function readDocumentTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

export const TurnstileWidget = React.forwardRef<
  TurnstileWidgetHandle,
  {
    siteKey: string;
    onVerify: (token: string) => void;
    onExpire?: () => void;
    onError?: () => void;
    className?: string;
  }
>(function TurnstileWidget({ siteKey, onVerify, onExpire, onError, className }, ref) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const widgetIdRef = React.useRef<string | null>(null);
  const callbacksRef = React.useRef({ onVerify, onExpire, onError });
  const [theme, setTheme] = React.useState<"light" | "dark">(() => readDocumentTheme());
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [retrySeed, setRetrySeed] = React.useState(0);

  callbacksRef.current = { onVerify, onExpire, onError };

  React.useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    setTheme(readDocumentTheme());
    const observer = new MutationObserver(() => {
      setTheme(readDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  React.useImperativeHandle(
    ref,
    () => ({
      reset: () => {
        if (widgetIdRef.current && typeof window !== "undefined" && window.turnstile) {
          try {
            window.turnstile.reset(widgetIdRef.current);
          } catch {
            // ignore widget reset errors
          }
        }
      },
    }),
    []
  );

  React.useEffect(() => {
    const trimmedKey = siteKey.trim();
    if (!trimmedKey) return;

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    void loadTurnstileScript()
      .then((api) => {
        if (cancelled || !containerRef.current) return;
        containerRef.current.innerHTML = "";
        const id = api.render(containerRef.current, {
          sitekey: trimmedKey,
          theme,
          size: "flexible",
          callback: (token) => {
            callbacksRef.current.onVerify(token);
          },
          "expired-callback": () => {
            callbacksRef.current.onVerify("");
            callbacksRef.current.onExpire?.();
          },
          "error-callback": () => {
            callbacksRef.current.onVerify("");
            callbacksRef.current.onError?.();
          },
          "timeout-callback": () => {
            callbacksRef.current.onVerify("");
            callbacksRef.current.onExpire?.();
          },
        });
        widgetIdRef.current = id;
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoading(false);
          setLoadError(err instanceof Error ? err.message : "Turnstile 加载失败");
        }
      });

    return () => {
      cancelled = true;
      const widgetId = widgetIdRef.current;
      widgetIdRef.current = null;
      if (widgetId && typeof window !== "undefined" && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // ignore cleanup error
        }
      }
      callbacksRef.current.onVerify("");
    };
  }, [siteKey, theme, retrySeed]);

  if (!siteKey.trim()) return null;

  return (
    <div className={className}>
      {loadError ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-400">
          <span>{loadError}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setRetrySeed((prev) => prev + 1)}
            className="h-7 px-2 text-xs shrink-0 gap-1"
          >
            <RefreshCw className="h-3 w-3" />
            重试
          </Button>
        </div>
      ) : (
        <div className="relative min-h-[65px] w-full">
          {loading ? (
            <div className="flex h-[65px] w-full items-center justify-center rounded-xl border border-ink/10 bg-ink/5 text-xs text-fg-45">
              正在加载人机验证...
            </div>
          ) : null}
          <div ref={containerRef} className={loading ? "sr-only" : "w-full"} />
        </div>
      )}
    </div>
  );
});
