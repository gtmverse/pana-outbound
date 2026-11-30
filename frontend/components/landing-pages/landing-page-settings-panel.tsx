// @ts-nocheck
import { MousePointerClick, PanelRight, Settings2 } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LandingImageField } from "./landing-image-field";

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

export function LandingPageSettingsPanel({
  branding,
  workspaceId,
  landingPageId,
  onBrandingChange,
  onCollapse,
}: {
  branding: { favicon_url?: string; site_title?: string };
  workspaceId: string;
  landingPageId: string;
  onBrandingChange: (patch: Record<string, unknown>) => void;
  onCollapse?: () => void;
}) {
  return (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-zinc-100 px-4 py-3">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 px-1">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-orange-100 bg-orange-50 text-orange-600">
              <Settings2 className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Page
              </p>
              <h2 className="mt-0.5 text-sm font-semibold tracking-tight text-zinc-900">
                Site settings
              </h2>
            </div>
          </div>
          {onCollapse ? (
            <button
              type="button"
              aria-label="Hide inspector"
              onClick={onCollapse}
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <div className="flex items-start gap-3 rounded-xl border border-dashed border-orange-200 bg-orange-50/50 px-3.5 py-3">
          <MousePointerClick
            className="mt-0.5 h-4 w-4 shrink-0 text-orange-500"
            strokeWidth={1.75}
          />
          <p className="text-[12.5px] leading-relaxed text-zinc-600">
            Click any block on the canvas to edit its content, layout and style.
          </p>
        </div>

        <section className="space-y-4 rounded-xl border border-zinc-200/80 p-4">
          <div>
            <h3 className="text-[13px] font-semibold text-zinc-900">
              Browser tab
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              How the page appears in tabs, bookmarks and history.
            </p>
          </div>
          <LandingImageField
            label="Favicon"
            value={str(branding.favicon_url)}
            onChange={(url) => onBrandingChange({ favicon_url: url })}
            workspaceId={workspaceId}
            landingPageId={landingPageId}
            preview="square"
            maxSizeMb={1}
          />

          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-500">Browser title</Label>
            <Input
              value={str(branding.site_title)}
              onChange={(e) => onBrandingChange({ site_title: e.target.value })}
              placeholder="Browser tab title"
              className="h-9 border-zinc-200 text-sm"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
