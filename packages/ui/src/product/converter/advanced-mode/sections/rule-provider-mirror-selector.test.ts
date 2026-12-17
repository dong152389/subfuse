import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RULE_PROVIDER_BASE_URL, RULE_PROVIDER_MIRRORS } from "@subfuse/core/rules/metadata";

const mocks = vi.hoisted(() => ({
  selects: [] as any[],
  inputs: [] as any[],
  iconButtons: [] as any[],
  toast: vi.fn(),
}));

const stateMock = vi.hoisted(() => ({
  enabled: false,
  callIndex: 0,
  overrides: {} as Record<number, unknown>,
  setters: [] as Array<ReturnType<typeof vi.fn>>,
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
      stateMock.setters[index] = setter;
      return [value, setter];
    },
  };
});

vi.mock("lucide-react", () => ({
  Check: () => null,
  Pencil: () => null,
  X: () => null,
}));

vi.mock("@subfuse/ui/components/ui/icon-button", () => ({
  IconButton: (props: any) => {
    mocks.iconButtons.push(props);
    return React.createElement("button", { "aria-label": props.label }, props.children);
  },
}));

vi.mock("@subfuse/ui/components/ui/input", () => ({
  Input: (props: any) => {
    mocks.inputs.push(props);
    return React.createElement("input", props);
  },
}));

vi.mock("@subfuse/ui/components/ui/select", () => ({
  Select: (props: any) => {
    mocks.selects.push(props);
    return React.createElement("div", null, props.children);
  },
  SelectContent: (props: any) => React.createElement("div", null, props.children),
  SelectItem: (props: any) => React.createElement("div", { "data-value": props.value }, props.children),
  SelectTrigger: (props: any) => React.createElement("button", { "aria-label": props["aria-label"] }, props.children),
  SelectValue: (props: any) => React.createElement("span", null, props.placeholder),
}));

vi.mock("@subfuse/ui/components/ui/toaster", () => ({
  toast: mocks.toast,
}));

import { RuleProviderMirrorSelector } from "./rule-provider-mirror-selector";

function renderSelector(
  value = DEFAULT_RULE_PROVIDER_BASE_URL,
  onChange = vi.fn(),
  overrides: Record<number, unknown> = {},
) {
  mocks.selects = [];
  mocks.inputs = [];
  mocks.iconButtons = [];
  stateMock.enabled = true;
  stateMock.callIndex = 0;
  stateMock.overrides = overrides;
  stateMock.setters = [];
  try {
    const html = renderToStaticMarkup(
      React.createElement(RuleProviderMirrorSelector, { value, onChange }),
    );
    return { html, onChange, setters: stateMock.setters };
  } finally {
    stateMock.enabled = false;
  }
}

describe("RuleProviderMirrorSelector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders matched preset mirror and updates URL when selecting another mirror", () => {
    const onChange = vi.fn();
    const { html, setters } = renderSelector(DEFAULT_RULE_PROVIDER_BASE_URL, onChange);

    expect(html).toContain(DEFAULT_RULE_PROVIDER_BASE_URL);
    expect(mocks.selects[0].value).toBe("github-raw");

    const jsdelivr = RULE_PROVIDER_MIRRORS.find((item) => item.id === "jsdelivr-cdn")!;
    mocks.selects[0].onValueChange("jsdelivr-cdn");
    expect(setters[0]).toHaveBeenCalledWith(false);
    expect(onChange).toHaveBeenCalledWith(jsdelivr.baseUrl);
  });

  it("enters custom edit mode from dropdown or edit button and validates saved URL", () => {
    const onChange = vi.fn();
    const { setters } = renderSelector(DEFAULT_RULE_PROVIDER_BASE_URL, onChange);

    mocks.selects[0].onValueChange("custom");
    expect(setters[1]).toHaveBeenCalledWith(DEFAULT_RULE_PROVIDER_BASE_URL);
    expect(setters[0]).toHaveBeenCalledWith(true);

    const invalidView = renderSelector(DEFAULT_RULE_PROVIDER_BASE_URL, onChange, {
      0: true,
      1: "ftp://invalid.example.com",
    });
    const saveButton = mocks.iconButtons.find((item) => item.label === "保存规则集 URL");
    saveButton.onClick();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "warning" }),
    );
    expect(onChange).not.toHaveBeenCalled();

    const cancelButton = mocks.iconButtons.find((item) => item.label === "取消编辑规则集 URL");
    cancelButton.onClick();
    expect(invalidView.setters[0]).toHaveBeenCalledWith(false);

    const validView = renderSelector(DEFAULT_RULE_PROVIDER_BASE_URL, onChange, {
      0: true,
      1: "  https://mirror.example.com/geo///  ",
    });
    mocks.iconButtons.find((item) => item.label === "保存规则集 URL").onClick();
    expect(validView.setters[0]).toHaveBeenCalledWith(false);
    expect(onChange).toHaveBeenCalledWith("https://mirror.example.com/geo");

    onChange.mockClear();
    renderSelector("https://mirror.example.com/geo", onChange, {
      0: true,
      1: "   ",
    });
    mocks.iconButtons.find((item) => item.label === "保存规则集 URL").onClick();
    expect(onChange).toHaveBeenCalledWith(DEFAULT_RULE_PROVIDER_BASE_URL);
  });
});
