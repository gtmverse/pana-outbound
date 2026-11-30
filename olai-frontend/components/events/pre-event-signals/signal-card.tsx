// @ts-nocheck
import { useState } from "react";
import Link from "next/link";
import {
  Check,
  ExternalLink,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { SIGNAL_TYPE_META } from "./constants";
import {
  companyLogoUrl,
  displayName,
  formatSignalContext,
  parseHeadline,
  scoreColor,
} from "./utils";

function SignalScoreBadge({ score, breakdown }) {
  const badge = (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
        scoreColor(score),
      )}
    >
      {score}
    </span>
  );
  if (!breakdown || typeof breakdown !== "object") return badge;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{badge}</TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs space-y-1">
          <div className="text-xs">
            Base {breakdown.base ?? "—"} · Engagement {breakdown.engagement ?? "—"}
          </div>
          {breakdown.decay_multiplier != null && breakdown.decay_multiplier < 1.0 && (
            <div className="text-xs text-amber-500">
              ×{breakdown.decay_multiplier} time decay
              {breakdown.days_before_event != null &&
                ` (${breakdown.days_before_event}d before event)`}
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function IcpMatchBadge({ status }) {
  if (!status || status === "unknown") return null;
  const label =
    status === "strong"
      ? "ICP match"
      : status === "partial"
        ? "Partial"
        : "Weak ICP";
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-xs font-normal",
        status === "strong" && "border-green-200 bg-green-50 text-green-800",
        status === "partial" && "border-amber-200 bg-amber-50 text-amber-900",
      )}
    >
      {label}
    </Badge>
  );
}

function EnrichmentBadge({ status, stale, reason }) {
  if (!status) return null;
  if (status === "completed") {
    return (
      <Badge className="text-xs bg-green-100 text-green-800 hover:bg-green-100">
        Enriched
      </Badge>
    );
  }
  if (status === "in_progress" || status === "pending") {
    return (
      <Badge variant="outline" className="text-xs">
        {stale ? "Enrichment delayed" : "Enriching…"}
      </Badge>
    );
  }
  if (status === "failed" && reason === "apollo_not_configured") {
    return (
      <Badge variant="secondary" className="text-xs">
        Enrichment unavailable
      </Badge>
    );
  }
  if (status === "failed" || status === "skipped") {
    return <Badge variant="secondary" className="text-xs">Needs review</Badge>;
  }
  return null;
}

function Avatar({ signal }) {
  const name = displayName(signal);
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  if (signal.avatar_url) {
    return (
      <img
        src={signal.avatar_url}
        alt=""
        className="h-11 w-11 rounded-full object-cover bg-gray-100 ring-2 ring-white"
      />
    );
  }
  return (
    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-slate-100 to-slate-200 text-sm font-semibold text-slate-600 ring-2 ring-white">
      {initials || "?"}
    </div>
  );
}

function CompanyLogo({ company }) {
  const url = companyLogoUrl(company);
  const [failed, setFailed] = useState(false);
  if (!company) return null;
  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        className="h-6 w-6 rounded object-contain bg-white border border-gray-100"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div className="flex h-6 w-6 items-center justify-center rounded bg-gray-100 text-[10px] font-bold text-gray-500">
      {company.slice(0, 2).toUpperCase()}
    </div>
  );
}

export function SignalCard({
  signal,
  workspaceId,
  blurred = false,
  convertingId,
  enrichingId,
  onApprove,
  onDismiss,
  onEnrich,
}) {
  const { title, company } = parseHeadline(signal.social_headline);
  const meta = SIGNAL_TYPE_META[signal.signal_type];
  const stale = signal.lead && ["pending", "in_progress"].includes(signal.enrichment_status);

  if (blurred) {
    return (
      <div className="relative overflow-hidden rounded-xl border border-gray-200 bg-white p-4 select-none">
        <div className="flex gap-3 blur-[6px] opacity-60 pointer-events-none">
          <div className="h-11 w-11 rounded-full bg-gray-200" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-40 rounded bg-gray-200" />
            <div className="h-3 w-56 rounded bg-gray-100" />
            <div className="h-3 w-full rounded bg-gray-100" />
          </div>
          <div className="h-6 w-10 rounded-full bg-gray-200" />
        </div>
        <div className="absolute inset-0 flex items-center justify-center bg-white/40 backdrop-blur-[2px]">
          <Sparkles className="h-5 w-5 text-gray-400" />
        </div>
      </div>
    );
  }

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex gap-3">
        <Avatar signal={signal} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="font-semibold text-gray-900 truncate">
                {displayName(signal)}
              </h4>
              <p className="text-sm text-gray-600 truncate">
                {[title, company].filter(Boolean).join(" · ") ||
                  signal.social_headline ||
                  "—"}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <SignalScoreBadge
                score={signal.signal_score}
                breakdown={signal.score_breakdown}
              />
              <IcpMatchBadge status={signal.icp_match_status} />
            </div>
          </div>

          <p className="mt-1.5 text-xs text-gray-500">
            {formatSignalContext(signal)}
          </p>

          {signal.post_content && (
            <p className="mt-2 text-sm text-gray-700 line-clamp-2 italic">
              &ldquo;{signal.post_content}&rdquo;
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {company && <CompanyLogo company={company} />}
            {meta && (
              <span
                className={cn(
                  "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                  meta.className,
                )}
              >
                {meta.label}
              </span>
            )}
            <Badge
              variant={
                signal.review_status === "approved"
                  ? "default"
                  : signal.review_status === "dismissed"
                    ? "secondary"
                    : "outline"
              }
              className="text-xs capitalize"
            >
              {signal.review_status}
            </Badge>
            <EnrichmentBadge
              status={signal.enrichment_status}
              reason={signal.enrichment_reason}
              stale={stale}
            />
          </div>

          {signal.enrichment_status === "completed" && signal.lead_slug && (
            <p className="mt-2 text-xs text-green-700">
              Profile enriched — view lead for full contact details
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
        {signal.social_profile_url && (
          <a
            href={signal.social_profile_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Profile
          </a>
        )}
        {signal.lead_slug && workspaceId && (
          <Link
            href={workspacePath(workspaceId, `/leads/${signal.lead_slug}`)}
            className="text-xs text-primary hover:underline ml-auto"
          >
            View lead →
          </Link>
        )}
        {signal.review_status === "pending" && (
          <div className="flex flex-wrap gap-2 ml-auto">
            {!signal.enrichment_status && (
              <Button
                size="sm"
                variant="outline"
                disabled={enrichingId === signal.id}
                onClick={() => onEnrich?.(signal)}
              >
                {enrichingId === signal.id ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 mr-1" />
                    Enrich
                  </>
                )}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="text-gray-600"
              onClick={() => onDismiss?.(signal.id)}
            >
              <X className="h-3.5 w-3.5 mr-1" />
              Dismiss
            </Button>
            <Button
              size="sm"
              disabled={convertingId === signal.id}
              onClick={() => onApprove?.(signal)}
            >
              {convertingId === signal.id ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <Check className="h-3.5 w-3.5 mr-1" />
                  Approve → Lead
                </>
              )}
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

export function BlurredRevealBanner({
  hiddenCount,
  creditsAvailable,
  onEnrichAll,
  enriching,
}) {
  if (hiddenCount <= 0) return null;
  return (
    <div className="rounded-xl border-2 border-dashed border-primary/30 bg-gradient-to-b from-primary/5 to-white p-6 text-center space-y-3">
      <p className="text-lg font-semibold text-gray-900">
        + {hiddenCount.toLocaleString()} more signal{hiddenCount !== 1 ? "s" : ""} found
      </p>
      <p className="text-sm text-gray-600 max-w-md mx-auto">
        Enrich to reveal full profiles, company details, and contact information
        via Apollo.
      </p>
      <p className="text-xs text-gray-500">
        ~{hiddenCount} credit{hiddenCount !== 1 ? "s" : ""} · {creditsAvailable} available
      </p>
      <Button onClick={onEnrichAll} disabled={enriching} size="lg">
        {enriching ? (
          <>
            <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
            Enriching…
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4 mr-2" />
            Enrich all {hiddenCount} signals
          </>
        )}
      </Button>
    </div>
  );
}
