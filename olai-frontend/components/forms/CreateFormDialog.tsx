import { useCallback, useEffect, useState } from "react";
import { ClipboardList, LayoutTemplate, Loader2, Sparkles } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import toast from "react-hot-toast";
import { FieldLabel } from "@/components/settings/settings-entity-ui";
import {
  createResourceDialogContentClass,
  CreateResourceCancelButton,
  CreateResourceChoiceCard,
  CreateResourceChoiceGrid,
  CreateResourceDialogBody,
  CreateResourceDialogFooter,
  CreateResourceDialogHeader,
  CreateResourceSubmitButton,
} from "@/components/settings/create-resource-dialog";
import { captureProductEvent } from "@/lib/posthog-client";

type CreateFormStep = "choose" | "template" | "manual" | "ai";

type FormTemplateRow = {
  key: string;
  label: string;
  description: string;
  module: string;
};

const MODULE_OPTIONS = [
  { id: "leads", label: "Leads" },
  { id: "events", label: "Events" },
  { id: "demo_bookings", label: "Demo bookings" },
] as const;

type CreateFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string | undefined;
  onCreated: (form: { id?: string }) => void;
};

function stepTitle(step: CreateFormStep): string {
  if (step === "ai") return "Create with AI";
  if (step === "manual") return "Create manually";
  if (step === "template") return "Start from template";
  return "Create form";
}

const fieldClass = "h-10 rounded-lg border-gray-200";
const textareaClass = "min-h-[96px] resize-none rounded-lg border-gray-200 text-sm";

export function CreateFormDialog({
  open,
  onOpenChange,
  workspaceId,
  onCreated,
}: CreateFormDialogProps) {
  const [step, setStep] = useState<CreateFormStep>("choose");
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiStatusLoading, setAiStatusLoading] = useState(false);

  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [selectedModule, setSelectedModule] = useState("leads");
  const [prompt, setPrompt] = useState("");
  const [aiError, setAiError] = useState("");

  const [creating, setCreating] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [templates, setTemplates] = useState<FormTemplateRow[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState("");

  const resetState = useCallback(() => {
    setStep("choose");
    setFormName("");
    setFormDesc("");
    setSelectedModule("leads");
    setPrompt("");
    setAiError("");
    setCreating(false);
    setGenerating(false);
    setTemplates([]);
    setSelectedTemplateKey("");
  }, []);

  const handleOpenChange = (next: boolean) => {
    if (!next) resetState();
    onOpenChange(next);
  };

  useEffect(() => {
    if (!open || !workspaceId) return;
    let cancelled = false;
    setAiStatusLoading(true);
    apiClient
      .getFormAiStatus(workspaceId)
      .then((data) => {
        if (!cancelled) setAiAvailable(Boolean(data?.available));
      })
      .catch(() => {
        if (!cancelled) setAiAvailable(false);
      })
      .finally(() => {
        if (!cancelled) setAiStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId]);

  useEffect(() => {
    if (!open || !workspaceId || step !== "template") return;
    let cancelled = false;
    setTemplatesLoading(true);
    apiClient
      .getFormTemplates(workspaceId)
      .then((data) => {
        if (!cancelled) {
          const rows = Array.isArray(data?.templates) ? data.templates : [];
          setTemplates(rows);
          if (rows.length && !selectedTemplateKey) {
            setSelectedTemplateKey(rows[0].key);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setTemplates([]);
      })
      .finally(() => {
        if (!cancelled) setTemplatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId, step]);

  const handleTemplateCreate = async () => {
    if (!selectedTemplateKey || !workspaceId) return;
    setCreating(true);
    try {
      const form = await apiClient.createFormFromTemplate(workspaceId, {
        template_key: selectedTemplateKey,
      });
      const createdId = form?.id != null ? String(form.id) : "";
      captureProductEvent("form_created", {
        workspace_id: workspaceId,
        form_id: createdId || undefined,
        source: "template",
        template_key: selectedTemplateKey,
      });
      toast.success("Form created from template");
      handleOpenChange(false);
      if (createdId) {
        onCreated({ id: createdId });
      }
    } catch (err: unknown) {
      const message =
        (err as { message?: string })?.message ||
        "Could not create form from template.";
      toast.error(message);
    } finally {
      setCreating(false);
    }
  };

  const handleManualCreate = async () => {
    if (!formName.trim()) return;
    setCreating(true);
    try {
      const form = await apiClient.createForm(workspaceId, {
        name: formName.trim(),
        description: formDesc.trim(),
        module: selectedModule,
      });
      const createdId = form?.id != null ? String(form.id) : "";
      captureProductEvent("form_created", {
        workspace_id: workspaceId,
        form_id: createdId || undefined,
        source: "manual",
        module: selectedModule,
      });
      handleOpenChange(false);
      if (createdId) {
        onCreated({ id: createdId });
      }
    } finally {
      setCreating(false);
    }
  };

  const handleAiGenerate = async () => {
    if (!prompt.trim() || prompt.trim().length < 10) return;
    setGenerating(true);
    setAiError("");
    try {
      const form = await apiClient.generateFormFromPrompt(workspaceId, {
        prompt: prompt.trim(),
        module: selectedModule,
      });
      const createdId = form?.id != null ? String(form.id) : "";
      captureProductEvent("form_created", {
        workspace_id: workspaceId,
        form_id: createdId || undefined,
        source: "ai",
        module: selectedModule,
      });
      toast.success("Form created");
      handleOpenChange(false);
      if (createdId) {
        window.setTimeout(() => onCreated({ id: createdId }), 0);
      } else {
        toast.error("Form created but could not open the editor.");
      }
    } catch (err: unknown) {
      const message =
        (err as { message?: string })?.message ||
        "Could not generate form. Please try again.";
      setAiError(message);
    } finally {
      setGenerating(false);
    }
  };

  const goBack = () => {
    setStep("choose");
    setAiError("");
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={createResourceDialogContentClass}>
        <CreateResourceDialogHeader
          title={stepTitle(step)}
          showBack={step !== "choose"}
          onBack={goBack}
        />

        <CreateResourceDialogBody centered={step === "choose"}>
          {step === "choose" ? (
            <CreateResourceChoiceGrid>
              <CreateResourceChoiceCard
                icon={Sparkles}
                title="Create with AI"
                description="Describe your form and we generate fields."
                disabled={aiStatusLoading || !aiAvailable}
                onClick={() => setStep("ai")}
                iconClassName="bg-primary/10 text-primary"
              />
              <CreateResourceChoiceCard
                icon={ClipboardList}
                title="Start from template"
                description="Event registration or meetup RSVP — preconfigured."
                onClick={() => setStep("template")}
                iconClassName="bg-emerald-50 text-emerald-700"
              />
              <CreateResourceChoiceCard
                icon={LayoutTemplate}
                title="Create manually"
                description="Start blank and add fields yourself."
                onClick={() => setStep("manual")}
              />
            </CreateResourceChoiceGrid>
          ) : null}

          {step === "template" ? (
            <div className="space-y-3">
              {templatesLoading ? (
                <div className="flex items-center justify-center py-10 text-sm text-gray-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading templates…
                </div>
              ) : templates.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">
                  No templates available.
                </p>
              ) : (
                <div className="space-y-2">
                  {templates.map((tpl) => {
                    const selected = selectedTemplateKey === tpl.key;
                    return (
                      <button
                        key={tpl.key}
                        type="button"
                        onClick={() => setSelectedTemplateKey(tpl.key)}
                        className={`w-full rounded-xl border px-4 py-3 text-left transition-colors ${
                          selected
                            ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                            : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                        }`}
                      >
                        <p className="text-sm font-semibold text-gray-900">{tpl.label}</p>
                        <p className="mt-0.5 text-xs text-gray-500 leading-snug">
                          {tpl.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {step === "manual" ? (
            <div className="space-y-4">
              <div>
                <FieldLabel htmlFor="form-name">Name</FieldLabel>
                <Input
                  id="form-name"
                  placeholder="e.g. Event registration"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className={fieldClass}
                  autoFocus
                />
              </div>
              <div>
                <FieldLabel htmlFor="form-desc">Description</FieldLabel>
                <Textarea
                  id="form-desc"
                  placeholder="Optional"
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  rows={3}
                  className={textareaClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="form-module">Module</FieldLabel>
                <Select value={selectedModule} onValueChange={setSelectedModule}>
                  <SelectTrigger id="form-module" className={fieldClass}>
                    <SelectValue placeholder="Select module" />
                  </SelectTrigger>
                  <SelectContent>
                    {MODULE_OPTIONS.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          ) : null}

          {step === "ai" ? (
            <div className="space-y-4">
              <div>
                <FieldLabel htmlFor="form-prompt">Prompt</FieldLabel>
                <Textarea
                  id="form-prompt"
                  placeholder="e.g. Booth lead capture with name, email, company, and demo request"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={5}
                  className={textareaClass}
                  autoFocus
                />
              </div>
              <div>
                <FieldLabel htmlFor="form-ai-module">Module</FieldLabel>
                <Select value={selectedModule} onValueChange={setSelectedModule}>
                  <SelectTrigger id="form-ai-module" className={fieldClass}>
                    <SelectValue placeholder="Select module" />
                  </SelectTrigger>
                  <SelectContent>
                    {MODULE_OPTIONS.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {aiError ? (
                <p className="text-sm text-red-600">{aiError}</p>
              ) : null}
            </div>
          ) : null}
        </CreateResourceDialogBody>

        {step === "template" ? (
          <CreateResourceDialogFooter>
            <CreateResourceCancelButton
              onClick={() => handleOpenChange(false)}
              disabled={creating}
            />
            <CreateResourceSubmitButton
              onClick={handleTemplateCreate}
              disabled={!selectedTemplateKey || creating || templatesLoading}
            >
              {creating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating…
                </>
              ) : (
                "Create form"
              )}
            </CreateResourceSubmitButton>
          </CreateResourceDialogFooter>
        ) : null}

        {step === "manual" ? (
          <CreateResourceDialogFooter>
            <CreateResourceCancelButton
              onClick={() => handleOpenChange(false)}
              disabled={creating}
            />
            <CreateResourceSubmitButton
              onClick={handleManualCreate}
              disabled={!formName.trim() || creating}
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

        {step === "ai" ? (
          <CreateResourceDialogFooter>
            <CreateResourceCancelButton
              onClick={() => handleOpenChange(false)}
              disabled={generating}
            />
            <CreateResourceSubmitButton
              onClick={handleAiGenerate}
              disabled={prompt.trim().length < 10 || generating}
            >
              {generating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Generating…
                </>
              ) : (
                <>
                  <Sparkles className="mr-2 h-4 w-4" />
                  Generate
                </>
              )}
            </CreateResourceSubmitButton>
          </CreateResourceDialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
