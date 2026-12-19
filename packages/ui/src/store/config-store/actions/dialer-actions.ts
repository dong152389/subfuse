import {
  isValidDialerBindProxyGroupKey,
  normalizeDialerBindProxyGroups,
} from "@subfuse/core/generator/dialer-bindings";
import { PROXY_GROUP_MODULES } from "@subfuse/core/generator/proxy-groups";
import type { ConfigActions, DialerProxyGroup } from "../definitions";
import type { GetState, SetAndGenerateConfig, SetState } from "../store-types";
import { normalizeRuleOrderForState } from "./proxy-group-rule-set-helpers";

type DialerActions = Pick<
  ConfigActions,
  | "addDialerProxyGroup"
  | "removeDialerProxyGroup"
  | "updateDialerProxyGroup"
  | "addNodeToDialerGroup"
  | "removeNodeFromDialerGroup"
  | "toggleDialerBindProxyGroup"
>;

const BUILTIN_MODULE_ID_SET = new Set(PROXY_GROUP_MODULES.map((m) => m.id));

export function createDialerActions(
  _set: SetState,
  _get: GetState,
  setAndGenerateConfig: SetAndGenerateConfig
): DialerActions {
  return {
    addDialerProxyGroup: (group: Omit<DialerProxyGroup, "id">) => {
      const id = `dialer-${Date.now()}`;
      setAndGenerateConfig((state) => ({
        dialerProxyGroups: [
          ...state.dialerProxyGroups,
          {
            ...group,
            enabled: group.enabled ?? true,
            id,
          },
        ],
      }));
    },

    removeDialerProxyGroup: (id: string) => {
      setAndGenerateConfig((state) => {
        // 分组删除后监听绑定失去目标且无 UI 入口可清理，必须连带移除
        const nextGroupListeners = state.groupListeners.filter(
          (binding) => !(binding && binding.target && binding.target.kind === "dialer" && binding.target.id === id),
        );
        return {
          dialerProxyGroups: state.dialerProxyGroups.filter((g) => g.id !== id),
          ...(nextGroupListeners.length !== state.groupListeners.length
            ? { groupListeners: nextGroupListeners }
            : {}),
        };
      });
    },

    updateDialerProxyGroup: (id: string, group: Partial<DialerProxyGroup>) => {
      setAndGenerateConfig((state) => ({
        dialerProxyGroups: state.dialerProxyGroups.map((g) => {
          if (g.id !== id) return g;
          const next = { ...g, ...group };
          if (Object.prototype.hasOwnProperty.call(group, "bindProxyGroups")) {
            const normalized = normalizeDialerBindProxyGroups(group.bindProxyGroups);
            if (normalized.length > 0) {
              next.bindProxyGroups = normalized;
            } else {
              delete next.bindProxyGroups;
            }
          }
          return next;
        }),
      }));
    },

    addNodeToDialerGroup: (groupId: string, nodeName: string, isRelay: boolean) => {
      setAndGenerateConfig((state) => ({
        dialerProxyGroups: state.dialerProxyGroups.map((g) => {
          if (g.id !== groupId) return g;
          if (isRelay) {
            // 添加到中转节点列表
            if (g.relayNodes.includes(nodeName)) return g;
            return { ...g, relayNodes: [...g.relayNodes, nodeName] };
          } else {
            // 添加到目标节点列表
            if (g.targetNodes.includes(nodeName)) return g;
            return { ...g, targetNodes: [...g.targetNodes, nodeName] };
          }
        }),
      }));
    },

    removeNodeFromDialerGroup: (groupId: string, nodeName: string, isRelay: boolean) => {
      setAndGenerateConfig((state) => ({
        dialerProxyGroups: state.dialerProxyGroups.map((g) => {
          if (g.id !== groupId) return g;
          if (isRelay) {
            return { ...g, relayNodes: g.relayNodes.filter((n) => n !== nodeName) };
          } else {
            return { ...g, targetNodes: g.targetNodes.filter((n) => n !== nodeName) };
          }
        }),
      }));
    },

    toggleDialerBindProxyGroup: (groupId: string, rawGroupKey: string) => {
      const groupKey = typeof rawGroupKey === "string" ? rawGroupKey.trim() : "";
      if (!groupKey || !isValidDialerBindProxyGroupKey(groupKey)) return;

      setAndGenerateConfig((state) => {
        const targetGroup = state.dialerProxyGroups.find((g) => g.id === groupId);
        if (!targetGroup) return state;

        const currentKeys = normalizeDialerBindProxyGroups(targetGroup.bindProxyGroups);
        const isRemoving = currentKeys.includes(groupKey);
        const nextKeys = isRemoving
          ? currentKeys.filter((k) => k !== groupKey)
          : [...currentKeys, groupKey];

        const nextDialerProxyGroups = state.dialerProxyGroups.map((g) => {
          if (g.id !== groupId) return g;
          const next = { ...g };
          if (nextKeys.length > 0) {
            next.bindProxyGroups = nextKeys;
          } else {
            delete next.bindProxyGroups;
          }
          return next;
        });

        // 勾选内置分流组时，若该分流组尚未启用或被隐藏，则自动启用并取消隐藏
        if (!isRemoving && groupKey.startsWith("module:")) {
          const moduleId = groupKey.slice("module:".length);
          if (BUILTIN_MODULE_ID_SET.has(moduleId)) {
            const nextEnabledProxyGroups = state.enabledProxyGroups.includes(moduleId)
              ? state.enabledProxyGroups
              : [...state.enabledProxyGroups, moduleId];
            const nextHiddenProxyGroups = state.hiddenProxyGroups.includes(moduleId)
              ? state.hiddenProxyGroups.filter((id) => id !== moduleId)
              : state.hiddenProxyGroups;

            if (
              nextEnabledProxyGroups !== state.enabledProxyGroups ||
              nextHiddenProxyGroups !== state.hiddenProxyGroups
            ) {
              return {
                dialerProxyGroups: nextDialerProxyGroups,
                enabledProxyGroups: nextEnabledProxyGroups,
                hiddenProxyGroups: nextHiddenProxyGroups,
                ruleOrder: normalizeRuleOrderForState({
                  ...state,
                  enabledProxyGroups: nextEnabledProxyGroups,
                }),
              };
            }
          }
        }

        // 勾选自定义分流组时，若处于停用状态则自动启用
        if (!isRemoving && groupKey.startsWith("custom:")) {
          const customId = groupKey.slice("custom:".length);
          const customGroup = state.customProxyGroups.find((g) => g.id === customId);
          if (customGroup && customGroup.enabled === false) {
            return {
              dialerProxyGroups: nextDialerProxyGroups,
              customProxyGroups: state.customProxyGroups.map((g) =>
                g.id === customId ? { ...g, enabled: true } : g
              ),
            };
          }
        }

        return { dialerProxyGroups: nextDialerProxyGroups };
      });
    },
  };
}

