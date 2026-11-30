// @ts-nocheck
import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FormField, FieldWidth, NON_INPUT_FIELD_TYPES } from "./field-types";
import { safeEmbedSrc } from "./field-utils";
import {
  buildFormLeadMappingOptions,
} from "@/lib/form-lead-mapping-fields";
import type { LeadImportCustomFieldDefinition } from "@/lib/lead-import-fields";

interface FieldSettingsPanelProps {
  field: FormField;
  onUpdate: (updated: Partial<FormField>) => void;
  leadMapping: Record<string, string>;
  onLeadMappingUpdate: (m: Record<string, string>) => void;
  module: string;
  leadCustomFields?: LeadImportCustomFieldDefinition[];
}

export default function FieldSettingsPanel({
  field,
  onUpdate,
  leadMapping,
  onLeadMappingUpdate,
  module,
  leadCustomFields = [],
}: FieldSettingsPanelProps) {
  const leadMappingOptions = useMemo(
    () => buildFormLeadMappingOptions(leadCustomFields, leadMapping),
    [leadCustomFields, leadMapping],
  );
  const standardMappingOptions = useMemo(
    () => leadMappingOptions.filter((opt) => opt.group !== "custom"),
    [leadMappingOptions],
  );
  const customMappingOptions = useMemo(
    () => leadMappingOptions.filter((opt) => opt.group === "custom"),
    [leadMappingOptions],
  );

  const hasOptions = ["dropdown", "multiselect", "radio"].includes(field.type);
  const isLayoutOnly = ["heading", "divider"].includes(field.type);
  const isEmbed = field.type === "embed";
  const isNonInput =
    (NON_INPUT_FIELD_TYPES as readonly string[]).includes(field.type);

  const addOption = () => {
    const opts = field.options ?? [];
    onUpdate({ options: [...opts, `Option ${opts.length + 1}`] });
  };
  const updateOption = (idx: number, val: string) => {
    const opts = [...(field.options ?? [])];
    opts[idx] = val;
    onUpdate({ options: opts });
  };
  const removeOption = (idx: number) => {
    const opts = [...(field.options ?? [])];
    opts.splice(idx, 1);
    onUpdate({ options: opts });
  };

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">

      {/* ── Field Settings ───────────────────────────────── */}
      <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
        Field Settings
      </p>

      {/* Label */}
      <div className="space-y-2">
        <Label className="text-[12px] font-medium text-gray-600">Label</Label>
        <Input
          value={field.label}
          onChange={(e) => onUpdate({ label: e.target.value })}
          placeholder={
            field.type === "divider"
              ? "(Divider has no title)"
              : isEmbed
                ? "Optional title above embed"
                : "Field label"
          }
          className="h-9 text-sm"
          disabled={field.type === "divider"}
        />
      </div>

      {/* Placeholder */}
      {!isLayoutOnly && !isEmbed && !["checkbox", "rating", "radio"].includes(field.type) && (
        <div className="space-y-2">
          <Label className="text-[12px] font-medium text-gray-600">Placeholder</Label>
          <Input
            value={field.placeholder ?? ""}
            onChange={(e) => onUpdate({ placeholder: e.target.value })}
            placeholder="e.g. Enter your email"
            className="h-9 text-sm"
          />
        </div>
      )}

      {/* Help text */}
      {!isLayoutOnly && !isEmbed && (
        <div className="space-y-2">
          <Label className="text-[12px] font-medium text-gray-600">Help text</Label>
          <Input
            value={field.help_text ?? ""}
            onChange={(e) => onUpdate({ help_text: e.target.value })}
            placeholder="Optional hint shown below the input"
            className="h-9 text-sm"
          />
        </div>
      )}

      {/* Required toggle */}
      {!isLayoutOnly && !isEmbed && (
        <div className="flex items-center justify-between py-2 border-t border-gray-100">
          <Label className="text-[12px] font-medium text-gray-600">Required</Label>
          <Switch
            checked={!!field.required}
            onCheckedChange={(v) => onUpdate({ required: v })}
          />
        </div>
      )}

      {/* Business email only — email fields */}
      {field.type === "email" && (
        <div className="flex items-center justify-between py-2 border-t border-gray-100">
          <div className="pr-3">
            <Label className="text-[12px] font-medium text-gray-600">
              Business email only
            </Label>
            <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">
              Reject Gmail, Outlook, Yahoo, and other personal addresses
            </p>
          </div>
          <Switch
            checked={!!field.business_email_only}
            onCheckedChange={(v) => onUpdate({ business_email_only: v })}
          />
        </div>
      )}

      {/* Width toggle */}
      {!isLayoutOnly && (
        <div className="space-y-2 pt-1">
          <Label className="text-[12px] font-medium text-gray-600">Field Width</Label>
          <div className="flex gap-2">
            {(["full", "half"] as FieldWidth[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onUpdate({ width: w })}
                className={cn(
                  "flex-1 py-1.5 rounded-lg border text-xs font-medium transition-all",
                  (field.width ?? "full") === w
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-gray-200 text-gray-500 hover:border-gray-300"
                )}
              >
                {w === "full" ? "Full width" : "Half width"}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Embed */}
      {isEmbed && (
        <div className="space-y-2 pt-2 border-t border-gray-100">
          <Label className="text-[12px] font-medium text-gray-600">Embed URL or HTML</Label>
          <Textarea
            rows={5}
            value={field.embed_html ?? field.embed_url ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              const src = safeEmbedSrc(raw);
              const trimmed = raw.trim();
              onUpdate({
                embed_html: raw,
                embed_url: src || (/^https:\/\//i.test(trimmed) ? trimmed : ""),
              });
            }}
            placeholder='https://calendly.com/your-link or paste <iframe src="https://...">…'
            className="text-[12px] font-mono py-2 resize-y min-h-[100px]"
          />
          <p className="text-xs text-gray-500 leading-relaxed">
            Use an https embed or booking URL, or paste embed code—we take the iframe <code className="text-gray-700">src</code> when present.
          </p>
          <div className="space-y-2">
            <Label className="text-[12px] font-medium text-gray-600">Height (px)</Label>
            <Input
              type="number"
              min={120}
              max={2400}
              step={1}
              value={field.embed_height ?? 600}
              onChange={(e) => {
                const raw = e.target.value;
                const n = raw === "" ? NaN : Number(raw);
                if (raw !== "" && !Number.isFinite(n)) return;
                if (raw === "") {
                  onUpdate({ embed_height: 600 });
                  return;
                }
                onUpdate({
                  embed_height: Math.min(2400, Math.max(120, Math.round(n))),
                });
              }}
              className="h-9 text-sm"
            />
          </div>
        </div>
      )}

      {/* Help below embed */}
      {isEmbed && (
        <div className="space-y-2">
          <Label className="text-[12px] font-medium text-gray-600">Help text</Label>
          <Input
            value={field.help_text ?? ""}
            onChange={(e) => onUpdate({ help_text: e.target.value })}
            placeholder="Optional hint shown below the embed"
            className="h-9 text-sm"
          />
        </div>
      )}

      {/* Rating max */}
      {field.type === "rating" && (
        <div className="space-y-2 pt-1">
          <Label className="text-[12px] font-medium text-gray-600">Max stars</Label>
          <Select
            value={String(field.max ?? 5)}
            onValueChange={(v) => onUpdate({ max: Number(v) })}
          >
            <SelectTrigger className="h-9 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[3, 5, 7, 10].map((n) => (
                <SelectItem key={n} value={String(n)} className="text-sm">{n}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Options */}
      {hasOptions && (
        <div className="space-y-2 pt-2 border-t border-gray-100">
          <Label className="text-[12px] font-semibold text-gray-700">Options</Label>
          {(field.options ?? []).map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Input
                value={opt}
                onChange={(e) => updateOption(idx, e.target.value)}
                className="h-9 text-[12px] flex-1"
              />
              <button onClick={() => removeOption(idx)} className="text-gray-400 hover:text-red-500 p-1 shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
          <Button variant="outline" size="sm" className="h-9 text-[12px] gap-1.5 w-full" onClick={addOption}>
            <Plus className="w-4 h-4" /> Add Option
          </Button>
        </div>
      )}

      {/* Lead mapping */}
      {module === "leads" && !isNonInput && (
        <div className="pt-3 border-t border-gray-100 space-y-2">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
            Map to Lead Field
          </p>
          <Select
            value={leadMapping[field.id] ?? "__none__"}
            onValueChange={(v) =>
              onLeadMappingUpdate({ ...leadMapping, [field.id]: v === "__none__" ? "" : v })
            }
          >
            <SelectTrigger className="h-9 text-sm">
              <SelectValue placeholder="Not mapped" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__" className="text-sm">Not mapped</SelectItem>
              {standardMappingOptions.length > 0 && (
                <SelectGroup>
                  <SelectLabel className="text-xs text-gray-500">Standard fields</SelectLabel>
                  {standardMappingOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-sm">
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {customMappingOptions.length > 0 && (
                <SelectGroup>
                  <SelectLabel className="text-xs text-gray-500">Custom fields</SelectLabel>
                  {customMappingOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-sm">
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}
