import { useMemo, useState } from "react";
import { Calendar, Check, ChevronDown, Loader2, Search } from "lucide-react";
import { TableCell } from "@/components/ui/table";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type LeadEventOption = { id: string; name: string; start_date?: string | null };

/** Event column cell: shows the lead's event and, when editable, lets you pick another inline. */
export function LeadEventTableCell({
  lead,
  colId,
  eventName,
  events,
  onEventChange,
  updatingEventLeadId,
}: {
  lead: any;
  colId: string;
  eventName: string;
  events?: LeadEventOption[];
  onEventChange?: (lead: any, eventId: string | null) => void | Promise<void>;
  updatingEventLeadId?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const isUpdating = updatingEventLeadId === String(lead.id);
  const currentId = lead.event?.id ? String(lead.event.id) : "";

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = events || [];
    return q ? list.filter((e) => (e.name || "").toLowerCase().includes(q)) : list;
  }, [events, query]);

  const label = (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 text-xs font-medium text-gray-600">
      {isUpdating ? (
        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-gray-400" aria-hidden />
      ) : (
        <Calendar className="h-3 w-3 shrink-0 text-gray-400" aria-hidden />
      )}
      <span className="truncate">{eventName || "Add event"}</span>
    </span>
  );

  if (!onEventChange) {
    return (
      <TableCell key={colId} className="max-w-[14rem] align-middle" title={eventName}>
        {eventName ? (
          <span className="inline-flex max-w-full items-center rounded-lg border border-gray-100 bg-gray-50 px-2 py-1">
            {label}
          </span>
        ) : (
          <span className="text-gray-400">—</span>
        )}
      </TableCell>
    );
  }

  const pick = (eventId: string | null) => {
    setOpen(false);
    setQuery("");
    if ((eventId || "") !== currentId) void onEventChange(lead, eventId);
  };

  return (
    <TableCell
      key={colId}
      className="max-w-[14rem] align-middle"
      onClick={(e) => e.stopPropagation()}
    >
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setQuery(""); }}>
        <PopoverTrigger asChild disabled={isUpdating}>
          <button
            type="button"
            title={eventName || undefined}
            aria-label={`Change event for ${lead.display_name || lead.email || "lead"}`}
            className={cn(
              "inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-1 transition-colors hover:border-gray-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              eventName ? "border-gray-100 bg-gray-50" : "border-dashed border-gray-200 bg-white",
              isUpdating && "cursor-wait opacity-60",
            )}
          >
            {label}
            <ChevronDown className="h-3 w-3 shrink-0 text-gray-400" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-0">
          <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search events…"
              className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
            />
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {matches.map((event) => {
              const id = String(event.id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => pick(id)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-gray-50"
                >
                  <Check className={cn("h-3.5 w-3.5 shrink-0", id === currentId ? "text-primary" : "invisible")} />
                  <span className="min-w-0 flex-1 truncate">{event.name}</span>
                  {event.start_date ? (
                    <span className="shrink-0 text-xs text-gray-400">{String(event.start_date).slice(0, 10)}</span>
                  ) : null}
                </button>
              );
            })}
            {!matches.length ? (
              <p className="px-3 py-2 text-sm text-gray-400">No events found</p>
            ) : null}
          </div>
          {currentId ? (
            <button
              type="button"
              onClick={() => pick(null)}
              className="w-full border-t border-gray-100 px-3 py-2 text-left text-sm text-gray-500 hover:bg-gray-50"
            >
              Remove event
            </button>
          ) : null}
        </PopoverContent>
      </Popover>
    </TableCell>
  );
}
