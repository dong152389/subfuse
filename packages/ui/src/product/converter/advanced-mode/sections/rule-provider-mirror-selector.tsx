"use client";

import * as React from "react";
import { Check, Pencil, X } from "lucide-react";
import {
  DEFAULT_RULE_PROVIDER_BASE_URL,
  RULE_PROVIDER_MIRRORS,
  isValidRuleProviderBaseUrl,
  matchRuleProviderMirror,
} from "@subfuse/core/rules/metadata";
import { IconButton } from "@subfuse/ui/components/ui/icon-button";
import { Input } from "@subfuse/ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@subfuse/ui/components/ui/select";
import { toast } from "@subfuse/ui/components/ui/toaster";

const CUSTOM_MIRROR_OPTION = "custom";

export function RuleProviderMirrorSelector({
  value,
  onChange,
}: {
  value: string;
  onChange: (nextUrl: string) => void;
}) {
  const [editingCustom, setEditingCustom] = React.useState(false);
  const [draftUrl, setDraftUrl] = React.useState(value);

  const matchedMirror = matchRuleProviderMirror(value);
  const selectedMirrorId = matchedMirror?.id ?? CUSTOM_MIRROR_OPTION;

  const handleMirrorSelect = (mirrorId: string) => {
    if (mirrorId === CUSTOM_MIRROR_OPTION) {
      setDraftUrl(value);
      setEditingCustom(true);
      return;
    }
    const mirror = RULE_PROVIDER_MIRRORS.find((item) => item.id === mirrorId);
    if (!mirror) return;
    setEditingCustom(false);
    onChange(mirror.baseUrl);
  };

  const handleStartEditing = () => {
    setDraftUrl(value);
    setEditingCustom(true);
  };

  const handleCancelEditing = () => {
    setDraftUrl(value);
    setEditingCustom(false);
  };

  const handleSaveCustom = () => {
    const trimmed = draftUrl.trim();
    if (!trimmed) {
      setEditingCustom(false);
      onChange(DEFAULT_RULE_PROVIDER_BASE_URL);
      return;
    }
    if (!isValidRuleProviderBaseUrl(trimmed)) {
      toast({ title: "请输入有效的 HTTP/HTTPS 规则集基础 URL", variant: "warning" });
      return;
    }
    setEditingCustom(false);
    onChange(trimmed.replace(/\/+$/, ""));
  };

  if (editingCustom) {
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        <Input
          aria-label="自定义规则集 URL"
          value={draftUrl}
          onChange={(event) => setDraftUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleSaveCustom();
            } else if (event.key === "Escape") {
              event.preventDefault();
              handleCancelEditing();
            }
          }}
          placeholder={DEFAULT_RULE_PROVIDER_BASE_URL}
          className="h-9 min-w-0 flex-1 rounded-md border-ink/10 bg-ink/5 px-3 font-mono text-xs text-fg-80"
        />
        <IconButton
          label="保存规则集 URL"
          variant="outline"
          className="h-9 w-9 shrink-0 rounded-md border-ink/10 bg-ink/5 text-emerald-300 hover:bg-ink/10 hover:text-emerald-200"
          onClick={handleSaveCustom}
        >
          <Check className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton
          label="取消编辑规则集 URL"
          variant="outline"
          className="h-9 w-9 shrink-0 rounded-md border-ink/10 bg-ink/5 text-fg-60 hover:bg-ink/10 hover:text-fg-85"
          onClick={handleCancelEditing}
        >
          <X className="h-3.5 w-3.5" />
        </IconButton>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex min-w-0 items-center gap-1.5">
        <Select value={selectedMirrorId} onValueChange={handleMirrorSelect}>
          <SelectTrigger
            aria-label="规则集镜像源"
            className="h-9 w-[148px] shrink-0 rounded-md border-ink/10 bg-ink/5 px-2.5 text-xs text-fg-80"
          >
            <SelectValue placeholder="选择镜像源" />
          </SelectTrigger>
          <SelectContent>
            {RULE_PROVIDER_MIRRORS.map((mirror) => (
              <SelectItem key={mirror.id} value={mirror.id} className="text-xs">
                <span>{mirror.label}</span>
              </SelectItem>
            ))}
            <SelectItem value={CUSTOM_MIRROR_OPTION} className="text-xs">
              <span>自定义 URL</span>
            </SelectItem>
          </SelectContent>
        </Select>
        <div
          className="min-w-0 flex-1 rounded-md border border-ink/10 bg-ink/5 px-3 py-2 font-mono text-xs text-fg-65"
          title={value}
        >
          <span className="block truncate">{value}</span>
        </div>
        <IconButton
          label="编辑自定义规则集 URL"
          variant="outline"
          className="h-9 w-9 shrink-0 rounded-md border-ink/10 bg-ink/5 text-fg-60 hover:bg-ink/10 hover:text-fg-85"
          onClick={handleStartEditing}
        >
          <Pencil className="h-3.5 w-3.5" />
        </IconButton>
      </div>
      <p className="text-[11px] text-fg-45">
        切换镜像源将同步联动规则集与未手动指定 geox-url 的 GeoIP / GeoSite 下载地址
      </p>
    </div>
  );
}
