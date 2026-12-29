/**
 * Progress tab: how many people can be reached, what has been sent at each
 * step, and which countries, company sizes and job titles reply.
 */
import type { ReactNode } from "react";
import { BarChart3, Info, Mail, MessageSquareReply, Users } from "lucide-react";
import { pct, type SequenceAnalytics } from "@/components/outbound/sequence-view";
import { cn } from "@/lib/utils";
import type { Campaign, ReplyRow, SegmentInsights } from "@/lib/outbound";
import { Block, Country, card, label } from "./shared";

function Stat({ name, value, hint, accent }: { name: string; value: number; hint?: string; accent?: boolean }) {
  return (
    <div className="min-w-0 px-3 py-1">
      <p className={label}>{name}</p>
      <p className={cn("mt-1 text-xl font-semibold tabular-nums tracking-tight", accent && value ? "text-primary" : "text-gray-950 dark:text-foreground")}>
        {value.toLocaleString()}
      </p>
      <p className="h-4 truncate text-[11px] leading-4 text-muted-foreground">{hint ?? ""}</p>
    </div>
  );
}

function Reach({ insights }: { insights?: SegmentInsights }) {
  const r = insights?.reach ?? { emailable: 0, unusable: 0, checking: 0 };
  const total = r.emailable + r.unusable + r.checking;
  const checked = r.emailable + r.unusable;
  const parts = [
    { key: "emailable", name: "Can be emailed", value: r.emailable, bar: "bg-primary", dot: "bg-primary" },
    { key: "unusable", name: "No usable address", value: r.unusable, bar: "bg-gray-300 dark:bg-gray-600", dot: "bg-gray-300" },
    { key: "checking", name: "Still checking", value: r.checking, bar: "bg-gray-100 dark:bg-muted", dot: "bg-gray-200" },
  ];
  return (
    <div className={cn(card, "p-5")}>
      <p className={cn(label, "flex items-center gap-1.5")}>
        <Users className="h-3.5 w-3.5" /> People in this segment
      </p>
      <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">
        {insights ? total.toLocaleString() : "–"}
      </p>
      <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-muted" role="img" aria-label="Who can be emailed">
        {total
          ? parts.map((p) => (p.value ? <span key={p.key} className={p.bar} style={{ width: `${(p.value / total) * 100}%` }} /> : null))
          : null}
      </div>
      <div className="mt-3 flex flex-wrap justify-between gap-x-6 gap-y-1.5 text-[13px]">
        {parts.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className={cn("h-2 w-2 rounded-full", p.dot)} />
            {p.name}
            <b className="font-semibold tabular-nums text-gray-950 dark:text-foreground">{p.value.toLocaleString()}</b>
          </span>
        ))}
      </div>
      {checked >= 20 ? (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-gray-50 px-3 py-2.5 text-xs text-gray-600 dark:bg-muted/50 dark:text-muted-foreground">
          <Info className="mt-px h-3.5 w-3.5 shrink-0" />
          So far {pct(r.emailable, checked)}% of the people checked have a usable address. Small companies often have no
          public work email, so many people can be found but not reached.
        </p>
      ) : null}
    </div>
  );
}

function ReplyTable({ title, rows, render }: { title: string; rows: ReplyRow[]; render?: (key: string) => ReactNode }) {
  if (!rows.length) return null;
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-gray-100 text-left dark:border-border">
          <th className={cn(label, "py-2 pr-3")}>{title}</th>
          <th className={cn(label, "w-24 px-3 py-2 text-right")}>Contacted</th>
          <th className={cn(label, "w-20 px-3 py-2 text-right")}>Replied</th>
          <th className={cn(label, "w-16 py-2 pl-3 text-right")}>Hot</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 dark:divide-border">
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="py-2 pr-3 text-gray-800 dark:text-foreground">{render ? render(r.key) : r.key}</td>
            <td className="px-3 py-2 text-right tabular-nums text-gray-700 dark:text-foreground">{r.contacted.toLocaleString()}</td>
            <td className={cn("px-3 py-2 text-right tabular-nums", r.replied ? "font-medium text-gray-950 dark:text-foreground" : "text-muted-foreground")}>
              {pct(r.replied, r.contacted)}%
            </td>
            <td className={cn("py-2 pl-3 text-right tabular-nums", r.hot ? "font-medium text-primary" : "text-muted-foreground")}>
              {pct(r.hot, r.contacted)}%
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ProgressTab({
  campaign,
  insights,
  seqStats,
}: {
  campaign: Campaign;
  insights?: SegmentInsights;
  seqStats?: SequenceAnalytics;
}) {
  const s = campaign.stats ?? ({} as Campaign["stats"]);
  const steps = [...(seqStats?.steps ?? [])].sort((a, b) => a.step_order - b.step_order);
  const first = steps.find((x) => x.step_order === 1)?.sent ?? 0;
  const followUps = steps.filter((x) => x.step_order > 1).reduce((t, x) => t + (x.sent ?? 0), 0);
  const replies = insights?.replies;
  const anyReplies = Boolean(replies && (replies.country.length || replies.company_size.length || replies.title.length));

  return (
    <div className="space-y-7">
      <Reach insights={insights} />

      <div className={cn(card, "grid grid-cols-2 gap-y-3 px-2 py-3 sm:grid-cols-5")}>
        <Stat name="Found" value={s.sourced ?? 0} />
        <Stat name="Sent" value={s.sent ?? 0} />
        <Stat name="Replied" value={s.replied ?? 0} hint={s.sent ? `${pct(s.replied ?? 0, s.sent)}% reply rate` : undefined} />
        <Stat name="Interested" value={s.positive ?? 0} accent />
        <Stat name="Meetings" value={s.meetings ?? 0} accent />
      </div>

      <Block icon={<Mail />} title="Email sequence" hint="People sent each email, all time.">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-primary px-5 py-4 text-primary-foreground">
            <p className="text-[13px] font-medium opacity-90">First email</p>
            <p className="mt-3 text-4xl font-semibold tabular-nums tracking-tight">{first.toLocaleString()}</p>
          </div>
          <div className={cn(card, "px-5 py-4")}>
            <p className="text-[13px] font-medium text-gray-600 dark:text-muted-foreground">Follow-ups</p>
            <p className="mt-3 text-4xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">
              {followUps.toLocaleString()}
            </p>
          </div>
        </div>
        {steps.length ? (
          <div className={cn(card, "mt-3 overflow-x-auto px-4 py-1")}>
            <table className="w-full min-w-[420px] text-[13px]">
              <thead>
                <tr className="border-b border-gray-100 text-left dark:border-border">
                  <th className={cn(label, "py-2 pr-3")}>Step</th>
                  <th className={cn(label, "px-3 py-2 text-right")}>Sent</th>
                  <th className={cn(label, "px-3 py-2 text-right")}>Opened</th>
                  <th className={cn(label, "py-2 pl-3 text-right")}>Replied</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-border">
                {steps.map((st) => (
                  <tr key={st.step_order}>
                    <td className="py-2 pr-3 text-gray-800 dark:text-foreground">Email {st.step_order}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{(st.sent ?? 0).toLocaleString()}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{pct(st.opened ?? 0, st.sent ?? 0)}%</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{(st.replied ?? 0).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Block>

      <Block
        icon={<MessageSquareReply />}
        title="Who replies"
        hint="Of the people emailed: the share who replied, and who were interested or booked a meeting (hot)."
      >
        <div className={cn(card, "space-y-5 px-4 py-3")}>
          {!insights ? (
            <p className="py-4 text-sm text-muted-foreground">Loading…</p>
          ) : !anyReplies ? (
            <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <BarChart3 className="h-4 w-4" /> Shows once the first emails go out.
            </p>
          ) : (
            <>
              <ReplyTable title="Country" rows={replies!.country} render={(k) => <Country name={k} />} />
              <ReplyTable title="Company size" rows={replies!.company_size} />
              <ReplyTable title="Job title" rows={replies!.title} />
            </>
          )}
        </div>
      </Block>
    </div>
  );
}
