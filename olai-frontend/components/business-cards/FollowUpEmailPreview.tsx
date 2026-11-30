import type { LeadCaptureConfig } from "./types";
import type { FollowUpMergePreviewContext } from "@/lib/connectionFollowUpPreview";
import { getFollowUpPreviewSubjectBody } from "@/lib/connectionFollowUpPreview";

type Props = {
  leadCaptureConfig: LeadCaptureConfig;
  /** Real member + card URL; visitor labels for lead fields (no fake inboxes). */
  mergeContext: FollowUpMergePreviewContext;
  className?: string;
};

/**
 * Large email-style preview for the template editor (Follow-up tab).
 * Uses real member email for Reply and visitor labels for the lead (To).
 */
export default function FollowUpEmailPreview({
  leadCaptureConfig,
  mergeContext,
  className = "",
}: Props) {
  const { subject, body } = getFollowUpPreviewSubjectBody(
    leadCaptureConfig,
    mergeContext as Record<string, string>,
  );
  const delayMin = Math.max(
    0,
    leadCaptureConfig.connection_follow_up_delay_minutes ?? 30,
  );
  const enabled = !!leadCaptureConfig.connection_follow_up_enabled;

  const toLine = mergeContext.lead_email || "Visitor's email";
  const replyLine = mergeContext.member_email?.trim() || "—";

  return (
    <div
      className={`w-full overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-xl ring-1 ring-black/5 ${className}`}
    >
      <div className="flex items-center gap-2 border-b border-gray-100 bg-gray-50/90 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-red-400/90" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400/90" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/90" />
        <span className="ml-2 text-[11px] font-medium text-gray-500">
          Connection follow-up
        </span>
        {!enabled ? (
          <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
            Draft — not sending
          </span>
        ) : (
          <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
            Sends after {delayMin} min
          </span>
        )}
      </div>

      <div className="space-y-0 px-1 pb-4 pt-3 sm:px-3">
        <div className="border-b border-gray-100 px-3 py-2 text-[11px] text-gray-600">
          <div className="flex gap-2">
            <span className="w-12 shrink-0 text-gray-400">To</span>
            <span className="min-w-0 font-medium text-gray-800">{toLine}</span>
          </div>
          <div className="mt-1 flex gap-2">
            <span className="w-12 shrink-0 text-gray-400">Reply</span>
            <span className="min-w-0 break-all text-gray-700">{replyLine}</span>
          </div>
          <p className="mt-2 text-[10px] leading-snug text-gray-400">
            To: filled with the visitor’s real email when they submit. Reply:
            your card work email (same as the live send).
          </p>
        </div>

        <div className="px-3 pt-3">
          <p className="text-[15px] font-semibold leading-snug text-gray-900">
            {subject || "—"}
          </p>
          <div className="mt-4 min-h-[120px] whitespace-pre-wrap border-t border-gray-50 pt-3 text-[13px] leading-relaxed text-gray-800">
            {body || "—"}
          </div>
        </div>
      </div>
    </div>
  );
}
