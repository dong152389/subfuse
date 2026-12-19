import { afterEach, describe, expect, it, vi } from "vitest";
import { initialState } from "../definitions";
import { createDialerActions } from "./dialer-actions";

function createHarness(overrides: Record<string, unknown> = {}) {
  let state = {
    ...structuredClone(initialState),
    ...overrides,
  } as any;

  const applyPatch = (patch: any) => {
    if (!patch || patch === state) return;
    state = { ...state, ...patch };
  };

  const setAndGenerateConfig = (updater: any) => {
    applyPatch(updater(state));
  };

  const actions = createDialerActions(() => undefined, () => state, setAndGenerateConfig);
  return { actions, getState: () => state };
}

describe("createDialerActions", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("adds, updates, and removes dialer proxy groups", () => {
    vi.spyOn(Date, "now").mockReturnValueOnce(1700000000001).mockReturnValueOnce(1700000000002);
    const { actions, getState } = createHarness({
      dialerProxyGroups: [
        {
          id: "dialer-1",
          name: "Existing",
          enabled: true,
          relayNodes: ["Relay A"],
          targetNodes: ["Target A"],
        },
      ],
    });

    actions.addDialerProxyGroup({
      name: "Default Enabled",
      relayNodes: [],
      targetNodes: [],
    } as any);
    actions.addDialerProxyGroup({
      name: "Explicit Disabled",
      enabled: false,
      relayNodes: ["Relay B"],
      targetNodes: ["Target B"],
    } as any);

    expect(getState().dialerProxyGroups).toEqual([
      {
        id: "dialer-1",
        name: "Existing",
        enabled: true,
        relayNodes: ["Relay A"],
        targetNodes: ["Target A"],
      },
      {
        id: "dialer-1700000000001",
        name: "Default Enabled",
        enabled: true,
        relayNodes: [],
        targetNodes: [],
      },
      {
        id: "dialer-1700000000002",
        name: "Explicit Disabled",
        enabled: false,
        relayNodes: ["Relay B"],
        targetNodes: ["Target B"],
      },
    ]);

    actions.updateDialerProxyGroup("dialer-1", {
      name: "Renamed",
      enabled: false,
    });
    actions.updateDialerProxyGroup("missing", { name: "Ignored" });

    expect(getState().dialerProxyGroups[0]).toMatchObject({
      id: "dialer-1",
      name: "Renamed",
      enabled: false,
    });

    actions.removeDialerProxyGroup("dialer-1700000000001");
    expect(getState().dialerProxyGroups.map((group: { id: string }) => group.id)).toEqual([
      "dialer-1",
      "dialer-1700000000002",
    ]);
  });

  it("removes the group listener binding when deleting a dialer proxy group", () => {
    const { actions, getState } = createHarness({
      dialerProxyGroups: [
        { id: "dialer-1", name: "Relay", enabled: true, relayNodes: [], targetNodes: [] },
      ],
      groupListeners: [
        { id: "gl-1", target: { kind: "dialer", id: "dialer-1" }, port: 7891 },
        { id: "gl-2", target: { kind: "custom", id: "custom-1" }, port: 7892 },
      ],
    });

    actions.removeDialerProxyGroup("dialer-1");

    expect(getState().dialerProxyGroups).toEqual([]);
    expect(getState().groupListeners).toEqual([
      { id: "gl-2", target: { kind: "custom", id: "custom-1" }, port: 7892 },
    ]);
  });

  it("adds and removes relay or target nodes without duplicates", () => {
    const { actions, getState } = createHarness({
      dialerProxyGroups: [
        {
          id: "dialer-1",
          name: "Relay",
          enabled: true,
          relayNodes: ["Relay A"],
          targetNodes: ["Target A"],
        },
        {
          id: "dialer-2",
          name: "Untouched",
          enabled: true,
          relayNodes: ["Relay Z"],
          targetNodes: ["Target Z"],
        },
      ],
    });

    actions.addNodeToDialerGroup("dialer-1", "Relay B", true);
    actions.addNodeToDialerGroup("dialer-1", "Relay B", true);
    actions.addNodeToDialerGroup("dialer-1", "Target B", false);
    actions.addNodeToDialerGroup("dialer-1", "Target B", false);
    actions.addNodeToDialerGroup("missing", "Ignored", true);

    expect(getState().dialerProxyGroups[0]).toMatchObject({
      relayNodes: ["Relay A", "Relay B"],
      targetNodes: ["Target A", "Target B"],
    });
    expect(getState().dialerProxyGroups[1]).toMatchObject({
      relayNodes: ["Relay Z"],
      targetNodes: ["Target Z"],
    });

    actions.removeNodeFromDialerGroup("dialer-1", "Relay A", true);
    actions.removeNodeFromDialerGroup("dialer-1", "Target A", false);
    actions.removeNodeFromDialerGroup("missing", "Ignored", false);

    expect(getState().dialerProxyGroups[0]).toMatchObject({
      relayNodes: ["Relay B"],
      targetNodes: ["Target B"],
    });
    expect(getState().dialerProxyGroups[1]).toMatchObject({
      relayNodes: ["Relay Z"],
      targetNodes: ["Target Z"],
    });
  });

  it("toggles bindProxyGroups and auto-enables disabled or hidden rule groups", () => {
    const { actions, getState } = createHarness({
      enabledProxyGroups: ["select", "auto", "final"],
      hiddenProxyGroups: ["gemini"],
      customProxyGroups: [
        { id: "custom-ai", name: "自定义 AI", emoji: "🧩", groupType: "select", enabled: false },
      ],
      dialerProxyGroups: [
        {
          id: "dialer-1",
          name: "🤖 AI 中转",
          enabled: true,
          type: "select",
          relayNodes: ["HK"],
          targetNodes: ["US"],
        },
      ],
    });

    actions.toggleDialerBindProxyGroup("dialer-1", "module:gemini");
    expect(getState().dialerProxyGroups[0].bindProxyGroups).toEqual(["module:gemini"]);
    expect(getState().enabledProxyGroups).toContain("gemini");
    expect(getState().hiddenProxyGroups).not.toContain("gemini");

    actions.toggleDialerBindProxyGroup("dialer-1", "custom:custom-ai");
    expect(getState().dialerProxyGroups[0].bindProxyGroups).toEqual([
      "module:gemini",
      "custom:custom-ai",
    ]);
    expect(getState().customProxyGroups[0].enabled).toBe(true);

    // 取消最后一个绑定时自动恢复为全局模式（删除 bindProxyGroups 字段）
    actions.toggleDialerBindProxyGroup("dialer-1", "module:gemini");
    actions.toggleDialerBindProxyGroup("dialer-1", "custom:custom-ai");
    expect(getState().dialerProxyGroups[0].bindProxyGroups).toBeUndefined();
  });
});
