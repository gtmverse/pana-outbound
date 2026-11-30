// @ts-nocheck
"use client";

import { ExternalLink, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const TYPE_ORDER = ["speaker", "sponsor", "exhibitor", "attendee", "other"];

const TYPE_LABELS = {
  speaker: "Speakers",
  sponsor: "Sponsors",
  exhibitor: "Exhibitors",
  attendee: "Attendees",
  other: "Other",
};

function displayField(entity, key) {
  const en = entity[`${key}_en`];
  if (en) return en;
  return entity[key] || "";
}

function EnrichmentBadge({ status }) {
  if (!status) {
    return (
      <Badge variant="outline" className="text-[10px] font-normal text-gray-500">
        Not enriched
      </Badge>
    );
  }
  const styles = {
    completed: "border-emerald-200 bg-emerald-50 text-emerald-800",
    pending: "border-amber-200 bg-amber-50 text-amber-900",
    in_progress: "border-blue-200 bg-blue-50 text-blue-800",
    failed: "border-red-200 bg-red-50 text-red-800",
  };
  return (
    <Badge
      variant="outline"
      className={cn("text-[10px] font-normal capitalize", styles[status] || "")}
    >
      {status.replace("_", " ")}
    </Badge>
  );
}

function EntityRow({ entity, enrichingId, onEnrich }) {
  const name = displayField(entity, "name");
  const title = displayField(entity, "title");
  const company = displayField(entity, "company");
  const tier = displayField(entity, "tier");
  const subtitle = [title, company].filter(Boolean).join(" · ");
  const busy = enrichingId === entity.id;

  return (
    <tr className="border-b border-gray-100 last:border-0">
      <td className="px-3 py-2.5 align-top">
        <div className="flex items-start gap-2">
          {entity.photo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={entity.photo_url}
              alt=""
              className="mt-0.5 h-8 w-8 shrink-0 rounded-full object-cover bg-gray-100"
            />
          ) : (
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-medium text-gray-500">
              {(name || "?").slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-gray-900">{name || "—"}</p>
            {subtitle ? (
              <p className="truncate text-xs text-gray-500">{subtitle}</p>
            ) : null}
            {tier ? (
              <p className="mt-0.5 text-[10px] uppercase tracking-wide text-gray-400">
                {tier}
              </p>
            ) : null}
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5 align-top">
        <div className="flex flex-wrap gap-2">
          {entity.linkedin_url ? (
            <a
              href={entity.linkedin_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
            >
              LinkedIn <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {entity.twitter_url ? (
            <a
              href={entity.twitter_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
            >
              X <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {entity.website ? (
            <a
              href={entity.website}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
            >
              Site <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {!entity.linkedin_url && !entity.twitter_url && !entity.website ? (
            <span className="text-xs text-gray-400">—</span>
          ) : null}
        </div>
      </td>
      <td className="px-3 py-2.5 align-top">
        <EnrichmentBadge status={entity.enrichment_status} />
      </td>
      <td className="px-3 py-2.5 align-top text-right">
        {entity.entity_type === "speaker" || entity.linkedin_url ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || entity.enrichment_status === "in_progress"}
            onClick={() => onEnrich?.(entity)}
          >
            {busy ? (
              <>
                <RefreshCw className="mr-1 h-3.5 w-3.5 animate-spin" />
                Enriching…
              </>
            ) : entity.enrichment_status === "completed" ? (
              "Re-enrich"
            ) : (
              "Enrich"
            )}
          </Button>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        )}
      </td>
    </tr>
  );
}

export function IntelligencePanel({
  entities,
  loading,
  enrichingId,
  onEnrich,
  onImport,
  importing,
}) {
  const grouped = TYPE_ORDER.map((type) => ({
    type,
    label: TYPE_LABELS[type],
    rows: (entities || []).filter((e) => e.entity_type === type),
  })).filter((g) => g.rows.length > 0);

  if (loading && !(entities || []).length) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 py-12 text-sm text-gray-600">
        <RefreshCw className="h-4 w-4 animate-spin text-gray-400" />
        Loading intelligence…
      </div>
    );
  }

  if (!(entities || []).length) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 px-6 py-12 text-center">
        <p className="text-sm font-medium text-gray-900">No imported intelligence yet</p>
        <p className="mt-1 text-sm text-gray-600">
          Publish confirmed entities from Site scrapes to a directory entry, then import
          them here.
        </p>
        {onImport ? (
          <Button
            type="button"
            size="sm"
            className="mt-4"
            variant="outline"
            disabled={importing}
            onClick={onImport}
          >
            {importing ? "Importing…" : "Import intelligence"}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">
        {(entities || []).length} entit{(entities || []).length === 1 ? "y" : "ies"} from
        site intelligence
        {grouped.length > 1
          ? ` · ${grouped.map((g) => `${g.rows.length} ${g.label.toLowerCase()}`).join(", ")}`
          : ""}
      </p>
      {grouped.map((group) => (
        <div
          key={group.type}
          className="overflow-hidden rounded-xl border border-[#e5e7eb] bg-white"
        >
          <div className="border-b border-gray-100 bg-gray-50 px-4 py-2.5">
            <h3 className="text-sm font-semibold text-gray-900">
              {group.label}
              <span className="ml-2 text-xs font-normal text-gray-500">
                {group.rows.length}
              </span>
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left">
              <thead>
                <tr className="border-b border-gray-100 text-[11px] uppercase tracking-wide text-gray-400">
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Links</th>
                  <th className="px-3 py-2 font-medium">Enrichment</th>
                  <th className="px-3 py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((entity) => (
                  <EntityRow
                    key={entity.id}
                    entity={entity}
                    enrichingId={enrichingId}
                    onEnrich={onEnrich}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
