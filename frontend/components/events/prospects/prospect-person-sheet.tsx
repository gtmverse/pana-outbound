import Link from "next/link";
import { ExternalLink, Loader2, Mail, Sparkles, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { workspacePath } from "@/lib/workspacePath";
import {
  EVIDENCE_KIND_LABELS,
  evidenceKindOf,
  evidenceTierOf,
  fitBandOf,
  type ProspectContact,
} from "@/lib/eventProspects";
import { ContactCell, EvidenceTierBadge, FitBar, ProspectAvatar, fitTone } from "./prospect-ui";

const SOURCE_LABEL: Record<ProspectContact["source"], string> = {
  signal: "Found in social posts",
  speaker: "From the speaker list",
  attendee: "From the attendee list",
  nearby: "From the nearby ICP search",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{title}</h4>
      {children}
    </section>
  );
}

function when(iso?: string | null) {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleDateString("en-GB", { month: "short", day: "numeric", year: "numeric" });
}

export function ProspectPersonSheet({
  contact: c,
  workspaceId,
  canEdit,
  pending,
  canHide,
  onClose,
  onReveal,
  onAddLead,
  onHide,
  onDraftEmail,
}: {
  contact: ProspectContact | null;
  workspaceId: string;
  canEdit: boolean;
  pending: boolean;
  canHide: boolean;
  onClose: () => void;
  onReveal: (c: ProspectContact) => void;
  onAddLead: (c: ProspectContact) => void;
  onHide: (c: ProspectContact) => void;
  onDraftEmail: (c: ProspectContact) => void;
}) {
  const posts = (c?.posts ?? []).filter((p: any) => p?.post_content || p?.post_url).slice(0, 3);

  return (
    <Sheet open={Boolean(c)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        {c ? (
          <>
            <SheetHeader className="space-y-0 border-b border-gray-200/80 p-5 text-left dark:border-gray-800">
              <div className="flex items-start gap-3 pr-6">
                <ProspectAvatar c={c} size="lg" showPlatform />
                <div className="min-w-0">
                  <SheetTitle className="text-base font-semibold">{c.name}</SheetTitle>
                  <SheetDescription className="text-xs">
                    {[c.title, c.company].filter(Boolean).join(" · ") || "No title on file"}
                  </SheetDescription>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <EvidenceTierBadge tier={evidenceTierOf(c)} />
                    <span className="rounded-full border border-gray-200 px-2 py-0.5 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-300">
                      {SOURCE_LABEL[c.source]}
                    </span>
                  </div>
                </div>
              </div>
            </SheetHeader>

            <div className="flex-1 space-y-6 overflow-y-auto p-5">
              <Section title="Why we think they're going">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{EVIDENCE_KIND_LABELS[evidenceKindOf(c)]}</p>
                {posts.length ? (
                  <div className="space-y-2">
                    {posts.map((p: any, i: number) => (
                      <blockquote
                        key={i}
                        className="rounded-lg border border-gray-200/80 bg-gray-50/70 p-3 text-[13px] leading-relaxed text-gray-800 dark:border-gray-800 dark:bg-gray-900/60 dark:text-gray-200"
                      >
                        {p.post_content ? <p className="line-clamp-6">{p.post_content}</p> : null}
                        <footer className="mt-2 flex items-center justify-between gap-2 text-xs text-gray-500">
                          <span>{[c.platform === "twitter" ? "X" : c.platform === "linkedin" ? "LinkedIn" : "", when(p.signal_date)].filter(Boolean).join(" · ")}</span>
                          {p.post_url ? (
                            <a
                              href={p.post_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              Open post <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : null}
                        </footer>
                      </blockquote>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-gray-200/80 bg-gray-50/70 p-3 text-[13px] leading-relaxed text-gray-700 dark:border-gray-800 dark:bg-gray-900/60 dark:text-gray-300">
                    {c.evidenceDetail}
                    {c.source === "signal" && c.contactStatus === "hidden"
                      ? " The full post appears once you reveal this person."
                      : ""}
                  </p>
                )}
                {!posts.length ? <p className="text-xs text-gray-500">{c.evidence}</p> : null}
              </Section>

              <Section title="ICP fit">
                <div className="flex items-center justify-between gap-3">
                  <FitBar score={c.fit} estimate={c.fitIsEstimate} />
                  <span className={`text-xs font-medium ${fitTone(fitBandOf(c.fit)).text}`}>{c.fitLabel}</span>
                </div>
                {c.likelihood != null ? (
                  <p className="text-xs text-gray-500">{c.likelihood}% likely to attend, based on what they posted.</p>
                ) : null}
                {c.fitIsEstimate ? (
                  <p className="text-xs text-gray-500">Estimated from title and company. Revealing gives a full score.</p>
                ) : null}
              </Section>

              {(() => {
                const details = [
                  ["Company", c.company],
                  ["Industry", c.industry],
                  ["Company size", c.companySize],
                  ["Revenue", c.annualRevenue],
                  ["Funding", c.fundingStage],
                  ["Location", c.location],
                  ["Role at event", c.roleLabels?.join(", ")],
                  [
                    "Activity",
                    [
                      c.postCount ? (c.postCount === 1 ? "1 post" : `${c.postCount} posts`) : "",
                      c.engagementCount ? `${c.engagementCount.toLocaleString("en-US")} reactions` : "",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ],
                  ["First found", when(c.foundAt)],
                ].filter(([, v]) => Boolean(v)) as [string, string][];
                return details.length ? (
                  <Section title="Details">
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
                      {details.map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="text-gray-500">{k}</dt>
                          <dd className="truncate text-right text-gray-900 dark:text-gray-100" title={v}>
                            {v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </Section>
                ) : null;
              })()}

              <Section title="Contact">
                <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200/80 text-[13px] dark:divide-gray-800 dark:border-gray-800">
                  <div className="flex min-h-11 items-center justify-between gap-3 px-3 py-2">
                    <dt className="text-gray-500">Email</dt>
                    <dd className="min-w-0">
                      <ContactCell c={c} canReveal={canEdit} onReveal={() => onReveal(c)} />
                    </dd>
                  </div>
                  {c.phone && c.contactStatus !== "hidden" ? (
                    <div className="flex min-h-11 items-center justify-between gap-3 px-3 py-2">
                      <dt className="text-gray-500">Phone</dt>
                      <dd className="text-gray-900 dark:text-gray-100">{c.phone}</dd>
                    </div>
                  ) : null}
                  {c.profileUrl ? (
                    <div className="flex min-h-11 items-center justify-between gap-3 px-3 py-2">
                      <dt className="text-gray-500">Profile</dt>
                      <dd>
                        <a
                          href={c.profileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </Section>

              <Section title="Suggested next step">
                <p className="flex gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-[13px] leading-relaxed text-gray-800 dark:text-gray-200">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  {c.nextStep}
                </p>
              </Section>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200/80 p-4 dark:border-gray-800">
              <Button variant="ghost" size="sm" className="mr-auto gap-1.5 text-xs" onClick={() => onDraftEmail(c)}>
                <Mail className="h-3.5 w-3.5" /> Draft email
              </Button>
              {canEdit && canHide ? (
                <Button variant="outline" size="sm" className="text-xs" disabled={pending} onClick={() => onHide(c)}>
                  Not relevant
                </Button>
              ) : null}
              {c.leadSlug ? (
                <Button size="sm" variant="outline" asChild className="text-xs">
                  <Link href={workspacePath(workspaceId, `/leads/${c.leadSlug}`)}>Open lead</Link>
                </Button>
              ) : canEdit && c.canConvertToLead && c.contactStatus !== "lead" ? (
                <Button size="sm" className="gap-1 text-xs" disabled={pending} onClick={() => onAddLead(c)}>
                  {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                  Add to leads
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
