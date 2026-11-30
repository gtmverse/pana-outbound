// @ts-nocheck
import { useEffect, useState } from "react";
import { HERO_HEIGHT_OPTIONS, heroHeightValue } from "./landing-hero-height";
import { ChevronDown, Layers, PanelRight, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BasicTextEditor } from "./landing-basic-text-editor";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  mergeSectionProps,
  sectionLabel,
  type LandingSection,
} from "./landing-section-registry";
import { LayoutTabPanel } from "./layout-tab-panel";
import { getLayoutDef, resolveLayoutId } from "./block-catalog";
import { LandingImageField } from "./landing-image-field";
import { safeEmbedSrc } from "@/components/forms/field-utils";
import { ColorPicker } from "@/components/forms/ColorPicker";
import { normalizeHex } from "./landing-section-surface";
import { resolveHeroVariant, heroSideImageProp } from "./landing-hero-helpers";
import {
  defaultWhyIconBgColor,
  defaultWhyIconColor,
  resolveWhyIconStyle,
} from "./landing-why-meet-us-section";
import type { SectionTypographyMode } from "./landing-section-typography";
import { LandingEditorFontLinks } from "./landing-google-font-links";
import {
  LANDING_FONT_WEIGHTS,
  LANDING_GOOGLE_FONTS,
  landingFontStack,
} from "./landing-google-fonts";
import {
  DETAIL_ICON_OPTIONS,
  normalizeDetailTiles,
} from "./landing-details-section";
import {
  PROFESSIONAL_BLOCK_TYPES,
  ProfessionalBlockContentFields,
} from "./landing-professional-inspector-fields";

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function layoutHiddenProps(section: LandingSection): string[] {
  const layoutId = resolveLayoutId(section.type, section.props);
  return getLayoutDef(section.type, layoutId)?.hiddenProps ?? [];
}

function heroVariantFromLayout(section: LandingSection, p: Record<string, unknown>): string {
  const layoutId = resolveLayoutId(section.type, p);
  return resolveHeroVariant(layoutId, p);
}

function FieldGroup({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-3", className)}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">{title}</p>
      {children}
    </div>
  );
}

export function SectionInspector({
  section,
  sections,
  publishedForms,
  workspaceId,
  landingPageId,
  onChangeProps,
  onChangeAnchorId,
  onRemove,
  onCollapse,
}: {
  section: LandingSection | null;
  sections?: LandingSection[];
  publishedForms: { id: string; name: string }[];
  workspaceId: string;
  landingPageId: string;
  onChangeProps: (patch: Record<string, unknown>) => void;
  onChangeAnchorId: (sectionId: string, rawAnchor: string) => void;
  onRemove: () => void;
  onCollapse?: () => void;
}) {
  const allSections = Array.isArray(sections) ? sections : [];
  const [blockMetaOpen, setBlockMetaOpen] = useState(false);

  useEffect(() => {
    setBlockMetaOpen(false);
  }, [section?.id]);

  if (!section) {
    return null;
  }

  const p = mergeSectionProps(section.type, section.props);
  const label = sectionLabel(section.type);

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-zinc-100 px-4 py-3">
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => setBlockMetaOpen((open) => !open)}
            className="flex min-w-0 flex-1 items-start gap-2.5 rounded-xl px-1 py-0.5 text-left transition-colors hover:bg-zinc-50"
            aria-expanded={blockMetaOpen}
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-orange-100 bg-orange-50 text-orange-600">
              <Layers className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Block
              </span>
              <span className="mt-0.5 block truncate text-sm font-semibold tracking-tight text-zinc-900">
                {label}
              </span>
            </span>
            <ChevronDown
              className={cn(
                "mt-2 h-4 w-4 shrink-0 text-zinc-400 transition-transform",
                blockMetaOpen && "rotate-180",
              )}
              aria-hidden
            />
          </button>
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

        {blockMetaOpen ? (
          <div className="mt-3 space-y-3 rounded-xl border border-zinc-100 bg-zinc-50/70 p-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-500">Anchor ID</Label>
              <Input
                value={str(section.anchor_id)}
                onChange={(e) => onChangeAnchorId(section.id, e.target.value)}
                placeholder="e.g. venue"
                spellCheck={false}
                className="h-9 border-zinc-200 bg-white font-mono text-xs"
              />
            </div>
            <SwitchRow
              label="Hide block"
              checked={p.hidden === true}
              onCheckedChange={(v) => onChangeProps({ hidden: v })}
            />
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <Tabs defaultValue="content" className="w-full">
          <TabsList className="grid h-9 w-full grid-cols-3 rounded-lg bg-zinc-100 p-1">
            <TabsTrigger
              value="content"
              className="rounded-md text-xs font-medium data-[state=active]:shadow-sm"
            >
              Content
            </TabsTrigger>
            <TabsTrigger
              value="style"
              className="rounded-md text-xs font-medium data-[state=active]:shadow-sm"
            >
              Style
            </TabsTrigger>
            <TabsTrigger
              value="layout"
              className="rounded-md text-xs font-medium data-[state=active]:shadow-sm"
            >
              Layout
            </TabsTrigger>
          </TabsList>

          <TabsContent value="content" className="mt-4 space-y-5 outline-none">
            <ContentFields
              section={section}
              sections={allSections}
              p={p}
              publishedForms={publishedForms}
              workspaceId={workspaceId}
              landingPageId={landingPageId}
              onChangeProps={onChangeProps}
            />
          </TabsContent>

          <TabsContent value="style" className="mt-4 space-y-5 outline-none">
            <StyleFields
              section={section}
              p={p}
              workspaceId={workspaceId}
              landingPageId={landingPageId}
              onChangeProps={onChangeProps}
            />
          </TabsContent>

          <TabsContent value="layout" className="mt-4 space-y-5 outline-none">
            <LayoutTabPanel section={section} onChangeProps={onChangeProps} />
          </TabsContent>
        </Tabs>

        <div className="mt-8 border-t border-zinc-100 pt-4">
          <Button
            type="button"
            variant="outline"
            className="h-9 w-full rounded-lg border-red-200 text-sm text-red-700 hover:bg-red-50"
            onClick={onRemove}
          >
            <Trash2 className="mr-2 h-3.5 w-3.5" />
            Delete block
          </Button>
        </div>
      </div>
    </div>
  );
}

function SwitchRow({
  label,
  sub,
  checked,
  onCheckedChange,
}: {
  label: string;
  sub?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-zinc-200/80 bg-white px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-zinc-900">{label}</p>
        {sub ? <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">{sub}</p> : null}
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} className="mt-0.5 shrink-0" />
    </div>
  );
}

function AnchorTargetSelect({
  label,
  value,
  sections,
  excludeId,
  onChange,
  compact = false,
}: {
  label?: string;
  value: string;
  sections: LandingSection[];
  excludeId: string;
  onChange: (anchorId: string) => void;
  compact?: boolean;
}) {
  const linkAnchor = str(value).trim();
  const selectedSection = sections.find(
    (s) => s.id !== excludeId && str(s.anchor_id).trim() === linkAnchor,
  );
  return (
    <div className={compact ? "min-w-0" : "space-y-1.5"}>
      {label && !compact ? <Label className="text-xs text-zinc-500">{label}</Label> : null}
      <Select
        value={selectedSection?.id ?? "__none__"}
        onValueChange={(sid) => {
          if (sid === "__none__") onChange("");
          else {
            const t = sections.find((s) => s.id === sid);
            onChange(t ? str(t.anchor_id) : "");
          }
        }}
      >
        <SelectTrigger className={cn(compact && "h-8 text-xs")}>
          <SelectValue placeholder="Section" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">None</SelectItem>
          {sections
            .filter((s) => s.id !== excludeId)
            .map((s) => (
              <SelectItem key={s.id} value={s.id}>
                #{str(s.anchor_id)} · {sectionLabel(s.type)}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Section scroll target or external URL — used by hero / CTA buttons. */
function CtaDestinationField({
  anchorValue,
  urlValue,
  sections,
  excludeId,
  onChangeAnchor,
  onChangeUrl,
}: {
  anchorValue: string;
  urlValue: string;
  sections: LandingSection[];
  excludeId: string;
  onChangeAnchor: (anchorId: string) => void;
  onChangeUrl: (url: string) => void;
}) {
  const urlTrim = str(urlValue).trim();
  const inferred: "url" | "section" = urlTrim ? "url" : "section";
  const [mode, setMode] = useState<"url" | "section">(inferred);

  useEffect(() => {
    setMode(urlTrim ? "url" : "section");
  }, [urlTrim]);

  return (
    <div className="space-y-2">
      <div className="flex rounded-lg bg-zinc-100 p-0.5">
        <button
          type="button"
          onClick={() => {
            setMode("section");
            if (urlTrim) onChangeUrl("");
          }}
          className={cn(
            "flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
            mode === "section"
              ? "bg-white text-zinc-900 shadow-sm"
              : "text-zinc-500 hover:text-zinc-700",
          )}
        >
          Section
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("url");
            if (str(anchorValue).trim()) onChangeAnchor("");
          }}
          className={cn(
            "flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
            mode === "url"
              ? "bg-white text-zinc-900 shadow-sm"
              : "text-zinc-500 hover:text-zinc-700",
          )}
        >
          External URL
        </button>
      </div>
      {mode === "url" ? (
        <Input
          value={str(urlValue)}
          onChange={(e) => onChangeUrl(e.target.value)}
          placeholder="https://calendly.com/…"
          className="h-8 text-xs"
        />
      ) : (
        <AnchorTargetSelect
          compact
          value={anchorValue}
          sections={sections}
          excludeId={excludeId}
          onChange={(anchorId) => {
            onChangeAnchor(anchorId);
            if (anchorId) onChangeUrl("");
          }}
        />
      )}
    </div>
  );
}

function NavLinksEditor({
  links: linksRaw,
  sections,
  excludeId,
  onChange,
}: {
  links: unknown[];
  sections: LandingSection[];
  excludeId: string;
  onChange: (links: unknown[]) => void;
}) {
  const links = Array.isArray(linksRaw) ? [...linksRaw] : [];
  const [openIndex, setOpenIndex] = useState(links.length ? 0 : null);

  const setLinks = (next: unknown[]) => onChange(next);

  const updateAt = (i: number, patch: Record<string, unknown>) => {
    const next = links.map((row, j) => {
      if (j !== i) return row;
      const link = typeof row === "object" && row ? row : {};
      return { ...link, ...patch };
    });
    setLinks(next);
  };

  return (
    <div className="space-y-1.5">
      {links.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-200 px-3 py-4 text-center text-xs text-zinc-500">
          No links yet
        </p>
      ) : null}
      <ul className="overflow-hidden rounded-xl border border-zinc-200 bg-white divide-y divide-zinc-100">
        {links.map((row, i) => {
          const link = typeof row === "object" && row ? row : {};
          const linkStyle = str(link.style) === "button" ? "button" : "text";
          const label = str(link.label);
          const anchor = str(link.anchor_id).trim();
          const external = str(link.external_url).trim();
          const open = openIndex === i;
          const destHint = external
            ? external.replace(/^https?:\/\//, "").slice(0, 28)
            : anchor
              ? `#${anchor}`
              : "No destination";

          return (
            <li key={i} className={cn(open && "bg-zinc-50/80")}>
              <div className="flex items-center gap-1.5 px-2 py-1.5">
                <BasicTextEditor minRows={2}
                  value={label}
                  placeholder={`Link ${i + 1}`}
                  onChange={(next) => updateAt(i, { label: next })}
                  onFocus={() => setOpenIndex(i)}
                />
                <Select
                  value={linkStyle}
                  onValueChange={(v) => updateAt(i, { style: v })}
                >
                  <SelectTrigger className="h-8 w-[88px] shrink-0 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="text">Text</SelectItem>
                    <SelectItem value="button">Button</SelectItem>
                  </SelectContent>
                </Select>
                <button
                  type="button"
                  aria-label={open ? "Hide link options" : "Show link options"}
                  aria-expanded={open}
                  onClick={() => setOpenIndex(open ? null : i)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <ChevronDown
                    className={cn("h-4 w-4 transition-transform", open && "rotate-180")}
                    aria-hidden
                  />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${label || `link ${i + 1}`}`}
                  onClick={() => {
                    const next = links.filter((_, j) => j !== i);
                    setLinks(next);
                    setOpenIndex((cur) => {
                      if (cur == null) return null;
                      if (cur === i) return null;
                      if (cur > i) return cur - 1;
                      return cur;
                    });
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              {!open ? (
                <p className="truncate px-3 pb-2 text-[11px] text-zinc-400">{destHint}</p>
              ) : (
                <div className="space-y-2 border-t border-zinc-100 px-2 pb-2.5 pt-2">
                  <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-2">
                    <span className="text-[11px] font-medium text-zinc-500">Section</span>
                    <AnchorTargetSelect
                      compact
                      value={str(link.anchor_id)}
                      sections={sections}
                      excludeId={excludeId}
                      onChange={(anchorId) => updateAt(i, { anchor_id: anchorId })}
                    />
                  </div>
                  <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-2">
                    <span className="text-[11px] font-medium text-zinc-500">URL</span>
                    <Input
                      value={str(link.external_url)}
                      onChange={(e) => updateAt(i, { external_url: e.target.value })}
                      placeholder="https://…"
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-full border-dashed text-xs"
        onClick={() => {
          const next = [
            ...links,
            { label: "", anchor_id: "", external_url: "", style: "text" },
          ];
          setLinks(next);
          setOpenIndex(next.length - 1);
        }}
      >
        <Plus className="mr-1 h-3.5 w-3.5" />
        Add link
      </Button>
    </div>
  );
}

function ContentFields({
  section,
  sections,
  p,
  publishedForms,
  workspaceId,
  landingPageId,
  onChangeProps,
}: {
  section: LandingSection;
  sections: LandingSection[];
  p: Record<string, unknown>;
  publishedForms: { id: string; name: string }[];
  workspaceId: string;
  landingPageId: string;
  onChangeProps: (patch: Record<string, unknown>) => void;
}) {
  const t = section.type;

  if (t === "site_navigation") {
    const links = Array.isArray(p.links) ? [...p.links] : [];
    return (
      <>
        <FieldGroup title="Logo">
          <LandingImageField
            label="Navigation logo"
            value={str(p.logo_url)}
            onChange={(url) => onChangeProps({ logo_url: url })}
            workspaceId={workspaceId}
            landingPageId={landingPageId}
          />
          <Label className="text-xs text-zinc-500">Fallback text</Label>
          <BasicTextEditor minRows={2}
            value={str(p.logo_text)}
            onChange={(next) => onChangeProps({ logo_text: next })}
            placeholder="Brand or event name"
          />
        </FieldGroup>
        <FieldGroup title="CTA button">
          <Input
            value={str(p.cta_label)}
            onChange={(e) => onChangeProps({ cta_label: e.target.value })}
            placeholder="Button label"
          />
          <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-500">Section</span>
            <AnchorTargetSelect
              compact
              value={str(p.cta_anchor_id)}
              sections={sections}
              excludeId={section.id}
              onChange={(anchorId) => onChangeProps({ cta_anchor_id: anchorId })}
            />
          </div>
          <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-500">URL</span>
            <Input
              value={str(p.cta_external_url)}
              onChange={(e) => onChangeProps({ cta_external_url: e.target.value })}
              placeholder="https://…"
              className="h-8 text-xs"
            />
          </div>
        </FieldGroup>
        <FieldGroup title="Nav links">
          <NavLinksEditor
            links={links}
            sections={sections}
            excludeId={section.id}
            onChange={(next) => onChangeProps({ links: next })}
          />
        </FieldGroup>
      </>
    );
  }

  if (t === "site_footer") {
    const layoutId = resolveLayoutId("site_footer", p);
    const socialLinks = Array.isArray(p.socialLinks) ? [...p.socialLinks] : [];
    const updateSocial = (i: number, patch: Record<string, unknown>) => {
      const row = typeof socialLinks[i] === "object" && socialLinks[i] ? socialLinks[i] : {};
      const next = [...socialLinks];
      next[i] = { ...row, ...patch };
      onChangeProps({ socialLinks: next });
    };
    return (
      <>
        <FieldGroup title="Brand">
          <LandingImageField
            label="Footer logo"
            value={str(p.logo_url)}
            onChange={(url) => onChangeProps({ logo_url: url })}
            workspaceId={workspaceId}
            landingPageId={landingPageId}
          />
          <Label className="text-xs text-zinc-500">Brand name</Label>
          <BasicTextEditor
            minRows={2}
            value={str(p.logoText)}
            onChange={(next) => onChangeProps({ logoText: next })}
            placeholder="Uses the event name when empty"
          />
          <Label className="text-xs text-zinc-500">Tagline</Label>
          <BasicTextEditor
            minRows={2}
            value={str(p.tagline)}
            onChange={(next) => onChangeProps({ tagline: next })}
            placeholder="A short sign-off line"
          />
        </FieldGroup>

        {layoutId === "cta_band" ? (
          <FieldGroup title="Call to action">
            <BasicTextEditor
              minRows={2}
              value={str(p.ctaTitle)}
              onChange={(next) => onChangeProps({ ctaTitle: next })}
              placeholder="Your seat is waiting."
            />
            <BasicTextEditor
              minRows={2}
              value={str(p.ctaSubtitle)}
              onChange={(next) => onChangeProps({ ctaSubtitle: next })}
              placeholder="Supporting line"
            />
            <Input
              value={str(p.ctaLabel)}
              onChange={(e) => onChangeProps({ ctaLabel: e.target.value })}
              placeholder="Button label"
            />
            <CtaDestinationField
              anchorValue={str(p.ctaAnchor)}
              urlValue={str(p.ctaExternalUrl)}
              sections={sections}
              excludeId={section.id}
              onChangeAnchor={(anchorId) => onChangeProps({ ctaAnchor: anchorId })}
              onChangeUrl={(url) => onChangeProps({ ctaExternalUrl: url })}
            />
          </FieldGroup>
        ) : null}

        <FieldGroup title="Links">
          <NavLinksEditor
            links={Array.isArray(p.links) ? p.links : []}
            sections={sections}
            excludeId={section.id}
            onChange={(next) => onChangeProps({ links: next })}
          />
        </FieldGroup>

        <FieldGroup title="Social links">
          <p className="text-[11px] leading-snug text-zinc-500">
            Icons without a URL stay hidden on the live page.
          </p>
          {socialLinks.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="flex items-center gap-2">
                <Select value={str(r.platform) || "website"} onValueChange={(v) => updateSocial(i, { platform: v })}>
                  <SelectTrigger className="h-8 w-[112px] shrink-0 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["linkedin", "x", "instagram", "facebook", "youtube", "github", "website"].map((key) => (
                      <SelectItem key={key} value={key}>
                        {key === "x" ? "X / Twitter" : key[0].toUpperCase() + key.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={str(r.url)}
                  onChange={(e) => updateSocial(i, { url: e.target.value })}
                  placeholder="https://…"
                  className="h-8 min-w-0 flex-1 text-xs"
                />
                <button
                  type="button"
                  aria-label="Remove social link"
                  onClick={() => onChangeProps({ socialLinks: socialLinks.filter((_, j) => j !== i) })}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 w-full border-dashed text-xs"
            onClick={() => onChangeProps({ socialLinks: [...socialLinks, { platform: "website", url: "" }] })}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add social link
          </Button>
        </FieldGroup>

        <FieldGroup title="Bottom bar">
          <Input
            value={str(p.copyright)}
            onChange={(e) => onChangeProps({ copyright: e.target.value })}
            placeholder={`© ${new Date().getFullYear()} Your brand. All rights reserved.`}
          />
          {layoutId === "columns" ? (
            <>
              <SwitchRow
                label="Show event details"
                sub="Date, venue and city from the event."
                checked={p.showEventInfo !== false}
                onCheckedChange={(v) => onChangeProps({ showEventInfo: v })}
              />
              <SwitchRow
                label="Show large wordmark"
                sub="Faded brand name along the bottom edge."
                checked={p.showWordmark !== false}
                onCheckedChange={(v) => onChangeProps({ showWordmark: v })}
              />
            </>
          ) : null}
        </FieldGroup>
      </>
    );
  }

  if (t === "venue") {
    const layoutId = resolveLayoutId(section.type, p);
    const isConferenceVenueCard = layoutId === "conference_venue_card";
    const isVenueMapSplit = layoutId === "venue_map_split";
    const isDetailsWithPhoto = layoutId === "details_with_photo";
    const showImage = !isVenueMapSplit;
    const showMap = !isConferenceVenueCard && !isDetailsWithPhoto;
    const amenities = Array.isArray(p.amenities) ? [...p.amenities] : [];
    const updateAmenityTitle = (index, title) => {
      const current = amenities[index];
      const row = typeof current === "object" && current ? current : {};
      const next = [...amenities];
      next[index] = { ...row, title };
      onChangeProps({ amenities: next });
    };
    const removeAmenity = (index) => {
      onChangeProps({ amenities: amenities.filter((_, j) => j !== index) });
    };
    const addAmenity = () => {
      onChangeProps({ amenities: amenities.concat({ icon: "car", title: "" }) });
    };
    const venueImageFields = showImage && (
      <FieldGroup title="Image">
        <LandingImageField
          value={str(p.image_url)}
          onChange={(url) => onChangeProps({ image_url: url })}
          workspaceId={workspaceId}
          landingPageId={landingPageId}
        />
      </FieldGroup>
    );
    const venueAmenityFields = isConferenceVenueCard && (
      <FieldGroup title="Amenities">
        {amenities.map((row, i) => {
          const item = typeof row === "object" && row ? row : {};
          return (
            <div key={i} className="flex gap-2">
              <BasicTextEditor minRows={2}
                placeholder="Easy parking"
                value={str(item.title)}
                onChange={(next) => updateAmenityTitle(i, next)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0 text-zinc-400 hover:text-red-600"
                onClick={() => removeAmenity(i)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full border-dashed"
          onClick={addAmenity}
        >
          <Plus className="mr-1 h-4 w-4" />
          Add amenity
        </Button>
      </FieldGroup>
    );
    const venueMapFields = showMap && (
      <FieldGroup title="Map">
        <Textarea
          rows={3}
          value={str(p.map_embed_url)}
          onChange={(e) => {
            const raw = e.target.value;
            const src = safeEmbedSrc(raw);
            onChangeProps({ map_embed_url: src || raw });
          }}
          placeholder="https://www.google.com/maps/embed?… or paste iframe embed code"
          className="font-mono text-[12px]"
        />
      </FieldGroup>
    );
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} placeholder="Section title" />
          <BasicTextEditor minRows={2} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} placeholder="Venue name or supporting line" />
        </FieldGroup>
        {venueImageFields}
        <FieldGroup title="Location">
          <Label className="text-xs text-zinc-500">Address</Label>
          <BasicTextEditor minRows={4} value={str(p.address)} onChange={(next) => onChangeProps({ address: next })} />
          <Label className="text-xs text-zinc-500">Directions button · label</Label>
          <Input value={str(p.cta_label)} onChange={(e) => onChangeProps({ cta_label: e.target.value })} />
          <Label className="text-xs text-zinc-500">Directions URL</Label>
          <Input value={str(p.directions_url)} onChange={(e) => onChangeProps({ directions_url: e.target.value })} placeholder="Maps or venue link" />
        </FieldGroup>
        {venueAmenityFields}
        {venueMapFields}
      </>
    );
  }

  if (t === "hero") {
    const layoutId = resolveLayoutId(section.type, p);
    const isSplit =
      layoutId === "split_image_right" ||
      layoutId === "meeting_accelerator" ||
      layoutId === "booth_traffic" ||
      layoutId === "speaker_spotlight" ||
      layoutId === "product_launch_hub" ||
      layoutId === "giveaway_focused" ||
      layoutId === "conference_summit" ||
      layoutId === "workshop_training" ||
      layoutId === "community_meetup" ||
      layoutId === "editorial_split" ||
      layoutId === "bento_showcase";
    const isPremium =
      layoutId === "aurora_spotlight" ||
      layoutId === "editorial_split" ||
      layoutId === "bento_showcase";
    const isBooth = layoutId === "meeting_accelerator" || layoutId === "booth_traffic";
    const isSpeakerSpotlight = layoutId === "speaker_spotlight";
    const isExecutiveDinner = layoutId === "executive_dinner";
    const isConferenceSummit = layoutId === "conference_summit";
    const isSaasConference = layoutId === "saas_conference";
    const showSideImage = isSplit;
    const showSecondary = !isSpeakerSpotlight && !isExecutiveDinner && layoutId !== "community_meetup";
    const showSession =
      isSpeakerSpotlight || isExecutiveDinner || isConferenceSummit || isSaasConference || isPremium;
    const heroStats = Array.isArray(p.heroStats) ? [...p.heroStats] : [];

    return (
      <>
        <FieldGroup title="Badge">
          <SwitchRow
            label="Show badge"
            checked={p.showBadge !== false}
            onCheckedChange={(v) => onChangeProps({ showBadge: v })}
          />
          {p.showBadge !== false ? (
            <BasicTextEditor minRows={2}
              value={str(p.badgeText)}
              onChange={(next) => onChangeProps({ badgeText: next })}
              placeholder="Featured event"
            />
          ) : null}
        </FieldGroup>

        <FieldGroup title="Copy">
          <Label className="text-xs text-zinc-500">Headline</Label>
          <BasicTextEditor minRows={2}
            value={str(p.headline)}
            onChange={(next) => onChangeProps({ headline: next })}
            placeholder="Your main headline"
          />
          <Label className="text-xs text-zinc-500">
            {isSpeakerSpotlight ? "Session title" : "Subheadline"}
          </Label>
          <BasicTextEditor
            minRows={3}
            value={str(p.subheadline)}
            onChange={(next) => onChangeProps({ subheadline: next })}
            placeholder="Supporting line"
          />
          {isExecutiveDinner || isSaasConference ? (
            <>
              <Label className="text-xs text-zinc-500">Body</Label>
              <BasicTextEditor
                minRows={2}
                value={str(p.body)}
                onChange={(next) => onChangeProps({ body: next })}
              />
            </>
          ) : null}
        </FieldGroup>

        {showSession ? (
          <FieldGroup title={isPremium ? "Event facts" : "Session details"}>
            {isPremium ? (
              <p className="text-[11px] leading-snug text-zinc-500">
                Filled from the event automatically. Type here only to override.
              </p>
            ) : null}
            <Input
              value={str(p.sessionDate)}
              onChange={(e) => onChangeProps({ sessionDate: e.target.value })}
              placeholder="Date"
            />
            {isSpeakerSpotlight || isPremium ? (
              <Input
                value={str(p.sessionTime)}
                onChange={(e) => onChangeProps({ sessionTime: e.target.value })}
                placeholder="Time"
              />
            ) : null}
            <BasicTextEditor minRows={2}
              value={str(p.sessionLocation)}
              onChange={(next) => onChangeProps({ sessionLocation: next })}
              placeholder="Location"
            />
          </FieldGroup>
        ) : null}

        {showSideImage ? (
          <FieldGroup title={isBooth ? "Booth image" : "Hero image"}>
            <LandingImageField
              label={isBooth ? "Booth image" : "Hero image"}
              value={str(heroSideImageProp(p))}
              onChange={(url) => onChangeProps({ sideImageUrl: url })}
              workspaceId={workspaceId}
              landingPageId={landingPageId}
            />
          </FieldGroup>
        ) : null}
        {isExecutiveDinner || isSaasConference ? (
          <FieldGroup title="Photo overlay">
            <div className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-2">
              <span className="text-[11px] font-medium text-zinc-500">Overlay</span>
              <Input
                value={str(p.overlayColor)}
                onChange={(e) => onChangeProps({ overlayColor: e.target.value })}
                placeholder="#0A0618"
                className="h-8 font-mono text-xs"
              />
            </div>
          </FieldGroup>
        ) : null}

        {isSaasConference ? (
          <FieldGroup title="Stats bar">
            {heroStats.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="flex items-center gap-1.5">
                  <Input
                    placeholder="3,000+"
                    value={str(r.stat)}
                    className="h-8"
                    onChange={(e) => {
                      const n = [...heroStats];
                      n[i] = { ...r, stat: e.target.value };
                      onChangeProps({ heroStats: n });
                    }}
                  />
                  <BasicTextEditor minRows={2}
                    placeholder="Label"
                    value={str(r.title)}
                    onChange={(next) => {
                      const n = [...heroStats];
                      n[i] = { ...r, title: next };
                      onChangeProps({ heroStats: n });
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-zinc-400 hover:text-red-600"
                    onClick={() => onChangeProps({ heroStats: heroStats.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 w-full border-dashed text-xs"
              onClick={() => onChangeProps({ heroStats: [...heroStats, { stat: "", title: "" }] })}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add stat
            </Button>
          </FieldGroup>
        ) : null}

        <FieldGroup title="Buttons">
          <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3">
            <Input
              value={str(p.primaryCtaText)}
              onChange={(e) => onChangeProps({ primaryCtaText: e.target.value })}
              placeholder="Primary button label"
              className="h-9"
            />
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-500">Goes to</span>
              <CtaDestinationField
                anchorValue={str(p.primaryCtaAnchor)}
                urlValue={str(p.primaryCtaExternalUrl)}
                sections={sections}
                excludeId={section.id}
                onChangeAnchor={(anchorId) => onChangeProps({ primaryCtaAnchor: anchorId })}
                onChangeUrl={(url) => onChangeProps({ primaryCtaExternalUrl: url })}
              />
            </div>
          </div>
          {showSecondary ? (
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3">
              <Input
                value={str(p.secondaryCtaText)}
                onChange={(e) => onChangeProps({ secondaryCtaText: e.target.value })}
                placeholder="Secondary button label"
                className="h-9"
              />
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-zinc-500">Goes to</span>
                <CtaDestinationField
                  anchorValue={str(p.secondaryCtaAnchor)}
                  urlValue={str(p.secondaryCtaExternalUrl)}
                  sections={sections}
                  excludeId={section.id}
                  onChangeAnchor={(anchorId) => onChangeProps({ secondaryCtaAnchor: anchorId })}
                  onChangeUrl={(url) => onChangeProps({ secondaryCtaExternalUrl: url })}
                />
              </div>
            </div>
          ) : null}
        </FieldGroup>
      </>
    );
  }

  if (t === "details") {
    const items = normalizeDetailTiles(p);
    const rawItems = Array.isArray(p.items) ? [...p.items] : items;

    const patchItem = (index: number, patch: Record<string, unknown>) => {
      const next = rawItems.map((row, i) => {
        const base = typeof row === "object" && row ? row : items[i] ?? {};
        return i === index ? { ...base, ...patch } : row;
      });
      onChangeProps({ items: next });
    };

    return (
      <>
        <FieldGroup title="Section header">
          <Label className="text-xs text-zinc-500">Optional heading</Label>
          <BasicTextEditor minRows={2}
            value={str(p.title)}
            onChange={(next) => onChangeProps({ title: next })}
            placeholder="Event at a glance"
          />
        </FieldGroup>
        <FieldGroup title="Detail tiles">
          {items.map((row, i) => {
            const stored = typeof rawItems[i] === "object" && rawItems[i] ? rawItems[i] : row;
            return (
              <div key={i} className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    Tile {i + 1}
                  </span>
                  {items.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-zinc-400 hover:text-red-600"
                      onClick={() => {
                        const next = rawItems.filter((_, j) => j !== i);
                        onChangeProps({ items: next });
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-zinc-500">Label</Label>
                    <BasicTextEditor minRows={2}
                      value={str(stored.label ?? row.label)}
                      onChange={(next) => patchItem(i, { label: next })}
                      placeholder="Date & time"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-zinc-500">Icon</Label>
                    <Select
                      value={str(stored.icon ?? row.icon) || "clock"}
                      onValueChange={(v) => patchItem(i, { icon: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DETAIL_ICON_OPTIONS.map(({ value, label, Icon }) => (
                          <SelectItem key={value} value={value}>
                            <span className="flex items-center gap-2">
                              <Icon className="h-3.5 w-3.5" />
                              {label}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-500">Primary line</Label>
                  <BasicTextEditor minRows={2}
                    value={str(stored.primary ?? row.primary)}
                    onChange={(next) => patchItem(i, { primary: next })}
                    placeholder={i === 0 ? "e.g. Saturday, June 14" : i === 1 ? "e.g. Convention Center" : "e.g. San Francisco"}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-500">Secondary line</Label>
                  <BasicTextEditor minRows={2}
                    value={str(stored.secondary ?? row.secondary)}
                    onChange={(next) => patchItem(i, { secondary: next })}
                    placeholder={i === 0 ? "e.g. 9:00 AM" : i === 1 ? "Street address" : "State, country"}
                  />
                </div>
              </div>
            );
          })}
          {items.length < 4 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full gap-1 border-dashed"
              onClick={() =>
                onChangeProps({
                  items: [
                    ...rawItems,
                    {
                      label: "New detail",
                      icon: "clock",
                      primary: "",
                      secondary: "",
                    },
                  ],
                })
              }
            >
              <Plus className="h-4 w-4" />
              Add tile
            </Button>
          ) : null}
        </FieldGroup>
        <FieldGroup title="Emphasis">
          <SwitchRow
            label="Highlight first tile"
            checked={p.emphasizeFirst === true}
            onCheckedChange={(v) => onChangeProps({ emphasizeFirst: v })}
          />
        </FieldGroup>
      </>
    );
  }

  if (t === "stats") {
    return (
      <>
        <SwitchRow label="Show views" checked={p.showViews !== false} onCheckedChange={(v) => onChangeProps({ showViews: v })} />
        <SwitchRow label="Show RSVPs" checked={p.showRsvps !== false} onCheckedChange={(v) => onChangeProps({ showRsvps: v })} />
        <FieldGroup title="Labels">
          <BasicTextEditor minRows={2} value={str(p.viewsLabel)} onChange={(next) => onChangeProps({ viewsLabel: next })} placeholder="Page views" />
          <BasicTextEditor minRows={2} value={str(p.rsvpsLabel)} onChange={(next) => onChangeProps({ rsvpsLabel: next })} placeholder="Going" />
        </FieldGroup>
      </>
    );
  }

  if (t === "about") {
    return (
      <FieldGroup title="Copy">
        <Label className="text-xs text-zinc-500">Section title</Label>
        <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
        <Label className="text-xs text-zinc-500">Body</Label>
        <BasicTextEditor minRows={8} value={str(p.body)} onChange={(next) => onChangeProps({ body: next })} />
      </FieldGroup>
    );
  }

  if (t === "registration") {
    const layoutId = str(p.layout).trim();
    const isInvitationRequest = layoutId === "invitation_request";
    const isRsvpPanel = layoutId === "rsvp_panel";
    const isPricingRegister = layoutId === "pricing_register";
    const pricingTiers = Array.isArray(p.pricingTiers) ? p.pricingTiers : [];
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <BasicTextEditor minRows={3} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} />
          {isInvitationRequest || isRsvpPanel ? (
            <>
              <Label className="text-xs text-zinc-500">Footer note</Label>
              <BasicTextEditor minRows={2} value={str(p.footerNote)} onChange={(next) => onChangeProps({ footerNote: next })} placeholder="We'll send you event details." />
            </>
          ) : null}
          {isRsvpPanel ? (
            <>
              <Label className="text-xs text-zinc-500">Submit button label</Label>
              <Input value={str(p.submitLabel)} onChange={(e) => onChangeProps({ submitLabel: e.target.value })} placeholder="RSVP now" />
            </>
          ) : null}
        </FieldGroup>
        {isPricingRegister ? (
          <FieldGroup title="Pricing tiers">
            {pricingTiers.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Tier {i + 1}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ pricingTiers: pricingTiers.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <BasicTextEditor minRows={2} placeholder="Early bird" value={str(r.label)} onChange={(next) => { const n = [...pricingTiers]; n[i] = { ...r, label: next }; onChangeProps({ pricingTiers: n }); }} />
                  <Input placeholder="₹4,999" value={str(r.price)} onChange={(e) => { const n = [...pricingTiers]; n[i] = { ...r, price: e.target.value }; onChangeProps({ pricingTiers: n }); }} />
                  <BasicTextEditor minRows={2} placeholder="Until Feb 28" value={str(r.note)} onChange={(next) => { const n = [...pricingTiers]; n[i] = { ...r, note: next }; onChangeProps({ pricingTiers: n }); }} />
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ pricingTiers: [...pricingTiers, { label: "", price: "", note: "" }] })}>
              <Plus className="mr-1 h-4 w-4" />
              Add pricing tier
            </Button>
          </FieldGroup>
        ) : null}
        <FieldGroup title="Form">
          <Label className="text-xs text-zinc-500">Published workspace form</Label>
          <Select
            value={p.form_id ? str(p.form_id) : "__none__"}
            onValueChange={(v) => onChangeProps({ form_id: v === "__none__" ? null : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select form" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">None</SelectItem>
              {publishedForms.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldGroup>
      </>
    );
  }

  if (t === "attendees") {
    return (
      <>
        <FieldGroup title="Copy">
          <Label className="text-xs text-zinc-500">Section title</Label>
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <Label className="text-xs text-zinc-500">Empty state message</Label>
          <BasicTextEditor minRows={3} value={str(p.emptyMessage)} onChange={(next) => onChangeProps({ emptyMessage: next })} />
        </FieldGroup>
        <FieldGroup title="Registrants">
          <Label className="text-xs text-zinc-500">Registration form</Label>
          <Select
            value={p.form_id ? str(p.form_id) : "__none__"}
            onValueChange={(v) => onChangeProps({ form_id: v === "__none__" ? null : v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select form" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Same as registration block</SelectItem>
              {publishedForms.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Label className="text-xs text-zinc-500">Max people shown</Label>
          <Input
            type="number"
            min={1}
            max={50}
            value={Number(p.maxPreview) || 12}
            onChange={(e) => onChangeProps({ maxPreview: Number(e.target.value) || 12 })}
          />
        </FieldGroup>
        <SwitchRow
          label="Show photos"
          checked={p.showPhotos !== false}
          onCheckedChange={(v) => onChangeProps({ showPhotos: v })}
        />
      </>
    );
  }

  if (t === "share") {
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <BasicTextEditor minRows={2} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} />
        </FieldGroup>
        <SwitchRow label="QR code" checked={p.showQr !== false} onCheckedChange={(v) => onChangeProps({ showQr: v })} />
        <SwitchRow label="Copy link" checked={p.showCopyLink !== false} onCheckedChange={(v) => onChangeProps({ showCopyLink: v })} />
      </>
    );
  }

  if (t === "text") {
    return (
      <FieldGroup title="Paragraph">
        <BasicTextEditor minRows={10} value={str(p.body)} onChange={(next) => onChangeProps({ body: next })} />
        <SwitchRow label="Lead paragraph" checked={p.leadStyle === true} onCheckedChange={(v) => onChangeProps({ leadStyle: v })} />
      </FieldGroup>
    );
  }

  if (t === "media_text") {
    return (
      <>
        <FieldGroup title="Media">
          <LandingImageField
            value={str(p.media_url)}
            onChange={(url) => onChangeProps({ media_url: url })}
            workspaceId={workspaceId}
            landingPageId={landingPageId}
          />
          <Input value={str(p.mediaAlt)} onChange={(e) => onChangeProps({ mediaAlt: e.target.value })} placeholder="Alt text" />
        </FieldGroup>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.heading)} onChange={(next) => onChangeProps({ heading: next })} />
          <BasicTextEditor minRows={5} value={str(p.body)} onChange={(next) => onChangeProps({ body: next })} />
        </FieldGroup>
      </>
    );
  }

  if (t === "media_text_list") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    return (
      <>
        <FieldGroup title="Section header">
          <BasicTextEditor minRows={2} value={str(p.heading)} onChange={(next) => onChangeProps({ heading: next })} />
          <BasicTextEditor minRows={2} value={str(p.subheading)} onChange={(next) => onChangeProps({ subheading: next })} />
        </FieldGroup>
        <FieldGroup title="Cards">
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">Card {i + 1}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-zinc-400 hover:text-red-600"
                    onClick={() => {
                      const next = items.filter((_, j) => j !== i);
                      onChangeProps({ items: next });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <LandingImageField
                  compact
                  label=""
                  value={str(r.media_url)}
                  onChange={(url) => {
                    const n = [...items];
                    n[i] = { ...r, media_url: url };
                    onChangeProps({ items: n });
                  }}
                  workspaceId={workspaceId}
                  landingPageId={landingPageId}
                />
                <BasicTextEditor minRows={2} placeholder="Title" value={str(r.title)} onChange={(next) => {
                  const n = [...items];
                  n[i] = { ...r, title: next };
                  onChangeProps({ items: n });
                }} />
                <BasicTextEditor placeholder="Caption" minRows={2} value={str(r.body)} onChange={(next) => { const n = [...items]; n[i] = { ...r, body: next }; onChangeProps({ items: n }); }} />
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full gap-1 border-dashed"
            onClick={() => onChangeProps({ items: [...items, { media_url: "", title: "", body: "" }] })}
          >
            <Plus className="h-4 w-4" />
            Add card
          </Button>
        </FieldGroup>
      </>
    );
  }

  if (t === "list") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    return (
      <>
        <FieldGroup title="Heading">
          <BasicTextEditor minRows={2} value={str(p.heading)} onChange={(next) => onChangeProps({ heading: next })} />
        </FieldGroup>
        <FieldGroup title="Items">
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="flex gap-2">
                <div className="min-w-0 flex-1 space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <BasicTextEditor minRows={2} placeholder="Title" value={str(r.title)} onChange={(next) => {
                    const n = [...items];
                    n[i] = { ...r, title: next };
                    onChangeProps({ items: n });
                  }} />
                  <BasicTextEditor minRows={2} placeholder="Subtitle" value={str(r.subtitle)} onChange={(next) => {
                    const n = [...items];
                    n[i] = { ...r, subtitle: next };
                    onChangeProps({ items: n });
                  }} />
                </div>
                <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ items: [...items, { title: "", subtitle: "" }] })}>
            <Plus className="mr-1 h-4 w-4" /> Add bullet
          </Button>
        </FieldGroup>
      </>
    );
  }

  if (t === "embed") {
    return (
      <FieldGroup title="Embed">
        <Label className="text-xs text-zinc-500">URL (preferred)</Label>
        <Input value={str(p.url)} onChange={(e) => onChangeProps({ url: e.target.value })} placeholder="https://…" />
        <Label className="text-xs text-zinc-500">Raw HTML (advanced)</Label>
        <Textarea rows={5} value={str(p.html)} onChange={(e) => onChangeProps({ html: e.target.value })} className="font-mono text-[11px]" />
        <BasicTextEditor minRows={2} value={str(p.caption)} onChange={(next) => onChangeProps({ caption: next })} placeholder="Caption under embed" />
        <Label className="text-xs text-zinc-500">Min height (px)</Label>
        <Input type="number" value={Number(p.minHeight) || 360} onChange={(e) => onChangeProps({ minHeight: Number(e.target.value) || 360 })} />
      </FieldGroup>
    );
  }

  if (PROFESSIONAL_BLOCK_TYPES.includes(t)) {
    const fields = (
      <ProfessionalBlockContentFields
        section={section}
        sections={sections}
        p={p}
        publishedForms={publishedForms}
        workspaceId={workspaceId}
        landingPageId={landingPageId}
        onChangeProps={onChangeProps}
        AnchorTargetSelect={AnchorTargetSelect}
      />
    );
    if (fields) return fields;
  }

  return <p className="text-xs text-zinc-500">No editable fields.</p>;
}

function StyleFields({
  section,
  p,
  workspaceId,
  landingPageId,
  onChangeProps,
}: {
  section: LandingSection;
  p: Record<string, unknown>;
  workspaceId: string;
  landingPageId: string;
  onChangeProps: (patch: Record<string, unknown>) => void;
}) {
  const t = section.type;

  if (t === "hero") {
    const variant = heroVariantFromLayout(section, p);
    const layoutId = resolveLayoutId(section.type, p);
    const lockAlign =
      layoutId === "centered_gradient" ||
      layoutId === "minimal_headline" ||
      layoutId === "full_bleed_image" ||
      layoutId === "aurora_spotlight" ||
      layoutId === "editorial_split" ||
      layoutId === "bento_showcase";
    const bgStyle = variant === "solid" ? "solid" : variant === "image" ? "image" : "gradient";
    const solidDefault =
      layoutId === "booth_traffic"
        ? "#0A1A1A"
        : layoutId === "meeting_accelerator"
          ? "#000D21"
          : layoutId === "aurora_spotlight"
            ? "#07060d"
            : layoutId === "editorial_split"
              ? "#faf7f2"
              : layoutId === "bento_showcase"
                ? "#f4f4f6"
                : "#0f172a";
    const secondaryStyle =
      str(p.secondaryCtaStyle) === "outline"
        ? "outline"
        : str(p.secondaryCtaStyle) === "ghost"
          ? "ghost"
          : "auto";

    return styleWithTypography(
      <>
        <FieldGroup title="Background">
          <Label className="text-xs text-zinc-500">Background style</Label>
          <Select
            value={bgStyle}
            onValueChange={(v) => onChangeProps({ variant: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="gradient">Gradient</SelectItem>
              <SelectItem value="solid">Solid color</SelectItem>
              <SelectItem value="image">Photo</SelectItem>
            </SelectContent>
          </Select>
          {bgStyle === "solid" ? (
            <ColorPicker
              label="Background color"
              value={normalizeHex(str(p.solidColor), solidDefault)}
              defaultColor={solidDefault}
              onChange={(v) => onChangeProps({ solidColor: v, variant: "solid" })}
            />
          ) : null}
          {bgStyle === "gradient" ? (
            <>
              <ColorPicker
                label="Gradient start"
                value={normalizeHex(str(p.gradientFrom), "#0f172a")}
                defaultColor="#0f172a"
                onChange={(v) => onChangeProps({ gradientFrom: v })}
              />
              <ColorPicker
                label="Gradient middle"
                value={normalizeHex(str(p.gradientVia), "#4c1d95")}
                defaultColor="#4c1d95"
                onChange={(v) => onChangeProps({ gradientVia: v })}
              />
              <ColorPicker
                label="Gradient end"
                value={normalizeHex(str(p.gradientTo), "#312e81")}
                defaultColor="#312e81"
                onChange={(v) => onChangeProps({ gradientTo: v })}
              />
            </>
          ) : null}
          {bgStyle === "image" ? (
            <>
              <LandingImageField
                label="Background image"
                value={str(p.backgroundImageUrl)}
                onChange={(url) => onChangeProps({ backgroundImageUrl: url })}
                workspaceId={workspaceId}
                landingPageId={landingPageId}
              />
              <Label className="text-xs text-zinc-500">
                Overlay opacity ({clampNum(p.overlayOpacity)}%)
              </Label>
              <Input
                type="range"
                min={0}
                max={100}
                value={clampNum(p.overlayOpacity)}
                onChange={(e) => onChangeProps({ overlayOpacity: Number(e.target.value) })}
              />
            </>
          ) : null}
          <Label className="text-xs text-zinc-500">Height</Label>
          <Select
            value={heroHeightValue(p)}
            onValueChange={(v) => onChangeProps({ minHeight: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HERO_HEIGHT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!lockAlign ? (
            <>
              <Label className="text-xs text-zinc-500">Content alignment</Label>
              <Select
                value={str(p.contentAlign) === "center" ? "center" : "left"}
                onValueChange={(v) => onChangeProps({ contentAlign: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="left">Left</SelectItem>
                  <SelectItem value="center">Center</SelectItem>
                </SelectContent>
              </Select>
            </>
          ) : null}
        </FieldGroup>
        <FieldGroup title="Buttons">
          <ColorPicker
            label="Primary button color"
            value={normalizeHex(str(p.primaryCtaColor), "#4f46e5")}
            defaultColor="#4f46e5"
            onChange={(v) => onChangeProps({ primaryCtaColor: v })}
            onReset={() => onChangeProps({ primaryCtaColor: "" })}
          />
          <ColorPicker
            label="Secondary background"
            value={
              str(p.secondaryCtaBg) === "transparent"
                ? "transparent"
                : str(p.secondaryCtaBg)
                  ? normalizeHex(str(p.secondaryCtaBg), "#ffffff")
                  : ""
            }
            defaultColor="#ffffff"
            allowTransparent
            onChange={(v) => onChangeProps({ secondaryCtaBg: v })}
            onReset={() => onChangeProps({ secondaryCtaBg: "" })}
          />
          <ColorPicker
            label="Secondary text / border"
            value={
              str(p.secondaryCtaColor)
                ? normalizeHex(str(p.secondaryCtaColor), "#ffffff")
                : ""
            }
            defaultColor="#ffffff"
            onChange={(v) => onChangeProps({ secondaryCtaColor: v })}
            onReset={() => onChangeProps({ secondaryCtaColor: "" })}
          />
          <Label className="text-xs text-zinc-500">Secondary button style</Label>
          <Select
            value={secondaryStyle}
            onValueChange={(v) => onChangeProps({ secondaryCtaStyle: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto</SelectItem>
              <SelectItem value="outline">Outline</SelectItem>
              <SelectItem value="ghost">Ghost</SelectItem>
            </SelectContent>
          </Select>
        </FieldGroup>
      </>,
      p,
      onChangeProps,
      "hero",
    );
  }

  if (t === "details") {
    return styleWithTypography(
      <>
        <FieldGroup title="Layout">
          <Label className="text-xs text-zinc-500">Tile layout</Label>
          <Select
            value={
              ["stacked", "ribbon", "tickets"].includes(str(p.layout)) ? str(p.layout) : "cards"
            }
            onValueChange={(v) => onChangeProps({ layout: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cards">Horizontal · icon left</SelectItem>
              <SelectItem value="stacked">Stacked · icon top</SelectItem>
              <SelectItem value="ribbon">Ribbon · one bar</SelectItem>
              <SelectItem value="tickets">Tickets · stub cards</SelectItem>
            </SelectContent>
          </Select>
          <Label className="text-xs text-zinc-500">Icon style</Label>
          <Select
            value={
              str(p.iconStyle) === "dark"
                ? "dark"
                : str(p.iconStyle) === "outline"
                  ? "outline"
                  : "accent"
            }
            onValueChange={(v) => onChangeProps({ iconStyle: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="accent">Accent color</SelectItem>
              <SelectItem value="dark">Dark</SelectItem>
              <SelectItem value="outline">Outline</SelectItem>
            </SelectContent>
          </Select>
        </FieldGroup>
        <FieldGroup title="Surface">
          <Select value={str(p.background) === "mist" ? "mist" : "white"} onValueChange={(v) => onChangeProps({ background: v })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="white">White</SelectItem>
              <SelectItem value="mist">Soft gray</SelectItem>
            </SelectContent>
          </Select>
          <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
        </FieldGroup>
      </>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "stats") {
    return styleWithTypography(
      <>
        <FieldGroup title="Emphasis">
        <Select value={str(p.accentStyle) === "bold" ? "bold" : "subtle"} onValueChange={(v) => onChangeProps({ accentStyle: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="subtle">Understated</SelectItem>
            <SelectItem value="bold">Accent numerals</SelectItem>
          </SelectContent>
        </Select>
        </FieldGroup>
        <FieldGroup title="Surface">
          <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
        </FieldGroup>
      </>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "about") {
    return styleWithTypography(
      <>
        <FieldGroup title="Surface">
          <Select value={str(p.background) === "white" ? "white" : "mist"} onValueChange={(v) => onChangeProps({ background: v })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="mist">Warm paper</SelectItem>
              <SelectItem value="white">White</SelectItem>
            </SelectContent>
          </Select>
          <SwitchRow label="Narrow measure" checked={p.narrow === true} onCheckedChange={(v) => onChangeProps({ narrow: v })} />
          <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
        </FieldGroup>
      </>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "registration") {
    return styleWithTypography(
      <FieldGroup title="Presentation">
        <SwitchRow label="Contained card" checked={p.cardStyle !== false} onCheckedChange={(v) => onChangeProps({ cardStyle: v })} />
        <Select value={str(p.background) === "white" ? "white" : "muted"} onValueChange={(v) => onChangeProps({ background: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="muted">Muted band</SelectItem>
            <SelectItem value="white">Minimal</SelectItem>
          </SelectContent>
        </Select>
        <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
      </FieldGroup>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "text") {
    return styleWithTypography(
      <>
        <FieldGroup title="Layout">
        <Select value={str(p.alignment) || "left"} onValueChange={(v) => onChangeProps({ alignment: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="left">Left</SelectItem>
            <SelectItem value="center">Center</SelectItem>
            <SelectItem value="right">Right</SelectItem>
          </SelectContent>
        </Select>
        <Select value={str(p.maxWidth) || "readable"} onValueChange={(v) => onChangeProps({ maxWidth: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="narrow">Narrow column</SelectItem>
            <SelectItem value="readable">Comfortable</SelectItem>
            <SelectItem value="full">Full width</SelectItem>
          </SelectContent>
        </Select>
        </FieldGroup>
        <FieldGroup title="Surface">
          <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
        </FieldGroup>
      </>,
      p,
      onChangeProps,
      "body-only",
    );
  }

  if (t === "media_text") {
    return styleWithTypography(
      <FieldGroup title="Composition">
        <Select value={str(p.layout) === "left" ? "left" : "right"} onValueChange={(v) => onChangeProps({ layout: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="right">Media right</SelectItem>
            <SelectItem value="left">Media left</SelectItem>
          </SelectContent>
        </Select>
        <Select value={str(p.mediaRatio) === "square" ? "square" : "4-3"} onValueChange={(v) => onChangeProps({ mediaRatio: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="4-3">4 : 3</SelectItem>
            <SelectItem value="square">1 : 1</SelectItem>
          </SelectContent>
        </Select>
        <Select value={str(p.background) === "mist" ? "mist" : "white"} onValueChange={(v) => onChangeProps({ background: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="white">White</SelectItem>
            <SelectItem value="mist">Soft gray</SelectItem>
          </SelectContent>
        </Select>
        <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
      </FieldGroup>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "list") {
    return styleWithTypography(
      <>
        <FieldGroup title="List">
        <Select value={str(p.listStyle) || "check"} onValueChange={(v) => onChangeProps({ listStyle: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="check">Checkmarks</SelectItem>
            <SelectItem value="bullet">Dots</SelectItem>
            <SelectItem value="numbered">Numbers</SelectItem>
          </SelectContent>
        </Select>
        <Select value={Number(p.columns) === 2 ? "2" : "1"} onValueChange={(v) => onChangeProps({ columns: v === "2" ? 2 : 1 })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="1">One column</SelectItem>
            <SelectItem value="2">Two columns</SelectItem>
          </SelectContent>
        </Select>
        </FieldGroup>
        <FieldGroup title="Surface">
          <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
        </FieldGroup>
      </>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "share") {
    return styleWithTypography(
      <FieldGroup title="Surface">
        <Select value={str(p.background) === "muted" ? "muted" : "white"} onValueChange={(v) => onChangeProps({ background: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="white">White</SelectItem>
            <SelectItem value="muted">Muted</SelectItem>
          </SelectContent>
        </Select>
        <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
      </FieldGroup>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "embed") {
    return styleWithTypography(
      <FieldGroup title="Surface">
        <Select value={str(p.background) === "mist" ? "mist" : "white"} onValueChange={(v) => onChangeProps({ background: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="white">White</SelectItem>
            <SelectItem value="mist">Soft gray</SelectItem>
          </SelectContent>
        </Select>
        <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
      </FieldGroup>,
      p,
      onChangeProps,
      "body-only",
    );
  }

  if (t === "site_footer") {
    return styleWithTypography(
      <FieldGroup title="Background">
        <p className="text-[11px] leading-snug text-zinc-500">
          Text and icons switch between light and dark to match.
        </p>
        <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
      </FieldGroup>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (t === "site_navigation") {
    const layoutId = resolveLayoutId("site_navigation", p);
    const isOverHero = layoutId === "transparent_over_hero";
    const defaultText = isOverHero || str(p.variant) !== "light" ? "#f4f4f5" : "#52525b";
    const defaultBg = isOverHero
      ? "#0a1220"
      : str(p.variant) === "light"
        ? "#ffffff"
        : "#0a1220";
    return (
      <>
        <FieldGroup title="Presentation">
          {!isOverHero ? (
            <>
              <Label className="text-xs text-zinc-500">Theme</Label>
              <Select
                value={str(p.variant) === "light" ? "light" : "dark"}
                onValueChange={(v) =>
                  onChangeProps({
                    variant: v,
                    backgroundColor: "",
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dark">Dark bar</SelectItem>
                  <SelectItem value="light">Light bar</SelectItem>
                </SelectContent>
              </Select>
            </>
          ) : null}
          <SwitchRow
            label="Sticky on scroll"
            checked={p.sticky !== false}
            onCheckedChange={(v) => onChangeProps({ sticky: v })}
          />
          {!isOverHero ? (
            <>
              <SwitchRow
                label="Overlay hero"
                checked={p.overlay_hero === true}
                onCheckedChange={(v) => onChangeProps({ overlay_hero: v })}
              />
              <p className="text-[11px] leading-relaxed text-zinc-500">
                Floats the bar over the hero below it, see-through until visitors scroll. Pick the Light theme over a light hero and Dark over a dark one.
              </p>
            </>
          ) : null}
        </FieldGroup>
        <FieldGroup title="Colors">
          <ColorPicker
            label="Background color"
            value={str(p.backgroundColor).trim()}
            defaultColor={defaultBg}
            onChange={(v) => onChangeProps({ backgroundColor: v })}
            onReset={() => onChangeProps({ backgroundColor: "" })}
          />
          <ColorPicker
            label="Link & logo text color"
            value={str(p.text_color).trim()}
            defaultColor={defaultText}
            onChange={(v) => onChangeProps({ text_color: v })}
            onReset={() => onChangeProps({ text_color: "" })}
          />
          <ColorPicker
            label="Button color"
            value={str(p.cta_color).trim()}
            defaultColor="#4f46e5"
            onChange={(v) => onChangeProps({ cta_color: v })}
            onReset={() => onChangeProps({ cta_color: "" })}
          />
        </FieldGroup>
      </>
    );
  }

  if (t === "attendees") {
    const cols = Math.min(6, Math.max(1, Number(p.columnsPerRow) || 4));
    return styleWithTypography(
      <FieldGroup title="Layout">
        <Label className="text-xs text-zinc-500">Display style</Label>
        <Select value={str(p.layout) === "list" ? "list" : "cards"} onValueChange={(v) => onChangeProps({ layout: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cards">Photo cards</SelectItem>
            <SelectItem value="list">Compact list</SelectItem>
          </SelectContent>
        </Select>
        {str(p.layout) !== "list" ? (
          <>
            <Label className="text-xs text-zinc-500">People per row</Label>
            <Select
              value={String(cols)}
              onValueChange={(v) => onChangeProps({ columnsPerRow: Number(v) || 4 })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="2">2 per row</SelectItem>
                <SelectItem value="3">3 per row</SelectItem>
                <SelectItem value="4">4 per row</SelectItem>
                <SelectItem value="5">5 per row</SelectItem>
                <SelectItem value="6">6 per row</SelectItem>
              </SelectContent>
            </Select>
          </>
        ) : null}
        <Select value={str(p.background) === "mist" ? "mist" : "white"} onValueChange={(v) => onChangeProps({ background: v })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="white">White</SelectItem>
            <SelectItem value="mist">Soft gray</SelectItem>
          </SelectContent>
        </Select>
        <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
      </FieldGroup>,
      p,
      onChangeProps,
      "heading-only",
    );
  }

  if (t === "venue" || t === "media_text_list") {
    return styleWithTypography(
      <FieldGroup title="Surface">
        <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
      </FieldGroup>,
      p,
      onChangeProps,
      "section",
    );
  }

  if (PROFESSIONAL_BLOCK_TYPES.includes(t)) {
    const layoutId = t === "why_meet_us" || t === "cta_banner" || t === "trusted_by" || t === "testimonials" ? resolveLayoutId(section.type, p) : "";
    const showWhyIcons = t === "why_meet_us" && (layoutId === "icon_grid" || layoutId === "two_column");
    const isCta = t === "cta_banner";
    const isCtaBand =
      isCta &&
      (layoutId === "full_width_band" ||
        layoutId === "countdown_register" ||
        layoutId === "limited_seats_band");
    const isCtaDual = isCta && layoutId === "dual_action_cards";
    const isCtaMinimal = isCta && layoutId === "minimal_centered";

    return styleWithTypography(
      <>
        <FieldGroup title="Surface">
          {isCtaBand ? (
            <ColorPicker
              label="Band color"
              value={str(p.bandColor).trim()}
              defaultColor="#6366F1"
              onChange={(v) => onChangeProps({ bandColor: v })}
              onReset={() => onChangeProps({ bandColor: "" })}
            />
          ) : (
            <>
              <Label className="text-xs text-zinc-500">Background</Label>
              <Select
                value={str(p.background) === "mist" ? "mist" : str(p.background) === "muted" ? "muted" : str(p.background) === "accent" ? "accent" : "white"}
                onValueChange={(v) => onChangeProps({ background: v, backgroundColor: "" })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="white">White</SelectItem>
                  <SelectItem value="mist">Soft gray</SelectItem>
                  <SelectItem value="muted">Muted</SelectItem>
                  {isCta ? <SelectItem value="accent">Accent band</SelectItem> : null}
                </SelectContent>
              </Select>
              <SectionBackgroundColorField p={p} onChangeProps={onChangeProps} />
            </>
          )}
          {isCtaDual ? (
            <ColorPicker
              label="Panel tint"
              value={str(p.panelTint).trim()}
              defaultColor="#F3EFFF"
              onChange={(v) => onChangeProps({ panelTint: v })}
              onReset={() => onChangeProps({ panelTint: "" })}
            />
          ) : null}
        </FieldGroup>
        {isCta && !isCtaMinimal ? (
          <FieldGroup title="Button">
            <ColorPicker
              label="Button background"
              value={str(p.buttonBg).trim()}
              defaultColor={isCtaBand ? "#ffffff" : "#4f46e5"}
              onChange={(v) => onChangeProps({ buttonBg: v })}
              onReset={() => onChangeProps({ buttonBg: "" })}
              allowTransparent={!isCtaBand}
            />
            <ColorPicker
              label="Button text"
              value={str(p.buttonColor).trim()}
              defaultColor={isCtaBand ? "#4f46e5" : "#ffffff"}
              onChange={(v) => onChangeProps({ buttonColor: v })}
              onReset={() => onChangeProps({ buttonColor: "" })}
            />
            {isCtaDual ? (
              <>
                <ColorPicker
                  label="Secondary button background"
                  value={
                    str(p.secondaryButtonBg) === "transparent"
                      ? "transparent"
                      : str(p.secondaryButtonBg).trim()
                  }
                  defaultColor="#ffffff"
                  onChange={(v) => onChangeProps({ secondaryButtonBg: v })}
                  onReset={() => onChangeProps({ secondaryButtonBg: "" })}
                  allowTransparent
                />
                <ColorPicker
                  label="Secondary button text / border"
                  value={str(p.secondaryButtonColor).trim()}
                  defaultColor="#4f46e5"
                  onChange={(v) => onChangeProps({ secondaryButtonColor: v })}
                  onReset={() => onChangeProps({ secondaryButtonColor: "" })}
                />
              </>
            ) : null}
          </FieldGroup>
        ) : null}
        {(t === "trusted_by" &&
          (layoutId === "logo_loop" ||
            layoutId === "logo_strip" ||
            layoutId === "quote_plus_logos")) ? (
          <FieldGroup title="Logo loop">
            {layoutId !== "logo_loop" ? (
              <SwitchRow
                label="Logo loop"
                checked={p.logoLoop === true}
                onCheckedChange={(v) => onChangeProps({ logoLoop: v })}
              />
            ) : null}
            {layoutId === "logo_loop" || p.logoLoop === true ? (
              <>
                <Label className="text-xs text-zinc-500">Speed</Label>
                <Select
                  value={
                    str(p.loopSpeed) === "slow" || str(p.loopSpeed) === "fast"
                      ? str(p.loopSpeed)
                      : "medium"
                  }
                  onValueChange={(v) => onChangeProps({ loopSpeed: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="slow">Slow</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="fast">Fast</SelectItem>
                  </SelectContent>
                </Select>
                <Label className="text-xs text-zinc-500">Direction</Label>
                <Select
                  value={str(p.loopDirection) === "right" ? "right" : "left"}
                  onValueChange={(v) => onChangeProps({ loopDirection: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="left">Left</SelectItem>
                    <SelectItem value="right">Right</SelectItem>
                  </SelectContent>
                </Select>
                <SwitchRow
                  label="Pause on hover"
                  checked={p.loopPauseOnHover !== false}
                  onCheckedChange={(v) => onChangeProps({ loopPauseOnHover: v })}
                />
              </>
            ) : null}
          </FieldGroup>
        ) : null}
        {t === "testimonials" && layoutId === "community_love" ? (
          <FieldGroup title="Panel">
            <ColorPicker
              label="Panel color"
              value={str(p.panelTint).trim()}
              defaultColor="#FFF5F2"
              onChange={(v) => onChangeProps({ panelTint: v })}
              onReset={() => onChangeProps({ panelTint: "" })}
            />
          </FieldGroup>
        ) : null}
        {showWhyIcons ? (
          <FieldGroup title="Icons">
            <Label className="text-xs text-zinc-500">Icon style</Label>
            <Select
              value={resolveWhyIconStyle(p)}
              onValueChange={(v) => onChangeProps({ iconStyle: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="accent">Accent fill</SelectItem>
                <SelectItem value="dark">Dark fill</SelectItem>
                <SelectItem value="outline">Outline</SelectItem>
                <SelectItem value="custom">Custom colors</SelectItem>
              </SelectContent>
            </Select>
            {resolveWhyIconStyle(p) === "custom" ||
            str(p.iconBgColor).trim() ||
            str(p.iconColor).trim() ? (
              <>
                <ColorPicker
                  label="Icon background"
                  value={str(p.iconBgColor).trim()}
                  defaultColor={defaultWhyIconBgColor(resolveWhyIconStyle(p), "#4f46e5")}
                  onChange={(v) => onChangeProps({ iconBgColor: v })}
                  onReset={() => onChangeProps({ iconBgColor: "" })}
                />
                <ColorPicker
                  label="Icon color"
                  value={str(p.iconColor).trim()}
                  defaultColor={defaultWhyIconColor(resolveWhyIconStyle(p))}
                  onChange={(v) => onChangeProps({ iconColor: v })}
                  onReset={() => onChangeProps({ iconColor: "" })}
                />
              </>
            ) : null}
          </FieldGroup>
        ) : null}
      </>,
      p,
      onChangeProps,
      "section",
    );
  }

  return <p className="text-xs text-zinc-500">No style options for this block.</p>;
}

function clampNum(v: unknown): number {
  const n = Number(v);
  if (Number.isFinite(n)) return Math.min(100, Math.max(0, n));
  return 50;
}

function styleWithTypography(
  content: React.ReactNode,
  p: Record<string, unknown>,
  onChangeProps: (patch: Record<string, unknown>) => void,
  mode: SectionTypographyMode,
) {
  return (
    <>
      {content}
      <SectionTypographyFields p={p} onChangeProps={onChangeProps} mode={mode} />
    </>
  );
}

function SectionTypographyFields({
  p,
  onChangeProps,
  mode,
}: {
  p: Record<string, unknown>;
  onChangeProps: (patch: Record<string, unknown>) => void;
  mode: SectionTypographyMode;
}) {
  const isHero = mode === "hero";
  const showHeading = mode !== "body-only";
  const showBody = mode !== "heading-only";

  const fontId = str(p.fontFamily);
  const fontStack = landingFontStack(fontId);

  return (
    <FieldGroup title="Typography">
      <LandingEditorFontLinks />
      <Label className="text-xs text-zinc-500">Font</Label>
      <Select
        value={fontId || "default"}
        onValueChange={(v) => onChangeProps({ fontFamily: v === "default" ? "" : v })}
      >
        <SelectTrigger style={fontStack ? { fontFamily: fontStack } : undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="default">Default</SelectItem>
          {LANDING_GOOGLE_FONTS.map((font) => (
            <SelectItem
              key={font.id}
              value={font.id}
              style={{ fontFamily: landingFontStack(font.id) }}
            >
              {font.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Label className="text-xs text-zinc-500">Alignment</Label>
      <Select
        value={str(p.textAlign) || "default"}
        onValueChange={(v) => onChangeProps({ textAlign: v === "default" ? "" : v })}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="default">Default</SelectItem>
          <SelectItem value="left">Left</SelectItem>
          <SelectItem value="center">Center</SelectItem>
          <SelectItem value="right">Right</SelectItem>
        </SelectContent>
      </Select>
      {showHeading ? (
        <>
          <ColorPicker
            label={isHero ? "Headline color" : "Heading color"}
            value={str(p.titleColor).trim()}
            defaultColor={isHero ? "#ffffff" : "#18181b"}
            onChange={(v) => onChangeProps({ titleColor: v })}
            onReset={() => onChangeProps({ titleColor: "" })}
          />
          <Label className="text-xs text-zinc-500">{isHero ? "Headline size" : "Heading size"}</Label>
          <Select
            value={str(p.titleSize) || "default"}
            onValueChange={(v) => onChangeProps({ titleSize: v === "default" ? "" : v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">Default</SelectItem>
              <SelectItem value="sm">Small</SelectItem>
              <SelectItem value="md">Medium</SelectItem>
              <SelectItem value="lg">Large</SelectItem>
              <SelectItem value="xl">Extra large</SelectItem>
            </SelectContent>
          </Select>
          <Label className="text-xs text-zinc-500">{isHero ? "Headline weight" : "Heading weight"}</Label>
          <Select
            value={str(p.titleFontWeight) || "default"}
            onValueChange={(v) => onChangeProps({ titleFontWeight: v === "default" ? "" : v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">Default</SelectItem>
              {LANDING_FONT_WEIGHTS.map((weight) => (
                <SelectItem key={weight.id} value={weight.id}>
                  {weight.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      ) : null}
      {showBody ? (
        <>
          <ColorPicker
            label={isHero ? "Subheadline color" : "Body color"}
            value={str(p.bodyColor).trim()}
            defaultColor={isHero ? "#ffffff" : "#52525b"}
            onChange={(v) => onChangeProps({ bodyColor: v })}
            onReset={() => onChangeProps({ bodyColor: "" })}
          />
          <Label className="text-xs text-zinc-500">{isHero ? "Subheadline size" : "Body size"}</Label>
          <Select
            value={str(p.bodySize) || "default"}
            onValueChange={(v) => onChangeProps({ bodySize: v === "default" ? "" : v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">Default</SelectItem>
              <SelectItem value="sm">Small</SelectItem>
              <SelectItem value="md">Medium</SelectItem>
              <SelectItem value="lg">Large</SelectItem>
            </SelectContent>
          </Select>
          <Label className="text-xs text-zinc-500">{isHero ? "Subheadline weight" : "Body weight"}</Label>
          <Select
            value={str(p.bodyFontWeight) || "default"}
            onValueChange={(v) => onChangeProps({ bodyFontWeight: v === "default" ? "" : v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">Default</SelectItem>
              {LANDING_FONT_WEIGHTS.map((weight) => (
                <SelectItem key={weight.id} value={weight.id}>
                  {weight.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      ) : null}
    </FieldGroup>
  );
}

function SectionBackgroundColorField({
  p,
  onChangeProps,
}: {
  p: Record<string, unknown>;
  onChangeProps: (patch: Record<string, unknown>) => void;
}) {
  return (
    <ColorPicker
      label="Custom background"
      value={str(p.backgroundColor).trim()}
      defaultColor="#ffffff"
      onChange={(v) => onChangeProps({ backgroundColor: v })}
      onReset={() => onChangeProps({ backgroundColor: "" })}
    />
  );
}
