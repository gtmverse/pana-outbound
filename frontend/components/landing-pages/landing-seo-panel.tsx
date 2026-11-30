// @ts-nocheck
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { LandingImageField } from "./landing-image-field";

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

export type LandingSeoSettings = {
  meta_title?: string;
  meta_description?: string;
  og_image_url?: string;
  noindex?: boolean;
};

export function LandingSeoPanel({
  seo,
  branding,
  pageName,
  workspaceId,
  landingPageId,
  onSeoChange,
}: {
  seo: LandingSeoSettings;
  branding: { site_title?: string };
  pageName: string;
  workspaceId: string;
  landingPageId: string;
  onSeoChange: (patch: LandingSeoSettings) => void;
}) {
  const titlePreview =
    str(seo.meta_title).trim() ||
    str(branding.site_title).trim() ||
    str(pageName).trim() ||
    "Your event landing page";
  const descPreview =
    str(seo.meta_description).trim() ||
    "Add a meta description so search engines and social previews show compelling copy.";

  return (
    <div className="mx-auto max-w-3xl px-6 py-10 lg:px-10">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white">
          <Search className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900">SEO & social</h1>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-zinc-500">
            Control how this template appears in search results and when event share links are previewed on social
            platforms.
          </p>
        </div>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-zinc-700">Meta title</Label>
            <Input
              value={str(seo.meta_title)}
              onChange={(e) => onSeoChange({ meta_title: e.target.value })}
              placeholder="Leave empty to use site / event title"
              className="h-10"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-zinc-700">Meta description</Label>
            <Textarea
              rows={4}
              value={str(seo.meta_description)}
              onChange={(e) => onSeoChange({ meta_description: e.target.value })}
              placeholder="Short summary for Google and link previews (150–160 characters works well)"
              className="resize-none text-sm"
            />
            <p className="text-[11px] text-zinc-400">{str(seo.meta_description).length} characters</p>
          </div>

          <LandingImageField
            label="Social preview image (Open Graph)"
            value={str(seo.og_image_url)}
            onChange={(url) => onSeoChange({ og_image_url: url })}
            workspaceId={workspaceId}
            landingPageId={landingPageId}
            urlPlaceholder="1200×630 recommended — upload or paste URL"
          />

          <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3">
            <div>
              <p className="text-sm font-medium text-zinc-900">Hide from search engines</p>
              <p className="text-xs text-zinc-500">Adds noindex when the page is published.</p>
            </div>
            <Switch
              checked={seo.noindex === true}
              onCheckedChange={(v) => onSeoChange({ noindex: v })}
            />
          </div>
        </div>

        <div className="lg:sticky lg:top-8 lg:self-start">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Preview</p>
          <div className="mt-3 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            {str(seo.og_image_url) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={str(seo.og_image_url)} alt="" className="aspect-[1.91/1] w-full object-cover" />
            ) : (
              <div className="flex aspect-[1.91/1] items-center justify-center bg-zinc-100 text-xs text-zinc-400">
                No preview image
              </div>
            )}
            <div className="space-y-1 p-4">
              <p className="line-clamp-1 text-sm font-medium text-[#1a0dab]">{titlePreview}</p>
              <p className="line-clamp-2 text-xs leading-relaxed text-zinc-600">{descPreview}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
