// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Sparkles, Trash2 } from "lucide-react";
import toast from "react-hot-toast";

import SocialCardRenderer from "@/components/social-cards/SocialCardRenderer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EventTabEmptyState } from "@/components/events/event-tab-ui";
import { exportSocialCardPng } from "@/lib/exportSocialCardPng";
import { isComposition } from "@/lib/social-cards/composition-types";
import type { Composition } from "@/lib/social-cards/composition-types";
import { countLeafComponents, patchCompositionNode } from "@/lib/social-cards/composition-utils";
import {
  EXPORT_SIZES,
  type SocialCardContent,
  type SocialCardExportSize,
  type SocialCardRecord,
} from "@/lib/social-cards/types";
import {
  deleteSocialCard,
  fetchSocialCardAiStatus,
  generateSocialCard,
  listEventSocialCards,
  pollSocialCardStatus,
  refineSocialCard,
  updateSocialCard,
} from "@/lib/socialCardsService";
import { cn } from "@/lib/utils";

type EventSocialCardsSectionProps = {
  workspaceId: string;
  eventId: string;
  event: any;
  permissions?: {
    canView?: boolean;
    canCreate?: boolean;
    canEdit?: boolean;
    canDelete?: boolean;
  };
};

function eventContextFromEvent(event: any) {
  const loc = [event?.venue_name, event?.city, event?.state, event?.country].filter(Boolean).join(", ");
  const dates =
    event?.start_date && event?.end_date && event.start_date !== event.end_date
      ? `${event.start_date} – ${event.end_date}`
      : event?.start_date || "";
  const speakers: { name?: string; title?: string; photo_url?: string }[] = [];
  const stats: { label?: string; value?: string }[] = [];
  const sections = event?.landing_document?.sections;
  if (Array.isArray(sections)) {
    for (const sec of sections) {
      const props = sec?.props || {};
      if (sec?.type === "speakers") {
        const items = props.speakers || props.items || [];
        if (Array.isArray(items)) {
          for (const s of items) {
            if (s?.name) {
              speakers.push({
                name: s.name,
                title: s.title || s.role || "",
                photo_url: s.photo_url || s.image || "",
              });
            }
          }
        }
      }
      if (sec?.type === "stats") {
        const items = props.items || props.stats || [];
        if (Array.isArray(items)) {
          for (const row of items) {
            if (row?.label || row?.value) {
              stats.push({ label: row.label || "", value: row.value || "" });
            }
          }
        }
      }
    }
  }
  const themeAccent = event?.landing_document?.theme?.accent_hex || "";
  const seo = event?.landing_document?.seo || {};
  let heroImage = "";
  if (Array.isArray(sections)) {
    for (const sec of sections) {
      if (sec?.type === "hero") {
        heroImage = sec?.props?.backgroundImageUrl || sec?.props?.background_image || "";
        break;
      }
    }
  }
  return {
    name: event?.name || "",
    description: event?.description || "",
    dates,
    location: loc,
    city: event?.city || "",
    venue: event?.venue_name || "",
    cover_image: event?.cover_image || "",
    hero_image: heroImage,
    og_image: seo?.og_image_url || "",
    speakers,
    stats,
    theme_accent: themeAccent,
  };
}

function looksLikeSecret(text: string): boolean {
  const t = text.trim();
  if (/^(OPENAI|ANTHROPIC|API|SECRET|PASSWORD|TOKEN|KEY)[_\s=]/i.test(t)) return true;
  if (/sk-[a-zA-Z0-9_-]{20,}/.test(t)) return true;
  if (/^sk-ant-[a-zA-Z0-9_-]{20,}/.test(t)) return true;
  return false;
}

export default function EventSocialCardsSection({
  workspaceId,
  eventId,
  event,
  permissions,
}: EventSocialCardsSectionProps) {
  const canCreateCard = !permissions || permissions.canCreate;
  const canEditCard = !permissions || permissions.canEdit;
  const canDeleteCard = !permissions || permissions.canDelete;
  const previewRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);
  const [aiStatus, setAiStatus] = useState<any>(null);
  const [items, setItems] = useState<SocialCardRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [refinePrompt, setRefinePrompt] = useState("");
  const [provider, setProvider] = useState<string>("");
  const [exportSize, setExportSize] = useState<SocialCardExportSize>("1080x1080");
  const [active, setActive] = useState<SocialCardRecord | null>(null);
  const [content, setContent] = useState<SocialCardContent>({ headline: "" });
  const [composition, setComposition] = useState<Composition | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [generating, setGenerating] = useState(false);
  const [refining, setRefining] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [imageProgress, setImageProgress] = useState<{ ready: number; total: number } | null>(
    null,
  );

  const eventCtx = useMemo(() => eventContextFromEvent(event), [event]);

  const compositionDebug = useMemo(() => {
    if (!isComposition(composition)) return null;
    const leaves = countLeafComponents(composition.tree);
    return { leaves, status: active?.status || "ready" };
  }, [composition, active?.status]);

  const applyCard = (card: SocialCardRecord) => {
    setActive(card);
    setContent(card.content || { headline: "" });
    setComposition(isComposition(card.composition) ? card.composition : null);
    setExportSize(card.export_size || "1080x1080");
    setEditingNodeId(null);
    setEditingText("");
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [status, cards] = await Promise.all([
        fetchSocialCardAiStatus(workspaceId).catch(() => null),
        listEventSocialCards(workspaceId, eventId),
      ]);
      setAiStatus(status);
      setItems(cards);
    } catch {
      toast.error("Failed to load social cards");
    }
    setLoading(false);
  }, [workspaceId, eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (aiStatus?.default_provider && !provider) {
      setProvider(aiStatus.default_provider);
    }
  }, [aiStatus, provider]);

  const onContentChange = (key: string, value: string) => {
    setContent((prev) => ({ ...prev, [key]: value }));
  };

  const waitForImages = async (card: SocialCardRecord) => {
    if (card.status !== "generating_images") return card;
    setImageProgress({ ready: 0, total: 1 });
    try {
      const ready = await pollSocialCardStatus(workspaceId, eventId, card.id, {
        onProgress: (ready, total) => setImageProgress({ ready, total }),
      });
      setImageProgress(null);
      return ready;
    } catch (e: any) {
      setImageProgress(null);
      throw e;
    }
  };

  const onGenerate = async () => {
    if (!prompt.trim()) {
      toast.error("Describe the card you need");
      return;
    }
    if (looksLikeSecret(prompt)) {
      toast.error("That looks like an API key — describe the card you want instead");
      return;
    }
    if (!aiStatus?.available) {
      toast.error("AI is not configured");
      return;
    }
    setGenerating(true);
    try {
      let card = await generateSocialCard(workspaceId, eventId, {
        prompt: prompt.trim(),
        provider: provider || undefined,
        export_size: exportSize,
      });
      if (card.status === "generating_images") {
        toast.loading("Generating images…", { id: "sc-images" });
        card = await waitForImages(card);
        toast.dismiss("sc-images");
      }
      applyCard(card);
      setItems((prev) => [card, ...prev]);
      toast.success("Social card generated");
    } catch (e: any) {
      toast.error(e?.message || "Generation failed");
    }
    setGenerating(false);
  };

  const onRefine = async () => {
    if (!active || !refinePrompt.trim()) return;
    setRefining(true);
    try {
      let card = await refineSocialCard(workspaceId, eventId, active.id, {
        prompt: refinePrompt.trim(),
        provider: provider || undefined,
      });
      if (card.status === "generating_images") {
        toast.loading("Generating images…", { id: "sc-images" });
        card = await waitForImages(card);
        toast.dismiss("sc-images");
      }
      applyCard(card);
      setItems((prev) => prev.map((x) => (x.id === card.id ? card : x)));
      setRefinePrompt("");
      toast.success("Card updated");
    } catch (e: any) {
      toast.error(e?.message || "Refine failed");
    }
    setRefining(false);
  };

  const onSave = async () => {
    if (!active) return;
    try {
      const card = await updateSocialCard(workspaceId, eventId, active.id, {
        content,
        composition: composition || undefined,
        export_size: exportSize,
      });
      applyCard(card);
      setItems((prev) => prev.map((x) => (x.id === card.id ? card : x)));
      toast.success("Saved");
    } catch {
      toast.error("Save failed");
    }
  };

  const onExport = async () => {
    if (!exportRef.current || !active) return;
    setExporting(true);
    try {
      await onSave();
      const node = exportRef.current.querySelector(
        "[data-social-card-export]",
      ) as HTMLElement;
      if (!node) throw new Error("Preview not ready");
      const slug = (event?.name || "event").replace(/\s+/g, "-").slice(0, 40);
      await exportSocialCardPng(
        node,
        `${slug}-social-card.png`,
        exportSize,
        active.variant || "dark",
      );
      toast.success("Downloaded PNG");
    } catch (err) {
      console.error("[social-card export]", err);
      toast.error(err instanceof Error ? err.message : "Export failed");
    }
    setExporting(false);
  };

  const onDelete = async (id: string) => {
    try {
      await deleteSocialCard(workspaceId, eventId, id);
      setItems((prev) => prev.filter((x) => x.id !== id));
      if (active?.id === id) {
        setActive(null);
        setContent({ headline: "" });
        setComposition(null);
      }
      toast.success("Deleted");
    } catch {
      toast.error("Delete failed");
    }
  };

  const onNodeEdit = (nodeId: string, props: Record<string, unknown>) => {
    const text = String(props.text ?? props.label ?? "");
    setEditingNodeId(nodeId);
    setEditingText(text);
  };

  const applyNodeEdit = () => {
    if (!composition || !editingNodeId) return;
    const updates: Record<string, unknown> =
      editingNodeId.includes("cta") ? { label: editingText } : { text: editingText };
    setComposition(patchCompositionNode(composition, editingNodeId, updates));
    setEditingNodeId(null);
  };

  const previewScale = 0.36;

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Social cards</h2>
          <p className="text-sm text-gray-500">AI-generated promo graphics for social media</p>
        </div>
        {aiStatus && !aiStatus.available ? (
          <span className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">
            Add OPENAI_API_KEY or ANTHROPIC_API_KEY to enable AI
          </span>
        ) : null}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
        <div>
          <Label>Describe the card</Label>
          <Textarea
            className="mt-1.5 min-h-[80px]"
            placeholder="e.g. Early bird reminder — 3 days left, drive registrations"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[140px]">
            <Label className="text-xs">AI provider</Label>
            <Select value={provider || "openai"} onValueChange={setProvider}>
              <SelectTrigger className="mt-1 h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {aiStatus?.openai ? <SelectItem value="openai">OpenAI</SelectItem> : null}
                {aiStatus?.anthropic ? <SelectItem value="anthropic">Claude</SelectItem> : null}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-[160px]">
            <Label className="text-xs">Export size</Label>
            <Select value={exportSize} onValueChange={(v) => setExportSize(v as SocialCardExportSize)}>
              <SelectTrigger className="mt-1 h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPORT_SIZES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            {canCreateCard ? (
            <Button onClick={() => void onGenerate()} disabled={generating || !aiStatus?.available}>
              <Sparkles className="mr-1.5 h-4 w-4" />
              {generating ? "Generating…" : "Generate"}
            </Button>
            ) : null}
          </div>
        </div>
      </div>

      {active ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="rounded-xl border border-gray-200 bg-zinc-100 p-4">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500">
              Preview — click text to edit
            </p>
            <p className="mb-3 text-[11px] text-gray-400">
              {isComposition(composition) ? (
                <span className="font-mono text-indigo-600">
                  Composition v1 · {compositionDebug?.leaves ?? 0} components ·{" "}
                  {imageProgress
                    ? `generating images ${imageProgress.ready}/${imageProgress.total}`
                    : compositionDebug?.status}
                </span>
              ) : (
                <span className="text-amber-600">
                  Missing composition — click Generate to create a new card
                </span>
              )}
            </p>
            <div
              ref={previewRef}
              className="flex justify-center overflow-auto rounded-lg p-4"
              style={{
                background:
                  "repeating-conic-gradient(#e4e4e7 0% 25%, #f4f4f5 0% 50%) 50% / 16px 16px",
              }}
            >
              <div data-social-card-root>
                <SocialCardRenderer
                  templateId={active.template_id}
                  variant={active.variant}
                  content={content}
                  branding={active.branding || {}}
                  event={eventCtx}
                  composition={composition}
                  exportSize={exportSize}
                  editable
                  onContentChange={onContentChange}
                  onNodeEdit={onNodeEdit}
                  scale={previewScale}
                />
              </div>
            </div>
            {editingNodeId && canEditCard ? (
              <div className="mt-3 flex gap-2">
                <Input
                  className="h-9 text-sm"
                  value={editingText}
                  onChange={(e) => setEditingText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && applyNodeEdit()}
                />
                <Button size="sm" variant="outline" onClick={applyNodeEdit}>
                  Apply
                </Button>
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {canEditCard ? (
              <Button variant="outline" size="sm" onClick={() => void onSave()}>
                Save
              </Button>
              ) : null}
              <Button size="sm" onClick={() => void onExport()} disabled={exporting}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                {exporting ? "Exporting…" : "Download PNG"}
              </Button>
            </div>
            {canEditCard ? (
            <div className="mt-4 flex gap-2">
              <Input
                className="h-9 text-sm"
                placeholder="Refine: shorter headline, more urgent…"
                value={refinePrompt}
                onChange={(e) => setRefinePrompt(e.target.value)}
              />
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={refining || !refinePrompt.trim()}
                onClick={() => void onRefine()}
              >
                {refining ? "…" : "Refine"}
              </Button>
            </div>
            ) : null}
          </div>

          {/* Full-size off-screen render for PNG export */}
          {active ? (
            <div
              ref={exportRef}
              className="pointer-events-none fixed top-0 -z-[9999]"
              style={{ left: "-10000px" }}
              aria-hidden
            >
              <div data-social-card-root>
                <SocialCardRenderer
                  templateId={active.template_id}
                  variant={active.variant}
                  content={content}
                  branding={active.branding || {}}
                  event={eventCtx}
                  composition={composition}
                  exportSize={exportSize}
                  editable={false}
                  scale={1}
                />
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Saved</p>
            {items.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => applyCard(card)}
                className={cn(
                  "flex w-full items-start justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                  active?.id === card.id
                    ? "border-indigo-200 bg-indigo-50"
                    : "border-gray-100 bg-white hover:bg-gray-50",
                )}
              >
                <span className="line-clamp-2 min-w-0 flex-1 text-gray-800">
                  {card.prompt || card.content?.headline || "Social card"}
                </span>
                {canDeleteCard ? (
                <button
                  type="button"
                  className="shrink-0 text-gray-400 hover:text-red-600"
                  onClick={(e) => {
                    e.stopPropagation();
                    void onDelete(card.id);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : !loading ? (
        <EventTabEmptyState
          title="No social cards yet"
          description="Describe the promo you need and AI will create a branded card."
        />
      ) : null}
    </div>
  );
}
