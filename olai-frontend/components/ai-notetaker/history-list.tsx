import { type ReactNode, useEffect, useState } from "react";
import useSWRInfinite from "swr/infinite";
import toast from "react-hot-toast";
import { Link2, Loader2, Mic, NotebookPen, Trash2 } from "lucide-react";

import apiClient from "@/lib/apiClient";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { SearchField } from "@/components/ai-notetaker/transcript-panel";
import { contactLine, initials, shortDuration, summaryPreview, type Conversation } from "@/lib/aiNotetaker/conversation";

type Page = { count: number; next: string | null; results: Conversation[] };

const INTEREST_DOTS: Record<string, string> = {
  hot: "bg-red-500",
  warm: "bg-amber-400",
  cold: "bg-sky-400",
};

function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Past recordings in this workspace, newest first (GET conversations/). */
export function HistoryList({
  workspaceId,
  activeId,
  onOpen,
  onDeleted,
  emptyAction,
}: {
  workspaceId: string | undefined;
  activeId: string | undefined;
  onOpen: (id: string) => void;
  onDeleted?: (id: string) => void;
  // Shown under "No recordings yet" (e.g. a Record button)
  emptyAction?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const { data, size, setSize, isLoading, isValidating, mutate } = useSWRInfinite<Page>(
    (index, previous) => {
      if (!workspaceId || (previous && !previous.next)) return null;
      const params = new URLSearchParams({ page: String(index + 1) });
      if (search) params.set("search", search);
      return `/v1/${workspaceId}/conversations/?${params}`;
    },
    (url: string) => apiClient.get(url),
  );

  const [toDelete, setToDelete] = useState<Conversation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    if (!workspaceId || !toDelete) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/v1/${workspaceId}/conversations/${toDelete.id}/`);
      toast.success("Recording deleted");
      onDeleted?.(toDelete.id);
      setToDelete(null);
      mutate();
    } catch (error) {
      toast.error((error as Error)?.message || "Could not delete the recording.");
    } finally {
      setDeleting(false);
    }
  };

  const items = (data || []).flatMap((page) => page?.results || []);
  const hasMore = !!data?.[data.length - 1]?.next;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SearchField value={query} onChange={setQuery} placeholder="Search by name, company, title or summary" />
      <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {isLoading && (
          <div className="flex justify-center py-16">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        )}
        {!isLoading && items.length === 0 && (
          <div className="flex flex-col items-center py-20 text-center">
            {!search && (
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <Mic className="h-5 w-5 text-muted-foreground" />
              </span>
            )}
            <p className="text-sm font-medium text-foreground">{search ? "No matches" : "No recordings yet"}</p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
              {search
                ? "Try a different name or company."
                : "Record a conversation at your booth or in a meeting. You get a transcript, a summary and the lead's details."}
            </p>
            {!search && emptyAction && <div className="mt-5">{emptyAction}</div>}
          </div>
        )}
        {items.map((item) => {
          // Who it was with leads the row ("Vicky · Mathiverse"); the AI headline says what it was about.
          const who = contactLine(item);
          const pending = item.status === "live" || item.status === "processing";
          const about = item.title || summaryPreview(item.summary);
          const heading = who || about || (pending ? "Processing…" : "Unknown visitor");
          const subline = who ? about : "";
          return (
            <div key={item.id} className="group relative">
              <button
                type="button"
                onClick={() => onOpen(item.id)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-lg px-3 py-3 pr-11 text-left transition-colors",
                  item.id === activeId ? "bg-muted" : "hover:bg-muted/50",
                )}
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
                  {item.contact_name ? initials(item.contact_name) : item.mode === "note" ? <NotebookPen className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-3">
                    <span className="truncate text-[13px] font-medium text-foreground">{heading}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {when(item.recorded_at || item.started_at)}
                    </span>
                  </span>
                  {subline && <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{subline}</span>}
                  <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground/80">
                    {shortDuration(item.duration_seconds) && <span className="tabular-nums">{shortDuration(item.duration_seconds)}</span>}
                    {item.interest_level && (
                      <>
                        <span className="opacity-40">·</span>
                        <span className="inline-flex items-center gap-1 capitalize">
                          <span className={cn("h-1.5 w-1.5 rounded-full", INTEREST_DOTS[item.interest_level])} />
                          {item.interest_level}
                        </span>
                      </>
                    )}
                    <span className="opacity-40">·</span>
                    {item.status === "failed" ? (
                      <span className="text-red-600">Failed</span>
                    ) : pending ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2 className="h-2.5 w-2.5 animate-spin" /> Summarising
                      </span>
                    ) : item.lead ? (
                      <span className="inline-flex items-center gap-1 text-foreground/70">
                        <Link2 className="h-2.5 w-2.5" /> Linked
                      </span>
                    ) : (
                      <span>Not linked</span>
                    )}
                  </span>
                </span>
              </button>
              {!pending && (
                <button
                  type="button"
                  onClick={() => setToDelete(item)}
                  title="Delete recording"
                  aria-label="Delete recording"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground opacity-0 transition hover:bg-red-500/10 hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {hasMore && (
          <button
            type="button"
            onClick={() => setSize(size + 1)}
            disabled={isValidating}
            className="mx-auto mt-3 flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            {isValidating && <Loader2 className="h-3 w-3 animate-spin" />}
            Load more
          </button>
        )}
      </div>

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && !deleting && setToDelete(null)}>
        <AlertDialogContent className="rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this recording?</AlertDialogTitle>
            <AlertDialogDescription>
              The transcript and summary are deleted for good. Anything already saved to a linked lead stays on the lead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={() => setToDelete(null)}
              disabled={deleting}
              className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={remove}
              disabled={deleting}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Delete
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
