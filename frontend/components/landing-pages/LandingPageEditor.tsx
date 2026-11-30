// @ts-nocheck
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Head from "next/head";
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Save,
  Loader2,
  Check,
  Smartphone,
  Tablet,
  Monitor,
  LayoutGrid,
  Palette as PaletteIcon,
  Eye,
  Maximize2,
  Share2,
  LayoutTemplate,
  Search,
  PanelLeft,
  PanelRight,
} from "lucide-react";
import useSWR, { mutate as globalMutate } from "swr";
import { useRouter } from "next/router";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";

import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PageLoader } from "@/components/ui/loader";
import { ColorPicker } from "@/components/forms/ColorPicker";
import apiClient from "@/lib/apiClient";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { resolveRegistrationFormId, formIdFromLandingDocument, useLandingEditorLivePreview, seedEventCopyIntoLandingSchema } from "./landing-live-helpers";
import { LandingEditorFontLinks } from "./landing-google-font-links";

import {
  PALETTE_GROUPS,
  LEGACY_PALETTE_GROUP_TITLE,
  DEFAULT_PROPS,
  mergeSectionProps,
  sectionLabel,
  sectionDomId,
  isSectionHidden,
  type LandingSchema,
  type LandingSection,
} from "./landing-section-registry";
import { normaliseSection } from "./landing-section-normalizer";
import { resolveLayoutId } from "./block-catalog";
import { navOverlapsHero } from "./landing-site-nav";
import { applyThemeToSchema, retintColorTree } from "./landing-theme-apply";
import { SectionInspector } from "./landing-editor-inspector";
import { LandingPageSettingsPanel } from "./landing-page-settings-panel";
import { LandingSeoPanel } from "./landing-seo-panel";
import {
  PaletteDraggableBlock,
  CanvasDropEmpty,
  CanvasDropTopStrip,
  CanvasDropEndStrip,
  SortableLandingSectionCard,
  isPaletteDragId,
  paletteTypeFromId,
  DROP_EMPTY,
  DROP_TOP,
  DROP_END,
} from "./landing-dnd-widgets";
import LandingSharePanel from "./LandingSharePanel";

const TOP_TABS = [
  { id: "editor", label: "Editor", icon: LayoutTemplate },
  { id: "share", label: "Share", icon: Share2 },
  { id: "seo", label: "SEO", icon: Search },
] as const;

const VIEWPORT_WIDTH: Record<string, number> = {
  mobile: 390,
  tablet: 834,
  desktop: 1120,
};

const EDITOR_CANVAS_BG = "#f1f1f4";
const AUTO_SAVE_MS = 900;

const THEME_PRESETS = [
  { id: "indigo", name: "Indigo", accent_hex: "#4f46e5", page_bg: "#f4f4f5" },
  { id: "orange", name: "Orange", accent_hex: "#ea580c", page_bg: "#fff7ed" },
  { id: "navy", name: "Navy", accent_hex: "#1d4ed8", page_bg: "#f8fafc" },
  { id: "forest", name: "Forest", accent_hex: "#15803d", page_bg: "#f0fdf4" },
  { id: "slate", name: "Slate", accent_hex: "#334155", page_bg: "#f8fafc" },
  { id: "rose", name: "Rose", accent_hex: "#e11d48", page_bg: "#fff1f2" },
  { id: "violet", name: "Violet", accent_hex: "#7c3aed", page_bg: "#f5f3ff" },
  { id: "teal", name: "Teal", accent_hex: "#0f766e", page_bg: "#f0fdfa" },
] as const;

function cloneDeep(x) {
  return JSON.parse(JSON.stringify(x));
}

function emptySchema() {
  return {
    version: 1,
    branding: { favicon_url: "", site_title: "" },
    theme: {
      accent_hex: "#4f46e5",
      page_bg: "#f4f4f5",
      heading_font: "",
      body_font: "",
    },
    share_utm: {
      utm_source: "",
      utm_medium: "",
      utm_campaign: "",
      utm_term: "",
      utm_content: "",
    },
    seo: {
      meta_title: "",
      meta_description: "",
      og_image_url: "",
      noindex: false,
    },
    sections: [],
  };
}

function normalizeHexAccent(v) {
  const s = (v || "").trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(s)) return s;
  return "#4f46e5";
}

function slugAnchor(sec) {
  const typePart = str(sec.type) || "section";
  const idPart = String(sec.id || "").replace(/-/g, "").slice(0, 12);
  return `${typePart}-${idPart}`;
}

function normalizeAnchor(sec) {
  const raw = str(sec.anchor_id).trim().replace(/^#+/, "").replace(/\s+/g, "-").toLowerCase();
  const alnum = raw.replace(/[^a-z0-9-_]/g, "");
  return alnum || slugAnchor(sec);
}

function normalizeLoadedSchema(raw) {
  const sch = raw && typeof raw === "object" ? raw : {};
  const e = emptySchema();
  const sectionsRaw = Array.isArray(sch.sections) ? sch.sections : [];
  return {
    version: typeof sch.version === "number" ? sch.version : 1,
    branding: {
      favicon_url: str(sch.branding?.favicon_url),
      site_title: str(sch.branding?.site_title),
    },
    theme: {
      accent_hex: normalizeHexAccent(str(sch.theme?.accent_hex)),
      page_bg: str(sch.theme?.page_bg) || e.theme.page_bg,
      heading_font: str(sch.theme?.heading_font),
      body_font: str(sch.theme?.body_font),
    },
    share_utm: {
      utm_source: str(sch.share_utm?.utm_source),
      utm_medium: str(sch.share_utm?.utm_medium),
      utm_campaign: str(sch.share_utm?.utm_campaign),
      utm_term: str(sch.share_utm?.utm_term),
      utm_content: str(sch.share_utm?.utm_content),
    },
    seo: {
      meta_title: str(sch.seo?.meta_title),
      meta_description: str(sch.seo?.meta_description),
      og_image_url: str(sch.seo?.og_image_url),
      noindex: sch.seo?.noindex === true,
    },
    sections: sectionsRaw.map((sec) =>
      normaliseSection({
        ...sec,
        anchor_id: normalizeAnchor(sec),
        props: mergeSectionProps(sec.type, sec.props),
      }),
    ),
  };
}

function str(v) {
  return v == null ? "" : String(v);
}

/** The footer always closes the page: move it back to the end after inserts and reorders. */
function keepFooterLast(sections) {
  const footers = sections.filter((s) => s.type === "site_footer");
  if (!footers.length || sections[sections.length - 1]?.type === "site_footer") return sections;
  return [...sections.filter((s) => s.type !== "site_footer"), ...footers];
}

export default function LandingPageEditor({ landingPageId, eventId }) {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const isEventMode = Boolean(eventId);
  const assetModuleId = eventId || landingPageId;

  const [pageName, setPageName] = useState("");
  const [status, setStatus] = useState("draft");
  const [schema, setSchema] = useState(emptySchema());
  const [selectedId, setSelectedId] = useState(null);
  const [viewport, setViewport] = useState("desktop");
  /** Editor chrome: fullscreen hides library + inspector; preview hides inspector only. */
  const [chromeMode, setChromeMode] = useState("edit");
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [overlayPaletteType, setOverlayPaletteType] = useState(null);
  const [activeTopTab, setActiveTopTab] = useState("editor");
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(true);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(true);

  const undoStack = useRef([]);
  const redoStack = useRef([]);
  const skipHistory = useRef(false);
  const hydrated = useRef(null);
  const lastSavedJson = useRef("");
  const saveInFlight = useRef(false);
  const pendingSave = useRef(false);
  const savedFlashTimer = useRef(null);
  const schemaRef = useRef(schema);
  const pageNameRef = useRef(pageName);
  const statusRef = useRef(status);
  const eventDataRef = useRef(null);
  const persistLandingRef = useRef(async () => false);
  const editorReadyRef = useRef(false);
  const pageKeyRef = useRef("");
  const [, bumpToolbar] = useReducer((n) => n + 1, 0);
  schemaRef.current = schema;
  pageNameRef.current = pageName;
  statusRef.current = status;
  editorReadyRef.current = editorReady;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const { data, isLoading: templateLoading, mutate } = useSWR(
    workspaceId && landingPageId && !isEventMode ? ["landing-page", workspaceId, landingPageId] : null,
    () => apiClient.getLandingPage(workspaceId, landingPageId),
  );

  const { data: eventData, isLoading: eventLoading, mutate: mutateEvent } = useSWR(
    isEventMode && workspaceId && eventId
      ? ["event-landing-edit", workspaceId, eventId]
      : null,
    () => apiClient.get(`/v1/${workspaceId}/events/${eventId}/`),
  );
  eventDataRef.current = eventData;

  const isLoading = isEventMode ? eventLoading : templateLoading;

  const { data: formsRaw } = useSWR(
    workspaceId ? ["forms", workspaceId, "landing-editor"] : null,
    () => apiClient.getForms(workspaceId),
  );

  const { data: workspaceSettings } = useSWR(
    workspaceId ? ["workspace-settings", workspaceId, "landing-editor"] : null,
    () => apiClient.fetch(`/v1/workspaces/${workspaceId}/settings/`),
  );
  const publishedForms = useMemo(() => {
    const formsList = Array.isArray(formsRaw) ? formsRaw : formsRaw?.results ?? [];
    return formsList.filter((f) => f.status === "published").map((f) => ({ id: f.id, name: f.name }));
  }, [formsRaw]);

  useEffect(() => {
    const pageKey = isEventMode ? `event:${eventId || ""}` : `lp:${landingPageId || ""}`;
    if (pageKeyRef.current === pageKey) return;
    pageKeyRef.current = pageKey;
    hydrated.current = null;
    setEditorReady(false);
    lastSavedJson.current = "";
  }, [landingPageId, eventId, isEventMode]);

  const snapshotJson = useCallback(
    (name, st, sch) => {
      if (isEventMode) {
        return JSON.stringify({
          landing_document: sch,
          landing_page_name: String(name || "").trim(),
        });
      }
      return JSON.stringify({
        name: String(name || "").trim() || "Untitled",
        status: st,
        schema: sch,
      });
    },
    [isEventMode],
  );

  useEffect(() => {
    if (isEventMode) {
      if (!eventData?.id || String(eventData.id) !== String(eventId)) return;
      if (hydrated.current === eventData.id) return;
      hydrated.current = eventData.id;
      skipHistory.current = true;
      const loadedName =
        eventData.owned_landing_page_name || eventData.name || "Event landing";
      const rawSchema = normalizeLoadedSchema(eventData.landing_document || {});
      const loadedSchema = seedEventCopyIntoLandingSchema(rawSchema, eventData);
      setPageName(loadedName);
      setStatus("published");
      setSchema(loadedSchema);
      lastSavedJson.current = snapshotJson(loadedName, "published", loadedSchema);
      undoStack.current = [];
      redoStack.current = [];
      bumpToolbar();
      setSelectedId(null);
      setEditorReady(true);
      requestAnimationFrame(() => {
        skipHistory.current = false;
      });
      return;
    }
    if (!data?.id || data.id !== landingPageId) return;
    if (hydrated.current === data.id) return;
    hydrated.current = data.id;
    skipHistory.current = true;
    const loadedName = data.name ?? "";
    const loadedStatus = data.status ?? "draft";
    const loadedSchema = normalizeLoadedSchema(data.schema);
    setPageName(loadedName);
    setStatus(loadedStatus);
    setSchema(loadedSchema);
    lastSavedJson.current = snapshotJson(loadedName, loadedStatus, loadedSchema);
    undoStack.current = [];
    redoStack.current = [];
    bumpToolbar();
    setSelectedId(null);
    setEditorReady(true);
    requestAnimationFrame(() => {
      skipHistory.current = false;
    });
  }, [data, landingPageId, eventData, eventId, isEventMode, snapshotJson]);

  const accentHex = normalizeHexAccent(schema.theme?.accent_hex);
  const pageBg = schema.theme?.page_bg || "#f4f4f5";

  const editorLive = useLandingEditorLivePreview({
    eventId: isEventMode ? eventId : undefined,
    authEvent: isEventMode ? eventData : null,
    sections: schema.sections,
    branding: schema.branding,
    workspaceLogoUrl: str(workspaceSettings?.logo_url),
    enabled: true,
  });

  const hasSiteNav = useMemo(
    () => schema.sections.some((s) => s.type === "site_navigation"),
    [schema.sections],
  );

  const visiblePaletteGroups = useMemo(
    () =>
      PALETTE_GROUPS.map((group) => ({
        ...group,
        types: group.types.filter((t) => t !== "site_navigation" || !hasSiteNav),
      }))
        .filter((group) => group.types.length > 0)
        .filter((group) => group.title !== LEGACY_PALETTE_GROUP_TITLE),
    [hasSiteNav],
  );

  const pushHistory = useCallback(() => {
    if (skipHistory.current) return;
    undoStack.current.push(JSON.stringify(schema));
    if (undoStack.current.length > 50) undoStack.current.shift();
    redoStack.current = [];
    bumpToolbar();
  }, [schema]);

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(JSON.stringify(schema));
    skipHistory.current = true;
    setSchema(JSON.parse(prev));
    bumpToolbar();
    requestAnimationFrame(() => {
      skipHistory.current = false;
    });
  }, [schema]);

  const redo = useCallback(() => {
    const nxt = redoStack.current.pop();
    if (!nxt) return;
    undoStack.current.push(JSON.stringify(schema));
    skipHistory.current = true;
    setSchema(JSON.parse(nxt));
    bumpToolbar();
    requestAnimationFrame(() => {
      skipHistory.current = false;
    });
  }, [schema]);

  const insertSectionAt = useCallback(
    (type, atIndex) => {
      if (type === "site_navigation" && schema.sections.some((sec) => sec.type === "site_navigation")) {
        toast.error("Only one navigation block is allowed per page.");
        return;
      }
      const raw = DEFAULT_PROPS[type];
      const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `sec-${Date.now()}`;
      pushHistory();
      setSchema((s) => {
        const props = retintColorTree(raw ? cloneDeep(raw) : {}, {
          targetAccent: normalizeHexAccent(s.theme?.accent_hex),
          sectionType: type,
        });
        const sections = [...s.sections];
        const i = Math.max(0, Math.min(atIndex, sections.length));
        sections.splice(
          i,
          0,
          normaliseSection({ id, type, anchor_id: slugAnchor({ id, type }), props }),
        );
        return { ...s, sections: keepFooterLast(sections) };
      });
      setSelectedId(id);
      return id;
    },
    [pushHistory, schema.sections],
  );

  const updateSectionProps = useCallback(
    (id, patch) => {
      pushHistory();
      setSchema((s) => {
        const current = s.sections.find((sec) => sec.id === id);
        const nextPatch =
          typeof patch.layout === "string"
            ? retintColorTree(patch, {
                targetAccent: normalizeHexAccent(s.theme?.accent_hex),
                sectionType: current?.type,
              })
            : patch;
        return {
          ...s,
          sections: s.sections.map((sec) =>
            sec.id === id ? { ...sec, props: { ...sec.props, ...nextPatch } } : sec,
          ),
        };
      });
    },
    [pushHistory],
  );

  const updateBranding = useCallback(
    (patch) => {
      pushHistory();
      setSchema((s) => ({ ...s, branding: { ...s.branding, ...patch } }));
    },
    [pushHistory],
  );

  const updateTheme = useCallback(
    (patch, options) => {
      pushHistory();
      setSchema((s) => applyThemeToSchema(s, patch, options));
    },
    [pushHistory],
  );

  const updateSeo = useCallback(
    (patch) => {
      pushHistory();
      setSchema((s) => ({
        ...s,
        seo: { ...emptySchema().seo, ...s.seo, ...patch },
      }));
    },
    [pushHistory],
  );

  const removeSection = useCallback(
    (id) => {
      pushHistory();
      setSchema((s) => ({ ...s, sections: s.sections.filter((x) => x.id !== id) }));
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [pushHistory],
  );

  const updateSectionAnchorId = useCallback(
    (id, raw) => {
      pushHistory();
      setSchema((s) => ({
        ...s,
        sections: s.sections.map((sec) => {
          if (sec.id !== id) return sec;
          const trimmed = str(raw).trim().replace(/^#+/, "").replace(/\s+/g, "-").toLowerCase();
          const cleaned = trimmed.replace(/[^a-z0-9-_]/g, "");
          return { ...sec, anchor_id: cleaned || slugAnchor(sec) };
        }),
      }));
    },
    [pushHistory],
  );

  const schemaSectionsRef = useRef(schema.sections);
  schemaSectionsRef.current = schema.sections;

  useEffect(() => {
    if (chromeMode !== "fullscreen") return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        setChromeMode("edit");
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chromeMode]);

  const scrollToAnchor = useCallback((anchorId) => {
    const list = schemaSectionsRef.current;
    const needle = str(anchorId).trim().replace(/^#+/, "").toLowerCase();
    const target =
      needle &&
      list.find((s) => str(s.anchor_id).trim().replace(/^#+/, "").toLowerCase() === needle);
    if (!target || typeof document === "undefined") return;
    const el = document.getElementById(sectionDomId(target.anchor_id, target.id));
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  /** Section id to scroll to once it has rendered (set when a palette click adds a block). */
  const pendingScrollIdRef = useRef(null);

  const scrollCanvasToSection = useCallback((sec) => {
    if (!sec || typeof document === "undefined") return;
    const el = document.getElementById(sectionDomId(sec.anchor_id, sec.id));
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  useEffect(() => {
    const id = pendingScrollIdRef.current;
    if (!id) return;
    const sec = schema.sections.find((s) => s.id === id);
    if (!sec) return;
    pendingScrollIdRef.current = null;
    requestAnimationFrame(() => scrollCanvasToSection(sec));
  }, [schema.sections, scrollCanvasToSection]);

  /**
   * Single click on a library block: jump to that block on the page (cycling through
   * duplicates on repeat clicks), or add it after the selected block when it isn't there yet.
   */
  const handlePaletteClick = useCallback(
    (type) => {
      const list = schemaSectionsRef.current;
      const matches = list.filter((s) => s.type === type);
      if (chromeMode === "edit") setRightSidebarOpen(true);
      if (matches.length) {
        const current = matches.findIndex((s) => s.id === selectedId);
        const target = matches[(current + 1) % matches.length];
        setSelectedId(target.id);
        scrollCanvasToSection(target);
        return;
      }
      const selectedIndex = list.findIndex((s) => s.id === selectedId);
      const footerIndex = list.findIndex((s) => s.type === "site_footer");
      const at =
        type === "site_navigation"
          ? 0
          : type === "site_footer"
            ? list.length
            : selectedIndex >= 0 && list[selectedIndex].type !== "site_footer"
            ? selectedIndex + 1
            : footerIndex >= 0
              ? footerIndex
              : list.length;
      const newId = insertSectionAt(type, at);
      if (newId) pendingScrollIdRef.current = newId;
    },
    [chromeMode, selectedId, insertSectionAt, scrollCanvasToSection],
  );

  const onDragEndRaw = useCallback(
    (event) => {
      setOverlayPaletteType(null);
      const { active, over } = event;
      if (!over) return;
      const aid = String(active.id);
      const oid = String(over.id);
      const sections = schemaSectionsRef.current;

      if (isPaletteDragId(aid)) {
        const type = paletteTypeFromId(aid);
        let at = sections.length;
        if (oid === DROP_EMPTY || oid === DROP_TOP) at = 0;
        else if (oid === DROP_END) at = sections.length;
        else {
          const idx = sections.findIndex((s) => s.id === oid);
          if (idx >= 0) at = idx;
        }
        insertSectionAt(type, at);
        return;
      }

      const oldIndex = sections.findIndex((s) => s.id === aid);
      let newIndex = sections.findIndex((s) => s.id === oid);
      if (oid === DROP_TOP) newIndex = 0;
      else if (oid === DROP_END) newIndex = sections.length - 1;

      if (oldIndex >= 0 && newIndex >= 0 && oldIndex !== newIndex) {
        pushHistory();
        setSchema((s) => ({ ...s, sections: keepFooterLast(arrayMove(s.sections, oldIndex, newIndex)) }));
        bumpToolbar();
      }
    },
    [insertSectionAt, pushHistory],
  );

  const persistLanding = useCallback(
    async ({ silent = true } = {}) => {
      if (!workspaceId) return false;
      if (!editorReadyRef.current) return false;
      if (isEventMode && !eventId) return false;
      if (!isEventMode && !landingPageId) return false;

      const sch = schemaRef.current;
      const name = pageNameRef.current;
      const st = statusRef.current;
      const json = snapshotJson(name, st, sch);
      if (json === lastSavedJson.current) return true;

      if (saveInFlight.current) {
        pendingSave.current = true;
        return false;
      }

      saveInFlight.current = true;
      setSaving(true);
      try {
        if (isEventMode) {
          const doc = cloneDeep(sch);
          const regFormId = formIdFromLandingDocument(doc);
          const currentEvent = eventDataRef.current;
          const lp =
            currentEvent?.landing_page && typeof currentEvent.landing_page === "object"
              ? { ...currentEvent.landing_page }
              : {};
          lp.enabled = true;
          lp.show_attendee_list = lp.show_attendee_list !== false;
          lp.show_view_count = lp.show_view_count !== false;
          if (regFormId) lp.registration_form_id = regFormId;
          if (doc.share_utm) lp.share_utm = doc.share_utm;
          await apiClient.patch(`/v1/${workspaceId}/events/${eventId}/`, {
            landing_document: doc,
            landing_page: lp,
            landing_page_name: String(name || "").trim() || undefined,
          });
          await mutateEvent();
          await globalMutate(["landing-pages", workspaceId]);
        } else {
          await apiClient.updateLandingPage(workspaceId, landingPageId, {
            name: String(name || "").trim() || "Untitled",
            status: st,
            schema: cloneDeep(sch),
          });
          mutate();
        }
        lastSavedJson.current = json;
        setSavedFlash(true);
        if (savedFlashTimer.current) window.clearTimeout(savedFlashTimer.current);
        savedFlashTimer.current = window.setTimeout(() => setSavedFlash(false), 1800);
        if (!silent) {
          toast.success(isEventMode ? "Event landing saved" : "Landing saved");
        }
        return true;
      } catch (e) {
        console.error(e);
        toast.error(silent ? "Auto-save failed." : "Save failed.");
        return false;
      } finally {
        saveInFlight.current = false;
        setSaving(false);
        if (pendingSave.current) {
          pendingSave.current = false;
          void persistLandingRef.current({ silent: true });
        }
      }
    },
    [
      workspaceId,
      isEventMode,
      eventId,
      landingPageId,
      snapshotJson,
      mutate,
      mutateEvent,
    ],
  );
  persistLandingRef.current = persistLanding;

  const handleSave = useCallback(() => persistLanding({ silent: false }), [persistLanding]);

  useEffect(() => {
    if (!editorReady || isLoading) return;
    const json = snapshotJson(pageName, status, schema);
    if (json === lastSavedJson.current) return;
    const timer = window.setTimeout(() => {
      void persistLanding({ silent: true });
    }, AUTO_SAVE_MS);
    return () => window.clearTimeout(timer);
  }, [editorReady, isLoading, pageName, status, schema, snapshotJson, persistLanding]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void persistLanding({ silent: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [persistLanding]);

  useEffect(() => {
    const flush = () => {
      void persistLanding({ silent: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [persistLanding]);

  useEffect(() => {
    const onBeforeUnload = (e) => {
      const dirty =
        snapshotJson(pageNameRef.current, statusRef.current, schemaRef.current) !==
          lastSavedJson.current || saveInFlight.current;
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [snapshotJson]);

  const selected = schema.sections.find((s) => s.id === selectedId) ?? null;
  const canvasW = VIEWPORT_WIDTH[viewport];
  const listHref = isEventMode
    ? workspaceId && eventId
      ? workspacePath(workspaceId, `/${eventId}`)
      : "#"
    : workspaceId
      ? workspacePath(workspaceId, "/settings/landing-pages")
      : "#";
  const isDirty =
    editorReady &&
    snapshotJson(pageName, status, schema) !== lastSavedJson.current;
  const sortableIds = useMemo(() => schema.sections.map((s) => s.id), [schema.sections]);
  /** Drag handles only in edit; canvas is always stacked flush like publish. */
  const showCanvasDragHandles = chromeMode === "edit";
  const isPreviewChrome = chromeMode === "preview" || chromeMode === "fullscreen";
  const canvasSections = useMemo(
    () => (isPreviewChrome ? schema.sections.filter((s) => !isSectionHidden(s)) : schema.sections),
    [schema.sections, isPreviewChrome],
  );

  return (
    <>
      <Head>
        <title>{pageName ? `${pageName} · Landing` : "Landing editor"}</title>
      </Head>
      <LandingEditorFontLinks />

      <TooltipProvider delayDuration={280}>
        <DndContext
          sensors={sensors}
          collisionDetection={(args) => {
            const hits = pointerWithin(args);
            if (hits.length > 0) return hits;
            return closestCenter(args);
          }}
          onDragStart={(e) => {
            const id = String(e.active.id);
            if (isPaletteDragId(id)) setOverlayPaletteType(paletteTypeFromId(id));
            else setOverlayPaletteType(null);
          }}
          onDragEnd={onDragEndRaw}
          onDragCancel={() => setOverlayPaletteType(null)}
        >
          <div className="relative flex h-screen flex-col bg-zinc-100 text-zinc-900 antialiased">
            {chromeMode === "fullscreen" ? (
              <div className="pointer-events-none absolute inset-x-0 top-0 z-[60] flex justify-center px-3 pt-3">
                <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-zinc-200/90 bg-white/95 p-1 shadow-lg backdrop-blur">
                  <div className="flex items-center rounded-full bg-zinc-100 p-0.5">
                    {(
                      [
                        ["mobile", Smartphone],
                        ["tablet", Tablet],
                        ["desktop", Monitor],
                      ] as const
                    ).map(([vp, Icon]) => (
                      <button
                        key={vp}
                        type="button"
                        title={vp}
                        aria-label={vp}
                        aria-pressed={viewport === vp}
                        onClick={() => setViewport(vp)}
                        className={cn(
                          "flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition-colors",
                          viewport === vp
                            ? "bg-white text-zinc-900 shadow-sm"
                            : "hover:text-zinc-800",
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    title="Exit full page"
                    aria-label="Exit full page"
                    onClick={() => setChromeMode("edit")}
                    className="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    Exit
                  </button>
                </div>
              </div>
            ) : (
            <header
              className="relative z-50 grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-zinc-200/80 bg-white/95 px-3 shadow-[0_1px_0_rgba(15,23,42,0.02)] backdrop-blur lg:px-4"
              onClick={(e) => {
                const target = e.target;
                if (!(target instanceof Element)) return;
                if (
                  target.closest(
                    "button, a, input, textarea, select, label, [role='combobox'], [role='menuitem'], [contenteditable='true']",
                  )
                ) {
                  return;
                }
                setSelectedId(null);
              }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 shrink-0 text-zinc-600"
                      onClick={async () => {
                        await persistLanding({ silent: true });
                        router.push(listHref);
                      }}
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Back</TooltipContent>
                </Tooltip>
                <Input
                  value={pageName}
                  onChange={(e) => setPageName(e.target.value)}
                  className="h-9 min-w-0 rounded-md border-0 bg-transparent px-2 text-sm font-semibold tracking-tight shadow-none transition-colors hover:bg-zinc-100 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-orange-200 sm:max-w-[220px] lg:max-w-[280px]"
                  placeholder="Untitled landing"
                />
              </div>

              <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
                {TOP_TABS.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTopTab(tab.id)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all sm:px-3",
                        activeTopTab === tab.id
                          ? "bg-white text-zinc-900 shadow-sm"
                          : "text-zinc-500 hover:text-zinc-800",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-1.5 sm:gap-2">
                {activeTopTab === "editor" ? (
                  <>
                    <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
                      {(
                        [
                          ["mobile", Smartphone],
                          ["tablet", Tablet],
                          ["desktop", Monitor],
                        ] as const
                      ).map(([vp, Icon]) => (
                        <button
                          key={vp}
                          type="button"
                          title={vp}
                          aria-label={vp}
                          aria-pressed={viewport === vp}
                          onClick={() => setViewport(vp)}
                          className={cn(
                            "flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors",
                            viewport === vp
                              ? "bg-white text-zinc-900 shadow-sm"
                              : "hover:text-zinc-800",
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </button>
                      ))}
                    </div>

                    <div className="hidden items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 md:flex">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label="Undo"
                            disabled={undoStack.current.length === 0}
                            onClick={undo}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:text-zinc-800 disabled:opacity-40"
                          >
                            <Undo2 className="h-4 w-4" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Undo</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label="Redo"
                            disabled={redoStack.current.length === 0}
                            onClick={redo}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:text-zinc-800 disabled:opacity-40"
                          >
                            <Redo2 className="h-4 w-4" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Redo</TooltipContent>
                      </Tooltip>
                    </div>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={chromeMode === "preview" ? "Exit preview" : "Preview"}
                          aria-pressed={chromeMode === "preview"}
                          onClick={() =>
                            setChromeMode((c) => (c === "preview" ? "edit" : "preview"))
                          }
                          className={cn(
                            "hidden h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 transition-colors hover:text-zinc-800 sm:flex",
                            chromeMode === "preview" && "bg-zinc-100 text-zinc-900",
                          )}
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {chromeMode === "preview" ? "Exit preview" : "Preview"}
                      </TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label="Full page"
                          onClick={() => setChromeMode("fullscreen")}
                          className="hidden h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 transition-colors hover:text-zinc-800 sm:flex"
                        >
                          <Maximize2 className="h-4 w-4" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Full page</TooltipContent>
                    </Tooltip>
                  </>
                ) : null}

                {!isEventMode ? (
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger className="h-8 w-[100px] border-zinc-200 bg-white text-xs font-medium lg:w-[112px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="published">Published</SelectItem>
                    </SelectContent>
                  </Select>
                ) : null}

                <span className="hidden min-w-[76px] items-center justify-end gap-1.5 text-xs font-medium lg:inline-flex">
                  {saving || isDirty ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
                      <span className="text-zinc-500">Saving…</span>
                    </>
                  ) : savedFlash || editorReady ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 ring-1 ring-inset ring-emerald-200/70">
                      <Check className="h-3 w-3" strokeWidth={2.5} />
                      Saved
                    </span>
                  ) : null}
                </span>

                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 px-3 text-xs font-semibold shadow-sm"
                  onClick={handleSave}
                  disabled={saving || isLoading || !isDirty}
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Save
                </Button>
              </div>
            </header>
            )}

            {isLoading ? (
              <div className="flex flex-1 items-center justify-center bg-zinc-100">
                <PageLoader />
              </div>
            ) : activeTopTab === "share" ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <LandingSharePanel
                  workspaceId={workspaceId}
                  templateName={pageName}
                  templateStatus={status}
                  landingPageId={landingPageId}
                  workspaceSlug={workspaceSettings?.slug}
                  subdomainEnabled={workspaceSettings?.subdomain_enabled !== false}
                  shareUtm={schema.share_utm}
                  fixedEventId={isEventMode ? eventId : undefined}
                  fixedEventName={isEventMode ? eventData?.name : undefined}
                />
              </div>
            ) : activeTopTab === "seo" ? (
              <div className="min-h-0 flex-1 overflow-y-auto bg-zinc-50">
                <LandingSeoPanel
                  seo={schema.seo}
                  branding={schema.branding}
                  pageName={pageName}
                  workspaceId={workspaceId}
                  landingPageId={assetModuleId}
                  onSeoChange={updateSeo}
                />
              </div>
            ) : (
              <div className="relative flex min-h-0 flex-1">
                <aside
                  className={cn(
                    "flex w-[min(100%,280px)] shrink-0 flex-col border-r border-zinc-200/90 bg-white lg:w-[280px]",
                    (chromeMode === "fullscreen" || !leftSidebarOpen) && "hidden",
                  )}
                >
                  <Tabs defaultValue="library" className="flex min-h-0 flex-1 flex-col">
                    <div className="border-b border-zinc-100 px-3 pb-3 pt-3">
                      <div className="mb-3 flex items-center justify-between gap-2 px-1">
                        <TabsList className="grid h-9 flex-1 grid-cols-2 rounded-lg bg-zinc-100 p-1">
                          <TabsTrigger
                            value="library"
                            className="gap-1.5 rounded-md text-xs font-medium data-[state=active]:shadow-sm"
                          >
                            <LayoutGrid className="h-3.5 w-3.5" />
                            Blocks
                          </TabsTrigger>
                          <TabsTrigger
                            value="theme"
                            className="gap-1.5 rounded-md text-xs font-medium data-[state=active]:shadow-sm"
                          >
                            <PaletteIcon className="h-3.5 w-3.5" />
                            Theme
                          </TabsTrigger>
                        </TabsList>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label="Hide blocks"
                              onClick={() => setLeftSidebarOpen(false)}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
                            >
                              <PanelLeft className="h-4 w-4" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Hide blocks</TooltipContent>
                        </Tooltip>
                      </div>
                    </div>

                    <TabsContent value="library" className="min-h-0 flex-1 overflow-y-auto px-3 pb-8 pt-2 outline-none">
                      {visiblePaletteGroups.map((group) => (
                        <div key={group.title} className="mb-5 last:mb-0">
                          <div className="px-1 pb-2">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                              {group.title}
                            </p>
                          </div>
                          <div className="space-y-1.5">
                            {group.types.map((t) => (
                              <PaletteDraggableBlock
                                key={t}
                                type={t}
                                onActivate={handlePaletteClick}
                                onPage={schema.sections.some((s) => s.type === t)}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </TabsContent>

                    <TabsContent value="theme" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-8 pt-3 outline-none">
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                          Presets
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {THEME_PRESETS.map((preset) => {
                            const selected =
                              accentHex.toLowerCase() === preset.accent_hex.toLowerCase() &&
                              (pageBg || "").toLowerCase() === preset.page_bg.toLowerCase();
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() =>
                                  updateTheme(
                                    {
                                      accent_hex: preset.accent_hex,
                                      page_bg: preset.page_bg,
                                      heading_font: "",
                                      body_font: "",
                                    },
                                    { retintSections: true },
                                  )
                                }
                                className={cn(
                                  "rounded-xl border p-2.5 text-left transition-all",
                                  selected
                                    ? "border-orange-300 bg-orange-50/70 ring-1 ring-orange-200"
                                    : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50",
                                )}
                              >
                                <span className="mb-2 flex h-8 overflow-hidden rounded-md border border-zinc-100">
                                  <span
                                    className="w-1/3"
                                    style={{ backgroundColor: preset.accent_hex }}
                                  />
                                  <span
                                    className="w-2/3"
                                    style={{ backgroundColor: preset.page_bg }}
                                  />
                                </span>
                                <span className="text-xs font-medium text-zinc-800">
                                  {preset.name}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="space-y-4 border-t border-zinc-100 pt-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                          Custom
                        </p>
                        <ColorPicker
                          label="Accent"
                          value={accentHex}
                          onChange={(v) => updateTheme({ accent_hex: v || "#4f46e5" })}
                          defaultColor="#4f46e5"
                        />
                        <ColorPicker
                          label="Page background"
                          value={pageBg}
                          onChange={(v) => updateTheme({ page_bg: v || "#f4f4f5" })}
                          defaultColor="#f4f4f5"
                        />
                      </div>
                    </TabsContent>
                  </Tabs>
                </aside>

                <main
                  className="relative min-w-0 flex-1 overflow-y-auto"
                  style={{
                    backgroundColor: EDITOR_CANVAS_BG,
                    backgroundImage:
                      "radial-gradient(circle at 1px 1px, rgba(24,24,27,0.055) 1px, transparent 0)",
                    backgroundSize: "18px 18px",
                  }}
                  onClick={() => setSelectedId(null)}
                >
                  {chromeMode !== "fullscreen" && !leftSidebarOpen ? (
                    <button
                      type="button"
                      aria-label="Show blocks"
                      onClick={() => setLeftSidebarOpen(true)}
                      className="absolute left-2 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-500 shadow-sm transition-colors hover:text-zinc-800"
                    >
                      <PanelLeft className="h-4 w-4" />
                    </button>
                  ) : null}
                  {chromeMode === "edit" && !rightSidebarOpen ? (
                    <button
                      type="button"
                      aria-label="Show inspector"
                      onClick={() => setRightSidebarOpen(true)}
                      className="absolute right-2 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-500 shadow-sm transition-colors hover:text-zinc-800"
                    >
                      <PanelRight className="h-4 w-4" />
                    </button>
                  ) : null}
                  <div
                    className={cn(
                      "mx-auto flex min-h-full flex-col items-center",
                      chromeMode === "fullscreen"
                        ? "px-3 pb-6 pt-16 sm:px-6"
                        : viewport === "desktop"
                          ? "px-6 py-6"
                          : "px-4 py-8",
                    )}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div
                      className={cn(
                        // clip (not hidden): hidden creates a scroll container and
                        // stops the nav's position:sticky from reaching this pane.
                        "flex w-full flex-1 flex-col overflow-clip outline-none ring-0 transition-[width,max-width] duration-200 ease-out",
                        viewport !== "desktop"
                          ? "rounded-[28px] shadow-[0_1px_3px_rgba(15,23,42,0.06),0_24px_56px_-24px_rgba(15,23,42,0.28)] ring-1 ring-zinc-900/[0.08]"
                          : "rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.06),0_16px_40px_-20px_rgba(15,23,42,0.2)] ring-1 ring-zinc-900/[0.07]",
                      )}
                      style={{
                        width: canvasW,
                        maxWidth: "100%",
                        backgroundColor: pageBg,
                      }}
                    >
                      <div
                        className="flex min-h-full flex-1 flex-col overflow-clip border-0 outline-none ring-0"
                        style={{ backgroundColor: pageBg }}
                      >
                        {canvasSections.length === 0 ? (
                          <CanvasDropEmpty />
                        ) : (
                          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
                            <div className="p-0 pt-0 pb-0">
                              {showCanvasDragHandles ? <CanvasDropTopStrip /> : null}
                              {canvasSections.map((sec, index) => {
                                const prev = canvasSections[index - 1];
                                const next = canvasSections[index + 1];
                                // Nav floats over a hero that follows it; the hero pads its own top.
                                const navOverlay =
                                  sec.type === "site_navigation" &&
                                  next?.type === "hero" &&
                                  navOverlapsHero(sec.props);
                                const heroUnderNav =
                                  sec.type === "hero" &&
                                  prev?.type === "site_navigation" &&
                                  navOverlapsHero(prev.props);
                                const stickyNav =
                                  sec.type === "site_navigation" &&
                                  sec.props?.sticky !== false;
                                return (
                                <div
                                  key={sec.id}
                                  className={cn(
                                    stickyNav && "sticky top-0 z-50",
                                    navOverlay && cn(!stickyNav && "relative", "z-50 h-0 overflow-visible"),
                                  )}
                                >
                                  <SortableLandingSectionCard
                                    section={sec}
                                    accentHex={accentHex}
                                    selected={selectedId === sec.id}
                                    onSelect={() => {
                                      setSelectedId(sec.id);
                                      if (chromeMode === "edit") setRightSidebarOpen(true);
                                    }}
                                    previewLayout={viewport}
                                    scrollToAnchor={scrollToAnchor}
                                    showDragHandle={showCanvasDragHandles}
                                    live={editorLive}
                                    navFixed={heroUnderNav}
                                  />
                                </div>
                                );
                              })}
                            </div>
                          </SortableContext>
                        )}
                        {showCanvasDragHandles && schema.sections.length > 0 ? (
                          <div className="border-t border-dashed border-zinc-200 px-3 py-3">
                            <CanvasDropEndStrip />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </main>

                <aside
                  className={cn(
                    "hidden w-[372px] shrink-0 flex-col overflow-hidden border-l border-zinc-200/90 bg-white xl:flex",
                    (chromeMode === "preview" ||
                      chromeMode === "fullscreen" ||
                      !rightSidebarOpen) &&
                      "!hidden",
                  )}
                >
                  {selected ? (
                    <SectionInspector
                      section={selected}
                      sections={schema.sections}
                      publishedForms={publishedForms}
                      workspaceId={workspaceId}
                      landingPageId={assetModuleId}
                      onChangeProps={(patch) => updateSectionProps(selected.id, patch)}
                      onChangeAnchorId={updateSectionAnchorId}
                      onRemove={() => removeSection(selected.id)}
                      onCollapse={() => setRightSidebarOpen(false)}
                    />
                  ) : (
                    <LandingPageSettingsPanel
                      branding={schema.branding}
                      workspaceId={workspaceId}
                      landingPageId={assetModuleId}
                      onBrandingChange={updateBranding}
                      onCollapse={() => setRightSidebarOpen(false)}
                    />
                  )}
                </aside>
              </div>
            )}

            <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.65, 0.35, 1)" }}>
              {overlayPaletteType ? (
                <div className="cursor-grabbing rounded-[10px] border border-zinc-200 bg-white px-4 py-3 shadow-2xl">
                  <p className="text-[12px] font-semibold text-zinc-900">{sectionLabel(overlayPaletteType)}</p>
                </div>
              ) : null}
            </DragOverlay>
          </div>
        </DndContext>
      </TooltipProvider>
    </>
  );
}
