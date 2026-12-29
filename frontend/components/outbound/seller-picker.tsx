// "Who are these emails from?": pick which of your companies a search's segment sells for.
import { useState } from "react";
import { Check, Globe, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type SellerOption = { key: string; label: string; segments: number; running: boolean };

export function SellerPicker({
  options,
  value,
  loading,
  reading,
  onPick,
  onReadSite,
}: {
  options: SellerOption[];
  value: string | null;
  loading?: boolean;
  /** A new website is being read. */
  reading?: boolean;
  onPick: (site: string) => void;
  /** Read a website you haven't used yet; it becomes the company. */
  onReadSite?: (url: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  return (
    <section className="mb-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:border-border dark:bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-gray-950 dark:text-foreground">Who are these emails from?</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Your search found the people to reach. Pick the company you're reaching out for: Quill writes as it, and the segment goes under it.
          </p>
        </div>
        {loading ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : null}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.key === value;
          return (
            <button key={o.key} type="button" onClick={() => onPick(o.key)} aria-pressed={on}
              className={cn("inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-[13px] transition",
                on ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background"
                  : "border-gray-200 bg-white text-gray-800 hover:border-gray-300 dark:border-border dark:bg-card dark:text-foreground")}>
              {on ? <Check className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5 text-gray-400" />}
              <span className="font-medium">{o.label}</span>
              <span className={cn("text-[11px]", on ? "text-white/70 dark:text-background/70" : "text-gray-400")}>
                {o.running ? "running" : o.segments ? `${o.segments} segment${o.segments === 1 ? "" : "s"}` : "profile"}
              </span>
            </button>
          );
        })}
        {onReadSite ? (
          adding ? (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (url.trim()) onReadSite(url.trim()); }}>
              <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourcompany.com" aria-label="Another website"
                className="h-9 w-56 rounded-xl border border-gray-200 bg-white px-3 text-[13px] outline-none focus:border-gray-400 dark:border-border dark:bg-background" />
              <button type="submit" disabled={reading || !url.trim()} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gray-950 px-3 text-[13px] font-medium text-white disabled:opacity-50 dark:bg-foreground dark:text-background">
                {reading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {reading ? "Reading…" : "Read it"}
              </button>
            </form>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className="rounded-xl border border-dashed border-gray-300 px-3 py-2 text-[13px] text-gray-600 hover:border-gray-400 dark:border-border">
              + Another website
            </button>
          )
        ) : null}
      </div>
    </section>
  );
}
