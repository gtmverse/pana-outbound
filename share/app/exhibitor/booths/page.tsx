"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, ChevronRight, MapPin } from "lucide-react";
import { ExhibitorAppLayout, Pill, cardClass } from "@/components/events/ExhibitorShell";
import {
  ExhibitorApiError,
  TIER_LABELS,
  exhibitorFetch,
  formatEventDate,
  getExhibitorToken,
  type AccountPayload,
} from "@/lib/exhibitorApi";
import { tierTone } from "@/lib/exhibitorUi";
import { cn } from "@/lib/utils";

export default function ExhibitorBoothsPage() {
  const router = useRouter();
  const [data, setData] = useState<AccountPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getExhibitorToken()) {
      router.replace("/exhibitor");
      return;
    }
    exhibitorFetch<AccountPayload>("/auth/me/")
      .then(setData)
      .catch((err: unknown) => {
        if (err instanceof ExhibitorApiError && err.status === 401) router.replace("/exhibitor");
        else setError((err as Error).message);
      });
  }, [router]);

  return (
    <ExhibitorAppLayout
      title="My booths"
      subtitle="Choose a booth to see its leads and team."
    >
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {!data && !error ? <p className="text-sm text-gray-500">Loading…</p> : null}
      {data && data.booths.length === 0 ? (
        <div className={cn(cardClass, "px-6 py-12 text-center")}>
          <p className="text-sm font-medium text-gray-900">No booths yet</p>
          <p className="mt-1 text-xs text-gray-500">Ask the event organiser for an invitation.</p>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        {(data?.booths ?? []).map((booth) => (
          <Link
            key={booth.booth_code}
            href={`/exhibitor/b/${booth.booth_code}`}
            className={cn(
              cardClass,
              "group flex items-center gap-3 p-4 transition-all hover:border-gray-300 hover:shadow-md",
            )}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
              {booth.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={booth.logo_url} alt="" className="h-full w-full object-contain" />
              ) : (
                <span className="text-sm font-bold text-gray-500">{booth.company_name.slice(0, 2).toUpperCase()}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate font-semibold text-gray-900">{booth.company_name}</p>
                <Pill tone={tierTone(booth.tier)}>{TIER_LABELS[booth.tier] ?? booth.tier}</Pill>
              </div>
              <p className="truncate text-sm text-gray-700">{booth.event.name}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500">
                {booth.event.start_date ? (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" aria-hidden /> {formatEventDate(booth.event.start_date)}
                  </span>
                ) : null}
                {booth.event.venue_name ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" aria-hidden /> {booth.event.venue_name}
                  </span>
                ) : null}
                {booth.booth_number ? <span>Booth {booth.booth_number}</span> : null}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-gray-400 transition-colors group-hover:text-gray-700" aria-hidden />
          </Link>
        ))}
      </div>
    </ExhibitorAppLayout>
  );
}
