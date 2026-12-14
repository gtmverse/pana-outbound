/**
 * People Scout found but couldn't unlock yet. Apollo shows their name, title
 * and company, but holds back the email until it unlocks them; they move into
 * the prospects list automatically once that happens.
 */
import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronDown, Lock } from "lucide-react";
import { outbound } from "@/lib/outbound";
import { cn } from "@/lib/utils";

const PREVIEW = 8;

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins || 1}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function LockedProspects({ workspaceId, className }: { workspaceId: string; className?: string }) {
  const { data } = useSWR(workspaceId ? ["locked-prospects", workspaceId] : null, () =>
    outbound.listLockedProspects(workspaceId),
    { refreshInterval: 30_000 },
  );
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const count = data?.count ?? 0;
  if (!count) return null;

  const rows = data?.results ?? [];
  const visible = showAll ? rows : rows.slice(0, PREVIEW);
  const reason = rows[0]?.reason || "Waiting for Apollo to unlock them.";

  return (
    <section className={cn("overflow-hidden rounded-2xl border border-amber-200 bg-white dark:border-amber-900/60 dark:bg-card", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
        aria-expanded={open}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          <Lock className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-gray-900 dark:text-foreground">
            {count.toLocaleString()} locked {count === 1 ? "prospect" : "prospects"}
          </span>
          <span className="block truncate text-xs text-gray-500">
            {reason} They'll unlock and join your prospects automatically.
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-gray-400 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div className="border-t border-gray-100 dark:border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Title</th>
                <th className="px-4 py-2">Company</th>
                <th className="px-4 py-2">Segment</th>
                <th className="px-4 py-2 text-right">Found</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id} className="border-t border-gray-100 dark:border-border">
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center gap-1.5 font-medium text-gray-900 dark:text-foreground">
                      <Lock className="h-3 w-3 text-amber-600" aria-label="Locked" />
                      {p.name || "Unknown"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-gray-600 dark:text-muted-foreground">{p.title || "—"}</td>
                  <td className="px-4 py-2.5 text-gray-600 dark:text-muted-foreground">{p.company || "—"}</td>
                  <td className="px-4 py-2.5">
                    <Link href={`/w/${workspaceId}/autopilot/${p.segment_id}`} className="text-gray-600 hover:text-gray-900 hover:underline dark:text-muted-foreground">
                      {p.segment}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-right text-xs text-gray-400">{timeAgo(p.found_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > PREVIEW ? (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="w-full border-t border-gray-100 px-4 py-2.5 text-center text-xs font-medium text-gray-600 hover:bg-gray-50 dark:border-border dark:text-muted-foreground"
            >
              {showAll ? "Show fewer" : `Show all ${rows.length.toLocaleString()}`}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
