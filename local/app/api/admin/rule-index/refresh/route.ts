import { NextResponse } from "next/server";
import { withSystemAdmin } from "@local/lib/api-auth";
import { refreshRuleIndex } from "@local/lib/rule-catalog";

export const dynamic = "force-dynamic";

export async function POST() {
  return withSystemAdmin(async () => {
    const result = await refreshRuleIndex({ force: true });
    if (result.status === "unavailable") {
      return NextResponse.json(
        {
          status: "unavailable",
          error: result.error || "规则库拉取失败，请检查网络或 GITHUB_TOKEN 配置",
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      status: result.status,
      geositeCount: result.index.geosite.length,
      geoipCount: result.index.geoip.length,
      totalRules: result.index.geosite.length + result.index.geoip.length,
      fetchedAt: result.index.fetchedAt,
      expiresAt: result.index.expiresAt,
      missingCuratedCount: result.diff.missingCuratedRules.length,
      missingModuleRefCount: result.diff.missingModuleRuleRefs.length,
      ...(result.error ? { error: result.error } : {}),
    });
  }, "仅系统管理员可刷新规则库索引");
}
