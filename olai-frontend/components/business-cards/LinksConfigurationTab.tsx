import { Trash2 } from "lucide-react";
import {
  ALL_BUSINESS_CARD_LINK_TYPE_OPTIONS,
  BUSINESS_CARD_LINK_GROUPS,
} from "@/lib/businessCardLinkGroups";
import { labelForSocialType, type SocialLinkRow } from "@/lib/businessCardSocialLinks";
import { Switch } from "@/components/ui/switch";
import { SocialLinkIcon } from "@/components/business-cards/SocialLinkIcon";
import { cn } from "@/lib/utils";

export type { SocialLinkRow };

const TEMPLATE_LINK_EXCLUDED_TYPES = [
  "email",
  "phone",
  "website",
  "location",
  "address",
];

const TEMPLATE_LINK_TYPE_OPTIONS =
  ALL_BUSINESS_CARD_LINK_TYPE_OPTIONS.filter(
    (t) => !TEMPLATE_LINK_EXCLUDED_TYPES.includes(t.type),
  );

interface LinksConfigurationTabProps {
  links: SocialLinkRow[];
  onChange: (links: SocialLinkRow[]) => void;
}

/**
 * Template editor only: which link types exist and whether each is required.
 * URLs are entered by members when editing their card (not here).
 */
export default function LinksConfigurationTab({
  links,
  onChange,
}: LinksConfigurationTabProps) {
  const addedTypes = new Set(links.map((l) => l.type));

  const updateRow = (index: number, patch: Partial<SocialLinkRow>) => {
    const next = links.map((l, i) => (i === index ? { ...l, ...patch } : l));
    onChange(next);
  };

  const removeRow = (index: number) => {
    onChange(links.filter((_, i) => i !== index));
  };

  const addRow = (type: string) => {
    if (addedTypes.has(type)) return;
    onChange([...links, { type, url: "", required: false }]);
  };

  return (
    <div className="mx-auto max-w-md">
      {links.length > 0 ? (
        <div className="space-y-2">
          {links.map((row, i) => (
            <div
              key={`link-row-${i}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700">
                  <SocialLinkIcon type={row.type} className="h-4 w-4" />
                </div>
                <span className="min-w-0 text-sm font-medium text-gray-800">
                  {labelForSocialType(row.type)}
                </span>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={!!row.required}
                    onCheckedChange={(v) =>
                      updateRow(i, { required: Boolean(v) })
                    }
                    aria-label={`Required: ${labelForSocialType(row.type)}`}
                  />
                  <span className="text-sm text-gray-700">Required</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                  aria-label="Remove link type"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-500">
          No link types yet — pick an icon below to add one.
        </p>
      )}

      <div className="mt-5 border-t border-gray-100 pt-5">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-400">
          Add link
        </p>
        <div className="space-y-4">
          {BUSINESS_CARD_LINK_GROUPS.map((group) => {
            const types = group.types.filter(
              (t) =>
                TEMPLATE_LINK_TYPE_OPTIONS.some((opt) => opt.type === t.type),
            );
            if (!types.length) return null;

            return (
              <div key={group.id}>
                <p className="mb-2 text-xs font-medium text-gray-500">
                  {group.label}
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {types.map((t) => {
                    const isAdded = addedTypes.has(t.type);
                    return (
                      <button
                        key={t.type}
                        type="button"
                        disabled={isAdded}
                        onClick={() => addRow(t.type)}
                        aria-label={`Add ${t.label}`}
                        className={cn(
                          "flex flex-col items-center gap-1.5 rounded-xl border px-1.5 py-2.5 text-center transition-colors",
                          isAdded
                            ? "cursor-not-allowed border-gray-100 bg-gray-50 opacity-45"
                            : "border-gray-200 bg-white hover:border-primary/40 hover:bg-primary/5",
                        )}
                      >
                        <SocialLinkIcon
                          type={t.type}
                          className="h-5 w-5 text-gray-700"
                        />
                        <span className="text-[10px] font-medium leading-tight text-gray-600">
                          {t.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
