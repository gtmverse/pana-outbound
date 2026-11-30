import Link from "next/link";
import { ExternalLink, StickyNote } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import ChatNotesPanel from "@/components/notes/ChatNotesPanel";
import { UserAvatar } from "@/components/ui/user-avatar";
import { workspacePath } from "@/lib/workspacePath";

export type LeadNotesSheetLead = {
  id: string;
  slug?: string | null;
  display_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

function leadDisplayName(lead: LeadNotesSheetLead): string {
  if (lead.display_name?.trim()) return lead.display_name.trim();
  const parts = [lead.first_name, lead.last_name].filter(Boolean);
  if (parts.length) return parts.join(" ");
  return lead.email || "Lead";
}

interface LeadNotesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: LeadNotesSheetLead | null;
  workspaceId: string;
  canEdit?: boolean;
}

export default function LeadNotesSheet({
  open,
  onOpenChange,
  lead,
  workspaceId,
  canEdit = false,
}: LeadNotesSheetProps) {
  const leadId = lead?.id || null;
  const name = lead ? leadDisplayName(lead) : "Lead";
  const fullRecordHref = lead
    ? workspacePath(workspaceId, `/leads/${lead.slug || lead.id}`)
    : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full max-h-[100dvh] w-full flex-col gap-0 overflow-hidden border-l border-gray-200 p-0 sm:max-w-md"
      >
        <SheetHeader className="shrink-0 space-y-0 border-b border-gray-100 bg-gradient-to-br from-primary/5 via-white to-white px-5 pb-4 pt-5 pr-12 text-left">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <StickyNote className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <SheetTitle className="truncate text-base font-semibold leading-tight text-gray-900">
                Notes
              </SheetTitle>
              <SheetDescription className="mt-1 truncate text-sm text-gray-500">
                {name}
                {lead?.email ? ` · ${lead.email}` : ""}
              </SheetDescription>
            </div>
          </div>
          {lead ? (
            <div className="!mt-3 flex items-center gap-2.5 rounded-xl border border-gray-100 bg-white/80 px-3 py-2.5">
              <UserAvatar
                name={name}
                email={lead.email || undefined}
                toneSeed={lead.email || name}
                src={lead.avatar_url || undefined}
                size="sm"
                className="shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-gray-900">
                  {name}
                </p>
                {lead.email ? (
                  <p className="truncate text-xs text-gray-500">{lead.email}</p>
                ) : null}
              </div>
              {fullRecordHref ? (
                <Link
                  href={fullRecordHref}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-[#8061FF] transition-colors hover:bg-violet-50"
                >
                  Open
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>
          ) : null}
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col px-4 py-4">
          {open && leadId ? (
            <ChatNotesPanel
              workspaceId={workspaceId}
              notesUrl={`/v1/${workspaceId}/leads/${leadId}/notes/`}
              noteDeleteUrl={(noteId) =>
                `/v1/${workspaceId}/leads/${leadId}/notes/${noteId}/`
              }
              attachmentModule="lead_note"
              canEdit={canEdit}
              className="flex min-h-0 flex-1"
              listClassName="min-h-0 flex-1 max-h-none"
              emptyHint="Add a note for this lead."
            />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
