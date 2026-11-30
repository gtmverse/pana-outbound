// @ts-nocheck
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BasicTextEditor } from "./landing-basic-text-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { LandingSection } from "./landing-section-registry";
import { LandingImageField } from "./landing-image-field";
import { getLayoutDef, resolveLayoutId } from "./block-catalog";
import { WHY_MEET_US_ICON_OPTIONS } from "./landing-why-meet-us-section";
import { normalizeAgendaDays } from "./landing-live-helpers";
import { safeEmbedSrc } from "@/components/forms/field-utils";

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function parseCountdownEnd(raw: unknown): Date | null {
  const s = str(raw).trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toDatetimeLocalValue(raw: unknown): string {
  const d = parseCountdownEnd(raw);
  if (!d) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function CtaDestinationField({
  anchorValue,
  urlValue,
  sections,
  excludeId,
  onChangeAnchor,
  onChangeUrl,
  AnchorTargetSelect,
}: {
  anchorValue: string;
  urlValue: string;
  sections: LandingSection[];
  excludeId: string;
  onChangeAnchor: (anchorId: string) => void;
  onChangeUrl: (url: string) => void;
  AnchorTargetSelect: React.ComponentType<{
    label?: string;
    value: string;
    sections: LandingSection[];
    excludeId?: string;
    onChange: (anchorId: string) => void;
    compact?: boolean;
  }>;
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
          label=""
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

function PricingTiersFields({
  tiers,
  onChange,
}: {
  tiers: unknown[];
  onChange: (next: unknown[]) => void;
}) {
  const rows = Array.isArray(tiers) ? [...tiers] : [];
  return (
    <>
      {rows.map((row, i) => {
        const r = typeof row === "object" && row ? row : {};
        return (
          <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-zinc-500">Tier {i + 1}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-zinc-400 hover:text-red-600"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            <BasicTextEditor minRows={2}
              placeholder="Early bird"
              value={str(r.label)}
              onChange={(next) => {
                const n = [...rows];
                n[i] = { ...r, label: next };
                onChange(n);
              }}
            />
            <Input
              placeholder="₹4,999"
              value={str(r.price)}
              onChange={(e) => {
                const n = [...rows];
                n[i] = { ...r, price: e.target.value };
                onChange(n);
              }}
            />
            <BasicTextEditor minRows={2}
              placeholder="Until Feb 28"
              value={str(r.note)}
              onChange={(next) => {
                const n = [...rows];
                n[i] = { ...r, note: next };
                onChange(n);
              }}
            />
            <label className="flex items-center gap-2 text-xs text-zinc-600">
              <input
                type="checkbox"
                checked={r.featured === true}
                onChange={(e) => {
                  const n = [...rows];
                  n[i] = { ...r, featured: e.target.checked };
                  onChange(n);
                }}
              />
              Highlight this tier
            </label>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full border-dashed"
        onClick={() => onChange([...rows, { label: "", price: "", note: "" }])}
      >
        <Plus className="mr-1 h-4 w-4" />
        Add pricing tier
      </Button>
    </>
  );
}

function FieldGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">{title}</p>
      {children}
    </div>
  );
}

function FormSelect({
  value,
  publishedForms,
  onChange,
}: {
  value: unknown;
  publishedForms: { id: string; name: string }[];
  onChange: (formId: string | null) => void;
}) {
  return (
    <Select value={value ? str(value) : "__none__"} onValueChange={(v) => onChange(v === "__none__" ? null : v)}>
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
  );
}

type Props = {
  section: LandingSection;
  sections: LandingSection[];
  p: Record<string, unknown>;
  publishedForms: { id: string; name: string }[];
  workspaceId: string;
  landingPageId: string;
  onChangeProps: (patch: Record<string, unknown>) => void;
  AnchorTargetSelect: React.ComponentType<{
    label?: string;
    value: string;
    sections: LandingSection[];
    excludeId?: string;
    onChange: (anchorId: string) => void;
    compact?: boolean;
  }>;
};

export function ProfessionalBlockContentFields({
  section,
  sections,
  p,
  publishedForms,
  workspaceId,
  landingPageId,
  onChangeProps,
  AnchorTargetSelect,
}: Props) {
  const t = section.type;

  function hidden(prop: string): boolean {
    const layoutId = resolveLayoutId(section.type, p);
    const hiddenProps = getLayoutDef(section.type, layoutId)?.hiddenProps ?? [];
    return hiddenProps.includes(prop);
  }

  if (t === "cta_banner") {
    const layoutId = resolveLayoutId(section.type, p);
    const isDual = layoutId === "dual_action_cards";
    const isSplit = layoutId === "split_image";
    const isCountdown = layoutId === "countdown_register";

    if (isDual) {
      return (
        <>
          <FieldGroup title="Left card">
            <BasicTextEditor minRows={2}
              value={str(p.leftHeadline)}
              onChange={(next) => onChangeProps({ leftHeadline: next })}
              placeholder="Reserve your seat"
            />
            <BasicTextEditor
              minRows={2}
              value={str(p.leftSubheadline)}
              onChange={(next) => onChangeProps({ leftSubheadline: next })}
              placeholder="Supporting line"
            />
            <Label className="text-xs text-zinc-500">Button label</Label>
            <Input
              value={str(p.leftButtonText)}
              onChange={(e) => onChangeProps({ leftButtonText: e.target.value })}
              placeholder="Reserve seat"
            />
            <Label className="text-xs text-zinc-500">Destination</Label>
            <CtaDestinationField
              anchorValue={str(p.leftButtonAnchor)}
              urlValue={str(p.leftButtonUrl)}
              sections={sections}
              excludeId={section.id}
              onChangeAnchor={(anchorId) => onChangeProps({ leftButtonAnchor: anchorId })}
              onChangeUrl={(url) => onChangeProps({ leftButtonUrl: url })}
              AnchorTargetSelect={AnchorTargetSelect}
            />
          </FieldGroup>
          <FieldGroup title="Right card">
            <BasicTextEditor minRows={2}
              value={str(p.rightHeadline)}
              onChange={(next) => onChangeProps({ rightHeadline: next })}
              placeholder="Meet the speaker"
            />
            <BasicTextEditor
              minRows={2}
              value={str(p.rightSubheadline)}
              onChange={(next) => onChangeProps({ rightSubheadline: next })}
              placeholder="Supporting line"
            />
            <Label className="text-xs text-zinc-500">Button label</Label>
            <Input
              value={str(p.rightButtonText)}
              onChange={(e) => onChangeProps({ rightButtonText: e.target.value })}
              placeholder="Book a meeting"
            />
            <Label className="text-xs text-zinc-500">Destination</Label>
            <CtaDestinationField
              anchorValue={str(p.rightButtonAnchor)}
              urlValue={str(p.rightButtonUrl)}
              sections={sections}
              excludeId={section.id}
              onChangeAnchor={(anchorId) => onChangeProps({ rightButtonAnchor: anchorId })}
              onChangeUrl={(url) => onChangeProps({ rightButtonUrl: url })}
              AnchorTargetSelect={AnchorTargetSelect}
            />
          </FieldGroup>
        </>
      );
    }

    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2}
            value={str(p.headline)}
            onChange={(next) => onChangeProps({ headline: next })}
            placeholder="Headline"
          />
          <BasicTextEditor
            minRows={2}
            value={str(p.subheadline)}
            onChange={(next) => onChangeProps({ subheadline: next })}
            placeholder="Subheadline"
          />
        </FieldGroup>
        {isCountdown ? (
          <FieldGroup title="Countdown">
            <Label className="text-xs text-zinc-500">Ends at</Label>
            <Input
              type="datetime-local"
              value={toDatetimeLocalValue(p.countdownEndsAt)}
              onChange={(e) => onChangeProps({ countdownEndsAt: e.target.value })}
              className="h-8 text-xs"
            />
          </FieldGroup>
        ) : null}
        <FieldGroup title="Button">
          <Input
            value={str(p.buttonText)}
            onChange={(e) => onChangeProps({ buttonText: e.target.value })}
            placeholder="Button label"
          />
          <Label className="text-xs text-zinc-500">Destination</Label>
          <CtaDestinationField
            anchorValue={str(p.buttonAnchor)}
            urlValue={str(p.buttonUrl)}
            sections={sections}
            excludeId={section.id}
            onChangeAnchor={(anchorId) => onChangeProps({ buttonAnchor: anchorId })}
            onChangeUrl={(url) => onChangeProps({ buttonUrl: url })}
            AnchorTargetSelect={AnchorTargetSelect}
          />
        </FieldGroup>
        {isSplit ? (
          <FieldGroup title="Image">
            <LandingImageField
              value={str(p.imageUrl)}
              onChange={(url) => onChangeProps({ imageUrl: url })}
              workspaceId={workspaceId}
              landingPageId={landingPageId}
            />
          </FieldGroup>
        ) : null}
      </>
    );
  }

  if (t === "faq") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const isFaqRegisterSplit = layoutId === "faq_register_split";
    const pricingTiers = Array.isArray(p.pricingTiers) ? p.pricingTiers : [];
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} placeholder="Frequently asked questions" />
          {isFaqRegisterSplit ? null : (
            <BasicTextEditor
              minRows={2}
              value={str(p.subtitle)}
              onChange={(next) => onChangeProps({ subtitle: next })}
              placeholder="Quick answers before you register."
            />
          )}
        </FieldGroup>
        {isFaqRegisterSplit ? (
          <FieldGroup title="Register panel">
            <Label className="text-xs text-zinc-500">Panel title</Label>
            <BasicTextEditor minRows={2} value={str(p.registerTitle)} onChange={(next) => onChangeProps({ registerTitle: next })} placeholder="Register now" />
            <Label className="text-xs text-zinc-500">Button label</Label>
            <Input value={str(p.registerButtonText)} onChange={(e) => onChangeProps({ registerButtonText: e.target.value })} placeholder="Register now" />
            <AnchorTargetSelect
              label="Button scroll target"
              value={str(p.registerButtonAnchor)}
              sections={sections}
              excludeId={section.id}
              onChange={(anchorId) => onChangeProps({ registerButtonAnchor: anchorId })}
            />
          </FieldGroup>
        ) : null}
        {isFaqRegisterSplit ? (
          <FieldGroup title="Pricing tiers">
            <PricingTiersFields
              tiers={pricingTiers}
              onChange={(next) => onChangeProps({ pricingTiers: next })}
            />
          </FieldGroup>
        ) : null}
        <FieldGroup title="Questions">
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">Q&A {i + 1}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <BasicTextEditor minRows={2} placeholder="Question" value={str(r.question)} onChange={(next) => { const n = [...items]; n[i] = { ...r, question: next }; onChangeProps({ items: n }); }} />
                <BasicTextEditor minRows={3} placeholder="Answer" value={str(r.answer)} onChange={(next) => { const n = [...items]; n[i] = { ...r, answer: next }; onChangeProps({ items: n }); }} />
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ items: [...items, { question: "", answer: "" }] })}>
            <Plus className="mr-1 h-4 w-4" />
            Add question
          </Button>
        </FieldGroup>
      </>
    );
  }

  if (t === "book_demo") {
    const bullets = Array.isArray(p.bullets) ? [...p.bullets] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const showBullets = layoutId === "split_bullets_form" || layoutId === "sticky_sidebar_form";
    const isRsvpPanel = layoutId === "rsvp_panel";
    const isInvitation = layoutId === "invitation_request";
    const isTemplatePanel = isRsvpPanel || isInvitation;
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <BasicTextEditor minRows={2} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} />
          {isTemplatePanel ? (
            <>
              <Label className="text-xs text-zinc-500">Footer note</Label>
              <BasicTextEditor minRows={2} value={str(p.footerNote)} onChange={(next) => onChangeProps({ footerNote: next })} placeholder="We'll send you event details." />
              <Label className="text-xs text-zinc-500">Submit button label</Label>
              <Input value={str(p.submitLabel)} onChange={(e) => onChangeProps({ submitLabel: e.target.value })} placeholder={isRsvpPanel ? "RSVP now" : "Request invitation"} />
              {isRsvpPanel ? (
                <>
                  <Label className="text-xs text-zinc-500">Panel background</Label>
                  <Input value={str(p.panelTint)} onChange={(e) => onChangeProps({ panelTint: e.target.value })} placeholder="#FFF5F2" />
                </>
              ) : null}
            </>
          ) : null}
        </FieldGroup>
        {showBullets ? (
          <FieldGroup title="Reasons to book">
            {bullets.map((b, i) => (
              <div key={i} className="flex gap-2">
                <BasicTextEditor minRows={2} value={str(b)} onChange={(next) => { const n = [...bullets]; n[i] = next; onChangeProps({ bullets: n }); }} />
                <Button type="button" variant="ghost" size="icon" className="shrink-0 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ bullets: bullets.filter((_, j) => j !== i) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ bullets: [...bullets, ""] })}>
              <Plus className="mr-1 h-4 w-4" />
              Add bullet
            </Button>
          </FieldGroup>
        ) : null}
        <FieldGroup title="Capture">
          <Label className="text-xs text-zinc-500">Published form</Label>
          <FormSelect value={p.form_id} publishedForms={publishedForms} onChange={(id) => onChangeProps({ form_id: id })} />
          {isTemplatePanel ? null : (
            <>
              <Label className="text-xs text-zinc-500">External embed</Label>
              <Textarea
                rows={3}
                value={str(p.embedUrl)}
                onChange={(e) => {
                  const raw = e.target.value;
                  const src = safeEmbedSrc(raw);
                  onChangeProps({ embedUrl: src || raw });
                }}
                placeholder="https://calendly.com/… or paste iframe embed code"
                className="font-mono text-[12px]"
              />
            </>
          )}
        </FieldGroup>
      </>
    );
  }

  if (t === "contact") {
    const layoutId = resolveLayoutId(section.type, p);
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2}
            value={str(p.headline) || str(p.title)}
            onChange={(next) => onChangeProps({ headline: next, title: next })}
            placeholder="Questions before you register?"
          />
          <BasicTextEditor
            minRows={2}
            value={str(p.subtitle)}
            onChange={(next) => onChangeProps({ subtitle: next })}
            placeholder="Reach out — we typically reply within one business day."
          />
        </FieldGroup>
        <FieldGroup title="Contact details">
          <Label className="text-xs text-zinc-500">Email</Label>
          <Input value={str(p.email)} onChange={(e) => onChangeProps({ email: e.target.value })} placeholder="hello@yourevent.com" />
          <Label className="text-xs text-zinc-500">Phone</Label>
          <Input value={str(p.phone)} onChange={(e) => onChangeProps({ phone: e.target.value })} placeholder="+1 (555) 010-2040" />
          <Label className="text-xs text-zinc-500">Address</Label>
          <BasicTextEditor minRows={2} value={str(p.address)} onChange={(next) => onChangeProps({ address: next })} placeholder="Hall B, Moscone Center" />
        </FieldGroup>
        <FieldGroup title="Form">
          <Label className="text-xs text-zinc-500">Published workspace form</Label>
          <FormSelect value={p.form_id} publishedForms={publishedForms} onChange={(id) => onChangeProps({ form_id: id })} />
        </FieldGroup>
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
      </>
    );
  }

  if (t === "trusted_by") {
    const logos = Array.isArray(p.logos) ? [...p.logos] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const isQuote = layoutId === "quote_plus_logos";
    const isSponsorGrid = layoutId === "sponsor_grid";
    const isSponsorTiers = layoutId === "sponsor_tiers";
    const tiers = Array.isArray(p.tiers) ? [...p.tiers] : [];
    return (
      <>
        <FieldGroup title="Copy">
          <Label className="text-xs text-zinc-500">Title</Label>
          <BasicTextEditor minRows={2}
            value={str(p.title)}
            onChange={(next) => onChangeProps({ title: next })}
            placeholder="Trusted by teams at"
          />
          <Label className="text-xs text-zinc-500">Subtitle</Label>
          <BasicTextEditor
            minRows={2}
            value={str(p.subtitle)}
            onChange={(next) => onChangeProps({ subtitle: next })}
            placeholder="Optional supporting line"
          />
        </FieldGroup>
        {isQuote ? (
          <FieldGroup title="Quote">
            <BasicTextEditor
              minRows={3}
              value={str(p.quote)}
              onChange={(next) => onChangeProps({ quote: next })}
              placeholder="The quality of conversations here is unmatched."
            />
          </FieldGroup>
        ) : null}
        {isSponsorGrid ? (
          <FieldGroup title="Footer link">
            <Label className="text-xs text-zinc-500">Label</Label>
            <Input
              value={str(p.footerCtaLabel)}
              onChange={(e) => onChangeProps({ footerCtaLabel: e.target.value })}
              placeholder="View all companies"
            />
            <Label className="text-xs text-zinc-500">Destination</Label>
            <CtaDestinationField
              anchorValue={str(p.footerCtaAnchor)}
              urlValue={str(p.footerCtaUrl)}
              sections={sections}
              excludeId={section.id}
              onChangeAnchor={(anchorId) => onChangeProps({ footerCtaAnchor: anchorId })}
              onChangeUrl={(url) => onChangeProps({ footerCtaUrl: url })}
              AnchorTargetSelect={AnchorTargetSelect}
            />
          </FieldGroup>
        ) : null}
        {isSponsorTiers ? (
          <FieldGroup title="Sponsor tiers">
            {tiers.map((tier, ti) => {
              const row = typeof tier === "object" && tier ? tier : {};
              const tierLogos = Array.isArray(row.logos) ? [...row.logos] : [];
              return (
                <div key={ti} className="space-y-3 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Tier {ti + 1}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-zinc-400 hover:text-red-600"
                      onClick={() => onChangeProps({ tiers: tiers.filter((_, j) => j !== ti) })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <BasicTextEditor minRows={2}
                    placeholder="Platinum"
                    value={str(row.label)}
                    onChange={(next) => {
                      const n = [...tiers];
                      n[ti] = { ...row, label: next };
                      onChangeProps({ tiers: n });
                    }}
                  />
                  {tierLogos.map((logo, i) => {
                    const lr = typeof logo === "object" && logo ? logo : {};
                    return (
                      <div key={i} className="space-y-2 rounded-md border border-zinc-100 p-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-zinc-400">Logo {i + 1}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0 text-zinc-400 hover:text-red-600"
                            onClick={() => {
                              const n = [...tiers];
                              n[ti] = { ...row, logos: tierLogos.filter((_, j) => j !== i) };
                              onChangeProps({ tiers: n });
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <BasicTextEditor minRows={2}
                          placeholder="Company"
                          value={str(lr.name)}
                          onChange={(next) => {
                            const n = [...tiers];
                            const logosNext = [...tierLogos];
                            logosNext[i] = { ...lr, name: next };
                            n[ti] = { ...row, logos: logosNext };
                            onChangeProps({ tiers: n });
                          }}
                        />
                        <LandingImageField
                          compact
                          label="Logo image"
                          value={str(lr.url)}
                          onChange={(url) => {
                            const n = [...tiers];
                            const logosNext = [...tierLogos];
                            logosNext[i] = { ...lr, url };
                            n[ti] = { ...row, logos: logosNext };
                            onChangeProps({ tiers: n });
                          }}
                          workspaceId={workspaceId}
                          landingPageId={landingPageId}
                        />
                      </div>
                    );
                  })}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full border-dashed"
                    onClick={() => {
                      const n = [...tiers];
                      n[ti] = { ...row, logos: [...tierLogos, { name: "", url: "" }] };
                      onChangeProps({ tiers: n });
                    }}
                  >
                    <Plus className="mr-1 h-4 w-4" />
                    Add logo
                  </Button>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full border-dashed"
              onClick={() => onChangeProps({ tiers: [...tiers, { label: "", logos: [{ name: "", url: "" }] }] })}
            >
              <Plus className="mr-1 h-4 w-4" />
              Add tier
            </Button>
          </FieldGroup>
        ) : (
          <FieldGroup title="Logos">
            {logos.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Logo {i + 1}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-zinc-400 hover:text-red-600"
                      onClick={() => onChangeProps({ logos: logos.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <Label className="text-xs text-zinc-500">Company name</Label>
                  <BasicTextEditor minRows={2}
                    placeholder="Company name"
                    value={str(r.name)}
                    onChange={(next) => {
                      const n = [...logos];
                      n[i] = { ...r, name: next };
                      onChangeProps({ logos: n });
                    }}
                  />
                  <LandingImageField
                    compact
                    label="Logo image"
                    value={str(r.url)}
                    onChange={(url) => {
                      const n = [...logos];
                      n[i] = { ...r, url };
                      onChangeProps({ logos: n });
                    }}
                    workspaceId={workspaceId}
                    landingPageId={landingPageId}
                  />
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full border-dashed"
              onClick={() => onChangeProps({ logos: [...logos, { name: "", url: "" }] })}
            >
              <Plus className="mr-1 h-4 w-4" />
              Add logo
            </Button>
          </FieldGroup>
        )}
      </>
    );
  }

  if (t === "testimonials") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const showCompany = layoutId === "logo_quote_grid";
    const isCommunityLove = layoutId === "community_love";
    return (
      <>
        <FieldGroup title="Copy">
          <Label className="text-xs text-zinc-500">Title</Label>
          <BasicTextEditor minRows={2}
            value={str(p.heading)}
            onChange={(next) => onChangeProps({ heading: next })}
            placeholder="What attendees say"
          />
          {isCommunityLove ? null : (
            <>
              <Label className="text-xs text-zinc-500">Subtitle</Label>
              <BasicTextEditor
                minRows={2}
                value={str(p.subheading)}
                onChange={(next) => onChangeProps({ subheading: next })}
                placeholder="Optional supporting line"
              />
            </>
          )}
        </FieldGroup>
        <FieldGroup title="Quotes">
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">Quote {i + 1}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-zinc-400 hover:text-red-600"
                    onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <BasicTextEditor
                  minRows={3}
                  placeholder="Quote"
                  value={str(r.quote)}
                  onChange={(next) => { const n = [...items]; n[i] = { ...r, quote: next }; onChangeProps({ items: n }); }}
                />
                <BasicTextEditor minRows={2}
                  placeholder="Name"
                  value={str(r.author)}
                  onChange={(next) => {
                    const n = [...items];
                    n[i] = { ...r, author: next };
                    onChangeProps({ items: n });
                  }}
                />
                <BasicTextEditor minRows={2}
                  placeholder="Role"
                  value={str(r.role)}
                  onChange={(next) => {
                    const n = [...items];
                    n[i] = { ...r, role: next };
                    onChangeProps({ items: n });
                  }}
                />
                <BasicTextEditor minRows={2}
                  placeholder="Company"
                  value={str(r.company)}
                  onChange={(next) => {
                    const n = [...items];
                    n[i] = { ...r, company: next };
                    onChangeProps({ items: n });
                  }}
                />
                <LandingImageField
                  compact
                  preview="square"
                  label="Photo"
                  value={str(r.avatar_url) || str(r.photo_url)}
                  onChange={(url) => {
                    const n = [...items];
                    n[i] = { ...r, avatar_url: url, photo_url: url };
                    onChangeProps({ items: n });
                  }}
                  workspaceId={workspaceId}
                  landingPageId={landingPageId}
                />
                {showCompany ? (
                  <LandingImageField
                    compact
                    label="Company logo"
                    value={str(r.company_logo_url)}
                    onChange={(url) => {
                      const n = [...items];
                      n[i] = { ...r, company_logo_url: url };
                      onChangeProps({ items: n });
                    }}
                    workspaceId={workspaceId}
                    landingPageId={landingPageId}
                  />
                ) : null}
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full border-dashed"
            onClick={() =>
              onChangeProps({
                items: [
                  ...items,
                  { quote: "", author: "", role: "", company: "", avatar_url: "", company_logo_url: "" },
                ],
              })
            }
          >
            <Plus className="mr-1 h-4 w-4" />
            Add quote
          </Button>
        </FieldGroup>
      </>
    );
  }

  if (t === "why_meet_us") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const showHowToWin = layoutId === "how_to_win";
    const showAwards = layoutId === "awards_grid";
    const showBenefitCards = layoutId === "benefit_cards_row";
    const showTopicChecklist = layoutId === "topic_checklist";
    const showBenefitsPanel = layoutId === "benefits_panel";
    const showAudienceRow = layoutId === "audience_row";
    const showLearnCards = layoutId === "learn_cards";
    const titleOnlyItems = showTopicChecklist || showBenefitsPanel || showAudienceRow || showLearnCards;
    const showSubtitle =
      layoutId === "icon_grid" ||
      layoutId === "two_column" ||
      layoutId === "how_to_win" ||
      layoutId === "stats_plus_copy" ||
      layoutId === "impact_stats" ||
      layoutId === "solution_features";
    const showIcons = layoutId === "icon_grid" || layoutId === "two_column" || layoutId === "experience_panels" || layoutId === "problem_grid" || layoutId === "solution_features" || showAwards || showBenefitCards || showAudienceRow;
    const showStepItems = showHowToWin;
    const showStats = layoutId === "stats_plus_copy" || layoutId === "community_stats";
    const showExperiencePanels = layoutId === "experience_panels";
    const showSessionAbout = layoutId === "session_about";
    const showEyebrow = layoutId === "problem_grid" || layoutId === "solution_features";
    const activities = Array.isArray(p.activities) ? [...p.activities] : [];
    return (
      <>
        <FieldGroup title="Section header">
          {showEyebrow ? (
            <>
              <Label className="text-xs text-zinc-500">Eyebrow label</Label>
              <BasicTextEditor minRows={2}
                value={str(p.eyebrow)}
                onChange={(next) => onChangeProps({ eyebrow: next })}
                placeholder="The problem"
              />
            </>
          ) : null}
          <Label className="text-xs text-zinc-500">Title</Label>
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          {showSubtitle ? (
            <>
              <Label className="text-xs text-zinc-500">Subtitle</Label>
              <BasicTextEditor minRows={2}
                value={str(p.subtitle)}
                onChange={(next) => onChangeProps({ subtitle: next })}
                placeholder="Optional supporting line"
              />
            </>
          ) : null}
          {layoutId === "two_column" || layoutId === "stats_plus_copy" ? (
            <>
              <Label className="text-xs text-zinc-500">Body copy</Label>
              <BasicTextEditor minRows={4} value={str(p.body)} onChange={(next) => onChangeProps({ body: next })} />
            </>
          ) : null}
          {showSessionAbout ? (
            <FieldGroup title="Session image">
              <LandingImageField
                label="Side image"
                value={str(p.sideImageUrl)}
                onChange={(url) => onChangeProps({ sideImageUrl: url })}
                workspaceId={workspaceId}
                landingPageId={landingPageId}
              />
            </FieldGroup>
          ) : null}
          {showHowToWin ? (
            <>
              <Label className="text-xs text-zinc-500">Panel background</Label>
              <Input
                value={str(p.panelTint)}
                onChange={(e) => onChangeProps({ panelTint: e.target.value })}
                placeholder="#FFF0F5"
              />
            </>
          ) : null}
          {showBenefitCards ? (
            <>
              <Label className="text-xs text-zinc-500">Icon circle background</Label>
              <Input
                value={str(p.panelTint)}
                onChange={(e) => onChangeProps({ panelTint: e.target.value })}
                placeholder="#F3EFFF"
              />
            </>
          ) : null}
          {showBenefitsPanel ? (
            <>
              <Label className="text-xs text-zinc-500">Panel overlay color</Label>
              <Input
                value={str(p.panelTint)}
                onChange={(e) => onChangeProps({ panelTint: e.target.value })}
                placeholder="#1B4332"
              />
              <LandingImageField
                label="Background photo"
                value={str(p.backgroundImageUrl)}
                onChange={(url) => onChangeProps({ backgroundImageUrl: url })}
                workspaceId={workspaceId}
                landingPageId={landingPageId}
              />
            </>
          ) : null}
          {showExperiencePanels ? (
            <>
              <Label className="text-xs text-zinc-500">Left panel title</Label>
              <BasicTextEditor minRows={2} value={str(p.leftPanelTitle)} onChange={(next) => onChangeProps({ leftPanelTitle: next })} placeholder="What you'll experience" />
              <Label className="text-xs text-zinc-500">Right panel title</Label>
              <BasicTextEditor minRows={2} value={str(p.rightPanelTitle)} onChange={(next) => onChangeProps({ rightPanelTitle: next })} placeholder="Booth activities" />
              <Label className="text-xs text-zinc-500">Panel background</Label>
              <Input value={str(p.panelTint)} onChange={(e) => onChangeProps({ panelTint: e.target.value })} placeholder="#F0F9F4" />
              <Label className="text-xs text-zinc-500">Schedule button label</Label>
              <Input value={str(p.activitiesCtaLabel)} onChange={(e) => onChangeProps({ activitiesCtaLabel: e.target.value })} placeholder="View full schedule" />
            </>
          ) : null}
        </FieldGroup>
        <FieldGroup title="Highlights">
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    {showStepItems ? `Step ${i + 1}` : titleOnlyItems ? `Item ${i + 1}` : `Highlight ${i + 1}`}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-zinc-400 hover:text-red-600"
                    onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {showStats ? (
                  <Input
                    placeholder="Stat value · e.g. 10×"
                    value={str(r.stat)}
                    onChange={(e) => {
                      const n = [...items];
                      n[i] = { ...r, stat: e.target.value };
                      onChangeProps({ items: n });
                    }}
                  />
                ) : showIcons ? (
                  <>
                    <Label className="text-xs text-zinc-500">Icon</Label>
                    <Select
                      value={str(r.icon) || "target"}
                      onValueChange={(v) => {
                        const n = [...items];
                        n[i] = { ...r, icon: v };
                        onChangeProps({ items: n });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Icon" />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {WHY_MEET_US_ICON_OPTIONS.map(({ value, label, Icon }) => (
                          <SelectItem key={value} value={value}>
                            <span className="flex items-center gap-2">
                              <Icon className="h-3.5 w-3.5" />
                              {label}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <LandingImageField
                      compact
                      label="Custom icon image"
                      value={str(r.icon_url)}
                      onChange={(url) => {
                        const n = [...items];
                        n[i] = { ...r, icon_url: url };
                        onChangeProps({ items: n });
                      }}
                      workspaceId={workspaceId}
                      landingPageId={landingPageId}
                    />
                  </>
                ) : null}
                <BasicTextEditor minRows={2}
                  placeholder="Title"
                  value={str(r.title)}
                  onChange={(next) => {
                    const n = [...items];
                    n[i] = { ...r, title: next };
                    onChangeProps({ items: n });
                  }}
                />
                {!titleOnlyItems ? (
                <BasicTextEditor
                  minRows={2}
                  placeholder="Description"
                  value={str(r.body)}
                  onChange={(next) => { const n = [...items]; n[i] = { ...r, body: next }; onChangeProps({ items: n }); }}
                />
                ) : null}
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full border-dashed"
            onClick={() =>
              onChangeProps({
                items: [
                  ...items,
                  showStats
                    ? { stat: "", title: "", body: "" }
                    : titleOnlyItems
                      ? showAudienceRow
                        ? { icon: "target", icon_url: "", title: "" }
                        : { title: "" }
                      : { icon: "target", icon_url: "", title: "", body: "" },
                ],
              })
            }
          >
            <Plus className="mr-1 h-4 w-4" />
            Add highlight
          </Button>
        </FieldGroup>
        {showExperiencePanels ? (
          <FieldGroup title="Booth activities">
            {activities.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Activity {i + 1}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-zinc-400 hover:text-red-600"
                      onClick={() => onChangeProps({ activities: activities.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <Input
                    placeholder="Time · e.g. 10:00 AM"
                    value={str(r.time)}
                    onChange={(e) => {
                      const n = [...activities];
                      n[i] = { ...r, time: e.target.value };
                      onChangeProps({ activities: n });
                    }}
                  />
                  <BasicTextEditor minRows={2}
                    placeholder="Activity name"
                    value={str(r.title)}
                    onChange={(next) => {
                      const n = [...activities];
                      n[i] = { ...r, title: next };
                      onChangeProps({ activities: n });
                    }}
                  />
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full border-dashed"
              onClick={() => onChangeProps({ activities: [...activities, { time: "", title: "" }] })}
            >
              <Plus className="mr-1 h-4 w-4" />
              Add activity
            </Button>
          </FieldGroup>
        ) : null}
      </>
    );
  }

  if (t === "team") {
    const members = Array.isArray(p.members) ? [...p.members] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const commitMembers = (next) => onChangeProps({ members: next, members_custom: true });
    return (
      <>
        <FieldGroup title="Section header">
          <Label className="text-xs text-zinc-500">Title</Label>
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <Label className="text-xs text-zinc-500">Subtitle</Label>
          <BasicTextEditor minRows={2}
            value={str(p.subtitle)}
            onChange={(next) => onChangeProps({ subtitle: next })}
            placeholder="Optional supporting line"
          />
        </FieldGroup>
        <FieldGroup title="Members">
          {members.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    {layoutId === "featured_plus_grid" && i === 0 ? "Featured" : `Member ${i + 1}`}
                  </span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => commitMembers(members.filter((_, j) => j !== i))}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <BasicTextEditor minRows={2} placeholder="Name" value={str(r.name)} onChange={(next) => { const n = [...members]; n[i] = { ...r, name: next }; commitMembers(n); }} />
                <BasicTextEditor minRows={2} placeholder="Role" value={str(r.role)} onChange={(next) => { const n = [...members]; n[i] = { ...r, role: next }; commitMembers(n); }} />
                <LandingImageField compact label="Photo" value={str(r.photo_url)} onChange={(url) => { const n = [...members]; n[i] = { ...r, photo_url: url, photo_custom: true }; commitMembers(n); }} workspaceId={workspaceId} landingPageId={landingPageId} />
                <Input placeholder="LinkedIn URL" value={str(r.linkedin_url)} onChange={(e) => { const n = [...members]; n[i] = { ...r, linkedin_url: e.target.value }; commitMembers(n); }} />
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => commitMembers([...members, { name: "", role: "", photo_url: "", linkedin_url: "" }])}>
            <Plus className="mr-1 h-4 w-4" />
            Add member
          </Button>
        </FieldGroup>
      </>
    );
  }

  if (t === "speakers") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const isProfile = layoutId === "speaker_profile" || layoutId === "trainer_profile";
    const isFeatured = layoutId === "featured_keynote";
    return (
      <>
        <FieldGroup title="Section header">
          <Label className="text-xs text-zinc-500">Title</Label>
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <Label className="text-xs text-zinc-500">Subtitle</Label>
          <BasicTextEditor minRows={2}
            value={str(p.subtitle)}
            onChange={(next) => onChangeProps({ subtitle: next })}
            placeholder="Optional supporting line"
          />
        </FieldGroup>
        {isProfile ? (
          <FieldGroup title="Panel style">
            <Input value={str(p.panelTint)} onChange={(e) => onChangeProps({ panelTint: e.target.value })} placeholder="#F4F4F5" />
          </FieldGroup>
        ) : null}
        <FieldGroup title={isProfile ? "Speaker profile" : "Speakers"}>
          {(isProfile ? items.slice(0, 1) : items).map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/50 p-3.5">
                {!isProfile ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                      {isFeatured && i === 0 ? "Keynote" : `Speaker ${i + 1}`}
                    </span>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null}
                <BasicTextEditor minRows={2} placeholder="Name" value={str(r.name)} onChange={(next) => { const n = [...items]; n[i] = { ...r, name: next }; onChangeProps({ items: n }); }} />
                <BasicTextEditor minRows={2} placeholder="Title / role" value={str(r.title)} onChange={(next) => { const n = [...items]; n[i] = { ...r, title: next }; onChangeProps({ items: n }); }} />
                <BasicTextEditor minRows={2} placeholder="Company" value={str(r.company)} onChange={(next) => { const n = [...items]; n[i] = { ...r, company: next }; onChangeProps({ items: n }); }} />
                <BasicTextEditor
                    minRows={3}
                    placeholder="Talk line / bio"
                    value={str(r.bio)}
                    onChange={(next) => { const n = [...items]; n[i] = { ...r, bio: next }; onChangeProps({ items: n }); }}
                  />
                <LandingImageField compact label="Photo" value={str(r.photo_url)} onChange={(url) => { const n = [...items]; n[i] = { ...r, photo_url: url }; onChangeProps({ items: n }); }} workspaceId={workspaceId} landingPageId={landingPageId} />
                <Input placeholder="LinkedIn URL" value={str(r.linkedin_url)} onChange={(e) => { const n = [...items]; n[i] = { ...r, linkedin_url: e.target.value }; onChangeProps({ items: n }); }} />
                <Input placeholder="X / Twitter URL" value={str(r.twitter_url)} onChange={(e) => { const n = [...items]; n[i] = { ...r, twitter_url: e.target.value }; onChangeProps({ items: n }); }} />
              </div>
            );
          })}
          {!isProfile ? (
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ items: [...items, { name: "", title: "", company: "", photo_url: "", bio: "", linkedin_url: "", twitter_url: "" }] })}>
            <Plus className="mr-1 h-4 w-4" />
            Add speaker
          </Button>
          ) : items.length === 0 ? (
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ items: [{ name: "", title: "", company: "", photo_url: "", bio: "", linkedin_url: "", twitter_url: "" }] })}>
            <Plus className="mr-1 h-4 w-4" />
            Add speaker
          </Button>
          ) : null}
        </FieldGroup>
      </>
    );
  }

  if (t === "meeting_booking") {
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <BasicTextEditor minRows={2} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} />
        </FieldGroup>
        {!hidden("embedUrl") ? (
          <FieldGroup title="Scheduler embed">
            <Input value={str(p.embedUrl)} onChange={(e) => onChangeProps({ embedUrl: e.target.value })} placeholder="Calendly or other embed URL" />
          </FieldGroup>
        ) : null}
        {!hidden("submitLabel") ? (
          <FieldGroup title="Submit button">
            <Input value={str(p.submitLabel)} onChange={(e) => onChangeProps({ submitLabel: e.target.value })} placeholder="Schedule Meeting" />
          </FieldGroup>
        ) : null}
        {!hidden("panelTint") ? (
          <FieldGroup title="Panel style">
            <Input value={str(p.panelTint)} onChange={(e) => onChangeProps({ panelTint: e.target.value })} placeholder="#F0F7FF" />
          </FieldGroup>
        ) : null}
        {!hidden("ctaLabel") && !hidden("ctaUrl") ? (
          <FieldGroup title="CTA button">
            <Input value={str(p.ctaLabel)} onChange={(e) => onChangeProps({ ctaLabel: e.target.value })} placeholder="Button label" />
            <Input value={str(p.ctaUrl)} onChange={(e) => onChangeProps({ ctaUrl: e.target.value })} placeholder="https://…" />
          </FieldGroup>
        ) : null}
        {!hidden("form_id") ? (
          <FieldGroup title="Form">
            <FormSelect value={p.form_id} publishedForms={publishedForms} onChange={(id) => onChangeProps({ form_id: id })} />
          </FieldGroup>
        ) : null}
      </>
    );
  }

  if (t === "booth") {
    const checklist = Array.isArray(p.checklist) ? [...p.checklist] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const mapEmbedField = (
      <>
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
      </>
    );
    return (
      <>
        <FieldGroup title="Copy">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <Label className="text-xs text-zinc-500">Subtitle</Label>
          <BasicTextEditor minRows={2}
            value={str(p.subtitle)}
            onChange={(next) => onChangeProps({ subtitle: next })}
            placeholder="Optional supporting line"
          />
          <Input value={str(p.boothNumber)} onChange={(e) => onChangeProps({ boothNumber: e.target.value })} placeholder="Booth number" />
          <Input value={str(p.hall)} onChange={(e) => onChangeProps({ hall: e.target.value })} placeholder="Hall" />
          <BasicTextEditor minRows={3} value={str(p.directions)} onChange={(next) => onChangeProps({ directions: next })} placeholder="Directions" />
        </FieldGroup>
        {layoutId === "checklist_cards" ? null : layoutId === "map_hero" ? (
        <FieldGroup title="Map">
          {mapEmbedField}
        </FieldGroup>
        ) : layoutId !== "floor_plan_image" ? (
        <FieldGroup title="Map & floor plan">
          {mapEmbedField}
          <LandingImageField label="Floor plan image" value={str(p.floor_plan_url)} onChange={(url) => onChangeProps({ floor_plan_url: url })} workspaceId={workspaceId} landingPageId={landingPageId} />
        </FieldGroup>
        ) : (
        <FieldGroup title="Map & floor plan">
          <LandingImageField label="Floor plan image" value={str(p.floor_plan_url)} onChange={(url) => onChangeProps({ floor_plan_url: url })} workspaceId={workspaceId} landingPageId={landingPageId} />
        </FieldGroup>
        )}
        <FieldGroup title="Wayfinding">
          {checklist.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">Item {i + 1}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ checklist: checklist.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <BasicTextEditor minRows={2} placeholder="Label" value={str(r.label)} onChange={(next) => { const n = [...checklist]; n[i] = { ...r, label: next }; onChangeProps({ checklist: n }); }} />
                <BasicTextEditor minRows={2} placeholder="Value" value={str(r.value)} onChange={(next) => { const n = [...checklist]; n[i] = { ...r, value: next }; onChangeProps({ checklist: n }); }} />
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ checklist: [...checklist, { label: "", value: "" }] })}>
            <Plus className="mr-1 h-4 w-4" />
            Add wayfinding item
          </Button>
        </FieldGroup>
      </>
    );
  }

  if (t === "schedule") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const isDemoSlots = layoutId === "demo_slot_cards";
    const isAgendaOverview = layoutId === "agenda_overview";
    const isAgendaHighlightsSplit = layoutId === "agenda_highlights_split";
    const isDayTabs = layoutId === "day_tabs";
    const isAgendaWithDays = isAgendaOverview || isAgendaHighlightsSplit || isDayTabs;
    const highlights = Array.isArray(p.highlights) ? [...p.highlights] : [];
    const agendaDays = normalizeAgendaDays(p);
    const storedDays = Array.isArray(p.days) ? [...p.days] : agendaDays.map((d) => ({ ...d }));
    return (
      <>
        <FieldGroup title="Section title">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <Label className="text-xs text-zinc-500">Subtitle</Label>
          <BasicTextEditor minRows={2}
            value={str(p.subtitle)}
            onChange={(next) => onChangeProps({ subtitle: next })}
            placeholder="Optional supporting line"
          />
          {isAgendaHighlightsSplit ? (
            <>
              <Label className="text-xs text-zinc-500">Highlights column title</Label>
              <BasicTextEditor minRows={2} value={str(p.highlightsTitle)} onChange={(next) => onChangeProps({ highlightsTitle: next })} placeholder="Special highlights" />
              <LandingImageField
                label="Agenda side image"
                value={str(p.sideImageUrl)}
                onChange={(url) => onChangeProps({ sideImageUrl: url })}
                workspaceId={workspaceId}
                landingPageId={landingPageId}
              />
            </>
          ) : null}
          {isDemoSlots ? (
            <>
              <Label className="text-xs text-zinc-500">Footer link label</Label>
              <Input value={str(p.footerCtaLabel)} onChange={(e) => onChangeProps({ footerCtaLabel: e.target.value })} placeholder="View full demo agenda" />
              <Label className="text-xs text-zinc-500">Footer link anchor</Label>
              <Input value={str(p.footerCtaAnchor)} onChange={(e) => onChangeProps({ footerCtaAnchor: e.target.value })} placeholder="schedule" />
            </>
          ) : null}
        </FieldGroup>
        {isAgendaWithDays ? (
          <FieldGroup title="Agenda days">
            {storedDays.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Day tab {i + 1}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-zinc-400 hover:text-red-600"
                      disabled={storedDays.length <= 1}
                      onClick={() => onChangeProps({ days: storedDays.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <BasicTextEditor minRows={2}
                    placeholder="Tab label"
                    value={str(r.label)}
                    onChange={(next) => {
                      const n = [...storedDays];
                      n[i] = { ...r, label: next };
                      onChangeProps({ days: n });
                    }}
                  />
                  <Input
                    placeholder="Day key (used to match sessions)"
                    value={str(r.key)}
                    onChange={(e) => {
                      const n = [...storedDays];
                      n[i] = { ...r, key: e.target.value };
                      onChangeProps({ days: n });
                    }}
                  />
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full border-dashed"
              onClick={() =>
                onChangeProps({
                  days: [
                    ...storedDays,
                    { key: String(storedDays.length + 1), label: `Day ${storedDays.length + 1}` },
                  ],
                })
              }
            >
              <Plus className="mr-1 h-4 w-4" />
              Add day tab
            </Button>
          </FieldGroup>
        ) : null}
        <FieldGroup title={isDemoSlots ? "Demo slots" : "Sessions"}>
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">{isDemoSlots ? `Slot ${i + 1}` : `Session ${i + 1}`}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <Input placeholder="Time" value={str(r.time)} onChange={(e) => { const n = [...items]; n[i] = { ...r, time: e.target.value }; onChangeProps({ items: n }); }} />
                <BasicTextEditor minRows={2} placeholder="Title" value={str(r.title)} onChange={(next) => { const n = [...items]; n[i] = { ...r, title: next }; onChangeProps({ items: n }); }} />
                {isDemoSlots ? (
                  <>
                    <Input placeholder="Button label" value={str(r.ctaLabel)} onChange={(e) => { const n = [...items]; n[i] = { ...r, ctaLabel: e.target.value }; onChangeProps({ items: n }); }} />
                    <Input placeholder="Button anchor" value={str(r.ctaAnchor)} onChange={(e) => { const n = [...items]; n[i] = { ...r, ctaAnchor: e.target.value }; onChangeProps({ items: n }); }} />
                  </>
                ) : isAgendaOverview || isAgendaHighlightsSplit ? (
                  <>
                    <BasicTextEditor minRows={2} placeholder="Description" value={str(r.description)} onChange={(next) => { const n = [...items]; n[i] = { ...r, description: next }; onChangeProps({ items: n }); }} />
                  </>
                ) : (
                  <>
                    <BasicTextEditor minRows={2} placeholder="Speaker" value={str(r.speaker)} onChange={(next) => { const n = [...items]; n[i] = { ...r, speaker: next }; onChangeProps({ items: n }); }} />
                    <BasicTextEditor minRows={2} placeholder="Location" value={str(r.location)} onChange={(next) => { const n = [...items]; n[i] = { ...r, location: next }; onChangeProps({ items: n }); }} />
                  </>
                )}
                {isAgendaWithDays ? (
                  <>
                    <Label className="text-xs text-zinc-500">Agenda day</Label>
                    <Select
                      value={str(r.day) || agendaDays[0]?.key || "1"}
                      onValueChange={(v) => {
                        const n = [...items];
                        n[i] = { ...r, day: v };
                        onChangeProps({ items: n });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select day" />
                      </SelectTrigger>
                      <SelectContent>
                        {agendaDays.map((d) => (
                          <SelectItem key={d.key} value={d.key}>
                            {d.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                ) : null}
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full border-dashed"
            onClick={() =>
              onChangeProps({
                items: [
                  ...items,
                  isDemoSlots
                    ? { time: "", title: "", ctaLabel: "Reserve", ctaAnchor: "schedule" }
                    : isAgendaOverview || isAgendaHighlightsSplit
                      ? { time: "", title: "", description: "", day: agendaDays[0]?.key || "1" }
                      : isDayTabs
                        ? { time: "", title: "", speaker: "", location: "", day: agendaDays[0]?.key || "1" }
                        : { time: "", title: "", speaker: "", location: "" },
                ],
              })
            }
          >
            <Plus className="mr-1 h-4 w-4" />
            {isDemoSlots ? "Add slot" : "Add session"}
          </Button>
        </FieldGroup>
        {isAgendaHighlightsSplit ? (
          <FieldGroup title="Special highlights">
            {highlights.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Highlight {i + 1}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ highlights: highlights.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <Select value={str(r.icon) || "zap"} onValueChange={(v) => { const n = [...highlights]; n[i] = { ...r, icon: v }; onChangeProps({ highlights: n }); }}>
                    <SelectTrigger><SelectValue placeholder="Icon" /></SelectTrigger>
                    <SelectContent>
                      {WHY_MEET_US_ICON_OPTIONS.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <BasicTextEditor minRows={2} placeholder="Title" value={str(r.title)} onChange={(next) => { const n = [...highlights]; n[i] = { ...r, title: next }; onChangeProps({ highlights: n }); }} />
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ highlights: [...highlights, { icon: "zap", title: "" }] })}>
              <Plus className="mr-1 h-4 w-4" />
              Add highlight
            </Button>
          </FieldGroup>
        ) : null}
      </>
    );
  }

  if (t === "tickets" || t === "exhibitors") {
    const isTickets = t === "tickets";
    const stats = Array.isArray(p.stats) ? [...p.stats] : [];
    const layoutId = resolveLayoutId(section.type, p);
    return (
      <>
        <div className="rounded-lg border border-orange-200 bg-orange-50/60 p-3 text-[11px] leading-relaxed text-orange-900">
          {isTickets
            ? "Prices, names and availability come from the event's Tickets tab. Put perks on separate lines in a ticket's description to show them as a checklist."
            : "Packages, prices and what's included come from the event's Exhibitors tab. Set a package's tier to platinum, gold, silver or bronze for a metallic card."}
        </div>
        <FieldGroup title="Header">
          <Input value={str(p.eyebrow)} onChange={(e) => onChangeProps({ eyebrow: e.target.value })} placeholder="Eyebrow (leave empty to hide)" />
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} placeholder="Title" />
          <BasicTextEditor minRows={2} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} placeholder="Subtitle" />
        </FieldGroup>
        <FieldGroup title="Spotlight">
          <Label className="text-xs text-zinc-500">Highlighted {isTickets ? "ticket" : "package"}</Label>
          <Select value={str(p.highlight) || "auto"} onValueChange={(v) => onChangeProps({ highlight: v })}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Middle option</SelectItem>
              <SelectItem value="first">First</SelectItem>
              <SelectItem value="last">Last</SelectItem>
              <SelectItem value="none">None</SelectItem>
            </SelectContent>
          </Select>
          <Input value={str(p.highlightLabel)} onChange={(e) => onChangeProps({ highlightLabel: e.target.value })} placeholder={isTickets ? "Most popular" : "Best value"} />
        </FieldGroup>
        <FieldGroup title="Button">
          <Input value={str(p.ctaLabel)} onChange={(e) => onChangeProps({ ctaLabel: e.target.value })} placeholder={isTickets ? "Get tickets" : "Book this booth"} />
        </FieldGroup>
        {isTickets ? (
          <FieldGroup title="Details">
            <label className="flex items-center gap-2 text-xs text-zinc-600">
              <input type="checkbox" checked={p.showRemaining !== false} onChange={(e) => onChangeProps({ showRemaining: e.target.checked })} />
              Show &ldquo;Only N left&rdquo; when stock is low
            </label>
            <label className="flex items-center gap-2 text-xs text-zinc-600">
              <input type="checkbox" checked={p.showTrustRow !== false} onChange={(e) => onChangeProps({ showTrustRow: e.target.checked })} />
              Show secure checkout row
            </label>
            <Input value={str(p.footnote)} onChange={(e) => onChangeProps({ footnote: e.target.value })} placeholder="Footnote, e.g. Prices include GST" />
          </FieldGroup>
        ) : (
          <FieldGroup title={layoutId === "exhibit_pitch" ? "Audience stats" : "Highlights"}>
            {stats.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="flex items-center gap-2">
                  <Input className="h-8 w-24 text-xs" value={str(r.value)} placeholder="2,500+" onChange={(e) => { const n = [...stats]; n[i] = { ...r, value: e.target.value }; onChangeProps({ stats: n }); }} />
                  <Input className="h-8 flex-1 text-xs" value={str(r.label)} placeholder="attendees" onChange={(e) => { const n = [...stats]; n[i] = { ...r, label: e.target.value }; onChangeProps({ stats: n }); }} />
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ stats: stats.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })}
            {stats.length < 4 ? (
              <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ stats: [...stats, { value: "", label: "" }] })}>
                <Plus className="mr-1 h-4 w-4" />
                Add stat
              </Button>
            ) : null}
          </FieldGroup>
        )}
      </>
    );
  }

  if (t === "giveaways") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const isRules = layoutId === "rules_plus_cta";
    const isCountdown = layoutId === "countdown_banner";
    const isQr = layoutId === "prize_qr_split";
    const showPrizeImages = layoutId === "prize_showcase" || isQr || layoutId === "prize_gallery";
    const itemLabel = isRules ? "Rule" : "Prize";
    return (
      <>
        <FieldGroup title="Header">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          <BasicTextEditor minRows={2} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} />
        </FieldGroup>
        {isCountdown ? (
          <FieldGroup title="Drawing">
            <Label className="text-xs text-zinc-500">Ends at</Label>
            <Input
              type="datetime-local"
              value={toDatetimeLocalValue(p.endsAt)}
              onChange={(e) => onChangeProps({ endsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })}
            />
          </FieldGroup>
        ) : null}
        {isQr ? (
          <FieldGroup title="QR panel">
            <BasicTextEditor minRows={2} value={str(p.qrCaption)} onChange={(next) => onChangeProps({ qrCaption: next })} placeholder="Scan at the booth to participate" />
          </FieldGroup>
        ) : null}
        <FieldGroup title={isRules ? "How to enter" : "Prizes"}>
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">{itemLabel} {i + 1}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <BasicTextEditor minRows={2} placeholder={isRules ? "Step" : "Name"} value={str(r.name)} onChange={(next) => { const n = [...items]; n[i] = { ...r, name: next }; onChangeProps({ items: n }); }} />
                <BasicTextEditor minRows={2} placeholder={isRules ? "Details" : "Description"} value={str(r.description)} onChange={(next) => { const n = [...items]; n[i] = { ...r, description: next }; onChangeProps({ items: n }); }} />
                {showPrizeImages ? (
                  <>
                    <LandingImageField compact label="Prize image" value={str(r.image_url)} onChange={(url) => { const n = [...items]; n[i] = { ...r, image_url: url }; onChangeProps({ items: n }); }} workspaceId={workspaceId} landingPageId={landingPageId} />
                    <BasicTextEditor minRows={2} placeholder="Winner badge label" value={str(r.winner_label)} onChange={(next) => { const n = [...items]; n[i] = { ...r, winner_label: next }; onChangeProps({ items: n }); }} />
                  </>
                ) : null}
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ items: [...items, showPrizeImages ? { name: "", description: "", image_url: "", winner_label: "" } : { name: "", description: "" }] })}>
            <Plus className="mr-1 h-4 w-4" />
            Add {isRules ? "rule" : "prize"}
          </Button>
        </FieldGroup>
        <FieldGroup title="CTA">
          <Input value={str(p.ctaLabel)} onChange={(e) => onChangeProps({ ctaLabel: e.target.value })} placeholder="Button label" />
          <AnchorTargetSelect label="Scroll to section" value={str(p.ctaAnchor)} sections={sections} excludeId={section.id} onChange={(anchorId) => onChangeProps({ ctaAnchor: anchorId })} />
        </FieldGroup>
      </>
    );
  }

  if (t === "resources") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const isPastHighlights = layoutId === "past_highlights";
    const isRecognitionPastSplit = layoutId === "recognition_past_split";
    const isMeetupHighlights = layoutId === "meetup_highlights";
    const isDeliverables = layoutId === "deliverables_grid";
    const isFeatured = layoutId === "featured_resource";
    const isRecapStats = isPastHighlights || isRecognitionPastSplit || isMeetupHighlights;
    const awards = Array.isArray(p.awards) ? [...p.awards] : [];
    const galleryImages = Array.isArray(p.galleryImages) ? [...p.galleryImages] : [];
    return (
      <>
        <FieldGroup title="Header">
          <BasicTextEditor minRows={2} value={str(p.title)} onChange={(next) => onChangeProps({ title: next })} />
          {isRecapStats ? null : (
            <BasicTextEditor minRows={2} value={str(p.subtitle)} onChange={(next) => onChangeProps({ subtitle: next })} />
          )}
          {isRecognitionPastSplit ? (
            <>
              <Label className="text-xs text-zinc-500">Awards column title</Label>
              <BasicTextEditor minRows={2} value={str(p.awardsTitle)} onChange={(next) => onChangeProps({ awardsTitle: next })} placeholder="Awards & recognition" />
              <Label className="text-xs text-zinc-500">Highlights label</Label>
              <BasicTextEditor minRows={2} value={str(p.videoLabel)} onChange={(next) => onChangeProps({ videoLabel: next })} placeholder="2026 highlights" />
              <LandingImageField
                label="Fallback video thumbnail"
                value={str(p.sideImageUrl)}
                onChange={(url) => onChangeProps({ sideImageUrl: url })}
                workspaceId={workspaceId}
                landingPageId={landingPageId}
              />
            </>
          ) : null}
          {isPastHighlights ? (
            <>
              <Label className="text-xs text-zinc-500">Video label</Label>
              <BasicTextEditor minRows={2} value={str(p.videoLabel)} onChange={(next) => onChangeProps({ videoLabel: next })} placeholder="2026 highlights" />
              <LandingImageField
                label="Video thumbnail"
                value={str(p.sideImageUrl)}
                onChange={(url) => onChangeProps({ sideImageUrl: url })}
                workspaceId={workspaceId}
                landingPageId={landingPageId}
              />
            </>
          ) : null}
        </FieldGroup>
        {isRecognitionPastSplit ? (
          <FieldGroup title="Awards">
            {awards.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Award {i + 1}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ awards: awards.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <Select value={str(r.icon) || "award"} onValueChange={(v) => { const n = [...awards]; n[i] = { ...r, icon: v }; onChangeProps({ awards: n }); }}>
                    <SelectTrigger><SelectValue placeholder="Icon" /></SelectTrigger>
                    <SelectContent>
                      {WHY_MEET_US_ICON_OPTIONS.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <BasicTextEditor minRows={2} placeholder="Label" value={str(r.title)} onChange={(next) => { const n = [...awards]; n[i] = { ...r, title: next }; onChangeProps({ awards: n }); }} />
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ awards: [...awards, { icon: "award", title: "" }] })}>
              <Plus className="mr-1 h-4 w-4" />
              Add award
            </Button>
          </FieldGroup>
        ) : null}
        {isRecognitionPastSplit || isMeetupHighlights ? (
          <FieldGroup title="Gallery thumbnails">
            {galleryImages.map((url, i) => (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">Photo {i + 1}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ galleryImages: galleryImages.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <LandingImageField compact label="Image" value={str(url)} onChange={(next) => { const n = [...galleryImages]; n[i] = next; onChangeProps({ galleryImages: n }); }} workspaceId={workspaceId} landingPageId={landingPageId} />
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ galleryImages: [...galleryImages, ""] })}>
              <Plus className="mr-1 h-4 w-4" />
              Add gallery photo
            </Button>
          </FieldGroup>
        ) : null}
        <FieldGroup title={isRecapStats ? "Highlight stats" : isDeliverables ? "Takeaways" : "Downloads"}>
          {items.map((row, i) => {
            const r = typeof row === "object" && row ? row : {};
            return (
              <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-500">
                    {isRecapStats ? `Stat ${i + 1}` : isDeliverables ? `Takeaway ${i + 1}` : isFeatured && i === 0 ? "Featured" : `Resource ${i + 1}`}
                  </span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {isRecapStats ? (
                  <>
                    <Input placeholder="Stat value" value={str(r.stat)} onChange={(e) => { const n = [...items]; n[i] = { ...r, stat: e.target.value }; onChangeProps({ items: n }); }} />
                    <BasicTextEditor minRows={2} placeholder="Label" value={str(r.title)} onChange={(next) => { const n = [...items]; n[i] = { ...r, title: next }; onChangeProps({ items: n }); }} />
                  </>
                ) : (
                  <>
                    {isDeliverables ? (
                      <Select value={str(r.icon) || "layers"} onValueChange={(v) => { const n = [...items]; n[i] = { ...r, icon: v }; onChangeProps({ items: n }); }}>
                        <SelectTrigger><SelectValue placeholder="Icon" /></SelectTrigger>
                        <SelectContent>
                          {WHY_MEET_US_ICON_OPTIONS.map(({ value, label }) => (
                            <SelectItem key={value} value={value}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : null}
                    <BasicTextEditor minRows={2} placeholder="Title" value={str(r.title)} onChange={(next) => { const n = [...items]; n[i] = { ...r, title: next }; onChangeProps({ items: n }); }} />
                    <BasicTextEditor minRows={2} placeholder="Description" value={str(r.description)} onChange={(next) => { const n = [...items]; n[i] = { ...r, description: next }; onChangeProps({ items: n }); }} />
                    {isDeliverables ? null : (
                      <Input placeholder="Download URL" value={str(r.url)} onChange={(e) => { const n = [...items]; n[i] = { ...r, url: e.target.value }; onChangeProps({ items: n }); }} />
                    )}
                  </>
                )}
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full border-dashed"
            onClick={() =>
              onChangeProps({
                items: [
                  ...items,
                  isRecapStats
                    ? { stat: "", title: "" }
                    : isDeliverables
                      ? { icon: "layers", title: "", description: "" }
                      : { title: "", description: "", url: "" },
                ],
              })
            }
          >
            <Plus className="mr-1 h-4 w-4" />
            {isRecapStats ? "Add stat" : isDeliverables ? "Add takeaway" : "Add resource"}
          </Button>
        </FieldGroup>
        {isFeatured ? (
          <FieldGroup title="Featured CTA">
            <Input value={str(p.ctaLabel)} onChange={(e) => onChangeProps({ ctaLabel: e.target.value })} placeholder="Download" />
          </FieldGroup>
        ) : null}
        {isPastHighlights || isMeetupHighlights ? (
          <FieldGroup title="Footer link">
            <Input value={str(p.footerCtaLabel)} onChange={(e) => onChangeProps({ footerCtaLabel: e.target.value })} placeholder="View photo gallery" />
            <AnchorTargetSelect label="Scroll to section" value={str(p.footerCtaAnchor)} sections={sections} excludeId={section.id} onChange={(anchorId) => onChangeProps({ footerCtaAnchor: anchorId })} />
          </FieldGroup>
        ) : null}
      </>
    );
  }

  if (t === "metrics_footer") {
    const items = Array.isArray(p.items) ? [...p.items] : [];
    const layoutId = resolveLayoutId(section.type, p);
    const iconOptions = ["building", "trending", "users", "zap", "target"];
    const isQr = layoutId === "qr_footer";
    const isSite = layoutId === "site_footer_bar";
    const isLegacyFooter = isQr || isSite;
    return (
      <>
        {isLegacyFooter ? null : (
          <FieldGroup title="Copy">
            <BasicTextEditor minRows={2}
              value={str(p.title)}
              onChange={(next) => onChangeProps({ title: next })}
              placeholder="Proof in the numbers"
            />
            <BasicTextEditor
              minRows={2}
              value={str(p.subtitle)}
              onChange={(next) => onChangeProps({ subtitle: next })}
              placeholder="What this community has already delivered."
            />
          </FieldGroup>
        )}
        {isQr ? (
          <>
            <FieldGroup title="Footer copy">
              <BasicTextEditor minRows={3} value={str(p.message)} onChange={(next) => onChangeProps({ message: next })} placeholder="Scan QR or use the links above to connect with us!" />
            </FieldGroup>
            <FieldGroup title="QR code">
              <LandingImageField
                label="QR image"
                value={str(p.qrImageUrl)}
                onChange={(url) => onChangeProps({ qrImageUrl: url })}
                workspaceId={workspaceId}
                landingPageId={landingPageId}
              />
            </FieldGroup>
          </>
        ) : null}
        {isSite ? (
          <>
            <FieldGroup title="Footer copy">
              <BasicTextEditor minRows={2} value={str(p.logoText)} onChange={(next) => onChangeProps({ logoText: next })} placeholder="SaaSBOOMi" />
              <BasicTextEditor minRows={2} value={str(p.copyright)} onChange={(next) => onChangeProps({ copyright: next })} placeholder="© 2027 SaaSBOOMi. All rights reserved." />
            </FieldGroup>
            <FieldGroup title="Social links">
              {(Array.isArray(p.socialLinks) ? p.socialLinks : []).map((row, i) => {
                const socialLinks = Array.isArray(p.socialLinks) ? [...p.socialLinks] : [];
                const r = typeof row === "object" && row ? row : {};
                return (
                  <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-zinc-500">Link {i + 1}</span>
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ socialLinks: socialLinks.filter((_, j) => j !== i) })}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <Input placeholder="linkedin" value={str(r.platform)} onChange={(e) => { const n = [...socialLinks]; n[i] = { ...r, platform: e.target.value }; onChangeProps({ socialLinks: n }); }} />
                    <Input placeholder="https://..." value={str(r.url)} onChange={(e) => { const n = [...socialLinks]; n[i] = { ...r, url: e.target.value }; onChangeProps({ socialLinks: n }); }} />
                  </div>
                );
              })}
              <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ socialLinks: [...(Array.isArray(p.socialLinks) ? p.socialLinks : []), { platform: "", url: "" }] })}>
                <Plus className="mr-1 h-4 w-4" />
                Add social link
              </Button>
            </FieldGroup>
          </>
        ) : null}
        {isQr || isSite ? null : (
          <FieldGroup title="Metrics">
            {items.map((row, i) => {
              const r = typeof row === "object" && row ? row : {};
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-500">Metric {i + 1}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-red-600" onClick={() => onChangeProps({ items: items.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {layoutId === "number_row" ? null : (
                    <Select value={str(r.icon) || "building"} onValueChange={(v) => { const n = [...items]; n[i] = { ...r, icon: v }; onChangeProps({ items: n }); }}>
                      <SelectTrigger>
                        <SelectValue placeholder="Icon" />
                      </SelectTrigger>
                      <SelectContent>
                        {iconOptions.map((icon) => (
                          <SelectItem key={icon} value={icon}>
                            {icon}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <BasicTextEditor minRows={2} placeholder="Value" value={str(r.value)} onChange={(next) => { const n = [...items]; n[i] = { ...r, value: next }; onChangeProps({ items: n }); }} />
                  <BasicTextEditor minRows={2} placeholder="Label" value={str(r.label)} onChange={(next) => { const n = [...items]; n[i] = { ...r, label: next }; onChangeProps({ items: n }); }} />
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" className="w-full border-dashed" onClick={() => onChangeProps({ items: [...items, { icon: "building", value: "", label: "" }] })}>
              <Plus className="mr-1 h-4 w-4" />
              Add metric
            </Button>
          </FieldGroup>
        )}
      </>
    );
  }

  return null;
}

export const PROFESSIONAL_BLOCK_TYPES = [
  "cta_banner",
  "faq",
  "book_demo",
  "contact",
  "trusted_by",
  "testimonials",
  "why_meet_us",
  "team",
  "speakers",
  "meeting_booking",
  "booth",
  "schedule",
  "giveaways",
  "tickets",
  "exhibitors",
  "resources",
  "metrics_footer",
] as const;
