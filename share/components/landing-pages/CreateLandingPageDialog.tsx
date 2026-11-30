import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/router";
import { FileText, LayoutTemplate, Loader2, Sparkles } from "lucide-react";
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

type CreateLandingStep = "choose" | "template" | "template_form" | "manual" | "ai";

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

const PROMPT_MAX_LENGTH = 2000;
const PROMPT_MIN_LENGTH = 10;

const AI_SUGGESTIONS = [
  "Conference with 3 speakers, timeline schedule, and registration CTA",
  "Product launch page with split hero, testimonials, and book-a-demo",
  "Trade show booth page with giveaways and book-a-demo",
  "Booth traffic generator with QR rewards, experience panels, and venue map",
  "Webinar landing with resources download and Calendly embed",
];

const GENERATING_PHRASES = [
  "Generating your landing page",
  "Building hero and sections",
  "Applying theme and colors",
  "Writing page copy",
  "Almost ready",
];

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
    step === "choose" && "max-w-[720px]",
    step === "template" && "max-w-[820px]",
    (step === "ai" || step === "manual" || step === "template_form") && "max-w-[520px]",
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
  disabled = false,
  onClick,
  iconClassName,
}: {
  icon: typeof LayoutTemplate;
  title: string;
  description: string;
  disabled?: boolean;
  onClick: () => void;
  iconClassName?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group flex min-h-[148px] flex-col rounded-xl border px-4 py-4 text-left transition-all duration-200",
        disabled
          ? "cursor-not-allowed border-gray-100 bg-gray-50/60 opacity-60"
          : "border-gray-200/90 bg-white hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md",
      )}
    >
      <span
        className={cn(
          "mb-3 flex h-10 w-10 items-center justify-center rounded-xl",
          iconClassName ?? "bg-gray-100 text-gray-600",
        )}
      >
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="text-sm font-semibold text-gray-900">{title}</span>
      <span className="mt-1.5 flex-1 text-xs leading-relaxed text-gray-500">{description}</span>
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

function useTypewriterPhrases(phrases: string[], active: boolean) {
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [charIndex, setCharIndex] = useState(0);
  const [display, setDisplay] = useState("");

  useEffect(() => {
    if (!active) {
      setPhraseIndex(0);
      setCharIndex(0);
      setDisplay("");
      return;
    }

    const phrase = phrases[phraseIndex] ?? phrases[0];
    if (charIndex < phrase.length) {
      const timer = window.setTimeout(() => {
        setDisplay(phrase.slice(0, charIndex + 1));
        setCharIndex((c) => c + 1);
      }, 38);
      return () => window.clearTimeout(timer);
    }

    const timer = window.setTimeout(() => {
      setPhraseIndex((i) => (i + 1) % phrases.length);
      setCharIndex(0);
      setDisplay("");
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [active, phraseIndex, charIndex, phrases]);

  return display;
}

function stepTitle(step: CreateLandingStep): string {
  if (step === "ai") return "Create with AI";
  if (step === "manual") return "Start blank";
  if (step === "template") return "Choose a template";
  if (step === "template_form") return "Name your template";
  return "Create landing page";
}

function AiGeneratingOverlay({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-5 px-6">
      <span className="relative flex h-16 w-16 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-2xl bg-primary/15" />
        <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Sparkles className="h-8 w-8 animate-pulse" />
        </span>
      </span>
      <p className="min-h-[28px] text-center text-base font-medium text-white">
        {text}
        <span className="ml-0.5 inline-block animate-pulse text-orange-300">
          |
        </span>
      </p>
    </div>
  );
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
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiStatusLoading, setAiStatusLoading] = useState(false);
  const [builtinTemplates, setBuiltinTemplates] = useState<BuiltinTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string | null>(null);

  const [pageName, setPageName] = useState("");
  const [description, setDescription] = useState("");
  const [asDefault, setAsDefault] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [aiError, setAiError] = useState("");

  const [creating, setCreating] = useState(false);
  const [generating, setGenerating] = useState(false);

  const generatingText = useTypewriterPhrases(GENERATING_PHRASES, generating);
  const busy = creating || generating;

  const resetState = useCallback(() => {
    setStep("choose");
    setPageName("");
    setDescription("");
    setAsDefault(false);
    setPrompt("");
    setAiError("");
    setSelectedTemplateKey(null);
    setCreating(false);
    setGenerating(false);
  }, []);

  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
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
    setAiStatusLoading(true);
    setTemplatesLoading(true);
    Promise.all([
      apiClient.getLandingAiStatus(effectiveWorkspaceId),
      apiClient.getBuiltinLandingTemplates(effectiveWorkspaceId),
    ])
      .then(([aiData, templateData]) => {
        if (cancelled) return;
        setAiAvailable(Boolean(aiData?.available));
        const rows = Array.isArray(templateData?.templates) ? templateData.templates : [];
        setBuiltinTemplates(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setAiAvailable(false);
          setBuiltinTemplates([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAiStatusLoading(false);
          setTemplatesLoading(false);
        }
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

  const handleAiGenerate = async () => {
    const trimmed = prompt.trim();
    if (
      !trimmed ||
      trimmed.length < PROMPT_MIN_LENGTH ||
      trimmed.length > PROMPT_MAX_LENGTH ||
      !effectiveWorkspaceId
    ) {
      return;
    }
    setGenerating(true);
    setAiError("");
    try {
      const lp = await apiClient.generateLandingFromPrompt(effectiveWorkspaceId, {
        prompt: trimmed,
        is_default: asDefault,
      });
      const createdId = lp?.id != null ? String(lp.id) : "";
      if (createdId) {
        toast.success("Landing page created");
        openEditor(createdId);
      } else {
        toast.error("Landing page created but could not open the editor.");
        handleOpenChange(false);
      }
    } catch (err: unknown) {
      const message =
        (err as { message?: string })?.message ||
        "Could not generate landing page. Please try again.";
      setAiError(message);
      setGenerating(false);
    }
  };

  const promptLength = prompt.length;
  const promptTooShort = prompt.trim().length < PROMPT_MIN_LENGTH;
  const promptTooLong = promptLength > PROMPT_MAX_LENGTH;

  const goBack = () => {
    if (step === "template_form") {
      setStep("template");
      return;
    }
    setStep("choose");
    setAiError("");
    setSelectedTemplateKey(null);
  };

  const pickTemplate = (tpl: BuiltinTemplate) => {
    setSelectedTemplateKey(tpl.key);
    if (!pageName.trim()) setPageName(tpl.name);
    if (!description.trim()) setDescription(tpl.description);
    setStep("template_form");
  };

  return (
    <>
      <Dialog open={open && !generating} onOpenChange={handleOpenChange}>
        <DialogContent className={landingDialogClass(step)}>
          <CreateResourceDialogHeader
            title={stepTitle(step)}
            showBack={step !== "choose"}
            onBack={goBack}
          />

          <CreateResourceDialogBody centered={false}>
            {step === "choose" ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-500">
                  Pick how you want to start — use a preset, AI, or an empty canvas.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <LandingChoiceCard
                    icon={LayoutTemplate}
                    title="Start from template"
                    description="Conference, webinar, product launch, and more."
                    onClick={() => setStep("template")}
                  />
                  <LandingChoiceCard
                    icon={Sparkles}
                    title="Create with AI"
                    description="Describe sections, theme, and copy."
                    disabled={aiStatusLoading || !aiAvailable}
                    onClick={() => setStep("ai")}
                    iconClassName="bg-primary/10 text-primary"
                  />
                  <LandingChoiceCard
                    icon={FileText}
                    title="Start blank"
                    description="Empty canvas — add blocks yourself."
                    onClick={() => setStep("manual")}
                  />
                </div>
              </div>
            ) : null}

            {step === "template" ? (
              <div className="space-y-4">
                <p className="text-sm text-gray-500">
                  Choose a starting layout. You can customize every section after creating.
                </p>
                {templatesLoading ? (
                  <div className="flex min-h-[200px] items-center justify-center">
                    <p className="text-sm text-gray-500">Loading templates…</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {builtinTemplates.map((tpl) => (
                      <LandingTemplateCard key={tpl.key} tpl={tpl} onClick={() => pickTemplate(tpl)} />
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

            {step === "ai" ? (
              <div className="space-y-4">
                <div>
                  <FieldLabel htmlFor="lp-prompt">Prompt</FieldLabel>
                  <Textarea
                    id="lp-prompt"
                    placeholder="e.g. Conference page with hero, speakers, schedule, and registration"
                    value={prompt}
                    onChange={(e) =>
                      setPrompt(e.target.value.slice(0, PROMPT_MAX_LENGTH))
                    }
                    maxLength={PROMPT_MAX_LENGTH}
                    rows={5}
                    className={textareaClass}
                    autoFocus
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-gray-500">
                    <span>Min {PROMPT_MIN_LENGTH} characters</span>
                    <span
                      className={cn(
                        "tabular-nums font-medium",
                        promptTooLong && "text-red-600",
                      )}
                    >
                      {promptLength} / {PROMPT_MAX_LENGTH}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {AI_SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPrompt(s)}
                      className="rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs text-gray-600 transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <CreateResourceCheckboxField
                  id="lp-ai-default"
                  checked={asDefault}
                  onChange={setAsDefault}
                  label="Set as default template"
                  description="New events copy this layout when they are created."
                />
                {aiError ? <p className="text-sm text-red-600">{aiError}</p> : null}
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

          {step === "ai" ? (
            <CreateResourceDialogFooter>
              <CreateResourceCancelButton onClick={() => handleOpenChange(false)} />
              <CreateResourceSubmitButton
                onClick={handleAiGenerate}
                disabled={promptTooShort || promptTooLong}
              >
                <Sparkles className="mr-2 h-4 w-4" />
                Generate
              </CreateResourceSubmitButton>
            </CreateResourceDialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>

      {generating && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-[2px]"
              aria-live="polite"
              aria-busy="true"
            >
              <AiGeneratingOverlay text={generatingText} />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
