// @ts-nocheck
import { useState } from "react";
import { Send, Loader2, Mail, Eye, User } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiClient } from "@/lib/apiClient";
import toast from "react-hot-toast";
import { sanitizeHtml } from "@/lib/sanitizeHtml";

export const DEFAULT_SAMPLE_DATA = {
  workspace_name: "Your Company",
  sender_name: "John Doe",
  sender_email: "john@example.com",
  company_name: "Acme Inc.",
  event_name: "Annual Conference 2026",
  event_date: "March 15, 2026",
  event_time: "10:00 AM EST",
  event_location: "Convention Center, New York",
  event_description:
    "Join us for our annual conference featuring keynote speakers and networking opportunities.",
  attendee_name: "Jane Smith",
  attendee_email: "jane@example.com",
  lead_name: "Alex Johnson",
  lead_first_name: "Alex",
  lead_last_name: "Johnson",
  lead_email: "alex@company.com",
  lead_company: "Tech Corp",
  lead_phone: "+1 555 0100",
  lead_source: "Website Form",
  assigned_to: "Sales Rep",
  assigned_to_name: "Sales Rep",
  assigned_to_email: "sales@example.com",
  team_member_name: "Sales Rep",
  team_member_email: "sales@example.com",
  lead_status: "New",
  lead_url: "https://app.example.com/leads/sample",
};

const UNSUBSCRIBE_PREVIEW_FOOTER = `
<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;text-align:center;">
  <a href="#unsubscribe-preview" style="color:#6b7280;">Unsubscribe</a> from these emails.
</div>`.trim();

interface TemplatePreviewProps {
  template: {
    id?: string;
    name: string;
    subject: string;
    body_html: string;
    body_text?: string;
  } | null;
  workspaceId: string;
  isOpen: boolean;
  onClose: () => void;
  sampleData?: Record<string, string>;
  /** When set, used instead of the saved-template test API. */
  onSendTest?: (toEmail: string) => Promise<void>;
  /** Append the send-time unsubscribe footer in the visual preview. */
  showUnsubscribeFooter?: boolean;
  description?: string;
}

function replaceVariables(text: string, data: Record<string, string>): string {
  let result = text;
  Object.entries(data).forEach(([key, value]) => {
    const regex = new RegExp(`\\{${key}\\}`, "g");
    result = result.replace(regex, value);
  });
  return result;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function appendUnsubscribeFooter(html: string): string {
  if (!html) return UNSUBSCRIBE_PREVIEW_FOOTER;
  if (/unsubscribe/i.test(html) && /from these emails/i.test(html)) {
    return html;
  }
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${UNSUBSCRIBE_PREVIEW_FOOTER}</body>`);
  }
  return `${html}${UNSUBSCRIBE_PREVIEW_FOOTER}`;
}

export default function TemplatePreview({
  template,
  workspaceId,
  isOpen,
  onClose,
  sampleData = DEFAULT_SAMPLE_DATA,
  onSendTest = null,
  showUnsubscribeFooter = false,
  description = "This is how your email will render with sample data filled in.",
}: TemplatePreviewProps) {
  const [testEmail, setTestEmail] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [activeTab, setActiveTab] = useState("preview");

  if (!template) return null;

  const previewSubject = replaceVariables(template.subject, sampleData);
  let previewHtml = sanitizeHtml(
    replaceVariables(template.body_html, sampleData),
    "email-preview",
  );
  if (showUnsubscribeFooter) {
    previewHtml = appendUnsubscribeFooter(previewHtml);
  }
  const previewText = replaceVariables(
    template.body_text?.trim() || stripHtml(template.body_html || ""),
    sampleData,
  );

  const cleanedPreviewHtml = (previewHtml || "").replace(
    /<p>\s*<br\s*\/?>\s*<\/p>/gi,
    "",
  );

  const iframeDoc = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body {
        margin: 0;
        padding: 32px 40px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 15px;
        line-height: 1.6;
        color: #1f2937;
        background: #ffffff;
      }
      .email-wrapper { max-width: 640px; margin: 0 auto; }
      h1, h2, h3, h4 { color: #111827; line-height: 1.3; margin: 18px 0 10px; }
      h1 { font-size: 22px; }
      h2 { font-size: 18px; }
      h3 { font-size: 16px; }
      h1:first-child, h2:first-child, h3:first-child { margin-top: 0; }
      p { margin: 0 0 10px; }
      p:last-child { margin-bottom: 0; }
      p:empty { display: none; }
      p:has(> br:only-child) { margin: 0; min-height: 0; }
      p:has(> br:only-child) br { display: none; }
      a { color: #f97316; text-decoration: underline; }
      ul, ol { padding-left: 20px; margin: 0 0 10px; }
      li { margin-bottom: 4px; }
      img { max-width: 100%; height: auto; }
      hr { border: none; border-top: 1px solid #e5e7eb; margin: 20px 0; }
      code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; font-size: 13px; }
      blockquote { border-left: 3px solid #e5e7eb; padding-left: 12px; color: #6b7280; margin: 0 0 12px; }
    </style>
  </head>
  <body>
    <div class="email-wrapper">${cleanedPreviewHtml || '<p style="color:#9ca3af">Your email preview will appear here…</p>'}</div>
  </body>
</html>`;

  const canSendTest = Boolean(onSendTest) || Boolean(template.id);

  const handleSendTest = async () => {
    if (!testEmail) {
      toast.error("Please enter an email address");
      return;
    }

    if (!onSendTest && !template.id) {
      toast.error("Please save the template first");
      return;
    }

    setIsSending(true);
    try {
      if (onSendTest) {
        await onSendTest(testEmail);
      } else {
        await apiClient.testEmailTemplate(workspaceId, template.id, testEmail);
      }
      toast.success(`Test email sent to ${testEmail}`);
      setTestEmail("");
    } catch (error) {
      toast.error(error?.message || "Failed to send test email");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl h-[85vh] max-h-[85vh] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Eye className="h-5 w-5 text-primary" />
            Preview: {template.name}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="flex-1 flex flex-col min-h-0"
        >
          <div className="px-6 pt-4">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="preview">Visual</TabsTrigger>
              <TabsTrigger value="text">Plain text</TabsTrigger>
            </TabsList>
          </div>

          <div className="flex-1 min-h-0 overflow-hidden px-6 pb-4 pt-4">
            <TabsContent value="preview" className="h-full mt-0">
              <div className="border rounded-lg overflow-hidden h-full flex flex-col shadow-sm">
                <div className="bg-gradient-to-b from-gray-50 to-gray-100 px-5 py-3 border-b">
                  <div className="grid grid-cols-[60px_1fr] gap-y-1 gap-x-3 text-sm">
                    <span className="text-muted-foreground font-medium">
                      From
                    </span>
                    <span className="flex items-center gap-2 text-gray-900 truncate">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <User className="h-3.5 w-3.5" />
                      </span>
                      <span className="font-medium">
                        {sampleData.sender_name}
                      </span>
                      <span className="text-muted-foreground">
                        &lt;{sampleData.sender_email}&gt;
                      </span>
                    </span>
                    <span className="text-muted-foreground font-medium">
                      Subject
                    </span>
                    <span className="text-gray-900 font-semibold truncate">
                      {previewSubject || (
                        <span className="text-muted-foreground font-normal italic">
                          (no subject)
                        </span>
                      )}
                    </span>
                  </div>
                </div>
                <div className="flex-1 overflow-hidden bg-[#f5f5f7]">
                  <iframe
                    srcDoc={iframeDoc}
                    title="Email Preview"
                    className="w-full h-full border-none bg-white"
                    sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin"
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="text" className="h-full mt-0">
              <div className="border rounded-lg h-full overflow-hidden bg-white shadow-sm">
                <div className="flex items-center gap-2 px-4 py-2 border-b bg-gray-50">
                  <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-xs font-medium text-muted-foreground">
                    Plain text fallback
                  </span>
                </div>
                <div className="h-[calc(100%-36px)] overflow-auto">
                  <pre className="p-5 text-sm whitespace-pre-wrap leading-relaxed text-gray-800 font-sans">
                    {previewText || (
                      <span className="text-muted-foreground italic">
                        (empty)
                      </span>
                    )}
                    {showUnsubscribeFooter ? (
                      <>
                        {"\n\n"}
                        Unsubscribe from these emails.
                      </>
                    ) : null}
                  </pre>
                </div>
              </div>
            </TabsContent>
          </div>
        </Tabs>

        <DialogFooter className="flex-col sm:flex-row gap-3 px-6 py-4 border-t bg-gray-50/50">
          <div className="flex-1 flex items-center gap-2">
            <Label
              htmlFor="test-email"
              className="whitespace-nowrap text-sm text-muted-foreground"
            >
              Send test to
            </Label>
            <Input
              id="test-email"
              type="email"
              placeholder="email@example.com"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              className="flex-1 h-9"
            />
            <Button
              onClick={handleSendTest}
              disabled={isSending || !canSendTest}
              variant="secondary"
              className="h-9"
            >
              {isSending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Send test
                </>
              )}
            </Button>
          </div>
          <Button variant="outline" onClick={onClose} className="h-9">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
