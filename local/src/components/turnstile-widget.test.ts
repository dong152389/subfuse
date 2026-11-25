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

import { TurnstileWidget } from "./turnstile-widget";

describe("TurnstileWidget", () => {
  beforeEach(() => {
    stateMock.enabled = false;
    stateMock.callIndex = 0;
    stateMock.overrides = {};
    vi.restoreAllMocks();
  });

  it("returns empty markup when siteKey is blank", () => {
    const html = renderToStaticMarkup(
      React.createElement(TurnstileWidget, { siteKey: "   ", onVerify: vi.fn() })
    );
    expect(html).toBe("");
  });

  it("renders visible full-width container without sr-only during loading", () => {
    const html = renderToStaticMarkup(
      React.createElement(TurnstileWidget, { siteKey: "0x4AAAAAAA_test", onVerify: vi.fn() })
    );
    expect(html).toContain("正在加载人机验证...");
    expect(html).toContain('class="w-full"');
    expect(html).not.toContain("sr-only");
    expect(html).not.toContain("opacity-0");
  });

  it("collapses loading placeholder once Turnstile widget is initialized", () => {
    stateMock.enabled = true;
    stateMock.callIndex = 0;
    // 0: theme, 1: loading, 2: loadError, 3: retrySeed
    stateMock.overrides = {
      0: "light",
      1: false,
      2: null,
      3: 0,
    };

    const html = renderToStaticMarkup(
      React.createElement(TurnstileWidget, { siteKey: "0x4AAAAAAA_test", onVerify: vi.fn() })
    );
    expect(html).not.toContain("正在加载人机验证...");
    expect(html).not.toContain("min-h-[65px]");
    expect(html).toContain('class="w-full"');
  });

  it("renders actionable error banner with retry button when widget fails", () => {
    stateMock.enabled = true;
    stateMock.callIndex = 0;
    stateMock.overrides = {
      0: "light",
      1: false,
      2: "Turnstile 域名校验未通过（110200）：请在 Cloudflare Turnstile 控制台将当前域名加入允许列表",
      3: 0,
    };

    const html = renderToStaticMarkup(
      React.createElement(TurnstileWidget, { siteKey: "0x4AAAAAAA_test", onVerify: vi.fn() })
    );
    expect(html).toContain("110200");
    expect(html).toContain("重试");
  });
});
