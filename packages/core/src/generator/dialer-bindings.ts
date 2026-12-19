/**
 * 中转代理组绑定与派生链式节点解析（纯函数、无模板默认配置依赖）
 */

import type { ParsedNode } from "@subfuse/core/types/node";
import type { DialerProxyGroup } from "@subfuse/core/types/template-config";
import type { CustomProxyGroup } from "@subfuse/core/types/config";
import { PROXY_GROUP_MODULES } from "./proxy-group-modules";

export interface ResolvedDialerProxyNodes {
  /** 基础节点（仅被全局模式中转组写入了 dialer-proxy，不含派生克隆节点） */
  baseNodes: ParsedNode[];
  /** 按分流组生效模式派生出的专属链式节点（已挂载对应 dialer-proxy 且名称全局唯一） */
  derivedNodes: ParsedNode[];
  /** 最终输出到 proxies 的全部节点 = [...baseNodes, ...derivedNodes] */
  allNodes: ParsedNode[];
  /** 每个分流组 Key（"module:<id>" / "custom:<id>"）对应的派生链式节点名列表 */
  scopedProxyNamesByGroupKey: Record<string, string[]>;
}

const BUILTIN_MODULE_ID_SET = new Set(PROXY_GROUP_MODULES.map((m) => m.id));

export function isValidDialerBindProxyGroupKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.startsWith("module:")) {
    return trimmed.slice("module:".length).trim().length > 0;
  }
  if (trimmed.startsWith("custom:")) {
    return trimmed.slice("custom:".length).trim().length > 0;
  }
  return false;
}

export function normalizeDialerBindProxyGroups(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!isValidDialerBindProxyGroupKey(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function isScopedDialerProxyGroup(group: Pick<DialerProxyGroup, "bindProxyGroups">): boolean {
  return normalizeDialerBindProxyGroups(group.bindProxyGroups).length > 0;
}

export function collectActiveProxyGroupKeys(
  enabledModules: readonly string[],
  customProxyGroups: readonly CustomProxyGroup[] = []
): Set<string> {
  const keys = new Set<string>();
  for (const rawId of enabledModules) {
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (id && BUILTIN_MODULE_ID_SET.has(id)) {
      keys.add(`module:${id}`);
    }
  }
  for (const group of customProxyGroups) {
    if (!group || group.enabled === false) continue;
    const id = typeof group.id === "string" ? group.id.trim() : "";
    const name = typeof group.name === "string" ? group.name.trim() : "";
    if (id && name) {
      keys.add(`custom:${id}`);
    }
  }
  return keys;
}

export function sanitizeDialerProxyGroups(
  groups: DialerProxyGroup[],
  availableNodeNames: Set<string>,
  availableGroupNames: Set<string>
): DialerProxyGroup[] {
  const builtinRelays = new Set<string>(["DIRECT"]);
  const normalizeList = (list: unknown) => {
    if (!Array.isArray(list)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of list) {
      const name = typeof raw === "string" ? raw.trim() : "";
      if (!name) continue;
      if (seen.has(name)) continue;
      seen.add(name);
      out.push(name);
    }
    return out;
  };

  return groups.map((g) => {
    const relayNodes = normalizeList(g.relayNodes).filter(
      (n) => builtinRelays.has(n) || availableNodeNames.has(n) || availableGroupNames.has(n)
    );
    const targetNodes = normalizeList(g.targetNodes).filter((n) => availableNodeNames.has(n));
    const bindProxyGroups = normalizeDialerBindProxyGroups(g.bindProxyGroups);
    const bindPatch = bindProxyGroups.length > 0 ? { bindProxyGroups } : { bindProxyGroups: undefined };

    // 若中转节点为空，则该组无法工作：同时清空目标节点，避免 dialer-proxy 指向一个不存在的组。
    if (relayNodes.length === 0) {
      return { ...g, ...bindPatch, relayNodes: [], targetNodes: [] };
    }

    return { ...g, ...bindPatch, relayNodes, targetNodes };
  });
}

/**
 * 给全局模式中转组的目标节点直接添加 dialer-proxy 属性
 * （已绑定 bindProxyGroups 的中转组由 resolveDialerProxyNodes 克隆派生，不修改原节点）
 */
export function applyDialerProxy(
  nodes: ParsedNode[],
  groups: DialerProxyGroup[]
): ParsedNode[] {
  // 构建节点名 -> 中转组名的映射（仅针对全局模式中转组）
  const nodeToDialer = new Map<string, string>();

  for (const group of groups) {
    if (isScopedDialerProxyGroup(group)) continue;
    for (const targetNode of group.targetNodes) {
      // 一个节点只能使用一个全局中转组
      if (!nodeToDialer.has(targetNode)) {
        nodeToDialer.set(targetNode, group.name);
      }
    }
  }

  // 修改节点，添加 dialer-proxy
  return nodes.map((node) => {
    const dialerName = nodeToDialer.get(node.name);
    if (dialerName) {
      return {
        ...node,
        "dialer-proxy": dialerName,
      } as ParsedNode & { "dialer-proxy": string };
    }
    return node;
  });
}

/**
 * 同时处理全局模式与按分流组生效模式的中转代理节点：
 * - 全局模式（未配置 bindProxyGroups）：原地给目标节点挂载 dialer-proxy
 * - 按分流组生效模式（配置了 bindProxyGroups）：克隆派生专属链式节点并记录与各分流组的映射
 */
export function resolveDialerProxyNodes(options: {
  nodes: ParsedNode[];
  groups: DialerProxyGroup[];
  activeGroupKeys: Set<string>;
}): ResolvedDialerProxyNodes {
  const { nodes, groups, activeGroupKeys } = options;
  const baseNodes = applyDialerProxy(nodes, groups);
  const derivedNodes: ParsedNode[] = [];
  const scopedProxyNamesByGroupKey: Record<string, string[]> = {};
  const usedNames = new Set(baseNodes.map((n) => n.name));
  const originalNodeByName = new Map(nodes.map((n) => [n.name, n]));

  const makeUniqueDerivedName = (targetNodeName: string, groupName: string): string => {
    const base = `${targetNodeName} [${groupName}]`;
    if (!usedNames.has(base)) {
      usedNames.add(base);
      return base;
    }
    let suffix = 2;
    let candidate = `${base} (${suffix})`;
    while (usedNames.has(candidate)) {
      suffix += 1;
      candidate = `${base} (${suffix})`;
    }
    usedNames.add(candidate);
    return candidate;
  };

  for (const group of groups) {
    if (!isScopedDialerProxyGroup(group)) continue;
    const groupName = typeof group.name === "string" ? group.name.trim() : "";
    if (!groupName || group.relayNodes.length === 0 || group.targetNodes.length === 0) continue;

    const boundKeys = normalizeDialerBindProxyGroups(group.bindProxyGroups).filter((key) =>
      activeGroupKeys.has(key)
    );
    if (boundKeys.length === 0) continue;

    for (const targetName of group.targetNodes) {
      const originalNode = originalNodeByName.get(targetName);
      if (!originalNode) continue;

      const derivedName = makeUniqueDerivedName(originalNode.name, groupName);
      const { ["dialer-proxy"]: _previousDialer, ...cleanOriginal } =
        originalNode as unknown as Record<string, unknown>;
      derivedNodes.push({
        ...cleanOriginal,
        name: derivedName,
        "dialer-proxy": groupName,
      } as unknown as ParsedNode);

      for (const key of boundKeys) {
        const list = (scopedProxyNamesByGroupKey[key] ??= []);
        if (!list.includes(derivedName)) {
          list.push(derivedName);
        }
      }
    }
  }

  return {
    baseNodes,
    derivedNodes,
    allNodes: derivedNodes.length > 0 ? [...baseNodes, ...derivedNodes] : baseNodes,
    scopedProxyNamesByGroupKey,
  };
}
