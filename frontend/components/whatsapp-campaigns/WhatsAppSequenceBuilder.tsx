import React, { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, Users } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa6";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ListInput } from "@/components/outbound/outbound-ui";
import { cn } from "@/lib/utils";

/**
 * A WhatsApp step sends one Meta-approved template. Variables fill the
 * template's {{1}}, {{2}}… placeholders in order: each entry is a prospect
 * field name (e.g. `first_name`, `company`) or `text:<literal>`.
 */
export type WhatsAppStep = {
  id: string;
  step_order: number;
  template_name: string;
  language_code: string;
  body_variables: string[];
  header_variables: string[];
  delay_days: number;
  delay_hours: number;
  delay_minutes: number;
  is_enabled: boolean;
};

const VARIABLE_HINT =
  "One per placeholder, in order. Use a prospect field (first_name, company, job_title) or text:Your literal.";

function stepsUrl(workspaceId: string, campaignId: string) {
  return `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/steps/`;
}

function waitSummary(step: WhatsAppStep, index: number) {
  const d = Number(step.delay_days) || 0;
  const h = Number(step.delay_hours) || 0;
  const m = Number(step.delay_minutes) || 0;
  if (!d && !h && !m) return index === 0 ? "Sends as soon as someone is enrolled" : "Sends right after the previous message";
  const parts = [d ? `${d}d` : "", h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
  return index === 0 ? `Waits ${parts} after enrolment` : `Waits ${parts} after the previous message`;
}

function StepEditor({
  step,
  index,
  total,
  canManage,
  onSave,
  onDelete,
  onMove,
}: {
  step: WhatsAppStep;
  index: number;
  total: number;
  canManage: boolean;
  onSave: (patch: Partial<WhatsAppStep>) => Promise<void>;
  onDelete: () => Promise<void>;
  onMove: (direction: "up" | "down") => Promise<void>;
}) {
  const [draft, setDraft] = useState<WhatsAppStep>(step);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(step), [step]);

  const dirty =
    draft.template_name !== step.template_name ||
    draft.language_code !== step.language_code ||
    JSON.stringify(draft.body_variables) !== JSON.stringify(step.body_variables) ||
    JSON.stringify(draft.header_variables) !== JSON.stringify(step.header_variables) ||
    Number(draft.delay_days) !== Number(step.delay_days) ||
    Number(draft.delay_hours) !== Number(step.delay_hours) ||
    Number(draft.delay_minutes) !== Number(step.delay_minutes);

  const save = async () => {
    if (!draft.template_name.trim()) {
      toast.error("Enter the approved template name");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        template_name: draft.template_name.trim(),
        language_code: draft.language_code.trim() || "en",
        body_variables: draft.body_variables,
        header_variables: draft.header_variables,
        delay_days: Number(draft.delay_days) || 0,
        delay_hours: Number(draft.delay_hours) || 0,
        delay_minutes: Number(draft.delay_minutes) || 0,
      });
    } finally {
      setSaving(false);
    }
  };

  const num = (key: "delay_days" | "delay_hours" | "delay_minutes", label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`${step.id}-${key}`} className="text-[11px] text-muted-foreground">
        {label}
      </Label>
      <Input
        id={`${step.id}-${key}`}
        type="number"
        min={0}
        className="h-9"
        disabled={!canManage}
        value={draft[key] ?? 0}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value === "" ? 0 : Number(e.target.value) })}
      />
    </div>
  );

  return (
    <div
      className={cn(
        "rounded-2xl border border-border/80 bg-card p-5 shadow-xs",
        !step.is_enabled && "opacity-70",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#25D366] text-white">
            <FaWhatsapp className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-bold text-foreground">WhatsApp {index + 1}</p>
            <p className="text-[11px] text-muted-foreground">{waitSummary(step, index)}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <label className="mr-2 flex items-center gap-2 text-xs text-muted-foreground">
            <Switch
              checked={step.is_enabled}
              disabled={!canManage}
              onCheckedChange={(v) => void onSave({ is_enabled: Boolean(v) })}
            />
            Enabled
          </label>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label="Move up"
            disabled={!canManage || index === 0}
            onClick={() => void onMove("up")}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label="Move down"
            disabled={!canManage || index === total - 1}
            onClick={() => void onMove("down")}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-muted-foreground hover:text-red-600"
            aria-label="Delete step"
            disabled={!canManage}
            onClick={() => void onDelete()}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_8rem]">
        <div className="space-y-1">
          <Label htmlFor={`${step.id}-template`} className="text-xs font-semibold">
            Approved template name
          </Label>
          <Input
            id={`${step.id}-template`}
            className="h-9 font-mono text-sm"
            placeholder="intro_followup_v1"
            disabled={!canManage}
            value={draft.template_name}
            onChange={(e) => setDraft({ ...draft, template_name: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${step.id}-lang`} className="text-xs font-semibold">
            Language
          </Label>
          <Input
            id={`${step.id}-lang`}
            className="h-9 font-mono text-sm"
            placeholder="en"
            disabled={!canManage}
            value={draft.language_code}
            onChange={(e) => setDraft({ ...draft, language_code: e.target.value })}
          />
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`${step.id}-body`} className="text-xs font-semibold">
            Body variables
          </Label>
          <ListInput
            id={`${step.id}-body`}
            value={draft.body_variables ?? []}
            disabled={!canManage}
            onChange={(v) => setDraft({ ...draft, body_variables: v })}
            placeholder="first_name, company"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${step.id}-header`} className="text-xs font-semibold">
            Header variables
          </Label>
          <ListInput
            id={`${step.id}-header`}
            value={draft.header_variables ?? []}
            disabled={!canManage}
            onChange={(v) => setDraft({ ...draft, header_variables: v })}
            placeholder="Optional"
          />
        </div>
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">{VARIABLE_HINT}</p>

      <div className="mt-4">
        <p className="mb-1.5 text-xs font-semibold">{index === 0 ? "Wait after enrolment" : "Wait after previous message"}</p>
        <div className="grid max-w-sm grid-cols-3 gap-2">
          {num("delay_days", "Days")}
          {num("delay_hours", "Hours")}
          {num("delay_minutes", "Minutes")}
        </div>
      </div>

      {canManage ? (
        <div className="mt-4 flex justify-end">
          <Button size="sm" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save step"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function WhatsAppSequenceBuilder({
  campaign,
  workspaceId,
  canManage,
  onOpenAudience,
}: {
  campaign: any;
  workspaceId: string;
  canManage: boolean;
  onOpenAudience?: () => void;
}) {
  const url = campaign?.id ? stepsUrl(workspaceId, campaign.id) : null;
  const { data: stepsData, mutate, isLoading } = useSWR(url, (u: string) => apiClient.fetch(u));
  const steps: WhatsAppStep[] = [...((stepsData?.results || stepsData || []) as WhatsAppStep[])].sort(
    (a, b) => a.step_order - b.step_order,
  );
  const [adding, setAdding] = useState(false);

  const refresh = async () => {
    await mutate();
  };

  const addStep = async () => {
    if (!url) return;
    setAdding(true);
    try {
      await apiClient.post(url, {
        template_name: "",
        language_code: "en",
        body_variables: ["first_name"],
        header_variables: [],
        delay_days: steps.length ? 2 : 0,
        delay_hours: 0,
        delay_minutes: 0,
        is_enabled: true,
      });
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || "Could not add a step");
    } finally {
      setAdding(false);
    }
  };

  const saveStep = async (stepId: string, patch: Partial<WhatsAppStep>) => {
    try {
      await apiClient.patch(`${url}${stepId}/`, patch);
      await refresh();
      toast.success("Step saved");
    } catch (err: any) {
      toast.error(err?.message || "Could not save the step");
    }
  };

  const deleteStep = async (stepId: string) => {
    try {
      await apiClient.delete(`${url}${stepId}/`);
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || "Could not delete the step");
    }
  };

  const moveStep = async (stepId: string, direction: "up" | "down") => {
    try {
      await apiClient.reorderWhatsAppCampaignStep(workspaceId, campaign.id, stepId, direction);
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || "Could not reorder");
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-foreground">Sequence</h2>
          <p className="text-xs text-muted-foreground">
            Each step sends one Meta-approved template. Enrolled prospects move through the steps in order.
          </p>
        </div>
        {onOpenAudience ? (
          <Button size="sm" variant="outline" className="gap-1.5" onClick={onOpenAudience}>
            <Users className="h-3.5 w-3.5" /> Audience
          </Button>
        ) : null}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : steps.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No steps yet. Add a step and enter the name of a template approved in your WhatsApp Business account.
        </div>
      ) : (
        steps.map((step, i) => (
          <StepEditor
            key={step.id}
            step={step}
            index={i}
            total={steps.length}
            canManage={canManage}
            onSave={(patch) => saveStep(step.id, patch)}
            onDelete={() => deleteStep(step.id)}
            onMove={(dir) => moveStep(step.id, dir)}
          />
        ))
      )}

      {canManage ? (
        <Button variant="outline" className="w-full gap-1.5" disabled={adding} onClick={() => void addStep()}>
          {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Add WhatsApp step
        </Button>
      ) : null}
    </div>
  );
}
