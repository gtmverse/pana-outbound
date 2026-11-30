import { useState } from "react";
import { ClipboardCopy, Home } from "lucide-react";
import toast from "react-hot-toast";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { copySignatureToClipboard } from "@/lib/emailSignatureHtml";

const CLIENTS = [
  {
    id: "gmail",
    label: "Gmail",
    title: "Add your signature in Gmail",
    intro:
      "Adding your signature to Gmail gives every message a professional look. Follow the steps below after you copy the block.",
    steps: [
      "Open Gmail → Settings → See all settings.",
      "On the General tab, scroll to Signature and create or edit one.",
      "Paste into the signature box (Cmd/Ctrl+V).",
      "Scroll down and click Save changes.",
    ],
  },
  {
    id: "outlook",
    label: "Outlook",
    title: "Add your signature in Outlook",
    intro:
      "Outlook lets you set a default signature for new messages and replies. Paste your copied block into the signature editor.",
    steps: [
      "Open Outlook Settings → Mail → Compose and reply.",
      "Under Email signature, create or edit a signature.",
      "Paste the copied signature.",
      "Save your settings.",
    ],
  },
  {
    id: "yahoo",
    label: "Yahoo Mail",
    title: "Add your signature in Yahoo Mail",
    intro: "Use Yahoo Mail settings to paste your HTML signature into the writing email section.",
    steps: [
      "Open Settings → More settings → Writing email.",
      "Enable signature and open the editor.",
      "Paste your signature.",
      "Save changes.",
    ],
  },
  {
    id: "apple-mail",
    label: "Mail (macOS)",
    title: "Add your signature in Mail (macOS)",
    intro: "Apple Mail supports rich signatures when pasted from the clipboard.",
    steps: [
      "Open Mail → Settings → Signatures.",
      "Select an account and click + to add a signature.",
      "Paste into the signature area.",
      "Close settings to save.",
    ],
  },
  {
    id: "spark",
    label: "Spark",
    title: "Add your signature in Spark",
    intro: "Spark keeps signatures per account. Paste after copying from the button below.",
    steps: [
      "Open Spark Settings → Signatures.",
      "Create or edit a signature.",
      "Paste the block.",
      "Save.",
    ],
  },
] as const;

export function SignatureInstallDialog({
  open,
  onOpenChange,
  html,
  plain,
  onMySignatures,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  html: string;
  plain: string;
  onMySignatures: () => void;
}) {
  const [clientId, setClientId] = useState<(typeof CLIENTS)[number]["id"]>("gmail");
  const client = CLIENTS.find((c) => c.id === clientId) || CLIENTS[0];

  async function copy() {
    if (!html) return;
    const mode = await copySignatureToClipboard(html, plain);
    toast.success(mode === "html" ? "Signature copied" : "Signature text copied");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[800px] gap-0 overflow-hidden p-0">
        <div className="flex min-h-[520px] flex-col md:flex-row">
          <div className="shrink-0 border-b border-gray-200 bg-gray-50/80 p-4 md:w-[200px] md:border-b-0 md:border-r">
            <p className="mb-3 px-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-400">
              Email clients
            </p>
            <div className="flex gap-2 overflow-x-auto md:flex-col md:overflow-visible">
              {CLIENTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setClientId(item.id)}
                  className={cn(
                    "relative shrink-0 rounded-lg px-3 py-2.5 text-left text-sm md:w-full",
                    clientId === item.id
                      ? "bg-white font-medium text-gray-900 shadow-sm"
                      : "text-gray-600 hover:bg-white/80",
                  )}
                >
                  {clientId === item.id ? (
                    <span className="absolute bottom-1 left-0 top-1 w-0.5 rounded-full bg-primary md:hidden" />
                  ) : null}
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-6">
            <h2 className="text-xl font-semibold text-gray-900">{client.title}</h2>
            <div className="mt-4 flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50 text-sm text-gray-400">
              Tutorial video placeholder
            </div>
            <p className="mt-4 text-sm leading-relaxed text-gray-600">{client.intro}</p>
            <p className="mt-6 text-sm font-semibold text-gray-900">
              Step 1: Copy your signature to clipboard
            </p>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-gray-600">
              {client.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <div className="mt-auto flex flex-wrap justify-end gap-2 pt-8">
              <Button type="button" variant="outline" className="gap-2" onClick={onMySignatures}>
                <Home className="h-4 w-4" />
                My signatures
              </Button>
              <Button type="button" className="gap-2" onClick={() => void copy()}>
                <ClipboardCopy className="h-4 w-4" />
                Copy to clipboard
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
