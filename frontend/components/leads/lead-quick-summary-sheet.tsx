import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import Link from "next/link";
import useSWR from "swr";
import {
  HiOutlineAtSymbol,
  HiOutlineBriefcase,
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineFire,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineTag,
  HiOutlineUser,
} from "react-icons/hi2";
import { ExternalLink } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import { leadSourceLabel } from "@/lib/leadSource";
import { statusLabel, statusPillClass } from "@/lib/lead-statuses";
import { normalizeLeadApiResponse } from "@/lib/normalizeLeadApi";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";

export type LeadQuickSummary = {
  id?: string | number | null;
  slug?: string | null;
  display_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  job_title?: string | null;
  source?: string | null;
  status?: string | null;
  lead_score?: number | string | null;
  interest_level?: string | null;
  captured_at?: string | null;
  created_at?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  address?: string | null;
  tags?: unknown;
  additional_emails?: unknown;
  additional_phones?: unknown;
  raw_payload?: Record<string, unknown> | null;
  event_channel?: string | null;
  captured_by_name?: string | null;
  captured_by?: { name?: string | null; email?: string | null } | null;
  is_returning_attendee?: boolean | null;
  avatar_url?: string | null;
};

function asText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function asScore(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function leadQuickSummaryName(
  lead: LeadQuickSummary | null | undefined,
): string {
  if (!lead) return "Lead";
  const display = asText(lead.display_name);
  if (display) return display;
  const parts = [asText(lead.first_name), asText(lead.last_name)].filter(Boolean);
  if (parts.length) return parts.join(" ");
  return asText(lead.email) || "Lead";
}

export function leadQuickSummaryTagLabels(
  tags: unknown,
): { id: string; label: string }[] {
  if (!Array.isArray(tags)) return [];
  const out: { id: string; label: string }[] = [];
  tags.forEach((tag, index) => {
    if (typeof tag === "string" && tag.trim()) {
      out.push({ id: tag.trim(), label: tag.trim() });
      return;
    }
    if (!tag || typeof tag !== "object") return;
    const row = tag as Record<string, unknown>;
    const label =
      asText(row.title) || asText(row.name) || asText(row.tag_id) || asText(row.id);
    if (!label) return;
    const id = asText(row.tag_id) || asText(row.id) || `${label}-${index}`;
    out.push({ id, label });
  });
  return out;
}

function extraContactItems(
  raw: unknown,
): { id: string; value: string; label?: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { id: string; value: string; label?: string }[] = [];
  raw.forEach((item, index) => {
    if (typeof item === "string" && item.trim()) {
      out.push({ id: `extra-${index}`, value: item.trim() });
      return;
    }
    if (!item || typeof item !== "object") return;
    const row = item as Record<string, unknown>;
    const value = asText(row.value);
    if (!value) return;
    out.push({
      id: asText(row.id) || `extra-${index}`,
      value,
      label: asText(row.label) || asText(row.type) || undefined,
    });
  });
  return out;
}

export function mergeLeadQuickSummary(
  listLead: LeadQuickSummary | null | undefined,
  detailPayload: unknown,
): LeadQuickSummary {
  const list =
    listLead && typeof listLead === "object"
      ? (listLead as Record<string, unknown>)
      : {};
  const detail = normalizeLeadApiResponse(detailPayload);
  const extra =
    detail && typeof detail === "object" ? (detail as Record<string, unknown>) : {};
  return { ...list, ...extra } as LeadQuickSummary;
}

function formatDate(value?: string | null): string {
  const raw = asText(value);
  if (!raw) return "—";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatLocation(lead: LeadQuickSummary): string {
  return [asText(lead.city), asText(lead.state), asText(lead.country)]
    .filter(Boolean)
    .join(", ");
}

function interestLabel(level?: string | null): string {
  const text = asText(level);
  if (!text) return "—";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function capturedByLabel(lead: LeadQuickSummary): string {
  const named = asText(lead.captured_by_name);
  if (named) return named;
  const by = lead.captured_by;
  if (by && typeof by === "object") {
    return asText(by.name) || asText(by.email);
  }
  return "";
}

function scorePillClasses(score: number): string {
  if (score >= 80) return "bg-emerald-100 text-emerald-700";
  if (score >= 50) return "bg-amber-100 text-amber-700";
  if (score >= 25) return "bg-sky-100 text-sky-700";
  return "bg-gray-100 text-gray-700";
}

function SummaryRow({
  icon: Icon,
  label,
  children,
}: {
  icon: IconType;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[1rem_5.5rem_minmax(0,1fr)] items-start gap-x-2.5 py-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
      <span className="truncate pt-0.5 text-xs font-medium text-gray-500">
        {label}
      </span>
      <div className="min-w-0 text-sm text-gray-900">{children}</div>
    </div>
  );
}

interface LeadQuickSummarySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: LeadQuickSummary | null;
  workspaceId: string;
}

export default function LeadQuickSummarySheet({
  open,
  onOpenChange,
  lead,
  workspaceId,
}: LeadQuickSummarySheetProps) {
  const leadId = asText(lead?.slug) || asText(lead?.id) || null;
  const { statusMap } = useLeadStatuses(workspaceId);

  const { data: detail, isLoading, error } = useSWR(
    open && workspaceId && leadId
      ? ["lead-quick-summary", workspaceId, leadId]
      : null,
    () => apiClient.get(`/v1/${workspaceId}/leads/${leadId}/`),
    { revalidateOnFocus: false, shouldRetryOnError: false, errorRetryCount: 0 },
  );

  const merged = mergeLeadQuickSummary(lead, error ? null : detail);
  const name = leadQuickSummaryName(merged);
  const email = asText(merged.email);
  const phone = asText(merged.phone);
  const company = asText(merged.company);
  const jobTitle = asText(merged.job_title);
  const address = asText(merged.address);
  const location = formatLocation(merged);
  const score = asScore(merged.lead_score);
  const statusSlug = asText(merged.status) || null;
  const statusStyles = statusPillClass(statusSlug, statusMap);
  const tags = leadQuickSummaryTagLabels(merged.tags);
  const extraPhones = extraContactItems(merged.additional_phones);
  const extraEmails = extraContactItems(merged.additional_emails);
  const capturedBy = capturedByLabel(merged);
  const fullRecordHref =
    workspaceId && leadId ? workspacePath(workspaceId, `/leads/${leadId}`) : null;
  const sourceLabel = leadSourceLabel(
    asText(merged.source) || null,
    merged.raw_payload && typeof merged.raw_payload === "object"
      ? merged.raw_payload
      : null,
    asText(merged.event_channel) || null,
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full max-h-[100dvh] w-full flex-col gap-0 overflow-hidden border-l border-gray-200 p-0 sm:max-w-md"
      >
        <SheetHeader className="shrink-0 space-y-0 border-b border-gray-100 bg-gradient-to-br from-primary/5 via-white to-white px-5 pb-4 pt-5 pr-12 text-left">
          <div className="flex items-center gap-3">
            <UserAvatar
              name={name}
              email={email || undefined}
              toneSeed={email || name}
              src={asText(merged.avatar_url) || undefined}
              size="xl"
              className="shrink-0 ring-2 ring-white shadow-sm"
            />
            <div className="min-w-0 flex-1">
              <SheetTitle className="truncate text-base font-semibold leading-tight text-gray-900">
                {name}
              </SheetTitle>
              {email ? (
                <SheetDescription className="mt-1 truncate text-sm text-gray-500">
                  {email}
                </SheetDescription>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {statusSlug ? (
                  <span
                    className={statusStyles.className}
                    style={statusStyles.style}
                  >
                    {statusLabel(statusSlug, statusMap)}
                  </span>
                ) : null}
                {merged.is_returning_attendee ? (
                  <span className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-violet-200">
                    Returning
                  </span>
                ) : merged.is_returning_attendee === false ? (
                  <span className="inline-flex items-center rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 ring-1 ring-sky-200">
                    New attendee
                  </span>
                ) : null}
                {score !== null ? (
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
                      scorePillClasses(score),
                    )}
                  >
                    Score {score}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {isLoading && !detail && !error ? (
            <div className="space-y-3 py-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-10 rounded-lg bg-gray-100 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {company ? (
                <SummaryRow icon={HiOutlineBuildingOffice2} label="Company">
                  {company}
                </SummaryRow>
              ) : null}
              {jobTitle ? (
                <SummaryRow icon={HiOutlineBriefcase} label="Role">
                  {jobTitle}
                </SummaryRow>
              ) : null}
              {phone ? (
                <SummaryRow icon={HiOutlinePhone} label="Phone">
                  <a
                    href={`tel:${phone.replace(/\s/g, "")}`}
                    className="text-primary hover:underline"
                  >
                    {phone}
                  </a>
                </SummaryRow>
              ) : null}
              {extraPhones.map((item) => (
                <SummaryRow
                  key={`aphone-${item.id}`}
                  icon={HiOutlinePhone}
                  label={item.label || "Phone"}
                >
                  <a
                    href={`tel:${item.value.replace(/\s/g, "")}`}
                    className="text-primary hover:underline"
                  >
                    {item.value}
                  </a>
                </SummaryRow>
              ))}
              {email ? (
                <SummaryRow icon={HiOutlineAtSymbol} label="Email">
                  <a
                    href={`mailto:${email}`}
                    className="break-all text-primary hover:underline"
                  >
                    {email}
                  </a>
                </SummaryRow>
              ) : null}
              {extraEmails.map((item) => (
                <SummaryRow
                  key={`aemail-${item.id}`}
                  icon={HiOutlineAtSymbol}
                  label={item.label || "Email"}
                >
                  <a
                    href={`mailto:${item.value}`}
                    className="break-all text-primary hover:underline"
                  >
                    {item.value}
                  </a>
                </SummaryRow>
              ))}
              {address ? (
                <SummaryRow icon={HiOutlineMapPin} label="Address">
                  {address}
                </SummaryRow>
              ) : null}
              {location ? (
                <SummaryRow icon={HiOutlineMapPin} label="Location">
                  {location}
                </SummaryRow>
              ) : null}
              <SummaryRow icon={HiOutlineTag} label="Source">
                {sourceLabel}
              </SummaryRow>
              {asText(merged.interest_level) ? (
                <SummaryRow icon={HiOutlineFire} label="Interest">
                  {interestLabel(merged.interest_level)}
                </SummaryRow>
              ) : null}
              {score !== null ? (
                <SummaryRow icon={HiOutlineChartBar} label="Lead score">
                  {score}
                </SummaryRow>
              ) : null}
              <SummaryRow icon={HiOutlineCalendarDays} label="Captured">
                {formatDate(merged.captured_at || merged.created_at)}
              </SummaryRow>
              {capturedBy ? (
                <SummaryRow icon={HiOutlineUser} label="Captured by">
                  {capturedBy}
                </SummaryRow>
              ) : null}
              {tags.length > 0 ? (
                <SummaryRow icon={HiOutlineTag} label="Tags">
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((tag) => (
                      <span
                        key={tag.id}
                        className="inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700"
                      >
                        {tag.label}
                      </span>
                    ))}
                  </div>
                </SummaryRow>
              ) : null}
            </div>
          )}
        </div>

        {fullRecordHref ? (
          <div className="shrink-0 border-t border-gray-100 bg-gray-50/80 px-5 py-3.5">
            <Link
              href={fullRecordHref}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
            >
              Open full lead record
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
