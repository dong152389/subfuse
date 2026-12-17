import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storeState = vi.hoisted(() => ({
  generatedYaml: "",
  generatedYamlError: null as string | null,
}));

vi.mock("@subfuse/ui/store/config-store", () => ({
  useConfigStore: (selector: (s: typeof storeState) => unknown) => selector(storeState),
}));

vi.mock("lucide-react", () => ({
  ArrowRight: () => React.createElement("span", null, "->"),
  Compass: () => React.createElement("span", null, "compass"),
  Info: () => React.createElement("span", null, "info"),
  Search: () => React.createElement("span", null, "search"),
  X: () => React.createElement("span", null, "x"),
}));

import { RuleSimulator } from "./rule-simulator";

describe("RuleSimulator component", () => {
  beforeEach(() => {
    storeState.generatedYaml = "";
    storeState.generatedYamlError = null;
  });

  it("renders empty and error states cleanly", () => {
    const emptyHtml = renderToStaticMarkup(React.createElement(RuleSimulator));
    expect(emptyHtml).toContain("暂无可调试的生成配置");

    storeState.generatedYaml = "mixed-port: 7897";
    storeState.generatedYamlError = "syntax error";
    const errorHtml = renderToStaticMarkup(React.createElement(RuleSimulator));
    expect(errorHtml).toContain("请先修复基础与 DNS 配置中的语法错误");
  });

  it("simulates default query against generated Clash YAML", () => {
    storeState.generatedYaml = `
proxy-groups:
  - name: "🤖 AI 服务"
    type: select
    proxies:
      - US-01
rules:
  - DOMAIN-SUFFIX,openai.com,🤖 AI 服务
  - MATCH,DIRECT
`;

    const html = renderToStaticMarkup(React.createElement(RuleSimulator));
    expect(html).toContain("精确命中");
    expect(html).toContain("api.openai.com");
    expect(html).toContain("DOMAIN-SUFFIX,openai.com,🤖 AI 服务");
    expect(html).toContain("🤖 AI 服务");
    expect(html).toContain("muse.ai");
  });
});
