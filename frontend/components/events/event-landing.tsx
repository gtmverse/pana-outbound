// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import useSWR, { mutate } from "swr";
import toast from "react-hot-toast";
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  LayoutTemplate,
  PencilLine,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SectionLoader } from "@/components/ui/loader";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { getPublicShareUrl } from "@/lib/publicShareUrl";
import {
  mergeSectionProps,
  sectionDomId,
  isSectionHidden,
  type LandingSection,
} from "@/components/landing-pages/landing-section-registry";
import { SectionPreviewBlock } from "@/components/landing-pages/landing-editor-section-preview";
import { useLandingEditorLivePreview } from "@/components/landing-pages/landing-live-helpers";
import { cn } from "@/lib/utils";

function normalizeHex(v: unknown, fallback: string): string {
  const s = String(v || "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : fallback;
}

function landingTemplateIdFromEvent(event) {
  const raw = event?.landing_page_template;
  if (raw == null || raw === "") return "";
  if (typeof raw === "object") return String(raw.id || raw.pk || "");
  return String(raw);
}

interface EventLandingProps {
  event: any;
  workspaceId: string;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  onEventUpdated?: () => void;
}

export default function EventLanding({
  event,
  workspaceId,
  workspaceSlug,
  subdomainEnabled,
  onEventUpdated,
}: EventLandingProps) {
  const router = useRouter();
  const [toggleBusy, setToggleBusy] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [changeDialogOpen, setChangeDialogOpen] = useState(false);
  const [pendingTemplateId, setPendingTemplateId] = useState("");
  const [landingPageName, setLandingPageName] = useState("");
  const retriedEventFetch = useRef(false);

  useEffect(() => {
    if (!event?.id || retriedEventFetch.current) return;
    if (landingTemplateIdFromEvent(event)) return;
    retriedEventFetch.current = true;
    onEventUpdated?.();
  }, [event?.id, event?.landing_page_template, onEventUpdated]);

  const landingEnabled =
    event?.landing_enabled === true || event?.landing_page?.enabled === true;

  const { data: templatesRaw } = useSWR(
    workspaceId ? ["landing-pages", workspaceId, "campaign-hub"] : null,
    () => apiClient.getLandingPages(workspaceId, { scope: "templates" }),
  );

  const templates = useMemo(() => {
    const rows = Array.isArray(templatesRaw)
      ? templatesRaw
      : templatesRaw?.results ?? [];
    return rows.map((t) => ({
      id: String(t.id),
      name: t.name || "Untitled",
      status: t.status || "draft",
      is_default: Boolean(t.is_default),
    }));
  }, [templatesRaw]);

  const linkedTemplateId = landingTemplateIdFromEvent(event);
  const ownedPageId = event?.owned_landing_page_id
    ? String(event.owned_landing_page_id)
    : "";
  const ownedPageName = event?.owned_landing_page_name
    ? String(event.owned_landing_page_name)
    : "";
  const hasOwnedPage = Boolean(ownedPageId);

  const doc = (event?.landing_document || {}) as Record<string, unknown>;
  const branding = (doc.branding || {}) as Record<string, unknown>;
  const theme = (doc.theme || {}) as Record<string, unknown>;
  const accentHex = normalizeHex(theme.accent_hex, "#4f46e5");
  const pageBg = String(theme.page_bg || "#f4f4f5");

  const sections = useMemo(() => {
    const raw = Array.isArray(doc.sections) ? doc.sections : [];
    return raw.map((sec) => {
      const s = sec as LandingSection;
      return {
        ...s,
        props: mergeSectionProps(s.type, s.props as Record<string, unknown>),
      };
    });
  }, [doc.sections]);

  const visibleSections = useMemo(
    () => sections.filter((section) => !isSectionHidden(section)),
    [sections],
  );

  const live = useLandingEditorLivePreview({
    eventId: event?.id,
    authEvent: event,
    sections,
    branding,
    enabled: landingEnabled && sections.length > 0,
  });

  const eventShareUrl = useMemo(() => {
    if (!landingEnabled || !event?.id) return "";
    return getPublicShareUrl({
      workspaceSlug,
      subdomainEnabled,
      type: "event",
      id: event.id,
    });
  }, [event?.id, landingEnabled, workspaceSlug, subdomainEnabled]);

  const toggleLanding = async (enabled: boolean) => {
    try {
      setToggleBusy(true);
      const lp =
        event?.landing_page && typeof event.landing_page === "object"
          ? { ...event.landing_page }
          : {};
      await apiClient.patch(`/v1/${workspaceId}/events/${event.id}/`, {
        landing_page: { ...lp, enabled },
      });
      toast.success(enabled ? "Landing page enabled" : "Landing page disabled");
      onEventUpdated?.();
    } catch (e) {
      toast.error(e?.message || "Could not update landing page");
    } finally {
      setToggleBusy(false);
    }
  };

  const applyTemplate = async (templateId: string, name?: string) => {
    if (!event?.id || !templateId) return false;
    setTemplateBusy(true);
    try {
      await apiClient.applyEventLandingTemplate(workspaceId, event.id, {
        template_id: templateId,
        name,
      });
      toast.success(
        name ? "Landing page created" : "Landing page updated",
      );
      await mutate(["landing-pages", workspaceId]);
      onEventUpdated?.();
      return true;
    } catch (e) {
      toast.error(e?.message || "Could not apply template");
      return false;
    } finally {
      setTemplateBusy(false);
    }
  };

  const onSelectTemplate = (templateId: string) => {
    if (!templateId) return;
    const nextStarter =
      templates.find((t) => t.id === templateId)?.name || "this template";
    setPendingTemplateId(templateId);
    setLandingPageName(
      (event?.name ? `${String(event.name).trim()} landing` : "") ||
        nextStarter ||
        "Event landing",
    );
    setNameDialogOpen(true);
  };

  const confirmNamedCopy = async () => {
    const name = landingPageName.trim();
    if (!name) {
      toast.error("Enter a landing page name");
      return;
    }
    const ok = await applyTemplate(pendingTemplateId, name);
    if (ok) {
      setNameDialogOpen(false);
      setPendingTemplateId("");
    }
  };

  const confirmChangeTemplate = async () => {
    if (!pendingTemplateId) return;
    if (pendingTemplateId === linkedTemplateId) {
      setChangeDialogOpen(false);
      return;
    }
    const nextStarter =
      templates.find((t) => t.id === pendingTemplateId)?.name || "this template";
    if (
      !window.confirm(
        `Replace "${ownedPageName || event?.name || "this landing page"}" with a copy of "${nextStarter}"? Saved edits on this event will be lost.`,
      )
    ) {
      return;
    }
    const ok = await applyTemplate(pendingTemplateId);
    if (ok) {
      setChangeDialogOpen(false);
      setPendingTemplateId("");
    }
  };

  const copyEventUrl = async () => {
    if (!eventShareUrl) return;
    await navigator.clipboard.writeText(eventShareUrl);
    setCopied(true);
    toast.success("Event link copied");
    setTimeout(() => setCopied(false), 2000);
  };

  const hasLayout = sections.length > 0;
  const hasPage = hasOwnedPage || hasLayout || landingEnabled;
  const pageTitle = hasPage
    ? ownedPageName || String(event?.name || "").trim() || "Event landing"
    : "";

  const displayUrl = eventShareUrl.replace(/^https?:\/\//, "");
  const openEditor = () =>
    router.push(workspacePath(workspaceId, `/${event.id}/landing`));

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="overflow-hidden rounded-xl border border-gray-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex flex-col gap-5 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-orange-100 bg-gradient-to-b from-orange-50 to-orange-100/60 text-orange-600">
              <Globe className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400">
                  Landing page
                </p>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
                    landingEnabled
                      ? "bg-emerald-50 text-emerald-700 ring-emerald-200/80"
                      : "bg-gray-50 text-gray-500 ring-gray-200",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      landingEnabled ? "bg-emerald-500" : "bg-gray-400",
                    )}
                  />
                  {landingEnabled ? "Live" : "Not published"}
                </span>
              </div>
              {hasPage ? (
                <p className="truncate text-[17px] font-semibold tracking-tight text-gray-900">
                  {pageTitle}
                </p>
              ) : (
                <p className="text-sm text-gray-500">
                  Pick a template to create a public page for this event.
                </p>
              )}

              {landingEnabled && eventShareUrl ? (
                <div className="flex max-w-full items-center gap-1 rounded-lg border border-gray-200 bg-gray-50/80 py-1 pl-3 pr-1">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-gray-600">
                    {displayUrl}
                  </span>
                  <button
                    type="button"
                    aria-label="Copy event link"
                    onClick={() => void copyEventUrl()}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-white hover:text-gray-900 hover:shadow-sm"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <a
                    href={eventShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open public page"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-white hover:text-gray-900 hover:shadow-sm"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              ) : null}

              {!hasPage && templates.length > 0 ? (
                <Select
                  value={
                    pendingTemplateId &&
                    templates.some((t) => t.id === pendingTemplateId)
                      ? pendingTemplateId
                      : undefined
                  }
                  disabled={templateBusy}
                  onValueChange={onSelectTemplate}
                >
                  <SelectTrigger className="h-9 max-w-md bg-white text-sm">
                    <SelectValue placeholder="Select a template" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                        {t.is_default ? " (default)" : ""}
                        {t.status === "draft" ? " · Draft" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-start gap-3 lg:items-end">
            <div className="flex items-center gap-2.5 rounded-lg border border-gray-200 px-3 py-2">
              <Label
                htmlFor="landing-enabled-tab"
                className="cursor-pointer text-[13px] font-medium text-gray-700"
              >
                Public page
              </Label>
              <Switch
                id="landing-enabled-tab"
                checked={landingEnabled}
                disabled={toggleBusy}
                onCheckedChange={(v) => void toggleLanding(v)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {hasPage && templates.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="gap-1.5 text-gray-600"
                  disabled={templateBusy}
                  onClick={() => {
                    setPendingTemplateId(linkedTemplateId || "");
                    setChangeDialogOpen(true);
                  }}
                >
                  <LayoutTemplate className="h-3.5 w-3.5" />
                  Change template
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                className="gap-1.5 shadow-sm"
                onClick={openEditor}
              >
                <PencilLine className="h-3.5 w-3.5" />
                Edit landing
              </Button>
            </div>
          </div>
        </div>
      </div>

      {!landingEnabled ? null : !hasLayout ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-gray-300 bg-gray-50/60 px-6 py-14 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-gray-400 shadow-sm ring-1 ring-gray-200">
            <LayoutTemplate className="h-5 w-5" />
          </span>
          <p className="mt-4 text-sm font-semibold text-gray-900">
            This page has no blocks yet
          </p>
          <p className="mt-1 max-w-sm text-[13px] text-gray-500">
            Open the editor to add a hero, event details and a registration form.
          </p>
          <Button type="button" size="sm" className="mt-5" onClick={openEditor}>
            Open editor
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(16,24,40,0.12)]">
          <div className="flex items-center gap-3 border-b border-gray-200/80 bg-gray-50/80 px-4 py-2.5">
            <div className="flex shrink-0 items-center gap-1.5" aria-hidden>
              <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />
            </div>
            <div className="mx-auto flex min-w-0 max-w-md flex-1 items-center justify-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-1 text-xs text-gray-500">
              <Globe className="h-3 w-3 shrink-0 text-gray-400" />
              <span className="truncate">{displayUrl || "Preview"}</span>
            </div>
            {eventShareUrl ? (
              <a
                href={eventShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-600 transition-colors hover:bg-white hover:text-gray-900"
              >
                Open
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              <span className="w-12 shrink-0" aria-hidden />
            )}
          </div>
          {!live ? (
            <div className="flex min-h-[360px] items-center justify-center bg-zinc-50">
              <SectionLoader />
            </div>
          ) : (
            <div style={{ backgroundColor: pageBg }}>
              {visibleSections.map((section) => (
                <div
                  key={section.id}
                  id={sectionDomId(section.anchor_id, section.id)}
                  data-section-type={section.type}
                  className={cn("scroll-mt-[72px]")}
                >
                  <SectionPreviewBlock
                    section={section}
                    accentHex={accentHex}
                    previewLayout="desktop"
                    live={live}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Dialog
        open={nameDialogOpen}
        onOpenChange={(open) => {
          if (templateBusy) return;
          setNameDialogOpen(open);
          if (!open) setPendingTemplateId("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Name this landing page</DialogTitle>
            <DialogDescription>
              A copy of the template will be saved for this event and listed
              under Settings → Landing pages.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="event-landing-page-name">Landing page name</Label>
            <Input
              id="event-landing-page-name"
              value={landingPageName}
              onChange={(e) => setLandingPageName(e.target.value)}
              placeholder="Event landing"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void confirmNamedCopy();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={templateBusy}
              onClick={() => {
                setNameDialogOpen(false);
                setPendingTemplateId("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={templateBusy}
              onClick={() => void confirmNamedCopy()}
            >
              {templateBusy ? "Saving…" : "Create page"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={changeDialogOpen}
        onOpenChange={(open) => {
          if (templateBusy) return;
          setChangeDialogOpen(open);
          if (!open) setPendingTemplateId("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change template</DialogTitle>
            <DialogDescription>
              This replaces the current event landing page with a fresh copy of
              the template. Your saved edits on this event will be lost.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Template</Label>
            <Select
              value={
                pendingTemplateId &&
                templates.some((t) => t.id === pendingTemplateId)
                  ? pendingTemplateId
                  : undefined
              }
              disabled={templateBusy}
              onValueChange={setPendingTemplateId}
            >
              <SelectTrigger className="h-9 bg-white text-sm">
                <SelectValue placeholder="Select a template" />
              </SelectTrigger>
              <SelectContent>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                    {t.is_default ? " (default)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={templateBusy}
              onClick={() => {
                setChangeDialogOpen(false);
                setPendingTemplateId("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={templateBusy || !pendingTemplateId}
              onClick={() => void confirmChangeTemplate()}
            >
              {templateBusy ? "Updating…" : "Replace page"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
