// @ts-nocheck
"use client";

import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

function formatPostText(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  return String(content);
}

function formatPostDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const ROLE_LABELS: Record<string, string> = {
  attending: "Attending",
  speaking: "Speaking",
  sponsor: "Sponsor",
  booth: "Booth",
  not_attending: "Not attending",
};

const LIKELIHOOD_STYLES: Record<string, string> = {
  high: "border-green-200 bg-green-50 text-green-800",
  medium: "border-amber-200 bg-amber-50 text-amber-900",
  low: "border-gray-200 bg-gray-50 text-gray-600",
};

export function RoleBadges({ roles }) {
  const rows = Array.isArray(roles) ? roles : [];
  if (!rows.length) {
    return <span className="text-xs text-gray-400">—</span>;
  }
  return (
    <div className="flex max-w-[12rem] flex-wrap gap-1">
      {rows.map((role) => (
        <Badge
          key={role}
          variant="outline"
          className="text-[10px] font-normal capitalize"
        >
          {ROLE_LABELS[role] || role}
        </Badge>
      ))}
    </div>
  );
}

export function LikelihoodBadge({ likelihood }) {
  if (!likelihood?.band) {
    return <span className="text-xs text-gray-400">—</span>;
  }
  const label =
    likelihood.band === "high"
      ? "High"
      : likelihood.band === "medium"
        ? "Medium"
        : "Low";
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums",
        LIKELIHOOD_STYLES[likelihood.band] || LIKELIHOOD_STYLES.low,
      )}
      title={
        typeof likelihood.score === "number"
          ? `Likelihood score: ${likelihood.score}`
          : undefined
      }
    >
      {label}
      {typeof likelihood.score === "number" ? ` · ${likelihood.score}` : ""}
    </span>
  );
}

export function TaggedPeopleChips({ people }) {
  const rows = Array.isArray(people) ? people : [];
  if (!rows.length) {
    return <span className="text-xs text-gray-400">—</span>;
  }
  return (
    <div className="flex max-w-[10rem] flex-wrap gap-1">
      {rows.slice(0, 3).map((person) => (
        <span
          key={person.name}
          className="inline-flex max-w-[8rem] truncate rounded-md border border-violet-100 bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-800"
          title={person.name}
        >
          @{person.name}
        </span>
      ))}
      {rows.length > 3 ? (
        <span className="text-[10px] text-gray-500">+{rows.length - 3}</span>
      ) : null}
    </div>
  );
}

export function PostCountBadge({ count, posts }) {
  const n = count || (Array.isArray(posts) ? posts.length : 0);
  if (!n) return <span className="text-xs text-gray-400">—</span>;
  return (
    <span className="inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 tabular-nums">
      {n} post{n === 1 ? "" : "s"}
    </span>
  );
}

function PostsPopover({ posts, count, children }) {
  const rows = Array.isArray(posts) ? posts : [];

  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        className="w-[min(24rem,calc(100vw-2rem))] max-h-[min(24rem,70vh)] overflow-y-auto p-0"
        align="start"
        side="bottom"
      >
        <div className="sticky top-0 border-b bg-popover px-4 py-2.5">
          <p className="text-sm font-semibold text-gray-900">
            {count} post{count === 1 ? "" : "s"}
          </p>
        </div>
        <div className="divide-y divide-gray-100">
          {rows.map((post, index) => {
            const text = formatPostText(post?.post_content).trim();
            const dateLabel = formatPostDate(post?.signal_date);
            return (
              <article
                key={post?.post_url || `post-${index}`}
                className="px-4 py-3"
              >
                {dateLabel ? (
                  <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">
                    {dateLabel}
                  </p>
                ) : null}
                {text ? (
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-800">
                    {text}
                  </p>
                ) : (
                  <p className="text-sm italic text-gray-400">No text captured</p>
                )}
                {post?.post_url ? (
                  <a
                    href={post.post_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    View post
                  </a>
                ) : null}
              </article>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function PostsCell({ count, posts, className, compact = false }) {
  const rows = Array.isArray(posts) ? posts : [];
  const n = count || rows.length;
  if (!n) {
    return <span className="text-xs text-gray-400">—</span>;
  }

  const latestText = formatPostText(rows[0]?.post_content).trim();
  const showPreview = Boolean(latestText);

  return (
    <div className={cn("space-y-1", className)}>
      <PostCountBadge count={n} posts={rows} />
      {showPreview ? (
        <>
          <p
            className={cn(
              "overflow-hidden break-words text-[11px] italic leading-snug text-gray-500",
              compact ? "line-clamp-1" : "line-clamp-3",
            )}
          >
            &ldquo;{latestText}&rdquo;
          </p>
          <PostsPopover posts={rows} count={n}>
            <button
              type="button"
              className="text-[11px] font-medium text-primary hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              Read more
            </button>
          </PostsPopover>
        </>
      ) : null}
    </div>
  );
}
