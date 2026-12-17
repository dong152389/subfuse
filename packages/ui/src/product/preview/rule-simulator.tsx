"use client";

import * as React from "react";
import { ArrowRight, Compass, Info, Search, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import {
  parseClashConfigForSimulation,
  simulateRouting,
  type RuleSimulationResult,
} from "@subfuse/core/rules/rule-simulator";
import { Badge } from "@subfuse/ui/components/ui/badge";
import { IconButton } from "@subfuse/ui/components/ui/icon-button";
import { Input } from "@subfuse/ui/components/ui/input";
import { useConfigStore } from "@subfuse/ui/store/config-store";

const SAMPLE_QUERIES = [
  "api.openai.com",
  "muse.ai",
  "claude.ai",
  "www.baidu.com",
  "github.com",
  "192.168.1.1",
  "114.114.114.114",
] as const;

function getMatchBadgeProps(result: RuleSimulationResult): {
  label: string;
  variant: "success" | "default" | "warning" | "secondary";
} {
  switch (result.matchKind) {
    case "exact":
      return { label: "精确命中", variant: "success" };
    case "ruleset-hint":
      return { label: "规则集推断", variant: "default" };
    case "fallback":
      return { label: "兜底规则", variant: "warning" };
    default:
      return { label: "未命中", variant: "secondary" };
  }
}

function getQueryKindLabel(kind: "domain" | "ipv4" | "ipv6"): string {
  if (kind === "ipv4") return "IPv4";
  if (kind === "ipv6") return "IPv6";
  return "域名";
}

export function RuleSimulator() {
  const { generatedYaml, generatedYamlError } = useConfigStore(
    useShallow((state) => ({
      generatedYaml: state.generatedYaml,
      generatedYamlError: state.generatedYamlError,
    })),
  );

  const [queryInput, setQueryInput] = React.useState("api.openai.com");
  const [portInput, setPortInput] = React.useState("");

  const parsedConfig = React.useMemo(
    () => (generatedYaml && !generatedYamlError ? parseClashConfigForSimulation(generatedYaml) : null),
    [generatedYaml, generatedYamlError],
  );

  const result = React.useMemo(() => {
    if (!parsedConfig) return null;
    return simulateRouting(parsedConfig, queryInput, { port: portInput });
  }, [parsedConfig, queryInput, portInput]);

  if (generatedYamlError) {
    return (
      <div className="flex h-full min-h-[260px] items-center justify-center p-6 text-center">
        <p className="text-sm text-fg-60">请先修复基础与 DNS 配置中的语法错误，再进行路由调试。</p>
      </div>
    );
  }

  if (!parsedConfig) {
    return (
      <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 p-6 text-center">
        <Compass className="h-8 w-8 text-fg-40" />
        <p className="text-sm font-medium text-fg-70">暂无可调试的生成配置</p>
        <p className="max-w-sm text-xs text-fg-50">
          请先导入订阅节点或点击左侧「生成配置」，即可在此实时测试域名、URL 或 IP 的规则命中与策略链路。
        </p>
      </div>
    );
  }

  const badgeProps = result ? getMatchBadgeProps(result) : null;

  return (
    <div className="flex flex-col gap-4 p-4">
      {/* Query controls */}
      <div className="space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-40" />
            <Input
              aria-label="测试域名、URL 或 IP"
              placeholder="输入域名、URL 或 IP（如 muse.ai、https://claude.ai、192.168.1.1）"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              className="h-10 pl-9 pr-9 font-mono text-xs"
            />
            {queryInput && (
              <IconButton
                label="清空测试输入"
                variant="ghost"
                onClick={() => setQueryInput("")}
                className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-fg-50 hover:text-fg"
              >
                <X className="h-3.5 w-3.5" />
              </IconButton>
            )}
          </div>
          <Input
            aria-label="目标端口（可选）"
            placeholder="端口 (可选)"
            inputMode="numeric"
            value={portInput}
            onChange={(event) => setPortInput(event.target.value.replace(/\D/g, "").slice(0, 5))}
            className="h-10 w-full font-mono text-xs sm:w-28"
          />
        </div>

        {/* Quick samples */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-fg-40 mr-0.5">示例：</span>
          {SAMPLE_QUERIES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setQueryInput(sample)}
              className="rounded-md border border-ink/10 bg-ink/5 px-2 py-0.5 font-mono text-[11px] text-fg-65 transition-colors hover:bg-ink/10 hover:text-fg"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

      {/* Simulation output */}
      {!result || !result.query ? (
        <div className="rounded-xl border border-ink/10 bg-ink/5 p-4 text-xs text-fg-55">
          请输入有效的域名、完整 URL 或 IPv4 / IPv6 地址。
        </div>
      ) : (
        <div className="space-y-3">
          {/* Matched rule card */}
          <div className="rounded-xl border border-ink/10 bg-ink/5 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {badgeProps && <Badge variant={badgeProps.variant}>{badgeProps.label}</Badge>}
                <Badge variant="outline">{getQueryKindLabel(result.query.kind)}</Badge>
                <span className="font-mono text-xs font-medium text-fg break-all">
                  {result.query.host}
                  {result.query.port !== null ? `:${result.query.port}` : ""}
                </span>
              </div>
              {result.matchedRuleIndex !== null && (
                <span className="text-xs text-fg-50">
                  命中第 {result.matchedRuleIndex} / {result.totalRules} 条
                </span>
              )}
            </div>

            {result.matchedRule ? (
              <div className="rounded-lg border border-ink/10 bg-surface-raised/60 px-3 py-2 font-mono text-xs text-fg-80 break-all">
                {result.matchedRule}
              </div>
            ) : (
              <p className="text-xs text-fg-60">未在当前规则列表中命中任何规则。</p>
            )}

            {result.hintReason && (
              <p className="text-xs text-fg-60 flex items-start gap-1.5">
                <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-indigo-400" />
                <span>{result.hintReason}（真实运行以客户端下载的 .mrs 二进制规则集为准）</span>
              </p>
            )}

            {/* Policy group chain */}
            {result.policyChain.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-medium text-fg-60">策略组解析链路</div>
                <div className="flex flex-wrap items-center gap-2">
                  {result.policyChain.map((step, idx) => (
                    <React.Fragment key={`${step.name}-${idx}`}>
                      {idx > 0 && <ArrowRight className="h-3.5 w-3.5 text-fg-40 shrink-0" />}
                      <div className="rounded-lg border border-ink/10 bg-surface-raised/70 px-2.5 py-1.5">
                        <div className="text-xs font-medium text-fg">{step.name}</div>
                        {step.description && (
                          <div className="text-[11px] text-fg-50">{step.description}</div>
                        )}
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Preceding RULE-SET transparency */}
          {result.precedingRuleSets.length > 0 && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5 space-y-2">
              <div className="text-xs font-medium text-amber-300">
                排在前面的 {result.precedingRuleSets.length} 个远程规则集（优先级更高）
              </div>
              <p className="text-[11px] text-fg-55 leading-relaxed">
                以下规则集在配置中位于上述结果之前，且内置快捷索引暂未完整收录该域名/IP；若远程 `.mrs` 规则集包含当前目标，客户端实际会优先命中它们：
              </p>
              <div className="flex flex-wrap gap-1.5">
                {result.precedingRuleSets.slice(0, 8).map((item) => (
                  <span
                    key={`${item.ruleIndex}-${item.providerName}`}
                    className="rounded-md border border-ink/10 bg-ink/5 px-2 py-0.5 font-mono text-[11px] text-fg-70"
                    title={item.rule}
                  >
                    #{item.ruleIndex} {item.providerName} → {item.target}
                  </span>
                ))}
                {result.precedingRuleSets.length > 8 && (
                  <span className="px-1.5 py-0.5 text-[11px] text-fg-50">
                    +{result.precedingRuleSets.length - 8} 个
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Footer stats */}
          <div className="text-[11px] text-fg-45 flex items-center justify-between px-1">
            <span>
              当前配置共 {result.totalRules} 条规则 · {result.ruleSetCount} 个规则集 · {result.proxyGroupCount} 个策略组
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
