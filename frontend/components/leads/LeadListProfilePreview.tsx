import { useCallback, useRef, useState, type ReactNode } from "react";
import { Mail, Phone, Copy } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { leadSourceLabel } from "@/lib/leadSource";
import {
  statusLabel,
  statusPillClass,
  type LeadStatusRecord,
} from "@/lib/lead-statuses";
import { cn } from "@/lib/utils";

const HOVER_OPEN_MS = 280;
const HOVER_CLOSE_MS = 120;

function leadDisplayName(lead: any): string {
  if (lead.first_name || lead.last_name) {
    return `${lead.first_name || ""} ${lead.last_name || ""}`.trim();
  }
  return lead.display_name || lead.email || "Unknown lead";
}

function ProfileLine({
  icon: Icon,
  value,
  copyLabel,
  onCopy,
}: {
  icon: typeof Mail;
  value: string;
  copyLabel: string;
  onCopy: (value: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 text-sm text-gray-600 min-w-0">
      <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" />
      <span className="truncate min-w-0 flex-1">{value}</span>
      <button
        type="button"
        className="shrink-0 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
        aria-label={`Copy ${copyLabel}`}
        onClick={(e) => {
          e.stopPropagation();
          onCopy(value);
        }}
      >
        <Copy className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function LeadProfileCard({
  lead,
  statusMap,
}: {
  lead: any;
  statusMap: Map<string, LeadStatusRecord>;
}) {
  const name = leadDisplayName(lead);
  const pill = statusPillClass(lead.status, statusMap);
  const subtitle = [lead.job_title, lead.company].filter(Boolean).join(" · ");

  const handleCopy = useCallback((value: string, label: string) => {
    void copyTextToClipboard(value, `${label} copied`);
  }, []);

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-start gap-3">
        <UserAvatar
          name={name}
          email={lead.email}
          src={lead.avatar_url}
          size="lg"
          className="shrink-0"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold text-gray-900 truncate">{name}</p>
          {subtitle ? (
            <p className="text-xs text-gray-500 truncate">{subtitle}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className={pill.className} style={pill.style}>
              {statusLabel(lead.status, statusMap)}
            </span>
            {typeof lead.lead_score === "number" ? (
              <span className="text-xs text-gray-500 tabular-nums">
                Score {lead.lead_score}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 border-t border-gray-100 pt-3">
        {lead.email ? (
          <ProfileLine
            icon={Mail}
            value={lead.email}
            copyLabel="Email"
            onCopy={(v) => handleCopy(v, "Email")}
          />
        ) : null}
        {lead.phone ? (
          <ProfileLine
            icon={Phone}
            value={lead.phone}
            copyLabel="Phone"
            onCopy={(v) => handleCopy(v, "Phone")}
          />
        ) : null}
        {lead.source ? (
          <p className="text-xs text-gray-500">
            Source:{" "}
            <span className="font-medium text-gray-700">
              {leadSourceLabel(lead.source, lead.raw_payload, lead.matched_crm_provider)}
            </span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function LeadListProfilePreview({
  lead,
  statusMap,
  children,
}: {
  lead: any;
  statusMap: Map<string, LeadStatusRecord>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = () => {
    if (openTimer.current) clearTimeout(openTimer.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  };

  const scheduleOpen = () => {
    clearTimers();
    openTimer.current = setTimeout(() => setOpen(true), HOVER_OPEN_MS);
  };

  const scheduleClose = () => {
    clearTimers();
    closeTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_MS);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          className="min-w-0"
          onMouseEnter={scheduleOpen}
          onMouseLeave={scheduleClose}
        >
          {children}
        </div>
      </PopoverAnchor>
      <PopoverContent
        side="right"
        align="start"
        className={cn("w-80 p-0 pointer-events-auto")}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <LeadProfileCard lead={lead} statusMap={statusMap} />
      </PopoverContent>
    </Popover>
  );
}
