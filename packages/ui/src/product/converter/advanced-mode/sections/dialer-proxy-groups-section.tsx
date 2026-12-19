"use client";

import * as React from "react";
import { Check, ChevronDown, ChevronRight, Link as LinkIcon, Pencil, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { Badge } from "@subfuse/ui/components/ui/badge";
import { Button } from "@subfuse/ui/components/ui/button";
import { confirmDialog } from "@subfuse/ui/components/ui/confirm-dialog";
import { IconButton } from "@subfuse/ui/components/ui/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@subfuse/ui/components/ui/dropdown-menu";
import { Input } from "@subfuse/ui/components/ui/input";
import { Switch } from "@subfuse/ui/components/ui/switch";
import { toast } from "@subfuse/ui/components/ui/toaster";
import { DEFAULT_LOAD_BALANCE_STRATEGY, type ProxyGroupGroupType } from "@subfuse/core/types/config";
import {
  isScopedDialerProxyGroup,
  normalizeDialerBindProxyGroups,
} from "@subfuse/core/generator/dialer-bindings";
import { PROXY_GROUP_MODULES } from "@subfuse/core/generator/proxy-groups";
import { resolveProxyGroupModuleName } from "@subfuse/core/proxy-group-name";
import { getValidDialerRelayGroupNames } from "@subfuse/core/subscription/dialer-relay-group-names";
import { resolveNodeNameFilter } from "@subfuse/core/subscription/node-name-filter";
import { cn } from "@subfuse/ui/lib/utils";
import { useConfigStore, PRESET_RELAY_NAMES } from "@subfuse/ui/store/config-store";
import { useProductInteractionAdapter } from "@subfuse/ui/product/interactions";
import { SectionHeader } from "../section-header";
import {
  buildProxyGroupName,
  parseProxyGroupNameDraft,
  ProxyGroupNameEditor,
  type ProxyGroupNameDraft,
} from "./proxy-group-name-editor";
import { ProxyGroupSummary } from "./proxy-group-summary";
import {
  getLoadBalanceStrategyLabel,
  getProxyGroupTypeLabel,
} from "./proxy-group-type-menu";
import { GroupAdvancedSettingsDialog } from "./group-advanced-settings-dialog";
import { findGroupListenerBinding } from "./group-listener-settings";

type DialerSelectableNode = {
  name: string;
  type: string;
};

const DIRECT_RELAY_OPTION: DialerSelectableNode = { name: "DIRECT", type: "DIRECT" };
const DIALER_NODE_LIST_HEIGHT_CLASS = "max-h-56 overflow-y-auto custom-scrollbar space-y-1";
const EXCLUDED_BIND_MODULE_IDS = new Set(["select", "auto", "ad", "private", "cn"]);
const PRIORITY_BIND_MODULE_IDS = new Set(["ai", "gemini"]);

type BindableProxyGroupOption = {
  key: string;
  name: string;
  kind: "module" | "custom";
  enabled: boolean;
};

export function DialerProxyGroupsSection({
  isExpanded,
  onToggle,
}: {
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const {
    nodes,
    nodeNameFilter,
    dialerProxyGroups,
    customProxyGroups,
    enabledProxyGroups,
    hiddenProxyGroups = [],
    proxyGroupNameOverrides,
    addDialerProxyGroup,
    removeDialerProxyGroup,
    updateDialerProxyGroup,
    addNodeToDialerGroup,
    removeNodeFromDialerGroup,
    toggleDialerBindProxyGroup,
    groupListeners = [],
    setGroupListener,
    dnsYaml,
    mixedPort,
    listenerPorts = {},
  } = useConfigStore();

  const [expandedDialerGroups, setExpandedDialerGroups] = React.useState<Set<string>>(new Set());
  const [showDialerMenu, setShowDialerMenu] = React.useState(false);
  const [customDialerDraft, setCustomDialerDraft] = React.useState<ProxyGroupNameDraft>({
    emoji: "🔗",
    name: "",
  });
  const [editingDialerGroupId, setEditingDialerGroupId] = React.useState<string | null>(null);
  const [editingDialerGroupDraft, setEditingDialerGroupDraft] = React.useState<ProxyGroupNameDraft>({
    emoji: "🔗",
    name: "",
  });
  const [relaySearchByGroupId, setRelaySearchByGroupId] = React.useState<Record<string, string>>({});
  const [targetSearchByGroupId, setTargetSearchByGroupId] = React.useState<Record<string, string>>({});
  const [settingsDialerGroupId, setSettingsDialerGroupId] = React.useState<string | null>(null);
  // 注意：新增 useState 追加在末尾，保持既有测试的 setter 索引稳定
  const [expandedBindPickers, setExpandedBindPickers] = React.useState<Set<string>>(new Set());
  const [bindSearchByGroupId, setBindSearchByGroupId] = React.useState<Record<string, string>>({});
  const listenerConflictState = React.useMemo(
    () => ({ dnsYaml, mixedPort, listenerPorts, groupListeners }),
    [dnsYaml, mixedPort, listenerPorts, groupListeners]
  );
  const interactions = useProductInteractionAdapter();
  const effectiveNodes = React.useMemo(
    () => resolveNodeNameFilter(nodes, nodeNameFilter).effectiveNodes,
    [nodeNameFilter, nodes],
  );
  const rawNodeNameSet = React.useMemo(() => new Set(nodes.map((node) => node.name)), [nodes]);
  const effectiveNodeNameSet = React.useMemo(() => new Set(effectiveNodes.map((node) => node.name)), [effectiveNodes]);
  const validRelayGroupNames = React.useMemo(
    () => getValidDialerRelayGroupNames({ customProxyGroups, enabledGroups: enabledProxyGroups, proxyGroupNameOverrides }),
    [customProxyGroups, enabledProxyGroups, proxyGroupNameOverrides],
  );
  const toggleDialerGroupExpand = (groupId: string) => {
    setExpandedDialerGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  const resolveModuleFullName = React.useCallback(
    (module: (typeof PROXY_GROUP_MODULES)[number]) =>
      resolveProxyGroupModuleName(module, proxyGroupNameOverrides?.[module.id]),
    [proxyGroupNameOverrides]
  );

  const toggleBindPickerExpand = (groupId: string) => {
    setExpandedBindPickers((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const bindableProxyGroups = React.useMemo<BindableProxyGroupOption[]>(() => {
    const enabledSet = new Set(enabledProxyGroups);
    const hiddenSet = new Set(hiddenProxyGroups);
    const builtinOptions: BindableProxyGroupOption[] = PROXY_GROUP_MODULES
      .filter((module) => !EXCLUDED_BIND_MODULE_IDS.has(module.id))
      .map((module) => ({
        key: `module:${module.id}`,
        name: resolveModuleFullName(module),
        kind: "module" as const,
        enabled: enabledSet.has(module.id) && !hiddenSet.has(module.id),
      }))
      .sort((a, b) => {
        const aPriority = PRIORITY_BIND_MODULE_IDS.has(a.key.slice("module:".length)) ? 0 : 1;
        const bPriority = PRIORITY_BIND_MODULE_IDS.has(b.key.slice("module:".length)) ? 0 : 1;
        if (aPriority !== bPriority) return aPriority - bPriority;
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return 0;
      });
    const customOptions: BindableProxyGroupOption[] = customProxyGroups
      .filter(
        (group) =>
          group &&
          typeof group.id === "string" &&
          group.id.trim().length > 0 &&
          typeof group.name === "string" &&
          group.name.trim().length > 0
      )
      .map((group) => ({
        key: `custom:${group.id}`,
        name: group.name.trim(),
        kind: "custom" as const,
        enabled: group.enabled !== false,
      }));
    return [...builtinOptions, ...customOptions];
  }, [customProxyGroups, enabledProxyGroups, hiddenProxyGroups, resolveModuleFullName]);

  const bindableGroupByKey = React.useMemo(
    () => new Map(bindableProxyGroups.map((item) => [item.key, item])),
    [bindableProxyGroups]
  );

  const getAllGroupNamesForUniqCheck = React.useCallback(() => {
    const names: string[] = [];
    for (const m of PROXY_GROUP_MODULES) names.push(resolveModuleFullName(m));
    for (const g of customProxyGroups) {
      const name = typeof g.name === "string" ? g.name.trim() : "";
      if (name) names.push(name);
    }
    for (const g of dialerProxyGroups) {
      const name = g && typeof g.name === "string" ? g.name.trim() : "";
      if (name) names.push(name);
    }
    return names;
  }, [customProxyGroups, dialerProxyGroups, resolveModuleFullName]);

  const handleAddDialerGroup = (name: string) => {
    const nextName = name.trim();
    if (nextName) {
      const all = new Set(getAllGroupNamesForUniqCheck());
      if (all.has(nextName)) {
        toast({ title: "代理组名称已存在，请换一个名称。", variant: "warning" });
        return;
      }
      addDialerProxyGroup({
        name: nextName,
        enabled: true,
        relayNodes: [],
        targetNodes: [],
        type: "select", // 默认手动
      });
      interactions.proxyGroupAdded?.({ groupType: "dialer_select" });
      setShowDialerMenu(false);
      setCustomDialerDraft({ emoji: "🔗", name: "" });
    }
  };

  // 获取可用于中转的节点（未被全局中转组或本组用作目标节点）
  const getAvailableRelayNodes = (excludeGroupId?: string) => {
    const usedTargets = new Set<string>();
    for (const group of dialerProxyGroups) {
      const isSelf = group.id === excludeGroupId;
      const isEnabled = group.enabled !== false;
      if (!isEnabled && !isSelf) continue;
      // 绑定分流组的中转组使用克隆派生节点，不修改原节点，因此仅本组内部禁止自环；
      // 全局模式中转组会直接改写原节点，其落地节点不能再被其他组当作中转入口。
      if (!isSelf && isScopedDialerProxyGroup(group)) continue;
      for (const node of group.targetNodes) {
        usedTargets.add(node);
      }
    }

    const available = effectiveNodes
      .filter((n) => !usedTargets.has(n.name))
      .map((n) => ({
        name: n.name,
        type: n.type,
      })) as DialerSelectableNode[];

    const availableProxyGroups = [
      ...PROXY_GROUP_MODULES.map((module) => ({
        name: resolveModuleFullName(module),
        type: "内置组",
      }) as DialerSelectableNode).filter((group) => validRelayGroupNames.has(group.name)),
      ...customProxyGroups
        .filter((group) => group.enabled !== false)
        .map((group) => ({
          name: typeof group.name === "string" ? group.name.trim() : "",
          type: "自定义组",
        }))
        .filter((group) => validRelayGroupNames.has(group.name)),
    ];

    // 中转组允许选择 DIRECT（直连）作为“入口”
    // 注意：这里只用于 dialer-proxy 的代理组 proxies 字段，Clash/Mihomo 支持 DIRECT。
    // excludeGroupId 用于在该组停用时仍保留“自身 targetNodes 不可作为中转节点”的约束
    return [DIRECT_RELAY_OPTION, ...available, ...availableProxyGroups];
  };

  return (
    <div>
      <SectionHeader
        icon={LinkIcon}
        title="中转代理组"
        isExpanded={isExpanded}
        onToggle={onToggle}
        badge={
          <Badge
            variant="outline"
            className={cn(
              "ml-auto",
              dialerProxyGroups.length > 0
                ? "border-blue-500/50 bg-blue-500/10 text-blue-300"
                : "border-ink/15 bg-ink/5 text-fg-60"
            )}
          >
            {dialerProxyGroups.length > 0 ? `${dialerProxyGroups.length} 组` : "可选"}
          </Badge>
        }
      />

      {isExpanded && (
        <div className="mt-2 space-y-3 pl-6">
          {/* 已有的中转组 */}
          {dialerProxyGroups.map((group) => {
            const isEnabled = group.enabled !== false;
            const boundGroupKeys = normalizeDialerBindProxyGroups(group.bindProxyGroups);
            const isScoped = boundGroupKeys.length > 0;
            const visibleRelayCount = group.relayNodes.filter(
              (name) => !rawNodeNameSet.has(name) || effectiveNodeNameSet.has(name),
            ).length;
            const visibleTargetCount = group.targetNodes.filter((name) =>
              effectiveNodeNameSet.has(name),
            ).length;
            const isEditing = editingDialerGroupId === group.id;
            const dialerGroupType: ProxyGroupGroupType = group.type;
            const dialerStrategy = group.strategy ?? DEFAULT_LOAD_BALANCE_STRATEGY;
            const dialerTypeLabel =
              dialerGroupType === "load-balance"
                ? `${getProxyGroupTypeLabel(dialerGroupType)} / ${getLoadBalanceStrategyLabel(dialerStrategy)}`
                : getProxyGroupTypeLabel(dialerGroupType);
            const relaySearchKeyword = (relaySearchByGroupId[group.id] ?? "").trim().toLowerCase();
            const targetSearchKeyword = (targetSearchByGroupId[group.id] ?? "").trim().toLowerCase();
            const bindSearchKeyword = (bindSearchByGroupId[group.id] ?? "").trim().toLowerCase();
            const isBindPickerExpanded = expandedBindPickers.has(group.id);
            const visibleBindableGroups = bindSearchKeyword
              ? bindableProxyGroups.filter((item) => item.name.toLowerCase().includes(bindSearchKeyword))
              : bindableProxyGroups;
            const scopeSummaryLabel = isScoped
              ? boundGroupKeys.length === 1
                ? `仅 ${bindableGroupByKey.get(boundGroupKeys[0])?.name ?? "1 个分流组"}`
                : `仅 ${boundGroupKeys.length} 个分流组`
              : "全局生效";
            const availableRelayNodes = getAvailableRelayNodes(group.id);
            const visibleRelayNodes = relaySearchKeyword
              ? availableRelayNodes.filter((node) => {
                  const displayName = node.name === "DIRECT" ? "DIRECT（直连）" : node.name;
                  return displayName.toLowerCase().includes(relaySearchKeyword);
                })
              : availableRelayNodes;
            const availableTargetNodes = effectiveNodes.filter((node) => !group.relayNodes.includes(node.name));
            const visibleTargetNodes = targetSearchKeyword
              ? availableTargetNodes.filter((node) => node.name.toLowerCase().includes(targetSearchKeyword))
              : availableTargetNodes;
            const commitRename = () => {
              const nextName = buildProxyGroupName(editingDialerGroupDraft);
              if (!nextName) return;

              const all = new Set(getAllGroupNamesForUniqCheck());
              all.delete(group.name.trim());
              if (all.has(nextName)) {
                toast({ title: "代理组名称已存在，请换一个名称。", variant: "warning" });
                return;
              }

              updateDialerProxyGroup(group.id, { name: nextName });
              setEditingDialerGroupId(null);
              setEditingDialerGroupDraft({ emoji: "🔗", name: "" });
            };

            const cancelRename = () => {
              setEditingDialerGroupId(null);
              setEditingDialerGroupDraft({ emoji: "🔗", name: "" });
            };

            return (
              <div key={group.id} className="bg-ink/5 rounded-lg border border-ink/10">
              {/* 组标题 */}
              <div
                className={cn(
                  "relative flex items-center gap-2 px-3 py-2",
                  !isEditing && "cursor-pointer",
                )}
              >
                {!isEditing && (
                  <button
                    type="button"
                    className="absolute inset-0 z-0 cursor-pointer rounded-none transition-colors hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring-inset"
                    aria-label={expandedDialerGroups.has(group.id) ? `收起 ${group.name}` : `展开 ${group.name}`}
                    aria-expanded={expandedDialerGroups.has(group.id)}
                    onClick={() => toggleDialerGroupExpand(group.id)}
                    title={expandedDialerGroups.has(group.id) ? "收起" : "展开"}
                  />
                )}
                {expandedDialerGroups.has(group.id) ? (
                  <ChevronDown className="pointer-events-none relative z-10 h-4 w-4 text-fg-50" aria-hidden="true" />
                ) : (
                  <ChevronRight className="pointer-events-none relative z-10 h-4 w-4 text-fg-50" aria-hidden="true" />
                )}

                {isEditing ? (
                  <ProxyGroupNameEditor
                    value={editingDialerGroupDraft}
                    onChange={setEditingDialerGroupDraft}
                    namePlaceholder="中转组名称"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename();
                      if (e.key === "Escape") cancelRename();
                    }}
                  />
                ) : (
                  <div className="pointer-events-none relative z-10 flex min-w-0 items-center gap-1">
                    <span className="text-sm font-medium text-fg truncate" title={group.name}>
                      {group.name}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="pointer-events-auto h-7 px-2"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingDialerGroupId(group.id);
                        setEditingDialerGroupDraft(parseProxyGroupNameDraft(group.name, ""));
                      }}
                      title="改名"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}

                {isEditing ? (
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" className="h-7 px-2" onClick={commitRename} title="保存">
                      <Check className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 px-2" onClick={cancelRename} title="取消">
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <ProxyGroupSummary
                      className="pointer-events-none relative z-10 ml-auto flex"
                      disabled={!isEnabled}
                      items={[
                        { label: scopeSummaryLabel, tone: "muted" },
                        { label: `${visibleRelayCount} 中转`, tone: "accent" },
                        { label: `${visibleTargetCount} 落地`, tone: "success", separator: "arrow" },
                      ]}
                    />
                    <Switch
                      aria-label={`启用 ${group.name} 中转组`}
                      checked={isEnabled}
                      className="pointer-events-auto relative z-10"
                      onCheckedChange={(checked) => {
                        const nextEnabled = Boolean(checked);
                        if (!nextEnabled) {
                          updateDialerProxyGroup(group.id, { enabled: false });
                          return;
                        }

                        const otherEnabledGroups = dialerProxyGroups.filter(
                          (g) => g.id !== group.id && g.enabled !== false
                        );
                        const otherGlobalTargets = new Set<string>();
                        const otherRelayNodeNames = new Set<string>();
                        for (const g of otherEnabledGroups) {
                          if (!isScopedDialerProxyGroup(g)) {
                            for (const t of g.targetNodes) {
                              if (effectiveNodeNameSet.has(t)) otherGlobalTargets.add(t);
                            }
                          }
                          for (const r of g.relayNodes) {
                            if (effectiveNodeNameSet.has(r)) otherRelayNodeNames.add(r);
                          }
                        }

                        // 按分流组生效模式采用克隆派生节点，落地节点不与其他组互斥
                        const nextTargetNodes = isScoped
                          ? group.targetNodes
                          : group.targetNodes.filter(
                              (n) =>
                                !effectiveNodeNameSet.has(n) ||
                                (!otherGlobalTargets.has(n) && !otherRelayNodeNames.has(n))
                            );
                        const nextRelayNodes = group.relayNodes.filter((n) => {
                          if (n === "DIRECT") return true;
                          if (!rawNodeNameSet.has(n)) return true; // 代理组等
                          if (!effectiveNodeNameSet.has(n)) return true;
                          return !otherGlobalTargets.has(n);
                        });

                        const removedTargets = group.targetNodes.length - nextTargetNodes.length;
                        const removedRelays = group.relayNodes.length - nextRelayNodes.length;

                        updateDialerProxyGroup(group.id, {
                          enabled: true,
                          relayNodes: nextRelayNodes,
                          targetNodes: nextTargetNodes,
                        });

                        if (removedTargets > 0 || removedRelays > 0) {
                          toast({
                            title: "中转组已启用并自动修正冲突",
                            description: [
                              removedRelays > 0 ? `已移除 ${removedRelays} 个冲突中转节点` : null,
                              removedTargets > 0 ? `已移除 ${removedTargets} 个冲突落地节点` : null,
                            ]
                              .filter(Boolean)
                              .join("；"),
                            variant: "warning",
                          });
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="pointer-events-auto relative z-10 h-7 shrink-0 px-2 text-fg-35 hover:text-indigo-200"
                      title={`高级设置（类型：${dialerTypeLabel}）`}
                      aria-label={`打开 ${group.name} 高级设置`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSettingsDialerGroupId(group.id);
                      }}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      {(dialerGroupType !== "select" ||
                        Boolean(findGroupListenerBinding(groupListeners, { kind: "dialer", id: group.id }))) && (
                        <span
                          aria-hidden="true"
                          className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-indigo-400"
                        />
                      )}
                    </Button>
                    <IconButton
                      label={`删除 ${group.name} 中转组`}
                      variant="ghost"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const listenerBinding = findGroupListenerBinding(groupListeners, { kind: "dialer", id: group.id });
                        if (listenerBinding) {
                          const ok = await confirmDialog({
                            title: `确认删除「${group.name}」？`,
                            description: (
                              <span className="block pt-2">
                                <span className="block rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 leading-6 text-amber-100/90">
                                  <span className="font-medium text-amber-200">警告：</span>
                                  该中转组已绑定监听端口 {listenerBinding.port}，删除中转组会一并移除该监听端口。
                                </span>
                              </span>
                            ),
                            confirmText: "删除",
                            variant: "warning",
                          });
                          if (!ok) return;
                        }
                        removeDialerProxyGroup(group.id);
                      }}
                      className="pointer-events-auto relative z-10 h-7 w-7 p-1 text-fg-30 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </>
                )}
              </div>

              {/* 展开的组内容 */}
              {expandedDialerGroups.has(group.id) && (
                <div className="px-3 pb-3 space-y-3 border-t border-ink/10">
                  {/* 适用分流组（按规则生效） */}
                  <div className="mt-3 rounded-md border border-ink/10 bg-ink/5 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-medium text-fg-70">适用分流组（按规则生效）</p>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] px-1.5 py-0",
                            isScoped
                              ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                              : "border-ink/15 bg-ink/5 text-fg-50"
                          )}
                        >
                          {isScoped ? `仅 ${boundGroupKeys.length} 个分流组` : "全局模式"}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isScoped && (
                          <button
                            type="button"
                            className="text-[11px] text-fg-45 hover:text-fg-75 transition-colors cursor-pointer"
                            onClick={() => updateDialerProxyGroup(group.id, { bindProxyGroups: [] })}
                          >
                            恢复全局
                          </button>
                        )}
                        <button
                          type="button"
                          aria-expanded={isBindPickerExpanded}
                          className="inline-flex items-center gap-1 rounded border border-ink/15 bg-ink/5 px-2 py-0.5 text-[11px] text-fg-70 hover:bg-ink/10 transition-colors cursor-pointer"
                          onClick={() => toggleBindPickerExpand(group.id)}
                        >
                          {isBindPickerExpanded ? "收起分流组" : "选择适用分流组"}
                        </button>
                      </div>
                    </div>

                    {isScoped ? (
                      <div className="flex flex-wrap gap-1.5">
                        {boundGroupKeys.map((key) => {
                          const option = bindableGroupByKey.get(key);
                          const label = option?.name ?? key;
                          return (
                            <button
                              type="button"
                              key={key}
                              aria-label={`移除适用分流组 ${label}`}
                              className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer"
                              onClick={() => toggleDialerBindProxyGroup?.(group.id, key)}
                            >
                              <span>{label}</span>
                              <X className="h-3 w-3" />
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-fg-45 leading-relaxed">
                        留空时为全局模式（直接修改落地节点）。若只想让 Gemini / ChatGPT 等指定规则走链式代理，请点击右侧「选择适用分流组」，系统将自动克隆专属链式节点并置顶到所选分流组，不污染全局测速。
                      </p>
                    )}

                    {isBindPickerExpanded && (
                      <div className="space-y-2 pt-1 border-t border-ink/10">
                        <div className="relative">
                          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-30" />
                          <Input
                            value={bindSearchByGroupId[group.id] ?? ""}
                            onChange={(e) =>
                              setBindSearchByGroupId((prev) => ({ ...prev, [group.id]: e.target.value }))
                            }
                            placeholder="搜索分流组（如 AI、Gemini、奈飞）..."
                            className="h-7 bg-ink/5 pl-7 text-xs border-ink/10"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                        <div className="max-h-44 overflow-y-auto custom-scrollbar grid grid-cols-1 sm:grid-cols-2 gap-1">
                          {visibleBindableGroups.map((item) => {
                            const isBound = boundGroupKeys.includes(item.key);
                            return (
                              <button
                                type="button"
                                key={item.key}
                                aria-pressed={isBound}
                                className={cn(
                                  "flex items-center gap-2 px-2 py-1 rounded text-xs cursor-pointer transition-colors text-left",
                                  isBound
                                    ? "bg-amber-500/20 text-amber-200"
                                    : "hover:bg-ink/5 text-fg-70"
                                )}
                                onClick={() => {
                                  const willAutoEnable = !isBound && !item.enabled;
                                  toggleDialerBindProxyGroup?.(group.id, item.key);
                                  if (willAutoEnable) {
                                    toast({
                                      title: `已自动开启「${item.name}」并绑定链式代理`,
                                      variant: "default",
                                    });
                                  }
                                }}
                              >
                                <div
                                  className={cn(
                                    "h-3 w-3 shrink-0 rounded border flex items-center justify-center",
                                    isBound ? "bg-amber-500 border-amber-500" : "border-ink/30"
                                  )}
                                >
                                  {isBound && <Check className="h-2 w-2 text-white" />}
                                </div>
                                <span className="truncate flex-1">{item.name}</span>
                                {!item.enabled && (
                                  <span className="shrink-0 text-[10px] text-fg-40">自动开启</span>
                                )}
                                {item.kind === "custom" && item.enabled && (
                                  <span className="shrink-0 text-[10px] text-fg-40">自定义</span>
                                )}
                              </button>
                            );
                          })}
                          {visibleBindableGroups.length === 0 && (
                            <p className="col-span-full text-xs text-fg-30 text-center py-2">未找到匹配分流组</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 中转节点选择 */}
                  <div>
                    <div className="mb-1 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-fg-50">中转节点（流量入口）</p>
                      <div className="relative w-full sm:max-w-[220px]">
                        <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-30" />
                        <Input
                          value={relaySearchByGroupId[group.id] ?? ""}
                          onChange={(e) =>
                            setRelaySearchByGroupId((prev) => ({ ...prev, [group.id]: e.target.value }))
                          }
                          placeholder="搜索中转节点..."
                          disabled={availableRelayNodes.length === 0}
                          className="h-7 bg-ink/5 pl-7 text-xs border-ink/10"
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                    </div>
                    <div className={DIALER_NODE_LIST_HEIGHT_CLASS}>
                      {visibleRelayNodes.map((node) => {
                        const isSelected = group.relayNodes.includes(node.name);
                        const displayName = node.name === "DIRECT" ? "DIRECT（直连）" : node.name;
                        return (
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            key={node.name}
                            className={cn(
                              "flex items-center gap-2 px-2 py-1 rounded text-xs cursor-pointer transition-colors",
                              isSelected
                                ? "bg-indigo-500/20 text-indigo-400"
                                : "hover:bg-ink/5 text-fg-70"
                            )}
                            onClick={() => {
                              if (isSelected) {
                                removeNodeFromDialerGroup(group.id, node.name, true);
                              } else {
                                addNodeToDialerGroup(group.id, node.name, true);
                              }
                            }}
                          >
                            <div
                              className={cn(
                                "h-3 w-3 rounded border flex items-center justify-center",
                                isSelected ? "bg-indigo-500 border-indigo-500" : "border-ink/30"
                              )}
                            >
                              {isSelected && <Check className="h-2 w-2 text-white" />}
                            </div>
                            <Badge variant="outline" className="text-[10px] px-1 py-0">
                              {node.type}
                            </Badge>
                            <span className="truncate">{displayName}</span>
                          </button>
                        );
                      })}
                      {availableRelayNodes.length === 0 ? (
                        <p className="text-xs text-fg-30 text-center py-2">无可用节点</p>
                      ) : relaySearchKeyword && visibleRelayNodes.length === 0 ? (
                        <p className="text-xs text-fg-30 text-center py-2">未找到匹配节点</p>
                      ) : null}
                    </div>
                  </div>

                  {/* 目标节点选择 */}
                  <div>
                    <div className="mb-1 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-fg-50">落地节点（流量出口）</p>
                      <div className="relative w-full sm:max-w-[220px]">
                        <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-30" />
                        <Input
                          value={targetSearchByGroupId[group.id] ?? ""}
                          onChange={(e) =>
                            setTargetSearchByGroupId((prev) => ({ ...prev, [group.id]: e.target.value }))
                          }
                          placeholder="搜索落地节点..."
                          disabled={availableTargetNodes.length === 0}
                          className="h-7 bg-ink/5 pl-7 text-xs border-ink/10"
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                    </div>
                    <div className={DIALER_NODE_LIST_HEIGHT_CLASS}>
                      {visibleTargetNodes.map((node) => {
                          const isSelected = group.targetNodes.includes(node.name);
                          // 仅全局模式中转组彼此互斥；按分流组生效模式采用派生克隆节点，可复用同一落地节点
                          const usedByOther =
                            !isScoped &&
                            dialerProxyGroups.some(
                              (g) =>
                                g.id !== group.id &&
                                g.enabled !== false &&
                                !isScopedDialerProxyGroup(g) &&
                                g.targetNodes.includes(node.name)
                            );
                          return (
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              key={node.name}
                              disabled={usedByOther}
                              className={cn(
                                "flex items-center gap-2 px-2 py-1 rounded text-xs transition-colors",
                                usedByOther ? "opacity-40 cursor-not-allowed" : "cursor-pointer",
                                isSelected
                                  ? "bg-green-500/20 text-green-400"
                                  : usedByOther
                                    ? ""
                                    : "hover:bg-ink/5 text-fg-70"
                              )}
                              onClick={() => {
                                if (usedByOther) return;
                                if (isSelected) {
                                  removeNodeFromDialerGroup(group.id, node.name, false);
                                } else {
                                  addNodeToDialerGroup(group.id, node.name, false);
                                }
                              }}
                            >
                              <div
                                className={cn(
                                  "h-3 w-3 rounded border flex items-center justify-center",
                                  isSelected ? "bg-green-500 border-green-500" : "border-ink/30"
                                )}
                              >
                                {isSelected && <Check className="h-2 w-2 text-white" />}
                              </div>
                              <Badge variant="outline" className="text-[10px] px-1 py-0">
                                {node.type}
                              </Badge>
                              <span className="truncate">{node.name}</span>
                              {usedByOther && (
                                <span className="text-[10px] text-fg-30 ml-auto">已被其他组使用</span>
                              )}
                            </button>
                          );
                        })}
                      {availableTargetNodes.length === 0 ? (
                        <p className="text-xs text-fg-30 text-center py-2">请先选择中转节点</p>
                      ) : targetSearchKeyword && visibleTargetNodes.length === 0 ? (
                        <p className="text-xs text-fg-30 text-center py-2">未找到匹配节点</p>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}
              </div>
            );
          })}

          {effectiveNodes.length === 0 && dialerProxyGroups.length === 0 && (
            <p className="text-xs text-fg-30 text-center py-2">请先导入节点后配置中转代理组</p>
          )}

          {/* 添加中转组按钮 */}
          <DropdownMenu open={showDialerMenu} onOpenChange={setShowDialerMenu}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-full border-dashed border-ink/20 text-xs text-fg-50 hover:border-ink/30 hover:text-fg-70"
              >
                <Plus className="h-3.5 w-3.5" />
                添加中转组
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] border-ink/10 bg-surface-raised text-fg">
              {PRESET_RELAY_NAMES.map((name) => (
                <DropdownMenuItem
                  key={name}
                  onSelect={() => handleAddDialerGroup(name)}
                  className="text-fg-70 focus:bg-ink/5 focus:text-fg"
                >
                  {name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator className="bg-ink/10" />
              <DropdownMenuLabel className="p-2 font-normal text-fg">
                  <div className="flex gap-2">
                    <ProxyGroupNameEditor
                      value={customDialerDraft}
                      onChange={setCustomDialerDraft}
                      namePlaceholder="自定义名称"
                      onKeyDown={(e) => {
                        const nextName = buildProxyGroupName(customDialerDraft);
                        if (e.key === "Enter" && nextName) {
                          handleAddDialerGroup(nextName);
                        }
                      }}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleAddDialerGroup(buildProxyGroupName(customDialerDraft))}
                      disabled={!buildProxyGroupName(customDialerDraft)}
                      className="h-7 text-xs px-2"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
              </DropdownMenuLabel>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {(() => {
        const settingsGroup = settingsDialerGroupId
          ? dialerProxyGroups.find((group) => group.id === settingsDialerGroupId)
          : undefined;
        if (!settingsGroup) return null;
        const target = { kind: "dialer" as const, id: settingsGroup.id };
        return (
          <GroupAdvancedSettingsDialog
            open
            onOpenChange={(open) => {
              if (!open) setSettingsDialerGroupId(null);
            }}
            groupName={settingsGroup.name}
            groupType={settingsGroup.type}
            strategy={settingsGroup.strategy}
            testUrl={settingsGroup.testUrl}
            listenerTarget={target}
            listenerBinding={findGroupListenerBinding(groupListeners, target)}
            conflictState={listenerConflictState}
            onSave={({ groupType, strategy, listener, testUrl }) => {
              updateDialerProxyGroup(settingsGroup.id, {
                testUrl,
                type: groupType,
                ...(groupType === "load-balance"
                  ? { strategy: strategy ?? settingsGroup.strategy ?? DEFAULT_LOAD_BALANCE_STRATEGY }
                  : { strategy: undefined }),
              });
              setGroupListener(target, listener);
            }}
          />
        );
      })()}
    </div>
  );
}
