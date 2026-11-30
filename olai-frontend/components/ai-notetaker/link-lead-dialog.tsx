import { useEffect, useState } from "react";
import useSWR, { mutate } from "swr";
import toast from "react-hot-toast";
import { Building2, Loader2, Mail, Search, UserRound } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import apiClient from "@/lib/apiClient";
import { leadDisplayName } from "@/lib/individualAnalytics";
import type { Conversation } from "@/lib/aiNotetaker/conversation";

type LeadRow = { id: string; display_name?: string; first_name?: string; last_name?: string; email?: string; company?: string };

/** Pick a lead in this workspace and PATCH conversations/{id}/lead/ (once per conversation). */
export function LinkLeadDialog({
  open,
  onOpenChange,
  workspaceId,
  conversation,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  conversation: Conversation;
}) {
  // Start from the name the visitor said, so the right lead is usually the first row.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [linkingId, setLinkingId] = useState("");

  useEffect(() => {
    if (!open) return;
    const start = conversation.contact_name || conversation.contact_company || "";
    setQuery(start);
    setSearch(start);
  }, [open, conversation.contact_name, conversation.contact_company]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const { data, isLoading } = useSWR<{ results: LeadRow[] }>(
    open ? `/v1/${workspaceId}/leads/?${new URLSearchParams({ page: "1", page_size: "8", ...(search ? { search } : {}) })}` : null,
    (url: string) => apiClient.get(url),
  );
  const leads = data?.results || [];

  const link = async (lead: LeadRow) => {
    setLinkingId(lead.id);
    try {
      const updated: Conversation = await apiClient.patch(
        `/v1/${workspaceId}/conversations/${conversation.id}/lead/`,
        { lead_id: lead.id },
      );
      mutate(`/v1/${workspaceId}/conversations/${conversation.id}/`, updated, { revalidate: false });
      mutate((key) => typeof key === "string" && key.startsWith(`/v1/${workspaceId}/conversations/?`), undefined, { revalidate: true });
      toast.success(`Linked to ${leadDisplayName(lead)}`);
      if (updated?.event_mismatch) toast("This lead belongs to a different event than the recording.", { icon: "ℹ️" });
      onOpenChange(false);
    } catch (error) {
      toast.error((error as Error)?.message || "Could not link the lead.");
    } finally {
      setLinkingId("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !linkingId && onOpenChange(next)}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle>Link to lead</DialogTitle>
          <DialogDescription>
            The summary, interest level and captured details go to the lead you pick. Empty lead fields are filled; nothing is overwritten.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search leads by name, email or company"
            className="h-10 w-full rounded-xl border border-neutral-200 bg-white pl-9 pr-3 text-sm outline-none placeholder:text-neutral-400 focus:border-neutral-400"
          />
        </div>
        <div className="-mx-1 max-h-80 space-y-1 overflow-y-auto px-1">
          {isLoading && (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
            </div>
          )}
          {!isLoading && leads.length === 0 && (
            <p className="py-8 text-center text-sm text-neutral-400">
              {search ? `No lead matches "${search}". Add the lead in Leads first, then link it here.` : "No leads in this workspace yet."}
            </p>
          )}
          {leads.map((lead) => (
            <button
              key={lead.id}
              type="button"
              onClick={() => link(lead)}
              disabled={!!linkingId}
              className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left transition hover:border-neutral-200 hover:bg-neutral-50 disabled:opacity-50"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                {linkingId === lead.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRound className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-neutral-900">{leadDisplayName(lead)}</span>
                <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-neutral-500">
                  {lead.company && (
                    <span className="flex items-center gap-1 truncate"><Building2 className="h-3 w-3" />{lead.company}</span>
                  )}
                  {lead.email && (
                    <span className="flex items-center gap-1 truncate"><Mail className="h-3 w-3" />{lead.email}</span>
                  )}
                </span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
