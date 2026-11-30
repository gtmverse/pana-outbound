import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { FileText, LayoutTemplate, Loader2 } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";
import { FieldLabel } from "@/components/settings/settings-entity-ui";
import {
  CreateResourceCancelButton,
  CreateResourceCheckboxField,
  CreateResourceDialogBody,
  CreateResourceDialogFooter,
  CreateResourceDialogHeader,
  CreateResourceSubmitButton,
} from "@/components/settings/create-resource-dialog";

type CreateLandingStep = "choose" | "template" | "template_form" | "manual";

type BuiltinTemplate = {
  key: string;
  name: string;
  description: string;
  is_default?: boolean;
};

type CreateLandingPageDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string | undefined;
  onCreated: (landingPage: { id?: string }) => void;
};

const TEMPLATE_ACCENTS: Record<string, string> = {
  product_launch_hub: "#F97316",
  meeting_accelerator: "#0052CC",
  booth_traffic_generator: "#00A651",
  speaker_spotlight: "#5D3FD3",
  giveaway_focused: "#D63384",
  conference_summit: "#6366F1",
  executive_dinner: "#2D6A4F",
  workshop_training: "#0052CC",
  community_meetup: "#FF5722",
  saas_conference: "#5D3FD3",
};

const landingDialogClass = (step: CreateLandingStep) =>
  cn(
    "flex max-h-[min(92vh,720px)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/90 p-0 shadow-xl",
    step === "choose" && "max-w-[560px]",
    step === "template" && "max-w-[820px]",
    (step === "manual" || step === "template_form") && "max-w-[480px]",
  );

function TemplatePreviewMock({ accent, templateKey }: { accent: string; templateKey: string }) {
  return (
    <div
      className="relative mb-3 h-[92px] overflow-hidden rounded-lg border border-gray-100"
      aria-hidden
    >
      {templateKey === "meeting_accelerator" ? (
        <div className="flex h-full">
          <div className="flex flex-1 flex-col justify-end p-2.5" style={{ background: "#000D21" }}>
            <div className="h-1.5 w-4/5 rounded-sm bg-white/85" />
            <div className="mt-1 h-1 w-1/2 rounded-sm bg-white/35" />
            <div className="mt-2 h-3 w-11 rounded-sm" style={{ background: accent }} />
          </div>
          <div className="w-[40%] bg-zinc-300/80" />
        </div>
      ) : templateKey === "booth_traffic_generator" ? (
        <div className="flex h-full flex-col" style={{ background: "#0A1A1A" }}>
          <div className="flex flex-1 items-end justify-between px-2.5 pb-2">
            <div>
              <div className="h-1 w-8 rounded-sm bg-white/40" />
              <div className="mt-1 text-[15px] font-bold leading-none text-white">B12</div>
            </div>
            <div className="h-5 w-14 rounded-sm" style={{ background: accent }} />
          </div>
          <div className="grid grid-cols-2 gap-1 border-t border-white/10 bg-white p-1.5">
            <div className="h-6 rounded-sm" style={{ background: `${accent}22` }} />
            <div className="h-6 rounded-sm bg-zinc-100" />
          </div>
        </div>
      ) : templateKey === "speaker_spotlight" ? (
        <div className="flex h-full items-center gap-2.5 px-2.5" style={{ background: "#F3EFFF" }}>
          <div className="h-12 w-12 shrink-0 rounded-full bg-zinc-300" />
          <div className="min-w-0 flex-1">
            <div className="h-1.5 w-4/5 rounded-sm bg-zinc-400/70" />
            <div className="mt-1.5 h-1 w-2/3 rounded-sm bg-zinc-300" />
            <div className="mt-2 h-3 w-16 rounded-sm" style={{ background: accent }} />
          </div>
        </div>
      ) : templateKey === "product_launch_hub" ? (
        <div className="flex h-full flex-col p-2" style={{ background: "#FBF9F7" }}>
          <div className="h-2.5 w-12 rounded-sm" style={{ background: `${accent}33` }} />
          <div className="mt-1.5 h-1.5 w-3/4 rounded-sm bg-zinc-400/70" />
          <div className="mt-auto grid grid-cols-2 gap-1">
            <div className="h-7 rounded-sm bg-white shadow-sm ring-1 ring-zinc-100" />
            <div className="h-7 rounded-sm bg-white shadow-sm ring-1 ring-zinc-100" />
          </div>
        </div>
      ) : templateKey === "giveaway_focused" ? (
        <div className="flex h-full flex-col p-2" style={{ background: "#FFF0F5" }}>
          <div className="h-1.5 w-2/3 rounded-sm bg-zinc-400/70" />
          <div className="mt-auto grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 rounded-sm bg-white shadow-sm ring-1 ring-zinc-100">
                <div className="mx-auto mt-1.5 h-4 w-4 rounded-sm" style={{ background: `${accent}44` }} />
              </div>
            ))}
          </div>
        </div>
      ) : templateKey === "conference_summit" ? (
        <div className="flex h-full flex-col justify-end p-2.5" style={{ background: "#0A0A12" }}>
          <div className="h-1.5 w-3/4 rounded-sm bg-white/85" />
          <div className="mt-1 h-1 w-1/2 rounded-sm bg-white/35" />
          <div className="mt-2 flex gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-5 flex-1 rounded-sm bg-white/15" />
            ))}
          </div>
        </div>
      ) : templateKey === "executive_dinner" ? (
        <div
          className="flex h-full flex-col justify-end p-2.5"
          style={{ background: "linear-gradient(180deg, #1B4332 0%, #0D2818 100%)" }}
        >
          <div className="h-1.5 w-2/3 rounded-sm bg-white/85" />
          <div className="mt-1 h-1 w-1/2 rounded-sm bg-white/35" />
          <div className="mt-2 h-3 w-20 rounded-sm" style={{ background: accent }} />
        </div>
      ) : templateKey === "workshop_training" ? (
        <div className="flex h-full gap-2 p-2" style={{ background: "#F0F7FF" }}>
          <div className="flex flex-1 flex-col justify-center gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-1">
                <div className="h-2 w-2 shrink-0 rounded-sm" style={{ background: `${accent}55` }} />
                <div className="h-1 flex-1 rounded-sm bg-zinc-300" />
              </div>
            ))}
          </div>
          <div className="w-[38%] rounded-sm bg-white shadow-sm ring-1 ring-zinc-100" />
        </div>
      ) : templateKey === "community_meetup" ? (
        <div className="flex h-full flex-col p-2" style={{ background: "#FFF5F2" }}>
          <div className="h-1.5 w-3/5 rounded-sm bg-zinc-400/70" />
          <div className="mt-auto flex justify-between gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1">
                <div className="h-5 w-5 rounded-full" style={{ background: `${accent}33` }} />
                <div className="h-1 w-full rounded-sm bg-zinc-200" />
              </div>
            ))}
          </div>
        </div>
      ) : templateKey === "saas_conference" ? (
        <div
          className="flex h-full flex-col justify-end p-2"
          style={{ background: "linear-gradient(180deg, #3b2a8a 0%, #0A0618 100%)" }}
        >
          <div className="mx-auto h-1.5 w-1/2 rounded-sm bg-white/85" />
          <div className="mx-auto mt-1 h-1 w-2/5 rounded-sm bg-white/35" />
          <div className="mt-2 grid grid-cols-5 gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-6 rounded-sm bg-white/15" />
            ))}
          </div>
        </div>
      ) : (
        <div className="h-full bg-gradient-to-b from-gray-50 to-white p-2.5">
          <div className="h-1.5 w-full rounded-full" style={{ background: accent }} />
          <div className="mt-2 h-2 w-3/4 rounded bg-gray-200/90" />
          <div className="mt-1.5 grid grid-cols-3 gap-1">
            <div className="h-6 rounded bg-gray-100" />
            <div className="h-6 rounded bg-gray-100" />
            <div className="h-6 rounded bg-gray-100" />
          </div>
        </div>
      )}
    </div>
  );
}

function LandingChoiceCard({
  icon: Icon,
  title,
  description,
  onClick,
  iconClassName,
  recommended = false,
}: {
  icon: typeof LayoutTemplate;
  title: string;
  description: string;
  onClick: () => void;
  iconClassName?: string;
  recommended?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative flex min-h-[168px] flex-col rounded-2xl border bg-white px-5 py-5 text-left transition-all duration-200",
        "border-gray-200/90 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
      )}
    >
      {recommended ? (
        <span className="absolute right-3 top-3 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
          Recommended
        </span>
      ) : null}
      <span
        className={cn(
          "mb-4 flex h-11 w-11 items-center justify-center rounded-xl",
          iconClassName ?? "bg-gray-100 text-gray-600",
        )}
      >
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-gray-900">
        {title}
      </span>
      <span className="mt-2 flex-1 text-sm leading-relaxed text-gray-500">
        {description}
      </span>
      <span className="mt-4 text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">
        Continue →
      </span>
    </button>
  );
}

function LandingTemplateCard({
  tpl,
  onClick,
}: {
  tpl: BuiltinTemplate;
  onClick: () => void;
}) {
  const accent = TEMPLATE_ACCENTS[tpl.key] ?? "#4f46e5";
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full flex-col rounded-xl border border-gray-200/90 bg-white p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
    >
      <TemplatePreviewMock accent={accent} templateKey={tpl.key} />
      <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">{tpl.name}</p>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-gray-500">
            {tpl.description}
          </p>
        </div>
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-gray-300 transition-colors group-hover:bg-primary/5 group-hover:text-primary">
          →
        </span>
      </div>
    </button>
  );
}

function stepTitle(step: CreateLandingStep): string {
  if (step === "manual") return "Start blank";
  if (step === "template") return "Choose a template";
  if (step === "template_form") return "Name your page";
  return "Create landing page";
}

function stepSubtitle(step: CreateLandingStep): string | null {
  if (step === "choose") {
    return "Choose a starting point for your page.";
  }
  if (step === "template") {
    return "Pick a layout — you can customize every section after creating.";
  }
  if (step === "manual") {
    return "Create an empty canvas and add blocks yourself.";
  }
  if (step === "template_form") {
    return "Give this page a name before opening the builder.";
  }
  return null;
}

const fieldClass = "h-10 rounded-lg border-gray-200";
const textareaClass = "min-h-[96px] resize-none rounded-lg border-gray-200 text-sm";

const BLANK_SCHEMA = {
  version: 1,
  branding: { favicon_url: "", site_title: "" },
  theme: { accent_hex: "#4f46e5", page_bg: "#f4f4f5", heading_font: "", body_font: "" },
  share_utm: {
    utm_source: "",
    utm_medium: "",
    utm_campaign: "",
    utm_term: "",
    utm_content: "",
  },
  seo: { meta_title: "", meta_description: "", og_image_url: "", noindex: false },
  sections: [],
};

export function CreateLandingPageDialog({
  open,
  onOpenChange,
  workspaceId,
  onCreated,
}: CreateLandingPageDialogProps) {
  const router = useRouter();
  const routeWorkspaceId = useWorkspaceId();
  const effectiveWorkspaceId = workspaceId || routeWorkspaceId;

  const [step, setStep] = useState<CreateLandingStep>("choose");
  const [builtinTemplates, setBuiltinTemplates] = useState<BuiltinTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string | null>(null);

  const [pageName, setPageName] = useState("");
  const [description, setDescription] = useState("");
  const [asDefault, setAsDefault] = useState(false);
  const [creating, setCreating] = useState(false);

  const resetState = useCallback(() => {
    setStep("choose");
    setPageName("");
    setDescription("");
    setAsDefault(false);
    setSelectedTemplateKey(null);
    setCreating(false);
  }, []);

  const handleOpenChange = (next: boolean) => {
    if (!next && creating) return;
    if (!next) resetState();
    onOpenChange(next);
  };

  const openEditor = useCallback(
    (createdId: string) => {
      if (!effectiveWorkspaceId) {
        toast.error("Could not open editor — workspace not found.");
        return;
      }
      const editorPath = workspacePath(
        effectiveWorkspaceId,
        `/settings/landing-pages/${createdId}`,
      );
      onCreated({ id: createdId });
      resetState();
      onOpenChange(false);
      void router.push(editorPath);
    },
    [effectiveWorkspaceId, onCreated, onOpenChange, resetState, router],
  );

  useEffect(() => {
    if (!open || !effectiveWorkspaceId) return;
    let cancelled = false;
    setTemplatesLoading(true);
    apiClient
      .getBuiltinLandingTemplates(effectiveWorkspaceId)
      .then((templateData) => {
        if (cancelled) return;
        const rows = Array.isArray(templateData?.templates) ? templateData.templates : [];
        setBuiltinTemplates(rows);
      })
      .catch(() => {
        if (!cancelled) setBuiltinTemplates([]);
      })
      .finally(() => {
        if (!cancelled) setTemplatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, effectiveWorkspaceId]);

  const handleManualCreate = async () => {
    if (!pageName.trim() || !effectiveWorkspaceId) return;
    setCreating(true);
    try {
      const lp = await apiClient.createLandingPage(effectiveWorkspaceId, {
        name: pageName.trim(),
        description: description.trim(),
        is_default: asDefault,
        schema: BLANK_SCHEMA,
      });
      const createdId = lp?.id != null ? String(lp.id) : "";
      if (createdId) {
        openEditor(createdId);
      } else {
        toast.error("Landing page created but could not open the editor.");
        handleOpenChange(false);
      }
    } finally {
      setCreating(false);
    }
  };

  const handleTemplateCreate = async () => {
    if (!pageName.trim() || !selectedTemplateKey || !effectiveWorkspaceId) return;
    setCreating(true);
    try {
      const lp = await apiClient.createLandingPage(effectiveWorkspaceId, {
        name: pageName.trim(),
        description: description.trim(),
        is_default: asDefault,
        template_key: selectedTemplateKey,
      });
      const createdId = lp?.id != null ? String(lp.id) : "";
      if (createdId) {
        openEditor(createdId);
      } else {
        toast.error("Landing page created but could not open the editor.");
        handleOpenChange(false);
      }
    } finally {
      setCreating(false);
    }
  };

  const goBack = () => {
    if (step === "template_form") {
      setStep("template");
      return;
    }
    setStep("choose");
    setSelectedTemplateKey(null);
  };

  const pickTemplate = (tpl: BuiltinTemplate) => {
    setSelectedTemplateKey(tpl.key);
    if (!pageName.trim()) setPageName(tpl.name);
    if (!description.trim()) setDescription(tpl.description);
    setStep("template_form");
  };

  const subtitle = stepSubtitle(step);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={landingDialogClass(step)}>
        <CreateResourceDialogHeader
          title={stepTitle(step)}
          showBack={step !== "choose"}
          onBack={goBack}
        />

        <CreateResourceDialogBody centered={false}>
          {subtitle ? (
            <p className="mb-5 text-sm leading-relaxed text-gray-500">{subtitle}</p>
          ) : null}

          {step === "choose" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <LandingChoiceCard
                icon={LayoutTemplate}
                title="Start from template"
                description="Conference, webinar, product launch, and more ready-made layouts."
                onClick={() => setStep("template")}
                iconClassName="bg-primary/10 text-primary"
                recommended
              />
              <LandingChoiceCard
                icon={FileText}
                title="Start blank"
                description="Empty canvas — add sections and blocks yourself."
                onClick={() => setStep("manual")}
                iconClassName="bg-gray-100 text-gray-700"
              />
            </div>
          ) : null}

          {step === "template" ? (
            <div>
              {templatesLoading ? (
                <div className="flex min-h-[200px] items-center justify-center">
                  <p className="flex items-center gap-2 text-sm text-gray-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading templates…
                  </p>
                </div>
              ) : builtinTemplates.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-6 py-12 text-center">
                  <p className="text-sm text-gray-500">No templates available right now.</p>
                  <button
                    type="button"
                    onClick={() => setStep("manual")}
                    className="mt-3 text-sm font-medium text-primary hover:underline"
                  >
                    Start blank instead
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {builtinTemplates.map((tpl) => (
                    <LandingTemplateCard
                      key={tpl.key}
                      tpl={tpl}
                      onClick={() => pickTemplate(tpl)}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {step === "template_form" || step === "manual" ? (
            <div className="space-y-4">
              {step === "template_form" && selectedTemplateKey ? (
                <div className="rounded-xl border border-primary/15 bg-primary/[0.04] px-4 py-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-primary/80">
                    Selected template
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-gray-900">
                    {builtinTemplates.find((t) => t.key === selectedTemplateKey)?.name ??
                      selectedTemplateKey}
                  </p>
                </div>
              ) : null}
              <div>
                <FieldLabel htmlFor="lp-name">Name</FieldLabel>
                <Input
                  id="lp-name"
                  placeholder="e.g. Product launch"
                  value={pageName}
                  onChange={(e) => setPageName(e.target.value)}
                  className={fieldClass}
                  autoFocus
                />
              </div>
              <div>
                <FieldLabel htmlFor="lp-desc">Description</FieldLabel>
                <Textarea
                  id="lp-desc"
                  placeholder="Optional"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  className={textareaClass}
                />
              </div>
              <CreateResourceCheckboxField
                id="lp-default"
                checked={asDefault}
                onChange={setAsDefault}
                label="Set as default template"
                description="New events copy this layout when they are created."
              />
            </div>
          ) : null}
        </CreateResourceDialogBody>

        {step === "manual" ? (
          <CreateResourceDialogFooter>
            <CreateResourceCancelButton
              onClick={() => handleOpenChange(false)}
              disabled={creating}
            />
            <CreateResourceSubmitButton
              onClick={handleManualCreate}
              disabled={!pageName.trim() || creating}
            >
              {creating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating…
                </>
              ) : (
                "Create"
              )}
            </CreateResourceSubmitButton>
          </CreateResourceDialogFooter>
        ) : null}

        {step === "template_form" ? (
          <CreateResourceDialogFooter>
            <CreateResourceCancelButton
              onClick={() => handleOpenChange(false)}
              disabled={creating}
            />
            <CreateResourceSubmitButton
              onClick={handleTemplateCreate}
              disabled={!pageName.trim() || !selectedTemplateKey || creating}
            >
              {creating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating…
                </>
              ) : (
                "Create from template"
              )}
            </CreateResourceSubmitButton>
          </CreateResourceDialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
