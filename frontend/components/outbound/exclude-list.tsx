"use client";

/**
 * The do-not-contact list: the upload dialog (file or paste, then a preview
 * of exactly what happens, then save) and a small card that shows the list's
 * size wherever a segment is set up.
 */

import { useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { AlertTriangle, Ban, FileText, Loader2, ShieldOff, Upload, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  errorMessage,
  outbound,
  type ExclusionInput,
  type ExclusionPreview,
  type ExclusionResult,
} from "@/lib/outbound";

const MAX_BYTES = 5 * 1024 * 1024;

const n = (v: number) => v.toLocaleString();
const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;

export function exclusionsKey(workspaceId: string) {
  return ["outbound-exclusions-summary", workspaceId];
}

/** Upload or paste emails / domains to never contact. */
export function ExcludeListDialog({
  workspaceId,
  open,
  onClose,
  onSaved,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
  onSaved?: (result: ExclusionResult) => void;
}) {
  const [mode, setMode] = useState<"file" | "paste">("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<ExclusionPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setText("");
      setPreview(null);
      setError("");
      setMode("file");
    }
  }, [open]);

  const input = (): ExclusionInput | null =>
    mode === "file" ? (file ? { file } : null) : text.trim() ? { text } : null;

  async function check(next: ExclusionInput) {
    setChecking(true);
    setError("");
    setPreview(null);
    try {
      setPreview(await outbound.previewExclusions(workspaceId, next));
    } catch (err) {
      setError(errorMessage(err, "We couldn't read that list."));
    } finally {
      setChecking(false);
    }
  }

  function pick(f: File | undefined | null) {
    if (!f) return;
    if (!/\.(csv|txt|tsv)$/i.test(f.name)) {
      setError("Upload a .csv or .txt file. From Excel or Google Sheets, export as CSV.");
      return;
    }
    if (f.size > MAX_BYTES) {
      setError("That file is too big. Keep it under 5 MB.");
      return;
    }
    setFile(f);
    void check({ file: f });
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files?.[0]);
  }

  async function save() {
    const body = input();
    if (!body) return;
    setSaving(true);
    try {
      const result = await outbound.addExclusions(workspaceId, body);
      const parts = [`${plural(result.added, "entry", "entries")} added`];
      if (result.stopped_prospects) parts.push(`${plural(result.stopped_prospects, "prospect")} stopped`);
      toast.success(parts.join(" · "));
      onSaved?.(result);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't save the list."));
    } finally {
      setSaving(false);
    }
  }

  const ready = preview && preview.new > 0;

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="w-[96vw] max-w-lg gap-0 overflow-hidden rounded-[20px] p-0">
        <div className="border-b border-gray-100 px-5 py-4 dark:border-border">
          <DialogTitle className="flex items-center gap-2 text-[15px] font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-red-50 text-red-600">
              <Ban className="h-3.5 w-3.5" />
            </span>
            Add to do not contact
          </DialogTitle>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            Customers, competitors, partners: anyone on this list is never emailed by any segment. People already in a sequence stop right away.
          </p>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="inline-flex rounded-full bg-gray-100 p-0.5 text-xs font-medium dark:bg-muted">
            {(["file", "paste"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setPreview(null);
                  setError("");
                }}
                className={cn(
                  "rounded-full px-3 py-1",
                  mode === m ? "bg-white text-gray-950 shadow-sm dark:bg-card dark:text-foreground" : "text-gray-500",
                )}
              >
                {m === "file" ? "Upload a file" : "Paste a list"}
              </button>
            ))}
          </div>

          {mode === "file" ? (
            file ? (
              <div className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-gray-50/70 px-3.5 py-3 dark:border-border dark:bg-background/40">
                <FileText className="h-5 w-5 shrink-0 text-gray-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-950 dark:text-foreground">{file.name}</p>
                  <p className="text-[11px] text-muted-foreground">{Math.max(1, Math.round(file.size / 1024))} KB</p>
                </div>
                <button
                  type="button"
                  aria-label="Choose another file"
                  onClick={() => {
                    setFile(null);
                    setPreview(null);
                    if (inputRef.current) inputRef.current.value = "";
                  }}
                  className="rounded-full p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-8 text-center transition-colors",
                  dragging ? "border-primary bg-primary/5" : "border-gray-300 hover:border-gray-400 hover:bg-gray-50 dark:border-border",
                )}
              >
                <Upload className="h-5 w-5 text-gray-400" />
                <p className="mt-2 text-sm font-medium text-gray-950 dark:text-foreground">Drop a CSV here, or click to choose</p>
                <p className="mt-1 text-[11px] text-muted-foreground">Any export works: we read the email column, or the website column for a company list.</p>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".csv,.txt,.tsv,text/csv,text/plain"
                  className="sr-only"
                  onChange={(e) => pick(e.target.files?.[0])}
                />
              </label>
            )
          ) : (
            <div>
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setPreview(null);
                }}
                rows={6}
                placeholder={"pat@customer.com\nsam@partner.io\ncompetitor.com"}
                className="w-full resize-none rounded-2xl border border-gray-200 bg-white px-3.5 py-3 font-mono text-[13px] outline-none focus:border-gray-400 dark:border-border dark:bg-background"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">One per line. An email blocks that person, a domain blocks the whole company.</p>
                <button
                  type="button"
                  disabled={!text.trim() || checking}
                  onClick={() => void check({ text })}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-gray-200 px-3 text-xs font-medium hover:bg-gray-50 disabled:opacity-50 dark:border-border"
                >
                  {checking ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Check list
                </button>
              </div>
            </div>
          )}

          {checking && mode === "file" ? (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the list…
            </p>
          ) : null}
          {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p> : null}
          {preview ? <PreviewSummary preview={preview} /> : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-100 bg-gray-50/60 px-5 py-3 dark:border-border dark:bg-background/40">
          <button type="button" onClick={onClose} className="h-9 rounded-full px-4 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-muted-foreground">
            Cancel
          </button>
          <button
            type="button"
            disabled={!ready || saving}
            onClick={() => void save()}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-gray-950 px-4 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40 dark:bg-foreground dark:text-background"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
            {preview && preview.new > 0 ? `Add ${plural(preview.new, "entry", "entries")}` : "Add to list"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PreviewSummary({ preview: p }: { preview: ExclusionPreview }) {
  return (
    <div className="space-y-2.5 rounded-2xl border border-gray-200 p-3.5 dark:border-border">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ["People", p.emails],
          ["Companies", p.domains],
          ["New", p.new],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-xl bg-gray-50 py-2 dark:bg-background/40">
            <p className="text-lg font-semibold tabular-nums text-gray-950 dark:text-foreground">{n(value as number)}</p>
            <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-gray-400">{label}</p>
          </div>
        ))}
      </div>
      {p.sample.length ? (
        <p className="truncate font-mono text-[11px] text-muted-foreground">{p.sample.join(", ")}{p.emails + p.domains > p.sample.length ? ", …" : ""}</p>
      ) : null}
      {p.matched_prospects ? (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {plural(p.matched_prospects, "prospect")} in your segments {p.matched_prospects === 1 ? "is" : "are"} on this list. Their emails stop as soon as you add it.
        </p>
      ) : null}
      <ul className="space-y-1 text-[12px] text-muted-foreground">
        {p.already ? <li>{plural(p.already, "entry", "entries")} already on your list.</li> : null}
        {p.personal_domains.length ? (
          <li>Skipped {p.personal_domains.join(", ")}: personal email domains can&apos;t be blocked as a whole.</li>
        ) : null}
        {p.unreadable ? <li>{plural(p.unreadable, "row")} had no email or website and {p.unreadable === 1 ? "was" : "were"} skipped.</li> : null}
        {p.truncated ? <li>Only the first 50,000 entries are read. Split bigger lists.</li> : null}
        {!p.new ? <li className="font-medium text-gray-700">Everything here is already on your list.</li> : null}
      </ul>
    </div>
  );
}

/** Where a segment is set up: how many people every segment skips, and a way to add more. */
export function ExcludeListCard({ workspaceId, className }: { workspaceId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const { data, mutate } = useSWR(workspaceId ? exclusionsKey(workspaceId) : null, () =>
    outbound.listExclusions(workspaceId, { page: 1 }).then((r) => r.summary),
  );
  const listed = (data?.emails ?? 0) + (data?.domains ?? 0);
  const parts = [
    data?.emails ? plural(data.emails, "person", "people") : "",
    data?.domains ? plural(data.domains, "company", "companies") : "",
    data?.unsubscribed ? `${n(data.unsubscribed)} unsubscribed` : "",
  ].filter(Boolean);
  return (
    <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3 dark:border-border dark:bg-card", className)}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
        <ShieldOff className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-gray-950 dark:text-foreground">Do not contact</p>
        <p className="text-[12px] text-muted-foreground">
          {parts.length ? `Skipped in every segment: ${parts.join(" · ")}.` : "Upload customers or competitors so no segment emails them."}
        </p>
      </div>
      {listed || data?.unsubscribed ? (
        <Link href={workspacePath(workspaceId, "/leads/do-not-contact")} className="text-xs font-medium text-gray-600 hover:text-gray-950 hover:underline">
          View list
        </Link>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-800 hover:bg-gray-50 dark:border-border dark:text-foreground"
      >
        <Upload className="h-3.5 w-3.5" /> Upload list
      </button>
      <ExcludeListDialog workspaceId={workspaceId} open={open} onClose={() => setOpen(false)} onSaved={() => void mutate()} />
    </div>
  );
}
