import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { OverviewSection } from "@/components/leads/lead-overview-section";
import { LeadFormSection } from "@/components/leads/lead-form-ui";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/eventUtils";
import {
  PLATFORM_LABELS,
  SIGNAL_TYPE_META,
} from "@/components/events/pre-event-signals/constants";
import { scoreColor } from "@/components/events/pre-event-signals/utils";

export interface LeadPreEventSignalItem {
  id?: string;
  signal_id?: string;
  platform?: string;
  signal_type?: string;
  social_name?: string;
  social_handle?: string;
  social_profile_url?: string;
  social_headline?: string;
  avatar_url?: string;
  post_url?: string;
  post_content?: string;
  signal_date?: string | null;
  engagement_count?: number;
  signal_score?: number;
  icp_score?: number | null;
  icp_match_status?: string;
  score_breakdown?: Record<string, unknown>;
  enrichment_snapshot?: Record<string, unknown>;
  source?: string;
}

function signalTypeLabel(signalType?: string) {
  return SIGNAL_TYPE_META[signalType || ""]?.label || signalType || "Signal";
}

function icpBadgeClass(status?: string) {
  if (status === "strong") return "border-green-200 bg-green-50 text-green-800";
  if (status === "partial") return "border-amber-200 bg-amber-50 text-amber-900";
  if (status === "weak") return "border-gray-200 bg-gray-50 text-gray-600";
  return "border-gray-200 bg-gray-50 text-gray-600";
}

function formatSignalDate(value?: string | null) {
  if (!value) return null;
  const formatted = formatDateTime(value);
  if (!formatted?.date || formatted.date === "Invalid Date") return null;
  return formatted.time && formatted.time !== "TBA"
    ? `${formatted.date} · ${formatted.time}`
    : formatted.date;
}

const POST_PREVIEW_MAX_CHARS = 320;
const POST_PREVIEW_MAX_LINES = 6;

function isLongPostContent(content: string) {
  const trimmed = content.trim();
  if (trimmed.length > POST_PREVIEW_MAX_CHARS) return true;
  return trimmed.split("\n").length > POST_PREVIEW_MAX_LINES;
}

function ExpandablePostContent({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = isLongPostContent(content);

  return (
    <div className="mt-3 rounded-lg border border-gray-200 bg-white px-3.5 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
        Social post
      </p>
      <p
        className={cn(
          "mt-2 whitespace-pre-wrap text-sm leading-relaxed text-gray-800",
          !expanded && isLong && "line-clamp-6",
        )}
      >
        {content}
      </p>
      {isLong ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-2 text-xs font-medium text-gray-600 transition-colors hover:text-gray-900"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}

function PreEventSignalCard({ signal }: { signal: LeadPreEventSignalItem }) {
  const displayName =
    signal.social_name || signal.social_handle || "Unknown contact";
  const platformLabel =
    PLATFORM_LABELS[signal.platform || ""] || signal.platform || "Social";
  const signalDate = formatSignalDate(signal.signal_date);
  const enrichment = signal.enrichment_snapshot || {};
  const enrichmentCompany =
    typeof enrichment.company === "string" ? enrichment.company : "";
  const enrichmentTitle =
    typeof enrichment.job_title === "string" ? enrichment.job_title : "";

  return (
    <article className="rounded-xl border border-gray-200/90 bg-gray-50/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="truncate text-sm font-semibold text-gray-900">
              {displayName}
            </h4>
            <Badge variant="outline" className="text-xs font-normal">
              {platformLabel}
            </Badge>
            <Badge
              variant="outline"
              className={cn(
                "text-xs font-normal",
                SIGNAL_TYPE_META[signal.signal_type || ""]?.className,
              )}
            >
              {signalTypeLabel(signal.signal_type)}
            </Badge>
          </div>
          {(signal.social_headline || enrichmentTitle || enrichmentCompany) && (
            <p className="mt-1 text-xs text-gray-600">
              {[enrichmentTitle || signal.social_headline, enrichmentCompany]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {signal.signal_score != null ? (
            <span
              className={cn(
                "inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                scoreColor(signal.signal_score),
              )}
            >
              Score {signal.signal_score}
            </span>
          ) : null}
          {signal.icp_match_status && signal.icp_match_status !== "unknown" ? (
            <Badge variant="outline" className={icpBadgeClass(signal.icp_match_status)}>
              ICP {signal.icp_match_status}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
        {signalDate ? <span>{signalDate}</span> : null}
        {signal.engagement_count != null && signal.engagement_count > 0 ? (
          <span>{signal.engagement_count} engagements</span>
        ) : null}
        {signal.icp_score != null ? (
          <span>ICP score {signal.icp_score}</span>
        ) : null}
      </div>

      {signal.post_content ? (
        <ExpandablePostContent content={signal.post_content} />
      ) : null}

      <div className="mt-3 flex flex-wrap gap-3 text-xs">
        {signal.post_url ? (
          <Link
            href={signal.post_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-gray-700 hover:text-gray-900"
          >
            View post
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        ) : null}
        {signal.social_profile_url ? (
          <Link
            href={signal.social_profile_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-gray-700 hover:text-gray-900"
          >
            Profile
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>
    </article>
  );
}

interface LeadPreEventSignalsContentProps {
  workspaceId: string;
  leadId: string;
}

export function useLeadPreEventSignals(workspaceId?: string, leadId?: string) {
  return useSWR(
    workspaceId && leadId
      ? `lead-pre-event-signals-${workspaceId}-${leadId}`
      : null,
    async () => {
      const response = await apiClient.get(
        `/v1/${workspaceId}/leads/${leadId}/pre-event-signals/`,
      );
      return (response?.results || []) as LeadPreEventSignalItem[];
    },
  );
}

export function LeadPreEventSignalsContent({
  workspaceId,
  leadId,
}: LeadPreEventSignalsContentProps) {
  const { data: signals, isLoading } = useLeadPreEventSignals(
    workspaceId,
    leadId,
  );

  if (isLoading) {
    return <p className="text-sm text-gray-500">Loading pre-event signals…</p>;
  }

  if (!signals?.length) return null;

  return (
    <div className="space-y-3">
      {signals.map((signal) => (
        <PreEventSignalCard
          key={signal.id || signal.signal_id}
          signal={signal}
        />
      ))}
    </div>
  );
}

interface LeadOverviewPreEventSignalsProps {
  workspaceId: string;
  leadId: string;
}

export default function LeadOverviewPreEventSignals({
  workspaceId,
  leadId,
}: LeadOverviewPreEventSignalsProps) {
  const { data: signals, isLoading } = useLeadPreEventSignals(
    workspaceId,
    leadId,
  );

  if (!isLoading && !signals?.length) return null;

  return (
    <OverviewSection
      title="Pre-event signals"
      count={isLoading ? undefined : signals?.length}
    >
      {isLoading ? (
        <p className="text-sm text-gray-500">Loading pre-event signals…</p>
      ) : (
        <div className="space-y-3">
          {signals?.map((signal) => (
            <PreEventSignalCard
              key={signal.id || signal.signal_id}
              signal={signal}
            />
          ))}
        </div>
      )}
    </OverviewSection>
  );
}

interface LeadFormPreEventSignalsProps {
  workspaceId?: string;
  leadId?: string;
}

export function LeadFormPreEventSignals({
  workspaceId,
  leadId,
}: LeadFormPreEventSignalsProps) {
  const { data: signals, isLoading } = useLeadPreEventSignals(
    workspaceId,
    leadId,
  );

  if (!workspaceId || !leadId) return null;
  if (!isLoading && !signals?.length) return null;

  return (
    <LeadFormSection
      title="Pre-event signals"
      description="Original social signal and enrichment context captured before conversion. This data is preserved separately from notes."
    >
      <LeadPreEventSignalsContent workspaceId={workspaceId} leadId={leadId} />
    </LeadFormSection>
  );
}
