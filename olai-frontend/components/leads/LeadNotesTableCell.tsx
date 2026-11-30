"use client";

import { useEffect, useState, type ReactElement } from "react";
import { Loader2, StickyNote } from "lucide-react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type LeadLatestNote = {
  id?: string | null;
  body?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type LeadNotesPreview = {
  notes_count: number;
  latest_note: LeadLatestNote | null;
};

type LeadNotesTableCellProps = {
  lead: {
    id: string;
    notes_count?: number | null;
    latest_note?: LeadLatestNote | null;
    display_name?: string | null;
    email?: string | null;
  };
  workspaceId: string;
  canEdit?: boolean;
  onOpenSheet: () => void;
  onPreviewChange?: (preview: LeadNotesPreview) => void;
};

function previewFromLead(lead: LeadNotesTableCellProps["lead"]): LeadNotesPreview {
  const count = Number(lead.notes_count ?? 0) || 0;
  return {
    notes_count: count,
    latest_note: lead.latest_note || null,
  };
}

export function LeadNotesTableCell({
  lead,
  workspaceId,
  canEdit = false,
  onOpenSheet,
  onPreviewChange,
}: LeadNotesTableCellProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const preview = previewFromLead(lead);
  const count = preview.notes_count;
  const body = (preview.latest_note?.body || "").trim();
  const displayText = body || (count > 0 ? "Note" : "");

  useEffect(() => {
    if (!open) return;
    setDraft(preview.latest_note?.body || "");
  }, [open, preview.latest_note?.body, preview.latest_note?.id]);

  const handleTriggerClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (count > 1) {
      onOpenSheet();
    }
  };

  const handleSave = async () => {
    if (!canEdit || saving) return;
    const text = draft.trim();
    if (!text) {
      toast.error("Note cannot be empty");
      return;
    }

    setSaving(true);
    try {
      const noteId = preview.latest_note?.id;
      if (noteId && count === 1) {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.id}/notes/${noteId}/`,
          { body: text },
        );
        onPreviewChange?.({
          notes_count: 1,
          latest_note: {
            id: updated?.id || noteId,
            body: updated?.body ?? text,
            created_at: updated?.created_at,
            updated_at: updated?.updated_at,
          },
        });
      } else {
        const created = await apiClient.post(
          `/v1/${workspaceId}/leads/${lead.id}/notes/`,
          { body: text },
        );
        onPreviewChange?.({
          notes_count: Math.max(1, count + 1),
          latest_note: {
            id: created?.id,
            body: created?.body ?? text,
            created_at: created?.created_at,
            updated_at: created?.updated_at,
          },
        });
      }
      toast.success("Note saved");
      setOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save note");
    } finally {
      setSaving(false);
    }
  };

  const triggerButton = (
    <button
      type="button"
      className={cn(
        "group flex w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-sm transition-colors",
        "hover:bg-violet-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-200",
        displayText ? "text-gray-700" : "text-gray-400",
      )}
      aria-label={
        count > 1
          ? `View ${count} notes`
          : displayText
            ? "Edit note"
            : "Add note"
      }
      onClick={handleTriggerClick}
    >
      <StickyNote
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          displayText ? "text-violet-500" : "text-gray-400",
        )}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate">
        {displayText || "Add note…"}
      </span>
      {count > 1 ? (
        <span className="shrink-0 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums text-violet-700">
          {count}
        </span>
      ) : null}
    </button>
  );

  const wrapWithNoteTooltip = (node: ReactElement) => {
    if (!body) return node;
    return (
      <TooltipProvider delayDuration={250}>
        <Tooltip open={open ? false : undefined}>
          <TooltipTrigger asChild>{node}</TooltipTrigger>
          <TooltipContent
            side="top"
            align="start"
            sideOffset={6}
            className="max-w-sm whitespace-pre-wrap break-words text-xs leading-relaxed"
          >
            {body}
            <span className="mt-1 block text-[10px] font-medium text-muted-foreground">
              {count > 1
                ? `+${count - 1} more · click to view all`
                : "click to edit"}
            </span>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  };

  if (count > 1) {
    return wrapWithNoteTooltip(triggerButton);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {wrapWithNoteTooltip(
        <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>,
      )}
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        className="w-[320px] p-3 shadow-lg"
        onClick={(e) => e.stopPropagation()}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            {count === 0 ? "New note" : "Edit note"}
          </p>
          <button
            type="button"
            className="text-xs font-medium text-violet-600 hover:text-violet-700"
            onClick={() => {
              setOpen(false);
              onOpenSheet();
            }}
          >
            Open all notes
          </button>
        </div>
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write a note…"
          rows={4}
          disabled={!canEdit || saving}
          className="min-h-[96px] resize-none text-sm"
          autoFocus
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void handleSave();
            }
          }}
        />
        <div className="mt-2.5 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          {canEdit ? (
            <Button
              type="button"
              size="sm"
              disabled={saving || !draft.trim()}
              onClick={() => void handleSave()}
            >
              {saving ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save"
              )}
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
