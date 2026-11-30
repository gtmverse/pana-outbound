import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import LeadCaptureConfigTab from "@/components/business-cards/LeadCaptureConfigTab";
import type { BusinessCard, LeadCaptureConfig } from "@/components/business-cards/types";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";

type LeadSection = "form" | "collected" | "analytics";

type CardLead = {
  id?: string;
  slug?: string;
  display_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  company?: string;
  captured_at?: string;
  created_at?: string;
};

function leadName(lead: CardLead) {
  if (lead.display_name?.trim()) return lead.display_name.trim();
  const parts = [lead.first_name, lead.last_name].filter(Boolean);
  if (parts.length) return parts.join(" ");
  return lead.email || "Lead";
}

function leadWhen(lead: CardLead) {
  const raw = lead.captured_at || lead.created_at;
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function dayKey(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

export function IndividualCardLeadPanel({
  workspaceId,
  form,
  patchForm,
}: {
  workspaceId: string;
  form: BusinessCard;
  patchForm: (patch: Partial<BusinessCard>, immediate?: boolean) => void;
}) {
  const [section, setSection] = useState<LeadSection>("form");
  const config: LeadCaptureConfig = {
    ...(form.lead_capture || {}),
    ...(form.lead_capture_config || {}),
  };

  const { data, isLoading } = useSWR(
    form.id ? ["individual-card-leads", workspaceId, form.id] : null,
    async () => {
      const res = await apiClient.get(`/v1/${workspaceId}/leads/`, {
        params: {
          business_card: form.id,
          source: "business_card",
          page: 1,
          page_size: 100,
        },
      });
      const results = Array.isArray(res?.results) ? (res.results as CardLead[]) : [];
      const count = typeof res?.count === "number" ? res.count : results.length;
      return { results, count };
    },
    { revalidateOnFocus: false, dedupingInterval: 15_000 },
  );

  const leads = data?.results || [];
  const total = data?.count ?? 0;

  const week = useMemo(() => {
    const keys: string[] = [];
    const labels: string[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - offset);
      keys.push(date.toISOString().slice(0, 10));
      labels.push(date.toLocaleDateString("en-US", { weekday: "narrow" }));
    }
    const counts = keys.map(
      (key) =>
        leads.filter((lead) => dayKey(lead.captured_at || lead.created_at) === key)
          .length,
    );
    return { labels, counts, sum: counts.reduce((sum, value) => sum + value, 0) };
  }, [leads]);

  function patchLead(next: LeadCaptureConfig) {
    patchForm(
      {
        lead_capture_config: next,
        lead_capture: next,
      },
      true,
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Lead capture
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Connect on the card opens this form. Each reply is saved as a contact.
        </p>
      </div>

      <div className="grid grid-cols-3 rounded-lg bg-gray-100 p-1 text-xs font-medium">
        {(
          [
            ["form", "Form"],
            ["collected", "Collected"],
            ["analytics", "Analytics"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={cn(
              "rounded-md px-2 py-1.5",
              section === id
                ? "bg-white text-gray-900 shadow-sm"
                : "text-muted-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {section === "form" ? (
        <LeadCaptureConfigTab
          variant="form"
          embedded
          value={config}
          onChange={patchLead}
          workspaceId={workspaceId}
        />
      ) : null}

      {section === "collected" ? (
        <CollectedList
          workspaceId={workspaceId}
          saved={Boolean(form.id)}
          loading={isLoading}
          leads={leads}
          total={total}
        />
      ) : null}

      {section === "analytics" ? (
        <div className="space-y-4">
          {!form.id ? (
            <p className="text-sm text-muted-foreground">
              Save the card to start collecting responses.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Metric label="Responses" value={isLoading ? "—" : String(total)} />
                <Metric
                  label="Last 7 days"
                  value={isLoading ? "—" : String(week.sum)}
                />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-900">Responses per day</p>
                <div className="mt-3 flex h-24 items-end gap-2">
                  {week.counts.map((value, index) => {
                    const peak = Math.max(1, ...week.counts);
                    const height = value > 0 ? Math.max(8, (value / peak) * 100) : 8;
                    return (
                      <div
                        key={`day-${index}`}
                        className={cn(
                          "min-w-0 flex-1 rounded-sm",
                          value > 0 ? "bg-gray-800" : "bg-gray-200",
                        )}
                        style={{ height: `${height}%` }}
                      />
                    );
                  })}
                </div>
                <div className="mt-1.5 flex gap-2">
                  {week.labels.map((label, index) => (
                    <span
                      key={`${label}-${index}`}
                      className="min-w-0 flex-1 text-center text-[10px] text-muted-foreground"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">{value}</p>
    </div>
  );
}

function CollectedList({
  workspaceId,
  saved,
  loading,
  leads,
  total,
}: {
  workspaceId: string;
  saved: boolean;
  loading: boolean;
  leads: CardLead[];
  total: number;
}) {
  if (!saved) {
    return (
      <p className="text-sm text-muted-foreground">
        Save the card to see people who submit the form.
      </p>
    );
  }
  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading responses…</p>;
  }
  if (!leads.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No responses yet. They show up here after someone taps Connect.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {total} saved to Contacts
      </p>
      {leads.map((lead) => {
        const href = workspacePath(
          workspaceId,
          `/leads/${lead.slug || lead.id || ""}`,
        );
        return (
          <Link
            key={lead.id || lead.email}
            href={href}
            className="block rounded-xl border border-gray-200 px-3 py-2 hover:bg-gray-50"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="truncate text-sm font-medium text-gray-900">
                {leadName(lead)}
              </p>
              <span className="shrink-0 text-[11px] text-muted-foreground">
                {leadWhen(lead)}
              </span>
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {[lead.email, lead.company].filter(Boolean).join(" · ") || "Contact"}
            </p>
          </Link>
        );
      })}
    </div>
  );
}
