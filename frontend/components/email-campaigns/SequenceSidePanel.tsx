// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { Eye, PenLine } from "lucide-react";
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
import { workspacePath } from "@/lib/workspacePath";
import { useMySignatureOptions } from "@/components/email-signature/useMySignatureOptions";
import { ScaledSignaturePreview } from "@/components/email-signature/ScaledSignaturePreview";
import {
  DEFAULT_SIGNATURE_SIZE,
  SIGNATURE_SIZES,
  scaleSignatureHtml,
  signatureNaturalWidth,
  signatureSize,
} from "@/lib/signatureHtmlSize";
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

const NO_SIGNATURE = "__none__";

function withSignature(html, signatureHtml) {
  const sig = (signatureHtml || "").trim();
  if (!sig) return html || "";
  return `${html || ""}<div style="margin-top:24px;">${sig}</div>`;
}

/**
 * Pick one of your signatures from Brand Kit → Email signatures. The step keeps
 * a copy of its HTML, added under the body (above unsubscribe) when sending.
 */
function StepSignaturePicker({ stepDraft, setStepDraft, workspaceId, canManage, onSaveStep }) {
  const { options } = useMySignatureOptions(workspaceId);
  const savedId = stepDraft.signature_id || "";
  const savedHtml = stepDraft.signature_html || "";
  const hasSaved = Boolean(savedHtml.trim());
  const size = signatureSize(stepDraft.signature_size || DEFAULT_SIGNATURE_SIZE);
  const current = options.find((o) => o.id === savedId);
  // Saved from another device or by a teammate: still listed so it isn't lost.
  const showSavedOnly = hasSaved && !current;
  const latestHtml = current ? scaleSignatureHtml(current.html, size.scale) : "";
  const outdated = Boolean(current && hasSaved && latestHtml !== savedHtml);
  const designedWidth = signatureNaturalWidth(current?.html || options[0]?.html || "");

  const apply = async (option, sizeId = size.id, message) => {
    const nextSize = signatureSize(sizeId);
    const updated = {
      ...stepDraft,
      signature_id: option?.id || "",
      signature_name: option?.name || "",
      signature_html: option ? scaleSignatureHtml(option.html, nextSize.scale) : "",
      signature_size: option ? nextSize.id : "",
    };
    setStepDraft(updated);
    await onSaveStep?.(updated, {
      successMessage: message || (option ? "Signature added" : "Signature removed"),
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>Signature</Label>
        <Link
          href={workspacePath(workspaceId, "/email-signature")}
          target="_blank"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <PenLine className="h-3 w-3" />
          Manage signatures
        </Link>
      </div>
      <Select
        value={hasSaved ? savedId || "__saved__" : NO_SIGNATURE}
        disabled={!canManage}
        onValueChange={(value) => {
          if (value === "__saved__" || value === savedId) return;
          apply(value === NO_SIGNATURE ? null : options.find((o) => o.id === value));
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder="No signature" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_SIGNATURE}>No signature</SelectItem>
          {showSavedOnly ? (
            <SelectItem value={savedId || "__saved__"}>
              {stepDraft.signature_name || "Saved signature"}
            </SelectItem>
          ) : null}
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {options.length === 0 && !hasSaved ? (
        <p className="text-xs text-muted-foreground">
          No signatures yet. Create one in Email signatures, then pick it here.
        </p>
      ) : null}

      {hasSaved ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Size</span>
            <div
              className="inline-flex rounded-md border bg-muted/40 p-0.5"
              role="radiogroup"
              aria-label="Signature size"
            >
              {SIGNATURE_SIZES.map((s) => {
                const active = s.id === size.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={!canManage || !current}
                    title={current ? undefined : "Open the signature on this device to resize it"}
                    onClick={() => !active && apply(current, s.id, `Signature size: ${s.label}`)}
                    className={cn(
                      "rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed",
                      active
                        ? "bg-white text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {designedWidth
              ? `${Math.round(designedWidth * size.scale)} px wide in the email (${Math.round(size.scale * 100)}% of the ${designedWidth} px design).`
              : `${Math.round(size.scale * 100)}% of the designed size.`}{" "}
            Added under the email, above the unsubscribe line.
          </p>
        </div>
      ) : null}

      {outdated && canManage ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-200/80 bg-amber-50/50 px-3 py-2 text-xs text-amber-950">
          <span>This signature was edited since you added it.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7"
            onClick={() => apply(current, size.id, "Signature updated")}
          >
            Use latest
          </Button>
        </div>
      ) : null}
    </div>
  );
}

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
            sendTimePreview={
              (stepDraft.signature_html || "").trim() ? (
                <ScaledSignaturePreview
                  html={stepDraft.signature_html}
                  className="rounded-md border bg-white p-2"
                />
              ) : null
            }
            onChange={(html) =>
              setStepDraft((prev) =>
                prev ? { ...prev, body_html: html } : prev,
              )
            }
          />
        </div>
        <StepSignaturePicker
          stepDraft={stepDraft}
          setStepDraft={setStepDraft}
          workspaceId={workspaceId}
          canManage={canManage}
          onSaveStep={onSaveStep}
        />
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
            body_html: withSignature(stepDraft.body_html, stepDraft.signature_html),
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
                      signature_html: stepDraft.signature_html || "",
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
