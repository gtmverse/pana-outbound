// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function confidenceLabel(value) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return `${Math.round(Number(value) * 100)}%`;
}

export default function EventDirectoryReview({ canEdit }) {
  const [source, setSource] = useState("");
  const [industry, setIndustry] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [confidenceMin, setConfidenceMin] = useState("");
  const [selected, setSelected] = useState([]);
  const [rejectReason, setRejectReason] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (source) params.set("source", source);
    if (industry.trim()) params.set("industry", industry.trim());
    if (dateFrom) params.set("date_from", dateFrom);
    if (dateTo) params.set("date_to", dateTo);
    if (confidenceMin !== "") params.set("confidence_min", confidenceMin);
    const qs = params.toString();
    return `/v1/platform/event-directory/review/${qs ? `?${qs}` : ""}`;
  }, [source, industry, dateFrom, dateTo, confidenceMin]);

  const { data, mutate, isLoading } = useSWR(query, (url) => apiClient.fetch(url));
  const rows = Array.isArray(data?.results) ? data.results : [];

  const toggle = (id) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const run = async (label, action) => {
    setBusy(true);
    try {
      await action();
      await mutate();
      toast.success(label);
    } catch (error) {
      toast.error(error?.message || "Review action failed");
    } finally {
      setBusy(false);
    }
  };

  const approve = (id, publish) =>
    run(publish ? "Approved and published" : "Approved", () =>
      apiClient.fetch(`/v1/platform/event-directory/review/${id}/approve/`, {
        method: "POST",
        body: JSON.stringify({ publish }),
      }),
    );

  const reject = (ids) => {
    const reason = rejectReason.trim();
    if (!reason) {
      toast.error("Add a rejection reason first");
      return Promise.resolve();
    }
    if (ids.length === 1) {
      return run("Rejected", () =>
        apiClient.fetch(`/v1/platform/event-directory/review/${ids[0]}/reject/`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        }),
      );
    }
    return run(`Rejected ${ids.length}`, () =>
      apiClient.fetch("/v1/platform/event-directory/review/bulk/", {
        method: "POST",
        body: JSON.stringify({ action: "reject", ids, reason }),
      }),
    );
  };

  const bulkApprove = (publish) => {
    if (selected.length === 0) return;
    return run(publish ? `Published ${selected.length}` : `Approved ${selected.length}`, async () => {
      await apiClient.fetch("/v1/platform/event-directory/review/bulk/", {
        method: "POST",
        body: JSON.stringify({ action: "approve", ids: selected, publish }),
      });
      setSelected([]);
    });
  };

  const saveThenApprove = async (row) => {
    const name = editName.trim();
    if (!name) {
      toast.error("Name is required");
      return;
    }
    await run("Saved and approved", async () => {
      await apiClient.updateEventDirectoryEntry(row.id, { name, slug: row.slug });
      await apiClient.fetch(`/v1/platform/event-directory/review/${row.id}/approve/`, {
        method: "POST",
        body: JSON.stringify({ publish: false }),
      });
      setEditingId(null);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white px-3 py-3">
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          Source
          <select
            className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
            value={source}
            onChange={(event) => setSource(event.target.value)}
          >
            <option value="">AI and agent</option>
            <option value="ai_discovery">AI discovery</option>
            <option value="external_agent">External agent</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          Industry
          <Input className="h-9 w-40" value={industry} onChange={(event) => setIndustry(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          From
          <Input className="h-9 w-36" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          To
          <Input className="h-9 w-36" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          Min confidence
          <Input
            className="h-9 w-28"
            type="number"
            min="0"
            max="1"
            step="0.1"
            value={confidenceMin}
            onChange={(event) => setConfidenceMin(event.target.value)}
          />
        </label>
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-9 max-w-sm"
            placeholder="Rejection reason"
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
          />
          <Button type="button" size="sm" disabled={busy || selected.length === 0} onClick={() => bulkApprove(false)}>
            Approve selected
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || selected.length === 0} onClick={() => bulkApprove(true)}>
            Approve and publish
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || selected.length === 0}
            onClick={() => reject(selected).then(() => setSelected([]))}
          >
            Reject selected
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <p className="p-4 text-sm text-slate-500">Loading review queue…</p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No events are waiting for review.</p>
        ) : (
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-10 px-3 py-2" />
                <th className="px-3 py-2">Event</th>
                <th className="px-3 py-2">Confidence</th>
                <th className="px-3 py-2">Verification</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const checks = row.verification?.checks || {};
                return (
                  <tr key={row.id} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-3">
                      <Checkbox checked={selected.includes(row.id)} onCheckedChange={() => toggle(row.id)} />
                    </td>
                    <td className="px-3 py-3">
                      {editingId === row.id ? (
                        <Input className="h-8" value={editName} onChange={(event) => setEditName(event.target.value)} />
                      ) : (
                        <button
                          type="button"
                          className="text-left font-medium text-slate-900 hover:underline"
                          onClick={() => setPreview(row)}
                        >
                          {row.name}
                        </button>
                      )}
                      {row.short_description ? (
                        <p className="mt-1 line-clamp-2 max-w-md text-xs leading-relaxed text-slate-600">
                          {row.short_description}
                        </p>
                      ) : null}
                      <div className="mt-1 text-xs text-slate-500">
                        {row.source === "external_agent" ? "Agent-found" : "AI-found"} · {row.location || "Location unknown"} ·{" "}
                        {row.start_date || "Dates unknown"}
                        {row.end_date ? ` – ${row.end_date}` : ""}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          className="text-xs font-medium text-indigo-700 underline"
                          onClick={() => setPreview(row)}
                        >
                          Preview
                        </button>
                        {/^https?:\/\//i.test(row.source_url || "") ? (
                          <a className="text-xs text-indigo-700 underline" href={row.source_url} target="_blank" rel="noreferrer">
                            Source page
                          </a>
                        ) : null}
                      </div>
                      {row.duplicate_warning ? (
                        <div className="mt-1 text-xs font-medium text-amber-700">{row.duplicate_warning}</div>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 tabular-nums">{confidenceLabel(row.confidence)}</td>
                    <td className="px-3 py-3 text-xs text-slate-600">
                      <div>{row.verification_status || "unverified"}</div>
                      <div>
                        Name {checks.name ? "yes" : "no"} · Dates {checks.dates ? "yes" : "no"} · Location{" "}
                        {checks.location ? "yes" : "no"}
                        {row.agent_proposed?.location
                          ? ` · Agent proposed ${row.agent_proposed.location}`
                          : ""}
                        {row.ai_proposed?.location ? ` · AI proposed ${row.ai_proposed.location}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {canEdit ? (
                        <div className="flex flex-wrap gap-1.5">
                          {editingId === row.id ? (
                            <>
                              <Button type="button" size="sm" disabled={busy} onClick={() => saveThenApprove(row)}>
                                Save and approve
                              </Button>
                              <Button type="button" size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button type="button" size="sm" disabled={busy} onClick={() => approve(row.id, false)}>
                                Approve
                              </Button>
                              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => approve(row.id, true)}>
                                Publish
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setEditingId(row.id);
                                  setEditName(row.name || "");
                                }}
                              >
                                Edit
                              </Button>
                              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => reject([row.id])}>
                                Reject
                              </Button>
                            </>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">View only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <EventPreview row={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

function EventPreview({ row, onClose }) {
  const description = row?.event_description || row?.short_description || "";
  const facts = [
    ["Dates", [row?.start_date, row?.end_date].filter(Boolean).join(" – ")],
    ["Venue", row?.venue_name],
    ["Location", row?.location],
    ["Organiser", row?.organiser_name],
    ["Format", row?.format],
    ["Industry", row?.industry],
    ["Ticket", [row?.ticket_price_entry, row?.ticket_price_detail].filter(Boolean).join(" · ")],
    ["Audience", row?.who_should_attend],
    ["Attendees", row?.projected_attendees],
    ["Speakers", row?.speaker_detail],
  ].filter(([, value]) => value);
  return (
    <Dialog open={!!row} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row?.name || "Event"}</DialogTitle>
        </DialogHeader>
        {row?.logo_url ? (
          <img src={row.logo_url} alt="" className="h-40 w-full rounded-lg object-cover" />
        ) : null}
        {description ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{description}</p>
        ) : (
          <p className="text-sm text-slate-500">No description was saved for this event.</p>
        )}
        {facts.length > 0 ? (
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
                <dd className="text-slate-800">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {/^https?:\/\//i.test(row?.event_url || row?.source_url || "") ? (
          <a
            className="text-sm text-indigo-700 underline"
            href={row.event_url || row.source_url}
            target="_blank"
            rel="noreferrer"
          >
            Open the official page
          </a>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
