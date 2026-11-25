import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stateMock = vi.hoisted(() => ({
  enabled: false,
  callIndex: 0,
  overrides: {} as Record<number, unknown>,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (!stateMock.enabled) return actual.useState(initial);
      const index = stateMock.callIndex++;
      const value = Object.prototype.hasOwnProperty.call(stateMock.overrides, index)
        ? stateMock.overrides[index]
        : initial;
      const setter = vi.fn();
      return [value, setter];
    },
  };
});

import { TurnstileSettingsCard } from "./turnstile-settings-card";

describe("TurnstileSettingsCard", () => {
  beforeEach(() => {
    stateMock.enabled = false;
    stateMock.callIndex = 0;
    stateMock.overrides = {};
    vi.restoreAllMocks();
  });

  it("renders with gray icon while loading", () => {
    const html = renderToStaticMarkup(React.createElement(TurnstileSettingsCard));
    expect(html).toContain("Cloudflare Turnstile 人机验证");
    expect(html).toContain("bg-zinc-500/10");
  });

  it("renders lit amber icon and 已启用 badge when configured and enabled", () => {
    stateMock.enabled = true;
    stateMock.callIndex = 0;
    // 0: enabled, 1: siteKey, 2: secretKey, 3: hasSecretKey, 4: configured, 5: loading
    stateMock.overrides = {
      0: true,
      1: "0x4AAAAAAA_site",
      2: "••••••••",
      3: true,
      4: true,
      5: false,
    };

    const html = renderToStaticMarkup(React.createElement(TurnstileSettingsCard));
    expect(html).toContain("Cloudflare Turnstile 人机验证");
    expect(html).toContain("bg-amber-500/15");
    expect(html).toContain("text-amber-600");
    expect(html).toContain("已启用");
    expect(html).toContain("设置引导");
    expect(html).toContain("当前访问域名（Hostname）");
  });

  it("renders 已配置（未启用） badge when configured but disabled", () => {
    stateMock.enabled = true;
    stateMock.callIndex = 0;
    stateMock.overrides = {
      0: false,
      1: "0x4AAAAAAA_site",
      2: "••••••••",
      3: true,
      4: true,
      5: false,
    };

    const html = renderToStaticMarkup(React.createElement(TurnstileSettingsCard));
    expect(html).toContain("bg-zinc-500/10");
    expect(html).toContain("已配置（未启用）");
  });

  it("renders gray icon and 未配置 badge when not configured and loaded", () => {
    stateMock.enabled = true;
    stateMock.callIndex = 0;
    stateMock.overrides = {
      0: false,
      1: "",
      2: "",
      3: false,
      4: false,
      5: false,
    };

    const html = renderToStaticMarkup(React.createElement(TurnstileSettingsCard));
    expect(html).toContain("bg-zinc-500/10");
    expect(html).toContain("text-zinc-400");
    expect(html).toContain("未配置");
  });
});
