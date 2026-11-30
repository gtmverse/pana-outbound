// @ts-nocheck
import useSWR from "swr";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField, FormEmailSettings } from "./field-types";
import apiClient from "@/lib/apiClient";
import { Check, Loader2 } from "lucide-react";
import { MailboxRequiredBanner } from "@/components/integrations/MailboxRequiredBanner";
import { OutreachOverlapBanner } from "@/components/email-campaigns/OutreachOverlapBanner";

const DEFAULT_AUTO_REPLY_SUBJECT = "Thank you for getting in touch";
const DEFAULT_AUTO_REPLY_BODY =
  "We'll review your submission and reply shortly.";

interface ResponseEmailTabProps {
  emailSettings: FormEmailSettings;
  onChange: (s: FormEmailSettings) => void;
  fields: FormField[];
  workspaceId?: string;
  onSave?: () => void | Promise<void>;
  saving?: boolean;
  saved?: boolean;
  isDirty?: boolean;
}

export default function ResponseEmailTab({
  emailSettings,
  onChange,
  fields,
  workspaceId,
  onSave,
  saving = false,
  saved = false,
  isDirty = false,
}: ResponseEmailTabProps) {
  const emailFields = fields.filter((f) => f.type === "email");
  const update = (patch: Partial<FormEmailSettings>) =>
    onChange({ ...emailSettings, ...patch });

  const { data: emailConfig } = useSWR(
    workspaceId ? [`form-email-config`, workspaceId] : null,
    () => apiClient.get(`/v1/${workspaceId}/forms/email-config/`),
  );

  const resendReady = emailConfig?.resend_configured === true;
  const fromEmail = emailConfig?.from_email;

  const handleAutoReplyToggle = (enabled: boolean) => {
    if (!enabled) {
      update({ send_auto_reply: false });
      return;
    }
    const patch: Partial<FormEmailSettings> = { send_auto_reply: true };
    if (!emailSettings.reply_to_field_id && emailFields.length === 1) {
      patch.reply_to_field_id = emailFields[0].id;
    }
    if (!(emailSettings.auto_reply_subject ?? "").trim()) {
      patch.auto_reply_subject = DEFAULT_AUTO_REPLY_SUBJECT;
    }
    if (!(emailSettings.auto_reply_body ?? "").trim()) {
      patch.auto_reply_body = DEFAULT_AUTO_REPLY_BODY;
    }
    update(patch);
  };

  return (
    <div className="min-h-full bg-slate-50 flex flex-col">
      <div className="flex-1 max-w-3xl mx-auto w-full px-6 py-8 space-y-6">
        <header>
          <h2 className="text-lg font-semibold text-gray-900">Response emails</h2>
          <p className="mt-1 text-sm text-gray-500">
            Sent automatically when someone submits this form. Changes are not saved until you click{" "}
            <strong className="font-medium text-gray-700">Save email settings</strong> below.
          </p>
        </header>

        <MailboxRequiredBanner
          workspaceId={workspaceId}
          showWhen={!!emailSettings.send_auto_reply}
          title="Mailbox required for auto-reply"
          description="Thank-you emails to respondents are sent from your connected workspace mailbox. Connect one or auto-replies will not send."
        />

        {emailConfig && emailSettings.notify_organizer ? (
          <p
            className={
              resendReady
                ? "text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3"
                : "text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3"
            }
          >
            {resendReady ? (
              <>
                Organizer notifications are delivered via Resend
                {fromEmail ? <> from {fromEmail}</> : null}.
              </>
            ) : (
              <>
                Organizer notifications need Resend configured on the server
                (RESEND_API_KEY and RESEND_FROM_EMAIL).
              </>
            )}
          </p>
        ) : null}

        <section className="rounded-xl border border-gray-200 bg-white">
          <div className="flex items-center justify-between gap-4 p-5 border-b border-gray-100">
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Notify me on submission</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Get an email listing what the respondent submitted.
              </p>
            </div>
            <Switch
              checked={!!emailSettings.notify_organizer}
              onCheckedChange={(v) => update({ notify_organizer: v })}
            />
          </div>
          {emailSettings.notify_organizer ? (
            <div className="p-5 space-y-2">
              <Label htmlFor="organizer-email" className="text-sm text-gray-700">
                Your inbox
              </Label>
              <Input
                id="organizer-email"
                type="email"
                value={emailSettings.organizer_email ?? ""}
                onChange={(e) => update({ organizer_email: e.target.value })}
                placeholder="you@company.com"
                className="h-10 text-sm text-gray-900 bg-white max-w-md"
              />
              <p className="text-xs text-gray-400">
                Leave blank to use the form owner&apos;s account email.
              </p>
            </div>
          ) : null}
        </section>

        <section className="rounded-xl border border-gray-200 bg-white">
          <div className="flex items-center justify-between gap-4 p-5 border-b border-gray-100">
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Auto-reply to respondent</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Send a thank-you email from your connected mailbox to the person
                who filled out the form.
              </p>
            </div>
            <Switch
              checked={!!emailSettings.send_auto_reply}
              onCheckedChange={handleAutoReplyToggle}
            />
          </div>
          {emailSettings.send_auto_reply && workspaceId ? (
            <div className="px-5 pt-4">
              <OutreachOverlapBanner
                workspaceId={workspaceId}
                trigger="form_auto_reply"
                scopeType="form"
              />
            </div>
          ) : null}
          {emailSettings.send_auto_reply ? (
            <div className="p-5 space-y-5">
              {emailFields.length === 0 ? (
                <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Add an <strong>Email</strong> field to your form (Editor tab) so we know where to
                  send the reply.
                </p>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="reply-field" className="text-sm text-gray-700">
                    Their email address comes from
                  </Label>
                  <Select
                    value={emailSettings.reply_to_field_id || emailFields[0]?.id || ""}
                    onValueChange={(v) => update({ reply_to_field_id: v })}
                  >
                    <SelectTrigger id="reply-field" className="h-10 text-sm text-gray-900 bg-white max-w-md">
                      <SelectValue placeholder="Pick a field" />
                    </SelectTrigger>
                    <SelectContent>
                      {emailFields.map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-gray-400">
                    When someone submits, we send the auto-reply to the value they enter in this
                    field.
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="auto-reply-subject" className="text-sm text-gray-700">
                  Subject
                </Label>
                <Input
                  id="auto-reply-subject"
                  value={emailSettings.auto_reply_subject ?? ""}
                  onChange={(e) => update({ auto_reply_subject: e.target.value })}
                  placeholder={DEFAULT_AUTO_REPLY_SUBJECT}
                  className="h-10 text-sm text-gray-900 bg-white"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="auto-reply-body" className="text-sm text-gray-700">
                  Message
                </Label>
                <Textarea
                  id="auto-reply-body"
                  value={emailSettings.auto_reply_body ?? ""}
                  onChange={(e) => update({ auto_reply_body: e.target.value })}
                  placeholder={DEFAULT_AUTO_REPLY_BODY}
                  rows={5}
                  className="text-sm text-gray-900 bg-white resize-y min-h-[120px]"
                />
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {onSave ? (
        <div className="sticky bottom-0 border-t border-gray-200 bg-white px-6 py-4">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-4">
            <p className="text-xs text-gray-500">
              {isDirty
                ? "You have unsaved email settings."
                : "Email settings are saved."}
            </p>
            <Button
              type="button"
              size="sm"
              onClick={() => void onSave()}
              disabled={saving || !isDirty}
              className="gap-1.5"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : saved ? (
                <Check className="w-3.5 h-3.5 text-green-500" />
              ) : null}
              {saving ? "Saving…" : saved ? "Saved" : "Save email settings"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
