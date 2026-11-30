import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mutate as mutateSWR } from "swr";
import {
  ArrowLeft,
  BarChart3,
  Check,
  ClipboardList,
  Crown,
  LayoutTemplate,
  Link2,
  Loader2,
  Minus,
  Plus,
  QrCode,
  Redo2,
  Share,
  Undo2,
  User,
} from "lucide-react";
import toast from "react-hot-toast";
import { showSaveError } from "@/components/business-cards/SaveErrorNotice";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import dynamic from "next/dynamic";
import TemplateThumbnail, {
  sampleFormForTemplate,
} from "@/components/business-cards/TemplateThumbnail";
import {
  brandSampleCard,
  persistableCardLogo,
  type CardBrandSegment,
} from "@/lib/cardBrandLogo";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import useSWR from "swr";
import { useRouter } from "next/router";
import {
  DEFAULT_COLORS,
  TEMPLATE_DEFAULT_COLORS,
  fieldCaption,
  type CardColors,
} from "@/components/business-cards/color-palettes";
import { accentToCardColors } from "@/components/business-cards/SimpleThemeTab";
import {
  INDIVIDUAL_BUSINESS_CARD_TEMPLATES,
  resolveBusinessCardTemplate,
} from "@/components/business-cards/templates-config";
import type { BusinessCard, LeadCaptureConfig } from "@/components/business-cards/types";
import { IndividualCardContentPanel } from "@/components/individual/IndividualCardContentPanel";
import { IndividualCardLeadPanel } from "@/components/individual/IndividualCardLeadPanel";
import {
  IndividualCardQrPanel,
  IndividualCardShareDialog,
  IndividualCardSharePanel,
  IndividualCardStatsPanel,
} from "@/components/individual/IndividualCardUtilityPanels";
import { ColorPicker } from "@/components/forms/ColorPicker";
import { LeadCaptureCardOverlay } from "@/components/business-cards/PublicLeadCaptureDialog";
import LeadCaptureFormFields from "@/components/business-cards/LeadCaptureFormFields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  leadFormEnabled,
  socialLinksWithCaption,
} from "@/components/business-cards/individualCardActions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  individualCardTemplateMeta,
} from "@/lib/individualBusinessCardCatalog";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { downloadVCardFile } from "@/lib/downloadVCard";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import apiClient from "@/lib/apiClient";

type EditorNav = "templates" | "content" | "leads" | "qr" | "share" | "stats";

const EDITOR_NAVS: readonly EditorNav[] = ["templates", "content", "leads", "qr", "share", "stats"];

function isEditorNav(value: unknown): value is EditorNav {
  return typeof value === "string" && (EDITOR_NAVS as readonly string[]).includes(value);
}

const THEME_SWATCHES = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#a3a36a",
  "#22c55e",
  "#2dd4bf",
  "#3b82f6",
  "#2563eb",
  "#7c3aed",
  "#ec4899",
  "#1f2937",
  "#9ca3af",
];

const BACKGROUND_SWATCHES = [
  "#110a06",
  "#111111",
  "#1f2937",
  "#1e3a8a",
  "#14532d",
  "#7f1d1d",
  "#ffffff",
  "#f6f1e8",
  "#f8fafc",
  "#fef3c7",
  "#fce7f3",
  "#e0f2fe",
];

const WAVE_PRESETS = [
  { id: "lilac", name: "Lilac", start: "#B5A8FE", end: "#FFBEE7" },
  { id: "sky", name: "Sky", start: "#93C5FD", end: "#DBEAFE" },
  { id: "mint", name: "Mint", start: "#6EE7B7", end: "#D1FAE5" },
  { id: "peach", name: "Peach", start: "#FDBA74", end: "#FECACA" },
  { id: "rose", name: "Rose", start: "#F9A8D4", end: "#FCE7F3" },
  { id: "slate", name: "Slate", start: "#94A3B8", end: "#E2E8F0" },
];

const NAV_ITEMS: { id: EditorNav; label: string; icon: typeof User }[] = [
  { id: "templates", label: "Templates", icon: LayoutTemplate },
  { id: "content", label: "Content", icon: User },
  { id: "leads", label: "Lead form", icon: ClipboardList },
  { id: "qr", label: "QR", icon: QrCode },
  { id: "share", label: "Share", icon: Link2 },
  { id: "stats", label: "Stats", icon: BarChart3 },
];

export type CardProfileSeed = {
  full_name?: string;
  designation?: string;
  company_name?: string;
  work_email?: string;
  phone_country_code?: string;
  phone_number?: string;
  bio?: string;
  avatar_url?: string;
};

function cardFromProfile(seed?: CardProfileSeed | null): BusinessCard {
  const base = emptyCard();
  if (!seed) return base;
  const avatar = (seed.avatar_url || "").trim();
  return {
    ...base,
    full_name: seed.full_name?.trim() || "",
    designation: seed.designation?.trim() || "",
    company_name: seed.company_name?.trim() || "",
    work_email: seed.work_email?.trim() || "",
    phone_country_code: seed.phone_country_code || base.phone_country_code,
    phone_number: seed.phone_number?.trim() || "",
    bio: seed.bio?.trim() || "",
    ...(avatar
      ? { avatar_url: avatar, card_avatar_url: avatar }
      : {}),
  };
}

// Fabric is browser-only and heavy, so the designer loads when opened.
const CardDesignDialog = dynamic(() => import("@/components/business-cards/designer/CardDesignDialog"), { ssr: false });

function applyLayout(card: BusinessCard, layoutId: string): BusinessCard {
  const previous = (card.colors || {}) as CardColors & { _banner_url?: string };
  const colors = {
    ...(TEMPLATE_DEFAULT_COLORS[layoutId] || card.colors || DEFAULT_COLORS),
  } as CardColors & { _banner_url?: string };
  if (previous._banner_url) colors._banner_url = previous._banner_url;
  return {
    ...card,
    layout_id: layoutId,
    colors,
    // A custom design belongs to the template it was made from.
    design: {},
  };
}

/** Sample copy for a layout, written into the form so it can be edited and saved. */
function filledFromSample(
  current: BusinessCard,
  layoutId: string,
  segment: CardBrandSegment,
): BusinessCard {
  // Sample copy mentions our brand, not the template's fictional company.
  const sample = brandSampleCard(sampleFormForTemplate(layoutId), segment);
  const avatar = (sample.card_avatar_url || sample.avatar_url || "").trim();
  return {
    ...applyLayout(current, layoutId),
    full_name: sample.full_name || "",
    designation: sample.designation || "",
    // Left empty so the card shows the Pana brand until the member adds their own.
    company_name: "",
    card_title: sample.card_title || "",
    location: sample.location || "",
    bio: sample.bio || "",
    work_email: sample.work_email || "",
    phone_country_code: sample.phone_country_code || "+1",
    phone_number: sample.phone_number || "",
    website: sample.website || "",
    address: sample.address || "",
    social_links: sample.social_links || [],
    avatar_url: avatar,
    card_avatar_url: avatar,
    company_logo: "",
  };
}

/** The member's own fields, keeping the layout they picked. */
function withUserContent(current: BusinessCard, user: BusinessCard): BusinessCard {
  return {
    ...current,
    full_name: user.full_name || "",
    designation: user.designation || "",
    company_name: user.company_name || "",
    card_title: user.card_title || "",
    location: user.location || "",
    bio: user.bio || "",
    work_email: user.work_email || "",
    phone_country_code: user.phone_country_code || "+1",
    phone_number: user.phone_number || "",
    website: user.website || "",
    address: user.address || "",
    social_links: user.social_links || [],
    avatar_url: user.avatar_url || "",
    card_avatar_url: user.card_avatar_url || "",
    company_logo: user.company_logo || "",
  };
}

function emptyCard(): BusinessCard {
  return {
    full_name: "",
    designation: "",
    company_name: "",
    phone_country_code: "+1",
    phone_number: "",
    work_email: "",
    website: "",
    address: "",
    bio: "",
    social_links: [],
    layout_id: "template-15",
    colors: TEMPLATE_DEFAULT_COLORS["template-15"] || DEFAULT_COLORS,
  };
}

const MIN_ZOOM = 50;
const MAX_ZOOM = 180;

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value)));
}

function cloneCard(card: BusinessCard): BusinessCard {
  return JSON.parse(JSON.stringify(card)) as BusinessCard;
}

function persistableMediaUrl(value?: string | null) {
  const raw = (value || "").trim();
  if (!raw) return "";
  const withoutQuery = raw.split("?")[0];
  return withoutQuery.length > 500 ? "" : withoutQuery;
}

function sanitizeSocialLinks(links: BusinessCard["social_links"] | undefined) {
  if (!Array.isArray(links)) return [];
  return links
    .filter((row) => row && typeof row === "object" && row.type)
    .map((row) => ({
      type: String(row.type),
      url: String(row.url || "").trim(),
      ...(row.label ? { label: String(row.label) } : {}),
      ...(row.label && row.show_label ? { show_label: true } : {}),
    }));
}

function normalizeWebsite(value: string) {
  const trimmed = (value || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function IndividualBusinessCardEditor({
  workspaceId,
  currentUserId,
  currentUserEmail,
  profileSeed = null,
  card,
  initialLayoutId,
  createNew = false,
  onBack,
  onSaved,
}: {
  workspaceId: string;
  currentUserId: string | null;
  currentUserEmail?: string | null;
  /** Signed-in profile used to fill a new card. Template samples are not used. */
  profileSeed?: CardProfileSeed | null;
  card: BusinessCard | null;
  initialLayoutId?: string | null;
  /** A new card session always inserts. It must not update a card opened earlier. */
  createNew?: boolean;
  onBack: () => void;
  onSaved: (saved?: BusinessCard) => Promise<void> | void;
}) {
  const { data: me } = useSWR("user-profile", null);
  const brandSegment: CardBrandSegment = me ? getPlanSegmentFromMe(me) : "team";
  const publicOrigin = usePublicSiteOrigin();
  const router = useRouter();
  const [nav, setNavState] = useState<EditorNav>("content");
  // Keep the open panel in the URL (?panel=stats) so a refresh reopens it.
  const queryPanel = router.query.panel;
  useEffect(() => {
    if (router.isReady && isEditorNav(queryPanel)) setNavState(queryPanel);
  }, [router.isReady, queryPanel]);
  const setNav = useCallback(
    (next: EditorNav) => {
      setNavState(next);
      const query = { ...router.query };
      if (next === "content") delete query.panel;
      else query.panel = next;
      void router.replace({ pathname: router.pathname, query }, undefined, {
        shallow: true,
        scroll: false,
      });
    },
    [router],
  );
  const [previewSource, setPreviewSource] = useState<"fill" | "user">("user");
  const [savingDefault, setSavingDefault] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [frameHeight, setFrameHeight] = useState(0);
  const previewFrameRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [showQr, setShowQr] = useState(true);
  const [leadPreviewOpen, setLeadPreviewOpen] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [canvasNode, setCanvasNode] = useState<HTMLElement | null>(null);
  const zoomRef = useRef(100);
  const formRef = useRef<BusinessCard | null>(null);
  const showQrRef = useRef(true);
  const skipHistoryRef = useRef(false);
  const historyRef = useRef<{ past: string[]; future: string[] }>({
    past: [],
    future: [],
  });
  const historyTimerRef = useRef<number | null>(null);
  const pendingSnapshotRef = useRef<string | null>(null);
  const gestureZoomRef = useRef(100);
  const persistedIdRef = useRef<string | null>(
    createNew || !card?.id ? null : String(card.id),
  );
  const [form, setForm] = useState<BusinessCard>(() => {
    const base =
      createNew || !card ? cardFromProfile(profileSeed) : { ...emptyCard(), ...card };
    const layoutId = initialLayoutId || base.layout_id || "template-15";
    if (createNew || !card) return applyLayout(base, layoutId);
    return {
      ...base,
      layout_id: layoutId,
      colors:
        (initialLayoutId && TEMPLATE_DEFAULT_COLORS[initialLayoutId]) ||
        base.colors ||
        TEMPLATE_DEFAULT_COLORS[layoutId] ||
        DEFAULT_COLORS,
    };
  });
  formRef.current = form;
  const userDataRef = useRef<BusinessCard | null>(null);
  if (!userDataRef.current) userDataRef.current = cloneCard(form);
  showQrRef.current = showQr;
  zoomRef.current = zoom;

  const [designerOpen, setDesignerOpen] = useState(false);
  const layout = resolveBusinessCardTemplate(form.layout_id || "template-15");
  const meta = individualCardTemplateMeta(layout.id);
  const previewWidth = layout.orientation === "landscape" ? 600 : 380;
  const colors = (form.colors || DEFAULT_COLORS) as CardColors;
  const leadCapture: LeadCaptureConfig = useMemo(
    () => ({
      ...(form.lead_capture || {}),
      ...(form.lead_capture_config || {}),
    }),
    [form.lead_capture, form.lead_capture_config],
  );
  const previewForm = useMemo(
    () => ({ ...form, lead_capture: leadCapture }),
    [form, leadCapture],
  );
  // BusinessCardPreview fills in the product's default logo when none is uploaded.
  const canvasForm = previewForm;
  const title = form.full_name?.trim() || "Business card";
  const shareUrl = getEffectiveShareUrl({
    cardId: form.id,
    publicSlug: form.public_slug,
    workspaceId,
    publicOrigin,
  });

  const swapTemplates = INDIVIDUAL_BUSINESS_CARD_TEMPLATES;

  const syncHistoryButtons = useCallback(() => {
    setCanUndo(historyRef.current.past.length > 0);
    setCanRedo(historyRef.current.future.length > 0);
  }, []);

  const pushHistory = useCallback(
    (immediate = false) => {
      if (skipHistoryRef.current) return;
      const snapshot = JSON.stringify({
        form: formRef.current,
        showQr: showQrRef.current,
      });
      if (!pendingSnapshotRef.current) {
        pendingSnapshotRef.current = snapshot;
      }
      const flush = () => {
        const pending = pendingSnapshotRef.current;
        pendingSnapshotRef.current = null;
        historyTimerRef.current = null;
        if (!pending) return;
        const last = historyRef.current.past[historyRef.current.past.length - 1];
        if (last === pending) return;
        historyRef.current.past.push(pending);
        if (historyRef.current.past.length > 60) {
          historyRef.current.past.shift();
        }
        historyRef.current.future = [];
        syncHistoryButtons();
      };
      if (historyTimerRef.current) {
        window.clearTimeout(historyTimerRef.current);
        historyTimerRef.current = null;
      }
      if (immediate) {
        flush();
        return;
      }
      historyTimerRef.current = window.setTimeout(flush, 400);
    },
    [syncHistoryButtons],
  );

  function patchForm(patch: Partial<BusinessCard>, immediate = false) {
    pushHistory(immediate);
    setForm((current) => ({ ...current, ...patch }));
  }

  function patchColors(patch: Partial<CardColors>) {
    pushHistory(true);
    setForm((current) => ({
      ...current,
      colors: { ...(current.colors || DEFAULT_COLORS), ...patch },
    }));
  }

  async function setAsDefault() {
    if (!workspaceId || !form.id || form.is_default || savingDefault) return;
    setSavingDefault(true);
    try {
      await apiClient.updateWorkspaceBusinessCardDetail(workspaceId, form.id, {
        is_default: true,
      });
      setForm((current) => ({ ...current, is_default: true }));
      await mutateSWR(["individual-business-card", workspaceId]);
      toast.success("This is your default card.");
    } catch {
      toast.error("Couldn't set the default card.");
    } finally {
      setSavingDefault(false);
    }
  }

  function chooseDataSource(next: "fill" | "user") {
    if (next === previewSource) return;
    pushHistory(true);
    if (next === "fill") {
      userDataRef.current = cloneCard(formRef.current || form);
      setForm((current) => filledFromSample(current, current.layout_id || layout.id, brandSegment));
    } else if (userDataRef.current) {
      const saved = userDataRef.current;
      setForm((current) => withUserContent(current, saved));
    }
    setPreviewSource(next);
  }

  /** The card a template would produce if picked now (same rule as selectTemplate). */
  function cardForTemplate(current: BusinessCard, layoutId: string): BusinessCard {
    return previewSource === "fill"
      ? filledFromSample(current, layoutId, brandSegment)
      : applyLayout(current, layoutId);
  }

  function selectTemplate(layoutId: string) {
    pushHistory(true);
    setForm((current) => cardForTemplate(current, layoutId));
  }

  /** Thumbnail props matching what the canvas will show once this template is picked. */
  function templatePreview(layoutId: string) {
    const next = cardForTemplate(form, layoutId);
    return {
      form: {
        ...next,
        lead_capture: { ...(next.lead_capture || {}), ...(next.lead_capture_config || {}) },
      },
      colors: (next.colors || DEFAULT_COLORS) as CardColors,
      bannerImageUrl: next.banner_image_url || undefined,
      contentAlignment: next.content_alignment,
      hideQr: !showQr,
    };
  }

  function toggleQr(next: boolean) {
    pushHistory(true);
    setShowQr(next);
  }

  function applySnapshot(raw: string) {
    const parsed = JSON.parse(raw) as { form: BusinessCard; showQr: boolean };
    skipHistoryRef.current = true;
    setForm(cloneCard(parsed.form));
    setShowQr(Boolean(parsed.showQr));
    skipHistoryRef.current = false;
  }

  function undo() {
    if (historyTimerRef.current) {
      window.clearTimeout(historyTimerRef.current);
      historyTimerRef.current = null;
    }
    if (pendingSnapshotRef.current) {
      pushHistory(true);
    }
    const past = historyRef.current.past;
    if (!past.length) return;
    const current = JSON.stringify({
      form: formRef.current,
      showQr: showQrRef.current,
    });
    const prev = past.pop();
    if (!prev) return;
    historyRef.current.future.push(current);
    applySnapshot(prev);
    syncHistoryButtons();
  }

  function redo() {
    const future = historyRef.current.future;
    if (!future.length) return;
    const current = JSON.stringify({
      form: formRef.current,
      showQr: showQrRef.current,
    });
    const next = future.pop();
    if (!next) return;
    historyRef.current.past.push(current);
    applySnapshot(next);
    syncHistoryButtons();
  }

  useEffect(() => {
    const frame = previewFrameRef.current;
    if (!frame) return;
    const measure = () => setFrameHeight(frame.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [form.layout_id, showQr, leadPreviewOpen]);

  useEffect(() => {
    const canvas = canvasNode;
    if (!canvas) return;

    const onWheel = (event: WheelEvent) => {
      // The design editor handles its own scrolling and zoom.
      if ((event.target as HTMLElement)?.closest?.("[data-designer]")) return;
      const scroller = canvas.querySelector("[data-card-scroller]");
      const canScroll =
        scroller instanceof HTMLElement &&
        scroller.scrollHeight > scroller.clientHeight + 1;
      const pinch = event.ctrlKey || event.metaKey;
      if (canScroll && !pinch) return;
      event.preventDefault();
      const intensity = pinch ? 0.4 : 0.12;
      setZoom(clampZoom(zoomRef.current - event.deltaY * intensity));
    };

    const onGestureStart = (event: Event) => {
      if ((event.target as HTMLElement)?.closest?.("[data-designer]")) return;
      event.preventDefault();
      gestureZoomRef.current = zoomRef.current;
    };
    const onGestureChange = (event: Event) => {
      if ((event.target as HTMLElement)?.closest?.("[data-designer]")) return;
      event.preventDefault();
      const scale = Number((event as Event & { scale?: number }).scale || 1);
      setZoom(clampZoom(gestureZoomRef.current * scale));
    };

    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("gesturestart", onGestureStart as EventListener);
    canvas.addEventListener("gesturechange", onGestureChange as EventListener);
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("gesturestart", onGestureStart as EventListener);
      canvas.removeEventListener("gesturechange", onGestureChange as EventListener);
    };
  }, [canvasNode]);

  const undoRef = useRef(undo);
  const redoRef = useRef(redo);
  undoRef.current = undo;
  redoRef.current = redo;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (!meta) return;
      const key = event.key.toLowerCase();
      if (key === "z" && event.shiftKey) {
        event.preventDefault();
        redoRef.current();
        return;
      }
      if (key === "z") {
        event.preventDefault();
        undoRef.current();
        return;
      }
      if (key === "y") {
        event.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function save() {
    if (saving) return;
    const fullName = (form.full_name || "").trim();
    if (!fullName) {
      toast.error("Enter a name for your card.");
      setNav("content");
      return;
    }
    setSaving(true);
    const website = normalizeWebsite(form.website || "");
    const workEmail =
      (form.work_email || "").trim() || (currentUserEmail || "").trim();
    const colors = { ...(form.colors || {}) };
    const bannerUrl = persistableMediaUrl(form.banner_image_url);
    if (bannerUrl && !bannerUrl.startsWith("blob:") && !bannerUrl.startsWith("data:")) {
      colors._banner_url = bannerUrl;
    } else if (!(form.banner_image_url || "").trim()) {
      delete colors._banner_url;
    }
    const payload = {
      layout_id: form.layout_id,
      colors,
      full_name: fullName,
      designation: form.designation || "",
      company_name: form.company_name || "",
      work_email: workEmail,
      phone_number: (form.phone_number || "").slice(0, 20),
      phone_country_code: form.phone_country_code || "+1",
      website: website || null,
      address: form.address || "",
      bio: form.bio || "",
      card_title: form.card_title || "",
      location: form.location || "",
      social_links: sanitizeSocialLinks(form.social_links),
      card_avatar_url: persistableMediaUrl(form.card_avatar_url),
      company_logo: persistableCardLogo(persistableMediaUrl(form.company_logo)),
      lead_capture_config: form.lead_capture_config || {},
      qr_design: form.qr_design || {},
      design: form.design || {},
    };
    try {
      const existingId = persistedIdRef.current;
      const updated = existingId
        ? ((await apiClient.updateWorkspaceBusinessCardDetail(
            workspaceId,
            existingId,
            payload,
          )) as BusinessCard)
        : ((await apiClient.saveOwnBusinessCard(
            { ...payload, workspace_id: workspaceId },
            false,
          )) as BusinessCard);
      if (updated?.id) persistedIdRef.current = String(updated.id);
      setForm((current) => {
        const next = { ...current, ...updated };
        const savedBanner = String(colors._banner_url || "").trim();
        if (savedBanner) {
          next.colors = { ...(next.colors || {}), _banner_url: savedBanner };
          next.banner_image_url = savedBanner;
        }
        userDataRef.current = cloneCard(next);
        return next;
      });
      toast.success(existingId ? "Card saved" : "Card created");
      await onSaved(updated);
    } catch (err: unknown) {
      showSaveError(err, {
        onRetry: () => void save(),
        onFix: (field) => (field === "design" ? setDesignerOpen(true) : setNav("content")),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col bg-white">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={onBack}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-gray-900">
                {title}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={!canUndo}
                    onClick={undo}
                    aria-label="Undo"
                  >
                    <Undo2 className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Undo</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={!canRedo}
                    onClick={redo}
                    aria-label="Redo"
                  >
                    <Redo2 className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Redo</TooltipContent>
              </Tooltip>
            </div>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-gray-950 text-white hover:bg-gray-800"
              disabled={!form.id || !shareUrl}
              onClick={() => setShareOpen(true)}
            >
              <Share className="h-4 w-4" />
              Share card
            </Button>
            {form.id && shareUrl ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                window.open(shareUrl, "_blank", "noopener,noreferrer")
              }
            >
              Preview
            </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled>
                Preview
              </Button>
            )}
            <Button type="button" size="sm" onClick={save} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </Button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <nav className="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-gray-200 py-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = nav === item.id;
              return (
                <Tooltip key={item.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setNav(item.id)}
                      className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-lg",
                        isActive
                          ? "bg-gray-100 text-gray-900"
                          : "text-gray-500 hover:bg-gray-50 hover:text-gray-900",
                      )}
                      aria-label={item.label}
                    >
                      <Icon className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </nav>

          <aside
            className={cn(
              "flex shrink-0 flex-col overflow-y-auto border-r border-gray-200 p-4",
              // The designer brings its own layer and property panels.
              designerOpen && "hidden",
              nav === "templates" ? "w-[400px]" : "w-[340px]",
            )}
          >
            {nav === "templates" ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Templates
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 border-gray-200 bg-white text-xs text-gray-900 hover:bg-gray-50"
                    disabled={!form.id || form.is_default || savingDefault}
                    onClick={() => void setAsDefault()}
                  >
                    {form.is_default ? "Default card" : "Set as default"}
                  </Button>
                </div>
                <Select
                  value={previewSource}
                  onValueChange={(value) => chooseDataSource(value as "fill" | "user")}
                >
                  <SelectTrigger className="h-10 border-gray-200 bg-white text-gray-900">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fill">Fill data</SelectItem>
                    <SelectItem value="user">User data</SelectItem>
                  </SelectContent>
                </Select>
                <div className="grid grid-cols-2 gap-x-4 gap-y-5">
                  {swapTemplates.map((template) => {
                    const itemMeta = individualCardTemplateMeta(template.id);
                    const selected = form.layout_id === template.id;
                    return (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => selectTemplate(template.id)}
                        className={cn(
                          "flex w-full min-w-0 flex-col items-stretch overflow-hidden rounded-2xl border bg-white text-center",
                          selected
                            ? "border-gray-900 ring-2 ring-gray-900/10"
                            : "border-gray-200 hover:border-gray-300",
                        )}
                      >
                        <TemplateThumbnail
                          template={template}
                          size="listing"
                          className="w-full rounded-none"
                          preview={templatePreview(template.id)}
                        />
                        <p className="line-clamp-2 w-full px-2 py-2 text-xs font-medium leading-snug text-gray-900">
                          {itemMeta.label}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {nav === "content" ? (
              <IndividualCardContentPanel
                workspaceId={workspaceId}
                form={form}
                layoutId={form.layout_id}
                patchForm={patchForm}
              />
            ) : null}

            {nav === "leads" ? (
              <IndividualCardLeadPanel
                workspaceId={workspaceId}
                form={form}
                patchForm={patchForm}
              />
            ) : null}

            {nav === "qr" ? (
              <IndividualCardQrPanel
                form={form}
                colors={colors}
                shareUrl={shareUrl}
                workspaceId={workspaceId}
                patchForm={patchForm}
              />
            ) : null}

            {nav === "share" ? (
              <IndividualCardSharePanel
                form={form}
                shareUrl={shareUrl}
                enabled={Boolean(form.id && shareUrl)}
              />
            ) : null}

            {nav === "stats" ? (
              <IndividualCardStatsPanel
                workspaceId={workspaceId}
                currentUserId={currentUserId}
                cardId={form.id ? String(form.id) : null}
                insightHref={workspacePath(
                  workspaceId,
                  // Team workspaces can't open the individual /insight page (redirects to dashboard).
                  brandSegment === "individual" ? "/insight" : "/insights",
                )}
              />
            ) : null}
          </aside>

          <section
            ref={setCanvasNode}
            className="relative flex min-w-0 flex-1 flex-col overflow-hidden overscroll-none bg-gray-50 bg-[radial-gradient(#d1d5db_1px,transparent_1px)] bg-[size:16px_16px]"
          >
            {designerOpen ? (
              <CardDesignDialog
                inline
                layoutId={form.layout_id || "template-15"}
                design={form.design as never}
                form={previewForm}
                qrValue={shareUrl || ""}
                onClose={() => setDesignerOpen(false)}
                onApply={(doc) => {
                  patchForm({ design: doc as BusinessCard["design"] }, true);
                  setDesignerOpen(false);
                  toast.success("Design applied. Save the card to keep it.");
                }}
              />
            ) : (
            <>
            <div data-card-scroller className="flex min-h-0 flex-1 justify-center overflow-auto p-6">
              <div
                className="relative my-auto shrink-0"
                style={{
                  width: previewWidth * (zoom / 100),
                  height: frameHeight ? frameHeight * (zoom / 100) : undefined,
                }}
              >
              <div
                ref={previewFrameRef}
                className="absolute left-0 top-0 origin-top-left"
                style={{
                  width: previewWidth,
                  transform: `scale(${zoom / 100})`,
                }}
              >
                <BusinessCardPreview
                  id={String(form.id || "preview")}
                  form={canvasForm}
                  template={layout}
                  colors={colors}
                  bannerImageUrl={form.banner_image_url || undefined}
                  contentAlignment={form.content_alignment}
                  canvasOnly
                  hideQr={!showQr}
                  requireCardActions
                  onSaveContact={() => downloadVCardFile(previewForm)}
                  onLeadCapture={() => setLeadPreviewOpen(true)}
                />
                <LeadCaptureCardOverlay
                  open={leadPreviewOpen}
                  onOpenChange={setLeadPreviewOpen}
                >
                  <div className="flex min-h-0 w-full flex-1 flex-col">
                    <div className="shrink-0 border-b border-gray-100 px-4 pb-3 pr-12 pt-4">
                      <h2 className="text-lg font-semibold leading-tight text-gray-900">
                        {leadCapture.header?.title || "Stay in touch"}
                      </h2>
                    </div>
                    <div className="max-h-[min(48vh,320px)] overflow-y-auto px-4 py-3">
                      {(leadCapture.fields || []).length === 0 ? (
                        <p className="text-sm text-amber-800">
                          Turn the form on and add fields in the Lead form tab.
                        </p>
                      ) : (
                        <LeadCaptureFormFields
                          fields={leadCapture.fields || []}
                          values={{}}
                          onChange={() => {}}
                          disabled
                        />
                      )}
                    </div>
                    <div className="shrink-0 border-t border-gray-100 px-4 pb-4 pt-3">
                      <button
                        type="button"
                        disabled
                        className="w-full rounded-xl px-4 py-3 text-sm font-semibold text-white opacity-80"
                        style={{ backgroundColor: colors.primary || "#111827" }}
                      >
                        {leadCapture.cta_label || "Connect"}
                      </button>
                    </div>
                  </div>
                </LeadCaptureCardOverlay>
              </div>
              </div>
            </div>
            <div className="flex justify-center pb-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-2 py-1 text-xs text-gray-600">
                <button
                  type="button"
                  className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-gray-50"
                  onClick={() => setZoom((z) => clampZoom(z - 10))}
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="tabular-nums">{zoom}%</span>
                <button
                  type="button"
                  className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-gray-50"
                  onClick={() => setZoom((z) => clampZoom(z + 10))}
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
            </>
            )}
          </section>

          <aside className={cn("flex w-[280px] shrink-0 flex-col overflow-y-auto border-l border-gray-200 p-4", designerOpen && "hidden")}>
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Template
            </p>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-gray-900">
                  {meta.label}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => setNav("templates")}
              >
                Change
              </Button>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 flex-1 text-xs"
                onClick={() => setDesignerOpen((open) => !open)}
              >
                {designerOpen ? "Close designer" : form.design?.layers?.length ? "Edit custom design" : "Customize design"}
              </Button>
              {form.design?.layers?.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs"
                  onClick={() => patchForm({ design: {} }, true)}
                >
                  Reset
                </Button>
              ) : null}
            </div>
            <Separator className="my-5" />

            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Theme color
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <ColorPicker
                value={colors.primary || "#7c3aed"}
                defaultColor="#7c3aed"
                onChange={(hex) =>
                  patchColors({
                    ...accentToCardColors(hex),
                    background:
                      colors.background ||
                      TEMPLATE_DEFAULT_COLORS[form.layout_id]?.background ||
                      "#FFFFFF",
                    ...(colors.waveStart ? { waveStart: colors.waveStart } : {}),
                    ...(colors.waveEnd ? { waveEnd: colors.waveEnd } : {}),
                  })
                }
                trigger={
                  <button
                    type="button"
                    title="Custom color"
                    className={cn(
                      "relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border",
                      THEME_SWATCHES.some(
                        (hex) => hex.toLowerCase() === (colors.primary || "").toLowerCase(),
                      )
                        ? "border-gray-200"
                        : "border-gray-900 ring-2 ring-gray-900/10",
                    )}
                  >
                    <span className="absolute inset-0 bg-[conic-gradient(#ef4444,#eab308,#22c55e,#3b82f6,#7c3aed,#ec4899,#ef4444)]" />
                    <Crown className="relative h-3.5 w-3.5 text-white drop-shadow" />
                  </button>
                }
              />
              {THEME_SWATCHES.map((hex) => {
                const active = (colors.primary || "").toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    onClick={() =>
                      patchColors({
                        ...accentToCardColors(hex),
                        background:
                          colors.background ||
                          TEMPLATE_DEFAULT_COLORS[form.layout_id]?.background ||
                          "#FFFFFF",
                        ...(colors.waveStart ? { waveStart: colors.waveStart } : {}),
                        ...(colors.waveEnd ? { waveEnd: colors.waveEnd } : {}),
                      })
                    }
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full border",
                      active
                        ? "border-gray-900 ring-2 ring-gray-900/10"
                        : "border-transparent",
                    )}
                    style={{ backgroundColor: hex }}
                  >
                    {active ? <Check className="h-3.5 w-3.5 text-white" /> : null}
                  </button>
                );
              })}
            </div>

            {form.layout_id === "template-26" ? (
              <>
                <Separator className="my-5" />
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Wave background
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {WAVE_PRESETS.map((preset) => {
                    const active =
                      (colors.waveStart || "#B5A8FE").toLowerCase() ===
                        preset.start.toLowerCase() &&
                      (colors.waveEnd || "#FFBEE7").toLowerCase() ===
                        preset.end.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.name}
                        onClick={() =>
                          patchColors({
                            waveStart: preset.start,
                            waveEnd: preset.end,
                          })
                        }
                        className={cn(
                          "h-7 w-7 rounded-full border",
                          active
                            ? "border-gray-900 ring-2 ring-gray-900/10"
                            : "border-gray-200",
                        )}
                        style={{
                          background: `linear-gradient(180deg, ${preset.start}, ${preset.end})`,
                        }}
                      />
                    );
                  })}
                </div>
                <div className="mt-4 space-y-3">
                  <ColorPicker
                    label="Wave top"
                    value={colors.waveStart || "#B5A8FE"}
                    defaultColor="#B5A8FE"
                    onChange={(value) => patchColors({ waveStart: value })}
                  />
                  <ColorPicker
                    label="Wave bottom"
                    value={colors.waveEnd || "#FFBEE7"}
                    defaultColor="#FFBEE7"
                    onChange={(value) => patchColors({ waveEnd: value })}
                  />
                </div>
              </>
            ) : (
              <>
                <Separator className="my-5" />
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Background
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <ColorPicker
                    value={
                      colors.background ||
                      TEMPLATE_DEFAULT_COLORS[form.layout_id]?.background ||
                      "#ffffff"
                    }
                    defaultColor={
                      TEMPLATE_DEFAULT_COLORS[form.layout_id]?.background || "#ffffff"
                    }
                    onChange={(hex) =>
                      patchColors({ background: hex, waveStart: "", waveEnd: "" })
                    }
                    trigger={
                      <button
                        type="button"
                        title="Custom background"
                        className="relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-gray-200"
                      >
                        <span className="absolute inset-0 bg-[conic-gradient(#111111,#ffffff,#e0f2fe,#f6f1e8,#111111)]" />
                      </button>
                    }
                  />
                  {BACKGROUND_SWATCHES.map((hex) => {
                    const current = (
                      colors.background ||
                      TEMPLATE_DEFAULT_COLORS[form.layout_id]?.background ||
                      ""
                    ).toLowerCase();
                    const gradientOn = Boolean(
                      colors.waveStart &&
                        colors.waveEnd &&
                        colors.waveStart.toLowerCase() !== colors.waveEnd.toLowerCase(),
                    );
                    const active = !gradientOn && current === hex.toLowerCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        title={hex}
                        onClick={() => patchColors({ background: hex, waveStart: "", waveEnd: "" })}
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-full border",
                          active
                            ? "border-gray-900 ring-2 ring-gray-900/10"
                            : "border-gray-200",
                        )}
                        style={{ backgroundColor: hex }}
                      >
                        {active ? (
                          <Check
                            className={cn(
                              "h-3.5 w-3.5",
                              hex.toLowerCase() === "#ffffff" || hex.toLowerCase() === "#f8fafc" || hex.toLowerCase() === "#f6f1e8" || hex.toLowerCase() === "#fef3c7" || hex.toLowerCase() === "#fce7f3" || hex.toLowerCase() === "#e0f2fe"
                                ? "text-gray-900"
                                : "text-white",
                            )}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Gradient
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {WAVE_PRESETS.map((preset) => {
                    const active =
                      (colors.waveStart || "").toLowerCase() === preset.start.toLowerCase() &&
                      (colors.waveEnd || "").toLowerCase() === preset.end.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.name}
                        onClick={() =>
                          patchColors({
                            background: preset.start,
                            waveStart: preset.start,
                            waveEnd: preset.end,
                          })
                        }
                        className={cn(
                          "h-7 w-7 rounded-full border",
                          active
                            ? "border-gray-900 ring-2 ring-gray-900/10"
                            : "border-gray-200",
                        )}
                        style={{
                          background: `linear-gradient(180deg, ${preset.start}, ${preset.end})`,
                        }}
                      />
                    );
                  })}
                </div>
                <div className="mt-4 space-y-3">
                  <ColorPicker
                    label="Gradient top"
                    value={colors.waveStart || colors.background || "#111111"}
                    defaultColor="#111111"
                    onChange={(value) =>
                      patchColors({
                        background: value,
                        waveStart: value,
                        waveEnd: colors.waveEnd && colors.waveEnd !== value ? colors.waveEnd : "#ffffff",
                      })
                    }
                  />
                  <ColorPicker
                    label="Gradient bottom"
                    value={colors.waveEnd || "#ffffff"}
                    defaultColor="#ffffff"
                    onChange={(value) =>
                      patchColors({
                        waveEnd: value,
                        waveStart: colors.waveStart || colors.background || "#111111",
                        background: colors.waveStart || colors.background || "#111111",
                      })
                    }
                  />
                </div>
                {form.layout_id === "template-32" ? (
                  <div className="mt-4 space-y-3">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Top arches
                    </p>
                    <ColorPicker
                      label="Arch 1"
                      value={colors.mosaicTop || "#137bee"}
                      defaultColor="#137bee"
                      onChange={(value) => patchColors({ mosaicTop: value })}
                    />
                    <ColorPicker
                      label="Arch 2"
                      value={colors.mosaicTopEnd || "#f86620"}
                      defaultColor="#f86620"
                      onChange={(value) => patchColors({ mosaicTopEnd: value })}
                    />
                    <p className="pt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Bottom arches
                    </p>
                    <ColorPicker
                      label="Arch 1"
                      value={colors.mosaicBottom || "#137bee"}
                      defaultColor="#137bee"
                      onChange={(value) => patchColors({ mosaicBottom: value })}
                    />
                    <ColorPicker
                      label="Arch 2"
                      value={colors.mosaicBottomEnd || "#f86620"}
                      defaultColor="#f86620"
                      onChange={(value) => patchColors({ mosaicBottomEnd: value })}
                    />
                  </div>
                ) : null}
              </>
            )}

            <Separator className="my-5" />

            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Elements
            </p>
            <div className="mt-3 flex items-center justify-between">
              <span className="text-sm text-gray-900">QR code</span>
              <Switch checked={showQr} onCheckedChange={toggleQr} />
            </div>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="text-sm text-gray-900">Save contact button</span>
                <Input
                  className="mt-1.5"
                  value={fieldCaption(form, "save_button", "")}
                  placeholder="Save my contact"
                  onChange={(event) =>
                    patchForm(
                      {
                        social_links: socialLinksWithCaption(
                          form,
                          "save_button",
                          event.target.value,
                        ),
                      },
                      true,
                    )
                  }
                />
              </label>
              {leadFormEnabled(previewForm) ? (
              <label className="block">
                <span className="text-sm text-gray-900">Connect button</span>
                <Input
                  className="mt-1.5"
                  value={leadCapture.cta_label ?? ""}
                  placeholder="Connect"
                  onChange={(event) => {
                    const next = { ...leadCapture, cta_label: event.target.value };
                    patchForm(
                      { lead_capture: next, lead_capture_config: next },
                      true,
                    );
                  }}
                />
              </label>
              ) : null}
            </div>
          </aside>
        </div>
      </div>
        <IndividualCardShareDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          shareUrl={shareUrl}
          enabled={Boolean(form.id && shareUrl)}
        />
      </TooltipProvider>
  );
}
