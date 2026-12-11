// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Eye } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import TemplateEditor from "@/components/email-templates/template-editor";
import TemplatePreview, {
  DEFAULT_SAMPLE_DATA,
} from "@/components/email-templates/template-preview";
import VariablePicker from "@/components/email-templates/variable-picker";
import { apiClient } from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import {
  AUTO_TRIGGER_OPTIONS,
  TRIGGER_OPTIONS,
  getEntryFlowLabel,
  getEntryMode,
} from "@/lib/sequenceEntry";

export {
  AUTO_TRIGGER_OPTIONS,
  TRIGGER_OPTIONS,
  getEntryFlowLabel,
  getEntryMode,
};

/** Customer-facing merge vars (exclude internal-only helpers). */
const CAMPAIGN_VARIABLE_EXCLUDE = new Set([
  "team_member_name",
  "team_member_email",
  "assigned_to_name",
  "assigned_to_email",
  "lead_url",
]);

/** Right panel for Sequence tab — email steps only. Audience is a separate tab. */
export function SequenceSidePanel({
  mode, // 'email' | 'start' | null
  stepDraft,
  setStepDraft,
  templates = [],
  workspaceId,
  canManage,
  onSaveStep,
  onOpenEntry,
  startLabel,
}) {
  const bodyEditorRef = useRef(null);
  const [spamCheck, setSpamCheck] = useState(null);
  const [spamChecking, setSpamChecking] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const sequenceId = stepDraft?.sequence || stepDraft?.sequence_id;

  useEffect(() => {
    if (mode !== "email" || !workspaceId || !sequenceId || !stepDraft) {
      setSpamCheck(null);
      return undefined;
    }
    const subject = stepDraft.subject || "";
    const body_html = stepDraft.body_html || "";
    if (!subject.trim() && !body_html.trim()) {
      setSpamCheck(null);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSpamChecking(true);
      try {
        const result = await apiClient.previewSequenceSpamCheck(
          workspaceId,
          sequenceId,
          { subject, body_html },
        );
        if (!cancelled) setSpamCheck(result);
      } catch {
        if (!cancelled) setSpamCheck(null);
      } finally {
        if (!cancelled) setSpamChecking(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    mode,
    workspaceId,
    sequenceId,
    stepDraft?.subject,
    stepDraft?.body_html,
  ]);

  const { data: variablesData } = useSWR(
    mode === "email" && workspaceId
      ? `email-variables-lead-${workspaceId}`
      : null,
    () => apiClient.getEmailTemplateVariables(workspaceId, "lead"),
  );
  const composeVariables = useMemo(() => {
    const all = variablesData?.variables || [];
    return all.filter((v) => v?.key && !CAMPAIGN_VARIABLE_EXCLUDE.has(v.key));
  }, [variablesData]);

  if (mode === "start") {
    return (
      <div className="space-y-4 max-w-lg">
        <div>
          <h3 className="text-base font-semibold">Start</h3>
          <p className="text-sm text-muted-foreground mt-0.5">
            People join according to your Audience settings. Edit emails in this
            tab; change who joins on the Audience tab.
          </p>
        </div>
        <div className="rounded-md border bg-muted/40 px-3 py-3 space-y-2">
          <p className="text-sm font-medium">{startLabel || "Not configured"}</p>
          {onOpenEntry ? (
            <Button type="button" size="sm" variant="outline" onClick={onOpenEntry}>
              Edit audience
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  if (mode === "email" && stepDraft) {
    const editorKey = `step-editor-${stepDraft.id || "draft"}`;
    const hasContent =
      Boolean((stepDraft.subject || "").trim()) ||
      Boolean((stepDraft.body_html || "").replace(/<[^>]+>/g, "").trim());
    const previewSample = {
      ...DEFAULT_SAMPLE_DATA,
      lead_url: `${typeof window !== "undefined" ? window.location.origin : "https://app.example.com"}/events/${workspaceId}/leads/sample`,
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">
              Email {stepDraft.step_order || ""}
            </h3>
            <p className="text-sm text-muted-foreground mt-0.5">
              Write the subject and body for this step.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={!hasContent}
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="h-3.5 w-3.5" />
            Preview
          </Button>
        </div>
        {templates.length > 0 && (
          <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
            <div className="space-y-2 flex-1">
              <Label>Email template (optional)</Label>
              <Select
                value={stepDraft.email_template || "__none__"}
                disabled={!canManage}
                onValueChange={async (v) => {
                  const next = v === "__none__" ? null : v;
                  const updated = { ...stepDraft, email_template: next };
                  setStepDraft(updated);
                  await onSaveStep?.(updated);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Optional template" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Custom (no template)</SelectItem>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>
                      {t.name || t.subject || "Template"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {canManage && stepDraft.email_template && (
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  const tpl = templates.find(
                    (t) => String(t.id) === String(stepDraft.email_template),
                  );
                  if (!tpl) return;
                  const updated = {
                    ...stepDraft,
                    subject: tpl.subject || stepDraft.subject,
                    body_html:
                      tpl.body_html ||
                      tpl.html_content ||
                      stepDraft.body_html,
                  };
                  setStepDraft(updated);
                  await onSaveStep?.(updated, {
                    successMessage: "Template applied and saved",
                  });
                }}
              >
                Apply template content
              </Button>
            )}
          </div>
        )}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label>Subject</Label>
            {spamCheck || spamChecking ? (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-medium",
                  spamChecking && "bg-muted text-muted-foreground",
                  !spamChecking &&
                    spamCheck?.level === "low" &&
                    "bg-emerald-50 text-emerald-700",
                  !spamChecking &&
                    spamCheck?.level === "medium" &&
                    "bg-amber-50 text-amber-800",
                  !spamChecking &&
                    spamCheck?.level === "high" &&
                    "bg-red-50 text-red-700",
                )}
                title={spamCheck?.summary || "Checking spam risk…"}
              >
                {spamChecking
                  ? "Checking…"
                  : `Spam risk ${spamCheck.score}/100`}
              </span>
            ) : null}
          </div>
          <Input
            disabled={!canManage}
            value={stepDraft.subject || ""}
            onChange={(e) =>
              setStepDraft({ ...stepDraft, subject: e.target.value })
            }
          />
          <p className="text-xs text-muted-foreground">
            Use {"{variable_name}"} for personalized content
          </p>
          {!spamChecking && spamCheck?.issues?.length > 0 ? (
            <ul className="space-y-1 rounded-md border border-amber-200/80 bg-amber-50/50 px-3 py-2 text-xs text-amber-950">
              {spamCheck.issues.slice(0, 5).map((issue) => (
                <li key={`${issue.code}-${issue.message}`}>
                  {issue.message}
                  {issue.points ? ` (+${issue.points})` : ""}
                </li>
              ))}
              {spamCheck.issues.length > 5 ? (
                <li>+{spamCheck.issues.length - 5} more</li>
              ) : null}
            </ul>
          ) : null}
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label>Body</Label>
            {canManage && composeVariables.length > 0 ? (
              <VariablePicker
                variables={composeVariables}
                onSelect={(variable) => {
                  const placeholder = `{${variable.key}}`;
                  if (bodyEditorRef.current?.insertContent) {
                    bodyEditorRef.current.insertContent(placeholder);
                  } else {
                    setStepDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            body_html: (prev.body_html || "") + placeholder,
                          }
                        : prev,
                    );
                  }
                }}
              />
            ) : null}
          </div>
          <TemplateEditor
            key={editorKey}
            ref={bodyEditorRef}
            content={stepDraft.body_html || ""}
            variables={composeVariables}
            onChange={(html) =>
              setStepDraft((prev) =>
                prev ? { ...prev, body_html: html } : prev,
              )
            }
          />
        </div>
        {canManage && (
          <Button type="button" onClick={() => onSaveStep?.()}>
            Save email
          </Button>
        )}

        <TemplatePreview
          isOpen={previewOpen}
          onClose={() => setPreviewOpen(false)}
          workspaceId={workspaceId}
          sampleData={previewSample}
          showUnsubscribeFooter
          description="Sample merge data is filled in. Unsubscribe is added automatically when sending."
          template={{
            name: `Email ${stepDraft.step_order || ""}`.trim() || "Campaign email",
            subject: stepDraft.subject || "",
            body_html: stepDraft.body_html || "",
          }}
          onSendTest={
            canManage && sequenceId
              ? async (toEmail) => {
                  await apiClient.sendSequenceTestEmail(
                    workspaceId,
                    sequenceId,
                    {
                      to_email: toEmail,
                      subject: stepDraft.subject || "",
                      body_html: stepDraft.body_html || "",
                    },
                  );
                }
              : null
          }
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[200px] items-center justify-center p-6 text-center">
      <p className="text-sm text-muted-foreground">
        Select Start or an email in the flow to edit it here.
      </p>
    </div>
  );
}
