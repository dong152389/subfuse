/**
 * 中转代理组生成器 (dialer-proxy 语法)
 * 
 * 实现原理：
 * 1. 创建中转代理组（proxy-group），包含用于中转的节点
 * 2. 全局模式（未绑定分流组）：给目标节点直接添加 dialer-proxy 属性，指向中转代理组
 * 3. 按分流组生效模式（bindProxyGroups 非空）：从原始节点克隆派生专属链式节点
 *    （如 "落地节点 [中转组]"），仅置顶注入到绑定的分流组，不污染全局/自动测速组
 */

import type { ParsedNode } from "@subfuse/core/types/node";
import type { DialerProxyGroup } from "@subfuse/core/types/template-config";
import {
  DEFAULT_LOAD_BALANCE_STRATEGY,
  type ProxyGroupGroupType,
} from "@subfuse/core/types/config";
import { DEFAULT_SUBFUSE_CONFIG } from "@subfuse/core/config/defaults";
import { buildTypedProxyGroup, uniqueProxyNames } from "./proxy-group-type";
export {
  applyDialerProxy,
  collectActiveProxyGroupKeys,
  isScopedDialerProxyGroup,
  isValidDialerBindProxyGroupKey,
  normalizeDialerBindProxyGroups,
  resolveDialerProxyNodes,
  sanitizeDialerProxyGroups,
  type ResolvedDialerProxyNodes,
} from "./dialer-bindings";

export interface DialerProxyGroupConfig {
  id: string;
  name: string;
  relayNodes: string[];      // 中转节点
  targetNodes: string[];     // 使用此中转的目标节点
  type: ProxyGroupGroupType;
  bindProxyGroups?: string[];
}

function resolveDialerGroupProxies(group: DialerProxyGroup): string[] {
  if (group.type === "direct-first") return uniqueProxyNames(["DIRECT", ...group.relayNodes]);
  if (group.type === "reject-first") return uniqueProxyNames(["REJECT", ...group.relayNodes]);
  return uniqueProxyNames(group.relayNodes);
}

/**
 * 生成中转代理组（作为 proxy-groups 的一部分）
 */
export function generateDialerProxyGroups(
  groups: DialerProxyGroup[],
  testUrl: string = DEFAULT_SUBFUSE_CONFIG.testUrl,
  testInterval: number = DEFAULT_SUBFUSE_CONFIG.testInterval,
  proxyProviderNames: string[] = []
): Array<Record<string, unknown>> {
  const providerUse = proxyProviderNames.length > 0 ? { use: proxyProviderNames } : {};
  return groups
    .map((group) => ({ group, proxies: resolveDialerGroupProxies(group) }))
    .filter(({ proxies }) => proxies.length > 0)
    .map((group) => {
      return buildTypedProxyGroup({
        name: group.group.name,
        groupType: group.group.type,
        proxies: group.proxies,
        testUrl: group.group.type === "url-test" ? group.group.testUrl || testUrl : testUrl,
        testInterval,
        strategy: group.group.strategy ?? DEFAULT_LOAD_BALANCE_STRATEGY,
        extraFields: providerUse,
        urlTestLazy: true,
      });
    });
}

/**
 * 获取所有使用中转的节点名称
 */
export function getDialerTargetNodes(groups: DialerProxyGroup[]): Set<string> {
  const targetNodes = new Set<string>();
  for (const group of groups) {
    for (const node of group.targetNodes) {
      targetNodes.add(node);
    }
  }
  return targetNodes;
}

/**
 * 获取所有中转节点名称（不应作为目标节点使用）
 */
export function getDialerRelayNodes(groups: DialerProxyGroup[]): Set<string> {
  const relayNodes = new Set<string>();
  for (const group of groups) {
    for (const node of group.relayNodes) {
      relayNodes.add(node);
    }
  }
  return relayNodes;
}

/**
 * 验证中转配置
 */
export function validateDialerConfig(
  nodes: ParsedNode[],
  group: DialerProxyGroup
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const nodeNames = new Set(nodes.map((n) => n.name));
  const builtinRelays = new Set<string>(["DIRECT"]);

  // 检查中转节点是否存在
  for (const relayNode of group.relayNodes) {
    if (builtinRelays.has(relayNode)) continue;
    if (!nodeNames.has(relayNode)) {
      errors.push(`中转节点 "${relayNode}" 不存在`);
    }
  }

  // 检查目标节点是否存在
  for (const targetNode of group.targetNodes) {
    if (!nodeNames.has(targetNode)) {
      errors.push(`目标节点 "${targetNode}" 不存在`);
    }
  }

  // 检查中转节点和目标节点是否有重叠
  const relaySet = new Set(group.relayNodes);
  for (const targetNode of group.targetNodes) {
    if (relaySet.has(targetNode)) {
      errors.push(`节点 "${targetNode}" 不能同时作为中转节点和目标节点`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
